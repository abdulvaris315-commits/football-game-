import * as THREE from 'three';
import type { Ball } from './Ball';
import type { PhysicsEngine } from './PhysicsEngine';
import { PENALTY_BOX_DEPTH, PENALTY_BOX_HALF_W, PITCH_HALF_L, PITCH_HALF_W, REGULATION_PITCH } from './Pitch';
import type { SoundFX } from './SoundFX';
import type { StickmanPlayer } from './StickmanPlayer';
import type { TeamSide } from './types';

const _dir = new THREE.Vector3();

export interface AerialHeaderEvent {
  winner: StickmanPlayer;
  loser: StickmanPlayer | null;
  isShotOnGoal: boolean;
  isClearance: boolean;
}

/**
 * Dedicated Aerial Duel System:
 * - Locks at most 1 attacker and 1 defender to the aerial landing ring when ball.y > 0.75m
 * - Resolves the header duel ONCE using Jumping, HeadingAccuracy, and Strength
 * - Heads the ball decisively downward to a teammate's feet (or on goal) or long & wide upfield
 * - Applies a strict 0.85s aerial-duel cooldown to completely eliminate endless header ping-pong
 */
export class AerialSystem {
  private duelCooldown = 0;
  private lockedAttacker: StickmanPlayer | null = null;
  private lockedDefender: StickmanPlayer | null = null;

  public reset(): void {
    this.duelCooldown = 0;
    this.lockedAttacker = null;
    this.lockedDefender = null;
  }

  public isLockedInDuel(player: StickmanPlayer): boolean {
    return this.lockedAttacker === player || this.lockedDefender === player;
  }

  public update(
    dt: number,
    ball: Ball,
    physics: PhysicsEngine,
    homePlayers: StickmanPlayer[],
    awayPlayers: StickmanPlayer[],
    homeAttacksNorth: boolean,
    sound: SoundFX
  ): AerialHeaderEvent | null {
    if (this.duelCooldown > 0) {
      this.duelCooldown = Math.max(0, this.duelCooldown - dt);
    }

    const contest = physics.aerialContest;
    if (
      !contest.active ||
      ball.isHeldByGK ||
      ball.goalScoredLock ||
      ball.outOfBoundsLock ||
      ball.position.y < 0.75
    ) {
      this.lockedAttacker = null;
      this.lockedDefender = null;
      return null;
    }

    // Lock at most 1 attacker and 1 defender to the landing zone
    const attackingTeam: TeamSide = ball.lastTouchTeam ?? 'home';
    const homeCandidate = contest.attacker;
    const awayCandidate = contest.defender;

    this.lockedAttacker = attackingTeam === 'home' ? homeCandidate : awayCandidate;
    this.lockedDefender = attackingTeam === 'home' ? awayCandidate : homeCandidate;

    // Enforce strict 0.85s cooldown between aerial duels so headers never bounce back and forth
    if (this.duelCooldown > 0) {
      return null;
    }

    // Detect if aerial delivery (Cross / Corner Kick) has entered either 12m x 24m penalty box
    const inPenaltyBox =
      Math.abs(ball.position.z) >= PITCH_HALF_L - PENALTY_BOX_DEPTH &&
      Math.abs(ball.position.x) <= PENALTY_BOX_HALF_W;

    // Wait until ball enters headable altitude window AND is at peak or descending (no automatic upward-launch magnetism)
    const maxHeadY = inPenaltyBox ? 2.48 : 2.38;
    const minHeadY = inPenaltyBox ? 0.92 : 1.05;
    if (ball.position.y > maxHeadY || ball.position.y < minHeadY || ball.velocity.y > 4.5) {
      return null;
    }

    const reachRadius = inPenaltyBox ? 1.42 : 1.22;
    const candidates: StickmanPlayer[] = [];
    if (this.lockedAttacker && this.lockedAttacker.dribbleTouchCooldown <= 0) {
      const d = Math.hypot(
        this.lockedAttacker.position.x - ball.position.x,
        this.lockedAttacker.position.z - ball.position.z
      );
      if (d < reachRadius) candidates.push(this.lockedAttacker);
    }
    if (this.lockedDefender && this.lockedDefender.dribbleTouchCooldown <= 0) {
      const d = Math.hypot(
        this.lockedDefender.position.x - ball.position.x,
        this.lockedDefender.position.z - ball.position.z
      );
      if (d < reachRadius) candidates.push(this.lockedDefender);
    }

    if (candidates.length === 0) return null;

    // Score each duelist using Jumping, HeadingAccuracy, Strength, Height, and proximity/timing
    const scoreDuelist = (p: StickmanPlayer): number => {
      const jump = p.impactStats.jumping;
      const heading = p.impactStats.headingAccuracy;
      const strength = p.impactStats.strength;
      const heightBonus = (p.impactStats.heightMeters - 1.75) * 40;
      const distPenalty =
        Math.hypot(p.position.x - ball.position.x, p.position.z - ball.position.z) * 18;
      const timingBonus = Math.abs(ball.velocity.y) < 2.2 ? 6 : 0;
      return jump * 0.44 + heading * 0.28 + strength * 0.28 + heightBonus + timingBonus - distPenalty;
    };

    let winner = candidates[0];
    let loser: StickmanPlayer | null = null;
    if (candidates.length === 2) {
      const score0 = scoreDuelist(candidates[0]);
      const score1 = scoreDuelist(candidates[1]);
      if (score1 > score0) {
        winner = candidates[1];
        loser = candidates[0];
      } else {
        winner = candidates[0];
        loser = candidates[1];
      }
    }

    // Trigger leaping/diving header jump animation for contestants
    winner.triggerAerialJump();
    winner.poseMode = 'aerial_jump';
    winner.triggerKickAnim();
    winner.dribbleTouchCooldown = 0.5;
    if (loser) {
      loser.triggerAerialJump();
      loser.dribbleTouchCooldown = 0.85;
    }

    // Determine attacking direction and team lists for the winner
    const winnerAttacksNorth = winner.team === 'home' ? homeAttacksNorth : !homeAttacksNorth;
    const targetGoalZ = winnerAttacksNorth ? -PITCH_HALF_L : PITCH_HALF_L;
    const ownGoalZ = -targetGoalZ;
    const teammates = winner.team === 'home' ? homePlayers : awayPlayers;
    const isDefensiveThird = Math.abs(winner.position.z - ownGoalZ) < PENALTY_BOX_DEPTH + 4.5;
    const distToOppGoal = Math.hypot(winner.position.x, targetGoalZ - winner.position.z);
    const inAttackingBox =
      Math.abs(winner.position.z - targetGoalZ) <= PENALTY_BOX_DEPTH + 1.5 &&
      Math.abs(winner.position.x) <= PENALTY_BOX_HALF_W;

    let isShotOnGoal = false;
    let isClearance = false;

    if (inAttackingBox || distToOppGoal < 13.5) {
      // Attacking box Cross/Corner Header -> drive decisively downward toward inside corner of goal!
      isShotOnGoal = true;
      const halfGoalW = REGULATION_PITCH.goalWidth * 0.5;
      const aimCornerX = winner.position.x >= 0 ? -(halfGoalW - 0.65) : halfGoalW - 0.65;
      const accuracySpread = (1 - winner.impactStats.headingAccuracy / 100) * 0.95;
      const finalAimX = aimCornerX + (Math.random() - 0.5) * accuracySpread;
      _dir.set(finalAimX - ball.position.x, 0, targetGoalZ - ball.position.z).normalize();
      const headSpeed = 15.5 + (winner.impactStats.headingAccuracy / 100) * 5.2;
      ball.velocity.set(_dir.x * headSpeed, 1.15 + Math.random() * 0.95, _dir.z * headSpeed);
    } else if (isDefensiveThird && winner.team !== attackingTeam) {
      // Defensive clearance -> head long and wide upfield away from danger
      isClearance = true;
      const wideSign = winner.position.x >= 0 ? 1 : -1;
      const clearTargetX = wideSign * (PITCH_HALF_W - 2.5);
      const clearTargetZ = winner.position.z + (winnerAttacksNorth ? -18 : 18);
      _dir.set(clearTargetX - ball.position.x, 0, clearTargetZ - ball.position.z).normalize();
      const clearSpeed = 15.0 + (winner.impactStats.strength / 100) * 3.2;
      ball.velocity.set(_dir.x * clearSpeed, 4.6 + Math.random() * 1.2, _dir.z * clearSpeed);
    } else {
      // Midfield / build-up header -> knock decisively downward to the best open teammate's feet
      let bestMate: StickmanPlayer | null = null;
      let bestScore = -Infinity;
      const attackSign = winnerAttacksNorth ? -1 : 1;
      for (const mate of teammates) {
        if (mate === winner || mate.role === 'GK') continue;
        const d = Math.hypot(mate.position.x - winner.position.x, mate.position.z - winner.position.z);
        if (d < 3.0 || d > 18.0) continue;
        const forwardGain = (mate.position.z - winner.position.z) * attackSign;
        const score = forwardGain * 0.9 - Math.abs(d - 8.5) * 0.6;
        if (score > bestScore) {
          bestScore = score;
          bestMate = mate;
        }
      }

      if (bestMate) {
        const dx = bestMate.position.x + bestMate.velocity.x * 0.35 - ball.position.x;
        const dz = bestMate.position.z + bestMate.velocity.z * 0.35 - ball.position.z;
        const dist = Math.hypot(dx, dz) || 1;
        // Firm downward cushion pass directly toward teammate's feet (low bounce, immediately playable)
        const knockSpeed = THREE.MathUtils.clamp(dist * 0.92, 8.0, 12.2);
        ball.velocity.set((dx / dist) * knockSpeed, 0.75, (dz / dist) * knockSpeed);
      } else {
        // Fallback: knock cleanly forward along grass
        const forwardSign = winnerAttacksNorth ? -1 : 1;
        ball.velocity.set(
          Math.sin(winner.facingYaw) * 9.8,
          0.9,
          forwardSign * 9.8
        );
      }
    }

    // Nudge ball slightly forward out of the header hitbox so it cannot re-trigger
    ball.position.y = Math.min(ball.position.y, 1.85);
    ball.spin.set(0, 0, 0);
    ball.lastTouchTeam = winner.team;
    ball.lastTouchPlayerId = winner.id;
    if (isShotOnGoal) {
      const headingProb = THREE.MathUtils.clamp(0.45 + (winner.impactStats.headingAccuracy - 55) / 88, 0.35, 0.85);
      ball.markShotTriggered(winner.team, headingProb);
    }
    winner.facingYaw = Math.atan2(ball.velocity.x, ball.velocity.z);
    sound.playKick(isShotOnGoal ? 0.82 : 0.62);

    // Apply strict 0.85s aerial duel cooldown to eliminate aerial header ping-pong completely
    this.duelCooldown = 0.85;
    this.lockedAttacker = null;
    this.lockedDefender = null;

    return {
      winner,
      loser,
      isShotOnGoal,
      isClearance,
    };
  }
}
