import * as THREE from 'three';
import type { Ball } from './Ball';
import type { DifficultyProfile } from './Formations';
import { PassingSystem } from './PassingSystem';
import type { PhysicsEngine } from './PhysicsEngine';
import { PENALTY_BOX_DEPTH, PENALTY_BOX_HALF_W, PITCH_HALF_L, PITCH_HALF_W, REGULATION_PITCH } from './Pitch';
import type { SoundFX } from './SoundFX';
import type { StickmanPlayer } from './StickmanPlayer';
import type { InputState } from './types';

const _predGoalPos = new THREE.Vector3();
const _targetPos = new THREE.Vector3();
const _moveDir = new THREE.Vector3();
const _kickVel = new THREE.Vector3();
const _glovePos = new THREE.Vector3();
const _chestPos = new THREE.Vector3();
const _aimDir = new THREE.Vector3();
const _parrySpin = new THREE.Vector3();

type GKState = 'positioning' | 'reacting' | 'diving' | 'holding' | 'charging';

export interface GKUserControlContext {
  active: boolean;
  input: InputState;
  worldMoveDir: THREE.Vector3;
  physics?: PhysicsEngine;
  onDistribute?: (mode: 'kick' | 'throw' | 'drop', receiver: StickmanPlayer | null) => void;
}

/**
 * Predictive Jumping & Catching Goalkeeper + Protected Unstealable Possession:
 * 1. Explosive Vertical Jump & High Catch when predicted targetY is 1.6m–2.9m
 * 2. Full-Stretch Hands-First Diagonal Dive & Catch/Parry using live glove bone hitboxes
 * 3. Aggressive 1v1 Box Charge to smother loose balls / through-balls in the danger zone
 * 4. Protected Unstealable GK Holding State (2.5m physical exclusion zone + 6.0s user box locomotion
 *    with dedicated KICK punt, THROW bowl/overarm, and DROP BALL distribution + 3D punt landing dot)
 */
export class GoalkeeperAI {
  public readonly player: StickmanPlayer;
  private goalZ: number;
  private inwardSign: number; // -1 for South (+52.5 -> faces -Z), +1 for North (-52.5 -> faces +Z)
  private baseYaw: number;

  private state: GKState = 'positioning';
  private reactionTimer = 0;
  private lastReactedShotId = 0;
  private diveTargetX = 0;
  private diveTargetY = 1.0;
  private holdTimer = 0;
  private postReleaseProtectTimer = 0;
  private saveCooldown = 0;
  public rushTimer = 0;

  constructor(player: StickmanPlayer) {
    this.player = player;
    const defendsNorth = player.team !== 'home';
    this.goalZ = defendsNorth ? -REGULATION_PITCH.length / 2 : REGULATION_PITCH.length / 2;
    this.inwardSign = defendsNorth ? 1 : -1;
    this.baseYaw = defendsNorth ? 0 : Math.PI;
  }

  public get isHoldingBall(): boolean {
    return this.state === 'holding';
  }

  public get holdTimeRemaining(): number {
    return this.state === 'holding' ? Math.max(0, this.holdTimer) : 0;
  }

  public setDefendingNorth(defendsNorth: boolean): void {
    this.goalZ = defendsNorth ? -REGULATION_PITCH.length / 2 : REGULATION_PITCH.length / 2;
    this.inwardSign = defendsNorth ? 1 : -1;
    this.baseYaw = defendsNorth ? 0 : Math.PI;
  }

  public triggerRush(): void {
    if (this.state === 'holding' || this.player.isDiving) return;
    this.rushTimer = 1.8;
  }

  public reset(): void {
    this.state = 'positioning';
    this.reactionTimer = 0;
    this.lastReactedShotId = 0;
    this.holdTimer = 0;
    this.saveCooldown = 0;
    this.rushTimer = 0;
    this.player.reset(
      new THREE.Vector3(0, 0, this.goalZ + this.inwardSign * 1.8),
      this.baseYaw
    );
  }

  public update(
    dt: number,
    ball: Ball,
    teammates: StickmanPlayer[],
    profile: DifficultyProfile,
    sound: SoundFX,
    onSave?: (gk: StickmanPlayer) => void,
    opponents: StickmanPlayer[] = [],
    userControl?: GKUserControlContext
  ): void {
    if (this.saveCooldown > 0) this.saveCooldown = Math.max(0, this.saveCooldown - dt);
    if (this.rushTimer > 0) this.rushTimer = Math.max(0, this.rushTimer - dt);
    if (this.postReleaseProtectTimer > 0) {
      this.postReleaseProtectTimer = Math.max(0, this.postReleaseProtectTimer - dt);
      // Smooth outward velocity repulsion (zero teleporting!) so pressing attackers never body-block GK release
      const steerBlend = 1 - Math.exp(-16 * dt);
      for (const opp of opponents) {
        if (opp.hasRedCard) continue;
        const dx = opp.position.x - this.player.position.x;
        const dz = opp.position.z - this.player.position.z;
        const d = Math.hypot(dx, dz);
        if (d < 2.5) {
          const nx = d > 0.01 ? dx / d : 0;
          const nz = d > 0.01 ? dz / d : this.inwardSign;
          const repelSpd = THREE.MathUtils.clamp((2.5 - d) * 5.2, 1.8, 6.2);
          opp.velocity.x = THREE.MathUtils.lerp(opp.velocity.x, nx * repelSpd, steerBlend);
          opp.velocity.z = THREE.MathUtils.lerp(opp.velocity.z, nz * repelSpd, steerBlend);
          opp.dribbleTouchCooldown = Math.max(opp.dribbleTouchCooldown, 0.25);
        }
      }
    }

    // 1. Protected Unstealable GK Holding State (3.4m smooth velocity exclusion zone + user box locomotion)
    if (this.state === 'holding') {
      this.holdTimer = Math.max(0, this.holdTimer - dt);
      ball.isHeldByGK = true;
      ball.heldByGKTeam = this.player.team;
      ball.velocity.set(0, 0, 0);
      ball.spin.set(0, 0, 0);
      ball.lastTouchTeam = this.player.team;
      ball.lastTouchPlayerId = this.player.id;

      // Enforce 3.4m physical exclusion zone via smooth outward velocity steering (NEVER teleport opponents!)
      const holdBlend = 1 - Math.exp(-18 * dt);
      for (const opp of opponents) {
        if (opp.hasRedCard) continue;
        const dx = opp.position.x - this.player.position.x;
        const dz = opp.position.z - this.player.position.z;
        const d = Math.hypot(dx, dz);
        if (d < 3.4) {
          const nx = d > 0.01 ? dx / d : 0;
          const nz = d > 0.01 ? dz / d : this.inwardSign;
          const outSpd = THREE.MathUtils.clamp((3.45 - d) * 4.8, 2.2, 6.8);
          opp.velocity.x = THREE.MathUtils.lerp(opp.velocity.x, nx * outSpd, holdBlend);
          opp.velocity.z = THREE.MathUtils.lerp(opp.velocity.z, nz * outSpd, holdBlend);
          opp.jumpTimer = 0;
          opp.isTackling = false;
          opp.tackleTimer = 0;
          opp.hasBallPossession = false;
          opp.dribbleTouchCooldown = Math.max(opp.dribbleTouchCooldown, 0.35);
        }
      }

      // 7v7 penalty area boundaries for this GK (12m deep x 24m wide)
      const minX = -(PENALTY_BOX_HALF_W - 1.2);
      const maxX = PENALTY_BOX_HALF_W - 1.2;
      const boxEdgeZ = PITCH_HALF_L - PENALTY_BOX_DEPTH + 0.8;
      const goalMarginZ = PITCH_HALF_L - 1.2;
      const minZ = this.inwardSign > 0 ? -goalMarginZ : boxEdgeZ;
      const maxZ = this.inwardSign > 0 ? -boxEdgeZ : goalMarginZ;

      if (userControl?.active) {
        const moveInput = userControl.worldMoveDir;
        const hasStick = moveInput.lengthSq() > 0.02;
        if (hasStick) {
          // Aim downfield biased by stick direction (clamped so GK looks upfield when holding)
          const aimX = moveInput.x;
          const aimZ =
            moveInput.z * this.inwardSign > -0.25 ? moveInput.z : this.inwardSign * 0.4;
          const len = Math.hypot(aimX, aimZ) || 1;
          _aimDir.set(aimX / len, 0, aimZ / len);
        } else {
          _aimDir.set(0, 0, this.inwardSign);
        }

        const lookYaw = Math.atan2(_aimDir.x, _aimDir.z);
        this.player.updateGKHoldingWalk(dt, moveInput, lookYaw, minX, maxX, minZ, maxZ);

        // Lock ball rigidly to keeper's hands/chest bone
        this.lockBallToGKHands(ball);

        // Render 3D Ground Landing Dot downfield along the user's stick direction (scaled for 64m pitch)
        const dropDist = 24.0;
        const dropX = this.player.position.x + _aimDir.x * dropDist;
        const dropZ = this.player.position.z + _aimDir.z * dropDist;
        userControl.physics?.showGKPuntTarget(dropX, dropZ);

        const inp = userControl.input;
        const wantsKick = inp.gkKickPressed || inp.shootReleased !== null;
        const wantsThrow =
          inp.gkThrowPressed || inp.passReleased !== null || inp.throughReleased !== null;
        const wantsDrop = inp.gkDropPressed || inp.clearReleased;

        if (wantsDrop) {
          this.dropBallToFeet(ball, sound);
          userControl.physics?.hideVisuals();
          this.state = 'positioning';
          this.saveCooldown = 0.95;
          this.postReleaseProtectTimer = 0.4;
          userControl.onDistribute?.('drop', null);
          return;
        }

        if (wantsThrow) {
          const receiver = this.distributeThrow(teammates, ball, sound, hasStick ? _aimDir : null, opponents);
          userControl.physics?.hideVisuals();
          this.state = 'positioning';
          this.saveCooldown = 0.75;
          this.postReleaseProtectTimer = 0.38;
          userControl.onDistribute?.('throw', receiver);
          return;
        }

        if (wantsKick || this.holdTimer <= 0) {
          const receiver = this.distributePunt(teammates, ball, sound, hasStick ? _aimDir : null, opponents);
          userControl.physics?.hideVisuals();
          this.state = 'positioning';
          this.saveCooldown = 0.75;
          this.postReleaseProtectTimer = 0.38;
          userControl.onDistribute?.('kick', receiver);
          return;
        }
      } else {
        // AI-controlled GK (Away or AFK Auto-AI): prefers accurate throw to an open teammate when safe, else punt
        this.player.updateGKHoldingWalk(dt, _moveDir.set(0, 0, 0), this.baseYaw, minX, maxX, minZ, maxZ);
        this.lockBallToGKHands(ball);

        if (this.holdTimer <= 0) {
          // Check if a clearly open throw outlet exists within throwing range (4.5..25m)
          let hasSafeThrowTarget = false;
          for (const mate of teammates) {
            if (mate.role === 'GK' || mate.hasRedCard) continue;
            const dMate = Math.hypot(mate.position.x - this.player.position.x, mate.position.z - this.player.position.z);
            if (dMate < 4.5 || dMate > 25.0) continue;
            let nearestOpp = 99;
            for (const opp of opponents) {
              if (opp.hasRedCard) continue;
              const dO = Math.hypot(opp.position.x - mate.position.x, opp.position.z - mate.position.z);
              if (dO < nearestOpp) nearestOpp = dO;
            }
            if (nearestOpp > 3.2) {
              hasSafeThrowTarget = true;
              break;
            }
          }
          const useQuickThrow = hasSafeThrowTarget && Math.random() < 0.82;
          const receiver = useQuickThrow
            ? this.distributeThrow(teammates, ball, sound, null, opponents)
            : this.distributePunt(teammates, ball, sound, null, opponents);
          this.state = 'positioning';
          this.saveCooldown = 0.65;
          this.postReleaseProtectTimer = 0.35;
          userControl?.onDistribute?.(useQuickThrow ? 'throw' : 'kick', receiver);
        }
      }
      return;
    }

    // 2. Save & Smother Catch Physics (Anatomically Believable Reach + Realistic Catch vs. Parry)
    if (this.saveCooldown <= 0 && !ball.goalScoredLock && !ball.outOfBoundsLock) {
      const reflexNorm = THREE.MathUtils.clamp((this.player.impactStats.reflexes - 60) / 39, 0, 1);
      const handlingNorm = THREE.MathUtils.clamp((this.player.impactStats.handling - 60) / 39, 0, 1);
      const isLeaping = this.player.poseMode === 'gk_high_claim';
      const isCharging = this.state === 'charging' || this.rushTimer > 0;
      const heightBonus = THREE.MathUtils.clamp((this.player.impactStats.heightMeters - 1.85) * 0.45, -0.08, 0.1);

      let withinReach = false;
      let isEdgeTip = false;
      if (this.player.isDiving) {
        // Check live outstretched gloved hands & upper chest world-space positions (realistic glove radius)
        this.player.getGloveWorldCenter(_glovePos);
        this.player.getUpperChestWorldCenter(_chestPos);
        const gloveDist = ball.position.distanceTo(_glovePos);
        const chestDist = ball.position.distanceTo(_chestPos);
        const diveReach = 0.52 + reflexNorm * 0.13;
        withinReach = gloveDist <= diveReach || chestDist <= 0.48;
        isEdgeTip = gloveDist > diveReach * 0.72 && chestDist > 0.48;
      } else {
        const reachRadius = (isLeaping ? 0.84 : isCharging ? 0.92 : 0.76) + reflexNorm * 0.1;
        const horizDist = Math.hypot(
          ball.position.x - this.player.position.x,
          ball.position.z - this.player.position.z
        );
        // Never allow goalkeeper to catch balls flying above the 2.44m crossbar
        const gkTopY = Math.min(2.42, (isLeaping ? 2.34 : 2.02) + heightBonus);
        withinReach = horizDist <= reachRadius && ball.position.y <= gkTopY;
        isEdgeTip = horizDist > reachRadius * 0.78 || ball.position.y > gkTopY - 0.24;
      }

      if (withinReach) {
        const ballSpeed = ball.velocity.length();
        const headingTowardOwnGoal = ball.velocity.z * this.inwardSign < -0.4;

        if (headingTowardOwnGoal || ballSpeed > 4.5 || this.player.isDiving || isLeaping || isCharging) {
          const wasDiving = this.player.isDiving;
          this.player.isDiving = false;
          const isHardShot = ballSpeed > 18.8 || (wasDiving && ballSpeed > 15.6);
          const catchThreshold = 15.2 + handlingNorm * 3.4;

          if (!isHardShot && !isEdgeTip && ballSpeed < catchThreshold && ball.position.y < 2.2) {
            // Clean Catch or 1v1 Smother -> enter Protected Unstealable Holding State & smoothly stand up
            this.state = 'holding';
            this.holdTimer = this.player.team === 'home' ? 5.5 : 1.15;
            this.rushTimer = 0;
            this.player.poseMode = 'gk_holding';
            if (wasDiving) {
              this.player.gkGetUpTimer = 0.55;
            }
            ball.isHeldByGK = true;
            ball.heldByGKTeam = this.player.team;
            ball.velocity.set(0, 0, 0);
            ball.spin.set(0, 0, 0);
            ball.lastTouchTeam = this.player.team;
            ball.lastTouchPlayerId = this.player.id;
            this.lockBallToGKHands(ball);
            sound.playBounce(5.0);
            onSave?.(this.player);
            return;
          } else {
            // Hard shot, full-stretch dive, or fingertip tip: crisp glove deflection wide, over bar, or rebound!
            const safeWideParry = Math.random() < 0.52 + handlingNorm * 0.34;
            const sideSign = ball.position.x >= this.player.position.x ? 1 : -1;
            if ((isLeaping || isEdgeTip) && ball.position.y > 1.98) {
              // Fingertip tip over the crossbar for a Corner Kick
              _kickVel.set(
                ball.velocity.x * 0.22 + sideSign * 4.0,
                6.4 + Math.random() * 1.5,
                -this.inwardSign * (3.6 + ballSpeed * 0.08)
              );
              _parrySpin.set(sideSign * 6.5, sideSign * 14.0, -this.inwardSign * 8.0);
            } else if (safeWideParry) {
              // Outward glove parry wide of the post
              _kickVel.set(
                sideSign * (9.2 + ballSpeed * 0.16),
                3.6 + Math.random() * 1.4,
                this.inwardSign * (3.6 + Math.random() * 2.0)
              );
              _parrySpin.set(0, -sideSign * 15.0, sideSign * 5.0);
            } else {
              // Live rebound back into the danger area for follow-up tap-ins
              _kickVel.set(
                sideSign * (2.6 + Math.random() * 2.4),
                2.1 + Math.random() * 1.0,
                this.inwardSign * (5.2 + ballSpeed * 0.1)
              );
              _parrySpin.set(0, -sideSign * 9.0, 0);
            }
            ball.kick(_kickVel, _parrySpin, this.player.team, this.player.id);
            this.state = 'positioning';
            this.saveCooldown = 0.5;
            this.rushTimer = 0;
            this.player.triggerReactionPose('gk_fist_pump', 0.95);
            sound.playKick(0.72);
            onSave?.(this.player);
          }
        }
      }
    }

    // 3. Ballistic Trajectory-Predictive Action Selection (Vertical Jump vs Diagonal Dive)
    if (this.player.isDiving) {
      this.state = 'diving';
      this.player.updateAI(dt, _moveDir.set(0, 0, 0), false, 1.0, this.baseYaw, ball, sound, false, false);
      if (!this.player.isDiving) {
        this.state = 'positioning';
      }
      return;
    }

    // 3. Zero Pre-Reaction Ballistic Shot Response:
    // Goalkeeper NEVER pre-reacts before an explicit shot is triggered (ball.markShotTriggered)!
    // Reaction timer begins strictly AFTER the shot leaves the striker's boot, and the keeper
    // holds set stance until reactionTimer <= 0.
    const nowSec = performance.now() * 0.001;
    const isFreshShotInFlight =
      ball.lastShotId > 0 &&
      ball.lastShotTeam !== this.player.team &&
      nowSec - ball.lastShotTimeSec <= 2.3 &&
      ball.velocity.length() >= 7.2 &&
      !opponents.some((o) => o.hasBallPossession);

    const prediction = isFreshShotInFlight
      ? ball.predictGoalLineIntersection(this.goalZ, _predGoalPos)
      : { headingTowardGoal: false, timeToGoal: Infinity };

    if (prediction.headingTowardGoal && !ball.goalScoredLock && !ball.isHeldByGK) {
      const halfGoalW = REGULATION_PITCH.goalWidth * 0.5;
      const goalH = REGULATION_PITCH.goalHeight;
      const ballSpeed = ball.velocity.length();

      // Clearly wide of either post or sailing well over the crossbar -> NEVER dive blindly!
      const isClearlyWideOrOver =
        Math.abs(_predGoalPos.x) > halfGoalW + 0.35 || _predGoalPos.y > goalH + 0.35;

      if (isClearlyWideOrOver) {
        this.state = 'positioning';
      } else {
        this.diveTargetX = THREE.MathUtils.clamp(_predGoalPos.x, -(halfGoalW - 0.1), halfGoalW - 0.1);
        this.diveTargetY = THREE.MathUtils.clamp(_predGoalPos.y, 0.25, goalH + 0.08);

        if (this.state !== 'reacting' || ball.lastShotId !== this.lastReactedShotId) {
          this.state = 'reacting';
          this.lastReactedShotId = ball.lastShotId;
          const reflexNorm = THREE.MathUtils.clamp((this.player.impactStats.reflexes - 65) / 34, 0, 1);
          const shotDist = Math.hypot(
            ball.position.x - this.player.position.x,
            ball.position.z - this.player.position.z
          );
          // Realistic human post-shot reflex window (155ms–310ms strictly AFTER shot trigger!)
          // Disguised high-quality finishes & close-range strikes give less read time.
          const baseReflex = THREE.MathUtils.clamp(profile.gkReactionDelay * 1.18, 0.165, 0.295);
          const disguiseDelay = THREE.MathUtils.clamp((ball.lastShotSuccessProb - 0.38) * 0.095, 0, 0.06);
          const closeRangePenalty = shotDist < 11.0 ? 0.025 : 0;
          this.reactionTimer = Math.max(0.155, baseReflex - reflexNorm * 0.032 + disguiseDelay + closeRangePenalty);
        } else {
          this.reactionTimer = Math.max(0, this.reactionTimer - dt);
          const lateralDiff = this.diveTargetX - this.player.position.x;
          const absLateral = Math.abs(lateralDiff);

          if (this.reactionTimer <= 0 && prediction.timeToGoal <= 0.82) {
            const isRoutineStandingCatch =
              absLateral < 0.65 && this.diveTargetY < 1.68 && ballSpeed < 16.5;

            if (isRoutineStandingCatch) {
              // Step cleanly into line for standing catch now that reaction delay has elapsed
            } else if (
              this.diveTargetY >= 1.62 &&
              this.diveTargetY <= goalH + 0.15 &&
              absLateral <= 1.05
            ) {
              const jumpDur = THREE.MathUtils.clamp(prediction.timeToGoal * 1.35, 0.44, 0.62);
              this.player.triggerGoalkeeperJump(this.diveTargetY, jumpDur);
              this.state = 'positioning';
            } else if (absLateral >= 0.65 || ballSpeed >= 16.5) {
              const reflexSpeedBoost = 0.92 + (this.player.impactStats.reflexes / 99) * 0.14;
              const diveSign = absLateral < 0.15 ? (ball.velocity.x >= 0 ? 1 : -1) : Math.sign(lateralDiff);
              const diveLateral = Math.max(0.75, absLateral) * diveSign;
              // Physically believable horizontal dive speed cap (7.6–10.2 m/s) so quality corner shots can score!
              const maxHumanDiveSpeed = THREE.MathUtils.clamp(
                profile.gkDiveSpeed * 0.78 * reflexSpeedBoost,
                7.6,
                10.2
              );
              const neededSpeed = THREE.MathUtils.clamp(
                Math.abs(diveLateral) / Math.max(0.24, prediction.timeToGoal * 0.92),
                6.2,
                maxHumanDiveSpeed
              );
              this.player.triggerGoalkeeperDive(diveLateral, this.diveTargetY, neededSpeed);
              this.state = 'diving';
            }
          }
        }
      }
    } else if (this.state === 'reacting') {
      this.state = 'positioning';
    }

    // 4. Aggressive 1v1 Box Charge OR Manual Rush OR Shot-Line Intercept OR Arc Positioning
    const distFromOwnGoalLine = (ball.position.z - this.goalZ) * this.inwardSign;
    const inPenaltyDangerZone =
      !ball.isHeldByGK &&
      distFromOwnGoalLine > 1.0 &&
      distFromOwnGoalLine < PENALTY_BOX_DEPTH - 0.8 &&
      Math.abs(ball.position.x) < PENALTY_BOX_HALF_W - 1.5 &&
      ball.position.y < 2.2;

    let shouldAutoCharge = false;
    if (inPenaltyDangerZone && !ball.goalScoredLock && this.state !== 'reacting') {
      const gkDistToBall = Math.hypot(
        ball.position.x - this.player.position.x,
        ball.position.z - this.player.position.z
      );
      const anyMateCloser = teammates.some(
        (m) =>
          m !== this.player &&
          !m.hasRedCard &&
          Math.hypot(m.position.x - ball.position.x, m.position.z - ball.position.z) < gkDistToBall - 1.0
      );
      const oppHasBallInBox = opponents.some(
        (o) =>
          o.hasBallPossession &&
          (o.position.z - this.goalZ) * this.inwardSign < PENALTY_BOX_DEPTH - 1.5 &&
          Math.abs(o.position.x) < PENALTY_BOX_HALF_W - 2.0
      );
      if ((!anyMateCloser && gkDistToBall < 8.5) || (oppHasBallInBox && gkDistToBall < 7.2)) {
        shouldAutoCharge = true;
      }
    }

    const inDefensiveHalf = distFromOwnGoalLine < REGULATION_PITCH.length * 0.54;

    if (this.state === 'reacting' && this.reactionTimer > 0) {
      // Strictly HOLD set stance during post-shot reflex window — NEVER pre-shift toward diveTargetX!
      _targetPos.copy(this.player.position);
    } else if (
      this.state === 'reacting' &&
      this.reactionTimer <= 0 &&
      Math.abs(this.diveTargetX - this.player.position.x) <= 1.35
    ) {
      _targetPos.set(this.diveTargetX, 0, this.goalZ + this.inwardSign * 1.35);
    } else if ((this.rushTimer > 0 && distFromOwnGoalLine < 16) || shouldAutoCharge) {
      this.state = 'charging';
      _targetPos.set(
        THREE.MathUtils.clamp(ball.position.x + ball.velocity.x * 0.12, -10.5, 10.5),
        0,
        THREE.MathUtils.clamp(ball.position.z + ball.velocity.z * 0.12, -(PITCH_HALF_L - 1.2), PITCH_HALF_L - 1.2)
      );
    } else {
      if (this.state === 'charging') this.state = 'positioning';
      if (inDefensiveHalf) {
        const toBallX = ball.position.x;
        const toBallZ = ball.position.z - this.goalZ;
        const distToGoal = Math.hypot(toBallX, toBallZ) || 1;
        const arcDist = THREE.MathUtils.clamp(3.6 - distToGoal * 0.04, 1.7, 3.6);
        _targetPos.set(
          THREE.MathUtils.clamp((toBallX / distToGoal) * arcDist, -2.9, 2.9),
          0,
          this.goalZ + (toBallZ / distToGoal) * arcDist
        );
      } else {
        _targetPos.set(
          THREE.MathUtils.clamp(ball.position.x * 0.09, -1.9, 1.9),
          0,
          this.goalZ + this.inwardSign * 1.65
        );
      }
    }

    _moveDir.subVectors(_targetPos, this.player.position).setY(0);
    const distToTarget = _moveDir.length();
    if (distToTarget > 0.12) {
      _moveDir.divideScalar(distToTarget);
    } else {
      _moveDir.set(0, 0, 0);
    }

    const lookYaw = Math.atan2(ball.position.x - this.player.position.x, ball.position.z - this.player.position.z);
    const wantsSprint =
      this.rushTimer > 0 || shouldAutoCharge || distToTarget > 1.8 || this.state === 'reacting';
    this.player.updateAI(
      dt,
      _moveDir,
      wantsSprint,
      wantsSprint ? 1.04 : 0.96,
      lookYaw,
      ball,
      sound,
      false,
      !shouldAutoCharge && this.rushTimer <= 0
    );
  }

  private lockBallToGKHands(ball: Ball): void {
    this.player.getUpperChestWorldCenter(_chestPos);
    const fwdX = Math.sin(this.player.facingYaw);
    const fwdZ = Math.cos(this.player.facingYaw);
    ball.position.set(
      _chestPos.x + fwdX * 0.34,
      Math.max(0.85, _chestPos.y - 0.08),
      _chestPos.z + fwdZ * 0.34
    );
    ball.commitVisuals();
  }

  /**
   * KICK (Punt / Drop-Kick): Accurate parabolic long punt downfield to an open forward/midfielder.
   */
  private distributePunt(
    teammates: StickmanPlayer[],
    ball: Ball,
    sound: SoundFX,
    aimDir: THREE.Vector3 | null,
    opponents: StickmanPlayer[] = []
  ): StickmanPlayer | null {
    let bestTarget: StickmanPlayer | null = null;
    let bestScore = -Infinity;

    for (const mate of teammates) {
      if (mate.role === 'GK' || mate.hasRedCard) continue;
      const dx = mate.position.x - this.player.position.x;
      const dz = mate.position.z - this.player.position.z;
      const dist = Math.hypot(dx, dz) || 1;
      const forwardProgress = dz * this.inwardSign;
      let nearestOpp = 12.0;
      for (const opp of opponents) {
        if (opp.hasRedCard) continue;
        const dOpp = Math.hypot(opp.position.x - mate.position.x, opp.position.z - mate.position.z);
        if (dOpp < nearestOpp) nearestOpp = dOpp;
      }
      let score =
        forwardProgress * 1.15 -
        Math.abs(dist - 22) * 0.35 +
        THREE.MathUtils.clamp(nearestOpp, 0, 8.0) * 1.1;
      if (aimDir) {
        const dot = (dx * aimDir.x + dz * aimDir.z) / dist;
        score += dot * 26;
      }
      if (score > bestScore) {
        bestScore = score;
        bestTarget = mate;
      }
    }

    const kickNorm = THREE.MathUtils.clamp((this.player.impactStats.kicking - 60) / 39, 0, 1);
    const g = Math.abs(ball.gravityAccel);
    this.player.poseMode = 'normal';
    this.player.triggerKickAnim();
    ball.isHeldByGK = false;
    ball.heldByGKTeam = null;

    if (
      bestTarget &&
      (!aimDir ||
        Math.hypot(bestTarget.position.x - this.player.position.x, bestTarget.position.z - this.player.position.z) > 7.5)
    ) {
      const rawDist = Math.hypot(
        bestTarget.position.x - this.player.position.x,
        bestTarget.position.z - this.player.position.z
      );
      const passSpeed = THREE.MathUtils.clamp(rawDist * (0.44 + kickNorm * 0.05) + 1.8, 9.6, 14.0);
      const estT = THREE.MathUtils.clamp(rawDist / Math.max(8.5, passSpeed * 0.94), 0.72, 1.45);
      const targetX = THREE.MathUtils.clamp(
        bestTarget.position.x + bestTarget.velocity.x * estT * 0.38,
        -(PITCH_HALF_W - 1.6),
        PITCH_HALF_W - 1.6
      );
      const targetZ = THREE.MathUtils.clamp(
        bestTarget.position.z + bestTarget.velocity.z * estT * 0.38,
        -(PITCH_HALF_L - 1.8),
        PITCH_HALF_L - 1.8
      );
      const dirX = targetX - this.player.position.x;
      const dirZ = targetZ - this.player.position.z;
      const dist = Math.hypot(dirX, dirZ) || 1;
      const nx = dirX / dist;
      const nz = dirZ / dist;
      const releaseY = 0.72;
      ball.position.set(this.player.position.x + nx * 0.48, releaseY, this.player.position.z + nz * 0.48);
      // Exact parabolic solution: y(T) = y0 + vy*T - 0.5*g*T^2 = 0.45
      const flightT = THREE.MathUtils.clamp(dist / Math.max(8.5, passSpeed * 0.96), 0.72, 1.48);
      const loft = THREE.MathUtils.clamp((0.45 - releaseY + 0.5 * g * flightT * flightT) / flightT, 5.8, 9.4);
      this.player.facingYaw = Math.atan2(nx, nz);
      _kickVel.set(nx * passSpeed, loft, nz * passSpeed);
    } else {
      const dx = aimDir ? aimDir.x : 0;
      const dz = aimDir ? aimDir.z : this.inwardSign;
      const len = Math.hypot(dx, dz) || 1;
      const nx = dx / len;
      const nz = dz / len;
      ball.position.set(this.player.position.x + nx * 0.48, 0.72, this.player.position.z + nz * 0.48);
      this.player.facingYaw = Math.atan2(nx, nz);
      _kickVel.set(nx * (11.0 + kickNorm * 1.8), 7.2 + kickNorm * 0.8, nz * (11.0 + kickNorm * 1.8));
    }

    ball.kick(_kickVel, undefined, this.player.team, this.player.id);
    if (bestTarget) {
      ball.markPassInFlight(this.player.team, bestTarget.id, bestTarget.position.x, bestTarget.position.z, false, 1.9);
    }
    sound.playKick(0.76);
    return bestTarget;
  }

  /**
   * Accurate Goalkeeper Catch-and-Throw Distribution (Ground Bowl Roll vs. Overarm Sling Throw):
   * - Selects the safest open teammate (respecting user aim stick when active, favoring open wide outlets)
   * - Plays a dedicated throwing-arm animation (underarm bowl or overarm throw)
   * - Uses exact turf-friction rolling math for clear lanes (strictly flat on grass) OR exact
   *   parabolic release-to-chest trajectory for overarm throws clearing pressing opponents!
   */
  private distributeThrow(
    teammates: StickmanPlayer[],
    ball: Ball,
    sound: SoundFX,
    aimDir: THREE.Vector3 | null,
    opponents: StickmanPlayer[] = []
  ): StickmanPlayer | null {
    let bestTarget: StickmanPlayer | null = null;
    let bestScore = -Infinity;

    for (const mate of teammates) {
      if (mate.role === 'GK' || mate.hasRedCard) continue;
      const dx = mate.position.x - this.player.position.x;
      const dz = mate.position.z - this.player.position.z;
      const dist = Math.hypot(dx, dz) || 1;
      if (dist < 3.8 || dist > 27.0) continue;

      let nearestOpp = 12.0;
      for (const opp of opponents) {
        if (opp.hasRedCard) continue;
        const dOpp = Math.hypot(opp.position.x - mate.position.x, opp.position.z - mate.position.z);
        if (dOpp < nearestOpp) nearestOpp = dOpp;
      }
      const lane = PassingSystem.evaluatePassLane(this.player.position, mate.position, opponents, 1.35);
      const widthBonus = THREE.MathUtils.clamp(Math.abs(mate.position.x) / (PITCH_HALF_W * 0.65), 0, 1) * 6.8;
      const opennessBonus = THREE.MathUtils.clamp(nearestOpp, 0, 9.5) * 1.85;
      const lanePenalty = lane.blocked ? -6.5 : 4.5;
      const tightMarkPenalty = nearestOpp < 2.6 ? -12.0 : 0;

      let score = 24 - Math.abs(dist - 13.5) * 0.55 + widthBonus + opennessBonus + lanePenalty + tightMarkPenalty;
      if (aimDir) {
        const dot = (dx * aimDir.x + dz * aimDir.z) / dist;
        score += dot * 28;
      }
      if (score > bestScore) {
        bestScore = score;
        bestTarget = mate;
      }
    }

    ball.isHeldByGK = false;
    ball.heldByGKTeam = null;

    if (bestTarget) {
      const rawDist = Math.hypot(
        bestTarget.position.x - this.player.position.x,
        bestTarget.position.z - this.player.position.z
      );
      const laneDirect = PassingSystem.evaluatePassLane(this.player.position, bestTarget.position, opponents, 1.25);
      const shouldLobThrow = laneDirect.blocked || rawDist > 15.0;

      const estSpeed = shouldLobThrow
        ? THREE.MathUtils.clamp(8.0 + rawDist * 0.24, 8.8, 13.0)
        : THREE.MathUtils.clamp(Math.sqrt(3.6 * 3.6 + 2 * 1.18 * rawDist), 7.8, 12.4);
      const estFlightT = THREE.MathUtils.clamp(rawDist / Math.max(7.2, estSpeed * 0.92), 0.28, 1.35);

      const targetX = THREE.MathUtils.clamp(
        bestTarget.position.x + bestTarget.velocity.x * estFlightT * 0.42,
        -(PITCH_HALF_W - 1.4),
        PITCH_HALF_W - 1.4
      );
      const targetZ = THREE.MathUtils.clamp(
        bestTarget.position.z + bestTarget.velocity.z * estFlightT * 0.42,
        -(PITCH_HALF_L - 1.6),
        PITCH_HALF_L - 1.6
      );
      const dx = targetX - this.player.position.x;
      const dz = targetZ - this.player.position.z;
      const dist = Math.hypot(dx, dz) || 1;
      const nx = dx / dist;
      const nz = dz / dist;

      this.player.facingYaw = Math.atan2(nx, nz);
      this.player.triggerGKThrowAnim(shouldLobThrow);

      if (shouldLobThrow) {
        // Release cleanly from raised throwing hand height (1.76m) with air-drag-compensated parabolic arc
        const releaseY = 1.76;
        ball.position.set(this.player.position.x + nx * 0.45, releaseY, this.player.position.z + nz * 0.45);
        const lob = PassingSystem.solveLobLaunch(nx, nz, dist, releaseY, 0.52, 0.96, 0.92);
        _kickVel.copy(lob.velocity);
      } else {
        // Underarm ground bowl: release low near turf (0.34m) using exact Ball.ts ground friction solver
        ball.position.set(this.player.position.x + nx * 0.48, 0.34, this.player.position.z + nz * 0.48);
        const bowl = PassingSystem.solveGroundLaunch(dist, 3.8, 6.4, 13.4);
        _kickVel.set(nx * bowl.launchSpeed, 0.03, nz * bowl.launchSpeed);
      }
    } else {
      const dx = aimDir ? aimDir.x : 0;
      const dz = aimDir ? aimDir.z : this.inwardSign;
      const len = Math.hypot(dx, dz) || 1;
      const nx = dx / len;
      const nz = dz / len;
      this.player.facingYaw = Math.atan2(nx, nz);
      this.player.triggerGKThrowAnim(false);
      ball.position.set(this.player.position.x + nx * 0.48, 0.34, this.player.position.z + nz * 0.48);
      _kickVel.set(nx * 9.8, 0.03, nz * 9.8);
    }

    ball.kick(_kickVel, undefined, this.player.team, this.player.id);
    if (bestTarget) {
      ball.markPassInFlight(this.player.team, bestTarget.id, bestTarget.position.x, bestTarget.position.z, false, 1.75);
    }
    sound.playBounce(2.8);
    return bestTarget;
  }

  /**
   * DROP BALL: Places the ball cleanly at the goalkeeper's feet on the grass so user can dribble out or pass normally.
   */
  private dropBallToFeet(ball: Ball, sound: SoundFX): void {
    const fwdX = Math.sin(this.player.facingYaw);
    const fwdZ = Math.cos(this.player.facingYaw);
    this.player.poseMode = 'normal';
    ball.isHeldByGK = false;
    ball.heldByGKTeam = null;
    ball.position.set(
      this.player.position.x + fwdX * 0.62,
      ball.radius,
      this.player.position.z + fwdZ * 0.62
    );
    ball.velocity.set(fwdX * 1.6, 0, fwdZ * 1.6);
    ball.spin.set(0, 0, 0);
    ball.lastTouchTeam = this.player.team;
    ball.lastTouchPlayerId = this.player.id;
    ball.commitVisuals();
    this.player.hasBallPossession = true;
    this.player.possessionGraceTimer = 0.45;
    this.player.dribbleTouchCooldown = 0;
    sound.playBounce(1.8);
  }
}
