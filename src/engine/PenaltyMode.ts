import * as THREE from 'three';
import { Ball } from './Ball';
import { PenaltySwipeDrawer, type PenaltySwipePoint } from './PenaltySwipeDrawer';
import { PENALTY_SPOT_DIST, PITCH_HALF_L, REGULATION_PITCH } from './Pitch';
import type { SoundFX } from './SoundFX';
import type { StickmanPlayer } from './StickmanPlayer';
import type { DifficultyLevel, InputState, PenaltyStateSummary, TeamSide } from './types';

const _kickVel = new THREE.Vector3();
const _kickSpin = new THREE.Vector3();
const _moveZero = new THREE.Vector3(0, 0, 0);
const _runDir = new THREE.Vector3();
const _gloveWorld = new THREE.Vector3();
const _chestWorld = new THREE.Vector3();

type KeeperAnticipation = 'anticipate' | 'wrong_way' | 'hold_center';

/**
 * Unobstructed Freehand Swipe Penalty Shootout Engine:
 * - Zero static aim reticle or target circle: powered by PenaltySwipeDrawer (3D Bézier ribbon)
 * - Exact Magnus-compensated launch following drawn curve & ease-out swipe velocity power
 * - Goalkeeper AI: lively pre-shot idle bounce, weighted anticipation (~45% read / ~35% wrong / ~20% center),
 *   0.18s–0.25s reaction delay scaled by gkReflex, Low Ground Dive vs Top-Corner Full-Stretch Leap,
 *   and dual torso + outstretched arm/glove hitboxes (clean chest catch vs high-power outward parry)
 * - AI Turn: Player swipes left/right/up/down anywhere on screen to dive their goalkeeper
 */
export class PenaltyMode {
  public active = false;
  public isStandalone = false;
  public round = 1;
  public currentTurnTeam: TeamSide = 'home';
  public phase: 'aim' | 'running' | 'result' | 'finished' = 'aim';

  public homeResults: Array<'goal' | 'miss' | 'pending'> = ['pending', 'pending', 'pending', 'pending', 'pending'];
  public awayResults: Array<'goal' | 'miss' | 'pending'> = ['pending', 'pending', 'pending', 'pending', 'pending'];
  public homeScore = 0;
  public awayScore = 0;
  public winner: TeamSide | null = null;
  public promptText = 'SWIPE TOWARD GOAL TO SHOOT';

  private shooterIndexHome = 6;
  private shooterIndexAway = 6;
  private phaseTimer = 0;
  private runElapsed = 0;
  private kickExecuted = false;
  private shotResolved = false;

  // Locked shot parameters
  private plannedAimX = 0;
  private plannedAimY = 1.25;
  private plannedControlX = 0;
  private plannedPower = 0.65;
  private plannedCurveSpinY = 0;
  private plannedTopspinX = -3.0;

  // Goalkeeper AI Anticipation, Reaction Delay & Hitbox state
  private keeperAnticipation: KeeperAnticipation = 'anticipate';
  private plannedKeeperDiveX = 0;
  private plannedKeeperDiveY = 1.25;
  private keeperReactionTimer = 0;
  private keeperDiveTriggered = false;
  private keeperDiveSign = 0; // -1 left, 0 center, +1 right
  private keeperDivePeakY = 0.5;
  private keeperHoldingBall = false;

  // User Goalkeeper swipe dive state (when AI shoots)
  private userKeeperSwipeQueued = false;
  private userKeeperDiveX = 0;
  private userKeeperDiveY = 1.25;

  // Pre-shot idle bounce oscillator
  private idleBouncePhase = 0;

  private readonly spotZ = -(PITCH_HALF_L - PENALTY_SPOT_DIST); // -23.5 (7v7 North penalty spot)
  private readonly goalLineZ = -PITCH_HALF_L; // -32.0

  public readonly swipeDrawer: PenaltySwipeDrawer;

  constructor() {
    this.swipeDrawer = new PenaltySwipeDrawer(this.spotZ, this.goalLineZ);
  }

  public attachToScene(scene: THREE.Scene): void {
    this.swipeDrawer.attachToScene(scene);
  }

  public hideReticle(): void {
    this.swipeDrawer.hide();
  }

  public start(
    ball: Ball,
    homePlayers: StickmanPlayer[],
    awayPlayers: StickmanPlayer[],
    isStandalone = false
  ): void {
    this.active = true;
    this.isStandalone = isStandalone;
    this.round = 1;
    this.currentTurnTeam = 'home';
    this.phase = 'aim';
    this.homeResults = ['pending', 'pending', 'pending', 'pending', 'pending'];
    this.awayResults = ['pending', 'pending', 'pending', 'pending', 'pending'];
    this.homeScore = 0;
    this.awayScore = 0;
    this.winner = null;
    this.shooterIndexHome = 6;
    this.shooterIndexAway = 6;
    this.setupTurn(ball, homePlayers, awayPlayers);
  }

  private setupTurn(
    ball: Ball,
    homePlayers: StickmanPlayer[],
    awayPlayers: StickmanPlayer[]
  ): void {
    this.phase = 'aim';
    this.phaseTimer = this.currentTurnTeam === 'home' ? 0 : 1.35;
    this.runElapsed = 0;
    this.kickExecuted = false;
    this.shotResolved = false;

    this.plannedAimX = 0;
    this.plannedAimY = 1.25;
    this.plannedControlX = 0;
    this.plannedPower = 0.62;
    this.plannedCurveSpinY = 0;
    this.plannedTopspinX = -3.0;

    this.keeperAnticipation = 'anticipate';
    this.plannedKeeperDiveX = 0;
    this.plannedKeeperDiveY = 1.2;
    this.keeperReactionTimer = 0;
    this.keeperDiveTriggered = false;
    this.keeperDiveSign = 0;
    this.keeperDivePeakY = 0.5;
    this.keeperHoldingBall = false;

    this.userKeeperSwipeQueued = false;
    this.userKeeperDiveX = 0;
    this.userKeeperDiveY = 1.25;
    this.idleBouncePhase = Math.random() * Math.PI * 2;
    this.swipeDrawer.hide();

    // Park non-active players well behind midfield out of camera frame
    for (let i = 0; i < 7; i++) {
      homePlayers[i].reset(new THREE.Vector3(-7.5 + i * 1.35, 0, -2.5), Math.PI);
      homePlayers[i].setControlled(false);
      awayPlayers[i].reset(new THREE.Vector3(-7.5 + i * 1.35, 0, 1.5), Math.PI);
      awayPlayers[i].setControlled(false);
    }

    const shooter =
      this.currentTurnTeam === 'home'
        ? homePlayers[this.shooterIndexHome]
        : awayPlayers[this.shooterIndexAway];
    const keeper = this.currentTurnTeam === 'home' ? awayPlayers[0] : homePlayers[0];

    // Natural curved run-up offset based on dominant foot
    const startOffsetX = shooter.impactStats.dominantFoot === 'Left' ? 1.25 : -1.25;
    shooter.reset(new THREE.Vector3(startOffsetX, 0, this.spotZ + 3.85), Math.PI);
    keeper.reset(new THREE.Vector3(0, 0, this.goalLineZ + 0.35), 0);

    if (this.currentTurnTeam === 'home') {
      this.promptText = `${shooter.displayName} · SWIPE TO SHOOT`;
    } else {
      this.promptText = 'SWIPE TO DIVE';
    }

    ball.placeAt(0, this.spotZ);
  }

  /**
   * Called on pointermove while user drags on screen during Penalty Mode.
   */
  public updateUserSwipe(points: PenaltySwipePoint[], camera: THREE.PerspectiveCamera): void {
    if (!this.active) return;

    if (this.currentTurnTeam === 'home' && this.phase === 'aim') {
      this.swipeDrawer.updateFromSwipe(points, camera);
    } else if (this.currentTurnTeam === 'away' && (this.phase === 'aim' || this.phase === 'running')) {
      // Allow live directional GK swipe while AI is preparing or running up
      if (points.length >= 2) {
        this.applyUserGoalkeeperSwipe(points);
      }
    }
  }

  /**
   * Called on pointerup when user finishes drawing their shot arc or GK dive swipe.
   */
  public releaseUserSwipe(
    points: PenaltySwipePoint[],
    camera: THREE.PerspectiveCamera,
    homePlayers: StickmanPlayer[],
    awayPlayers: StickmanPlayer[]
  ): void {
    if (!this.active) return;

    if (this.currentTurnTeam === 'home' && this.phase === 'aim') {
      this.swipeDrawer.updateFromSwipe(points, camera);
      const sol = this.swipeDrawer.finalizeReleaseSolution();
      this.swipeDrawer.hide();
      if (!sol.valid) return;

      this.plannedAimX = sol.targetX;
      this.plannedAimY = sol.targetY;
      this.plannedControlX = sol.controlX;
      this.plannedPower = sol.power;
      this.plannedCurveSpinY = sol.curveSpinY;
      this.plannedTopspinX = sol.topspinX;

      const keeper = awayPlayers[0];
      this.rollKeeperAnticipationDecision(keeper);
      this.beginRunUp();
    } else if (this.currentTurnTeam === 'away' && (this.phase === 'aim' || this.phase === 'running')) {
      if (points.length >= 2) {
        this.applyUserGoalkeeperSwipe(points);
        // If AI already struck the ball and user just swiped, execute user's GK dive right away!
        if (this.phase === 'running' && this.kickExecuted && !this.keeperDiveTriggered) {
          const keeper = homePlayers[0];
          this.triggerKeeperDiveAction(keeper, this.userKeeperDiveX, this.userKeeperDiveY);
        }
      }
    }
  }

  public cancelUserSwipe(): void {
    this.swipeDrawer.hide();
  }

  /**
   * Maps user's directional screen swipe (Left / Right / Up / Down / Diagonals) to GK dive direction & height.
   */
  private applyUserGoalkeeperSwipe(points: PenaltySwipePoint[]): void {
    const start = points[0];
    const end = points[points.length - 1];
    const dx = end.x - start.x;
    const dy = end.y - start.y; // negative = swipe UP, positive = swipe DOWN
    const dist = Math.hypot(dx, dy);
    if (dist < 0.035) return;

    // Horizontal dive direction (camera faces -Z so screen right = +X, screen left = -X)
    const horizRatio = dx / dist;
    const vertRatio = -dy / dist; // +1 = UP, -1 = DOWN

    if (Math.abs(horizRatio) > 0.28) {
      this.userKeeperDiveX = Math.sign(horizRatio) * THREE.MathUtils.clamp(1.8 + Math.abs(horizRatio) * 1.75, 1.8, 3.45);
    } else {
      // Pure vertical swipe Up/Down holds center
      this.userKeeperDiveX = 0;
    }

    // Height-matched dive: Swipe Up -> Top-Corner Leap, Swipe Down -> Low Ground Dive, Horizontal -> Mid Dive
    if (vertRatio > 0.32) {
      this.userKeeperDiveY = 2.08;
    } else if (vertRatio < -0.32) {
      this.userKeeperDiveY = 0.48;
    } else {
      this.userKeeperDiveY = 1.25;
    }

    this.userKeeperSwipeQueued = true;
  }

  /**
   * Weighted Anticipation Decision rolled the exact moment the kicker starts their run-up:
   * - ~45% chance: Anticipate shooter's aimed side (Left / Right / Center)
   * - ~35% chance: Guess and dive the wrong way
   * - ~20% chance: Hold center (saves Panenkas and central shots!)
   */
  private rollKeeperAnticipationDecision(keeper: StickmanPlayer): void {
    const roll = Math.random();
    const reflexNorm = THREE.MathUtils.clamp((keeper.impactStats.reflexes - 60) / 39, 0, 1);

    const maxDiveX = REGULATION_PITCH.goalWidth * 0.5 - 0.25;
    if (roll < 0.45) {
      this.keeperAnticipation = 'anticipate';
      if (Math.abs(this.plannedAimX) < 0.6) {
        this.plannedKeeperDiveX = 0;
      } else {
        this.plannedKeeperDiveX = Math.sign(this.plannedAimX) * THREE.MathUtils.clamp(Math.abs(this.plannedAimX), 1.5, maxDiveX);
      }
      this.plannedKeeperDiveY = this.plannedAimY;
    } else if (roll < 0.8) {
      this.keeperAnticipation = 'wrong_way';
      const wrongSign =
        Math.abs(this.plannedAimX) < 0.6 ? (Math.random() < 0.5 ? -1 : 1) : -Math.sign(this.plannedAimX);
      this.plannedKeeperDiveX = wrongSign * (1.9 + Math.random() * (maxDiveX - 1.9));
      this.plannedKeeperDiveY = 0.55 + Math.random() * 1.5;
    } else {
      this.keeperAnticipation = 'hold_center';
      this.plannedKeeperDiveX = 0;
      this.plannedKeeperDiveY = this.plannedAimY;
    }

    // Reaction delay: 0.18s (elite gkReflex) to 0.25s (lower gkReflex) after ball strike
    this.keeperReactionTimer = THREE.MathUtils.lerp(0.25, 0.18, reflexNorm);
    this.keeperDiveTriggered = false;
  }

  private beginRunUp(): void {
    this.phase = 'running';
    this.runElapsed = 0;
    this.phaseTimer = 0.76;
    this.kickExecuted = false;
    this.shotResolved = false;
    this.keeperDiveTriggered = false;
    this.keeperHoldingBall = false;
  }

  private triggerKeeperDiveAction(keeper: StickmanPlayer, targetX: number, targetY: number): void {
    this.keeperDiveTriggered = true;
    const reflexNorm = THREE.MathUtils.clamp((keeper.impactStats.reflexes - 60) / 39, 0, 1);
    const diveSpeed = THREE.MathUtils.lerp(9.6, 13.4, reflexNorm);

    if (Math.abs(targetX) > 0.45) {
      this.keeperDiveSign = Math.sign(targetX);
      // Height-matched dive: Low Ground Dive (< 1.30m) vs Top-Corner Full-Stretch Leap (>= 1.30m)
      const isTopCornerLeap = targetY >= 1.3;
      const diveHeight = isTopCornerLeap ? THREE.MathUtils.clamp(targetY, 1.45, 2.38) : 0.48;
      this.keeperDivePeakY = isTopCornerLeap ? THREE.MathUtils.clamp(targetY - 0.55, 0.72, 1.45) : 0.42;
      keeper.triggerGoalkeeperDive(targetX, diveHeight, diveSpeed);
    } else {
      // Holding center: vertical overhead claim jump if high central shot, else braced ready stance
      this.keeperDiveSign = 0;
      this.keeperDivePeakY = targetY > 1.7 ? 1.85 : 1.05;
      if (targetY > 1.72) {
        keeper.triggerGoalkeeperJump(targetY, 0.54);
      }
    }
  }

  public update(
    dt: number,
    input: InputState,
    ball: Ball,
    homePlayers: StickmanPlayer[],
    awayPlayers: StickmanPlayer[],
    sound: SoundFX,
    onScoreEffect: (team: TeamSide, scorer: StickmanPlayer, goal: boolean) => void,
    difficulty: DifficultyLevel = 'Pro'
  ): void {
    if (!this.active || this.phase === 'finished') {
      this.swipeDrawer.hide();
      return;
    }

    const shooter =
      this.currentTurnTeam === 'home'
        ? homePlayers[this.shooterIndexHome]
        : awayPlayers[this.shooterIndexAway];
    const keeper = this.currentTurnTeam === 'home' ? awayPlayers[0] : homePlayers[0];

    this.idleBouncePhase += dt;
    this.swipeDrawer.tick(dt);

    // Keep caught ball secured cleanly against keeper's chest during result beat
    if (this.keeperHoldingBall) {
      const holdY = keeper.isDiving ? 0.62 : 1.08;
      ball.position.set(keeper.position.x, holdY, keeper.position.z + 0.32);
      ball.velocity.set(0, 0, 0);
    }

    if (this.phase === 'aim') {
      if (this.currentTurnTeam === 'home') {
        // Pre-Shot Idle Bounce: lively lateral bounce & ready-stance sway on the goal line
        const lateralSway = Math.sin(this.idleBouncePhase * 2.6) * 0.62;
        const bounceHop = Math.abs(Math.sin(this.idleBouncePhase * 5.6)) * 0.08;
        keeper.position.x = THREE.MathUtils.lerp(keeper.position.x, lateralSway, 1 - Math.exp(-7 * dt));
        keeper.position.y = bounceHop;

        shooter.updateAI(dt, _moveZero, false, 0, Math.PI, ball, sound, false, false);
        keeper.updateAI(dt, _moveZero, false, 0, 0, ball, sound, false, true);
      } else {
        // AI prepares to take penalty while user can swipe (or tap WASD) to pre-select dive
        this.swipeDrawer.hide();
        const bounceHop = Math.abs(Math.sin(this.idleBouncePhase * 5.2)) * 0.06;
        keeper.position.y = bounceHop;

        if (Math.abs(input.moveX) > 0.15) {
          this.userKeeperDiveX = Math.sign(input.moveX) * 3.15;
          this.userKeeperDiveY = input.moveZ < -0.2 ? 2.05 : input.moveZ > 0.2 ? 0.5 : 1.25;
          this.userKeeperSwipeQueued = true;
          keeper.position.x = THREE.MathUtils.clamp(keeper.position.x + input.moveX * 2.4 * dt, -1.1, 1.1);
        }

        shooter.updateAI(dt, _moveZero, false, 0, Math.PI, ball, sound, false, false);
        keeper.updateAI(dt, _moveZero, false, 0, 0, ball, sound, false, true);

        this.phaseTimer -= dt;
        if (this.phaseTimer <= 0) {
          // AI selects corner & height calibrated by difficulty (including occasional Panenka!)
          const panenkaRoll = Math.random();
          if (panenkaRoll < 0.12) {
            this.plannedAimX = (Math.random() - 0.5) * 0.7;
            this.plannedAimY = 1.65;
            this.plannedControlX = this.plannedAimX * 0.5;
            this.plannedPower = 0.34;
            this.plannedCurveSpinY = 0;
            this.plannedTopspinX = -1.5;
          } else {
            const halfW = REGULATION_PITCH.goalWidth * 0.5;
            const aimMax = difficulty === 'Legend' ? halfW - 0.25 : difficulty === 'Pro' ? halfW - 0.55 : halfW - 0.95;
            this.plannedAimX = (Math.random() > 0.5 ? 1 : -1) * (1.05 + Math.random() * Math.max(0.4, aimMax - 1.05));
            this.plannedAimY = 0.48 + Math.random() * 1.72;
            this.plannedControlX = this.plannedAimX * 0.5 + Math.sign(this.plannedAimX) * (0.45 + Math.random() * 0.85);
            this.plannedPower = 0.56 + Math.random() * 0.38;
            this.plannedCurveSpinY = -Math.sign(this.plannedAimX) * (8.5 + Math.random() * 8.5);
            this.plannedTopspinX = -5.5;
          }
          this.beginRunUp();
        }
      }
      return;
    }

    if (this.phase === 'running') {
      // Allow late keyboard dive fallback during AI run-up if user didn't swipe
      if (this.currentTurnTeam === 'away' && Math.abs(input.moveX) > 0.15) {
        this.userKeeperDiveX = Math.sign(input.moveX) * 3.15;
        this.userKeeperDiveY = input.moveZ < -0.2 ? 2.05 : input.moveZ > 0.2 ? 0.5 : 1.25;
        this.userKeeperSwipeQueued = true;
      }

      if (!this.kickExecuted) {
        keeper.position.y = Math.abs(Math.sin(this.idleBouncePhase * 6.5)) * 0.05;
        this.runElapsed += dt;
        // Curved approach run-up with athletic mid-stride cadence
        const stutterSlowdown = this.runElapsed > 0.25 && this.runElapsed < 0.37 ? 0.58 : 1.06;
        _runDir.set(0 - shooter.position.x, 0, this.spotZ + 0.55 - shooter.position.z);
        const distToSpot = _runDir.length();
        if (distToSpot > 0.05) _runDir.divideScalar(distToSpot);

        shooter.updateAI(dt, _runDir, true, stutterSlowdown, Math.PI, ball, sound, false, false);
        keeper.updateAI(dt, _moveZero, false, 0, 0, ball, sound, false, true);
        this.phaseTimer -= dt;

        if (distToSpot <= 0.65 || this.phaseTimer <= 0) {
          this.kickExecuted = true;
          keeper.position.y = 0;
          shooter.triggerKickAnim();

          // Exact 120Hz Physics Shot Solver (identical to PenaltySwipeDrawer's live preview!)
          const bendFromControl = THREE.MathUtils.clamp(
            (this.plannedControlX - 0.5 * this.plannedAimX) / 3.15,
            -1.0,
            1.0
          );
          const { vel: solvedVel, spin: solvedSpin } = Ball.solvePenaltyLaunch(
            this.spotZ,
            this.goalLineZ,
            this.plannedAimX,
            this.plannedAimY,
            bendFromControl,
            this.plannedPower,
            this.plannedTopspinX
          );
          _kickVel.copy(solvedVel);
          _kickSpin.copy(solvedSpin);
          ball.kick(_kickVel, _kickSpin, this.currentTurnTeam, shooter.id);
          sound.playKick(this.plannedPower);

          // If it's AI's turn and user already queued a swipe dive, trigger immediately with zero artificial lag
          if (this.currentTurnTeam === 'away' && this.userKeeperSwipeQueued) {
            this.triggerKeeperDiveAction(keeper, this.userKeeperDiveX, this.userKeeperDiveY);
          }

          this.phaseTimer = 1.7;
        }
      } else {
        // Ball in flight toward goal
        keeper.position.y = 0;
        shooter.updateAI(dt, _moveZero, false, 0, Math.PI, ball, sound, false, false);

        // AI Goalkeeper reaction delay (0.18s – 0.25s after ball strike) before triggering height-matched dive!
        if (this.currentTurnTeam === 'home' && !this.keeperDiveTriggered) {
          this.keeperReactionTimer -= dt;
          if (this.keeperReactionTimer <= 0) {
            this.triggerKeeperDiveAction(keeper, this.plannedKeeperDiveX, this.plannedKeeperDiveY);
          }
        } else if (this.currentTurnTeam === 'away' && !this.keeperDiveTriggered && this.userKeeperSwipeQueued) {
          this.triggerKeeperDiveAction(keeper, this.userKeeperDiveX, this.userKeeperDiveY);
        }

        keeper.updateAI(dt, _moveZero, false, 1.0, 0, ball, sound, false, false);

        // Save vs. Parry Physics: Outstretched Arm, Glove & Torso Hitboxes
        if (!this.shotResolved && Math.abs(ball.position.z - keeper.position.z) < 0.92) {
          const hitType = this.checkKeeperSaveCollision(keeper, ball);
          if (hitType !== 'none') {
            const incomingSpeed = ball.velocity.length();
            const isHighPower = this.plannedPower >= 0.68 || incomingSpeed >= 24.0;

            if (!isHighPower) {
              // Low/Medium power shot -> Clean chest catch & smooth stand-up!
              const wasDiving = keeper.isDiving;
              keeper.isDiving = false;
              keeper.poseMode = 'gk_holding';
              if (wasDiving) keeper.gkGetUpTimer = 0.55;
              this.keeperHoldingBall = true;
              ball.velocity.set(0, 0, 0);
              ball.spin.set(0, 0, 0);
              ball.lastTouchTeam = keeper.team;
              ball.lastTouchPlayerId = keeper.id;
              shooter.triggerReactionPose('frustrated_head', 1.25);
              sound.playBounce(2.2);
              this.recordTurnResult(false, shooter, onScoreEffect, 'CAUGHT!');
            } else {
              // High-power rocket -> Explosive outward parry/deflection with spin & GK fist pump!
              const deflectSide = Math.sign(ball.position.x - keeper.position.x || this.keeperDiveSign || 1);
              keeper.isDiving = false;
              ball.velocity.z = Math.max(6.8, Math.abs(ball.velocity.z) * 0.52);
              ball.velocity.x = deflectSide * (6.2 + Math.random() * 2.8);
              ball.velocity.y = THREE.MathUtils.clamp(3.4 + Math.random() * 2.2, 3.0, 5.8);
              ball.spin.set(0, -deflectSide * 15.0, deflectSide * 4.5);
              ball.lastTouchTeam = keeper.team;
              ball.lastTouchPlayerId = keeper.id;
              keeper.triggerReactionPose('gk_fist_pump', 1.2);
              shooter.triggerReactionPose('frustrated_head', 1.25);
              sound.playKick(0.75);
              this.recordTurnResult(false, shooter, onScoreEffect, 'PARRIED!');
            }
          }
        }

        // Goal-line crossing check (post/crossbar collisions are handled natively by Ball.update)
        if (!this.shotResolved && ball.position.z <= this.goalLineZ - ball.radius) {
          const insideGoal =
            Math.abs(ball.position.x) < REGULATION_PITCH.goalWidth * 0.5 - ball.radius &&
            ball.position.y < REGULATION_PITCH.goalHeight - ball.radius;
          if (!insideGoal) {
            shooter.triggerReactionPose('frustrated_head', 1.25);
          }
          this.recordTurnResult(insideGoal, shooter, onScoreEffect, insideGoal ? undefined : 'WIDE!');
        }

        this.phaseTimer -= dt;
        if (this.phaseTimer <= 0) {
          if (!this.shotResolved) {
            shooter.triggerReactionPose('frustrated_head', 1.25);
            this.recordTurnResult(false, shooter, onScoreEffect, 'MISSED!');
          }
          this.advanceTurnOrFinish(ball, homePlayers, awayPlayers);
        }
      }
      return;
    }

    if (this.phase === 'result') {
      shooter.updateAI(dt, _moveZero, false, 0, Math.PI, ball, sound, false, false);
      keeper.updateAI(dt, _moveZero, false, 0, 0, ball, sound, false, false);
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.advanceTurnOrFinish(ball, homePlayers, awayPlayers);
      }
    }
  }

  /**
   * Evaluates 3D collision directly against the keeper's live Upper Chest and Outstretched Gloved Hands
   * world-space bone positions (never feet-first).
   */
  private checkKeeperSaveCollision(keeper: StickmanPlayer, ball: Ball): 'torso' | 'glove' | 'none' {
    const reflexNorm = THREE.MathUtils.clamp((keeper.impactStats.reflexes - 60) / 39, 0, 1);

    keeper.getUpperChestWorldCenter(_chestWorld);
    keeper.getGloveWorldCenter(_gloveWorld);

    // 1. Upper Chest hitbox (active when standing, holding center, or mid-dive)
    const chestDist = Math.hypot(ball.position.x - _chestWorld.x, ball.position.y - _chestWorld.y);
    if (chestDist <= 0.56 + ball.radius * 0.5) {
      return 'torso';
    }

    // 2. Outstretched Gloved Hands & Arm segment hitbox during active dive or high center jump
    if (keeper.isDiving && this.keeperDiveSign !== 0) {
      // Direct glove sphere check
      const gloveDist = Math.hypot(ball.position.x - _gloveWorld.x, ball.position.y - _gloveWorld.y);
      if (gloveDist <= 0.58 + reflexNorm * 0.14) {
        return 'glove';
      }

      // Segment check along outstretched arms (upper chest -> extended gloves)
      const segDx = _gloveWorld.x - _chestWorld.x;
      const segDy = _gloveWorld.y - _chestWorld.y;
      const segLenSq = segDx * segDx + segDy * segDy || 1;
      const t = THREE.MathUtils.clamp(
        ((ball.position.x - _chestWorld.x) * segDx + (ball.position.y - _chestWorld.y) * segDy) / segLenSq,
        0,
        1
      );
      const closestX = _chestWorld.x + segDx * t;
      const closestY = _chestWorld.y + segDy * t;
      const armDist = Math.hypot(ball.position.x - closestX, ball.position.y - closestY);
      if (armDist <= 0.52 + reflexNorm * 0.12) {
        return 'glove';
      }
    } else if (keeper.jumpTimer > 0) {
      // Overhead two-hand high claim reach when holding center on Panenkas / high central shots
      const distOverhead = Math.hypot(ball.position.x - _gloveWorld.x, ball.position.y - _gloveWorld.y);
      if (distOverhead <= 0.68) {
        return 'glove';
      }
    }

    return 'none';
  }

  private recordTurnResult(
    scored: boolean,
    shooter: StickmanPlayer,
    onScoreEffect: (team: TeamSide, scorer: StickmanPlayer, goal: boolean) => void,
    missLabel?: string
  ): void {
    this.shotResolved = true;
    const idx = this.round - 1;
    if (this.currentTurnTeam === 'home') {
      while (this.homeResults.length <= idx) this.homeResults.push('pending');
      this.homeResults[idx] = scored ? 'goal' : 'miss';
      if (scored) this.homeScore += 1;
      this.shooterIndexHome = this.shooterIndexHome <= 1 ? 6 : this.shooterIndexHome - 1;
    } else {
      while (this.awayResults.length <= idx) this.awayResults.push('pending');
      this.awayResults[idx] = scored ? 'goal' : 'miss';
      if (scored) this.awayScore += 1;
      this.shooterIndexAway = this.shooterIndexAway <= 1 ? 6 : this.shooterIndexAway - 1;
    }

    this.promptText = scored ? `GOAL! ${shooter.displayName}` : (missLabel ?? 'SAVED!');
    onScoreEffect(this.currentTurnTeam, shooter, scored);
    this.phase = 'result';
    this.phaseTimer = 1.25;
  }

  private advanceTurnOrFinish(
    ball: Ball,
    homePlayers: StickmanPlayer[],
    awayPlayers: StickmanPlayer[]
  ): void {
    this.keeperHoldingBall = false;
    if (this.currentTurnTeam === 'home') {
      if (this.round <= 5) {
        const homeRem = 5 - this.round;
        const awayRem = 5 - (this.round - 1);
        if (this.homeScore > this.awayScore + awayRem || this.awayScore > this.homeScore + homeRem) {
          this.finishShootout();
          return;
        }
      }
      this.currentTurnTeam = 'away';
      this.setupTurn(ball, homePlayers, awayPlayers);
    } else {
      if (this.round >= 5 && this.homeScore !== this.awayScore) {
        this.finishShootout();
        return;
      }
      if (this.round < 5) {
        const rem = 5 - this.round;
        if (Math.abs(this.homeScore - this.awayScore) > rem) {
          this.finishShootout();
          return;
        }
      }
      this.round += 1;
      if (this.round > 5) {
        this.homeResults.push('pending');
        this.awayResults.push('pending');
      }
      this.currentTurnTeam = 'home';
      this.setupTurn(ball, homePlayers, awayPlayers);
    }
  }

  private finishShootout(): void {
    this.phase = 'finished';
    this.swipeDrawer.hide();
    this.winner = this.homeScore >= this.awayScore ? 'home' : 'away';
  }

  public getCameraFrame(outPos: THREE.Vector3, outLook: THREE.Vector3): void {
    outPos.set(0, 2.65, this.spotZ + 8.6);
    outLook.set(0, 1.32, this.goalLineZ);
  }

  public getSummary(): PenaltyStateSummary {
    return {
      active: this.active,
      isStandalone: this.isStandalone,
      round: this.round,
      currentTurnTeam: this.currentTurnTeam,
      phase: this.phase,
      homeResults: [...this.homeResults],
      awayResults: [...this.awayResults],
      homeScore: this.homeScore,
      awayScore: this.awayScore,
      promptText: this.promptText,
      winner: this.winner,
    };
  }

  public dispose(): void {
    this.swipeDrawer.dispose();
  }
}
