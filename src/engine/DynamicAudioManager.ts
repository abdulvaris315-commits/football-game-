import * as THREE from 'three';
import { PITCH_HALF_L, PITCH_HALF_W } from './Pitch';
import type { SoundFX } from './SoundFX';

export interface DynamicAudioContext {
  ballPos: THREE.Vector3;
  ballSpeed: number;
  homeScore: number;
  awayScore: number;
  broadcastMinute: number;
  inInjuryTime: boolean;
  isPenaltyMode: boolean;
  isPlaying: boolean;
}

/**
 * Dynamic Stadium Audio Director:
 * Continuously modulates ambient stadium crowd cheering intensity based on:
 *  1. Ball proximity to either goal & attacking box pressure
 *  2. Match excitement (close scoreline, late-minute tension >= 75', injury time, fast tempo)
 *  3. Significant match events (goals, heavy tackles/fouls, big GK saves, woodwork hits, shots)
 *
 * Uses smooth exponential attack/release envelopes with zero per-frame allocations.
 */
export class DynamicAudioManager {
  private currentIntensity = 0.22;
  private eventBoost = 0;
  private tensionPulse = 0;
  private lastSwellTimeSec = -10;
  private lastGaspTimeSec = -10;

  public reset(): void {
    this.currentIntensity = 0.24;
    this.eventBoost = 0;
    this.tensionPulse = 0;
  }

  public update(dt: number, sound: SoundFX, ctx: DynamicAudioContext): void {
    if (sound.muted) {
      sound.setCrowdIntensity(0);
      return;
    }

    // Smoothly decay transient event spikes & tension pulses
    this.eventBoost = Math.max(0, this.eventBoost - dt * 0.34);
    this.tensionPulse = Math.max(0, this.tensionPulse - dt * 0.55);

    if (ctx.isPenaltyMode) {
      const targetPen = THREE.MathUtils.clamp(0.42 + this.eventBoost * 0.58, 0.2, 1.0);
      const alpha = 1 - Math.exp(-3.8 * dt);
      this.currentIntensity = THREE.MathUtils.lerp(this.currentIntensity, targetPen, alpha);
      sound.setCrowdIntensity(this.currentIntensity);
      return;
    }

    if (!ctx.isPlaying) {
      const idleTarget = THREE.MathUtils.clamp(0.18 + this.eventBoost * 0.65, 0.14, 0.95);
      const alpha = 1 - Math.exp(-2.6 * dt);
      this.currentIntensity = THREE.MathUtils.lerp(this.currentIntensity, idleTarget, alpha);
      sound.setCrowdIntensity(this.currentIntensity);
      return;
    }

    // 1. Goal Proximity Factor (0 at midfield -> 1 inside 6-yard / penalty box)
    const distToNearestGoalZ = Math.max(0, PITCH_HALF_L - Math.abs(ctx.ballPos.z));
    const goalZFactor = THREE.MathUtils.clamp(1 - distToNearestGoalZ / 18.0, 0, 1);
    const centralityFactor = THREE.MathUtils.clamp(1 - Math.abs(ctx.ballPos.x) / (PITCH_HALF_W * 0.85), 0.25, 1);
    const goalProximity = goalZFactor * goalZFactor * (0.55 + centralityFactor * 0.45);

    // 2. Match Excitement Factor (close scoreline + late-game drama + ball speed tempo)
    const scoreDiff = Math.abs(ctx.homeScore - ctx.awayScore);
    const closeGameFactor = scoreDiff === 0 ? 1.0 : scoreDiff === 1 ? 0.82 : scoreDiff === 2 ? 0.45 : 0.22;
    const lateMinuteFactor =
      ctx.inInjuryTime
        ? 1.0
        : THREE.MathUtils.clamp((ctx.broadcastMinute - 65) / 25, 0, 1);
    const tempoFactor = THREE.MathUtils.clamp(ctx.ballSpeed / 22.0, 0, 1);

    const baseCrowd = 0.22 + closeGameFactor * 0.10 + lateMinuteFactor * closeGameFactor * 0.14;
    const excitementTarget = THREE.MathUtils.clamp(
      baseCrowd +
        goalProximity * (0.38 + lateMinuteFactor * 0.14) +
        tempoFactor * 0.08 +
        this.eventBoost * 0.56 +
        this.tensionPulse * 0.22,
      0.16,
      1.0
    );

    // Fast attack when crowd surges, smooth organic decay as tension eases
    const rate = excitementTarget > this.currentIntensity ? 4.8 : 1.75;
    const alpha = 1 - Math.exp(-rate * dt);
    this.currentIntensity = THREE.MathUtils.lerp(this.currentIntensity, excitementTarget, alpha);
    sound.setCrowdIntensity(this.currentIntensity);
  }

  public onGoal(sound: SoundFX, isHomeGoal: boolean): void {
    this.eventBoost = 1.0;
    this.tensionPulse = 0.8;
    sound.playGoalCheer();
    sound.playCrowdChantSwell(isHomeGoal ? 1.0 : 0.72);
  }

  public onShot(sound: SoundFX, onTarget: boolean, isPowerShot = false): void {
    this.tensionPulse = Math.max(this.tensionPulse, isPowerShot ? 0.88 : onTarget ? 0.62 : 0.35);
    this.eventBoost = Math.max(this.eventBoost, isPowerShot ? 0.65 : onTarget ? 0.42 : 0.2);
    const now = performance.now() * 0.001;
    if ((onTarget || isPowerShot) && now - this.lastSwellTimeSec > 2.2) {
      this.lastSwellTimeSec = now;
      sound.playCrowdChantSwell(isPowerShot ? 0.78 : 0.48);
    }
  }

  public onSave(sound: SoundFX): void {
    this.eventBoost = Math.max(this.eventBoost, 0.72);
    sound.playCrowdApplause(0.82);
    const now = performance.now() * 0.001;
    if (now - this.lastSwellTimeSec > 1.8) {
      this.lastSwellTimeSec = now;
      sound.playCrowdChantSwell(0.65);
    }
  }

  public onWoodwork(sound: SoundFX): void {
    this.eventBoost = Math.max(this.eventBoost, 0.78);
    this.tensionPulse = 0.9;
    const now = performance.now() * 0.001;
    if (now - this.lastGaspTimeSec > 1.2) {
      this.lastGaspTimeSec = now;
      sound.playCrowdGasp(0.95);
    }
  }

  public onHeavyTackle(sound: SoundFX, isFoul: boolean): void {
    this.eventBoost = Math.max(this.eventBoost, isFoul ? 0.66 : 0.38);
    this.tensionPulse = Math.max(this.tensionPulse, isFoul ? 0.7 : 0.4);
    const now = performance.now() * 0.001;
    if (now - this.lastGaspTimeSec > 1.4) {
      this.lastGaspTimeSec = now;
      sound.playCrowdGasp(isFoul ? 0.88 : 0.52);
    }
  }
}
