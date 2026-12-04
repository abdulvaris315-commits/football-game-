import type { MatchDurationMinutes } from './types';

/**
 * 90-Minute Scaled Broadcast Football Clock + Dynamic Injury Time (+1' to +4').
 * Scales real match length (2m / 3m / 5m) linearly to 90:00 (45:00 Halftime, 90:00 Full-Time),
 * and appends +1' to +4' stoppage time dynamically based on goals, VAR, fouls, and subs.
 */
export class MatchClock {
  public matchDurationMinutes: MatchDurationMinutes = 3;
  public elapsedRealSeconds = 0;
  public matchHalf: 1 | 2 = 1;

  public inInjuryTime = false;
  public injuryTimeMinutes = 0;
  private injuryTimeElapsedSeconds = 0;
  private injuryStoppagePoints = 0;

  public get totalRegularSeconds(): number {
    return this.matchDurationMinutes * 60;
  }

  public get halfRegularSeconds(): number {
    return this.totalRegularSeconds * 0.5;
  }

  /** Real seconds per 1 broadcast football minute */
  public get realSecondsPerBroadcastMinute(): number {
    return this.totalRegularSeconds / 90;
  }

  public reset(): void {
    this.elapsedRealSeconds = 0;
    this.matchHalf = 1;
    this.inInjuryTime = false;
    this.injuryTimeMinutes = 0;
    this.injuryTimeElapsedSeconds = 0;
    this.injuryStoppagePoints = 0;
  }

  public addStoppageEvent(weight = 1): void {
    this.injuryStoppagePoints += weight;
  }

  public startSecondHalf(): void {
    this.matchHalf = 2;
    this.elapsedRealSeconds = this.halfRegularSeconds;
    this.inInjuryTime = false;
    this.injuryTimeMinutes = 0;
    this.injuryTimeElapsedSeconds = 0;
    this.injuryStoppagePoints = 0;
  }

  public get broadcastMinute(): number {
    const baseMin = (this.elapsedRealSeconds / this.totalRegularSeconds) * 90;
    if (this.inInjuryTime) {
      const added = Math.floor(this.injuryTimeElapsedSeconds / this.realSecondsPerBroadcastMinute);
      return (this.matchHalf === 1 ? 45 : 90) + added;
    }
    return Math.min(this.matchHalf === 1 ? 45 : 90, Math.floor(baseMin) + 1);
  }

  public get formattedClockLabel(): string {
    if (this.inInjuryTime) {
      const cap = this.matchHalf === 1 ? '45:00' : '90:00';
      return cap;
    }
    const broadcastTotalSec = (this.elapsedRealSeconds / this.totalRegularSeconds) * 90 * 60;
    const mins = Math.floor(broadcastTotalSec / 60);
    const secs = Math.floor(broadcastTotalSec % 60);
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }

  /**
   * Advances broadcast clock during active play and returns 'halftime' or 'fulltime' when period + injury time expires.
   */
  public update(dt: number): 'none' | 'entered_injury' | 'halftime' | 'fulltime' {
    if (this.inInjuryTime) {
      this.injuryTimeElapsedSeconds += dt;
      const injuryRealDuration = this.injuryTimeMinutes * this.realSecondsPerBroadcastMinute;
      if (this.injuryTimeElapsedSeconds >= injuryRealDuration) {
        this.inInjuryTime = false;
        return this.matchHalf === 1 ? 'halftime' : 'fulltime';
      }
      return 'none';
    }

    this.elapsedRealSeconds += dt;
    const targetHalfEnd = this.matchHalf === 1 ? this.halfRegularSeconds : this.totalRegularSeconds;

    if (this.elapsedRealSeconds >= targetHalfEnd) {
      this.elapsedRealSeconds = targetHalfEnd;
      this.inInjuryTime = true;
      this.injuryTimeElapsedSeconds = 0;
      this.injuryTimeMinutes = Math.min(4, Math.max(1, 1 + Math.floor(this.injuryStoppagePoints * 0.45)));
      return 'entered_injury';
    }

    return 'none';
  }
}
