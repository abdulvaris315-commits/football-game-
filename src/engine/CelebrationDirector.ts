import * as THREE from 'three';
import { PITCH_HALF_L, PITCH_HALF_W, REGULATION_PITCH } from './Pitch';
import type { SoundFX } from './SoundFX';
import type { StickmanPlayer } from './StickmanPlayer';
import type { TeamSide } from './types';

const _dir = new THREE.Vector3();

export interface CelebrationCameraTarget {
  camPos: THREE.Vector3;
  lookAt: THREE.Vector3;
  fov: number;
}

export type CelebrationPersonality = 'kneeslide' | 'siuu' | 'airplane';

/**
 * 3.4-Second Field-Level Personality Goal Celebration Sequence:
 * - Swoops camera down to field level behind the scorer performing a randomized
 *   signature celebration (Knee Slide with turf spray, Siuu Jump, or Arms-Out Airplane Run)
 *   while 2-3 teammates sprint over to celebrate, before transitioning into the 6s skippable Goal Replay.
 */
export class CelebrationDirector {
  public active = false;
  public elapsed = 0;
  public readonly duration = 3.4;

  private scorer: StickmanPlayer | null = null;
  private celebratingMates: StickmanPlayer[] = [];
  private frustratedGK: StickmanPlayer | null = null;
  private frustratedDefenders: StickmanPlayer[] = [];
  private readonly cornerTarget = new THREE.Vector3();
  private personality: CelebrationPersonality = 'siuu';

  public start(
    scoringTeam: TeamSide,
    goalId: 'north' | 'south',
    scorer: StickmanPlayer,
    scoringSquad: StickmanPlayer[],
    concedingSquad: StickmanPlayer[],
    ballPos: THREE.Vector3
  ): void {
    this.active = true;
    this.elapsed = 0;
    this.scorer = scorer;
    const moves: CelebrationPersonality[] = ['kneeslide', 'siuu', 'airplane'];
    this.personality = moves[Math.floor(Math.random() * moves.length)];

    const halfW = PITCH_HALF_W - 2.6;
    // Keep celebration corner target well inside goal frame exclusion
    const safeCornerZ = PITCH_HALF_L - 6.5;
    const cornerX = (ballPos.x >= 0 ? 1 : -1) * halfW;
    const cornerZ = (goalId === 'north' ? -1 : 1) * safeCornerZ;
    this.cornerTarget.set(cornerX, 0, cornerZ);

    // Pick 3 closest outfield teammates to sprint over and celebrate
    this.celebratingMates = scoringSquad
      .filter((p) => p !== scorer && p.role !== 'GK' && !p.hasRedCard)
      .sort((a, b) => a.position.distanceTo(scorer.position) - b.position.distanceTo(scorer.position))
      .slice(0, 3);

    this.frustratedGK = concedingSquad[0] ?? null;
    this.frustratedDefenders = concedingSquad
      .filter((p) => p.role !== 'GK' && !p.hasRedCard)
      .sort((a, b) => a.position.distanceTo(ballPos) - b.position.distanceTo(ballPos))
      .slice(0, 2);

    scorer.poseMode = 'celebrate_airplane';
    for (const mate of this.celebratingMates) {
      mate.poseMode = 'celebrate_airplane';
    }
    if (this.frustratedGK) this.frustratedGK.poseMode = 'frustrated_head';
    if (this.frustratedDefenders[0]) this.frustratedDefenders[0].poseMode = 'frustrated_hips';
    if (this.frustratedDefenders[1]) this.frustratedDefenders[1].poseMode = 'frustrated_knees';
    void scoringTeam;
  }

  /**
   * Smooth velocity steering around goal frames (zero position snapping/teleporting during GOAL_CELEBRATION).
   */
  private steerClearOfGoalFrame(player: StickmanPlayer, moveDir: THREE.Vector3): void {
    const absZ = Math.abs(player.position.z);
    const absX = Math.abs(player.position.x);
    const exclZ = PITCH_HALF_L - 3.6;
    const exclX = REGULATION_PITCH.goalWidth * 0.5 + 1.6;
    if (absZ > exclZ && absX < exclX) {
      const sideSign = player.position.x >= 0 ? 1 : -1;
      const inwardZ = player.position.z < 0 ? 1 : -1;
      moveDir.x += sideSign * 0.95;
      moveDir.z += inwardZ * 0.75;
      const len = Math.hypot(moveDir.x, moveDir.z);
      if (len > 0.001) {
        moveDir.x /= len;
        moveDir.z /= len;
      }
    }
  }

  public update(dt: number, sound: SoundFX, outCam: CelebrationCameraTarget): boolean {
    if (!this.active || !this.scorer) return true;

    this.elapsed += dt;

    // 1. Scorer sprints out from goal toward corner, then triggers signature personality move
    const distToCorner = this.scorer.position.distanceTo(this.cornerTarget);
    const runDuration = this.personality === 'airplane' ? 2.4 : 1.35;

    if (distToCorner > 2.6 && this.elapsed < runDuration) {
      const nearGoalMouth = Math.abs(this.scorer.position.z) > PITCH_HALF_L - 4.5 && Math.abs(this.scorer.position.x) < 5.8;
      if (nearGoalMouth) {
        const sideSign = Math.sign(this.cornerTarget.x || 1);
        const inwardZ = this.scorer.position.z < 0 ? 1 : -1;
        _dir.set(sideSign * 0.85, 0, inwardZ * 0.52).normalize();
      } else {
        _dir.subVectors(this.cornerTarget, this.scorer.position).setY(0).normalize();
      }
      this.steerClearOfGoalFrame(this.scorer, _dir);
      this.scorer.poseMode = 'celebrate_airplane';
      this.scorer.stepCelebrationMove(dt, _dir, 6.2);
    } else if (this.personality === 'kneeslide') {
      // Slide forward along current momentum spraying 3D turf particles
      const slideSpd = Math.max(0, 4.6 * (1 - (this.elapsed - runDuration) / 1.4));
      _dir.set(Math.sin(this.scorer.facingYaw), 0, Math.cos(this.scorer.facingYaw));
      this.steerClearOfGoalFrame(this.scorer, _dir);
      this.scorer.poseMode = 'celebrate_kneeslide';
      this.scorer.stepCelebrationMove(dt, _dir, slideSpd);
    } else if (this.personality === 'siuu') {
      this.scorer.poseMode = 'celebrate_siuu';
      this.scorer.stepCelebrationMove(dt, _dir.set(0, 0, 0), 0);
    } else {
      this.scorer.poseMode = 'celebrate_airplane';
      this.scorer.stepCelebrationMove(dt, _dir.set(0, 0, 0), 0);
    }

    // 2–3 teammates sprint over to join the scorer
    for (let i = 0; i < this.celebratingMates.length; i++) {
      const mate = this.celebratingMates[i];
      const offsetX = (i - 1) * 1.45;
      _dir.set(this.scorer.position.x + offsetX - mate.position.x, 0, this.scorer.position.z - mate.position.z);
      const d = _dir.length();
      if (d > 1.9) {
        _dir.divideScalar(d);
        this.steerClearOfGoalFrame(mate, _dir);
        mate.stepCelebrationMove(dt, _dir, 5.8);
      } else {
        mate.stepCelebrationMove(dt, _dir.set(0, 0, 0), 0);
      }
    }

    if (this.frustratedGK) {
      this.frustratedGK.stepCelebrationMove(dt, _dir.set(0, 0, 0), 0);
    }
    for (const def of this.frustratedDefenders) {
      def.stepCelebrationMove(dt, _dir.set(0, 0, 0), 0);
    }

    void sound;

    // 2. Dynamic Field-Level Swoop Camera behind & sweeping around the scorer
    const t = Math.min(1, this.elapsed / this.duration);
    const orbitAngle = this.scorer.facingYaw + Math.PI + THREE.MathUtils.lerp(-0.45, 0.72, t);
    const dist = THREE.MathUtils.lerp(6.8, 4.4, t);
    const camY = THREE.MathUtils.lerp(2.6, 1.55, t);
    outCam.camPos.set(
      THREE.MathUtils.clamp(this.scorer.position.x + Math.sin(orbitAngle) * dist, -PITCH_HALF_W, PITCH_HALF_W),
      camY,
      THREE.MathUtils.clamp(this.scorer.position.z + Math.cos(orbitAngle) * dist, -PITCH_HALF_L, PITCH_HALF_L)
    );
    outCam.lookAt.set(this.scorer.position.x, 1.15, this.scorer.position.z);
    outCam.fov = THREE.MathUtils.lerp(42, 36, t);

    if (this.elapsed >= this.duration) {
      this.stop();
      return true;
    }
    return false;
  }

  public stop(): void {
    this.active = false;
    if (this.scorer) this.scorer.poseMode = 'normal';
    for (const mate of this.celebratingMates) mate.poseMode = 'normal';
    if (this.frustratedGK) this.frustratedGK.poseMode = 'normal';
    for (const def of this.frustratedDefenders) def.poseMode = 'normal';
    this.scorer = null;
    this.celebratingMates = [];
    this.frustratedGK = null;
    this.frustratedDefenders = [];
  }
}
