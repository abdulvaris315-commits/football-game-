import * as THREE from 'three';
import type { Ball } from './Ball';
import { PITCH_HALF_L, REGULATION_PITCH } from './Pitch';
import type { StickmanPlayer } from './StickmanPlayer';
import type { SetPieceType, TeamSide } from './types';

export interface PendingAdvantageFoul {
  offender: StickmanPlayer;
  victimTeam: TeamSide;
  spot: THREE.Vector3;
  inPenaltyArea: boolean;
  card: 'Y' | 'R' | null;
}

export interface OffsideInfraction {
  awardedTo: TeamSide;
  spot: THREE.Vector3;
  lineZ: number;
  offendingPlayerName: string;
}

interface PendingOffsideSnapshot {
  attackingTeam: TeamSide;
  passerId: string;
  offsidePlayerIds: Set<string>;
  defenderLineZ: number;
  timer: number;
}

/**
 * Authoritative IFAB Laws of the Game Engine (7v7 Adapted):
 * - Laws 1–4: Substitution budget (max 5 subs), Red Card send-off tracking (min 5 players)
 * - Laws 5–7: Referee Advantage (3.0s yellow ADV window; pulls play back if advantage fails)
 * - Law 8: Strict Center Kick-Off rules
 * - Laws 9–10: 100% Spherical Volume Line verification + Throw-In no-direct-goal guard
 * - Law 11: Real-Time Offside Trap Evaluation & glowing 3D Broadcast Offside Turf Line
 * - Laws 12–17: Fouls, Cards, Free Kicks, Penalties, Throw-Ins, Goal Kicks, Corners
 */
export class RulesEngine {
  public readonly maxSubs = 5; // Official IFAB max 5 substitutions per match
  public homeSubsUsed = 0;
  public awaySubsUsed = 0;

  // Law 5: Advantage state
  public advantageTeam: TeamSide | null = null;
  private advantageTimer = 0;
  private pendingAdvantage: PendingAdvantageFoul | null = null;

  // Law 11: Offside tracking & 3D Turf Line
  private pendingOffside: PendingOffsideSnapshot | null = null;
  public offsideBannerTimer = 0;
  private offsideLineTimer = 0;

  // Law 15: Throw-In direct goal guard (requires second touch before a goal can count)
  public lastRestartWasThrowIn = false;
  public throwInTakerId: string | null = null;

  private readonly offsideLineGroup = new THREE.Group();
  private readonly offsideLineMat: THREE.MeshBasicMaterial;
  private readonly offsideGlowMat: THREE.MeshBasicMaterial;

  // FC Mobile 3D Glowing Ground Directional Kick-Off Aim Arrow + Teammate Snap Ring
  private readonly kickoffAimGroup = new THREE.Group();
  private readonly kickoffShaftMesh: THREE.Mesh;
  private readonly kickoffArrowHeadMesh: THREE.Mesh;
  private readonly kickoffTargetRing: THREE.Mesh;
  private readonly kickoffShaftMat: THREE.MeshBasicMaterial;
  private readonly kickoffHeadMat: THREE.MeshBasicMaterial;
  private readonly kickoffRingMat: THREE.MeshBasicMaterial;
  public kickoffTargetTeammate: StickmanPlayer | null = null;
  private kickoffAimYaw = Math.PI;

  private readonly disposables: Array<{ dispose: () => void }> = [];

  constructor(scene: THREE.Scene) {
    const pitchW = REGULATION_PITCH.width;
    const lineGeo = new THREE.PlaneGeometry(pitchW, 0.22);
    this.offsideLineMat = new THREE.MeshBasicMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const lineMesh = new THREE.Mesh(lineGeo, this.offsideLineMat);
    lineMesh.rotation.x = -Math.PI / 2;
    this.offsideLineGroup.add(lineMesh);

    const glowGeo = new THREE.PlaneGeometry(pitchW, 0.9);
    this.offsideGlowMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.26,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const glowMesh = new THREE.Mesh(glowGeo, this.offsideGlowMat);
    glowMesh.rotation.x = -Math.PI / 2;
    glowMesh.position.y = -0.005;
    this.offsideLineGroup.add(glowMesh);

    this.offsideLineGroup.position.set(0, 0.038, 0);
    this.offsideLineGroup.visible = false;
    scene.add(this.offsideLineGroup);

    // Build sleek FC Mobile 3D Glowing Ground Directional Kick-Off Aim Arrow
    const shaftGeo = new THREE.PlaneGeometry(0.32, 1.0);
    shaftGeo.translate(0, 0.5, 0);
    shaftGeo.rotateX(-Math.PI / 2);
    this.kickoffShaftMat = new THREE.MeshBasicMaterial({
      color: 0x34d399,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.kickoffShaftMesh = new THREE.Mesh(shaftGeo, this.kickoffShaftMat);
    this.kickoffShaftMesh.position.y = 0.045;
    this.kickoffAimGroup.add(this.kickoffShaftMesh);

    const arrowShape = new THREE.Shape();
    arrowShape.moveTo(0, 0.78);
    arrowShape.lineTo(-0.56, -0.18);
    arrowShape.lineTo(0, 0.05);
    arrowShape.lineTo(0.56, -0.18);
    arrowShape.closePath();
    const headGeo = new THREE.ShapeGeometry(arrowShape);
    headGeo.rotateX(-Math.PI / 2);
    this.kickoffHeadMat = new THREE.MeshBasicMaterial({
      color: 0xa7f3d0,
      transparent: true,
      opacity: 0.94,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.kickoffArrowHeadMesh = new THREE.Mesh(headGeo, this.kickoffHeadMat);
    this.kickoffArrowHeadMesh.position.y = 0.05;
    this.kickoffAimGroup.add(this.kickoffArrowHeadMesh);

    const ringGeo = new THREE.RingGeometry(0.68, 0.96, 32);
    ringGeo.rotateX(-Math.PI / 2);
    this.kickoffRingMat = new THREE.MeshBasicMaterial({
      color: 0x34d399,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.kickoffTargetRing = new THREE.Mesh(ringGeo, this.kickoffRingMat);
    this.kickoffTargetRing.position.y = 0.048;
    scene.add(this.kickoffTargetRing);
    this.kickoffTargetRing.visible = false;

    this.kickoffAimGroup.visible = false;
    scene.add(this.kickoffAimGroup);

    this.disposables.push(
      lineGeo,
      this.offsideLineMat,
      glowGeo,
      this.offsideGlowMat,
      shaftGeo,
      this.kickoffShaftMat,
      headGeo,
      this.kickoffHeadMat,
      ringGeo,
      this.kickoffRingMat
    );
  }

  public resetMatch(): void {
    this.homeSubsUsed = 0;
    this.awaySubsUsed = 0;
    this.clearAdvantage();
    this.clearOffside();
    this.offsideBannerTimer = 0;
    this.offsideLineTimer = 0;
    this.offsideLineGroup.visible = false;
    this.hideKickoffAimArrow();
    this.lastRestartWasThrowIn = false;
    this.throwInTakerId = null;
  }

  /**
   * Renders the FC Mobile 3D Glowing Ground Directional Aim Arrow during user Kick-Off,
   * extending from the center spot along the joystick direction and snapping smoothly onto
   * the chosen receiving teammate.
   */
  public updateKickoffAimArrow(
    ballPos: THREE.Vector3,
    worldMoveDir: THREE.Vector3,
    taker: StickmanPlayer,
    teammates: StickmanPlayer[],
    dt: number
  ): StickmanPlayer | null {
    const hasStick = worldMoveDir.lengthSq() > 0.04;
    let aimDirX = Math.sin(this.kickoffAimYaw);
    let aimDirZ = Math.cos(this.kickoffAimYaw);

    if (hasStick) {
      const len = Math.hypot(worldMoveDir.x, worldMoveDir.z) || 1;
      aimDirX = worldMoveDir.x / len;
      aimDirZ = worldMoveDir.z / len;
    }

    // Snap onto best receiving teammate aligned with joystick (or closest partner if neutral)
    let bestMate: StickmanPlayer | null = null;
    let bestScore = -Infinity;
    for (const mate of teammates) {
      if (mate === taker || mate.role === 'GK' || mate.hasRedCard) continue;
      const dx = mate.position.x - ballPos.x;
      const dz = mate.position.z - ballPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 1.1 || dist > 32) continue;

      if (hasStick) {
        const dot = (dx * aimDirX + dz * aimDirZ) / dist;
        if (dot < 0.25) continue;
        const score = dot * 32 - dist * 0.22;
        if (score > bestScore) {
          bestScore = score;
          bestMate = mate;
        }
      } else {
        // Default cleanly to closest supporting kick-off partner
        const score = -dist;
        if (score > bestScore) {
          bestScore = score;
          bestMate = mate;
        }
      }
    }

    // Fallback to nearest outfield teammate if stick pointed toward empty half
    if (!bestMate) {
      let nearestD = Infinity;
      for (const mate of teammates) {
        if (mate === taker || mate.role === 'GK' || mate.hasRedCard) continue;
        const d = Math.hypot(mate.position.x - ballPos.x, mate.position.z - ballPos.z);
        if (d < nearestD) {
          nearestD = d;
          bestMate = mate;
        }
      }
    }

    this.kickoffTargetTeammate = bestMate;

    let targetYaw = hasStick ? Math.atan2(aimDirX, aimDirZ) : taker.facingYaw;
    let arrowLength = 6.2;

    if (bestMate) {
      const dx = bestMate.position.x - ballPos.x;
      const dz = bestMate.position.z - ballPos.z;
      const dist = Math.hypot(dx, dz);
      targetYaw = Math.atan2(dx, dz);
      arrowLength = THREE.MathUtils.clamp(dist - 0.85, 1.35, 18.0);

      const pulse = 1.0 + Math.sin(performance.now() * 0.011) * 0.1;
      this.kickoffTargetRing.visible = true;
      this.kickoffTargetRing.position.set(bestMate.position.x, 0.048, bestMate.position.z);
      this.kickoffTargetRing.scale.setScalar(pulse);
    } else {
      this.kickoffTargetRing.visible = false;
    }

    let yawDiff = targetYaw - this.kickoffAimYaw;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    this.kickoffAimYaw += yawDiff * (1 - Math.exp(-16 * dt));

    this.kickoffAimGroup.visible = true;
    this.kickoffAimGroup.position.set(ballPos.x, 0, ballPos.z);
    // Plane rotated by -PI/2 maps local +Y to -Z; rotateY(yaw + PI) aligns local -Z with (sin(yaw), cos(yaw))
    this.kickoffAimGroup.rotation.y = this.kickoffAimYaw + Math.PI;

    this.kickoffShaftMesh.scale.set(1, 1, arrowLength);
    this.kickoffArrowHeadMesh.position.set(0, 0.05, -arrowLength);
    const glowPulse = 0.72 + Math.sin(performance.now() * 0.012) * 0.16;
    this.kickoffShaftMat.opacity = glowPulse;
    this.kickoffHeadMat.opacity = Math.min(1, glowPulse + 0.18);

    return bestMate;
  }

  public hideKickoffAimArrow(): void {
    this.kickoffAimGroup.visible = false;
    this.kickoffTargetRing.visible = false;
    this.kickoffTargetTeammate = null;
  }

  public canSubstitute(team: TeamSide): boolean {
    return team === 'home' ? this.homeSubsUsed < this.maxSubs : this.awaySubsUsed < this.maxSubs;
  }

  public recordSubstitution(team: TeamSide): void {
    if (team === 'home') this.homeSubsUsed += 1;
    else this.awaySubsUsed += 1;
  }

  public clearAdvantage(): void {
    this.advantageTeam = null;
    this.advantageTimer = 0;
    this.pendingAdvantage = null;
  }

  public clearOffside(): void {
    this.pendingOffside = null;
  }

  public markSetPieceRestart(type: SetPieceType | 'Kick-off', takerId: string | null): void {
    this.clearOffside();
    this.lastRestartWasThrowIn = type === 'Throw-in';
    this.throwInTakerId = type === 'Throw-in' ? takerId : null;
  }

  /**
   * Law 5: Evaluate whether to play Advantage (3.0s) instead of stopping a promising attack.
   * Never plays advantage on a clear penalty inside the box unless the ball is already rolling in.
   */
  public evaluateFoulAdvantage(
    offender: StickmanPlayer,
    victimPos: THREE.Vector3,
    inPenaltyArea: boolean,
    card: 'Y' | 'R' | null,
    possessionSide: TeamSide | null,
    ball: Ball,
    homeAttacksNorth: boolean
  ): boolean {
    const victimTeam: TeamSide = offender.team === 'home' ? 'away' : 'home';
    if (inPenaltyArea) return false; // Always award Law 14 Penalty immediately!

    const victimAttacksNorth = victimTeam === 'home' ? homeAttacksNorth : !homeAttacksNorth;
    const inAttackingHalf = victimAttacksNorth ? ball.position.z < 6 : ball.position.z > -6;
    const ballMovingForward = victimAttacksNorth ? ball.velocity.z < -2.0 : ball.velocity.z > 2.0;

    if (possessionSide === victimTeam && (inAttackingHalf || ballMovingForward)) {
      this.advantageTeam = victimTeam;
      this.advantageTimer = 3.0;
      this.pendingAdvantage = {
        offender,
        victimTeam,
        spot: victimPos.clone(),
        inPenaltyArea,
        card,
      };
      return true;
    }
    return false;
  }

  /**
   * Law 11: Snapshot attacker positions at the exact millisecond a teammate plays a forward pass.
   * Goal Kicks, Throw-Ins, and Corner Kicks are explicitly exempt from Offside.
   */
  public recordPassSnapshot(
    passer: StickmanPlayer,
    attackingSquad: StickmanPlayer[],
    defendingSquad: StickmanPlayer[],
    ballPos: THREE.Vector3,
    homeAttacksNorth: boolean,
    exemptSetPiece = false
  ): void {
    if (exemptSetPiece) {
      this.pendingOffside = null;
      return;
    }

    const attacksNorth = passer.team === 'home' ? homeAttacksNorth : !homeAttacksNorth;

    // Collect active defenders' Z coordinates sorted closest to their own goal line
    const defZs: number[] = [];
    for (const def of defendingSquad) {
      if (def.hasRedCard) continue;
      defZs.push(def.position.z);
    }
    if (defZs.length < 2) {
      this.pendingOffside = null;
      return;
    }

    // If attacking North (-Z), own goal of defenders is -52.5 -> sort ascending (most negative first)
    defZs.sort((a, b) => (attacksNorth ? a - b : b - a));
    const secondLastDefZ = defZs[1];
    // Offside line is the closer to goal line of (second-last defender, ball, halfway line 0)
    const offsideLineZ = attacksNorth
      ? Math.min(0, secondLastDefZ, ballPos.z)
      : Math.max(0, secondLastDefZ, ballPos.z);

    const flagged = new Set<string>();
    const margin = 0.35; // fair video-referee tolerance

    for (const mate of attackingSquad) {
      if (mate === passer || mate.role === 'GK' || mate.hasRedCard) continue;
      const inOppHalf = attacksNorth ? mate.position.z < -0.2 : mate.position.z > 0.2;
      if (!inOppHalf) continue;

      const isAheadOfLine = attacksNorth
        ? mate.position.z < offsideLineZ - margin
        : mate.position.z > offsideLineZ + margin;

      if (isAheadOfLine) {
        flagged.add(mate.id);
      }
    }

    if (flagged.size > 0) {
      this.pendingOffside = {
        attackingTeam: passer.team,
        passerId: passer.id,
        offsidePlayerIds: flagged,
        defenderLineZ: offsideLineZ,
        timer: 2.6,
      };
    } else {
      this.pendingOffside = null;
    }
  }

  public update(
    dt: number,
    ball: Ball,
    homePlayers: StickmanPlayer[],
    awayPlayers: StickmanPlayer[],
    possessionSide: TeamSide | null
  ): {
    pullBackFoul: PendingAdvantageFoul | null;
    offside: OffsideInfraction | null;
  } {
    let pullBackFoul: PendingAdvantageFoul | null = null;
    let offside: OffsideInfraction | null = null;

    // 1. Update Offside broadcast turf line & banner timers
    if (this.offsideBannerTimer > 0) {
      this.offsideBannerTimer = Math.max(0, this.offsideBannerTimer - dt);
    }
    if (this.offsideLineTimer > 0) {
      this.offsideLineTimer = Math.max(0, this.offsideLineTimer - dt);
      this.offsideLineGroup.visible = true;
      const fade = Math.min(1, this.offsideLineTimer / 0.4);
      this.offsideLineMat.opacity = 0.92 * fade;
      this.offsideGlowMat.opacity = 0.28 * fade;
    } else {
      this.offsideLineGroup.visible = false;
    }

    // Clear Throw-In direct-goal flag once any player other than taker touches ball
    if (
      this.lastRestartWasThrowIn &&
      ball.lastTouchPlayerId &&
      ball.lastTouchPlayerId !== this.throwInTakerId
    ) {
      this.lastRestartWasThrowIn = false;
      this.throwInTakerId = null;
    }

    // 2. Step Advantage Window (Law 5)
    if (this.advantageTeam && this.pendingAdvantage) {
      this.advantageTimer -= dt;
      const lostPossession = possessionSide !== null && possessionSide !== this.advantageTeam;
      if (lostPossession) {
        pullBackFoul = this.pendingAdvantage;
        this.clearAdvantage();
      } else if (this.advantageTimer <= 0) {
        this.clearAdvantage();
      }
    }

    // 3. Evaluate Active Offside Involvement (Law 11)
    if (this.pendingOffside && !ball.goalScoredLock && !ball.outOfBoundsLock) {
      this.pendingOffside.timer -= dt;
      if (this.pendingOffside.timer <= 0) {
        this.pendingOffside = null;
      } else if (ball.lastTouchTeam && ball.lastTouchTeam !== this.pendingOffside.attackingTeam) {
        // Defender intercepted or cleared -> offside phase ends
        this.pendingOffside = null;
      } else {
        const attackers =
          this.pendingOffside.attackingTeam === 'home' ? homePlayers : awayPlayers;
        for (const atk of attackers) {
          if (!this.pendingOffside.offsidePlayerIds.has(atk.id)) continue;
          const touchedBall = ball.lastTouchPlayerId === atk.id && atk.id !== this.pendingOffside.passerId;
          const distToBall = Math.hypot(atk.position.x - ball.position.x, atk.position.z - ball.position.z);
          const interfering = distToBall < 1.35 && ball.position.y < 1.75;

          if (touchedBall || interfering) {
            const defendingTeam: TeamSide =
              this.pendingOffside.attackingTeam === 'home' ? 'away' : 'home';
            offside = {
              awardedTo: defendingTeam,
              spot: atk.position.clone().setY(ball.radius),
              lineZ: this.pendingOffside.defenderLineZ,
              offendingPlayerName: atk.displayName,
            };
            this.showOffsideLine(this.pendingOffside.defenderLineZ);
            this.pendingOffside = null;
            break;
          }
        }
      }
    }

    return { pullBackFoul, offside };
  }

  /**
   * Deterministic Goal-Line Offside Verification:
   * Called the exact millisecond a goal crosses the line to cancel goals scored or
   * interfered with by a flagged offside attacker on the preceding pass.
   */
  public checkOffsideOnGoal(
    scoringTeam: TeamSide,
    scorerId: string | null,
    homePlayers: StickmanPlayer[],
    awayPlayers: StickmanPlayer[]
  ): OffsideInfraction | null {
    if (!this.pendingOffside || this.pendingOffside.attackingTeam !== scoringTeam) {
      return null;
    }
    const attackers = scoringTeam === 'home' ? homePlayers : awayPlayers;
    for (const atk of attackers) {
      if (!this.pendingOffside.offsidePlayerIds.has(atk.id)) continue;
      if (scorerId === atk.id && atk.id !== this.pendingOffside.passerId) {
        const defendingTeam: TeamSide = scoringTeam === 'home' ? 'away' : 'home';
        const lineZ = this.pendingOffside.defenderLineZ;
        this.showOffsideLine(lineZ);
        this.pendingOffside = null;
        return {
          awardedTo: defendingTeam,
          spot: atk.position.clone().setY(0.22),
          lineZ,
          offendingPlayerName: atk.displayName,
        };
      }
    }
    return null;
  }

  public showOffsideLine(z: number): void {
    this.offsideLineGroup.position.set(0, 0.042, THREE.MathUtils.clamp(z, -PITCH_HALF_L, PITCH_HALF_L));
    this.offsideLineMat.opacity = 0.96;
    this.offsideGlowMat.opacity = 0.34;
    this.offsideLineGroup.visible = true;
    this.offsideLineTimer = 1.45;
    this.offsideBannerTimer = 1.45;
  }

  public tickOffsideVisualsOnly(dt: number): void {
    if (this.offsideBannerTimer > 0) {
      this.offsideBannerTimer = Math.max(0, this.offsideBannerTimer - dt);
    }
    if (this.offsideLineTimer > 0) {
      this.offsideLineTimer = Math.max(0, this.offsideLineTimer - dt);
      this.offsideLineGroup.visible = true;
      const fade = Math.min(1, this.offsideLineTimer / 0.28);
      this.offsideLineMat.opacity = 0.96 * fade;
      this.offsideGlowMat.opacity = 0.34 * fade;
    } else {
      this.offsideLineGroup.visible = false;
    }
  }

  public hideVisuals(): void {
    this.offsideLineGroup.visible = false;
    this.offsideLineTimer = 0;
    this.offsideBannerTimer = 0;
    this.hideKickoffAimArrow();
  }

  public dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
