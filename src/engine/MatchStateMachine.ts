import type { MatchPhase, OutOfBoundsEvent, TeamSide } from './types';

export interface BlackoutTransitionTask {
  duration: number;
  elapsed: number;
  midpointApplied: boolean;
  nextPhase: MatchPhase;
  onMidpoint: () => void;
}

const MAX_BLACKOUT_DURATION_SEC = 0.35;

/**
 * Strict Match State Machine governing all gameplay transitions so players,
 * cameras, set pieces, celebrations, VAR, and UI buttons never freeze or conflict.
 * Guarantees that blackout transitions always fade cleanly to opacity 0 within <= 400ms.
 */
export class MatchStateMachine {
  public phase: MatchPhase = 'prematch';
  public phaseBeforePause: MatchPhase = 'playing';
  public phaseTimer = 0;

  public kickoffTeam: TeamSide = 'home';
  public activeSetPiece: OutOfBoundsEvent | null = null;
  public blackoutOpacity = 0;

  private blackoutTask: BlackoutTransitionTask | null = null;
  private isExecutingMidpoint = false;
  private blackoutWatchdogId: number | null = null;
  private onForceCleanupCallback: (() => void) | null = null;

  public setForceCleanupCallback(cb: (() => void) | null): void {
    this.onForceCleanupCallback = cb;
  }

  /**
   * Deterministic cleanup: immediately hides blackout overlay and cancels any pending watchdog timer.
   */
  public forceClearBlackout(): void {
    if (this.blackoutWatchdogId !== null) {
      window.clearTimeout(this.blackoutWatchdogId);
      this.blackoutWatchdogId = null;
    }
    this.blackoutTask = null;
    this.blackoutOpacity = 0;
  }

  public setPrematch(): void {
    this.forceClearBlackout();
    this.phase = 'prematch';
    this.phaseTimer = 0;
    this.activeSetPiece = null;
  }

  public startKickoffReady(kickoffTeam: TeamSide): void {
    this.kickoffTeam = kickoffTeam;
    this.activeSetPiece = null;
    // If Away has kickoff, AI passes automatically after 0.85s; if Home, waits for user pass/touch!
    this.phaseTimer = kickoffTeam === 'away' ? 0.85 : 0;
    if (!this.isExecutingMidpoint) {
      this.forceClearBlackout();
      this.phase = 'kickoff_ready';
    }
  }

  public startPlaying(): void {
    if (!this.isExecutingMidpoint) {
      this.forceClearBlackout();
      this.phase = 'playing';
    }
    this.activeSetPiece = null;
    this.phaseTimer = 0;
  }

  public startGoalSlowmo(duration = 0.5): void {
    this.forceClearBlackout();
    this.phase = 'goal_slowmo';
    this.phaseTimer = duration;
    this.activeSetPiece = null;
  }

  public startCelebration(duration = 3.2): void {
    this.forceClearBlackout();
    this.phase = 'celebration';
    this.phaseTimer = duration;
    this.activeSetPiece = null;
  }

  public startGoalReplay(duration = 6.0): void {
    this.forceClearBlackout();
    this.phase = 'goal_replay';
    this.phaseTimer = duration;
    this.activeSetPiece = null;
  }

  public startVarReview(duration = 2.2): void {
    this.forceClearBlackout();
    this.phase = 'var_review';
    this.phaseTimer = duration;
  }

  public startOffsideFreeze(duration = 1.4): void {
    this.forceClearBlackout();
    this.phase = 'offside_freeze';
    this.phaseTimer = duration;
    this.activeSetPiece = null;
  }

  public startRefereeLock(duration = 1.4): void {
    this.forceClearBlackout();
    this.phase = 'referee_lock';
    this.phaseTimer = duration;
    this.activeSetPiece = null;
  }

  public startSetPieceReady(evt: OutOfBoundsEvent): void {
    this.activeSetPiece = evt;
    // If Away takes throw-in / corner / goal kick / free kick, AI kicks after 0.75s; if Home, waits for user!
    this.phaseTimer = evt.awardedTo === 'away' ? 0.75 : 0;
    if (!this.isExecutingMidpoint) {
      this.forceClearBlackout();
      this.phase = 'set_piece_ready';
    }
  }

  public startFreeKickPov(evt: OutOfBoundsEvent): void {
    this.activeSetPiece = evt;
    this.phaseTimer = 0;
    if (!this.isExecutingMidpoint) {
      this.forceClearBlackout();
      this.phase = 'free_kick_pov';
    }
  }

  /**
   * Ultra-fast <= 0.38s Broadcast Blackout Fade (0 -> 1 -> 0) that snaps all 14 players
   * cleanly into formation at peak opacity, backed by a deterministic 400ms setTimeout cleanup
   * so the overlay can NEVER get stuck visible regardless of overlapping state changes.
   */
  public triggerBlackoutTransition(
    nextPhase: MatchPhase,
    onMidpoint: () => void,
    duration = 0.35
  ): void {
    this.forceClearBlackout();
    const clampedDuration = Math.min(MAX_BLACKOUT_DURATION_SEC, Math.max(0.2, duration));

    this.phase = 'blackout';
    this.blackoutTask = {
      duration: clampedDuration,
      elapsed: 0,
      midpointApplied: false,
      nextPhase,
      onMidpoint,
    };
    this.blackoutOpacity = 0;

    // Deterministic 400ms watchdog guarantee: completes midpoint if missed and forces opacity = 0
    this.blackoutWatchdogId = window.setTimeout(() => {
      this.blackoutWatchdogId = null;
      const pending = this.blackoutTask;
      if (pending) {
        if (!pending.midpointApplied) {
          pending.midpointApplied = true;
          this.isExecutingMidpoint = true;
          try {
            pending.onMidpoint();
          } finally {
            this.isExecutingMidpoint = false;
          }
        }
        this.blackoutTask = null;
        this.blackoutOpacity = 0;
        if (this.phase === 'blackout') {
          this.phase = pending.nextPhase;
        }
      } else {
        this.blackoutOpacity = 0;
      }
      this.onForceCleanupCallback?.();
    }, 360);
  }

  public stepBlackout(dt: number): boolean {
    const task = this.blackoutTask;
    if (!task) {
      this.forceClearBlackout();
      return true;
    }

    task.elapsed += dt;
    const half = task.duration * 0.5;

    if (task.elapsed < half) {
      this.blackoutOpacity = Math.min(1, task.elapsed / half);
      return false;
    }

    if (!task.midpointApplied) {
      task.midpointApplied = true;
      this.blackoutOpacity = 1;
      // Guard phase mutation during onMidpoint so the fade-out half (1 -> 0) always runs to completion
      this.isExecutingMidpoint = true;
      try {
        task.onMidpoint();
      } finally {
        this.isExecutingMidpoint = false;
      }
      this.phase = 'blackout';
    }

    const fadeOutProgress = (task.elapsed - half) / half;
    this.blackoutOpacity = Math.max(0, 1 - fadeOutProgress);

    if (task.elapsed >= task.duration) {
      const targetPhase = task.nextPhase;
      this.forceClearBlackout();
      this.phase = targetPhase;
      return true;
    }

    return false;
  }

  public startHalftime(): void {
    this.forceClearBlackout();
    this.phase = 'halftime';
    this.phaseTimer = 0;
    this.activeSetPiece = null;
  }

  public startPenalties(): void {
    this.phaseTimer = 0;
    this.activeSetPiece = null;
    if (!this.isExecutingMidpoint) {
      this.forceClearBlackout();
      this.phase = 'penalties';
    }
  }

  public startFulltime(): void {
    this.forceClearBlackout();
    this.phase = 'fulltime';
    this.phaseTimer = 0;
    this.activeSetPiece = null;
  }

  public togglePause(): boolean {
    if (
      this.phase === 'prematch' ||
      this.phase === 'halftime' ||
      this.phase === 'fulltime' ||
      this.phase === 'blackout' ||
      this.phase === 'goal_slowmo' ||
      this.phase === 'celebration' ||
      this.phase === 'goal_replay' ||
      this.phase === 'var_review' ||
      this.phase === 'offside_freeze' ||
      this.phase === 'referee_lock'
    ) {
      return false;
    }

    if (this.phase === 'paused') {
      this.phase = this.phaseBeforePause;
    } else {
      this.phaseBeforePause = this.phase;
      this.phase = 'paused';
    }
    return true;
  }

  public dispose(): void {
    this.forceClearBlackout();
    this.onForceCleanupCallback = null;
  }
}
