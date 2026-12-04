import { useEffect, useRef, useState } from 'react';
import type { ChargeableAction, InputManager, SwipeDir } from '../engine/InputManager';
import type { SkillKind } from '../engine/types';

interface TouchControlsProps {
  input: InputManager;
  isAttackContext: boolean;
  isInOwnHalf: boolean;
  isUserGkHolding?: boolean;
  gkHoldRemaining?: number;
  isUserKickoff?: boolean;
  kickoffCountdownRemaining?: number;
}

const SWIPE_THRESHOLD_PX = 24;
const SKILL_SWIPE_THRESHOLD_PX = 25;
const SKILL_COOLDOWN_MS = 600;

function resolveSwipeDir(dx: number, dy: number): SwipeDir {
  if (Math.hypot(dx, dy) < SWIPE_THRESHOLD_PX) return 'none';
  if (Math.abs(dy) >= Math.abs(dx)) {
    return dy < 0 ? 'up' : 'down';
  }
  return dx < 0 ? 'left' : 'right';
}

function resolveSkillFromAngle(dx: number, dy: number): { dir: Exclude<SwipeDir, 'none'>; kind: SkillKind } {
  const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
  if (deg >= -135 && deg < -45) return { dir: 'up', kind: 'rainbow_flick' };
  if (deg >= 45 && deg < 135) return { dir: 'down', kind: 'open_up_fake_shot' };
  if (deg >= -45 && deg < 45) return { dir: 'right', kind: 'lane_change_right' };
  return { dir: 'left', kind: 'lane_change_left' };
}

/**
 * 90% Transparent Dual-Context Virtual Analog Stick & Arced Action Cluster (Screen 5 Blueprint):
 * - Ultra-clean rgba(255, 255, 255, 0.10) glass surfaces with crisp white labels & subtle emerald/cyan arc glow.
 * - Left Stick: Concentric glass ring, directional arrows ▲ ▼ ◄ ►, white thumb puck (double-tap & hold = Face-Up Dribble).
 * - Right Arced Cluster: Large lower-right SPRINT & SKILL / SPRINT & TACKLE button with FC Mobile immediate swipe skills
 *   (▲ Rainbow Flick, ▼ Open Up Fake Shot, ◀/▶ Lane Change, Quick Tap Roulette) surrounded by PASS, THROUGH, and SHOOT.
 */
export function TouchControls({
  input,
  isAttackContext,
  isInOwnHalf,
  isUserGkHolding = false,
  gkHoldRemaining = 0,
  isUserKickoff = false,
  kickoffCountdownRemaining = 0,
}: TouchControlsProps) {
  const stickRef = useRef<HTMLDivElement | null>(null);
  const stickPointerId = useRef<number | null>(null);
  const lastStickTapRef = useRef<number>(0);

  const [knobOffset, setKnobOffset] = useState({ x: 0, y: 0 });
  const [faceUpActive, setFaceUpActive] = useState(false);

  const [sprintHeld, setSprintHeld] = useState(false);
  const sprintDownTimeRef = useRef(0);
  const sprintPtrRef = useRef<{
    id: number;
    startX: number;
    startY: number;
    startTime: number;
    swipeFired: boolean;
  } | null>(null);
  const skillCooldownUntilRef = useRef(0);
  const lastSkillTapRef = useRef(0);
  const [activeSkillDir, setActiveSkillDir] = useState<SwipeDir>('none');
  const [skillCooldownActive, setSkillCooldownActive] = useState(false);
  const skillFlashTimerRef = useRef<number | null>(null);
  const skillCdTimerRef = useRef<number | null>(null);

  const [secondDefHeld, setSecondDefHeld] = useState(false);
  const secondDefStartRef = useRef<{ x: number; y: number } | null>(null);

  const [activeChargeBtn, setActiveChargeBtn] = useState<ChargeableAction | null>(null);
  const chargeStartRef = useRef<{ action: ChargeableAction; x: number; y: number; ptrId: number } | null>(
    null
  );

  useEffect(() => {
    return () => {
      if (skillFlashTimerRef.current !== null) window.clearTimeout(skillFlashTimerRef.current);
      if (skillCdTimerRef.current !== null) window.clearTimeout(skillCdTimerRef.current);
    };
  }, []);

  const triggerSkillWithCooldown = (kind: SkillKind, dir: SwipeDir) => {
    const now = performance.now();
    if (now < skillCooldownUntilRef.current) return;
    skillCooldownUntilRef.current = now + SKILL_COOLDOWN_MS;
    input.triggerSkillMove(kind);

    setActiveSkillDir(dir);
    setSkillCooldownActive(true);
    if (skillFlashTimerRef.current !== null) window.clearTimeout(skillFlashTimerRef.current);
    skillFlashTimerRef.current = window.setTimeout(() => setActiveSkillDir('none'), 380);
    if (skillCdTimerRef.current !== null) window.clearTimeout(skillCdTimerRef.current);
    skillCdTimerRef.current = window.setTimeout(() => setSkillCooldownActive(false), SKILL_COOLDOWN_MS);
  };

  const maxRadius = 44;

  const updateStickFromPointer = (clientX: number, clientY: number, faceUp: boolean) => {
    const base = stickRef.current;
    if (!base) return;
    const rect = base.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;

    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);

    if (dist > maxRadius) {
      dx = (dx / dist) * maxRadius;
      dy = (dy / dist) * maxRadius;
    }

    setKnobOffset({ x: dx, y: dy });
    input.setTouchJoystick(dx / maxRadius, dy / maxRadius, faceUp);
  };

  const resetStick = () => {
    stickPointerId.current = null;
    setFaceUpActive(false);
    setKnobOffset({ x: 0, y: 0 });
    input.setTouchJoystick(0, 0, false);
  };

  const startGestureButton = (
    action: ChargeableAction,
    e: React.PointerEvent<HTMLButtonElement>
  ) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    chargeStartRef.current = {
      action,
      x: e.clientX,
      y: e.clientY,
      ptrId: e.pointerId,
    };
    setActiveChargeBtn(action);
    input.beginTouchActionCharge(action);
  };

  const endGestureButton = (e: React.PointerEvent<HTMLButtonElement>) => {
    const cur = chargeStartRef.current;
    if (!cur || cur.ptrId !== e.pointerId) return;
    const dx = e.clientX - cur.x;
    const dy = e.clientY - cur.y;
    const swipe = resolveSwipeDir(dx, dy);
    chargeStartRef.current = null;
    setActiveChargeBtn(null);
    input.endTouchActionGesture(cur.action, swipe);
  };

  const cancelGestureButton = () => {
    if (chargeStartRef.current) {
      chargeStartRef.current = null;
      setActiveChargeBtn(null);
      input.cancelTouchCharge();
    }
  };

  const glassStyle = (highlighted = false, accent?: 'emerald' | 'amber' | 'cyan') => {
    let bg = 'rgba(8, 18, 30, 0.36)';
    let border = 'rgba(255, 255, 255, 0.52)';
    let shadow = '0 4px 16px rgba(0, 0, 0, 0.42), inset 0 1px 1px rgba(255, 255, 255, 0.28)';

    if (accent === 'emerald' && !highlighted) {
      bg = 'rgba(6, 38, 28, 0.44)';
      border = 'rgba(110, 231, 183, 0.82)';
      shadow =
        '0 0 20px rgba(16, 185, 129, 0.36), inset 0 0 14px rgba(52, 211, 153, 0.20)';
    } else if (accent === 'amber' && !highlighted) {
      bg = 'rgba(38, 24, 6, 0.42)';
      border = 'rgba(252, 211, 77, 0.72)';
    } else if (accent === 'cyan' && !highlighted) {
      bg = 'rgba(8, 28, 44, 0.42)';
      border = 'rgba(125, 211, 252, 0.72)';
    }

    if (highlighted) {
      bg =
        accent === 'emerald'
          ? 'rgba(16, 185, 129, 0.46)'
          : accent === 'amber'
            ? 'rgba(245, 158, 11, 0.46)'
            : 'rgba(56, 189, 248, 0.42)';
      border =
        accent === 'emerald'
          ? 'rgba(167, 243, 208, 0.98)'
          : accent === 'amber'
            ? 'rgba(253, 230, 138, 0.98)'
            : 'rgba(186, 230, 253, 0.98)';
      shadow =
        accent === 'emerald'
          ? '0 0 24px rgba(16, 185, 129, 0.65)'
          : accent === 'amber'
            ? '0 0 22px rgba(245, 158, 11, 0.6)'
            : '0 0 22px rgba(56, 189, 248, 0.6)';
    }

    return {
      backgroundColor: bg,
      borderColor: border,
      boxShadow: shadow,
      color: 'rgba(255, 255, 255, 0.98)',
      textShadow: '0 1px 4px rgba(0, 0, 0, 0.95)',
    };
  };

  return (
    <>
      {/* Bottom-Left Fixed Virtual Stick (Safe-Area Anchored, Enlarged for Touch Readability) */}
      <div
        style={{
          left: 'max(14px, env(safe-area-inset-left))',
          bottom: 'max(14px, env(safe-area-inset-bottom))',
        }}
        className="pointer-events-auto fixed z-20 flex flex-col items-center gap-1.5 touch-none select-none"
      >
        {faceUpActive && !isUserKickoff && (
          <span className="rounded-md bg-cyan-400/95 px-2.5 py-0.5 font-mono-num text-[10px] font-black tracking-wider text-slate-950 shadow">
            FACE-UP DRIBBLE
          </span>
        )}
        <div
          ref={stickRef}
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            const now = performance.now();
            const isDoubleTap = now - lastStickTapRef.current < 280;
            lastStickTapRef.current = now;
            setFaceUpActive(isDoubleTap);
            stickPointerId.current = e.pointerId;
            e.currentTarget.setPointerCapture(e.pointerId);
            updateStickFromPointer(e.clientX, e.clientY, isDoubleTap);
          }}
          onPointerMove={(e) => {
            if (stickPointerId.current !== e.pointerId) return;
            updateStickFromPointer(e.clientX, e.clientY, faceUpActive);
          }}
          onPointerUp={(e) => {
            if (stickPointerId.current !== e.pointerId) return;
            resetStick();
          }}
          onPointerCancel={resetStick}
          style={{
            backgroundColor: 'rgba(8, 18, 30, 0.30)',
            borderColor: faceUpActive ? 'rgba(56, 189, 248, 0.95)' : 'rgba(255, 255, 255, 0.46)',
            boxShadow: '0 4px 18px rgba(0, 0, 0, 0.36), inset 0 1px 1px rgba(255, 255, 255, 0.25)',
          }}
          className="relative flex h-[136px] w-[136px] touch-none items-center justify-center rounded-full border-2 sm:h-[144px] sm:w-[144px]"
        >
          {/* Subtle Concentric Guide Ring */}
          <div className="pointer-events-none absolute inset-4 rounded-full border border-white/22" />

          <span className="absolute top-2 text-[9px] font-black text-white/85">▲</span>
          <span className="absolute bottom-2 text-[9px] font-black text-white/85">▼</span>
          <span className="absolute left-2.5 text-[9px] font-black text-white/85">◀</span>
          <span className="absolute right-2.5 text-[9px] font-black text-white/85">▶</span>

          {/* Inner Thumb Puck */}
          <div
            style={{
              transform: `translate(${knobOffset.x}px, ${knobOffset.y}px)`,
              backgroundColor: faceUpActive
                ? 'rgba(56, 189, 248, 0.65)'
                : 'rgba(255, 255, 255, 0.78)',
              borderColor: 'rgba(255, 255, 255, 0.96)',
              boxShadow: '0 3px 12px rgba(0, 0, 0, 0.44)',
            }}
            className="h-[52px] w-[52px] rounded-full border-2"
          />
        </div>
      </div>

      {/* Bottom-Right Fixed 4-Button Arced Cluster (Safe-Area Anchored, Enlarged 248px × 238px Touch Pad) */}
      <div
        style={{
          right: 'max(14px, env(safe-area-inset-right))',
          bottom: 'max(14px, env(safe-area-inset-bottom))',
          width: '248px',
          height: '238px',
        }}
        className="pointer-events-auto fixed z-20 touch-none select-none"
      >
        {isUserKickoff ? (
          /* MINIMAL KICK-OFF HUD: Single Glowing KICK OFF / PASS Button Only (all other action buttons hidden) */
          <>
            <div className="pointer-events-none absolute right-[12px] bottom-[108px] rounded-full border border-emerald-300/70 bg-[#081520]/90 px-3 py-1 font-mono-num text-[10px] font-black tracking-wider text-emerald-200 shadow-lg">
              AUTO IN {Math.max(1, Math.ceil(kickoffCountdownRemaining))}s
            </div>

            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                input.beginTouchActionCharge('pass');
                input.endTouchActionGesture('pass', 'none');
              }}
              style={glassStyle(true, 'emerald')}
              className="absolute right-[10px] bottom-[10px] flex h-[88px] w-[88px] flex-col items-center justify-center rounded-full border-2 leading-tight transition-transform active:scale-95"
            >
              <span className="text-[13px] font-black tracking-wider text-white">KICK OFF</span>
              <span className="mt-0.5 text-[9.5px] font-extrabold tracking-widest text-emerald-100">
                PASS
              </span>
            </button>
          </>
        ) : isUserGkHolding ? (
          /* USER GOALKEEPER PROTECTED DISTRIBUTION CLUSTER (6s window) */
          <>
            <div className="pointer-events-none absolute -top-5 right-2 rounded-full border border-amber-300/70 bg-[#0b1520]/90 px-3 py-0.5 font-mono-num text-[10px] font-black tracking-wider text-amber-200 shadow">
              GK HOLD · {Math.max(1, Math.ceil(gkHoldRemaining))}s
            </div>

            {/* Upper-Left/Mid: THROW (Overarm / Bowl Roll, 72px × 72px) */}
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                input.triggerGkThrow();
              }}
              style={glassStyle(false, 'cyan')}
              className="absolute top-[24px] left-[46px] flex h-[72px] w-[72px] flex-col items-center justify-center rounded-full border-2 leading-none transition-transform active:scale-95"
            >
              <span className="text-[12px] font-black tracking-wider">THROW</span>
              <span className="mt-1 text-[8px] font-extrabold text-cyan-200">BOWL (SPC)</span>
            </button>

            {/* Lower-Left: DROP BALL (Place at Feet, 70px × 70px) */}
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                input.triggerGkDrop();
              }}
              style={glassStyle(false, 'emerald')}
              className="absolute bottom-[10px] left-[6px] flex h-[70px] w-[70px] flex-col items-center justify-center rounded-full border-2 leading-tight transition-transform active:scale-95"
            >
              <span className="text-[10.5px] font-black tracking-wide">DROP</span>
              <span className="text-[10.5px] font-black tracking-wide">BALL</span>
              <span className="mt-0.5 text-[7.5px] font-extrabold text-emerald-200">FEET (X)</span>
            </button>

            {/* Lower-Right Hero Circle: KICK (Punt / Drop-Kick, 82px × 82px) */}
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                input.triggerGkKick();
              }}
              style={glassStyle(false, 'amber')}
              className="absolute right-[8px] bottom-[8px] flex h-[82px] w-[82px] flex-col items-center justify-center rounded-full border-2 leading-none transition-transform active:scale-95"
            >
              <span className="text-[13px] font-black tracking-wider">KICK</span>
              <span className="mt-1 text-[8.5px] font-extrabold text-amber-200">PUNT (K)</span>
            </button>
          </>
        ) : isAttackContext ? (
          <>
            {/* Upper-Right: SHOOT (70px × 70px) */}
            <button
              type="button"
              onPointerDown={(e) => startGestureButton('shoot', e)}
              onPointerUp={endGestureButton}
              onPointerCancel={cancelGestureButton}
              style={glassStyle(activeChargeBtn === 'shoot', 'amber')}
              className="absolute top-[6px] right-[10px] flex h-[70px] w-[70px] flex-col items-center justify-center rounded-full border-2 leading-none transition-transform active:scale-95"
            >
              <span className="text-[7.5px] font-extrabold text-amber-200">▲CHIP</span>
              <span className="my-0.5 text-[12px] font-black tracking-wider">SHOOT</span>
              <span className="text-[7px] font-extrabold text-amber-200">◀FK ▼FIN</span>
            </button>

            {/* Upper-Left: THROUGH (68px × 68px) */}
            <button
              type="button"
              onPointerDown={(e) => startGestureButton('through', e)}
              onPointerUp={endGestureButton}
              onPointerCancel={cancelGestureButton}
              style={glassStyle(activeChargeBtn === 'through', 'cyan')}
              className="absolute top-[48px] left-[42px] flex h-[68px] w-[68px] flex-col items-center justify-center rounded-full border-2 leading-none transition-transform active:scale-95"
            >
              <span className="text-[7.5px] font-extrabold text-cyan-200">▲LOB</span>
              <span className="mt-0.5 text-[10.5px] font-black tracking-wide">THROUGH</span>
            </button>

            {/* Lower-Left: PASS (70px × 70px) */}
            <button
              type="button"
              onPointerDown={(e) => startGestureButton('pass', e)}
              onPointerUp={endGestureButton}
              onPointerCancel={cancelGestureButton}
              style={glassStyle(activeChargeBtn === 'pass', 'cyan')}
              className="absolute bottom-[8px] left-[6px] flex h-[70px] w-[70px] flex-col items-center justify-center rounded-full border-2 leading-none transition-transform active:scale-95"
            >
              <span className="text-[7.5px] font-extrabold text-cyan-200">▲LOB</span>
              <span className="my-0.5 text-[12px] font-black tracking-wider">PASS</span>
              <span className="text-[7.5px] font-extrabold text-cyan-200">▼1-2</span>
            </button>

            {/* Lower-Right Hero Circle: FC Mobile Multi-Function SPRINT & SKILL (84px × 84px) */}
            <div className="absolute right-[8px] bottom-[8px] flex h-[84px] w-[84px] items-center justify-center">
              {/* Subtle Glowing Directional Swipe Indicator Ring */}
              <div
                style={{
                  borderColor:
                    activeSkillDir !== 'none'
                      ? 'rgba(56, 189, 248, 0.90)'
                      : skillCooldownActive
                        ? 'rgba(251, 191, 36, 0.55)'
                        : 'rgba(110, 231, 183, 0.36)',
                  boxShadow:
                    activeSkillDir !== 'none' ? '0 0 18px rgba(56, 189, 248, 0.6)' : 'none',
                }}
                className="pointer-events-none absolute -inset-2 rounded-full border transition-colors"
              >
                <span
                  className={`absolute -top-2 left-1/2 -translate-x-1/2 text-[8px] font-black transition-transform ${
                    activeSkillDir === 'up'
                      ? 'scale-125 text-cyan-300 drop-shadow-[0_0_6px_rgba(34,211,238,0.95)]'
                      : 'text-white/65'
                  }`}
                >
                  ▲
                </span>
                <span
                  className={`absolute -bottom-2 left-1/2 -translate-x-1/2 text-[8px] font-black transition-transform ${
                    activeSkillDir === 'down'
                      ? 'scale-125 text-amber-300 drop-shadow-[0_0_6px_rgba(251,191,36,0.95)]'
                      : 'text-white/65'
                  }`}
                >
                  ▼
                </span>
                <span
                  className={`absolute top-1/2 -left-2 -translate-y-1/2 text-[8px] font-black transition-transform ${
                    activeSkillDir === 'left'
                      ? 'scale-125 text-cyan-300 drop-shadow-[0_0_6px_rgba(34,211,238,0.95)]'
                      : 'text-white/65'
                  }`}
                >
                  ◀
                </span>
                <span
                  className={`absolute top-1/2 -right-2 -translate-y-1/2 text-[8px] font-black transition-transform ${
                    activeSkillDir === 'right'
                      ? 'scale-125 text-cyan-300 drop-shadow-[0_0_6px_rgba(34,211,238,0.95)]'
                      : 'text-white/65'
                  }`}
                >
                  ▶
                </span>
              </div>

              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  const now = performance.now();
                  sprintPtrRef.current = {
                    id: e.pointerId,
                    startX: e.clientX,
                    startY: e.clientY,
                    startTime: now,
                    swipeFired: false,
                  };
                  setSprintHeld(true);
                  input.setTouchSprint(true);
                }}
                onPointerMove={(e) => {
                  const ptr = sprintPtrRef.current;
                  if (!ptr || ptr.id !== e.pointerId || ptr.swipeFired) return;
                  const dx = e.clientX - ptr.startX;
                  const dy = e.clientY - ptr.startY;
                  if (Math.hypot(dx, dy) > SKILL_SWIPE_THRESHOLD_PX) {
                    // Cancel sprint and fire mapped directional skill IMMEDIATELY without waiting for finger lift
                    ptr.swipeFired = true;
                    setSprintHeld(false);
                    input.setTouchSprint(false);
                    const { dir, kind } = resolveSkillFromAngle(dx, dy);
                    triggerSkillWithCooldown(kind, dir);
                  }
                }}
                onPointerUp={(e) => {
                  const ptr = sprintPtrRef.current;
                  if (!ptr || ptr.id !== e.pointerId) return;
                  const heldMs = performance.now() - ptr.startTime;
                  const dist = Math.hypot(e.clientX - ptr.startX, e.clientY - ptr.startY);
                  sprintPtrRef.current = null;
                  setSprintHeld(false);
                  input.setTouchSprint(false);
                  if (!ptr.swipeFired && heldMs < 200 && dist <= SKILL_SWIPE_THRESHOLD_PX) {
                    const now = performance.now();
                    // Quick Tap -> Roulette; rapid follow-up tap after cooldown -> Heel-to-Heel Flick burst
                    const isFollowUp = now - lastSkillTapRef.current < 1300;
                    lastSkillTapRef.current = now;
                    triggerSkillWithCooldown(isFollowUp ? 'heel_to_heel' : 'roulette', 'none');
                  }
                }}
                onPointerCancel={() => {
                  sprintPtrRef.current = null;
                  setSprintHeld(false);
                  input.setTouchSprint(false);
                }}
                style={glassStyle(
                  sprintHeld || activeSkillDir !== 'none',
                  activeSkillDir !== 'none' ? 'cyan' : skillCooldownActive ? 'amber' : 'emerald'
                )}
                className="relative flex h-full w-full flex-col items-center justify-center rounded-full border-2 leading-tight transition-transform active:scale-95"
              >
                <span className="text-[12px] font-black tracking-wider">SPRINT</span>
                <span className="text-[9px] font-extrabold text-emerald-200">&amp;</span>
                <span className="text-[12px] font-black tracking-wider">SKILL</span>
              </button>
            </div>
          </>
        ) : (
          /* DEFENSE ARCED CLUSTER */
          <>
            {isInOwnHalf && (
              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  input.triggerSwitch();
                }}
                style={glassStyle(false, 'cyan')}
                className="absolute -top-7 right-2 flex h-7 items-center justify-center rounded-full border-2 px-3 text-[10px] font-black tracking-wider active:scale-95"
              >
                SWITCH (Q)
              </button>
            )}

            {/* Upper-Right: SLIDE TACKLE (70px × 70px) */}
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                input.triggerSlideTackle();
              }}
              style={glassStyle(false, 'amber')}
              className="absolute top-[6px] right-[10px] flex h-[70px] w-[70px] flex-col items-center justify-center rounded-full border-2 leading-none transition-transform active:scale-95"
            >
              <span className="text-[12px] font-black tracking-wider">SLIDE</span>
              <span className="mt-1 text-[8px] font-extrabold text-amber-200">TACKLE</span>
            </button>

            {/* Upper-Left: 2ND DEF (68px × 68px) */}
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                e.currentTarget.setPointerCapture(e.pointerId);
                secondDefStartRef.current = { x: e.clientX, y: e.clientY };
                setSecondDefHeld(true);
                input.setTouchSecondDef(true);
              }}
              onPointerUp={(e) => {
                const start = secondDefStartRef.current;
                secondDefStartRef.current = null;
                setSecondDefHeld(false);
                input.setTouchSecondDef(false);
                if (start && resolveSwipeDir(e.clientX - start.x, e.clientY - start.y) === 'down') {
                  input.triggerRushGK();
                }
              }}
              onPointerCancel={() => {
                secondDefStartRef.current = null;
                setSecondDefHeld(false);
                input.setTouchSecondDef(false);
              }}
              style={glassStyle(secondDefHeld, 'cyan')}
              className="absolute top-[48px] left-[42px] flex h-[68px] w-[68px] flex-col items-center justify-center rounded-full border-2 leading-none transition-transform active:scale-95"
            >
              <span className="text-[11px] font-black tracking-wide">2ND DEF</span>
              <span className="mt-1 text-[7.5px] font-extrabold text-cyan-200">▼RUSH GK</span>
            </button>

            {/* Lower-Left: CLEAR (own half) or SWITCH (70px × 70px) */}
            {isInOwnHalf ? (
              <button
                type="button"
                onPointerDown={(e) => startGestureButton('clear', e)}
                onPointerUp={endGestureButton}
                onPointerCancel={cancelGestureButton}
                style={glassStyle(activeChargeBtn === 'clear', 'amber')}
                className="absolute bottom-[8px] left-[6px] flex h-[70px] w-[70px] flex-col items-center justify-center rounded-full border-2 leading-none transition-transform active:scale-95"
              >
                <span className="text-[12px] font-black tracking-wider">CLEAR</span>
                <span className="mt-1 text-[8px] font-extrabold text-amber-200">KEY X</span>
              </button>
            ) : (
              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  input.triggerSwitch();
                }}
                style={glassStyle(false, 'cyan')}
                className="absolute bottom-[8px] left-[6px] flex h-[70px] w-[70px] flex-col items-center justify-center rounded-full border-2 leading-none transition-transform active:scale-95"
              >
                <span className="text-[11px] font-black tracking-wider">SWITCH</span>
                <span className="mt-1 text-[8px] font-extrabold text-cyan-200">KEY Q</span>
              </button>
            )}

            {/* Lower-Right Hero Circle: SPRINT & TACKLE (84px × 84px) */}
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                sprintDownTimeRef.current = performance.now();
                setSprintHeld(true);
                input.setTouchSprint(true);
              }}
              onPointerUp={() => {
                const heldMs = performance.now() - sprintDownTimeRef.current;
                setSprintHeld(false);
                input.setTouchSprint(false);
                if (heldMs < 200) {
                  input.triggerSkillOrStandingTackle();
                }
              }}
              onPointerCancel={() => {
                setSprintHeld(false);
                input.setTouchSprint(false);
              }}
              style={glassStyle(sprintHeld, 'emerald')}
              className="absolute right-[8px] bottom-[8px] flex h-[84px] w-[84px] flex-col items-center justify-center rounded-full border-2 leading-tight transition-transform active:scale-95"
            >
              <span className="text-[12px] font-black tracking-wider">SPRINT</span>
              <span className="text-[9px] font-extrabold text-emerald-200">&amp;</span>
              <span className="text-[11px] font-black tracking-wider">TACKLE</span>
            </button>
          </>
        )}
      </div>
    </>
  );
}
