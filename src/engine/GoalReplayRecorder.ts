import * as THREE from 'three';
import type { Ball } from './Ball';
import { PITCH_HALF_L, PITCH_HALF_W } from './Pitch';
import type { StickmanPlayer } from './StickmanPlayer';

interface PlayerFrame {
  x: number;
  z: number;
  yaw: number;
}

interface ReplayFrame {
  bx: number;
  by: number;
  bz: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  players: PlayerFrame[];
}

export interface ReplayCameraOutput {
  camPos: THREE.Vector3;
  lookAt: THREE.Vector3;
  fov: number;
}

const MAX_FRAMES = 180; // ~6.0s at 30 Hz
const RECORD_INTERVAL = 1 / 30;
const PLAYER_SLOTS = 14;

/**
 * Lightweight Zero-GC Ring-Buffer Goal Replay Recorder:
 * - Captures ball position/quaternion and all 14 stickman transforms at 30 Hz during live play.
 * - On goal, plays back the dramatic build-up & net strike (~5.5–6.0s) from a cinematic
 *   low goal-side broadcast angle at 0.78x speed.
 * - Skippable at any instant with any tap/click/key without disturbing match state.
 */
export class GoalReplayRecorder {
  private readonly buffer: ReplayFrame[] = [];
  private writeIndex = 0;
  private count = 0;
  private accumDt = 0;

  public active = false;
  private playbackTime = 0;
  private playbackDuration = 6.0;
  private orderedFrames: ReplayFrame[] = [];
  private goalId: 'north' | 'south' = 'north';

  constructor() {
    for (let i = 0; i < MAX_FRAMES; i++) {
      const players: PlayerFrame[] = [];
      for (let p = 0; p < PLAYER_SLOTS; p++) {
        players.push({ x: 0, z: 0, yaw: 0 });
      }
      this.buffer.push({
        bx: 0,
        by: 0.22,
        bz: 0,
        qx: 0,
        qy: 0,
        qz: 0,
        qw: 1,
        players,
      });
    }
  }

  public clear(): void {
    this.writeIndex = 0;
    this.count = 0;
    this.accumDt = 0;
    this.active = false;
    this.orderedFrames = [];
  }

  public record(dt: number, ball: Ball, allPlayers: StickmanPlayer[]): void {
    if (this.active) return;
    this.accumDt += dt;
    if (this.accumDt < RECORD_INTERVAL) return;
    this.accumDt -= RECORD_INTERVAL;

    const frame = this.buffer[this.writeIndex];
    frame.bx = ball.position.x;
    frame.by = ball.position.y;
    frame.bz = ball.position.z;
    frame.qx = ball.mesh.quaternion.x;
    frame.qy = ball.mesh.quaternion.y;
    frame.qz = ball.mesh.quaternion.z;
    frame.qw = ball.mesh.quaternion.w;

    const n = Math.min(PLAYER_SLOTS, allPlayers.length);
    for (let i = 0; i < n; i++) {
      const pl = allPlayers[i];
      const pf = frame.players[i];
      pf.x = pl.position.x;
      pf.z = pl.position.z;
      pf.yaw = pl.facingYaw;
    }

    this.writeIndex = (this.writeIndex + 1) % MAX_FRAMES;
    if (this.count < MAX_FRAMES) this.count++;
  }

  public startPlayback(goalId: 'north' | 'south', maxDuration = 6.0): boolean {
    if (this.count < 18) return false;
    this.goalId = goalId;
    this.orderedFrames = [];
    const startIdx = this.count < MAX_FRAMES ? 0 : this.writeIndex;
    // Play back the final ~135 frames (~4.5s real play -> ~5.8s cinematic 0.78x slow-mo)
    const takeCount = Math.min(this.count, 138);
    const offset = this.count - takeCount;
    for (let i = 0; i < takeCount; i++) {
      const idx = (startIdx + offset + i) % MAX_FRAMES;
      this.orderedFrames.push(this.buffer[idx]);
    }
    this.playbackTime = 0;
    this.playbackDuration = Math.min(maxDuration, (takeCount * RECORD_INTERVAL) / 0.78);
    this.active = true;
    return true;
  }

  public updatePlayback(
    dt: number,
    ball: Ball,
    allPlayers: StickmanPlayer[],
    outCam: ReplayCameraOutput
  ): boolean {
    if (!this.active || this.orderedFrames.length < 2) {
      this.active = false;
      return true;
    }

    this.playbackTime += dt;
    const norm = Math.min(1, this.playbackTime / Math.max(0.1, this.playbackDuration));
    const exactIdx = norm * (this.orderedFrames.length - 1);
    const i0 = Math.floor(exactIdx);
    const i1 = Math.min(this.orderedFrames.length - 1, i0 + 1);
    const frac = exactIdx - i0;

    const f0 = this.orderedFrames[i0];
    const f1 = this.orderedFrames[i1];

    // Interpolate ball visual cleanly without mutating physics state permanently
    const bx = THREE.MathUtils.lerp(f0.bx, f1.bx, frac);
    const by = THREE.MathUtils.lerp(f0.by, f1.by, frac);
    const bz = THREE.MathUtils.lerp(f0.bz, f1.bz, frac);
    ball.position.set(bx, by, bz);
    ball.mesh.quaternion.set(f0.qx, f0.qy, f0.qz, f0.qw);
    ball.commitVisuals();

    // Interpolate all 14 players smoothly
    const n = Math.min(PLAYER_SLOTS, allPlayers.length);
    for (let i = 0; i < n; i++) {
      const p0 = f0.players[i];
      const p1 = f1.players[i];
      const pl = allPlayers[i];
      const px = THREE.MathUtils.lerp(p0.x, p1.x, frac);
      const pz = THREE.MathUtils.lerp(p0.z, p1.z, frac);
      let dYaw = p1.yaw - p0.yaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      pl.position.set(px, 0, pz);
      pl.facingYaw = p0.yaw + dYaw * frac;
      pl.rootGroup.position.set(px, 0, pz);
      pl.rootGroup.rotation.y = pl.facingYaw;
    }

    // Dramatic goal-side broadcast replay camera tracking the ball into the net
    const goalZ = this.goalId === 'north' ? -PITCH_HALF_L : PITCH_HALF_L;
    const sideSign = bx >= 0 ? -1 : 1;
    outCam.camPos.set(
      THREE.MathUtils.clamp(sideSign * 11.5 + bx * 0.25, -(PITCH_HALF_W - 2), PITCH_HALF_W - 2),
      THREE.MathUtils.lerp(4.0, 2.5, norm),
      THREE.MathUtils.clamp(goalZ + (this.goalId === 'north' ? 11 : -11) + (bz - goalZ) * 0.25, -(PITCH_HALF_L + 3), PITCH_HALF_L + 3)
    );
    outCam.lookAt.set(bx, Math.max(0.85, by), bz);
    outCam.fov = THREE.MathUtils.lerp(40, 34, norm);

    if (this.playbackTime >= this.playbackDuration) {
      this.active = false;
      return true;
    }
    return false;
  }

  public stop(): void {
    this.active = false;
  }
}
