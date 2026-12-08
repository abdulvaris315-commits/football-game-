import type { InputState, PassKind, ShotKind, SkillKind, ThroughKind } from './types';

export type SwipeDir = 'none' | 'up' | 'down' | 'left' | 'right';
export type ChargeableAction = 'pass' | 'through' | 'clear' | 'shoot';

/**
 * Dual-Context EA FC Mobile / Console Gesture & Keyboard Input Engine:
 * - Left: Virtual Analog Stick (double-tap & hold = Face-Up Dribble) + WASD/Arrows + Ctrl/Z
 * - Right Attack: SPRINT & SKILL | PASS (Tap/Hold, Swipe Up Lob, Swipe Down 1-2) | THROUGH (Ground, Swipe Up Lob) | SHOOT (Power/Volley/Header, Swipe Down Finesse, Swipe Up Chip, Swipe Left Fake Shot)
 * - Right Defense: SPRINT & TACKLE | SLIDE (L) | CLEAR (X) | 2ND DEF (Hold R, Swipe Down Rush GK) | SWITCH (Q)
 * - Powers on-demand charging meter (`chargingAction`, `chargePower` 0..1) for Shot, Pass, Through & Clear.
 */
export class InputManager {
  private keysDown = new Set<string>();

  // Left stick / movement state (raw + frame-by-frame interpolated for zero-lag dribbling & turns)
  private touchMoveX = 0;
  private touchMoveZ = 0;
  private prevTouchX = 0;
  private prevTouchZ = 0;
  private touchVelX = 0;
  private touchVelZ = 0;
  private lastTouchUpdateMs = 0;
  private interpMoveX = 0;
  private interpMoveZ = 0;
  private readonly stickDeadzone = 0.045;
  private touchFaceUp = false;
  private touchSprintHeld = false;
  private touchSecondDefHeld = false;

  // Touch / keyboard charging state (only active when charging Pass / Through / Clear / Shoot)
  private activeTouchCharge: ChargeableAction | null = null;
  private activeKeyCharge: ChargeableAction | null = null;
  private rawHoldRatio = 0;
  private chargePower = 0;
  private shiftPressTimestamp = 0;

  // Single-frame queued edge events + 0.30s first-time kick input buffer
  private skillQueued = false;
  private skillMoveQueued: SkillKind | null = null;
  private lastQuickTapSkillMs = 0;
  private passQueued: { kind: PassKind; power: number; ttl: number } | null = null;
  private throughQueued: { kind: ThroughKind; power: number; ttl: number } | null = null;
  private clearQueued: { power: number; ttl: number } | null = null;
  private shootQueued: { kind: ShotKind; power: number; ttl: number } | null = null;

  private readonly gameSpeedSync = 0.78;
  private readonly inputBufferDuration = 0.3;

  private standingTackleQueued = false;
  private slideTackleQueued = false;
  private rushGkQueued = false;
  private switchQueued = false;
  private gkKickQueued = false;
  private gkThrowQueued = false;
  private gkDropQueued = false;
  private cameraCycleQueued = false;
  private pauseQueued = false;

  // AFK & Kick-off handoff tracking
  public timeSinceLastUserInput = 0;
  private inputActivityThisFrame = false;

  private readonly onKeyDownBound: (e: KeyboardEvent) => void;
  private readonly onKeyUpBound: (e: KeyboardEvent) => void;
  private readonly onBlurBound: () => void;

  constructor() {
    this.onKeyDownBound = this.handleKeyDown.bind(this);
    this.onKeyUpBound = this.handleKeyUp.bind(this);
    this.onBlurBound = this.handleBlur.bind(this);

    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    window.addEventListener('blur', this.onBlurBound);
    document.addEventListener('visibilitychange', this.onBlurBound);
  }

  public notifyUserActivity(): void {
    this.timeSinceLastUserInput = 0;
    this.inputActivityThisFrame = true;
  }

  public resetIdleTimer(): void {
    this.timeSinceLastUserInput = 0;
    this.inputActivityThisFrame = false;
  }

  private handleKeyDown(e: KeyboardEvent): void {
    const code = e.code;
    if (
      code === 'Space' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight'
    ) {
      e.preventDefault();
    }

    if (code === 'KeyP' && !e.repeat) {
      this.pauseQueued = true;
      return;
    }

    if (code === 'KeyC' && !e.repeat) {
      this.cameraCycleQueued = true;
      return;
    }

    const isGameplayKey =
      code === 'KeyW' ||
      code === 'KeyA' ||
      code === 'KeyS' ||
      code === 'KeyD' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'ShiftLeft' ||
      code === 'ShiftRight' ||
      code === 'ControlLeft' ||
      code === 'ControlRight' ||
      code === 'KeyZ' ||
      code === 'Space' ||
      code === 'KeyJ' ||
      code === 'KeyU' ||
      code === 'KeyG' ||
      code === 'KeyE' ||
      code === 'KeyT' ||
      code === 'KeyX' ||
      code === 'KeyK' ||
      code === 'KeyF' ||
      code === 'KeyI' ||
      code === 'KeyO' ||
      code === 'KeyB' ||
      code === 'KeyV' ||
      code === 'Digit1' ||
      code === 'Digit2' ||
      code === 'Digit3' ||
      code === 'Digit4' ||
      code === 'Digit5' ||
      code === 'KeyL' ||
      code === 'KeyR' ||
      code === 'KeyN' ||
      code === 'KeyQ';

    if (isGameplayKey) {
      this.notifyUserActivity();
    }

    this.keysDown.add(code);
    if (e.repeat) return;

    if (code === 'ShiftLeft' || code === 'ShiftRight') {
      this.shiftPressTimestamp = performance.now();
    }

    // Chargeable keys start building chargePower smoothly
    if (code === 'Space' || code === 'KeyJ') {
      this.startKeyCharge('pass');
    } else if (code === 'KeyE') {
      this.startKeyCharge('through');
    } else if (code === 'KeyX') {
      this.startKeyCharge('clear');
    } else if (code === 'KeyK' || code === 'KeyF') {
      this.startKeyCharge('shoot');
    } else if (code === 'KeyU') {
      this.queuePass('lob', 0.72);
    } else if (code === 'KeyG') {
      this.queuePass('one_two', 0.55);
    } else if (code === 'KeyT') {
      this.queueThrough('lob', 0.68);
    } else if (code === 'KeyI') {
      this.queueShoot('finesse', 0.76);
    } else if (code === 'KeyO') {
      this.queueShoot('chip', 0.56);
    } else if (code === 'KeyB') {
      this.queueShoot('fake', 0.3);
    } else if (code === 'KeyV') {
      this.skillQueued = true;
      this.skillMoveQueued = 'roulette';
    } else if (code === 'Digit1') {
      this.skillQueued = true;
      this.skillMoveQueued = 'rainbow_flick';
    } else if (code === 'Digit2') {
      this.skillQueued = true;
      this.skillMoveQueued = 'open_up_fake_shot';
    } else if (code === 'Digit3') {
      this.skillQueued = true;
      this.skillMoveQueued = 'lane_change_left';
    } else if (code === 'Digit4') {
      this.skillQueued = true;
      this.skillMoveQueued = 'lane_change_right';
    } else if (code === 'Digit5') {
      this.skillQueued = true;
      this.skillMoveQueued = 'heel_to_heel';
    } else if (code === 'KeyL') {
      this.slideTackleQueued = true;
    } else if (code === 'KeyN') {
      this.rushGkQueued = true;
    } else if (code === 'KeyQ') {
      this.switchQueued = true;
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    const code = e.code;
    this.keysDown.delete(code);

    if (code === 'ShiftLeft' || code === 'ShiftRight') {
      const heldMs = performance.now() - this.shiftPressTimestamp;
      if (heldMs < 200) {
        const now = performance.now();
        const isRapidFollowup = now - this.lastQuickTapSkillMs < 950;
        this.lastQuickTapSkillMs = now;
        this.skillQueued = true;
        this.skillMoveQueued = isRapidFollowup ? 'heel_to_heel' : 'roulette';
        this.standingTackleQueued = true;
      }
    }

    if ((code === 'Space' || code === 'KeyJ') && this.activeKeyCharge === 'pass') {
      const power = Math.max(0.12, this.chargePower);
      this.clearCharge();
      this.queuePass('ground', power);
    } else if (code === 'KeyE' && this.activeKeyCharge === 'through') {
      const power = Math.max(0.18, this.chargePower);
      this.clearCharge();
      this.queueThrough('ground', power);
    } else if (code === 'KeyX' && this.activeKeyCharge === 'clear') {
      const power = Math.max(0.58, this.chargePower);
      this.clearCharge();
      this.queueClear(power);
    } else if ((code === 'KeyK' || code === 'KeyF') && this.activeKeyCharge === 'shoot') {
      const power = Math.max(0.22, this.chargePower);
      this.clearCharge();
      this.queueShoot('power', power);
    }
  }

  private triggerHapticPulse(durationMs = 15): void {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(durationMs);
      } catch {
        // Ignore browser vibration permission restrictions
      }
    }
  }

  private queuePass(kind: PassKind, power: number): void {
    this.passQueued = { kind, power, ttl: this.inputBufferDuration };
    this.throughQueued = null;
    this.shootQueued = null;
    this.clearQueued = null;
    this.triggerHapticPulse(12);
  }

  private queueThrough(kind: ThroughKind, power: number): void {
    this.throughQueued = { kind, power, ttl: this.inputBufferDuration };
    this.passQueued = null;
    this.shootQueued = null;
    this.clearQueued = null;
    this.triggerHapticPulse(14);
  }

  private queueClear(power: number): void {
    this.clearQueued = { power, ttl: this.inputBufferDuration };
    this.passQueued = null;
    this.throughQueued = null;
    this.shootQueued = null;
    this.triggerHapticPulse(16);
  }

  private queueShoot(kind: ShotKind, power: number): void {
    this.shootQueued = { kind, power, ttl: this.inputBufferDuration };
    this.passQueued = null;
    this.throughQueued = null;
    this.clearQueued = null;
    this.triggerHapticPulse(power > 0.78 ? 22 : 15);
  }

  private startKeyCharge(action: ChargeableAction): void {
    this.activeKeyCharge = action;
    this.activeTouchCharge = null;
    this.rawHoldRatio = action === 'pass' || action === 'through' ? 0.05 : 0.08;
    this.chargePower =
      action === 'pass' || action === 'through'
        ? this.rawHoldRatio
        : 1 - Math.pow(1 - this.rawHoldRatio, 1.8);
  }

  /**
   * Public clean reset called on player switches, dead balls, or blur so charging
   * meters and stale buffered kicks never carry over to a newly switched defender.
   */
  public clearCharge(): void {
    this.activeKeyCharge = null;
    this.activeTouchCharge = null;
    this.rawHoldRatio = 0;
    this.chargePower = 0;
  }

  public clearBufferedKicks(): void {
    this.passQueued = null;
    this.throughQueued = null;
    this.clearQueued = null;
    this.shootQueued = null;
  }

  /**
   * Called immediately when a player executes a buffered pass, through ball, clear, or shot.
   */
  public consumeBufferedKick(): void {
    this.passQueued = null;
    this.throughQueued = null;
    this.clearQueued = null;
    this.shootQueued = null;
  }

  public isCharging(): boolean {
    return this.activeTouchCharge !== null || this.activeKeyCharge !== null;
  }

  private handleBlur(): void {
    this.keysDown.clear();
    this.touchMoveX = 0;
    this.touchMoveZ = 0;
    this.prevTouchX = 0;
    this.prevTouchZ = 0;
    this.touchVelX = 0;
    this.touchVelZ = 0;
    this.interpMoveX = 0;
    this.interpMoveZ = 0;
    this.touchFaceUp = false;
    this.touchSprintHeld = false;
    this.touchSecondDefHeld = false;
    this.clearCharge();
  }

  // --- Touch & Dual-Context Gesture API ---

  public setTouchJoystick(x: number, z: number, faceUpDribble = false): void {
    const rawLen = Math.hypot(x, z);
    let normX = 0;
    let normZ = 0;

    if (rawLen > this.stickDeadzone) {
      const clampedLen = Math.min(1, rawLen);
      // Smoothly rescale past micro-deadzone with fast low-end response curve for crisp dribbling cuts
      const rescaled = (clampedLen - this.stickDeadzone) / (1 - this.stickDeadzone);
      const curvedMag = Math.pow(rescaled, 0.88);
      normX = (x / rawLen) * curvedMag;
      normZ = (z / rawLen) * curvedMag;
    }

    const now = performance.now();
    if (normX === 0 && normZ === 0) {
      this.touchVelX = 0;
      this.touchVelZ = 0;
    } else if (this.lastTouchUpdateMs > 0) {
      const elapsedSec = Math.max(0.004, Math.min(0.08, (now - this.lastTouchUpdateMs) * 0.001));
      const instVx = Math.max(-6.5, Math.min(6.5, (normX - this.prevTouchX) / elapsedSec));
      const instVz = Math.max(-6.5, Math.min(6.5, (normZ - this.prevTouchZ) / elapsedSec));
      this.touchVelX = this.touchVelX * 0.45 + instVx * 0.55;
      this.touchVelZ = this.touchVelZ * 0.45 + instVz * 0.55;
    }

    this.prevTouchX = normX;
    this.prevTouchZ = normZ;
    this.touchMoveX = normX;
    this.touchMoveZ = normZ;
    this.lastTouchUpdateMs = now;
    this.touchFaceUp = faceUpDribble;
    if (rawLen > this.stickDeadzone || faceUpDribble) {
      this.notifyUserActivity();
    }
  }

  public setTouchSprint(held: boolean): void {
    this.touchSprintHeld = held;
    if (held) this.notifyUserActivity();
  }

  public triggerSkillMove(kind: SkillKind): void {
    this.touchSprintHeld = false;
    this.skillQueued = true;
    this.skillMoveQueued = kind;
    this.notifyUserActivity();
  }

  public triggerSkillOrStandingTackle(): void {
    const now = performance.now();
    const isRapidFollowup = now - this.lastQuickTapSkillMs < 950;
    this.lastQuickTapSkillMs = now;
    this.skillQueued = true;
    this.skillMoveQueued = isRapidFollowup ? 'heel_to_heel' : 'roulette';
    this.standingTackleQueued = true;
    this.notifyUserActivity();
  }

  public beginTouchActionCharge(action: ChargeableAction): void {
    this.activeTouchCharge = action;
    this.activeKeyCharge = null;
    this.rawHoldRatio = action === 'pass' || action === 'through' ? 0.05 : 0.08;
    this.chargePower =
      action === 'pass' || action === 'through'
        ? this.rawHoldRatio
        : 1 - Math.pow(1 - this.rawHoldRatio, 1.8);
    this.notifyUserActivity();
  }

  public endTouchActionGesture(action: ChargeableAction, swipe: SwipeDir): void {
    const minPower = action === 'pass' ? 0.12 : action === 'through' ? 0.18 : 0.22;
    const power = this.activeTouchCharge === action ? Math.max(minPower, this.chargePower) : 0.42;
    this.clearCharge();
    this.notifyUserActivity();

    if (action === 'pass') {
      const kind: PassKind = swipe === 'up' ? 'lob' : swipe === 'down' ? 'one_two' : 'ground';
      this.queuePass(kind, swipe === 'up' ? Math.max(0.5, power) : power);
    } else if (action === 'through') {
      const kind: ThroughKind = swipe === 'up' ? 'lob' : 'ground';
      this.queueThrough(kind, Math.max(0.24, power));
    } else if (action === 'clear') {
      this.queueClear(Math.max(0.62, power));
    } else if (action === 'shoot') {
      const kind: ShotKind =
        swipe === 'down'
          ? 'finesse'
          : swipe === 'up'
            ? 'chip'
            : swipe === 'left'
              ? 'fake'
              : 'power';
      this.queueShoot(kind, power);
    }
  }

  public cancelTouchCharge(): void {
    this.clearCharge();
  }

  public triggerSlideTackle(): void {
    this.slideTackleQueued = true;
    this.notifyUserActivity();
  }

  public setTouchSecondDef(held: boolean): void {
    this.touchSecondDefHeld = held;
    if (held) this.notifyUserActivity();
  }

  public triggerRushGK(): void {
    this.rushGkQueued = true;
    this.notifyUserActivity();
  }

  public triggerSwitch(): void {
    this.switchQueued = true;
    this.notifyUserActivity();
  }

  public triggerGkKick(): void {
    this.gkKickQueued = true;
    this.notifyUserActivity();
  }

  public triggerGkThrow(): void {
    this.gkThrowQueued = true;
    this.notifyUserActivity();
  }

  public triggerGkDrop(): void {
    this.gkDropQueued = true;
    this.notifyUserActivity();
  }

  public triggerCameraCycle(): void {
    this.cameraCycleQueued = true;
  }

  public triggerPause(): void {
    this.pauseQueued = true;
  }

  public sample(dt = 0): InputState {
    let kbX = 0;
    let kbZ = 0;

    if (this.keysDown.has('KeyA') || this.keysDown.has('ArrowLeft')) kbX -= 1;
    if (this.keysDown.has('KeyD') || this.keysDown.has('ArrowRight')) kbX += 1;
    if (this.keysDown.has('KeyW') || this.keysDown.has('ArrowUp')) kbZ -= 1;
    if (this.keysDown.has('KeyS') || this.keysDown.has('ArrowDown')) kbZ += 1;

    const kbLen = Math.hypot(kbX, kbZ);
    if (kbLen > 1) {
      kbX /= kbLen;
      kbZ /= kbLen;
    }

    const usingKeyboard = kbX !== 0 || kbZ !== 0;
    let targetX = usingKeyboard ? kbX : this.touchMoveX;
    let targetZ = usingKeyboard ? kbZ : this.touchMoveZ;

    if (usingKeyboard) {
      this.touchVelX = 0;
      this.touchVelZ = 0;
    } else if (targetX !== 0 || targetZ !== 0) {
      // Sub-frame predictive lead removes touch-sampling staircase lag on fast dribbling turns
      const sinceTouchSec = this.lastTouchUpdateMs > 0 ? (performance.now() - this.lastTouchUpdateMs) * 0.001 : 1;
      if (sinceTouchSec < 0.045) {
        const leadSec = Math.min(0.014, sinceTouchSec * 0.55);
        targetX += this.touchVelX * leadSec;
        targetZ += this.touchVelZ * leadSec;
      }
      if (dt > 0) {
        const velDecay = Math.exp(-24 * dt);
        this.touchVelX *= velDecay;
        this.touchVelZ *= velDecay;
      }
    }

    const targetLen = Math.hypot(targetX, targetZ);
    if (targetLen > 1) {
      targetX /= targetLen;
      targetZ /= targetLen;
    }

    // Frame-by-frame adaptive exponential interpolation:
    // Instant snap when a pass/through is releasing with active stick input so quick flick-passes never lag!
    const releasingPassNow = (this.passQueued !== null || this.throughQueued !== null) && targetLen > 0.16;
    if (releasingPassNow) {
      this.interpMoveX = targetX;
      this.interpMoveZ = targetZ;
    } else if (dt > 0) {
      const curLen = Math.hypot(this.interpMoveX, this.interpMoveZ);
      let lambda = 28.0;
      if (targetLen < 0.01) {
        lambda = 34.0;
      } else if (curLen < 0.08) {
        lambda = 46.0;
      } else {
        const alignDot =
          (this.interpMoveX * targetX + this.interpMoveZ * targetZ) /
          Math.max(0.001, curLen * targetLen);
        lambda = alignDot < 0.35 ? 42.0 : 28.0;
      }
      const alpha = 1 - Math.exp(-lambda * dt);
      this.interpMoveX += (targetX - this.interpMoveX) * alpha;
      this.interpMoveZ += (targetZ - this.interpMoveZ) * alpha;

      const outLen = Math.hypot(this.interpMoveX, this.interpMoveZ);
      if (targetLen < 0.01 && outLen < 0.008) {
        this.interpMoveX = 0;
        this.interpMoveZ = 0;
      } else if (outLen > 1) {
        this.interpMoveX /= outLen;
        this.interpMoveZ /= outLen;
      }
    } else {
      this.interpMoveX = targetX;
      this.interpMoveZ = targetZ;
    }

    const moveX = this.interpMoveX;
    const moveZ = this.interpMoveZ;
    const totalLen = Math.hypot(moveX, moveZ);

    const isSprinting =
      this.keysDown.has('ShiftLeft') ||
      this.keysDown.has('ShiftRight') ||
      this.touchSprintHeld;

    const faceUpDribble =
      this.keysDown.has('ControlLeft') ||
      this.keysDown.has('ControlRight') ||
      this.keysDown.has('KeyZ') ||
      this.touchFaceUp;

    const secondDefHeld = this.keysDown.has('KeyR') || this.touchSecondDefHeld;

    // Charge bar: linear-predictable progression for Pass/Through (distinct Short/Med/Long windows),
    // ease-out curve preserved for Shoot/Clear.
    const chargingAction = this.activeTouchCharge ?? this.activeKeyCharge ?? 'none';
    if (chargingAction !== 'none') {
      if (chargingAction === 'pass' || chargingAction === 'through') {
        const passChargeRate = 1.48; // ~0.64s from 0.05 to 1.00 (tap <120ms = short, ~280ms = med, >450ms = long)
        this.rawHoldRatio = Math.min(1, this.rawHoldRatio + dt * passChargeRate);
        this.chargePower = Math.pow(this.rawHoldRatio, 1.02);
      } else {
        const rawRate = (chargingAction === 'shoot' ? 1.55 : 1.78) * this.gameSpeedSync;
        this.rawHoldRatio = Math.min(1, this.rawHoldRatio + dt * rawRate);
        this.chargePower = 1 - Math.pow(1 - this.rawHoldRatio, 1.8);
      }
    }

    const hasContinuousInput =
      totalLen > 0.05 ||
      isSprinting ||
      faceUpDribble ||
      secondDefHeld ||
      chargingAction !== 'none' ||
      this.skillQueued ||
      this.passQueued !== null ||
      this.throughQueued !== null ||
      this.clearQueued !== null ||
      this.shootQueued !== null ||
      this.standingTackleQueued ||
      this.slideTackleQueued ||
      this.rushGkQueued ||
      this.switchQueued ||
      this.gkKickQueued ||
      this.gkThrowQueued ||
      this.gkDropQueued;

    if (hasContinuousInput || this.inputActivityThisFrame) {
      this.timeSinceLastUserInput = 0;
    } else {
      this.timeSinceLastUserInput += dt;
    }

    const anyGameplayInputThisFrame = hasContinuousInput || this.inputActivityThisFrame;
    this.inputActivityThisFrame = false;

    const state: InputState = {
      moveX,
      moveZ,
      isSprinting,
      faceUpDribble,
      skillTriggered: this.skillQueued,
      skillMoveRequested: this.skillMoveQueued,
      chargingAction,
      chargePower: this.chargePower,
      passReleased: this.passQueued?.kind ?? null,
      passPower: this.passQueued?.power ?? 0,
      throughReleased: this.throughQueued?.kind ?? null,
      throughPower: this.throughQueued?.power ?? 0,
      clearReleased: this.clearQueued !== null,
      clearPower: this.clearQueued?.power ?? 0,
      shootReleased: this.shootQueued?.kind ?? null,
      shootPower: this.shootQueued?.power ?? 0,
      standingTacklePressed: this.standingTackleQueued,
      slideTacklePressed: this.slideTackleQueued,
      secondDefHeld,
      rushGkTriggered: this.rushGkQueued,
      switchPressed: this.switchQueued,
      gkKickPressed: this.gkKickQueued,
      gkThrowPressed: this.gkThrowQueued,
      gkDropPressed: this.gkDropQueued,
      cameraCyclePressed: this.cameraCycleQueued,
      pausePressed: this.pauseQueued,
      anyGameplayInputThisFrame,
      timeSinceLastUserInput: this.timeSinceLastUserInput,
    };

    // Decay 0.30s first-time kick input buffers (consumed immediately on ball contact via consumeBufferedKick)
    if (this.passQueued) {
      this.passQueued.ttl -= dt;
      if (this.passQueued.ttl <= 0) this.passQueued = null;
    }
    if (this.throughQueued) {
      this.throughQueued.ttl -= dt;
      if (this.throughQueued.ttl <= 0) this.throughQueued = null;
    }
    if (this.clearQueued) {
      this.clearQueued.ttl -= dt;
      if (this.clearQueued.ttl <= 0) this.clearQueued = null;
    }
    if (this.shootQueued) {
      this.shootQueued.ttl -= dt;
      if (this.shootQueued.ttl <= 0) this.shootQueued = null;
    }

    // Consume single-frame edge events
    this.skillQueued = false;
    this.skillMoveQueued = null;
    this.standingTackleQueued = false;
    this.slideTackleQueued = false;
    this.rushGkQueued = false;
    this.switchQueued = false;
    this.gkKickQueued = false;
    this.gkThrowQueued = false;
    this.gkDropQueued = false;
    this.cameraCycleQueued = false;
    this.pauseQueued = false;

    return state;
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    window.removeEventListener('blur', this.onBlurBound);
    document.removeEventListener('visibilitychange', this.onBlurBound);
  }
}
