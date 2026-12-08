import * as THREE from 'three';
import type {
  MatchCardRecord,
  MatchGoalRecord,
  MatchReportSummary,
  TeamSide,
} from './types';

interface PlayerRatingEntry {
  name: string;
  team: TeamSide;
  score: number;
}

/**
 * Real-time match analytics & MOTM rating accumulator for Full-Time Broadcast Match Report.
 */
export class MatchStatsTracker {
  public homePossessionTicks = 0;
  public awayPossessionTicks = 0;

  public homeShots = 0;
  public awayShots = 0;
  public homeShotsOnTarget = 0;
  public awayShotsOnTarget = 0;

  public homeXG = 0;
  public awayXG = 0;

  public homePassesAttempted = 0;
  public homePassesCompleted = 0;
  public awayPassesAttempted = 0;
  public awayPassesCompleted = 0;

  public homeSaves = 0;
  public awaySaves = 0;
  public homeFouls = 0;
  public awayFouls = 0;

  public goals: MatchGoalRecord[] = [];
  public cards: MatchCardRecord[] = [];

  private playerRatings = new Map<string, PlayerRatingEntry>();
  private lastPasser: { team: TeamSide; playerId: string; playerName: string; time: number } | null = null;
  private matchElapsed = 0;

  public reset(): void {
    this.homePossessionTicks = 0;
    this.awayPossessionTicks = 0;
    this.homeShots = 0;
    this.awayShots = 0;
    this.homeShotsOnTarget = 0;
    this.awayShotsOnTarget = 0;
    this.homeXG = 0;
    this.awayXG = 0;
    this.homePassesAttempted = 0;
    this.homePassesCompleted = 0;
    this.awayPassesAttempted = 0;
    this.awayPassesCompleted = 0;
    this.homeSaves = 0;
    this.awaySaves = 0;
    this.homeFouls = 0;
    this.awayFouls = 0;
    this.goals = [];
    this.cards = [];
    this.playerRatings.clear();
    this.lastPasser = null;
    this.matchElapsed = 0;
  }

  public tickPossession(dt: number, side: TeamSide | null): void {
    this.matchElapsed += dt;
    if (side === 'home') this.homePossessionTicks += 1;
    else if (side === 'away') this.awayPossessionTicks += 1;
  }

  private bumpRating(playerId: string, name: string, team: TeamSide, delta: number): void {
    const existing = this.playerRatings.get(playerId);
    if (existing) {
      existing.score += delta;
    } else {
      this.playerRatings.set(playerId, { name, team, score: 6.4 + delta });
    }
  }

  public recordPassAttempt(team: TeamSide, playerId: string, playerName: string): void {
    if (team === 'home') this.homePassesAttempted += 1;
    else this.awayPassesAttempted += 1;
    this.lastPasser = { team, playerId, playerName, time: this.matchElapsed };
  }

  public cancelPendingPass(): void {
    this.lastPasser = null;
  }

  public recordPassCompletion(team: TeamSide, receiverId: string, receiverName: string): void {
    if (!this.lastPasser) return;

    // Ignore the passer's own kick/follow-through touch registration so we NEVER prematurely erase the pending pass!
    if (this.lastPasser.team === team && this.lastPasser.playerId === receiverId) {
      return;
    }

    // Opponent touched/intercepted the ball -> pending pass is incomplete
    if (this.lastPasser.team !== team) {
      this.lastPasser = null;
      return;
    }

    // Teammate received the pass cleanly within the 6.5s flight window
    if (this.matchElapsed - this.lastPasser.time < 6.5) {
      if (team === 'home') this.homePassesCompleted += 1;
      else this.awayPassesCompleted += 1;
      this.bumpRating(this.lastPasser.playerId, this.lastPasser.playerName, team, 0.08);
      this.bumpRating(receiverId, receiverName, team, 0.04);
    }
    this.lastPasser = null;
  }

  public recordShot(
    team: TeamSide,
    playerId: string,
    playerName: string,
    shotPos: THREE.Vector3,
    targetGoalZ: number,
    onTarget: boolean
  ): void {
    // A shot ends any preceding pass window cleanly
    this.lastPasser = null;
    const dx = Math.abs(shotPos.x);
    const dz = Math.abs(targetGoalZ - shotPos.z);
    const dist = Math.hypot(dx, dz);
    const angleFactor = THREE.MathUtils.clamp(dz / Math.max(1, dist), 0.25, 1.0);
    // Realistic Expected Goals (xG): 0.03 outside box up to 0.45 inside 6-yard box
    let baseXG: number;
    if (dist <= 6.5) {
      baseXG = THREE.MathUtils.lerp(0.45, 0.26, dist / 6.5);
    } else if (dist <= 17.5) {
      baseXG = THREE.MathUtils.lerp(0.25, 0.08, (dist - 6.5) / 11.0);
    } else {
      baseXG = THREE.MathUtils.lerp(0.07, 0.03, THREE.MathUtils.clamp((dist - 17.5) / 14.0, 0, 1));
    }
    const rawXG = THREE.MathUtils.clamp(baseXG * (0.45 + 0.55 * angleFactor), 0.03, 0.45);

    if (team === 'home') {
      this.homeShots += 1;
      this.homeXG += rawXG;
      if (onTarget) this.homeShotsOnTarget += 1;
    } else {
      this.awayShots += 1;
      this.awayXG += rawXG;
      if (onTarget) this.awayShotsOnTarget += 1;
    }

    this.bumpRating(playerId, playerName, team, onTarget ? 0.35 : 0.12);
  }

  public recordSave(team: TeamSide, gkId: string, gkName: string): void {
    if (team === 'home') this.homeSaves += 1;
    else this.awaySaves += 1;
    this.bumpRating(gkId, gkName, team, 0.55);
  }

  public recordTackleWon(team: TeamSide, playerId: string, playerName: string): void {
    this.bumpRating(playerId, playerName, team, 0.32);
  }

  public recordFoul(
    team: TeamSide,
    playerId: string,
    playerName: string,
    card: 'Y' | 'R' | null,
    minute: number
  ): void {
    if (team === 'home') this.homeFouls += 1;
    else this.awayFouls += 1;
    if (card) {
      this.cards.push({ playerName, team, card, minute });
      this.bumpRating(playerId, playerName, team, card === 'R' ? -1.1 : -0.45);
    } else {
      this.bumpRating(playerId, playerName, team, -0.2);
    }
  }

  public recordGoal(
    team: TeamSide,
    scorerId: string,
    scorerName: string,
    scorerNumber: number,
    minute: number
  ): void {
    let assistName: string | undefined;
    if (
      this.lastPasser &&
      this.lastPasser.team === team &&
      this.lastPasser.playerId !== scorerId &&
      this.matchElapsed - this.lastPasser.time < 5.0
    ) {
      assistName = this.lastPasser.playerName;
      this.bumpRating(this.lastPasser.playerId, this.lastPasser.playerName, team, 0.9);
    }

    this.goals.push({
      scorerName,
      scorerNumber,
      assistName,
      team,
      minute,
    });
    this.bumpRating(scorerId, scorerName, team, 1.45);
    this.lastPasser = null;
  }

  public buildSummary(
    homeScore: number,
    awayScore: number,
    decidedByPenalties = false,
    penaltyHomeScore = 0,
    penaltyAwayScore = 0
  ): MatchReportSummary {
    const totalPoss = this.homePossessionTicks + this.awayPossessionTicks;
    const homePossessionPct = totalPoss > 0 ? Math.round((this.homePossessionTicks / totalPoss) * 100) : 50;

    const homePassAccuracy =
      this.homePassesAttempted > 0
        ? Math.min(100, Math.round((this.homePassesCompleted / this.homePassesAttempted) * 100))
        : 85;
    const awayPassAccuracy =
      this.awayPassesAttempted > 0
        ? Math.min(100, Math.round((this.awayPassesCompleted / this.awayPassesAttempted) * 100))
        : 82;

    let bestEntry: PlayerRatingEntry = { name: 'CR7', team: 'home', score: 7.4 };
    for (const entry of this.playerRatings.values()) {
      if (entry.score > bestEntry.score) {
        bestEntry = entry;
      }
    }

    return {
      homeScore,
      awayScore,
      homePossessionPct,
      homeShots: this.homeShots,
      awayShots: this.awayShots,
      homeShotsOnTarget: this.homeShotsOnTarget,
      awayShotsOnTarget: this.awayShotsOnTarget,
      homeXG: Number(this.homeXG.toFixed(2)),
      awayXG: Number(this.awayXG.toFixed(2)),
      homePassAccuracy,
      awayPassAccuracy,
      homeSaves: this.homeSaves,
      awaySaves: this.awaySaves,
      homeFouls: this.homeFouls,
      awayFouls: this.awayFouls,
      goals: [...this.goals],
      cards: [...this.cards],
      motmName: bestEntry.name,
      motmRating: Number(THREE.MathUtils.clamp(bestEntry.score, 6.2, 9.9).toFixed(1)),
      motmTeam: bestEntry.team,
      decidedByPenalties,
      penaltyHomeScore,
      penaltyAwayScore,
    };
  }
}
