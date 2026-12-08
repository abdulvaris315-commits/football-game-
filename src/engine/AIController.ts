import * as THREE from 'three';
import { BALL_AIR_DRAG, type Ball } from './Ball';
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
const _predPassPos = new THREE.Vector3();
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
    secondDefPlayer: StickmanPlayer | null = null,
    onStandingTackleFoul?: (offender: StickmanPlayer, victim: StickmanPlayer) => void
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
          ? 0.48
          : profile.tackleAggression;
    const effectiveDecisionInterval =
      teamSide === 'home' && isAmateur
        ? 0.34
        : teamSide === 'away' && isAmateur
          ? 0.56
          : profile.aiDecisionInterval;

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

    // STRUCTURED DEFENSIVE PRESSING & PASSING-LANE COVER:
    // Strictly 1 Primary Presser (skipped if user-controlled teammate is already engaging within 5.6m!)
    // plus 1 Secondary Lane-Cover Defender cutting the nearest passing lane. Everyone else holds shape!
    const interceptX = ball.position.x + ball.velocity.x * 0.2;
    const interceptZ = ball.position.z + ball.velocity.z * 0.2;
    let primaryPresser: StickmanPlayer | null = null;
    let primaryPresserDist = Infinity;
    let laneCoverDefender: StickmanPlayer | null = null;
    let laneCoverDist = Infinity;

    let userAlreadyPressing = false;
    if (!teamHasPossession && !ball.isHeldByGK) {
      for (const p of players) {
        if (p.isControlled && !p.hasRedCard && p.role !== 'GK') {
          const dUser = Math.hypot(p.position.x - interceptX, p.position.z - interceptZ);
          if (dUser < 5.6) {
            userAlreadyPressing = true;
          }
          break;
        }
      }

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

      if (userAlreadyPressing && opponentHasPossession) {
        // User is already pressing the carrier: demote nearest AI to lane-cover so 2 defenders never crowd the ball!
        laneCoverDefender = primaryPresser;
        primaryPresser = null;
      }

      if (primaryPresser) {
        exemptSet.add(primaryPresser.id);
      }
      if (laneCoverDefender && !opponentHasPossession) {
        // On a loose ball, only the single closest player chases; everyone else holds tactical structure
        laneCoverDefender = null;
      }
    }
    if (secondDefPlayer) {
      exemptSet.add(secondDefPlayer.id);
    }

    // ACTIVE AI PASS RECEIVER ANTICIPATION:
    // Whenever a teammate pass or through ball is in flight toward our team, actively steer the intended
    // receiver onto the ball's exact predicted intercept spot (exempting them from zone clamping!).
    let incomingReceiver: StickmanPlayer | null = null;
    if (
      !carrier &&
      ball.activePassTeam === teamSide &&
      ball.activePassTimer > 0 &&
      !ball.isHeldByGK &&
      !ball.goalScoredLock &&
      !ball.outOfBoundsLock
    ) {
      if (ball.activePassReceiverId) {
        for (const p of players) {
          if (p.id === ball.activePassReceiverId && p.role !== 'GK' && !p.isControlled && !p.hasRedCard) {
            incomingReceiver = p;
            break;
          }
        }
      }
      if (!incomingReceiver) {
        // Free directional pass into space -> select closest eligible outfield teammate to landing zone
        let bestDist = 16.0;
        for (const p of players) {
          if (p.role === 'GK' || p.isControlled || p.hasRedCard || p.id === ball.lastTouchPlayerId) continue;
          const d = Math.hypot(
            p.position.x - ball.activePassTargetPos.x,
            p.position.z - ball.activePassTargetPos.z
          );
          if (d < bestDist) {
            bestDist = d;
            incomingReceiver = p;
          }
        }
      }
      if (incomingReceiver) {
        exemptSet.add(incomingReceiver.id);
      }
    }

    const attacksNorth = teamSide === 'home' ? homeAttacksNorth : !homeAttacksNorth;
    const attackDirZ = attacksNorth ? -1 : 1;
    const ownGoalZ = attacksNorth ? REGULATION_PITCH.length / 2 : -REGULATION_PITCH.length / 2;
    const ownGoalSign = ownGoalZ >= 0 ? 1 : -1;

    // Active Offside Discipline: compute opponent's 2nd-last defender line (plus ball Z & halfway line)
    // and keep attacking AI runners strictly 0.65m onside until the ball is kicked!
    const oppDepths: number[] = [];
    const oppDefXs: number[] = [];
    for (const opp of opponents) {
      if (opp.hasRedCard) continue;
      oppDepths.push(opp.position.z * attackDirZ);
      if (opp.role === 'DEF' || opp.role === 'CDM') {
        oppDefXs.push(opp.position.x);
      }
    }
    oppDepths.sort((a, b) => b - a);
    const secondLastDefDepth = oppDepths.length >= 2 ? oppDepths[1] : oppDepths[0] ?? (PITCH_HALF_L - 6.0);
    const ballDepth = ball.position.z * attackDirZ;
    const maxOnsideDepth = Math.max(0, Math.max(secondLastDefDepth, ballDepth) - 0.65);

    // Find widest horizontal channel gap between opponent defenders for diagonal runs
    oppDefXs.sort((a, b) => a - b);
    let bestChannelX = 0;
    let widestGap = 0;
    const leftEdge = -(PITCH_HALF_W - 4.0);
    const rightEdge = PITCH_HALF_W - 4.0;
    let prevX = leftEdge;
    for (let i = 0; i <= oppDefXs.length; i++) {
      const curX = i < oppDefXs.length ? oppDefXs[i] : rightEdge;
      const gap = curX - prevX;
      if (gap > widestGap) {
        widestGap = gap;
        bestChannelX = (prevX + curX) * 0.5;
      }
      prevX = curX;
    }

    // Unified Compact Defensive Line Height (keeps defenders moving together as a coherent backline)
    const ballGoalDist = (ownGoalZ - ball.position.z) * ownGoalSign;
    const desiredBacklineFromGoal = teamHasPossession
      ? THREE.MathUtils.clamp(ballGoalDist * 0.56, 12.0, 31.0)
      : THREE.MathUtils.clamp(ballGoalDist * 0.62 - 2.4, 7.5, 25.5);
    const unifiedBacklineZ = ownGoalZ - ownGoalSign * desiredBacklineFromGoal;

    // Context-Triggered Dynamic Off-Ball Runs (up to 2 purposeful attacking runners + 1 short midfield outlet):
    // Triggers whenever our team has possession so forwards attack channels, wingers stretch flanks,
    // and midfielders check into safe short-passing pockets!
    const activeRunners = new Map<string, 'channel' | 'wide_stretch'>();
    let shortOutletMidId: string | null = null;

    if (teamHasPossession && carrier && carrier.team === teamSide) {
      const carrierNotBackwards = Math.cos(carrier.facingYaw) * attackDirZ > -0.25;
      const runnerCandidates: Array<{ p: StickmanPlayer; score: number; kind: 'channel' | 'wide_stretch' }> = [];
      let bestOutletScore = -Infinity;

      for (const p of players) {
        if (p === carrier || p.role === 'GK' || p.isControlled || p.hasRedCard) continue;
        const dist = p.position.distanceTo(carrier.position);
        const slot = formation.slots[p.slotIndex] ?? formation.slots[1];
        const isWide = Math.abs(slot.nx) >= 0.42;

        // Midfield short-passing triangle candidate (5.5m–18m away)
        if ((p.role === 'MID' || p.role === 'CDM' || p.role === 'CAM') && dist >= 5.5 && dist <= 18.0) {
          const oppSpace = this.getNearestOpponentDistance(p.position, opponents);
          const outletScore = oppSpace * 1.4 - Math.abs(dist - 10.5) * 0.45 + (p.role === 'MID' ? 1.2 : 0.6);
          if (outletScore > bestOutletScore) {
            bestOutletScore = outletScore;
            shortOutletMidId = p.id;
          }
        }

        // Attacking channel / wide-stretch runner candidates
        if ((p.role === 'FWD' || p.role === 'CAM' || (p.role === 'MID' && isWide)) && dist >= 4.0 && dist <= 30.0) {
          const forwardRel = (p.position.z - carrier.position.z) * attackDirZ;
          const oppSpace = this.getNearestOpponentDistance(p.position, opponents);
          const kind: 'channel' | 'wide_stretch' =
            isWide && Math.abs(carrier.position.x - p.position.x) > 5.0 ? 'wide_stretch' : 'channel';
          const roleBonus = p.role === 'FWD' ? 6.5 : p.role === 'CAM' ? 4.0 : 2.2;
          runnerCandidates.push({
            p,
            kind,
            score: roleBonus + forwardRel * 0.4 + oppSpace * 0.5,
          });
        }
      }

      if (carrierNotBackwards) {
        runnerCandidates.sort((a, b) => b.score - a.score);
        const maxRunners = carrier.position.z * attackDirZ > -10 ? 2 : 1;
        for (let i = 0; i < Math.min(maxRunners, runnerCandidates.length); i++) {
          const cand = runnerCandidates[i];
          activeRunners.set(cand.p.id, cand.kind);
          exemptSet.add(cand.p.id); // Exempt purposeful attacking runners from rear zone braking!
        }
      }
    }

    // Deduplicate man-marking assignments per frame so two defenders NEVER stack onto the same attacker!
    const assignedMarks = new Set<string>();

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
      // Teammates spread out into passing lanes cleanly away from the holding GK; opponents drop into mid-block.
      if (ball.isHeldByGK) {
        const slot = formation.slots[player.slotIndex] ?? formation.slots[1];
        const isHoldingTeam = ball.heldByGKTeam === teamSide;
        getGKDistributionPosition(slot, teamSide, isHoldingTeam, homeAttacksNorth, _anchor);

        // Guarantee teammates never crowd within 4.5m of the holding GK
        const dxGk = _anchor.x - ball.position.x;
        const dzGk = _anchor.z - ball.position.z;
        const distGk = Math.hypot(dxGk, dzGk);
        if (distGk < 4.5) {
          const pushDirX = distGk > 0.1 ? dxGk / distGk : (slot.nx >= 0 ? 1 : -1);
          const pushDirZ = distGk > 0.1 ? dzGk / distGk : attackDirZ;
          _anchor.x = THREE.MathUtils.clamp(ball.position.x + pushDirX * 5.2, -(PITCH_HALF_W - 2.0), PITCH_HALF_W - 2.0);
          _anchor.z = THREE.MathUtils.clamp(ball.position.z + pushDirZ * 5.2, -(PITCH_HALF_L - 2.5), PITCH_HALF_L - 2.5);
        }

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

      // TIMING- & POSITION-DEPENDENT PASS / LOOSE-BALL INTERCEPTION:
      // Requires ball within realistic leg reach, defender not recovering, and proper angle/speed check
      // (prevents unrealistic 100% vacuum interceptions from behind the back or on blistering shots!).
      if (
        !teamHasPossession &&
        !ball.goalScoredLock &&
        !ball.outOfBoundsLock &&
        ball.position.y < 0.88 &&
        player.dribbleTouchCooldown <= 0 &&
        player.tackleMissRecoveryTimer <= 0 &&
        !player.isTackling &&
        player.slideRecoveryTimer <= 0 &&
        player.tripFallTimer <= 0
      ) {
        const ballSpd = Math.hypot(ball.velocity.x, ball.velocity.z);
        const toBallX = ball.position.x - player.position.x;
        const toBallZ = ball.position.z - player.position.z;
        const distToBall = Math.hypot(toBallX, toBallZ);
        const fwdX = Math.sin(player.facingYaw);
        const fwdZ = Math.cos(player.facingYaw);
        const facingBallDot = distToBall > 0.05 ? (toBallX * fwdX + toBallZ * fwdZ) / distToBall : 1;
        const awarenessNorm = THREE.MathUtils.clamp((player.impactStats.awareness - 55) / 44, 0, 1);

        // Only allow interception if player is facing toward/sideways to ball and ball isn't a rocket shot (>17.5 m/s)
        const isIncomingPass =
          !carrier &&
          ball.lastTouchTeam &&
          ball.lastTouchTeam !== teamSide &&
          ballSpd > 2.2 &&
          ballSpd < 17.5 &&
          facingBallDot > -0.15;
        const isLooseClose = !carrier && (player === primaryPresser || distToBall <= 1.05) && distToBall <= 1.2;
        const interceptReach = 1.02 + awarenessNorm * 0.24;

        if ((isIncomingPass && distToBall <= interceptReach) || isLooseClose) {
          const dLen = distToBall || 1;
          const nx = toBallX / dLen;
          const nz = toBallZ / dLen;
          const cushionKeep = THREE.MathUtils.clamp(1.0 - (ballSpd - 8.5) * 0.05, 0.45, 0.92);
          player.velocity.x = THREE.MathUtils.lerp(player.velocity.x, nx * 3.4, 0.5);
          player.velocity.z = THREE.MathUtils.lerp(player.velocity.z, nz * 3.4, 0.5);
          player.facingYaw = Math.atan2(toBallX, toBallZ);
          player.triggerStandingTackleAnim(true);
          ball.velocity.set(
            player.velocity.x * 0.45 + ball.velocity.x * (1 - cushionKeep) * 0.35,
            0.05,
            player.velocity.z * 0.45 + ball.velocity.z * (1 - cushionKeep) * 0.35
          );
          ball.spin.set(0, 0, 0);
          ball.lastTouchTeam = player.team;
          ball.lastTouchPlayerId = player.id;
          player.hasBallPossession = true;
          player.possessionGraceTimer = 0.34;
          sound.playBounce(2.6);
          _moveDir.set(nx * 0.4, 0, nz * 0.4);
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

      // 1b. ACTIVE PASS RECEIVER ANTICIPATION: meet incoming passes/through balls cleanly in stride!
      if (player === incomingReceiver) {
        const isAerial = ball.position.y > 0.65 || ball.velocity.y > 1.2;
        let interceptX: number;
        let interceptZ: number;
        if (isAerial) {
          const g = Math.abs(ball.gravityAccel);
          const h = Math.max(0, ball.position.y - 0.48);
          const disc = ball.velocity.y * ball.velocity.y + 2 * g * h;
          const tAir = THREE.MathUtils.clamp((ball.velocity.y + Math.sqrt(Math.max(0, disc))) / g, 0.1, 1.4);
          const horizDragDist = (1 - Math.exp(-BALL_AIR_DRAG * tAir)) / BALL_AIR_DRAG;
          interceptX = THREE.MathUtils.clamp(
            ball.position.x + ball.velocity.x * horizDragDist,
            -(PITCH_HALF_W - 0.9),
            PITCH_HALF_W - 0.9
          );
          interceptZ = THREE.MathUtils.clamp(
            ball.position.z + ball.velocity.z * horizDragDist,
            -(PITCH_HALF_L - 1.1),
            PITCH_HALF_L - 1.1
          );
        } else {
          const distToBallNow = Math.hypot(
            ball.position.x - player.position.x,
            ball.position.z - player.position.z
          );
          const ballSpd = Math.hypot(ball.velocity.x, ball.velocity.z);
          const tGround = THREE.MathUtils.clamp(distToBallNow / Math.max(6.4, ballSpd + 4.4), 0.08, 0.72);
          ball.predictGroundPosition(tGround, _predPassPos);
          if (ball.activePassIsThrough && distToBallNow > 4.5) {
            _predPassPos.x = THREE.MathUtils.lerp(_predPassPos.x, ball.activePassTargetPos.x, 0.42);
            _predPassPos.z = THREE.MathUtils.lerp(_predPassPos.z, ball.activePassTargetPos.z, 0.42);
          }
          interceptX = THREE.MathUtils.clamp(_predPassPos.x, -(PITCH_HALF_W - 0.9), PITCH_HALF_W - 0.9);
          interceptZ = THREE.MathUtils.clamp(_predPassPos.z, -(PITCH_HALF_L - 1.1), PITCH_HALF_L - 1.1);
        }

        const ix = interceptX - player.position.x;
        const iz = interceptZ - player.position.z;
        const iDist = Math.hypot(ix, iz);
        const yawToBall = Math.atan2(ball.position.x - player.position.x, ball.position.z - player.position.z);
        if (iDist > 0.28) {
          const approachMag = THREE.MathUtils.clamp(iDist / 1.25, 0.42, 1.0);
          _moveDir.set((ix / iDist) * approachMag, 0, (iz / iDist) * approachMag);
        } else {
          _moveDir.set(0, 0, 0);
        }
        const wantsSprint = ball.activePassIsThrough ? iDist > 1.6 : iDist > 2.6;
        player.updateAI(
          dt,
          _moveDir,
          wantsSprint,
          Math.max(1.02, effectiveSpeedScale + 0.04),
          iDist < 2.4 ? yawToBall : null,
          ball,
          sound,
          true,
          false,
          false,
          opponents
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
          player === secondDefPlayer,
          onStandingTackleFoul,
          opponents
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

      // 4. ROLE-INTELLIGENT POSITIONING, SUPPORT RUNS & DEFENSIVE STRUCTURE
      const slot = formation.slots[player.slotIndex] ?? formation.slots[1];
      const isWideSlot = Math.abs(slot.nx) >= 0.42;
      const signX = attacksNorth ? 1 : -1;
      PhysicsEngine.computeRigidZoneBounds(
        slot,
        teamSide,
        ball.position,
        teamHasPossession,
        homeAttacksNorth,
        _zoneBounds
      );
      _anchor.set(_zoneBounds.anchorX, 0, _zoneBounds.anchorZ);

      const runnerKind = activeRunners.get(player.id);
      const isOffBallRunner = runnerKind !== undefined;
      let isGoalSideMarking = false;

      if (teamHasPossession && carrier) {
        if (runnerKind === 'channel') {
          // Forward / Diagonal run into the widest open channel between opposing defenders (strictly onside!)
          const targetRunDepth = Math.min(maxOnsideDepth - 0.15, Math.max(ballDepth + 8.5, secondLastDefDepth - 0.8));
          _anchor.z = THREE.MathUtils.clamp(targetRunDepth * attackDirZ, -(PITCH_HALF_L - 2.5), PITCH_HALF_L - 2.5);
          const diagX =
            Math.abs(bestChannelX - carrier.position.x) > 3.5
              ? THREE.MathUtils.lerp(_anchor.x, bestChannelX, 0.58)
              : THREE.MathUtils.clamp(
                  carrier.position.x + (player.position.x >= carrier.position.x ? 6.5 : -6.5),
                  -(PITCH_HALF_W - 2.8),
                  PITCH_HALF_W - 2.8
                );
          _anchor.x = THREE.MathUtils.clamp(diagX, -(PITCH_HALF_W - 2.2), PITCH_HALF_W - 2.2);
          this.applySupportTriangleOffset(player, carrier, opponents, _anchor);
        } else if (runnerKind === 'wide_stretch') {
          // Wingers hold/exploit wide channels & push ahead of the ball to offer diagonal switches or overlaps
          const wingSign = Math.sign(slot.nx * signX) || (player.position.x >= 0 ? 1 : -1);
          _anchor.x = wingSign * (PITCH_HALF_W - 3.6);
          const wingPushDepth = Math.min(maxOnsideDepth - 0.25, ballDepth + 7.2 + ovrNorm * 2.5);
          _anchor.z = THREE.MathUtils.clamp(wingPushDepth * attackDirZ, -(PITCH_HALF_L - 3.0), PITCH_HALF_L - 3.0);
          this.applySupportTriangleOffset(player, carrier, opponents, _anchor);
        } else if (player.id === shortOutletMidId) {
          // Midfielder actively checks into a clean short-passing pocket (8–12m from carrier) to form a passing triangle
          const sideSign =
            Math.abs(carrier.position.x) > 5.0
              ? -Math.sign(carrier.position.x)
              : player.position.x >= carrier.position.x
                ? 1
                : -1;
          const pocketX = THREE.MathUtils.clamp(
            carrier.position.x + sideSign * 7.8,
            -(PITCH_HALF_W - 2.8),
            PITCH_HALF_W - 2.8
          );
          const pocketZ = THREE.MathUtils.clamp(
            carrier.position.z + attackDirZ * 5.2,
            -(PITCH_HALF_L - 4.0),
            PITCH_HALF_L - 4.0
          );
          _anchor.x = THREE.MathUtils.lerp(_anchor.x, pocketX, 0.65);
          _anchor.z = THREE.MathUtils.lerp(_anchor.z, pocketZ, 0.62);
          this.applySupportTriangleOffset(player, carrier, opponents, _anchor);
        } else if (player.role === 'DEF') {
          // Defenders hold a clean, compact rest-defense backline ready to recycle or stop counters
          _anchor.z = THREE.MathUtils.lerp(_anchor.z, unifiedBacklineZ, 0.62);
          this.applySupportTriangleOffset(player, carrier, opponents, _anchor);
        } else {
          if (isWideSlot) {
            const wingSign = Math.sign(slot.nx * signX) || 1;
            _anchor.x = THREE.MathUtils.lerp(_anchor.x, wingSign * (PITCH_HALF_W - 4.2), 0.45);
          }
          this.applySupportTriangleOffset(player, carrier, opponents, _anchor);
        }
      } else if (opponentHasPossession && carrier) {
        if (player === laneCoverDefender) {
          // 2nd nearest defender explicitly screens the most dangerous passing lane while staying goal-side
          this.applyPrimaryLaneCover(carrier, opponents, ownGoalZ, _anchor);
          isGoalSideMarking = true;
        } else {
          if (player.role === 'DEF' || player.role === 'CDM') {
            isGoalSideMarking = this.applyGoalSideManMarking(
              player,
              carrier,
              opponents,
              ownGoalZ,
              _anchor,
              assignedMarks
            );
            if (player.role === 'DEF') {
              _anchor.z = THREE.MathUtils.lerp(_anchor.z, unifiedBacklineZ, isGoalSideMarking ? 0.35 : 0.68);
            }
          }
          if (!isGoalSideMarking) {
            this.applyPassingLaneInterceptionOffset(carrier, opponents, _anchor);
          }
        }
        // STRUCTURED GOAL-SIDE CONTAINMENT: non-pressing defenders never chase past the ball carrier or abandon own goal
        const carrierGoalDist = (ownGoalZ - carrier.position.z) * ownGoalSign;
        const anchorGoalDist = (ownGoalZ - _anchor.z) * ownGoalSign;
        if (player.role === 'DEF' || player.role === 'CDM' || carrierGoalDist < 28.0) {
          const maxForwardFromGoal = Math.max(4.5, carrierGoalDist - 1.6);
          if (anchorGoalDist > maxForwardFromGoal) {
            _anchor.z = ownGoalZ - ownGoalSign * maxForwardFromGoal;
          }
        }
        // ANTI-CROWDING RING: non-pressing teammates must NEVER drift within 4.8m of the opponent ball carrier!
        const dxCar = _anchor.x - carrier.position.x;
        const dzCar = _anchor.z - carrier.position.z;
        const distCar = Math.hypot(dxCar, dzCar);
        if (distCar < 4.8 && distCar > 0.05) {
          const push = (4.8 - distCar) / distCar;
          _anchor.x = THREE.MathUtils.clamp(_anchor.x + dxCar * push, -(PITCH_HALF_W - 1.6), PITCH_HALF_W - 1.6);
          _anchor.z = THREE.MathUtils.clamp(_anchor.z + dzCar * push, -(PITCH_HALF_L - 2.0), PITCH_HALF_L - 2.0);
        }
      } else {
        // Loose ball in transit: hold compact defensive line & shape rather than collapsing onto ball
        const anchorGoalDist = (ownGoalZ - _anchor.z) * ownGoalSign;
        if (player.role === 'DEF') {
          _anchor.z = THREE.MathUtils.lerp(_anchor.z, unifiedBacklineZ, 0.55);
        } else if (player.role === 'CDM' && anchorGoalDist > Math.max(5.5, ballGoalDist - 1.0)) {
          _anchor.z = ownGoalZ - ownGoalSign * Math.max(5.5, ballGoalDist - 1.0);
        }
      }

      // Clamp non-runner players to zone corridor FIRST, then apply teammate separation AFTER so separation holds!
      if (!isOffBallRunner) {
        _anchor.x = THREE.MathUtils.clamp(_anchor.x, _zoneBounds.minX, _zoneBounds.maxX);
        _anchor.z = THREE.MathUtils.clamp(_anchor.z, _zoneBounds.minZ, _zoneBounds.maxZ);
      }

      // Teammate Tactical Spacing (5.2m repulsion AFTER zone clamp so players never clump!)
      this.applyTeammateSeparation(player, players, _anchor);

      // STRICT Offside Line Clamp: while our carrier holds the ball, keep attacking off-ball teammates 0.65m onside!
      if (teamHasPossession && carrier && carrier.team === teamSide) {
        const anchorDepth = _anchor.z * attackDirZ;
        if (anchorDepth > maxOnsideDepth) {
          _anchor.z = maxOnsideDepth * attackDirZ;
        }
      }

      // Smooth exponential anchor tracking (responsive without twitchy jitter)
      let cached = this.smoothedAnchors.get(player.id);
      if (!cached) {
        cached = _anchor.clone();
        this.smoothedAnchors.set(player.id, cached);
      } else {
        cached.lerp(_anchor, 1 - Math.exp(-9.5 * dt));
      }

      _moveDir.subVectors(cached, player.position).setY(0);
      const dist = _moveDir.length();
      if (dist > 0.35) {
        const approachFactor = THREE.MathUtils.clamp((dist - 0.25) / 1.7, 0.4, 1.0);
        _moveDir.divideScalar(dist).multiplyScalar(approachFactor);
      } else {
        _moveDir.set(0, 0, 0);
      }

      const yawToBall = Math.atan2(ball.position.x - player.position.x, ball.position.z - player.position.z);
      const wantsSprint =
        (isOffBallRunner && dist > 2.2) ||
        (!teamHasPossession && dist > 5.8) ||
        (teamHasPossession && dist > 7.4);

      const moveSpeedScale = isOffBallRunner
        ? Math.max(1.02, effectiveSpeedScale + 0.05)
        : effectiveSpeedScale * (wantsSprint ? 1.0 : 0.94);

      const shouldJockey =
        !teamHasPossession &&
        (isGoalSideMarking || player.role === 'DEF' || player.role === 'CDM') &&
        dist < 2.2;

      const lookYaw = wantsSprint && dist > 4.2 ? null : yawToBall;

      player.updateAI(
        dt,
        _moveDir,
        wantsSprint,
        moveSpeedScale,
        lookYaw,
        ball,
        sound,
        true,
        shouldJockey,
        opponentHasPossession,
        opponents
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
      timer = Math.max(0.22, decisionInterval * (1.06 - ovrNorm * 0.26));
      this.decisionTimers.set(carrier.id, timer);

      const distToGoal = Math.hypot(-carrier.position.x, oppGoalZ - carrier.position.z);
      const finishingNorm = THREE.MathUtils.clamp((carrier.impactStats.finishing - 60) / 39, 0, 1);
      const curveNorm = THREE.MathUtils.clamp((carrier.impactStats.curve - 55) / 44, 0, 1);

      // (a) Intelligent Attacking Shooting:
      // Evaluate 3 goal target corridors (left corner, center, right corner) up to 18.5m so angled box shots
      // and open-corner chances are taken decisively by both Home and Away AI!
      const angleToGoal = Math.atan2(0 - carrier.position.x, oppGoalZ - carrier.position.z);
      const facingGoalDiff = Math.abs(wrapAngleRad(angleToGoal - carrier.facingYaw));
      const hasOpenGoalLane =
        this.hasClearSightline(carrier.position, 0, oppGoalZ, opponents, 0.95) ||
        this.hasClearSightline(carrier.position, -2.55, oppGoalZ, opponents, 0.92) ||
        this.hasClearSightline(carrier.position, 2.55, oppGoalZ, opponents, 0.92);
      const acuteAngleOk = Math.abs(carrier.position.x) < Math.abs(oppGoalZ - carrier.position.z) * 1.15 + 4.0;
      const canShoot =
        distToGoal < 18.5 &&
        acuteAngleOk &&
        facingGoalDiff <= Math.PI * 0.42 &&
        this.teamShotCooldown[carrier.team] <= 0 &&
        hasOpenGoalLane;

      if (canShoot) {
        let gkOffLine = 1.5;
        for (const opp of opponents) {
          if (opp.role === 'GK' && !opp.hasRedCard) {
            gkOffLine = Math.abs(opp.position.z - oppGoalZ);
            break;
          }
        }
        const shotKind: ShotKind =
          gkOffLine > 4.6 && distToGoal < 14.0 && Math.random() < 0.42
            ? 'chip'
            : (isLegend || curveNorm > 0.65) && Math.random() < 0.44
              ? 'finesse'
              : 'power';
        const shotPower = THREE.MathUtils.clamp(
          THREE.MathUtils.lerp(0.56, 0.88, finishingNorm * 0.65 + Math.random() * 0.35),
          0.46,
          0.92
        );
        const aiAccuracy = isLegend ? 0.86 : profile.aiDecisionInterval >= 0.48 ? 0.62 : 0.76;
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
        this.teamShotCooldown[carrier.team] = 2.6;
        ball.kick(shotSol.velocity, shotSol.spin, carrier.team, carrier.id);
        // Trigger goalkeeper reaction STRICTLY AFTER the shot is launched (zero keeper pre-reaction)
        ball.markShotTriggered(carrier.team, shotSol.shotSuccessProb);
        sound.playKick(shotSol.isPowerShot ? 0.95 : 0.82);
        onShotTaken?.(carrier, shotSol.onTarget);
        return;
      }

      // (b) Intelligent Physics-Calibrated Passing Selection:
      // Evaluates forward options, wide switches, through runs, and safe pressured recycling passes
      // using the exact Ball.ts-calibrated PassingSystem.computeAIPass solver!
      const nearestOppDist = this.getNearestOpponentDistance(carrier.position, opponents);
      const underPressure = nearestOppDist < 3.2;
      const spaceAheadToDrive = this.hasOpenSpaceAhead(carrier, opponents, attackDirZ);
      const bestOption = this.findBestPassTarget(carrier, teammates, opponents, attackDirZ, underPressure);
      const inFinalThird = distToGoal < 20.5;
      const driveHoldFactor = inFinalThird && spaceAheadToDrive && nearestOppDist > 3.6 ? 0.42 : 1.0;
      const passTendency = (0.44 + carrier.attributes.passing * 0.24 + (isLegend ? 0.12 : 0)) * driveHoldFactor;

      if (bestOption && (underPressure || Math.random() < passTendency)) {
        const bestMate = bestOption.mate;
        const useLobOverBlocker = bestOption.useLob;
        const rawDist = bestMate.position.distanceTo(carrier.position);
        const threadThrough =
          !useLobOverBlocker &&
          carrier.attributes.passing > 0.74 &&
          (bestMate.role === 'FWD' || bestMate.role === 'CAM') &&
          bestOption.spaceAroundMate > 2.5 &&
          (bestMate.position.z - carrier.position.z) * attackDirZ > 2.5 &&
          Math.random() < 0.48;

        const aiPassMode: 'short' | 'long' | 'through' | 'lob' = useLobOverBlocker
          ? 'lob'
          : threadThrough
            ? 'through'
            : rawDist >= 14.5
              ? 'long'
              : 'short';

        const pressureErr = nearestOppDist < 2.2 ? (1 - nearestOppDist / 2.2) * 0.048 : 0;
        const jitter =
          (Math.random() - 0.5) * 2 * (profile.passErrorAngleRad * (0.82 - ovrNorm * 0.55) + pressureErr);

        const aiSol = PassingSystem.computeAIPass(
          carrier,
          ball.position,
          bestMate,
          aiPassMode,
          opponents,
          homeAttacksNorth,
          jitter
        );

        _kickSpin.set(0, 0, aiPassMode === 'lob' ? -4.2 : 0);
        carrier.facingYaw = Math.atan2(aiSol.direction.x, aiSol.direction.z);
        carrier.triggerKickAnim();
        carrier.dribbleTouchCooldown = 0.34;
        if (aiPassMode !== 'lob' && Math.random() < 0.42) {
          carrier.oneTwoRunTimer = 1.4;
        }
        ball.kick(aiSol.velocity, aiPassMode === 'lob' ? _kickSpin : undefined, carrier.team, carrier.id);
        const tx = aiSol.targetPoint?.x ?? bestMate.position.x;
        const tz = aiSol.targetPoint?.z ?? bestMate.position.z;
        ball.markPassInFlight(
          carrier.team,
          bestMate.id,
          tx,
          tz,
          aiPassMode === 'through',
          Math.max(1.25, (aiSol.flightTime ?? 1.0) + 0.55)
        );
        sound.playKick(aiPassMode === 'lob' || aiPassMode === 'long' ? 0.54 : 0.42);
        onPassAttempt?.(carrier);
        return;
      }
    } else {
      this.decisionTimers.set(carrier.id, timer);
    }

    // (c) Dribble toward open space & opponent goal while evading immediate tacklers
    _toGoal.set(0 - carrier.position.x * 0.42, 0, oppGoalZ - carrier.position.z).normalize();
    for (const opp of opponents) {
      if (opp.hasRedCard) continue;
      const dx = carrier.position.x - opp.position.x;
      const dz = carrier.position.z - opp.position.z;
      const d = Math.hypot(dx, dz);
      if (d < 4.5 && d > 0.1) {
        _toGoal.x += (dx / d) * 0.78;
        _toGoal.z += (dz / d) * 0.32;
      }
    }
    _toGoal.normalize();

    const sprintDribble = this.getNearestOpponentDistance(carrier.position, opponents) > 4.4;
    carrier.updateAI(dt, _toGoal, sprintDribble, effectiveSpeedScale, null, ball, sound, true, false, false, opponents);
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
    aggressiveDoubleTeam = false,
    onStandingTackleFoul?: (offender: StickmanPlayer, victim: StickmanPlayer) => void,
    opponents: StickmanPlayer[] = []
  ): void {
    const attacksNorth = presser.team === 'home' ? homeAttacksNorth : !homeAttacksNorth;
    const ownGoalZ = attacksNorth ? REGULATION_PITCH.length / 2 : -REGULATION_PITCH.length / 2;
    const tackleNorm = THREE.MathUtils.clamp((presser.impactStats.standTackle - 55) / 44, 0, 1);

    // Respect protected GK possession: back off outside the 4.4m exclusion zone and never tackle/jump
    if (ball.isHeldByGK && ball.heldByGKTeam !== presser.team) {
      const dx = presser.position.x - ball.position.x;
      const dz = presser.position.z - ball.position.z;
      const dist = Math.hypot(dx, dz) || 1;
      if (dist < 4.4) {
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
      const bufferDist = aggressiveDoubleTeam ? 0.64 : 1.02 - tackleNorm * 0.2;
      _toGoal.set(0 - carrier.position.x, 0, ownGoalZ - carrier.position.z).normalize();
      const jockeyX = carrier.position.x + _toGoal.x * bufferDist + carrier.velocity.x * 0.22;
      const jockeyZ = carrier.position.z + _toGoal.z * bufferDist + carrier.velocity.z * 0.14;

      _moveDir.set(jockeyX - presser.position.x, 0, jockeyZ - presser.position.z);
      const distToJockey = _moveDir.length();
      const distToBall = Math.hypot(ball.position.x - presser.position.x, ball.position.z - presser.position.z);

      // ANGLE-, DISTANCE- & TIMING-DEPENDENT TACKLE RESOLUTION:
      // Clean front/side challenges win ball with crisp physical release; poorly angled/timed challenges miss
      // (putting defender into recovery window!) or commit a realistic foul from behind!
      const tackleReach = 1.1 + tackleNorm * 0.16;
      const carrierFwdX = Math.sin(carrier.facingYaw);
      const carrierFwdZ = Math.cos(carrier.facingYaw);
      const relX = presser.position.x - carrier.position.x;
      const relZ = presser.position.z - carrier.position.z;
      const relLen = Math.hypot(relX, relZ) || 1;
      const angleDot = (relX * carrierFwdX + relZ * carrierFwdZ) / relLen; // +1 = front, 0 = side, -1 = behind
      const isFromBehind = angleDot < -0.45;
      const inGoodAngle = angleDot > -0.25;

      let justWonBall = false;
      if (
        distToBall <= tackleReach + 0.14 &&
        ball.position.y < 0.92 &&
        presser.tackleCooldown <= 0 &&
        presser.tackleMissRecoveryTimer <= 0
      ) {
        const challengeChance = THREE.MathUtils.clamp(
          effectiveTackleAggro * (1.65 + tackleNorm * 0.95 + ovrNorm * 0.35) * dt * (aggressiveDoubleTeam ? 7.2 : 5.4),
          0.08,
          0.62
        );
        if (Math.random() < challengeChance) {
          _toBall.subVectors(ball.position, presser.position).setY(0).normalize();
          const carrierDribNorm = THREE.MathUtils.clamp((carrier.impactStats.dribbling - 55) / 44, 0, 1);
          const carrierBalNorm = THREE.MathUtils.clamp((carrier.impactStats.balance - 55) / 44, 0, 1);
          const angleBonus = inGoodAngle ? 0.24 : isFromBehind ? -0.34 : 0.04;
          const distBonus = THREE.MathUtils.clamp((tackleReach - distToBall) * 0.38, -0.22, 0.2);
          const winProb = THREE.MathUtils.clamp(
            0.52 + (tackleNorm - carrierDribNorm * 0.65 - carrierBalNorm * 0.25) * 0.34 + angleBonus + distBonus,
            0.14,
            0.88
          );

          if (Math.random() > 0.84) {
            presser.triggerSlideTackle(_toBall);
          } else {
            presser.facingYaw = lookYaw;
            presser.triggerStandingTackleAnim(false);
            presser.tackleCooldown = 0.85;

            if (Math.random() < winProb && distToBall <= tackleReach) {
              presser.velocity.x = THREE.MathUtils.lerp(presser.velocity.x, _toBall.x * 4.6, 0.48);
              presser.velocity.z = THREE.MathUtils.lerp(presser.velocity.z, _toBall.z * 4.6, 0.48);
              carrier.dispossess(0.56, _toBall.x, _toBall.z);
              presser.hasBallPossession = true;
              presser.possessionGraceTimer = 0.34;
              const releaseSpd = 3.4 + tackleNorm * 1.4;
              _kickVel.set(_toBall.x * releaseSpd, 0.1, _toBall.z * releaseSpd);
              ball.kick(_kickVel, undefined, presser.team, presser.id);
              sound.playBounce(3.4);
              justWonBall = true;
            } else {
              // Missed standing tackle -> defender stumbles into 0.44s recovery window!
              presser.tackleMissRecoveryTimer = 0.44;
              presser.velocity.multiplyScalar(0.52);
              const distToCarrier = Math.hypot(relX, relZ);
              if (isFromBehind && distToCarrier < 1.25 && Math.random() < 0.45) {
                carrier.triggerTripFall();
                onStandingTackleFoul?.(presser, carrier);
              }
            }
          }
        }
      }

      if (distToJockey > 0.18) {
        const approachScale = distToJockey < 1.6 ? THREE.MathUtils.clamp(distToJockey / 1.4, 0.36, 1.0) : 1.0;
        _moveDir.divideScalar(distToJockey).multiplyScalar(approachScale);
      } else {
        _moveDir.set(0, 0, 0);
      }

      const isJockeyZone = distToJockey < 2.25 && !aggressiveDoubleTeam;
      const wantsSprint = !isJockeyZone && (aggressiveDoubleTeam || distToJockey > 2.3);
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
        !justWonBall,
        opponents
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
        false,
        opponents
      );
    }
  }

  /**
   * 5.2m Teammate Tactical Spacing: applies smooth repulsion AFTER zone clamping
   * whenever two outfield teammates approach within 5.2m so teammates spread naturally across the pitch.
   */
  private applyTeammateSeparation(
    player: StickmanPlayer,
    teammates: StickmanPlayer[],
    anchor: THREE.Vector3
  ): void {
    const MIN_SEP = 5.2;
    let pushX = 0;
    let pushZ = 0;

    for (const mate of teammates) {
      if (mate === player || mate.role === 'GK' || mate.hasRedCard) continue;
      const dx = anchor.x - mate.position.x;
      const dz = anchor.z - mate.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist < MIN_SEP && dist > 0.05) {
        const strength = ((MIN_SEP - dist) / MIN_SEP) * 3.8;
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
      if (dzForward > 0.5 && dzForward < 4.5 && dxLat < 2.2) {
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
    if (distToCarrier > 20 || distToCarrier < 3.6) return;

    const lineX = anchor.x - carrier.position.x;
    const lineZ = anchor.z - carrier.position.z;
    const lenSq = lineX * lineX + lineZ * lineZ;
    if (lenSq < 1) return;

    for (const opp of opponents) {
      if (opp.role === 'GK' || opp.hasRedCard) continue;
      const t = THREE.MathUtils.clamp(
        ((opp.position.x - carrier.position.x) * lineX + (opp.position.z - carrier.position.z) * lineZ) / lenSq,
        0,
        1
      );
      const projX = carrier.position.x + lineX * t;
      const projZ = carrier.position.z + lineZ * t;
      const perpDist = Math.hypot(opp.position.x - projX, opp.position.z - projZ);
      if (perpDist < 2.0) {
        const side = player.position.x >= opp.position.x ? 1 : -1;
        anchor.x = THREE.MathUtils.clamp(anchor.x + side * 3.6, -(PITCH_HALF_W - 1.8), PITCH_HALF_W - 1.8);
        break;
      }
    }
  }

  private applyGoalSideManMarking(
    defender: StickmanPlayer,
    carrier: StickmanPlayer,
    opponents: StickmanPlayer[],
    ownGoalZ: number,
    anchor: THREE.Vector3,
    assignedMarks: Set<string>
  ): boolean {
    let assignedAttacker: StickmanPlayer | null = null;
    let bestDist = Infinity;

    for (const opp of opponents) {
      if (opp === carrier || opp.role === 'GK' || opp.hasRedCard || assignedMarks.has(opp.id)) continue;
      const distToZone = opp.position.distanceTo(anchor);
      const distToMe = opp.position.distanceTo(defender.position);
      const scoreDist = distToZone * 0.65 + distToMe * 0.35;
      if (scoreDist < bestDist && distToZone < 10.5) {
        bestDist = scoreDist;
        assignedAttacker = opp;
      }
    }

    if (!assignedAttacker) return false;
    assignedMarks.add(assignedAttacker.id);

    const gx = 0 - assignedAttacker.position.x;
    const gz = ownGoalZ - assignedAttacker.position.z;
    const gLen = Math.hypot(gx, gz) || 1;
    const markX = assignedAttacker.position.x + (gx / gLen) * 1.55;
    const markZ = assignedAttacker.position.z + (gz / gLen) * 1.55;

    const shadeX = THREE.MathUtils.lerp(markX, carrier.position.x, 0.08);
    const shadeZ = THREE.MathUtils.lerp(markZ, carrier.position.z, 0.06);

    anchor.x = THREE.MathUtils.clamp(shadeX, -(PITCH_HALF_W - 1.5), PITCH_HALF_W - 1.5);
    anchor.z = THREE.MathUtils.clamp(shadeZ, -(PITCH_HALF_L - 2.0), PITCH_HALF_L - 2.0);
    return true;
  }

  private applyPassingLaneInterceptionOffset(
    carrier: StickmanPlayer,
    opponents: StickmanPlayer[],
    anchor: THREE.Vector3
  ): void {
    // Gently shade toward nearest unmarked opponent's passing lane WITHOUT pulling into ball cluster
    let nearestAttacker: StickmanPlayer | null = null;
    let minD = Infinity;
    for (const opp of opponents) {
      if (opp === carrier || opp.role === 'GK' || opp.hasRedCard) continue;
      const d = opp.position.distanceTo(anchor);
      if (d < minD) {
        minD = d;
        nearestAttacker = opp;
      }
    }

    if (nearestAttacker && minD < 14) {
      const laneX = THREE.MathUtils.lerp(nearestAttacker.position.x, carrier.position.x, 0.22);
      const laneZ = THREE.MathUtils.lerp(nearestAttacker.position.z, carrier.position.z, 0.22);
      anchor.x = THREE.MathUtils.lerp(anchor.x, laneX, 0.28);
      anchor.z = THREE.MathUtils.lerp(anchor.z, laneZ, 0.28);
    }
  }

  /**
   * Dedicated 2nd-defender passing-lane screen: intercepts the most dangerous nearby passing
   * option from the ball carrier while maintaining goal-side balance and staying clear of the presser.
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
      if (dCarrier < 4.5 || dCarrier > 24.0) continue;
      const distToOwnGoal = (ownGoalZ - opp.position.z) * ownGoalSign;
      const threat = (36 - distToOwnGoal) * 1.1 - dCarrier * 0.4;
      if (threat > bestThreat) {
        bestThreat = threat;
        bestReceiver = opp;
      }
    }

    if (bestReceiver) {
      const laneX = THREE.MathUtils.lerp(bestReceiver.position.x, carrier.position.x, 0.34);
      const laneZ = THREE.MathUtils.lerp(bestReceiver.position.z, carrier.position.z, 0.34);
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
      if (t <= 0.06 || t >= 0.94) continue;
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
    attackDirZ: number,
    underPressure = false
  ): { mate: StickmanPlayer; useLob: boolean; spaceAroundMate: number } | null {
    let best: { mate: StickmanPlayer; useLob: boolean; spaceAroundMate: number } | null = null;
    let bestScore = -Infinity;
    const minForwardGain = underPressure ? -14.0 : -4.5;

    for (const mate of teammates) {
      if (mate === carrier || mate.role === 'GK' || mate.hasRedCard) continue;
      const dist = mate.position.distanceTo(carrier.position);
      if (dist < 4.2 || dist > 33.0) continue;

      const forwardGain = (mate.position.z - carrier.position.z) * attackDirZ;
      if (forwardGain <= minForwardGain) continue;

      const lane = PassingSystem.evaluatePassLane(carrier.position, mate.position, opponents, 1.28);
      const spaceAroundMate = this.getNearestOpponentDistance(mate.position, opponents);

      if (spaceAroundMate < 1.65 && forwardGain < 3.0) continue;

      let useLob = false;
      let lanePenalty = 0;
      if (lane.blocked) {
        if (dist >= 10.5 && spaceAroundMate > 2.8 && lane.blockerDist > 2.4 && lane.blockerDist < dist - 2.6) {
          useLob = true;
          lanePenalty = -1.2;
        } else {
          continue;
        }
      }

      const openBonus = spaceAroundMate < 2.2 ? -4.5 : Math.min(spaceAroundMate, 7.5) * 1.2;
      const movingIntoSpaceBonus =
        mate.velocity.z * attackDirZ > 1.8 && spaceAroundMate > 2.4 ? 2.4 : 0;
      // Reward switching play to a winger holding width in open space
      const wideSwitchBonus =
        Math.abs(mate.position.x) > 11.0 &&
        Math.abs(mate.position.x - carrier.position.x) > 10.0 &&
        spaceAroundMate > 3.6
          ? 2.2
          : 0;
      const forwardWeight = underPressure ? 0.55 : 0.95;
      const score =
        forwardGain * forwardWeight +
        openBonus +
        movingIntoSpaceBonus +
        wideSwitchBonus -
        Math.abs(dist - 13.0) * 0.16 +
        lanePenalty;

      if (score > bestScore) {
        bestScore = score;
        best = { mate, useLob, spaceAroundMate };
      }
    }
    return best;
  }
}
