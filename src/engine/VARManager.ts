import type { TeamSide } from './types';

/**
 * Mini-VAR Review System: evaluates tight 100%-volume goal-line calls and penalty-box
 * challenges, driving a crisp broadcast VAR Monitor + laser-line verification banner.
 */
export class VARManager {
  public activeBanner: string | null = null;
  public pendingOutcome: 'goal_stands' | 'penalty_awarded' | null = null;
  public pendingTeam: TeamSide = 'home';
  public goalLinePct: number | null = null;

  public shouldTriggerGoalVAR(shotSpeedKmh: number, goalLineMarginMeters: number): boolean {
    // Trigger VAR check on tight goal-line margins (< 0.14m over full ball width) or blistering strikes
    return goalLineMarginMeters < 0.14 || shotSpeedKmh > 92 || Math.random() < 0.18;
  }

  public startGoalCheck(team: TeamSide, goalLineMarginMeters = 0.06): void {
    this.pendingTeam = team;
    this.pendingOutcome = 'goal_stands';
    this.goalLinePct = Number((100 + Math.min(8.5, Math.max(0.4, goalLineMarginMeters * 22))).toFixed(1));
    this.activeBanner = 'VAR REVIEW · GOAL-LINE 100% VOLUME CHECK';
  }

  public startPenaltyCheck(awardedTo: TeamSide): void {
    this.pendingTeam = awardedTo;
    this.pendingOutcome = 'penalty_awarded';
    this.goalLinePct = null;
    this.activeBanner = 'VAR REVIEW · PENALTY AREA CHALLENGE';
  }

  public resolveBanner(): string {
    const label =
      this.pendingOutcome === 'penalty_awarded'
        ? 'VAR DECISION · PENALTY AWARDED!'
        : `VAR DECISION · GOAL CONFIRMED (${this.goalLinePct ?? 101.2}% OVER LINE)`;
    this.activeBanner = label;
    return label;
  }

  public clear(): void {
    this.activeBanner = null;
    this.pendingOutcome = null;
    this.goalLinePct = null;
  }
}
