import * as THREE from 'three';
import type { Ball } from './Ball';
import { PITCH_HALF_L, PITCH_HALF_W } from './Pitch';
import type { SoundFX } from './SoundFX';
import type { PlayerPoseMode, SkillKind } from './types';

export interface SkillStepOutput {
  active: boolean;
  detachMagnet: boolean;
  visualSpinYaw: number;
  poseOverride: PlayerPoseMode | null;
  justExited: boolean;
}

export interface SkillCarrierContext {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  facingYaw: number;
  baseRunSpeed: number;
  agility: number;
  dribbling: number;
  ballControl: number;
  team: 'home' | 'away';
  id: string;
}

const _kickVel = new THREE.Vector3();
const _kickSpin = new THREE.Vector3();

/**
 * FC Mobile Deterministic 5-Skill-Move Controller:
 * - Enforces a strict 0.6s cooldown between skill activations
 * - Temporarily detaches the normal magnetic dribble tether during the 0.4s–0.6s move
 * - Drives scripted athletic ball trajectories + player bursts for:
 *   1. Rainbow Flick (Swipe Up / 1): Parabolic overhead pop (y > 1.8m) while sprinting underneath to catch 3m ahead
 *   2. Open Up Fake Shot (Swipe Down / 2): 0.15s windup stop baiting defenders, then 45° diagonal burst
 *   3. Lane Change / La Croqueta (Swipe Left/Right / 3/4): 1.5m rapid lateral shift in 0.25s keeping forward pace
 *   4. Roulette (Quick Tap / V): Smooth 360° body spin shielding ball at center past nearest defender
 *   5. Heel-to-Heel Flick (5 / Sprint-Tap Burst): Knocks ball 2.5m straight ahead with explosive sprint burst
 */
export class SkillMoveController {
  public activeKind: SkillKind | null = null;
  public cooldownTimer = 0;

  private elapsed = 0;
  private duration = 0.48;
  private baseYaw = 0;
  private dirX = 0;
  private dirZ = 1;
  private rightX = 1;
  private rightZ = 0;
  private lateralSign: 1 | -1 = 1;
  private startPos = new THREE.Vector3();
  private ballStartPos = new THREE.Vector3();
  private phaseTriggered = false;
  private exitBurstApplied = false;

  public get isActive(): boolean {
    return this.activeKind !== null;
  }

  public get isMagnetDetached(): boolean {
    return this.activeKind !== null;
  }

  public reset(): void {
    this.activeKind = null;
    this.elapsed = 0;
    this.cooldownTimer = 0;
    this.phaseTriggered = false;
    this.exitBurstApplied = false;
  }

  public trigger(
    kind: SkillKind,
    carrier: SkillCarrierContext,
    ball: Ball,
    sound: SoundFX,
    preferredSide: 1 | -1 = 1
  ): boolean {
    if (this.activeKind !== null || this.cooldownTimer > 0) return false;

    this.activeKind = kind;
    this.elapsed = 0;
    this.phaseTriggered = false;
    this.exitBurstApplied = false;
    this.baseYaw = carrier.facingYaw;
    this.dirX = Math.sin(this.baseYaw);
    this.dirZ = Math.cos(this.baseYaw);
    this.rightX = -this.dirZ;
    this.rightZ = this.dirX;
    this.startPos.copy(carrier.position);
    this.ballStartPos.copy(ball.position);

    if (kind === 'lane_change_left') {
      this.lateralSign = -1;
      this.duration = 0.26;
    } else if (kind === 'lane_change_right') {
      this.lateralSign = 1;
      this.duration = 0.26;
    } else if (kind === 'rainbow_flick') {
      this.lateralSign = preferredSide;
      this.duration = 0.54;
      // Heel-to-heel flick: tight vertical arc peaking at y = 2.1m and traveling 3.2m forward
      const g = Math.abs(ball.gravityAccel);
      const y0 = Math.max(ball.radius + 0.06, ball.position.y);
      const peakHeight = 2.1;
      const vy = Math.sqrt(Math.max(1.0, 2 * g * (peakHeight - y0)));
      const forwardSpeed = 3.2 / this.duration;
      ball.position.y = y0;
      _kickVel.set(this.dirX * forwardSpeed, vy, this.dirZ * forwardSpeed);
      _kickSpin.set(-this.rightX * 12, 0, -this.rightZ * 12);
      ball.kick(_kickVel, _kickSpin, carrier.team, carrier.id);
    } else if (kind === 'open_up_fake_shot') {
      this.lateralSign = preferredSide;
      this.duration = 0.44;
      // Stop the ball under foot during the 0.15s windup fake
      ball.velocity.multiplyScalar(0.15);
      ball.velocity.y = 0;
    } else if (kind === 'roulette') {
      this.lateralSign = preferredSide;
      this.duration = 0.42;
      ball.velocity.y = 0;
    } else {
      // Heel-to-Heel Flick: knock ball 2.5m straight ahead with an explosive sprint burst
      this.lateralSign = preferredSide;
      this.duration = 0.38;
      const knockSpeed = Math.max(11.4, carrier.baseRunSpeed * 1.56);
      _kickVel.set(this.dirX * knockSpeed, 0.32, this.dirZ * knockSpeed);
      ball.kick(_kickVel, undefined, carrier.team, carrier.id);
    }

    sound.playBounce(kind === 'rainbow_flick' ? 3.8 : 2.6);
    return true;
  }

  public update(
    dt: number,
    carrier: SkillCarrierContext,
    ball: Ball,
    sound: SoundFX
  ): SkillStepOutput {
    if (this.cooldownTimer > 0) {
      this.cooldownTimer = Math.max(0, this.cooldownTimer - dt);
    }

    if (!this.activeKind) {
      return {
        active: false,
        detachMagnet: false,
        visualSpinYaw: 0,
        poseOverride: null,
        justExited: false,
      };
    }

    this.elapsed += dt;
    const t = THREE.MathUtils.clamp(this.elapsed / this.duration, 0, 1);
    const agiScale = 0.92 + ((carrier.agility - 60) / 39) * 0.18;
    const boundX = PITCH_HALF_W + 2.5;
    const boundZ = PITCH_HALF_L + 2.5;
    const prevX = carrier.position.x;
    const prevZ = carrier.position.z;
    const maxSkillSpeed = Math.max(9.6, carrier.baseRunSpeed * 1.52 * agiScale);
    const velBlend = 1 - Math.exp(-22 * dt);
    let visualSpinYaw = 0;
    let poseOverride: PlayerPoseMode | null = null;

    switch (this.activeKind) {
      case 'rainbow_flick': {
        // Sprint directly underneath the 2.1m overhead arc and cushion cleanly onto instep at 3.2m ahead
        const sprintSpd = carrier.baseRunSpeed * 1.18 * agiScale;
        carrier.velocity.x = THREE.MathUtils.lerp(carrier.velocity.x, this.dirX * sprintSpd, 1 - Math.exp(-16 * dt));
        carrier.velocity.z = THREE.MathUtils.lerp(carrier.velocity.z, this.dirZ * sprintSpd, 1 - Math.exp(-16 * dt));
        carrier.position.x = THREE.MathUtils.clamp(carrier.position.x + carrier.velocity.x * dt, -boundX, boundX);
        carrier.position.z = THREE.MathUtils.clamp(carrier.position.z + carrier.velocity.z * dt, -boundZ, boundZ);
        carrier.facingYaw = this.baseYaw;

        // Cushion descending ball gently onto instep upon landing
        if (t > 0.78) {
          const catchX = carrier.position.x + this.dirX * 0.58;
          const catchZ = carrier.position.z + this.dirZ * 0.58;
          ball.position.x = THREE.MathUtils.lerp(ball.position.x, catchX, 1 - Math.exp(-14 * dt));
          ball.position.z = THREE.MathUtils.lerp(ball.position.z, catchZ, 1 - Math.exp(-14 * dt));
          if (ball.position.y < ball.radius + 0.35 && ball.velocity.y < 0) {
            ball.velocity.y *= 0.25;
            ball.velocity.x = THREE.MathUtils.lerp(ball.velocity.x, carrier.velocity.x * 1.04, 0.45);
            ball.velocity.z = THREE.MathUtils.lerp(ball.velocity.z, carrier.velocity.z * 1.04, 0.45);
          }
        }
        break;
      }

      case 'open_up_fake_shot': {
        if (this.elapsed < 0.15) {
          // 0.15s realistic kick-windup fake: brake forward velocity smoothly
          poseOverride = 'skill_fake_windup';
          const brake = Math.exp(-20 * dt);
          carrier.velocity.multiplyScalar(brake);
          carrier.position.x = THREE.MathUtils.clamp(carrier.position.x + carrier.velocity.x * dt, -boundX, boundX);
          carrier.position.z = THREE.MathUtils.clamp(carrier.position.z + carrier.velocity.z * dt, -boundZ, boundZ);

          // Hold ball steady just ahead of kicking foot during windup
          const holdX = carrier.position.x + this.dirX * 0.56;
          const holdZ = carrier.position.z + this.dirZ * 0.56;
          ball.position.x = THREE.MathUtils.lerp(ball.position.x, holdX, 1 - Math.exp(-22 * dt));
          ball.position.z = THREE.MathUtils.lerp(ball.position.z, holdZ, 1 - Math.exp(-22 * dt));
          ball.position.y = ball.radius;
          ball.velocity.set(0, 0, 0);
        } else {
          // 45° diagonal exit burst!
          const diagYaw = this.baseYaw + this.lateralSign * (Math.PI / 4);
          const bx = Math.sin(diagYaw);
          const bz = Math.cos(diagYaw);
          const burstSpd = carrier.baseRunSpeed * 1.3 * agiScale;

          if (!this.phaseTriggered) {
            this.phaseTriggered = true;
            sound.playBounce(2.9);
          }

          carrier.facingYaw = diagYaw;
          carrier.velocity.x = THREE.MathUtils.lerp(carrier.velocity.x, bx * burstSpd, velBlend);
          carrier.velocity.z = THREE.MathUtils.lerp(carrier.velocity.z, bz * burstSpd, velBlend);
          carrier.position.x = THREE.MathUtils.clamp(carrier.position.x + carrier.velocity.x * dt, -boundX, boundX);
          carrier.position.z = THREE.MathUtils.clamp(carrier.position.z + carrier.velocity.z * dt, -boundZ, boundZ);

          const leadX = carrier.position.x + bx * 0.62;
          const leadZ = carrier.position.z + bz * 0.62;
          ball.position.x = THREE.MathUtils.lerp(ball.position.x, leadX, 1 - Math.exp(-20 * dt));
          ball.position.z = THREE.MathUtils.lerp(ball.position.z, leadZ, 1 - Math.exp(-20 * dt));
          ball.position.y = ball.radius;
          ball.velocity.set(carrier.velocity.x * 1.04, 0, carrier.velocity.z * 1.04);
        }
        break;
      }

      case 'lane_change_left':
      case 'lane_change_right': {
        // Authentic 2-touch La Croqueta in 0.26s with smooth velocity integration
        const isFirstTouchPhase = this.elapsed < 0.14;
        if (!isFirstTouchPhase && !this.phaseTriggered) {
          this.phaseTriggered = true;
          sound.playBounce(2.3);
        }

        const shiftFrac = THREE.MathUtils.clamp(this.elapsed / 0.14, 0, 1);
        const fwdSpeed = carrier.baseRunSpeed * (isFirstTouchPhase ? 0.86 : 1.32) * agiScale;
        const latVel = isFirstTouchPhase
          ? (1.25 / 0.14) * (Math.PI * 0.46) * Math.sin(shiftFrac * Math.PI) * this.lateralSign
          : 0;

        const targetVx = this.dirX * fwdSpeed + this.rightX * latVel;
        const targetVz = this.dirZ * fwdSpeed + this.rightZ * latVel;
        carrier.velocity.x = THREE.MathUtils.lerp(carrier.velocity.x, targetVx, velBlend);
        carrier.velocity.z = THREE.MathUtils.lerp(carrier.velocity.z, targetVz, velBlend);
        carrier.position.x = THREE.MathUtils.clamp(carrier.position.x + carrier.velocity.x * dt, -boundX, boundX);
        carrier.position.z = THREE.MathUtils.clamp(carrier.position.z + carrier.velocity.z * dt, -boundZ, boundZ);
        carrier.facingYaw = this.baseYaw;

        const ballLatExtra = isFirstTouchPhase
          ? Math.sin(shiftFrac * Math.PI) * 0.26 * this.lateralSign
          : 0.08 * this.lateralSign;
        const ballFwdOffset = isFirstTouchPhase ? 0.52 : 0.68;
        const targetBallX = carrier.position.x + this.dirX * ballFwdOffset + this.rightX * ballLatExtra;
        const targetBallZ = carrier.position.z + this.dirZ * ballFwdOffset + this.rightZ * ballLatExtra;
        ball.position.x = THREE.MathUtils.lerp(ball.position.x, targetBallX, 1 - Math.exp(-32 * dt));
        ball.position.z = THREE.MathUtils.lerp(ball.position.z, targetBallZ, 1 - Math.exp(-32 * dt));
        ball.position.y = ball.radius;
        ball.velocity.set(carrier.velocity.x * 1.04, 0, carrier.velocity.z * 1.04);
        break;
      }

      case 'roulette': {
        // Marseille Turn (0.42s): drag-back + smooth 360° body pirouette curving around defender's hip + exit burst
        const smoothT = t * t * (3 - 2 * t);
        visualSpinYaw = smoothT * Math.PI * 2 * this.lateralSign;

        if (t > 0.55 && !this.phaseTriggered) {
          this.phaseTriggered = true;
          sound.playBounce(2.4);
        }

        const fwdSpd = carrier.baseRunSpeed * (t < 0.22 ? 0.65 : t < 0.72 ? 1.12 : 1.32) * agiScale;
        const curveLat = Math.sin(t * Math.PI) * 3.2 * this.lateralSign;
        const targetVx = this.dirX * fwdSpd + this.rightX * curveLat;
        const targetVz = this.dirZ * fwdSpd + this.rightZ * curveLat;
        carrier.velocity.x = THREE.MathUtils.lerp(carrier.velocity.x, targetVx, velBlend);
        carrier.velocity.z = THREE.MathUtils.lerp(carrier.velocity.z, targetVz, velBlend);
        carrier.position.x = THREE.MathUtils.clamp(carrier.position.x + carrier.velocity.x * dt, -boundX, boundX);
        carrier.position.z = THREE.MathUtils.clamp(carrier.position.z + carrier.velocity.z * dt, -boundZ, boundZ);
        carrier.facingYaw = this.baseYaw;

        const shieldOffset = t < 0.22 ? 0.28 : 0.42;
        const ballOrbitAngle = this.baseYaw + visualSpinYaw * 0.42;
        const targetBallX = carrier.position.x + Math.sin(ballOrbitAngle) * shieldOffset;
        const targetBallZ = carrier.position.z + Math.cos(ballOrbitAngle) * shieldOffset;
        ball.position.x = THREE.MathUtils.lerp(ball.position.x, targetBallX, 1 - Math.exp(-28 * dt));
        ball.position.z = THREE.MathUtils.lerp(ball.position.z, targetBallZ, 1 - Math.exp(-28 * dt));
        ball.position.y = ball.radius;
        ball.velocity.set(carrier.velocity.x * 1.04, 0, carrier.velocity.z * 1.04);
        break;
      }

      case 'heel_to_heel': {
        // Explosive straight-line sprint burst chasing the 2.5m forward knock-on
        const burstSpd = carrier.baseRunSpeed * 1.38 * agiScale;
        carrier.velocity.x = THREE.MathUtils.lerp(carrier.velocity.x, this.dirX * burstSpd, 1 - Math.exp(-18 * dt));
        carrier.velocity.z = THREE.MathUtils.lerp(carrier.velocity.z, this.dirZ * burstSpd, 1 - Math.exp(-18 * dt));
        carrier.position.x = THREE.MathUtils.clamp(carrier.position.x + carrier.velocity.x * dt, -boundX, boundX);
        carrier.position.z = THREE.MathUtils.clamp(carrier.position.z + carrier.velocity.z * dt, -boundZ, boundZ);
        carrier.facingYaw = this.baseYaw;
        break;
      }
    }

    // Per-frame displacement clamp (maxStep = maxSprintSpeed * dt * 1.15) to guarantee zero warping!
    const stepDx = carrier.position.x - prevX;
    const stepDz = carrier.position.z - prevZ;
    const stepDist = Math.hypot(stepDx, stepDz);
    const maxStep = maxSkillSpeed * dt * 1.15;
    if (stepDist > maxStep && stepDist > 1e-5) {
      const s = maxStep / stepDist;
      carrier.position.x = prevX + stepDx * s;
      carrier.position.z = prevZ + stepDz * s;
    }

    // Keep ball ownership tags fresh throughout scripted move
    ball.lastTouchTeam = carrier.team;
    ball.lastTouchPlayerId = carrier.id;

    if (this.elapsed >= this.duration) {
      // Smooth exit burst velocity (zero position snap)
      if (!this.exitBurstApplied) {
        this.exitBurstApplied = true;
        const exitFwdX = Math.sin(carrier.facingYaw);
        const exitFwdZ = Math.cos(carrier.facingYaw);
        const exitSpd = carrier.baseRunSpeed * 1.18 * agiScale;
        carrier.velocity.x = THREE.MathUtils.lerp(carrier.velocity.x, exitFwdX * exitSpd, 0.55);
        carrier.velocity.z = THREE.MathUtils.lerp(carrier.velocity.z, exitFwdZ * exitSpd, 0.55);
        if (this.activeKind !== 'rainbow_flick' && this.activeKind !== 'heel_to_heel') {
          ball.velocity.set(carrier.velocity.x * 1.04, 0, carrier.velocity.z * 1.04);
        }
      }
      this.activeKind = null;
      this.cooldownTimer = 0.6;
      return {
        active: false,
        detachMagnet: false,
        visualSpinYaw: 0,
        poseOverride: null,
        justExited: true,
      };
    }

    return {
      active: true,
      detachMagnet: true,
      visualSpinYaw,
      poseOverride,
      justExited: false,
    };
  }
}
