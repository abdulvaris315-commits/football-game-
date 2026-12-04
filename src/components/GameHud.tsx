import {
  Camera,
  Flag,
  Gamepad2,
  HelpCircle,
  LayoutGrid,
  MessageSquare,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useEffect, useRef, useState, type RefObject } from 'react';
import type { SwipePoint } from '../engine/FreeKickMode';
import type { PenaltySwipePoint } from '../engine/PenaltySwipeDrawer';
import type { FormationId, GameHudState } from '../engine/types';
import { ClubCrest } from './ClubCrest';
import { PostMatchStats } from './PostMatchStats';
import { ShootoutChampionModal } from './ShootoutChampionModal';

interface GameHudProps {
  hud: GameHudState;
  radarCanvasRef: RefObject<HTMLCanvasElement | null>;
  showControlsHelp: boolean;
  showTouchOverlay: boolean;
  onToggleControlsHelp: () => void;
  onToggleTouchOverlay: () => void;
  onOpenSubsModal: () => void;
  onCycleCamera: () => void;
  onResetBall: () => void;
  onToggleMute: () => void;
  onToggleSpeechMute: () => void;
  onTogglePause: () => void;
  onContinueSecondHalf: () => void;
  onRestartMatch: () => void;
  onForfeitMatch: () => void;
  onOpenFormationMenu: () => void;
  onPlayAgainPenalty: () => void;
  onChangeTeams: () => void;
  onMainMenu: () => void;
  onFreeKickSwipeMove: (points: SwipePoint[]) => void;
  onFreeKickSwipeEnd: () => void;
  onPenaltySwipeMove: (points: PenaltySwipePoint[]) => void;
  onPenaltySwipeEnd: (points: PenaltySwipePoint[]) => void;
  onPenaltySwipeCancel: () => void;
  onSkipReplay: () => void;
}

/**
 * Screen 5 Broadcast Match HUD:
 * - Open Play: Top-Left Pause + Broadcast Scoreboard, Top-Right SUBS + Mini Tools, Bottom-Center 2D Radar
 * - Penalty Mode: 100% Unobstructed — hides all open-play HUD/radar/buttons, keeping ONLY a tiny top-left || Pause button,
 *   a sleek top-center compact scoreboard pill (GAL 🟢🔴⚪⚪⚪ 1 - 2 🟢⚪⚪⚪⚪ JOG), and the freehand swipe layer.
 */
export function GameHud({
  hud,
  radarCanvasRef,
  showControlsHelp,
  showTouchOverlay,
  onToggleControlsHelp,
  onToggleTouchOverlay,
  onOpenSubsModal,
  onCycleCamera,
  onResetBall,
  onToggleMute,
  onToggleSpeechMute,
  onTogglePause,
  onContinueSecondHalf,
  onRestartMatch,
  onForfeitMatch,
  onOpenFormationMenu,
  onPlayAgainPenalty,
  onChangeTeams,
  onMainMenu,
  onFreeKickSwipeMove,
  onFreeKickSwipeEnd,
  onPenaltySwipeMove,
  onPenaltySwipeEnd,
  onPenaltySwipeCancel,
  onSkipReplay,
}: GameHudProps) {
  const [confirmForfeit, setConfirmForfeit] = useState(false);
  const [swipePath, setSwipePath] = useState<Array<{ x: number; y: number }>>([]);
  const swipeNormRef = useRef<SwipePoint[]>([]);
  const isSwipingRef = useRef(false);

  useEffect(() => {
    if (hud.matchPhase !== 'paused') {
      setConfirmForfeit(false);
    }
  }, [hud.matchPhase]);

  // Freehand Penalty Mode pointer swipe buffer (no 2D aim reticle/circle — drives 3D Bézier trajectory ribbon directly)
  const penSwipeRef = useRef<PenaltySwipePoint[]>([]);
  const penSwipingRef = useRef(false);
  const penPointerIdRef = useRef<number | null>(null);

  const isPenaltyMode = hud.matchPhase === 'penalties';
  const isGoalCinematic =
    hud.matchPhase === 'goal_slowmo' ||
    hud.matchPhase === 'celebration' ||
    hud.matchPhase === 'goal_replay';
  const showBlackout = hud.matchPhase === 'blackout' && hud.blackoutOpacity > 0.01;

  const aiStatusLabel =
    hud.kickoffIntroRemaining > 0.05
      ? `AI INTRO ${Math.ceil(hud.kickoffIntroRemaining)}s · PRESS ANY KEY`
      : hud.isAutoAiActive
        ? 'AUTO-AI · PRESS ANY KEY'
        : hud.secondDefActive
          ? '2ND DEF PRESS'
          : null;

  const blurClick = (fn?: () => void) => (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    fn?.();
  };

  const handleFkPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    isSwipingRef.current = true;
    const w = window.innerWidth || 1;
    const h = window.innerHeight || 1;
    const pt = { x: e.clientX, y: e.clientY };
    const norm = { x: e.clientX / w, y: e.clientY / h };
    swipeNormRef.current = [norm];
    setSwipePath([pt]);
  };

  const handleFkPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isSwipingRef.current) return;
    const w = window.innerWidth || 1;
    const h = window.innerHeight || 1;
    const pt = { x: e.clientX, y: e.clientY };
    const norm = { x: e.clientX / w, y: e.clientY / h };
    swipeNormRef.current.push(norm);
    setSwipePath((prev) => (prev.length > 48 ? [...prev.slice(-47), pt] : [...prev, pt]));
    onFreeKickSwipeMove(swipeNormRef.current);
  };

  const handleFkPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isSwipingRef.current) return;
    isSwipingRef.current = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (swipeNormRef.current.length >= 2) {
      onFreeKickSwipeMove(swipeNormRef.current);
      onFreeKickSwipeEnd();
    }
    swipeNormRef.current = [];
    setSwipePath([]);
  };

  // Freehand Penalty Swipe Handlers (Shooting 3D Bézier Drawer + AI-Turn Goalkeeper Dive Swipes)
  const handlePenaltyPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (penSwipingRef.current) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    penPointerIdRef.current = e.pointerId;
    penSwipingRef.current = true;
    const w = window.innerWidth || 1;
    const h = window.innerHeight || 1;
    const pt: PenaltySwipePoint = {
      x: e.clientX / w,
      y: e.clientY / h,
      t: performance.now(),
    };
    penSwipeRef.current = [pt];
  };

  const handlePenaltyPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!penSwipingRef.current || penPointerIdRef.current !== e.pointerId) return;
    const w = window.innerWidth || 1;
    const h = window.innerHeight || 1;
    const pt: PenaltySwipePoint = {
      x: e.clientX / w,
      y: e.clientY / h,
      t: performance.now(),
    };
    const arr = penSwipeRef.current;
    const prev = arr[arr.length - 1];
    if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) >= 0.004) {
      arr.push(pt);
      if (arr.length > 64) arr.shift();
      onPenaltySwipeMove(arr);
    }
  };

  const handlePenaltyPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!penSwipingRef.current || penPointerIdRef.current !== e.pointerId) return;
    penSwipingRef.current = false;
    penPointerIdRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const pts = penSwipeRef.current;
    penSwipeRef.current = [];
    if (pts.length >= 2) {
      onPenaltySwipeEnd(pts);
    } else {
      onPenaltySwipeCancel();
    }
  };

  const handlePenaltyPointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    if (penPointerIdRef.current === e.pointerId && e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    penSwipingRef.current = false;
    penPointerIdRef.current = null;
    penSwipeRef.current = [];
    onPenaltySwipeCancel();
  };

  return (
    <>
      {/* PENALTY MODE: 100% Unobstructed HUD — ONLY Tiny Top-Left Pause + Top-Center Compact Scoreboard Pill + Freehand Swipe Layer */}
      {isPenaltyMode && hud.penaltyState && (
        <>
          {/* Full-Screen Transparent Freehand Swipe-to-Shoot / Swipe-to-Dive Surface (disabled once trophy podium appears) */}
          {hud.penaltyState.phase !== 'finished' && (
            <div
              onPointerDown={handlePenaltyPointerDown}
              onPointerMove={handlePenaltyPointerMove}
              onPointerUp={handlePenaltyPointerUp}
              onPointerCancel={handlePenaltyPointerCancel}
              className="fixed inset-0 z-[15] cursor-crosshair touch-none select-none"
            />
          )}

          {/* Tiny Top-Left || Pause Button */}
          <button
            type="button"
            onClick={blurClick(onTogglePause)}
            title="Pause (P)"
            aria-label="Pause shootout"
            style={{
              top: 'max(10px, env(safe-area-inset-top))',
              left: 'max(10px, env(safe-area-inset-left))',
            }}
            className="fixed z-30 flex h-8 w-8 items-center justify-center rounded-xl border border-white/22 bg-[#0d1933]/82 text-white shadow-lg transition-colors hover:border-white/45 hover:bg-[#16274a] sm:h-9 sm:w-9"
          >
            <Pause className="h-3.5 w-3.5 fill-white text-white" />
          </button>

          {/* Sleek Minimal Top-Center Compact Scoreboard Pill */}
          <div
            style={{ top: 'max(10px, env(safe-area-inset-top))' }}
            className="pointer-events-none fixed left-1/2 z-20 flex -translate-x-1/2 flex-col items-center gap-1"
          >
            {hud.penaltyState.isStandalone && (
              <span className="rounded-full border border-amber-300/35 bg-[#081322]/86 px-2.5 py-0.5 font-mono-num text-[9px] font-black tracking-[0.24em] text-amber-300 uppercase shadow">
                PENALTY SHOOTOUT
              </span>
            )}

            <div className="flex items-center gap-2.5 rounded-full border border-white/22 bg-[#0a1426]/86 px-3.5 py-1.5 shadow-[0_6px_20px_rgba(0,0,0,0.45)] sm:gap-3.5 sm:px-5">
              {/* Home Crest (standalone) + Code + 5 Round Markers */}
              <div className="flex items-center gap-1.5 sm:gap-2">
                {hud.penaltyState.isStandalone && <ClubCrest clubId={hud.homeClubId} size={18} />}
                <span className="font-display text-xs font-black tracking-wider text-white sm:text-sm">
                  {hud.homeClubName}
                </span>
                <div className="flex items-center gap-1">
                  {hud.penaltyState.homeResults.slice(-5).map((res, i) => (
                    <span
                      key={i}
                      className={`h-2.5 w-2.5 rounded-full border sm:h-3 sm:w-3 ${
                        res === 'goal'
                          ? 'border-emerald-300 bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.85)]'
                          : res === 'miss'
                            ? 'border-rose-400 bg-rose-500 shadow-[0_0_6px_rgba(244,63,94,0.8)]'
                            : 'border-white/35 bg-white/15'
                      }`}
                    />
                  ))}
                </div>
              </div>

              {/* Compact Live Penalty Score */}
              <div className="flex items-center rounded-full bg-white/95 px-2.5 py-0.5 font-mono-num text-xs font-black text-slate-950 sm:px-3 sm:text-sm">
                <span>{hud.penaltyState.homeScore}</span>
                <span className="mx-1 text-slate-400">-</span>
                <span>{hud.penaltyState.awayScore}</span>
              </div>

              {/* Away 5 Round Markers + Away Code + Away Crest (standalone) */}
              <div className="flex items-center gap-1.5 sm:gap-2">
                <div className="flex items-center gap-1">
                  {hud.penaltyState.awayResults.slice(-5).map((res, i) => (
                    <span
                      key={i}
                      className={`h-2.5 w-2.5 rounded-full border sm:h-3 sm:w-3 ${
                        res === 'goal'
                          ? 'border-emerald-300 bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.85)]'
                          : res === 'miss'
                            ? 'border-rose-400 bg-rose-500 shadow-[0_0_6px_rgba(244,63,94,0.8)]'
                            : 'border-white/35 bg-white/15'
                      }`}
                    />
                  ))}
                </div>
                <span className="font-display text-xs font-black tracking-wider text-amber-300 sm:text-sm">
                  {hud.awayClubName}
                </span>
                {hud.penaltyState.isStandalone && <ClubCrest clubId={hud.awayClubId} size={18} />}
              </div>
            </div>

            {/* Discreet Micro-Status Caption tucked under top pill (never obstructs pitch or goal) */}
            {(hud.penaltyState.phase === 'aim' || hud.penaltyState.phase === 'result') && (
              <span
                className={`rounded-full px-2.5 py-0.5 font-mono-num text-[10px] font-extrabold tracking-widest uppercase shadow ${
                  hud.penaltyState.phase === 'result'
                    ? hud.penaltyState.promptText.startsWith('GOAL')
                      ? 'bg-emerald-500/90 text-slate-950'
                      : 'bg-rose-500/90 text-white'
                    : 'bg-[#08111d]/72 text-cyan-200'
                }`}
              >
                {hud.penaltyState.promptText}
              </span>
            )}
          </div>

          {/* Dedicated Standalone Shootout Champion Trophy Podium */}
          {hud.penaltyState.isStandalone && hud.penaltyState.phase === 'finished' && (
            <ShootoutChampionModal
              homeClubId={hud.homeClubId}
              awayClubId={hud.awayClubId}
              homeClubName={hud.homeClubName}
              awayClubName={hud.awayClubName}
              homeFullName={hud.homeFullName}
              awayFullName={hud.awayFullName}
              penaltyState={hud.penaltyState}
              onPlayAgain={onPlayAgainPenalty}
              onChangeTeams={onChangeTeams}
              onMainMenu={onMainMenu}
            />
          )}
        </>
      )}

      {/* OPEN-PLAY MATCH HUD (completely hidden during Penalty Mode; only Pause/Fulltime modals appear if triggered) */}
      <div
        style={{
          paddingTop: 'max(8px, env(safe-area-inset-top))',
          paddingRight: 'max(10px, env(safe-area-inset-right))',
          paddingBottom: 'max(6px, env(safe-area-inset-bottom))',
          paddingLeft: 'max(10px, env(safe-area-inset-left))',
        }}
        className={`pointer-events-none fixed inset-0 z-10 flex-col justify-between ${
          isPenaltyMode ? 'hidden' : 'flex'
        }`}
      >
        {/* TOP ROW: Broadcast Scoreboard (Left) | SUBS + Discreet Mini Tools (Right) */}
        <div className={hud.penaltyState?.active ? 'hidden' : 'flex items-start justify-between gap-2'}>
          {/* Top-Left: Compact Pause || + Official Broadcast Scoreboard */}
          <div className="flex flex-col items-start gap-1">
            <div className="pointer-events-auto flex items-center gap-1 sm:gap-1.5">
              <button
                type="button"
                onClick={blurClick(onTogglePause)}
                title="Pause Match (P)"
                aria-label="Pause match"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/25 bg-[#0f1c2e]/88 text-white shadow-md transition-colors hover:border-white/50 hover:bg-[#1a2d46] sm:h-9 sm:w-9"
              >
                {hud.matchPhase === 'paused' ? (
                  <Play className="h-3.5 w-3.5 fill-emerald-400 text-emerald-400 sm:h-4 sm:w-4" />
                ) : (
                  <Pause className="h-3.5 w-3.5 fill-white text-white sm:h-4 sm:w-4" />
                )}
              </button>

              {/* Broadcast Scoreboard with Team Kit Color Accent Strips */}
              <div className="flex h-8 items-stretch overflow-hidden rounded-lg border border-white/25 bg-[#0b162c]/92 shadow-[0_6px_18px_rgba(0,0,0,0.48)] sm:h-9">
                {/* Home Kit Accent Bar */}
                <span
                  className="w-1.5 shrink-0"
                  style={{ backgroundColor: hud.homeKitHex }}
                  aria-hidden="true"
                />

                {/* Home Club */}
                <div className="flex items-center gap-1.5 px-2 sm:px-2.5">
                  <ClubCrest clubId={hud.homeClubId} size={18} />
                  <span className="font-display text-xs font-black tracking-wider text-white sm:text-[13px]">
                    {hud.homeClubName}
                  </span>
                </div>

                {/* High-Contrast Score Pill Box */}
                <div className="flex items-center justify-center bg-white px-2 font-mono-num text-sm font-black text-[#0a1324] sm:px-3 sm:text-[15px]">
                  <span>{hud.homeScore}</span>
                  <span className="mx-1 text-slate-400">-</span>
                  <span>{hud.awayScore}</span>
                </div>

                {/* Away Club */}
                <div className="flex items-center gap-1.5 px-2 sm:px-2.5">
                  <span className="font-display text-xs font-black tracking-wider text-white sm:text-[13px]">
                    {hud.awayClubName}
                  </span>
                  <ClubCrest clubId={hud.awayClubId} size={18} />
                </div>

                {/* Away Kit Accent Bar */}
                <span
                  className="w-1.5 shrink-0"
                  style={{ backgroundColor: hud.awayKitHex }}
                  aria-hidden="true"
                />

                {/* Broadcast Clock Box */}
                <div className="flex items-center gap-1 border-l border-white/15 bg-slate-100 px-2 font-mono-num text-xs font-black text-[#0a1324] sm:px-2.5 sm:text-[13px]">
                  <span>
                    {hud.matchPhase === 'penalties' ? 'PENS' : hud.broadcastClockLabel}
                  </span>
                  {hud.inInjuryTime && (
                    <span className="rounded bg-amber-500 px-1 py-0.2 text-[9px] font-black text-white">
                      +{hud.injuryTimeMinutes}&apos;
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Subtle Contextual Status Badges (only when active) */}
            {(aiStatusLabel || hud.aerialDuelActive || hud.advantageTeam) && (
              <div className="flex items-center gap-1 pl-10">
                {hud.advantageTeam && (
                  <span className="rounded border border-amber-300/70 bg-amber-400 px-1.5 py-0.5 font-mono-num text-[9px] font-black tracking-wider text-slate-950 shadow">
                    ADV · {hud.advantageTeam === 'home' ? hud.homeClubName : hud.awayClubName}
                  </span>
                )}
                {aiStatusLabel && (
                  <span className="rounded bg-amber-400/95 px-1.5 py-0.5 font-mono-num text-[9px] font-extrabold tracking-wider text-slate-950 shadow">
                    {aiStatusLabel}
                  </span>
                )}
                {hud.aerialDuelActive && (
                  <span className="rounded bg-cyan-400/95 px-1.5 py-0.5 font-mono-num text-[9px] font-extrabold tracking-wider text-slate-950 shadow">
                    AERIAL DUEL
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Top-Right: Compact Glass SUBS Pill + Discreet Mini Camera Toggle */}
          <div className="pointer-events-auto flex flex-col items-end gap-1">
            <button
              type="button"
              onClick={blurClick(onOpenSubsModal)}
              disabled={hud.matchPhase === 'penalties' || hud.matchPhase === 'fulltime'}
              className="flex h-8 items-center justify-center gap-1.5 rounded-lg border border-white/25 bg-[#0f1c2e]/88 px-3 font-display text-[11px] font-black tracking-[0.14em] text-white shadow-md transition-colors hover:border-emerald-400/60 hover:text-emerald-300 disabled:opacity-45 sm:h-9 sm:px-3.5 sm:text-xs"
            >
              <span>SUBS</span>
              <span className="rounded bg-white/12 px-1 py-0.2 font-mono-num text-[10px] font-extrabold text-emerald-300">
                {Math.max(0, hud.maxSubs - hud.subsUsed)}
              </span>
            </button>

            <button
              type="button"
              onClick={blurClick(onCycleCamera)}
              title={`Camera: ${hud.cameraMode} (C)`}
              className="flex h-5 items-center gap-1 rounded border border-white/15 bg-[#0b1520]/72 px-1.5 text-[9px] font-bold text-slate-200 opacity-80 transition-opacity hover:opacity-100 hover:text-white"
            >
              <Camera className="h-2.5 w-2.5 text-emerald-300" />
              <span>{hud.cameraMode}</span>
            </button>
          </div>
        </div>

        {/* CENTER EVENT BANNERS (OFFSIDE, VAR, Goal Celebration, Penalty Shootout, Pause, Halftime) */}
        <div className="pointer-events-none flex flex-col items-center justify-center gap-2">
          {/* Authoritative Referee Whistle & Signal Banner (1.4s match lock) */}
          {hud.matchPhase === 'referee_lock' && hud.refereeCallBanner && !hud.varBanner && (
            <div className="rounded-lg border border-amber-300/60 bg-[#0b1524]/90 px-5 py-1.5 text-center shadow-2xl">
              <div className="font-mono-num text-[9px] font-extrabold tracking-[0.26em] text-amber-300 uppercase">
                REFEREE CALL
              </div>
              <div className="font-display text-lg font-black tracking-[0.16em] text-white uppercase">
                {hud.refereeCallBanner}
              </div>
            </div>
          )}

          {/* Law 11 Broadcast OFFSIDE Flash Banner */}
          {hud.offsideBanner && !hud.varBanner && (
            <div className="rounded-lg border border-rose-400/60 bg-[#1a0910]/92 px-5 py-1.5 text-center shadow-2xl">
              <div className="font-display text-lg font-black tracking-[0.22em] text-rose-400">
                OFFSIDE
              </div>
              <div className="font-mono-num text-[9px] font-bold tracking-widest text-slate-200 uppercase">
                INDIRECT FREE KICK AWARDED
              </div>
            </div>
          )}

          {/* Mini-VAR Review Banner + 100%-Volume Goal-Line Laser Visual */}
          {hud.varBanner && (
            <div className="rounded-xl border border-amber-400/50 bg-[#071019]/92 px-5 py-3 text-center shadow-2xl">
              <div className="font-mono-num text-[10px] font-bold tracking-[0.25em] text-amber-300 uppercase">
                VIDEO ASSISTANT REFEREE
              </div>
              <div className="mt-0.5 font-display text-xl font-extrabold tracking-wider text-white">
                {hud.varBanner}
              </div>
              {hud.varGoalLinePct !== null && (
                <div className="mt-2.5 flex flex-col items-center gap-1">
                  <div className="relative flex h-9 w-52 items-center overflow-hidden rounded-lg border border-emerald-400/35 bg-[#0c291b] px-3">
                    <div className="absolute inset-y-0 left-[54%] w-1.5 bg-white/95" />
                    <div className="absolute inset-y-0 left-[57%] w-[2px] bg-rose-500 shadow-[0_0_8px_#f43f5e]" />
                    <div className="relative ml-[61%] h-5 w-5 rounded-full border-2 border-slate-900 bg-white shadow" />
                    <span className="ml-auto font-mono-num text-[10px] font-extrabold text-emerald-300">
                      {hud.varGoalLinePct.toFixed(1)}%
                    </span>
                  </div>
                  <div className="font-mono-num text-[9px] font-bold tracking-wider text-slate-300 uppercase">
                    GOAL-LINE TECHNOLOGY · 100% SPHERE VOLUME OVER LINE
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Goal Celebration Banner */}
          {hud.lastGoal && hud.matchPhase === 'celebration' && (
            <div className="rounded-2xl border border-white/18 bg-[#08111a]/88 px-7 py-3.5 text-center shadow-2xl">
              <div
                className="font-display text-4xl font-extrabold italic tracking-wider sm:text-5xl"
                style={{
                  color:
                    hud.lastGoal.scoringTeam === 'home'
                      ? hud.homeKitHex === '#f8fafc'
                        ? '#38bdf8'
                        : hud.homeKitHex
                      : hud.awayKitHex === '#f8fafc'
                        ? '#f59e0b'
                        : hud.awayKitHex,
                }}
              >
                {hud.lastGoal.scoringTeam === 'home'
                  ? `${hud.homeClubName} GOAL!`
                  : `${hud.awayClubName} GOAL!`}
              </div>
              <div className="mt-1 flex items-center justify-center gap-3 text-xs font-medium text-slate-200">
                {hud.lastScorerName && (
                  <span className="font-bold text-white">{hud.lastScorerName}</span>
                )}
                <span aria-hidden="true">·</span>
                <span className="font-mono-num">{hud.lastGoal.shotSpeedKmh} km/h</span>
                {hud.lastGoal.spinRpm > 15 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num text-amber-300">
                      {hud.lastGoal.spinRpm} RPM Curl
                    </span>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Pause Overlay */}
          {hud.matchPhase === 'paused' && (
            <div className="pointer-events-auto max-h-[86vh] w-full max-w-md overflow-y-auto rounded-2xl border border-white/15 bg-[#071019]/96 p-5 text-center shadow-2xl">
              <h2 className="font-display text-2xl font-bold tracking-wider text-white sm:text-3xl">
                MATCH PAUSED
              </h2>
              <p className="mt-1 text-xs text-slate-300">
                {hud.homeClubName} vs {hud.awayClubName} · {hud.formationId} · {hud.difficulty} ·{' '}
                {hud.broadcastClockLabel}
              </p>

              {/* Quick Settings & Utility Tools (moved out of active match HUD for clean pitch view) */}
              <div className="mt-4 grid grid-cols-4 gap-1.5 rounded-xl border border-white/10 bg-slate-900/75 p-2">
                <button
                  type="button"
                  onClick={blurClick(onCycleCamera)}
                  className="flex flex-col items-center justify-center gap-1 rounded-lg border border-white/10 bg-[#0b1520] px-1.5 py-2 text-[10px] font-bold text-slate-200 hover:border-emerald-400/40 hover:text-white"
                >
                  <Camera className="h-3.5 w-3.5 text-emerald-300" />
                  <span>{hud.cameraMode}</span>
                </button>
                <button
                  type="button"
                  onClick={blurClick(onToggleTouchOverlay)}
                  className={`flex flex-col items-center justify-center gap-1 rounded-lg border px-1.5 py-2 text-[10px] font-bold ${
                    showTouchOverlay
                      ? 'border-cyan-400/45 bg-cyan-500/18 text-cyan-200'
                      : 'border-white/10 bg-[#0b1520] text-slate-400 hover:text-white'
                  }`}
                >
                  <Gamepad2 className="h-3.5 w-3.5" />
                  <span>{showTouchOverlay ? 'Pad On' : 'Pad Off'}</span>
                </button>
                <button
                  type="button"
                  onClick={blurClick(onToggleMute)}
                  className={`flex flex-col items-center justify-center gap-1 rounded-lg border px-1.5 py-2 text-[10px] font-bold ${
                    !hud.muted
                      ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                      : 'border-white/10 bg-[#0b1520] text-slate-400 hover:text-white'
                  }`}
                >
                  {hud.muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                  <span>{hud.muted ? 'SFX Off' : 'SFX On'}</span>
                </button>
                <button
                  type="button"
                  onClick={blurClick(onToggleSpeechMute)}
                  className={`flex flex-col items-center justify-center gap-1 rounded-lg border px-1.5 py-2 text-[10px] font-bold ${
                    !hud.speechMuted
                      ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                      : 'border-white/10 bg-[#0b1520] text-slate-400 hover:text-white'
                  }`}
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  <span>{hud.speechMuted ? 'Voice Off' : 'Voice On'}</span>
                </button>
                <button
                  type="button"
                  onClick={blurClick(onResetBall)}
                  className="col-span-2 flex items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-[#0b1520] px-2 py-1.5 text-[10px] font-bold text-slate-200 hover:border-white/25 hover:text-white"
                >
                  <RotateCcw className="h-3 w-3 text-amber-300" />
                  <span>Reset Kickoff</span>
                </button>
                <button
                  type="button"
                  onClick={blurClick(onToggleControlsHelp)}
                  className={`flex items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[10px] font-bold ${
                    showControlsHelp
                      ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                      : 'border-white/10 bg-[#0b1520] text-slate-300 hover:text-white'
                  }`}
                >
                  <HelpCircle className="h-3 w-3" />
                  <span>Tips</span>
                </button>
                <button
                  type="button"
                  onClick={blurClick(onOpenFormationMenu)}
                  className="flex items-center justify-center gap-1 rounded-lg border border-white/10 bg-[#0b1520] px-2 py-1.5 text-[10px] font-bold text-cyan-200 hover:border-cyan-400/40"
                >
                  <LayoutGrid className="h-3 w-3" />
                  <span>Clubs</span>
                </button>
              </div>

              <div className="mt-4 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={blurClick(onTogglePause)}
                  className="w-full rounded-xl bg-emerald-400 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-300"
                >
                  RESUME MATCH (P)
                </button>
                <button
                  type="button"
                  onClick={blurClick(onOpenSubsModal)}
                  className="w-full rounded-xl border border-emerald-400/35 bg-emerald-500/15 py-2 text-xs font-bold text-emerald-200 hover:bg-emerald-500/25"
                >
                  SUBSTITUTIONS &amp; LIVE TACTICS
                </button>
                <button
                  type="button"
                  onClick={blurClick(onOpenFormationMenu)}
                  className="w-full rounded-xl border border-white/15 bg-slate-800/90 py-2 text-xs font-semibold text-white hover:bg-slate-700"
                >
                  CLUBS &amp; FORMATION
                </button>
                <button
                  type="button"
                  onClick={blurClick(onRestartMatch)}
                  className="w-full rounded-xl border border-white/10 bg-slate-900 py-2 text-xs font-semibold text-slate-300 hover:text-white"
                >
                  RESTART MATCH
                </button>
                {!confirmForfeit ? (
                  <button
                    type="button"
                    onClick={blurClick(() => setConfirmForfeit(true))}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-500/12 py-2 text-xs font-bold tracking-wide text-rose-300 transition-colors hover:border-rose-400/60 hover:bg-rose-500/22 hover:text-rose-200"
                  >
                    <Flag className="h-3.5 w-3.5" />
                    <span>FORFEIT MATCH</span>
                  </button>
                ) : (
                  <div className="flex flex-col gap-1.5 rounded-xl border border-rose-500/45 bg-rose-950/55 p-2.5">
                    <p className="text-[11px] font-semibold text-rose-200">
                      Forfeit this match? Opponent will be awarded a 3-goal victory.
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={blurClick(() => setConfirmForfeit(false))}
                        className="rounded-lg border border-white/15 bg-slate-800 py-1.5 text-[11px] font-bold text-slate-200 hover:bg-slate-700"
                      >
                        CANCEL
                      </button>
                      <button
                        type="button"
                        onClick={blurClick(() => {
                          setConfirmForfeit(false);
                          onForfeitMatch();
                        })}
                        className="rounded-lg bg-rose-500 py-1.5 text-[11px] font-black tracking-wide text-white hover:bg-rose-400"
                      >
                        CONFIRM FORFEIT
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Halftime Overlay */}
          {hud.matchPhase === 'halftime' && (
            <div className="pointer-events-auto w-full max-w-md rounded-2xl border border-cyan-400/35 bg-[#071019]/96 p-6 text-center shadow-2xl">
              <p className="font-mono-num text-xs font-bold tracking-widest text-cyan-300 uppercase">
                END OF 1ST HALF
              </p>
              <h2 className="mt-1 font-display text-4xl font-extrabold tracking-wider text-white">
                HALFTIME
              </h2>
              <div className="mt-4 flex items-center justify-center gap-6">
                <div>
                  <div className="text-xs font-bold text-slate-400">{hud.homeClubName}</div>
                  <div className="font-mono-num text-4xl font-extrabold text-white">
                    {hud.homeScore}
                  </div>
                </div>
                <span className="text-xl font-bold text-slate-600">:</span>
                <div>
                  <div className="text-xs font-bold text-slate-400">{hud.awayClubName}</div>
                  <div className="font-mono-num text-4xl font-extrabold text-amber-300">
                    {hud.awayScore}
                  </div>
                </div>
              </div>
              <div className="mt-5 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={blurClick(onContinueSecondHalf)}
                  className="w-full rounded-xl bg-emerald-400 py-2.5 text-sm font-bold tracking-wide text-slate-950 hover:bg-emerald-300"
                >
                  START 2ND HALF (SIDES SWITCH)
                </button>
                <button
                  type="button"
                  onClick={blurClick(onOpenSubsModal)}
                  className="w-full rounded-xl border border-white/15 bg-slate-800 py-2 text-xs font-semibold text-white hover:bg-slate-700"
                >
                  MAKE SUBSTITUTIONS &amp; TACTICS
                </button>
              </div>
            </div>
          )}
        </div>

        {/* BOTTOM-CENTER: Translucent 2D Radar + Kick-Off / Set-Piece / Commentary Banner */}
        <div
          className={
            hud.penaltyState?.active || isGoalCinematic
              ? 'hidden'
              : 'pointer-events-none flex flex-col items-center gap-1.5 pb-0.5 sm:gap-2 sm:pb-1'
          }
        >
          {/* Compact Translucent 2D Tactical Pitch Radar */}
          <div className="overflow-hidden rounded-md border border-white/20 opacity-90 shadow-md">
            <canvas
              ref={radarCanvasRef}
              width={148}
              height={88}
              className="block h-[50px] w-[86px] sm:h-[64px] sm:w-[108px]"
              aria-label="Live 2D tactical pitch radar"
            />
          </div>

          {/* Compact Minimal Kick-Off / Set-Piece Banner */}
          {hud.setPieceBanner && !hud.lastGoal && !hud.varBanner && hud.matchPhase !== 'free_kick_pov' ? (
            <div className="rounded-lg border border-white/16 bg-[#0c1620]/76 px-3 py-0.5 text-center shadow-lg">
              <div className="flex flex-wrap items-center justify-center gap-1.5 font-display text-[11px] font-black tracking-[0.08em] text-[#a7f3d0] uppercase">
                <span>{hud.setPieceBanner}</span>
                {hud.cornerTargetZone && (
                  <span className="rounded bg-amber-400/25 px-1.5 py-0.2 font-mono-num text-[8.5px] font-extrabold text-amber-300">
                    {hud.cornerTargetZone}
                  </span>
                )}
                {hud.lockedSetPieceTeammate && (
                  <span className="rounded bg-emerald-400/25 px-1.5 py-0.2 font-mono-num text-[8.5px] font-extrabold text-emerald-200">
                    {hud.lockedSetPieceTeammate}
                  </span>
                )}
              </div>
              {hud.waitingForUserSetPiece && (
                <div className="text-[8.5px] font-medium text-slate-300">
                  {hud.isUserKickoff
                    ? `Aim Stick / WASD · Press KICK OFF / Space (${Math.max(1, Math.ceil(hud.kickoffCountdownRemaining))}s)`
                    : hud.cornerTargetZone
                      ? 'WASD Aim · Space/K Whip Cross'
                      : 'Space Pass · E Through · K Shoot'}
                </div>
              )}
            </div>
          ) : hud.commentaryText ? (
            <div className="max-w-xs rounded-md border border-white/12 bg-[#0b1520]/70 px-2.5 py-0.5 text-center text-[9.5px] font-semibold text-slate-100 shadow">
              {hud.commentaryText}
            </div>
          ) : null}

          {/* Ultra-Compact Minimized Controls Tips Tab (H to toggle) */}
          {showControlsHelp && (
            <div className="rounded border border-white/12 bg-[#08111a]/72 px-2 py-0.5 text-center text-[8.5px] tracking-wide text-slate-300">
              <span className="font-bold text-white">WASD</span> Move ·{' '}
              <span className="font-bold text-white">Space</span> Pass ·{' '}
              <span className="font-bold text-white">E</span> Thru ·{' '}
              <span className="font-bold text-white">K</span> Shoot ·{' '}
              <span className="font-bold text-white">Shift</span> Sprint ·{' '}
              <span className="font-bold text-white">V</span> Skill ·{' '}
              <span className="font-bold text-white">Q</span> Switch ·{' '}
              <span className="font-bold text-white">L</span> Slide
            </div>
          )}
        </div>
      </div>

      {/* Player-Height POV Interactive Curved-Swipe Free Kick Layer */}
      {hud.matchPhase === 'free_kick_pov' && hud.freeKickState && (
        <div
          onPointerDown={handleFkPointerDown}
          onPointerMove={handleFkPointerMove}
          onPointerUp={handleFkPointerUp}
          onPointerCancel={handleFkPointerUp}
          className="fixed inset-0 z-20 cursor-crosshair touch-none select-none"
        >
          {/* Compact Top-Center Free-Kick Header */}
          <div className="pointer-events-none mx-auto mt-14 flex w-fit flex-col items-center rounded-xl border border-cyan-400/35 bg-[#081320]/84 px-4 py-1.5 text-center shadow-xl">
            <div className="flex items-center gap-2 font-mono-num text-[10px] font-extrabold tracking-widest text-amber-300 uppercase">
              <span>DIRECT FREE KICK · {hud.freeKickState.distanceMeters}M</span>
              <span className="text-slate-500">|</span>
              <span className="text-cyan-300">
                {hud.freeKickState.takerName} (CURVE {hud.freeKickState.takerCurve})
              </span>
            </div>
            <div className="mt-0.5 text-[10px] font-semibold text-slate-200">
              Drag a curved line toward the top corner to shoot — or aim with WASD + K
            </div>
          </div>

          {/* Live Drawn Curved Swipe Trail */}
          {swipePath.length >= 2 && (
            <svg className="pointer-events-none fixed inset-0 h-full w-full">
              <defs>
                <linearGradient id="fkSwipeGrad" x1="0%" y1="100%" x2="0%" y2="0%">
                  <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.45" />
                  <stop offset="100%" stopColor="#facc15" stopOpacity="0.98" />
                </linearGradient>
              </defs>
              <polyline
                fill="none"
                stroke="url(#fkSwipeGrad)"
                strokeWidth="6"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray="10 8"
                points={swipePath.map((p) => `${p.x},${p.y}`).join(' ')}
              />
              <circle
                cx={swipePath[swipePath.length - 1].x}
                cy={swipePath[swipePath.length - 1].y}
                r="10"
                fill="#facc15"
                fillOpacity="0.9"
                stroke="#ffffff"
                strokeWidth="2.5"
              />
            </svg>
          )}
        </div>
      )}

      {/* Skippable 6s Broadcast Goal Replay Overlay */}
      {hud.isGoalReplay && (
        <div
          role="button"
          tabIndex={0}
          onClick={onSkipReplay}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') onSkipReplay();
          }}
          aria-label="Skip goal replay"
          className="fixed inset-0 z-25 flex cursor-pointer flex-col justify-between p-4 select-none"
        >
          <div className="flex justify-center pt-10 sm:pt-12">
            <div className="flex items-center gap-2 rounded-lg border border-emerald-400/45 bg-[#08121f]/86 px-3.5 py-1 shadow-xl">
              <span className="h-2 w-2 rounded-full bg-rose-500" />
              <span className="font-display text-xs font-black tracking-[0.2em] text-white uppercase">
                GOAL REPLAY
              </span>
              {hud.lastScorerName && (
                <>
                  <span className="text-slate-500">·</span>
                  <span className="font-mono-num text-[11px] font-bold text-emerald-300">
                    {hud.lastScorerName}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex justify-end pb-2 pr-1">
            <span className="rounded-lg border border-white/25 bg-[#0a1424]/85 px-3 py-1.5 font-mono-num text-[10px] font-extrabold tracking-widest text-slate-100 uppercase shadow-lg">
              TAP / SPACE TO SKIP ⏭
            </span>
          </div>
        </div>
      )}

      {/* Full-Time Post-Match Report Modal */}
      {hud.matchPhase === 'fulltime' && hud.matchReport && (
        <PostMatchStats
          homeClubName={hud.homeClubName}
          awayClubName={hud.awayClubName}
          homeKitHex={hud.homeKitHex}
          awayKitHex={hud.awayKitHex}
          homeFormation={hud.formationId as FormationId}
          awayFormation={hud.awayFormationId as FormationId}
          report={hud.matchReport}
          onPlayAgain={onRestartMatch}
          onMainMenu={onOpenFormationMenu}
        />
      )}

      {/* Fast Broadcast Blackout Transition Curtain (max 350ms; physically unmounted whenever not in blackout phase) */}
      {showBlackout && (
        <div
          id="transition-overlay"
          style={{
            opacity: hud.blackoutOpacity,
            display: 'flex',
            pointerEvents: 'none',
          }}
          className="pointer-events-none fixed inset-0 z-40 items-center justify-center bg-[#04080e]"
        >
          <div className="flex items-center gap-4 text-center">
            <ClubCrest clubId={hud.homeClubId} size={36} />
            <span className="font-display text-2xl font-extrabold tracking-widest text-white">
              {hud.homeClubName}
            </span>
            <span className="rounded bg-white/10 px-2.5 py-1 font-mono-num text-xs font-bold text-emerald-300">
              LIVE
            </span>
            <span className="font-display text-2xl font-extrabold tracking-widest text-amber-300">
              {hud.awayClubName}
            </span>
            <ClubCrest clubId={hud.awayClubId} size={36} />
          </div>
        </div>
      )}
    </>
  );
}
