import * as THREE from 'three';
import { BALL_GRAVITY, type Ball } from './Ball';
import {
  getGKDistributionPosition,
  type DifficultyProfile,
  type FormationDefinition,
} from './Formations';
import { PassingSystem } from './PassingSystem';
import { PhysicsEngine, type RigidZoneBounds } from './PhysicsEngine';
import { PITCH_HALF_L, PITCH_HALF_W, REGULATION_PITCH } from './Pitch';
import { ShootingSystem } from './ShootingSystem';
import type { SoundFX } from './SoundFX';
import type { StickmanPlayer } from './StickmanPlayer';
import type { ShotKind, TeamSide } from './types';

const _anchor = new THREE.Vector3();
const _moveDir = new THREE.Vector3();
const _toBall = new THREE.Vector3();
const _toGoal = new THREE.Vector3();
const _kickVel = new THREE.Vector3();
const _kickSpin = new THREE.Vector3();
const _zoneBounds: RigidZoneBounds = {
  minX: 0,
  maxX: 0,
  minZ: 0,
  maxZ: 0,
  anchorX: 0,
  anchorZ: 0,
};

/**
 * Autonomous Tactical Outfield AI Brain for all non-user stickmen:
 * - Attacking Phase: formation push-up, support runs & passing-triangle lane spacing
 * - AI Ball Carrier: 0.4s weighted evaluator (Dribble / Forward Pass / Corner Shot < 22m)
 * - Defending Phase: Primary Presser (Jockey/Contain + timed slide tackle) + Secondary Cover in passing lanes
 */
function wrapAngleRad(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export class AIController {
  private decisionTimers = new Map<string, number>();
  private smoothedAnchors = new Map<string, THREE.Vector3>();
  private teamShotCooldown: Record<TeamSide, number> = { home: 0, away: 0 };
  private readonly zoneExemptIds: Record<TeamSide, Set<string>> = {
    home: new Set<string>(),
    away: new Set<string>(),
  };

  public reset(): void {
    this.decisionTimers.clear();
    this.smoothedAnchors.clear();
    this.zoneExemptIds.home.clear();
    this.zoneExemptIds.away.clear();
    this.teamShotCooldown.home = 0;
    this.teamShotCooldown.away = 0;
  }

  public getZoneExemptIds(teamSide: TeamSide): ReadonlySet<string> {
    return this.zoneExemptIds[teamSide];
  }

  private getPlayerOVR(p: StickmanPlayer): number {
    const a = p.attributes;
    const avg = (a.pace + a.shooting + a.passing + a.defending + a.dribbling) / 5;
    return THREE.MathUtils.clamp(Math.round(72 + avg * 24), 74, 97);
  }

  public updateTeamOutfield(
    dt: number,
    teamSide: TeamSide,
    players: StickmanPlayer[],
    opponents: StickmanPlayer[],
    formation: FormationDefinition,
    ball: Ball,
    possessionSide: TeamSide | null,
    kickoffWaitForTouch: boolean,
    profile: DifficultyProfile,
    sound: SoundFX,
    homeAttacksNorth = true,
    onShotTaken?: (player: StickmanPlayer, onTarget: boolean) => void,
    onPassAttempt?: (player: StickmanPlayer) => void,
    secondDefPlayer: StickmanPlayer | null = null
  ): void {
    this.teamShotCooldown[teamSide] = Math.max(0, this.teamShotCooldown[teamSide] - dt);
    const exemptSet = this.zoneExemptIds[teamSide];
    exemptSet.clear();

    const teamHasPossession = possessionSide === teamSide;
    const opponentHasPossession = possessionSide !== null && possessionSide !== teamSide;

    // Difficulty calibration keyed by decision interval (independent of balanced top-speed scaling)
    const isAmateur = profile.aiDecisionInterval >= 0.48;
    const isLegend = profile.aiDecisionInterval <= 0.3;
    const effectiveSpeedScale =
      teamSide === 'home' && isAmateur
        ? 1.0
        : teamSide === 'away' && isAmateur
          ? 0.92
          : profile.aiTopSpeedScale;
    const effectiveTackleAggro =
      teamSide === 'home' && isAmateur
        ? 0.88
        : teamSide === 'away' && isAmateur
          ? 0.42
          : profile.tackleAggression;
    const effectiveDecisionInterval =
      teamSide === 'home' && isAmateur
        ? 0.34
        : teamSide === 'away' && isAmateur
          ? 0.62
          : profile.aiDecisionInterval;

    // STRUCTURED DEFENSIVE PRESSING & PASSING-LANE COVER:
    // Assign strictly 1 Primary Presser (nearest defender to close down ball/carrier)
    // and 1 Secondary Lane-Cover Defender (2nd nearest defender to cut the nearest passing lane).
    const interceptX = ball.position.x + ball.velocity.x * 0.2;
    const interceptZ = ball.position.z + ball.velocity.z * 0.2;
    let primaryPresser: StickmanPlayer | null = null;
    let primaryPresserDist = Infinity;
    let laneCoverDefender: StickmanPlayer | null = null;
    let laneCoverDist = Infinity;

    if (!teamHasPossession && !ball.isHeldByGK) {
      for (const p of players) {
        if (p.role === 'GK' || p.isControlled || p.hasRedCard) continue;
        const d = Math.hypot(p.position.x - interceptX, p.position.z - interceptZ);
        if (d < primaryPresserDist) {
          laneCoverDist = primaryPresserDist;
          laneCoverDefender = primaryPresser;
          primaryPresserDist = d;
          primaryPresser = p;
        } else if (d < laneCoverDist) {
          laneCoverDist = d;
          laneCoverDefender = p;
        }
      }
      if (primaryPresser) {
        exemptSet.add(primaryPresser.id);
      }
      if (laneCoverDefender && !opponentHasPossession) {
        // On a loose ball, keep only the single primary presser chasing; everyone else holds shape
        laneCoverDefender = null;
      }
    }
    if (secondDefPlayer) {
      exemptSet.add(secondDefPlayer.id);
    }

    // Identify current ball carrier (if any)
    let carrier: StickmanPlayer | null = null;
    for (const p of players) {
      if (p.hasBallPossession) {
        carrier = p;
        break;
      }
    }
    if (!carrier) {
      for (const opp of opponents) {
        if (opp.hasBallPossession) {
          carrier = opp;
          break;
        }
      }
    }

    const attacksNorth = teamSide === 'home' ? homeAttacksNorth : !homeAttacksNorth;
    const attackDirZ = attacksNorth ? -1 : 1;
    const ownGoalZ = attacksNorth ? REGULATION_PITCH.length / 2 : -REGULATION_PITCH.length / 2;

    // Active Offside Discipline: compute opponent's 2nd-last defender line (plus ball Z & halfway line)
    // and hard-clamp attacking AI runners strictly 0.6m behind offsideLineZ until the ball is kicked!
    const oppDepths: number[] = [];
    for (const opp of opponents) {
      if (opp.hasRedCard) continue;
      oppDepths.push(opp.position.z * attackDirZ);
    }
    oppDepths.sort((a, b) => b - a); // Descending along attackDirZ -> index 1 is 2nd-last defender
    const secondLastDefDepth = oppDepths.length >= 2 ? oppDepths[1] : oppDepths[0] ?? (PITCH_HALF_L - 6.0);
    const ballDepth = ball.position.z * attackDirZ;
    const maxOnsideDepth = Math.max(0, Math.max(secondLastDefDepth, ballDepth) - 0.6);

    // Context-Triggered Off-Ball Sprint Runs (strictly capped to 1–2 attackers):
    // Only trigger forward runs when our ball carrier is facing forward with open space ahead.
    const activeRunners = new Set<string>();
    if (teamHasPossession && carrier && carrier.team === teamSide) {
      const carrierFacingForward = Math.cos(carrier.facingYaw) * attackDirZ > 0.35;
      const spaceAhead = this.hasOpenSpaceAhead(carrier, opponents, attackDirZ);
      if (carrierFacingForward && spaceAhead) {
        const candidates: Array<{ id: string; score: number }> = [];
        for (const p of players) {
          if (p === carrier || p.role === 'GK' || p.isControlled || p.hasRedCard) continue;
          if (p.role !== 'FWD' && p.role !== 'CAM' && p.role !== 'MID') continue;
          const dist = p.position.distanceTo(carrier.position);
          if (dist < 3.5 || dist > 24) continue;
          const forwardRel = (p.position.z - carrier.position.z) * attackDirZ;
          const roleBonus = p.role === 'FWD' ? 6.0 : p.role === 'CAM' ? 3.5 : 1.0;
          candidates.push({
            id: p.id,
            score: roleBonus + forwardRel * 0.45 - Math.abs(p.position.x - carrier.position.x) * 0.12,
          });
        }
        candidates.sort((a, b) => b.score - a.score);
        // Cap strictly to 1–2 runners (2 when carrier is in attacking half or clear breakaway, else 1)
        const maxRunners = (carrier.position.z * attackDirZ > -6) ? 2 : 1;
        for (let i = 0; i < Math.min(maxRunners, candidates.length); i++) {
          activeRunners.add(candidates[i].id);
        }
      }
    }

    for (const player of players) {
      if (player.role === 'GK' || player.isControlled) continue;
      if (player.hasRedCard) {
        _moveDir.set(0, 0, 0);
        player.updateAI(dt, _moveDir, false, 0, null, ball, sound, false, false);
        continue;
      }

      const ovrNorm = THREE.MathUtils.clamp((this.getPlayerOVR(player) - 78) / 18, 0, 1);

      // During kick-off waiting, defending team must stay outside 9.15m center circle
      if (kickoffWaitForTouch && !teamHasPossession) {
        _moveDir.set(0, 0, 0);
        const yawToBall = Math.atan2(ball.position.x - player.position.x, ball.position.z - player.position.z);
        player.updateAI(dt, _moveDir, false, effectiveSpeedScale, yawToBall, ball, sound, false, false);
        continue;
      }

      // STRICT STRUCTURED FORMATION POSITIONING DURING GK_HOLDING:
      // Whenever either GK holds the ball, every outfield player moves strictly into their
      // structured GK distribution lane (CBs wide on edge of box, Midfielders central in open
      // pockets, Forwards near halfway line onside; Opponents drop into structured mid-block).
      if (ball.isHeldByGK) {
        const slot = formation.slots[player.slotIndex] ?? formation.slots[1];
        const isHoldingTeam = ball.heldByGKTeam === teamSide;
        getGKDistributionPosition(slot, teamSide, isHoldingTeam, homeAttacksNorth, _anchor);

        // Enforce onside discipline for forwards waiting upfield
        if (isHoldingTeam) {
          const anchorDepth = _anchor.z * attackDirZ;
          if (anchorDepth > maxOnsideDepth) {
            _anchor.z = maxOnsideDepth * attackDirZ;
          }
        }

        _moveDir.subVectors(_anchor, player.position).setY(0);
        const dist = _moveDir.length();
        if (dist > 0.45) {
          const approach = THREE.MathUtils.clamp((dist - 0.3) / 2.2, 0.4, 1.0);
          _moveDir.divideScalar(dist).multiplyScalar(approach);
        } else {
          _moveDir.set(0, 0, 0);
        }
        const yawToBall = Math.atan2(ball.position.x - player.position.x, ball.position.z - player.position.z);
        player.updateAI(
          dt,
          _moveDir,
          dist > 4.2,
          Math.max(0.95, effectiveSpeedScale),
          dist < 1.8 ? yawToBall : null,
          ball,
          sound,
          false,
          !isHoldingTeam && dist < 1.8
        );
        continue;
      }

      // CLEAN ANIMATED PASS & LOOSE-BALL INTERCEPTION LUNGE:
      // Smooth velocity step-in + athletic reaching leg interception animation (never passive touch-steal!)
      if (
        !teamHasPossession &&
        !ball.goalScoredLock &&
        !ball.outOfBoundsLock &&
        ball.position.y < 0.95 &&
        player.dribbleTouchCooldown <= 0 &&
        !player.isTackling &&
        player.slideRecoveryTimer <= 0 &&
        player.tripFallTimer <= 0
      ) {
        const ballSpd = Math.hypot(ball.velocity.x, ball.velocity.z);
        const distToBall = Math.hypot(ball.position.x - player.position.x, ball.position.z - player.position.z);
        const isIncomingPass = !carrier && ball.lastTouchTeam && ball.lastTouchTeam !== teamSide && ballSpd > 2.4;
        const isLooseClose = !carrier && distToBall <= 1.24;
        if ((isIncomingPass && distToBall <= 1.46) || isLooseClose) {
          const toBallX = ball.position.x - player.position.x;
          const toBallZ = ball.position.z - player.position.z;
          const dLen = Math.hypot(toBallX, toBallZ) || 1;
          const nx = toBallX / dLen;
          const nz = toBallZ / dLen;
          player.velocity.x = THREE.MathUtils.lerp(player.velocity.x, nx * 3.8, 0.55);
          player.velocity.z = THREE.MathUtils.lerp(player.velocity.z, nz * 3.8, 0.55);
          player.facingYaw = Math.atan2(toBallX, toBallZ);
          player.triggerStandingTackleAnim(true);
          ball.velocity.set(player.velocity.x * 0.42, 0.04, player.velocity.z * 0.42);
          ball.spin.set(0, 0, 0);
          ball.lastTouchTeam = player.team;
          ball.lastTouchPlayerId = player.id;
          player.hasBallPossession = true;
          player.possessionGraceTimer = 0.36;
          sound.playBounce(2.7);
          _moveDir.set(nx * 0.42, 0, nz * 0.42);
          player.updateAI(dt, _moveDir, false, effectiveSpeedScale, player.facingYaw, ball, sound, true, false, false);
          continue;
        }
      }

      // 1. If this AI player currently possesses the ball -> run OVR-weighted Ball Carrier Brain
      if (player.hasBallPossession && !ball.goalScoredLock && !ball.outOfBoundsLock) {
        this.runBallCarrierBrain(
          dt,
          player,
          players,
          opponents,
          ball,
          profile,
          effectiveSpeedScale,
          effectiveDecisionInterval,
          isLegend,
          ovrNorm,
          sound,
          homeAttacksNorth,
          onShotTaken,
          onPassAttempt
        );
        continue;
      }

      // 2. STRICTLY 1 PRIMARY PRESSER (plus optional explicit user 2ND DEF button)
      if (player === secondDefPlayer || player === primaryPresser) {
        this.runPrimaryPresser(
          dt,
          player,
          carrier,
          ball,
          effectiveSpeedScale,
          effectiveTackleAggro,
          ovrNorm,
          sound,
          homeAttacksNorth,
          player === secondDefPlayer
        );
        continue;
      }

      // 3. One-Two Pass-and-Go forward sprint run (smooth velocity braking before offside line, zero snapping!)
      if (player.oneTwoRunTimer > 0 && teamHasPossession) {
        exemptSet.add(player.id);
        const playerDepth = player.position.z * attackDirZ;
        if (carrier && carrier.team === teamSide && playerDepth >= maxOnsideDepth - 0.55) {
          const lateralSign = player.position.x >= 0 ? -1 : 1;
          const pullBack = playerDepth > maxOnsideDepth ? -0.55 : -0.22;
          _moveDir.set(lateralSign * 0.72, 0, attackDirZ * pullBack).normalize();
        } else {
          _moveDir.set(0, 0, attackDirZ);
        }
        const yawToBall = Math.atan2(ball.position.x - player.position.x, ball.position.z - player.position.z);
        player.updateAI(
          dt,
          _moveDir,
          playerDepth < maxOnsideDepth - 0.55,
          Math.max(1.02, effectiveSpeedScale + 0.06),
          playerDepth >= maxOnsideDepth - 0.55 ? yawToBall : null,
          ball,
          sound,
          true,
          false
        );
        if (carrier && carrier.team === teamSide) {
          const postDepth = player.position.z * attackDirZ;
          if (postDepth > maxOnsideDepth) {
            player.velocity.z = Math.min(0, player.velocity.z * attackDirZ) * attackDirZ - attackDirZ * 1.4;
          }
        }
        continue;
      }

      // 4. RIGID 100% ZONE-BASED DEFENSIVE & OFFENSIVE ANCHORING (Zero Aimless Wandering)
      const slot = formation.slots[player.slotIndex] ?? formation.slots[1];
      PhysicsEngine.computeRigidZoneBounds(
        slot,
        teamSide,
        ball.position,
        teamHasPossession,
        homeAttacksNorth,
        _zoneBounds
      );
      _anchor.set(_zoneBounds.anchorX, 0, _zoneBounds.anchorZ);

      const isOffBallRunner = activeRunners.has(player.id);
      let isGoalSideMarking = false;

      if (teamHasPossession && carrier) {
        if (isOffBallRunner) {
          // Disciplined forward channel run inside role's offensive zone
          _anchor.z = THREE.MathUtils.clamp(
            _anchor.z + attackDirZ * (3.8 + ovrNorm * 1.6),
            _zoneBounds.minZ,
            _zoneBounds.maxZ
          );
          this.applySupportTriangleOffset(player, carrier, opponents, _anchor);
        } else {
          // Stay locked in offensive passing lane inside own zone
          this.applySupportTriangleOffset(player, carrier, opponents, _anchor);
        }
      } else if (opponentHasPossession && carrier) {
        if (player === laneCoverDefender) {
          // 2nd nearest defender explicitly cuts the nearest passing lane while staying goal-side of carrier
          this.applyPrimaryLaneCover(carrier, opponents, ownGoalZ, _anchor);
          isGoalSideMarking = true;
        } else {
          if (player.role === 'DEF' || player.role === 'CDM') {
            isGoalSideMarking = this.applyGoalSideManMarking(player, carrier, opponents, ownGoalZ, _anchor);
          }
          if (!isGoalSideMarking) {
            this.applyPassingLaneInterceptionOffset(carrier, opponents, _anchor);
          }
        }
        // STRUCTURED GOAL-SIDE CONTAINMENT: non-pressing defenders never run past the ball carrier or abandon own goal
        const ownGoalSign = ownGoalZ >= 0 ? 1 : -1;
        const carrierGoalDist = (ownGoalZ - carrier.position.z) * ownGoalSign;
        const anchorGoalDist = (ownGoalZ - _anchor.z) * ownGoalSign;
        if (player.role === 'DEF' || player.role === 'CDM' || carrierGoalDist < 28.0) {
          const maxForwardFromGoal = Math.max(4.5, carrierGoalDist - 1.4);
          if (anchorGoalDist > maxForwardFromGoal) {
            _anchor.z = ownGoalZ - ownGoalSign * maxForwardFromGoal;
          }
        }
      } else {
        // Loose ball in transit: stay compact & goal-side while shading laterally toward the ball
        const ownGoalSign = ownGoalZ >= 0 ? 1 : -1;
        const ballGoalDist = (ownGoalZ - ball.position.z) * ownGoalSign;
        const anchorGoalDist = (ownGoalZ - _anchor.z) * ownGoalSign;
        if ((player.role === 'DEF' || player.role === 'CDM') && anchorGoalDist > Math.max(5.0, ballGoalDist - 0.8)) {
          _anchor.z = ownGoalZ - ownGoalSign * Math.max(5.0, ballGoalDist - 0.8);
        }
      }

      // Teammate Separation (4.0m Repulsion Steering) before rigid zone clamp
      this.applyTeammateSeparation(player, players, _anchor);

      // HARD RIGID ZONE CLAMP: 100% tactical discipline inside defensive/offensive zone rectangle!
      _anchor.x = THREE.MathUtils.clamp(_anchor.x, _zoneBounds.minX, _zoneBounds.maxX);
      _anchor.z = THREE.MathUtils.clamp(_anchor.z, _zoneBounds.minZ, _zoneBounds.maxZ);

      // STRICT Offside Line Clamp: while our carrier holds the ball, keep attacking off-ball teammates 0.6m onside!
      if (teamHasPossession && carrier && carrier.team === teamSide) {
        const anchorDepth = _anchor.z * attackDirZ;
        if (anchorDepth > maxOnsideDepth) {
          _anchor.z = maxOnsideDepth * attackDirZ;
        }
      }

      // Crisp exponential anchor tracking (zero aimless lag or wandering drift)
      let cached = this.smoothedAnchors.get(player.id);
      if (!cached) {
        cached = _anchor.clone();
        this.smoothedAnchors.set(player.id, cached);
      } else {
        cached.lerp(_anchor, 1 - Math.exp(-10.5 * dt));
      }

      _moveDir.subVectors(cached, player.position).setY(0);
      const dist = _moveDir.length();
      if (dist > 0.35) {
        const approachFactor = THREE.MathUtils.clamp((dist - 0.25) / 1.6, 0.42, 1.0);
        _moveDir.divideScalar(dist).multiplyScalar(approachFactor);
      } else {
        _moveDir.set(0, 0, 0);
      }

      const wantsSprint =
        (isOffBallRunner && dist > 1.8) ||
        (isGoalSideMarking && dist > 2.4) ||
        dist > 5.0;

      // PLAYERS ALWAYS FACE THE BALL:
      // Every zone-holding, shifting, defending, or supporting player keeps torso & eyes locked onto the live ball.
      // Only a full-speed breakaway channel sprinter faces forward while sprinting >4.2m, turning right back to ball on arrival.
      const yawToBall = Math.atan2(ball.position.x - player.position.x, ball.position.z - player.position.z);
      const lookYaw = isOffBallRunner && dist > 4.2 ? null : yawToBall;

      player.updateAI(
        dt,
        _moveDir,
        wantsSprint,
        effectiveSpeedScale,
        lookYaw,
        ball,
        sound,
        true,
        !teamHasPossession && dist < 2.6,
        opponentHasPossession
      );

      // Smooth velocity-only offside brake (never teleports player.position.z)
      if (teamHasPossession && carrier && carrier.team === teamSide) {
        const postDepth = player.position.z * attackDirZ;
        if (postDepth > maxOnsideDepth) {
          player.velocity.z = Math.min(0, player.velocity.z * attackDirZ) * attackDirZ - attackDirZ * 1.4;
        }
      }
    }
  }

  private runBallCarrierBrain(
    dt: number,
    carrier: StickmanPlayer,
    teammates: StickmanPlayer[],
    opponents: StickmanPlayer[],
    ball: Ball,
    profile: DifficultyProfile,
    effectiveSpeedScale: number,
    decisionInterval: number,
    isLegend: boolean,
    ovrNorm: number,
    sound: SoundFX,
    homeAttacksNorth: boolean,
    onShotTaken?: (player: StickmanPlayer, onTarget: boolean) => void,
    onPassAttempt?: (player: StickmanPlayer) => void
  ): void {
    const attacksNorth = carrier.team === 'home' ? homeAttacksNorth : !homeAttacksNorth;
    const oppGoalZ = attacksNorth ? -REGULATION_PITCH.length / 2 : REGULATION_PITCH.length / 2;
    const attackDirZ = attacksNorth ? -1 : 1;

    let timer = (this.decisionTimers.get(carrier.id) ?? 0) - dt;
    if (timer <= 0) {
      // Elite playmakers/strikers react faster
      timer = Math.max(0.2, decisionInterval * (1.08 - ovrNorm * 0.28));
      this.decisionTimers.set(carrier.id, timer);

      const distToGoal = Math.hypot(-carrier.position.x, oppGoalZ - carrier.position.z);
      const finishingNorm = THREE.MathUtils.clamp((carrier.impactStats.finishing - 60) / 39, 0, 1);
      const curveNorm = THREE.MathUtils.clamp((carrier.impactStats.curve - 55) / 44, 0, 1);

      // (a) Disciplined AI shooting: < 16.5m range on 64m 7v7 pitch, clear sightline, facing within ±45°
      const angleToGoal = Math.atan2(0 - carrier.position.x, oppGoalZ - carrier.position.z);
      const facingGoalDiff = Math.abs(wrapAngleRad(angleToGoal - carrier.facingYaw));
      const canShoot =
        distToGoal < 16.5 &&
        facingGoalDiff <= Math.PI / 4 &&
        this.teamShotCooldown[carrier.team] <= 0 &&
        this.hasClearSightline(carrier.position, 0, oppGoalZ, opponents, 1.35);

      if (canShoot) {
        // Check if opposing GK is rushing off the line for intelligent chip selection
        let gkOffLine = 1.5;
        for (const opp of opponents) {
          if (opp.role === 'GK' && !opp.hasRedCard) {
            gkOffLine = Math.abs(opp.position.z - oppGoalZ);
            break;
          }
        }
        const shotKind: ShotKind =
          gkOffLine > 4.8 && distToGoal < 13.5 && Math.random() < 0.45
            ? 'chip'
            : (isLegend || curveNorm > 0.68) && Math.random() < 0.42
              ? 'finesse'
              : 'power';
        const shotPower = THREE.MathUtils.clamp(
          THREE.MathUtils.lerp(0.52, 0.86, finishingNorm * 0.65 + Math.random() * 0.35),
          0.42,
          0.92
        );
        const aiAccuracy = isLegend ? 0.86 : profile.aiDecisionInterval >= 0.48 ? 0.56 : 0.72;
        _toGoal.set(0 - ball.position.x, 0, oppGoalZ - ball.position.z).normalize();

        const shotSol = ShootingSystem.computeShot({
          shooter: carrier,
          ballPos: ball.position,
          aimDir: _toGoal,
          power: shotPower,
          kind: shotKind,
          goalLineZ: oppGoalZ,
          opponents,
          isAI: true,
          aiAccuracy,
        });

        carrier.facingYaw = Math.atan2(shotSol.direction.x, shotSol.direction.z);
        carrier.triggerKickAnim();
        carrier.dribbleTouchCooldown = 0.35;
        this.teamShotCooldown[carrier.team] = 3.2;
        ball.kick(shotSol.velocity, shotSol.spin, carrier.team, carrier.id);
        // Trigger goalkeeper reaction STRICTLY AFTER the shot is launched (zero keeper pre-reaction)
        ball.markShotTriggered(carrier.team, shotSol.shotSuccessProb);
        sound.playKick(shotSol.isPowerShot ? 0.95 : 0.82);
        onShotTaken?.(carrier, shotSol.onTarget);
        return;
      }

      // (b) Tactical Sightline Passing: calibrated natural-pace ground & floating lob passes
      const nearestOppDist = this.getNearestOpponentDistance(carrier.position, opponents);
      const bestOption = this.findBestPassTarget(carrier, teammates, opponents, attackDirZ);
      const passTendency = 0.48 + carrier.attributes.passing * 0.25 + (isLegend ? 0.14 : 0);

      if (bestOption && (nearestOppDist < 3.8 || Math.random() < passTendency)) {
        const bestMate = bestOption.mate;
        const useLobOverBlocker = bestOption.useLob;
        const threadThrough =
          !useLobOverBlocker &&
          carrier.attributes.passing > 0.84 &&
          (bestMate.role === 'FWD' || bestMate.role === 'CAM') &&
          Math.random() < 0.52;

        const leadZ = useLobOverBlocker
          ? attackDirZ * 2.4 + bestMate.velocity.z * 0.28
          : threadThrough
            ? attackDirZ * 4.4
            : bestMate.velocity.z * 0.26;
        const dx = bestMate.position.x + bestMate.velocity.x * 0.26 - carrier.position.x;
        const dz = bestMate.position.z + leadZ - carrier.position.z;
        const dist = Math.hypot(dx, dz) || 1;
        const baseAngle = Math.atan2(dx, dz);
        const jitter = (Math.random() - 0.5) * 2 * profile.passErrorAngleRad * (1 - ovrNorm * 0.65);
        const finalAngle = baseAngle + jitter;

        const passSpeed = useLobOverBlocker
          ? THREE.MathUtils.clamp(dist * 0.34 + 6.4, 8.4, 13.0)
          : threadThrough
            ? THREE.MathUtils.clamp(dist * 0.36 + 6.6, 8.8, 12.8)
            : THREE.MathUtils.clamp(dist * 0.34 + 6.2, 8.2, 12.2);
        const gravMag = Math.abs(BALL_GRAVITY);
        const lobFlightT = THREE.MathUtils.clamp(dist / Math.max(7.2, passSpeed * 0.92), 0.72, 1.28);
        const loftVy = useLobOverBlocker
          ? THREE.MathUtils.clamp(0.5 * gravMag * lobFlightT, 5.4, 9.2)
          : 0.04;

        _kickVel.set(Math.sin(finalAngle) * passSpeed, loftVy, Math.cos(finalAngle) * passSpeed);
        _kickSpin.set(0, 0, useLobOverBlocker ? -4.2 : 0);
        carrier.facingYaw = finalAngle;
        carrier.triggerKickAnim();
        carrier.dribbleTouchCooldown = 0.32;
        if (!useLobOverBlocker && Math.random() < 0.45) {
          carrier.oneTwoRunTimer = 1.4;
        }
        ball.kick(_kickVel, useLobOverBlocker ? _kickSpin : undefined, carrier.team, carrier.id);
        sound.playKick(useLobOverBlocker ? 0.52 : 0.42);
        onPassAttempt?.(carrier);
        return;
      }
    } else {
      this.decisionTimers.set(carrier.id, timer);
    }

    // (c) Dribble toward open space & opponent goal while evading immediate tacklers
    _toGoal.set(0 - carrier.position.x * 0.4, 0, oppGoalZ - carrier.position.z).normalize();
    for (const opp of opponents) {
      const dx = carrier.position.x - opp.position.x;
      const dz = carrier.position.z - opp.position.z;
      const d = Math.hypot(dx, dz);
      if (d < 4.5 && d > 0.1) {
        _toGoal.x += (dx / d) * 0.72;
        _toGoal.z += (dz / d) * 0.32;
      }
    }
    _toGoal.normalize();

    const sprintDribble = this.getNearestOpponentDistance(carrier.position, opponents) > 4.6;
    carrier.updateAI(dt, _toGoal, sprintDribble, effectiveSpeedScale, null, ball, sound, true, false);
  }

  private runPrimaryPresser(
    dt: number,
    presser: StickmanPlayer,
    carrier: StickmanPlayer | null,
    ball: Ball,
    effectiveSpeedScale: number,
    effectiveTackleAggro: number,
    ovrNorm: number,
    sound: SoundFX,
    homeAttacksNorth: boolean,
    aggressiveDoubleTeam = false
  ): void {
    const attacksNorth = presser.team === 'home' ? homeAttacksNorth : !homeAttacksNorth;
    const ownGoalZ = attacksNorth ? REGULATION_PITCH.length / 2 : -REGULATION_PITCH.length / 2;
    const tackleNorm = THREE.MathUtils.clamp((presser.impactStats.standTackle - 55) / 44, 0, 1);

    // Respect protected GK possession: back off outside the 2.5m exclusion zone and never tackle/jump
    if (ball.isHeldByGK && ball.heldByGKTeam !== presser.team) {
      const dx = presser.position.x - ball.position.x;
      const dz = presser.position.z - ball.position.z;
      const dist = Math.hypot(dx, dz) || 1;
      if (dist < 4.2) {
        _moveDir.set(dx / dist, 0, dz / dist);
      } else {
        _moveDir.set(0, 0, 0);
      }
      const lookYaw = Math.atan2(ball.position.x - presser.position.x, ball.position.z - presser.position.z);
      presser.updateAI(dt, _moveDir, false, effectiveSpeedScale * 0.75, lookYaw, ball, sound, false, true);
      return;
    }

    const lookYaw = Math.atan2(ball.position.x - presser.position.x, ball.position.z - presser.position.z);

    if (carrier && carrier.team !== presser.team) {
      // GOAL-SIDE JOCKEY & CONTAINMENT: mirror attacker's lateral movement smoothly without overshooting
      const bufferDist = aggressiveDoubleTeam ? 0.56 : 0.9 - tackleNorm * 0.22;
      _toGoal.set(0 - carrier.position.x, 0, ownGoalZ - carrier.position.z).normalize();
      const jockeyX = carrier.position.x + _toGoal.x * bufferDist + carrier.velocity.x * 0.22;
      const jockeyZ = carrier.position.z + _toGoal.z * bufferDist + carrier.velocity.z * 0.14;

      _moveDir.set(jockeyX - presser.position.x, 0, jockeyZ - presser.position.z);
      const distToJockey = _moveDir.length();
      const distToBall = Math.hypot(ball.position.x - presser.position.x, ball.position.z - presser.position.z);

      // Animated Standing Tackle / Interception Lunge when defender enters ~1.12m reach in front of or beside the ball
      const tackleReach = 1.12 + tackleNorm * 0.16;
      const carrierFwdX = Math.sin(carrier.facingYaw);
      const carrierFwdZ = Math.cos(carrier.facingYaw);
      const relX = presser.position.x - carrier.position.x;
      const relZ = presser.position.z - carrier.position.z;
      const relLen = Math.hypot(relX, relZ) || 1;
      const inFrontOrBeside = (relX * carrierFwdX + relZ * carrierFwdZ) / relLen > -0.3;

      let justWonBall = false;
      if (
        distToBall <= tackleReach &&
        (inFrontOrBeside || distToBall <= 0.88) &&
        ball.position.y < 0.95 &&
        presser.tackleCooldown <= 0
      ) {
        const challengeChance = THREE.MathUtils.clamp(
          effectiveTackleAggro * (1.85 + tackleNorm * 1.1 + ovrNorm * 0.4) * dt * (aggressiveDoubleTeam ? 8.2 : 6.4),
          0.12,
          0.78
        );
        if (Math.random() < challengeChance) {
          _toBall.subVectors(ball.position, presser.position).setY(0).normalize();
          if (Math.random() < 0.86) {
            // Visible athletic Standing Tackle / Interception Lunge (reaches leg cleanly to poke & claim ball!)
            presser.facingYaw = lookYaw;
            presser.velocity.x = THREE.MathUtils.lerp(presser.velocity.x, _toBall.x * 5.2, 0.54);
            presser.velocity.z = THREE.MathUtils.lerp(presser.velocity.z, _toBall.z * 5.2, 0.54);
            presser.triggerStandingTackleAnim(false);
            presser.tackleCooldown = 0.72;
            carrier.dispossess(0.5);
            presser.hasBallPossession = true;
            presser.possessionGraceTimer = 0.36;
            _kickVel.set(_toBall.x * 3.1, 0.06, _toBall.z * 3.1);
            ball.kick(_kickVel, undefined, presser.team, presser.id);
            sound.playBounce(3.4);
            justWonBall = true;
          } else {
            presser.triggerSlideTackle(_toBall);
          }
        }
      }

      if (distToJockey > 0.16) {
        const approachScale = distToJockey < 1.6 ? THREE.MathUtils.clamp(distToJockey / 1.4, 0.36, 1.0) : 1.0;
        _moveDir.divideScalar(distToJockey).multiplyScalar(approachScale);
      } else {
        _moveDir.set(0, 0, 0);
      }

      const isJockeyZone = distToJockey < 2.15 && !aggressiveDoubleTeam;
      const wantsSprint = !isJockeyZone && (aggressiveDoubleTeam || distToJockey > 2.2);
      presser.updateAI(
        dt,
        _moveDir,
        wantsSprint,
        Math.max(1.0, effectiveSpeedScale),
        lookYaw,
        ball,
        sound,
        true,
        isJockeyZone,
        !justWonBall
      );
    } else {
      // HIGH-PRIORITY LOOSE BALL CHASE: smooth sprint directly onto predicted ball path, eyes locked on ball
      const predX = ball.position.x + ball.velocity.x * 0.2;
      const predZ = ball.position.z + ball.velocity.z * 0.2;
      _moveDir.set(predX - presser.position.x, 0, predZ - presser.position.z);
      const dist = _moveDir.length();
      const distToBall = Math.hypot(ball.position.x - presser.position.x, ball.position.z - presser.position.z);
      if (dist > 0.14) _moveDir.divideScalar(dist);
      presser.updateAI(
        dt,
        _moveDir,
        distToBall > 1.25,
        Math.max(1.02, effectiveSpeedScale),
        lookYaw,
        ball,
        sound,
        true,
        false,
        false
      );
    }
  }

  /**
   * 5.0m Teammate Separation Steering: applies smooth repulsion whenever two non-GK
   * teammates approach within 5.0m of each other so players never clump together.
   */
  private applyTeammateSeparation(
    player: StickmanPlayer,
    teammates: StickmanPlayer[],
    anchor: THREE.Vector3
  ): void {
    const MIN_SEP = 4.0;
    let pushX = 0;
    let pushZ = 0;

    for (const mate of teammates) {
      if (mate === player || mate.role === 'GK' || mate.hasRedCard) continue;
      const dx = player.position.x - mate.position.x;
      const dz = player.position.z - mate.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist < MIN_SEP && dist > 0.05) {
        const strength = ((MIN_SEP - dist) / MIN_SEP) * 3.0;
        pushX += (dx / dist) * strength;
        pushZ += (dz / dist) * strength;
      }
    }

    if (pushX !== 0 || pushZ !== 0) {
      anchor.x = THREE.MathUtils.clamp(anchor.x + pushX, -(PITCH_HALF_W - 1.5), PITCH_HALF_W - 1.5);
      anchor.z = THREE.MathUtils.clamp(anchor.z + pushZ, -(PITCH_HALF_L - 2.0), PITCH_HALF_L - 2.0);
    }
  }

  private hasOpenSpaceAhead(
    carrier: StickmanPlayer,
    opponents: StickmanPlayer[],
    attackDirZ: number
  ): boolean {
    for (const opp of opponents) {
      if (opp.role === 'GK' || opp.hasRedCard) continue;
      const dzForward = (opp.position.z - carrier.position.z) * attackDirZ;
      const dxLat = Math.abs(opp.position.x - carrier.position.x);
      if (dzForward > 0.5 && dzForward < 4.2 && dxLat < 2.2) {
        return false;
      }
    }
    return true;
  }

  private applySupportTriangleOffset(
    player: StickmanPlayer,
    carrier: StickmanPlayer,
    opponents: StickmanPlayer[],
    anchor: THREE.Vector3
  ): void {
    const distToCarrier = anchor.distanceTo(carrier.position);
    if (distToCarrier > 18 || distToCarrier < 3.2) return;

    const lineX = anchor.x - carrier.position.x;
    const lineZ = anchor.z - carrier.position.z;
    const lenSq = lineX * lineX + lineZ * lineZ;
    if (lenSq < 1) return;

    for (const opp of opponents) {
      if (opp.role === 'GK') continue;
      const t = THREE.MathUtils.clamp(
        ((opp.position.x - carrier.position.x) * lineX + (opp.position.z - carrier.position.z) * lineZ) / lenSq,
        0,
        1
      );
      const projX = carrier.position.x + lineX * t;
      const projZ = carrier.position.z + lineZ * t;
      const perpDist = Math.hypot(opp.position.x - projX, opp.position.z - projZ);
      if (perpDist < 1.8) {
        const side = player.position.x >= opp.position.x ? 1 : -1;
        anchor.x = THREE.MathUtils.clamp(anchor.x + side * 3.2, -(PITCH_HALF_W - 1.8), PITCH_HALF_W - 1.8);
        break;
      }
    }
  }

  private applyGoalSideManMarking(
    defender: StickmanPlayer,
    carrier: StickmanPlayer,
    opponents: StickmanPlayer[],
    ownGoalZ: number,
    anchor: THREE.Vector3
  ): boolean {
    let assignedAttacker: StickmanPlayer | null = null;
    let bestDist = Infinity;

    for (const opp of opponents) {
      if (opp === carrier || opp.role === 'GK' || opp.hasRedCard) continue;
      const distToZone = opp.position.distanceTo(anchor);
      const distToMe = opp.position.distanceTo(defender.position);
      const scoreDist = distToZone * 0.65 + distToMe * 0.35;
      if (scoreDist < bestDist && distToZone < 10.5) {
        bestDist = scoreDist;
        assignedAttacker = opp;
      }
    }

    if (!assignedAttacker) return false;

    const gx = 0 - assignedAttacker.position.x;
    const gz = ownGoalZ - assignedAttacker.position.z;
    const gLen = Math.hypot(gx, gz) || 1;
    const markX = assignedAttacker.position.x + (gx / gLen) * 1.4;
    const markZ = assignedAttacker.position.z + (gz / gLen) * 1.4;

    const shadeX = THREE.MathUtils.lerp(markX, carrier.position.x, 0.12);
    const shadeZ = THREE.MathUtils.lerp(markZ, carrier.position.z, 0.08);

    anchor.x = THREE.MathUtils.clamp(shadeX, -(PITCH_HALF_W - 1.5), PITCH_HALF_W - 1.5);
    anchor.z = THREE.MathUtils.clamp(shadeZ, -(PITCH_HALF_L - 2.0), PITCH_HALF_L - 2.0);
    return true;
  }

  private applyPassingLaneInterceptionOffset(
    carrier: StickmanPlayer,
    opponents: StickmanPlayer[],
    anchor: THREE.Vector3
  ): void {
    // Find opponent attacker closest to our anchor and shade toward carrier-attacker passing lane
    let nearestAttacker: StickmanPlayer | null = null;
    let minD = Infinity;
    for (const opp of opponents) {
      if (opp === carrier || opp.role === 'GK') continue;
      const d = opp.position.distanceTo(anchor);
      if (d < minD) {
        minD = d;
        nearestAttacker = opp;
      }
    }

    if (nearestAttacker && minD < 16) {
      const laneX = THREE.MathUtils.lerp(nearestAttacker.position.x, carrier.position.x, 0.34);
      const laneZ = THREE.MathUtils.lerp(nearestAttacker.position.z, carrier.position.z, 0.34);
      anchor.x = THREE.MathUtils.lerp(anchor.x, laneX, 0.42);
      anchor.z = THREE.MathUtils.lerp(anchor.z, laneZ, 0.42);
    }
  }

  /**
   * Dedicated 2nd-defender passing-lane screen: intercepts the most dangerous nearby passing
   * option from the ball carrier while maintaining goal-side balance.
   */
  private applyPrimaryLaneCover(
    carrier: StickmanPlayer,
    opponents: StickmanPlayer[],
    ownGoalZ: number,
    anchor: THREE.Vector3
  ): void {
    let bestReceiver: StickmanPlayer | null = null;
    let bestThreat = -Infinity;
    const ownGoalSign = ownGoalZ >= 0 ? 1 : -1;

    for (const opp of opponents) {
      if (opp === carrier || opp.role === 'GK' || opp.hasRedCard) continue;
      const dCarrier = opp.position.distanceTo(carrier.position);
      if (dCarrier < 2.5 || dCarrier > 24.0) continue;
      const distToOwnGoal = (ownGoalZ - opp.position.z) * ownGoalSign;
      const threat = (36 - distToOwnGoal) * 1.1 - dCarrier * 0.45;
      if (threat > bestThreat) {
        bestThreat = threat;
        bestReceiver = opp;
      }
    }

    if (bestReceiver) {
      const laneX = THREE.MathUtils.lerp(bestReceiver.position.x, carrier.position.x, 0.38);
      const laneZ = THREE.MathUtils.lerp(bestReceiver.position.z, carrier.position.z, 0.38);
      anchor.x = THREE.MathUtils.clamp(laneX, -(PITCH_HALF_W - 1.5), PITCH_HALF_W - 1.5);
      anchor.z = THREE.MathUtils.clamp(laneZ, -(PITCH_HALF_L - 2.0), PITCH_HALF_L - 2.0);
    }
  }

  private hasClearSightline(
    from: THREE.Vector3,
    targetX: number,
    targetZ: number,
    opponents: StickmanPlayer[],
    corridorHalfWidth: number
  ): boolean {
    const dx = targetX - from.x;
    const dz = targetZ - from.z;
    const lenSq = dx * dx + dz * dz;
    if (lenSq < 1) return true;

    for (const opp of opponents) {
      if (opp.role === 'GK' || opp.hasRedCard) continue;
      const t = ((opp.position.x - from.x) * dx + (opp.position.z - from.z) * dz) / lenSq;
      if (t <= 0.05 || t >= 0.95) continue;
      const px = from.x + dx * t;
      const pz = from.z + dz * t;
      if (Math.hypot(opp.position.x - px, opp.position.z - pz) < corridorHalfWidth) {
        return false;
      }
    }
    return true;
  }

  private getNearestOpponentDistance(pos: THREE.Vector3, opponents: StickmanPlayer[]): number {
    let minD = Infinity;
    for (const opp of opponents) {
      if (opp.hasRedCard) continue;
      const d = opp.position.distanceTo(pos);
      if (d < minD) minD = d;
    }
    return minD;
  }

  private findBestPassTarget(
    carrier: StickmanPlayer,
    teammates: StickmanPlayer[],
    opponents: StickmanPlayer[],
    attackDirZ: number
  ): { mate: StickmanPlayer; useLob: boolean } | null {
    let best: { mate: StickmanPlayer; useLob: boolean } | null = null;
    let bestScore = -Infinity;

    for (const mate of teammates) {
      if (mate === carrier || mate.role === 'GK' || mate.hasRedCard) continue;
      const dist = mate.position.distanceTo(carrier.position);
      if (dist < 4.5 || dist > 32) continue;

      const forwardGain = (mate.position.z - carrier.position.z) * attackDirZ;
      if (forwardGain <= -3.5) continue;

      const lane = PassingSystem.evaluatePassLane(carrier.position, mate.position, opponents, 1.55);
      const spaceAroundMate = this.getNearestOpponentDistance(mate.position, opponents);

      // If direct ground lane is blocked, consider a crisp Lobbed Pass over the blocker if receiver has space!
      let useLob = false;
      let lanePenalty = 0;
      if (lane.blocked) {
        if (dist >= 11.0 && spaceAroundMate > 2.8 && lane.blockerDist > 2.4 && lane.blockerDist < dist - 2.6) {
          useLob = true;
          lanePenalty = -1.2;
        } else {
          continue;
        }
      }

      const score = forwardGain * 1.15 + spaceAroundMate * 0.85 - dist * 0.22 + lanePenalty;
      if (score > bestScore) {
        bestScore = score;
        best = { mate, useLob };
      }
    }
    return best;
  }
}
