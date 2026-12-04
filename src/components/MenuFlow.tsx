import { ArrowLeft, ChevronRight, Pencil, Play, Plus, Shield, Sparkles, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { FORMATION_ORDER, FORMATIONS, getClubPlayersForFormation } from '../engine/Formations';
import {
  CLUB_ORDER,
  deleteCustomClub,
  getClubById,
  LEGENDARY_CLUBS,
  loadCustomClubs,
} from '../engine/TeamsData';
import type {
  ClubDefinition,
  ClubId,
  DifficultyLevel,
  FormationId,
  GameHudState,
  MatchDurationMinutes,
  MenuScreen,
} from '../engine/types';
import { ClubCrest } from './ClubCrest';
import { CustomTeamModal } from './CustomTeamModal';

interface MenuFlowProps {
  screen: MenuScreen;
  hud: GameHudState;
  onChangeScreen: (screen: MenuScreen) => void;
  onSelectHomeClub: (id: ClubId) => void;
  onSelectAwayClub: (id: ClubId) => void;
  onSelectFormation: (id: FormationId) => void;
  onSelectDifficulty: (diff: DifficultyLevel) => void;
  onSelectDuration: (mins: MatchDurationMinutes) => void;
  onStartMatch: () => void;
  onStartPenaltyMode: () => void;
}

const DIFFICULTIES: DifficultyLevel[] = ['Amateur', 'Pro', 'Legend'];
const DURATIONS: MatchDurationMinutes[] = [2, 3, 5];

function KeyCap({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-flex min-w-[24px] items-center justify-center rounded-md border border-white/25 bg-[#1b2430] px-1.5 py-0.5 font-mono-num text-[11px] font-bold text-white shadow-[0_2px_0_rgba(0,0,0,0.65)]">
      {children}
    </kbd>
  );
}

function MiniFormationPitch({
  formationId,
  active,
}: {
  formationId: FormationId;
  active: boolean;
}) {
  const def = FORMATIONS[formationId];
  const dotColor = active ? '#34d399' : '#94a3b8';
  const strokeColor = active ? 'rgba(52, 211, 153, 0.52)' : 'rgba(148, 163, 184, 0.30)';

  return (
    <svg
      viewBox="0 0 76 58"
      className="h-14 w-[74px] shrink-0 rounded-lg border"
      style={{
        borderColor: active ? 'rgba(52, 211, 153, 0.55)' : 'rgba(255, 255, 255, 0.14)',
        backgroundColor: active ? 'rgba(6, 78, 59, 0.36)' : 'rgba(15, 23, 42, 0.55)',
      }}
      aria-hidden="true"
    >
      {/* Pitch lines */}
      <rect x="4" y="4" width="68" height="50" rx="2" fill="none" stroke={strokeColor} strokeWidth="1" />
      <line x1="4" y1="29" x2="72" y2="29" stroke={strokeColor} strokeWidth="0.9" />
      <circle cx="38" cy="29" r="7.5" fill="none" stroke={strokeColor} strokeWidth="0.9" />
      <rect x="20" y="4" width="36" height="10" fill="none" stroke={strokeColor} strokeWidth="0.8" />
      <rect x="20" y="44" width="36" height="10" fill="none" stroke={strokeColor} strokeWidth="0.8" />

      {/* 7 Formation Dots */}
      {def.slots.map((slot, idx) => {
        const cx = 38 + slot.nx * 26;
        const cy = 50 - slot.nz * 41;
        return (
          <circle
            key={`${formationId}_${idx}`}
            cx={cx}
            cy={cy}
            r={idx === 0 ? 2.4 : 2.8}
            fill={idx === 0 && active ? '#6ee7b7' : dotColor}
          />
        );
      })}

      {/* Crisp checkmark on active formation */}
      {active && (
        <path
          d="M58 29 L61.5 32.5 L68 25"
          fill="none"
          stroke="#6ee7b7"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}

/**
 * Console-Grade 4-Screen Pre-Match UI Flow rendered cleanly over the live 60 FPS 3D Stadium:
 * 1. Title Screen: Glossy 3D "STICKMAN GOAL RUSH 3D" typography + bottom 3 glass pill actions
 * 2. Controls & Skill Gestures Modal: 2x2 tactile keyboard-keycap card grid
 * 3. Step 1 of 2: Choose Home Club & Opponent (7 bespoke SVG crests + 2-column grid + Starting 7 preview)
 * 4. Step 2 of 2: Tactics & Kickoff (7 formations with mini dot-pitches + Difficulty/Length + animated Tactical Pitch View)
 */
export function MenuFlow({
  screen,
  hud,
  onChangeScreen,
  onSelectHomeClub,
  onSelectAwayClub,
  onSelectFormation,
  onSelectDifficulty,
  onSelectDuration,
  onStartMatch,
  onStartPenaltyMode,
}: MenuFlowProps) {
  const [showHowToPlay, setShowHowToPlay] = useState(false);
  const [assignSide, setAssignSide] = useState<'home' | 'away'>('home');
  const [squadTab, setSquadTab] = useState<'preset' | 'custom'>('preset');
  const [customClubs, setCustomClubs] = useState<ClubDefinition[]>(() => loadCustomClubs());
  const [builderOpen, setBuilderOpen] = useState(false);
  const [editingClub, setEditingClub] = useState<ClubDefinition | null>(null);

  const homeClub = getClubById(hud.homeClubId);
  const awayClub = getClubById(hud.awayClubId);

  const activeFormation = FORMATIONS[hud.formationId];
  const mappedPlayers = getClubPlayersForFormation(homeClub, hud.formationId);

  const handleOpenCreateBuilder = () => {
    setEditingClub(null);
    setBuilderOpen(true);
  };

  const handleOpenEditBuilder = (club: ClubDefinition) => {
    setEditingClub(club);
    setBuilderOpen(true);
  };

  const handleSaveCustomClub = (saved: ClubDefinition) => {
    setCustomClubs(loadCustomClubs());
    setSquadTab('custom');
    setBuilderOpen(false);
    setEditingClub(null);
    if (assignSide === 'home') {
      if (hud.awayClubId === saved.id) {
        onSelectAwayClub('joga_bonito');
      }
      onSelectHomeClub(saved.id);
    } else {
      if (hud.homeClubId === saved.id) {
        onSelectHomeClub('galactico');
      }
      onSelectAwayClub(saved.id);
    }
  };

  const handleDeleteCustomClub = (clubId: ClubId) => {
    const remaining = deleteCustomClub(clubId);
    setCustomClubs(remaining);
    if (hud.homeClubId === clubId) {
      onSelectHomeClub(hud.awayClubId === 'galactico' ? 'joga_bonito' : 'galactico');
    }
    if (hud.awayClubId === clubId) {
      onSelectAwayClub(hud.homeClubId === 'joga_bonito' ? 'galactico' : 'joga_bonito');
    }
  };

  // =========================================================================
  // SCREEN 1: TITLE SCREEN & SCREEN 2: CONTROLS & SKILL GESTURES MODAL
  // =========================================================================
  if (screen === 'title') {
    return (
      <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between bg-[radial-gradient(ellipse_at_center,rgba(6,13,20,0.06)_0%,rgba(5,11,18,0.68)_100%)] px-4 py-7 sm:px-8 sm:py-9">
        {/* Top Hero Logo Emblem */}
        <div className="flex flex-col items-center pt-1 text-center select-none sm:pt-3">
          <div className="relative flex flex-col items-center">
            <span
              className="font-display text-5xl font-black italic tracking-[0.06em] sm:text-7xl"
              style={{
                background: 'linear-gradient(180deg, #ffffff 0%, #e2e8f0 52%, #94a3b8 100%)',
                WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
                filter:
                  'drop-shadow(0 4px 0 #1e293b) drop-shadow(0 10px 22px rgba(0, 0, 0, 0.85))',
              }}
            >
              STICKMAN
            </span>

            <div className="-mt-2 flex items-baseline gap-2.5 sm:-mt-3 sm:gap-3.5">
              <span
                className="font-display text-5xl font-black italic tracking-[0.04em] sm:text-7xl"
                style={{
                  background:
                    'linear-gradient(180deg, #fef08a 0%, #fbbf24 44%, #f59e0b 72%, #c2410c 100%)',
                  WebkitBackgroundClip: 'text',
                  WebkitTextFillColor: 'transparent',
                  filter:
                    'drop-shadow(0 4px 0 #78350f) drop-shadow(0 12px 26px rgba(245, 158, 11, 0.45))',
                }}
              >
                GOAL RUSH
              </span>
              <span
                className="font-display text-5xl font-black italic tracking-tight sm:text-7xl"
                style={{
                  background: 'linear-gradient(180deg, #fda4af 0%, #ef4444 45%, #991b1b 100%)',
                  WebkitBackgroundClip: 'text',
                  WebkitTextFillColor: 'transparent',
                  filter:
                    'drop-shadow(0 4px 0 #450a0a) drop-shadow(0 10px 20px rgba(220, 38, 38, 0.5))',
                }}
              >
                3D
              </span>
            </div>
          </div>
        </div>

        {/* Bottom 3-Button Glassmorphic Pill Row */}
        <div className="pointer-events-auto mx-auto flex w-full max-w-4xl flex-col items-center justify-center gap-3 pb-1 sm:flex-row sm:gap-5">
          {/* Left Pill: PENALTY MODE */}
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onStartPenaltyMode();
            }}
            className="flex h-13 w-full max-w-[260px] items-center justify-center gap-2.5 rounded-full border border-white/35 bg-[#102030]/65 px-6 text-sm font-extrabold tracking-[0.08em] text-white shadow-[0_8px_24px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.28)] transition-all hover:scale-[1.02] hover:border-cyan-300/70 hover:bg-[#142a3f]/80 sm:h-14 sm:w-[235px]"
          >
            {/* Goal Net + Ball SVG Icon */}
            <svg width="24" height="22" viewBox="0 0 28 24" aria-hidden="true" className="shrink-0">
              <path
                d="M3 20 V5 H25 V20"
                fill="none"
                stroke="#e2e8f0"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M7 5 V18 M11 5 V18 M15 5 V18 M19 5 V18 M23 5 V18 M3 10 H25 M3 15 H25"
                stroke="rgba(226,232,240,0.45)"
                strokeWidth="1"
              />
              <circle cx="14" cy="18" r="4.5" fill="#ffffff" stroke="#0f172a" strokeWidth="1.2" />
              <circle cx="14" cy="18" r="1.7" fill="#0f172a" />
            </svg>
            <span>PENALTY MODE</span>
          </button>

          {/* Center Hero Pill: PLAY MATCH */}
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onChangeScreen('clubs');
            }}
            className="flex h-16 w-full max-w-[300px] items-center justify-center gap-3 rounded-full border-2 border-[#f6d365] bg-gradient-to-b from-[#3d4d32]/82 via-[#2c3b27]/88 to-[#1c291b]/92 px-8 text-lg font-black tracking-[0.08em] text-[#fef3c7] shadow-[0_0_28px_rgba(245,158,11,0.42),0_10px_28px_rgba(0,0,0,0.55),inset_0_1px_1px_rgba(254,240,138,0.55)] transition-all hover:scale-[1.03] hover:border-[#fef08a] hover:text-white sm:h-[68px] sm:w-[305px] sm:text-xl"
          >
            {/* Golden Soccer Ball SVG Icon */}
            <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true" className="shrink-0">
              <circle cx="16" cy="16" r="13.5" fill="#fef3c7" stroke="#d97706" strokeWidth="2" />
              <polygon points="16,9.5 21.5,13.5 19.4,20 12.6,20 10.5,13.5" fill="#78350f" />
              <path
                d="M16 2.5 V9.5 M21.5 13.5 L28 11.5 M19.4 20 L23.5 26 M12.6 20 L8.5 26 M10.5 13.5 L4 11.5"
                stroke="#78350f"
                strokeWidth="1.6"
              />
            </svg>
            <span>PLAY MATCH</span>
          </button>

          {/* Right Pill: HOW TO PLAY */}
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              setShowHowToPlay(true);
            }}
            className="flex h-13 w-full max-w-[260px] items-center justify-center gap-2.5 rounded-full border border-white/35 bg-[#102030]/65 px-6 text-sm font-extrabold tracking-[0.08em] text-white shadow-[0_8px_24px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.28)] transition-all hover:scale-[1.02] hover:border-cyan-300/70 hover:bg-[#142a3f]/80 sm:h-14 sm:w-[235px]"
          >
            {/* Guide Book ? SVG Icon */}
            <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
              <rect
                x="4"
                y="3"
                width="16"
                height="18"
                rx="2.5"
                fill="rgba(226,232,240,0.9)"
                stroke="#ffffff"
                strokeWidth="1.4"
              />
              <text
                x="12"
                y="16.2"
                textAnchor="middle"
                fontSize="13"
                fontWeight="900"
                fill="#0f172a"
              >
                ?
              </text>
            </svg>
            <span>HOW TO PLAY</span>
          </button>
        </div>

        {/* SCREEN 2: CONTROLS & SKILL GESTURES MODAL */}
        {showHowToPlay && (
          <div className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-black/70 p-3 sm:p-6">
            <div className="relative flex max-h-[94vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-white/25 bg-[#0a121d]/94 p-5 shadow-[0_24px_70px_rgba(0,0,0,0.75)] sm:p-7">
              {/* Top-Right Close X */}
              <button
                type="button"
                onClick={() => setShowHowToPlay(false)}
                aria-label="Close Controls & Skill Gestures"
                className="absolute top-4 right-4 flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-white/5 text-slate-300 transition-colors hover:bg-white/15 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>

              {/* Centered Header + Golden Divider */}
              <div className="flex flex-col items-center pb-4 text-center">
                <h2 className="font-display text-2xl font-extrabold tracking-[0.06em] text-white sm:text-3xl">
                  CONTROLS &amp; SKILL GESTURES
                </h2>
                <div className="mt-2 h-[2px] w-64 bg-gradient-to-r from-transparent via-amber-400 to-transparent" />
              </div>

              {/* 2x2 Tactile Keycap Card Grid */}
              <div className="grid flex-1 grid-cols-1 gap-3.5 overflow-y-auto md:grid-cols-2">
                {/* Card 1: DRIBBLING & SKILL MOVES */}
                <div className="rounded-2xl border border-white/15 bg-[#111b28]/90 p-4 shadow-inner">
                  <div className="mb-3 font-display text-sm font-extrabold tracking-wider text-emerald-400 uppercase">
                    DRIBBLING &amp; SKILL MOVES
                  </div>
                  <div className="space-y-2.5 text-xs text-slate-200">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <KeyCap>W</KeyCap>
                      <KeyCap>A</KeyCap>
                      <KeyCap>S</KeyCap>
                      <KeyCap>D</KeyCap>
                      <span className="text-slate-400">or</span>
                      <KeyCap>Stick</KeyCap>
                      <span className="mx-1 text-slate-400">→</span>
                      <span className="font-semibold text-white">Move</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <KeyCap>Ctrl</KeyCap>
                      <span className="text-slate-400">or</span>
                      <KeyCap>Z</KeyCap>
                      <span className="text-slate-400">or</span>
                      <KeyCap>Double-Tap Stick</KeyCap>
                      <span className="mx-1 text-slate-400">→</span>
                      <span className="font-semibold text-white">Face-Up Close Control</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-slate-300">Hold</span>
                      <KeyCap>Shift</KeyCap>
                      <span className="mx-1 text-slate-400">→</span>
                      <span className="font-semibold text-white">Sprint</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-slate-300">Tap</span>
                      <KeyCap>V</KeyCap>
                      <span className="mx-1 text-slate-400">→</span>
                      <span className="font-semibold text-white">Skill Move</span>
                    </div>
                  </div>
                </div>

                {/* Card 2: PASSING & THROUGH BALLS */}
                <div className="rounded-2xl border border-white/15 bg-[#111b28]/90 p-4 shadow-inner">
                  <div className="mb-3 font-display text-sm font-extrabold tracking-wider text-sky-400 uppercase">
                    PASSING &amp; THROUGH BALLS
                  </div>
                  <div className="space-y-2.5 text-xs text-slate-200">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <KeyCap>Space</KeyCap>
                      <span className="text-slate-400">or</span>
                      <KeyCap>J</KeyCap>
                      <span className="mx-1 text-slate-400">→</span>
                      <span className="font-semibold text-white">Ground Pass</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <KeyCap>Swipe Up ↑</KeyCap>
                      <span className="text-slate-400">or</span>
                      <KeyCap>U</KeyCap>
                      <span className="mx-1 text-slate-400">→</span>
                      <span className="font-semibold text-white">Lob Cross</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <KeyCap>Swipe Down ↓</KeyCap>
                      <span className="text-slate-400">or</span>
                      <KeyCap>G</KeyCap>
                      <span className="mx-1 text-slate-400">→</span>
                      <span className="font-semibold text-white">One-Two Pass-and-Go</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <KeyCap>E</KeyCap>
                      <span className="text-slate-400">or</span>
                      <KeyCap>T</KeyCap>
                      <span className="mx-1 text-slate-400">→</span>
                      <span className="font-semibold text-white">Through Ball</span>
                    </div>
                  </div>
                </div>

                {/* Card 3: ADVANCED SHOOTING */}
                <div className="rounded-2xl border border-white/15 bg-[#111b28]/90 p-4 shadow-inner">
                  <div className="mb-3 font-display text-sm font-extrabold tracking-wider text-amber-400 uppercase">
                    ADVANCED SHOOTING
                  </div>
                  <div className="space-y-2.5 text-xs text-slate-200">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-slate-300">Hold</span>
                      <KeyCap>K</KeyCap>
                      <span className="text-slate-400">or</span>
                      <KeyCap>F</KeyCap>
                      <span className="text-slate-400">or</span>
                      <KeyCap>SHOOT</KeyCap>
                      <span className="mx-1 text-slate-400">→</span>
                      <span className="font-semibold text-white">Power Shot</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <KeyCap>Swipe Down ↓</KeyCap>
                      <span className="text-slate-400">or</span>
                      <KeyCap>I</KeyCap>
                      <span className="mx-1 text-slate-400">→</span>
                      <span className="font-semibold text-white">Finesse Curl</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <KeyCap>Swipe Up ↑</KeyCap>
                      <span className="text-slate-400">or</span>
                      <KeyCap>O</KeyCap>
                      <span className="mx-1 text-slate-400">→</span>
                      <span className="font-semibold text-white">Chip Shot</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <KeyCap>Swipe Left ←</KeyCap>
                      <span className="text-slate-400">or</span>
                      <KeyCap>B</KeyCap>
                      <span className="mx-1 text-slate-400">→</span>
                      <span className="font-semibold text-white">
                        Fake Shot <span className="text-slate-400">(stuns defenders)</span>
                      </span>
                    </div>
                  </div>
                </div>

                {/* Card 4: DEFENDING & GOALKEEPER */}
                <div className="rounded-2xl border border-white/15 bg-[#111b28]/90 p-4 shadow-inner">
                  <div className="mb-3 font-display text-sm font-extrabold tracking-wider text-rose-400 uppercase">
                    DEFENDING &amp; GOALKEEPER
                  </div>
                  <div className="space-y-2.5 text-xs text-slate-200">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-slate-300">Hold / Tap</span>
                      <KeyCap>Shift</KeyCap>
                      <span className="mx-1 text-slate-400">→</span>
                      <span className="font-semibold text-white">Auto-Press &amp; Tackle</span>
                      <KeyCap>L</KeyCap>
                      <span className="text-slate-400">→</span>
                      <span className="font-semibold text-white">Slide</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-slate-300">Hold</span>
                      <KeyCap>R</KeyCap>
                      <span className="mx-1 text-slate-400">→</span>
                      <span className="font-semibold text-white">2nd Defender Press</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <KeyCap>Swipe Down ↓</KeyCap>
                      <span className="text-slate-400">or</span>
                      <KeyCap>N</KeyCap>
                      <span className="mx-1 text-slate-400">→</span>
                      <span className="font-semibold text-white">Rush GK</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex items-center gap-1">
                        <KeyCap>Q</KeyCap>
                        <span className="text-slate-400">→</span>
                        <span className="font-semibold text-white">Switch</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <KeyCap>X</KeyCap>
                        <span className="text-slate-400">→</span>
                        <span className="font-semibold text-white">Clear</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Footer Action Buttons */}
              <div className="mt-5 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowHowToPlay(false)}
                  className="rounded-xl border border-white/25 bg-[#1b2430]/85 px-6 py-2.5 text-xs font-extrabold tracking-wider text-slate-200 transition-colors hover:border-white/40 hover:text-white"
                >
                  CLOSE
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    setShowHowToPlay(false);
                    onStartMatch();
                  }}
                  className="flex items-center gap-2 rounded-xl border border-amber-300/80 bg-gradient-to-r from-emerald-600 via-emerald-500 to-teal-500 px-6 py-2.5 text-xs font-black tracking-wider text-amber-100 shadow-[0_0_22px_rgba(16,185,129,0.45)] transition-all hover:brightness-110"
                >
                  <Play className="h-3.5 w-3.5 fill-amber-300 text-amber-300" />
                  KICK OFF NOW
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // SCREEN 3: STEP 1 OF 2 — CHOOSE HOME CLUB & OPPONENT
  // =========================================================================
  if (screen === 'clubs') {
    const inspectedClub = assignSide === 'home' ? homeClub : awayClub;

    return (
      <div className="fixed inset-0 z-20 flex flex-col justify-between bg-[#07111c]/82 p-3 sm:p-6">
        <div className="mx-auto flex h-full max-h-[94vh] w-full max-w-6xl flex-col justify-between gap-4">
          {/* Header Row */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3.5">
              <button
                type="button"
                onClick={() => onChangeScreen('title')}
                className="flex items-center gap-1.5 rounded-xl border border-white/20 bg-[#121e2b]/85 px-3.5 py-2 text-xs font-bold tracking-wider text-slate-200 transition-colors hover:border-white/40 hover:text-white"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                TITLE
              </button>
              <div>
                <div className="text-[10px] font-extrabold tracking-[0.22em] text-emerald-400 uppercase">
                  STEP 1 OF 2 · DREAM SQUADS
                </div>
                <h2 className="font-display text-2xl font-extrabold tracking-wider text-white sm:text-3xl">
                  CHOOSE HOME CLUB &amp; OPPONENT
                </h2>
              </div>
            </div>

            {/* YOUR CLUB / OPPONENT Toggle Pill */}
            <div className="flex items-center rounded-full border border-white/20 bg-[#0d1824]/90 p-1 shadow-lg">
              <button
                type="button"
                onClick={() => setAssignSide('home')}
                className={`flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-extrabold tracking-wide transition-all ${
                  assignSide === 'home'
                    ? 'bg-emerald-400 text-slate-950 shadow-[0_0_16px_rgba(52,211,153,0.45)]'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <span
                  className={`h-2.5 w-2.5 rounded-full ${
                    assignSide === 'home' ? 'bg-white' : 'bg-slate-500'
                  }`}
                />
                YOUR CLUB ({homeClub.shortCode})
              </button>
              <button
                type="button"
                onClick={() => setAssignSide('away')}
                className={`flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-extrabold tracking-wide transition-all ${
                  assignSide === 'away'
                    ? 'bg-amber-400 text-slate-950 shadow-[0_0_16px_rgba(251,191,36,0.45)]'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <span
                  className={`h-2.5 w-2.5 rounded-full ${
                    assignSide === 'away' ? 'bg-slate-950' : 'bg-slate-500'
                  }`}
                />
                OPPONENT ({awayClub.shortCode})
              </button>
            </div>
          </div>

          {/* Main Content: Left 2-Column 7-Squad Grid + Right Starting 7 Panel */}
          <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto lg:grid-cols-12">
            {/* Left 2-Column Squad Grid with Preset / Custom Tabs */}
            <div className="flex flex-col lg:col-span-8">
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 rounded-xl border border-white/14 bg-[#0d1824]/90 p-1">
                  <button
                    type="button"
                    onClick={() => setSquadTab('preset')}
                    className={`rounded-lg px-3 py-1.5 text-[11px] font-extrabold tracking-wider uppercase transition-all ${
                      squadTab === 'preset'
                        ? 'bg-emerald-400 text-slate-950 shadow-[0_0_12px_rgba(52,211,153,0.35)]'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    DREAM SQUADS ({CLUB_ORDER.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSquadTab('custom')}
                    className={`rounded-lg px-3 py-1.5 text-[11px] font-extrabold tracking-wider uppercase transition-all ${
                      squadTab === 'custom'
                        ? 'bg-cyan-400 text-slate-950 shadow-[0_0_12px_rgba(34,211,238,0.35)]'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    CUSTOM SQUADS ({customClubs.length})
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleOpenCreateBuilder}
                  className="flex items-center gap-1.5 rounded-xl border border-emerald-400/60 bg-emerald-500/18 px-3.5 py-1.5 text-[11px] font-black tracking-wider text-emerald-200 uppercase shadow-[0_0_16px_rgba(16,185,129,0.2)] transition-all hover:border-emerald-300 hover:bg-emerald-500/28 hover:text-white"
                >
                  <Plus className="h-3.5 w-3.5" />
                  CREATE CUSTOM SQUAD
                </button>
              </div>

              {squadTab === 'preset' ? (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {CLUB_ORDER.map((clubId) => {
                    const club = LEGENDARY_CLUBS[clubId];
                    const isHome = hud.homeClubId === clubId;
                    const isAway = hud.awayClubId === clubId;
                    const isFocused = assignSide === 'home' ? isHome : isAway;
                    const disabledForSameClub =
                      (assignSide === 'home' && isAway) || (assignSide === 'away' && isHome);

                    return (
                      <button
                        key={clubId}
                        type="button"
                        disabled={disabledForSameClub}
                        onClick={() => {
                          if (assignSide === 'home') onSelectHomeClub(clubId);
                          else onSelectAwayClub(clubId);
                        }}
                        className={`flex items-center justify-between gap-2.5 rounded-2xl border px-3.5 py-3 text-left transition-all ${
                          isFocused
                            ? assignSide === 'home'
                              ? 'border-emerald-400 bg-emerald-500/18 shadow-[0_0_20px_rgba(16,185,129,0.22)]'
                              : 'border-amber-400 bg-amber-500/18 shadow-[0_0_20px_rgba(245,158,11,0.22)]'
                            : disabledForSameClub
                              ? 'cursor-not-allowed border-white/10 bg-[#0d1824]/55 opacity-60'
                              : 'border-white/15 bg-[#0e1a26]/82 hover:border-white/35 hover:bg-[#142535]/90'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <ClubCrest clubId={clubId} size={46} />
                          <div className="min-w-0">
                            <div className="line-clamp-2 text-sm font-extrabold leading-tight text-white">
                              {club.name}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-300">
                              <span>{club.kitLabel}</span>
                              <span className="text-slate-500">·</span>
                              <span className="font-mono-num font-bold text-cyan-300">
                                {club.defaultFormation}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex shrink-0 flex-col items-end gap-1">
                          {isHome && (
                            <span className="rounded-md bg-emerald-400/25 px-2 py-0.5 font-mono-num text-[10px] font-extrabold tracking-wider text-emerald-300">
                              HOME
                            </span>
                          )}
                          {isAway && (
                            <span className="rounded-md bg-amber-400/25 px-2 py-0.5 font-mono-num text-[10px] font-extrabold tracking-wider text-amber-300">
                              AWAY
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : customClubs.length === 0 ? (
                <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-cyan-400/35 bg-[#0c1622]/75 px-6 py-10 text-center">
                  <div className="font-display text-lg font-extrabold tracking-wide text-white">
                    NO CUSTOM SQUADS SAVED YET
                  </div>
                  <p className="mt-1.5 max-w-md text-xs text-slate-300">
                    Draft any 7 legends + 5 subs from the 49-legend pool, compare 6-axis radar stats,
                    customize kit colors, and save your club for Home or Away matches.
                  </p>
                  <button
                    type="button"
                    onClick={handleOpenCreateBuilder}
                    className="mt-4 flex items-center gap-2 rounded-full border border-emerald-400 bg-emerald-500/25 px-5 py-2 text-xs font-black tracking-wider text-emerald-100 uppercase transition-all hover:bg-emerald-500/35"
                  >
                    <Plus className="h-4 w-4" />
                    BUILD YOUR FIRST SQUAD
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {customClubs.map((club) => {
                    const isHome = hud.homeClubId === club.id;
                    const isAway = hud.awayClubId === club.id;
                    const isFocused = assignSide === 'home' ? isHome : isAway;
                    const disabledForSameClub =
                      (assignSide === 'home' && isAway) || (assignSide === 'away' && isHome);

                    return (
                      <div
                        key={club.id}
                        className={`flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-3 transition-all ${
                          isFocused
                            ? assignSide === 'home'
                              ? 'border-emerald-400 bg-emerald-500/18 shadow-[0_0_20px_rgba(16,185,129,0.22)]'
                              : 'border-amber-400 bg-amber-500/18 shadow-[0_0_20px_rgba(245,158,11,0.22)]'
                            : disabledForSameClub
                              ? 'border-white/10 bg-[#0d1824]/55 opacity-60'
                              : 'border-white/15 bg-[#0e1a26]/82 hover:border-white/35 hover:bg-[#142535]/90'
                        }`}
                      >
                        <button
                          type="button"
                          disabled={disabledForSameClub}
                          onClick={() => {
                            if (assignSide === 'home') onSelectHomeClub(club.id);
                            else onSelectAwayClub(club.id);
                          }}
                          className="flex min-w-0 flex-1 items-center gap-3 text-left disabled:cursor-not-allowed"
                        >
                          <ClubCrest clubId={club.id} size={46} />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-sm font-extrabold leading-tight text-white">
                                {club.name}
                              </span>
                              <span className="rounded bg-cyan-400/20 px-1.5 py-0.5 font-mono-num text-[9px] font-black text-cyan-200">
                                {club.shortCode}
                              </span>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-300">
                              <span
                                className="inline-block h-2.5 w-2.5 rounded-full border border-white/40"
                                style={{ backgroundColor: club.kitColors.primaryHex }}
                              />
                              <span
                                className="inline-block h-2.5 w-2.5 rounded-full border border-white/40"
                                style={{ backgroundColor: club.kitColors.trimHex }}
                              />
                              <span className="text-slate-500">·</span>
                              <span className="font-mono-num font-bold text-cyan-300">
                                {club.defaultFormation}
                              </span>
                            </div>
                          </div>
                        </button>

                        <div className="flex shrink-0 flex-col items-end gap-1.5">
                          <div className="flex items-center gap-1">
                            {isHome && (
                              <span className="rounded-md bg-emerald-400/25 px-1.5 py-0.5 font-mono-num text-[9px] font-extrabold tracking-wider text-emerald-300">
                                HOME
                              </span>
                            )}
                            {isAway && (
                              <span className="rounded-md bg-amber-400/25 px-1.5 py-0.5 font-mono-num text-[9px] font-extrabold tracking-wider text-amber-300">
                                AWAY
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleOpenEditBuilder(club)}
                              aria-label={`Edit ${club.name}`}
                              className="flex h-6 w-6 items-center justify-center rounded-md border border-white/15 bg-white/5 text-slate-300 transition-colors hover:border-cyan-300/60 hover:bg-cyan-500/20 hover:text-white"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteCustomClub(club.id)}
                              aria-label={`Delete ${club.name}`}
                              className="flex h-6 w-6 items-center justify-center rounded-md border border-white/15 bg-white/5 text-slate-300 transition-colors hover:border-rose-400/60 hover:bg-rose-500/20 hover:text-rose-200"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right Panel: YOUR STARTING 7 + 5 BENCH */}
            <div className="flex flex-col rounded-2xl border border-white/18 bg-[#0c1622]/90 p-4 shadow-2xl lg:col-span-4">
              <div className="text-[10px] font-bold tracking-[0.18em] text-slate-400 uppercase">
                {assignSide === 'home' ? 'YOUR STARTING 7 + 5 BENCH' : 'OPPONENT STARTING 7'}
              </div>

              <div className="mt-1.5 flex items-center justify-between gap-2 border-b border-white/12 pb-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <ClubCrest clubId={inspectedClub.id} size={30} />
                  <h3 className="truncate font-display text-lg font-extrabold tracking-wide text-white">
                    {inspectedClub.name}
                  </h3>
                </div>
                <span className="shrink-0 rounded-lg border border-white/15 bg-[#142333] px-2.5 py-1 font-mono-num text-xs font-extrabold text-emerald-300">
                  {inspectedClub.defaultFormation}
                </span>
              </div>

              <p className="mt-2.5 text-xs leading-relaxed text-slate-300">
                {inspectedClub.tacticalStyle}
              </p>

              <div className="mt-3 flex-1 space-y-1.5">
                {inspectedClub.players.map((p) => (
                  <div
                    key={`${inspectedClub.id}_${p.name}`}
                    className="flex items-center justify-between rounded-xl border border-white/8 bg-[#152232]/85 px-3 py-2 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="flex h-6 w-7 shrink-0 items-center justify-center rounded-md bg-[#0a121c] font-mono-num text-xs font-extrabold text-white">
                        {p.number}
                      </span>
                      <span className="truncate font-bold text-white">{p.name}</span>
                    </div>
                    <span className="shrink-0 font-mono-num text-[11px] font-bold text-slate-400">
                      {p.positionTag}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Footer Bar: GAL vs JOG + NEXT: KITS & MATCH ▶ */}
          <div className="flex items-center justify-between border-t border-white/10 pt-2">
            <div className="flex items-center gap-2 font-display text-xl font-black tracking-wider">
              <span className="text-white">{homeClub.shortCode}</span>
              <span className="text-sm font-bold text-slate-400">vs</span>
              <span className="text-amber-400">{awayClub.shortCode}</span>
            </div>

            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                onChangeScreen('formation');
              }}
              className="flex items-center gap-2 rounded-full border-2 border-[#f6d365] bg-gradient-to-r from-[#1f5c4c] via-[#1c4b41] to-[#1a3f3a] px-7 py-3 text-sm font-black tracking-wider text-[#fef3c7] shadow-[0_0_24px_rgba(52,211,153,0.35)] transition-all hover:scale-[1.02] hover:border-[#fef08a] hover:text-white"
            >
              <span>NEXT: KITS &amp; MATCH</span>
              <ChevronRight className="h-4 w-4 text-amber-300" />
            </button>
          </div>
        </div>

        {builderOpen && (
          <CustomTeamModal
            initialClub={editingClub}
            onClose={() => {
              setBuilderOpen(false);
              setEditingClub(null);
            }}
            onSave={handleSaveCustomClub}
          />
        )}
      </div>
    );
  }

  // =========================================================================
  // SCREEN 4: STEP 2 OF 2 — TACTICS & KICKOFF
  // =========================================================================
  return (
    <div className="fixed inset-0 z-20 flex flex-col justify-between bg-[#07111c]/82 p-3 sm:p-6">
      <div className="mx-auto flex h-full max-h-[94vh] w-full max-w-6xl flex-col gap-4">
        {/* Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => onChangeScreen('clubs')}
              className="flex items-center gap-1.5 rounded-xl border border-white/20 bg-[#121e2b]/85 px-3.5 py-2 text-xs font-bold tracking-wider text-slate-200 transition-colors hover:border-white/40 hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              CLUBS
            </button>
            <div>
              <div className="text-[10px] font-extrabold tracking-[0.22em] text-emerald-400 uppercase">
                STEP 2 OF 2 · TACTICS &amp; KICKOFF
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-2">
                <ClubCrest clubId={homeClub.id} size={28} />
                <h2 className="font-display text-xl font-extrabold tracking-wide text-white sm:text-2xl">
                  {homeClub.name} <span className="text-slate-400">vs</span>{' '}
                  <span className="text-amber-400">{awayClub.shortCode}</span>
                </h2>
                <ClubCrest clubId={awayClub.id} size={26} />
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onStartMatch();
            }}
            className="flex items-center gap-2 rounded-full border-2 border-[#f6d365] bg-gradient-to-r from-[#1f5c4c] via-[#1c4b41] to-[#1a3f3a] px-7 py-2.5 text-sm font-black tracking-wider text-[#fef3c7] shadow-[0_0_24px_rgba(52,211,153,0.4)] transition-all hover:scale-[1.03] hover:border-[#fef08a] hover:text-white"
          >
            <Play className="h-4 w-4 fill-amber-300 text-amber-300" />
            KICK OFF
          </button>
        </div>

        {/* Main Grid: Left Formation Cards + Difficulty/Length | Right Animated Tactical Pitch View */}
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-5 overflow-y-auto lg:grid-cols-12">
          {/* Left Column */}
          <div className="flex flex-col justify-between gap-4 lg:col-span-7">
            <div>
              <div className="mb-2.5 flex items-center justify-between text-[11px] font-extrabold tracking-[0.16em] uppercase">
                <span className="text-slate-400">SELECT 7V7 FORMATION</span>
                <span className="font-mono-num text-emerald-300">
                  DEFAULT: {homeClub.defaultFormation}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {FORMATION_ORDER.map((id) => {
                  const def = FORMATIONS[id];
                  const active = hud.formationId === id;
                  const isClubDefault = homeClub.defaultFormation === id;

                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onSelectFormation(id)}
                      className={`flex items-center justify-between gap-2.5 rounded-2xl border px-3.5 py-2.5 text-left transition-all ${
                        active
                          ? 'border-emerald-400 bg-emerald-500/18 shadow-[0_0_18px_rgba(16,185,129,0.22)]'
                          : 'border-white/14 bg-[#0e1a26]/82 hover:border-white/32 hover:bg-[#142535]/90'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono-num text-xl font-black text-white">{id}</span>
                          {isClubDefault && (
                            <span className="rounded-md bg-emerald-400/20 px-1.5 py-0.5 text-[9px] font-extrabold tracking-wider text-emerald-300">
                              CLUB DEFAULT
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 truncate text-xs text-slate-300">
                          {def.tag.split('—')[0].trim()}
                        </p>
                      </div>

                      <MiniFormationPitch formationId={id} active={active} />
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Bottom 2 Side-by-Side Panels: DIFFICULTY & MATCH LENGTH */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-2xl border border-white/15 bg-[#0d1924]/88 p-3.5">
                <div className="mb-2.5 flex items-center gap-1.5 text-[11px] font-extrabold tracking-[0.14em] text-slate-300 uppercase">
                  <Shield className="h-3.5 w-3.5 text-amber-400" />
                  DIFFICULTY
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {DIFFICULTIES.map((diff) => {
                    const active = hud.difficulty === diff;
                    return (
                      <button
                        key={diff}
                        type="button"
                        onClick={() => onSelectDifficulty(diff)}
                        className={`rounded-xl py-2 text-xs font-extrabold transition-all ${
                          active
                            ? 'bg-amber-400 text-slate-950 shadow-[0_0_14px_rgba(251,191,36,0.35)]'
                            : 'bg-[#1a2634] text-slate-300 hover:bg-[#233345] hover:text-white'
                        }`}
                      >
                        {diff}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-2xl border border-white/15 bg-[#0d1924]/88 p-3.5">
                <div className="mb-2.5 flex items-center gap-1.5 text-[11px] font-extrabold tracking-[0.14em] text-slate-300 uppercase">
                  <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
                  MATCH LENGTH (SCALED 90&apos;)
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {DURATIONS.map((mins) => {
                    const active = hud.matchDurationMinutes === mins;
                    return (
                      <button
                        key={mins}
                        type="button"
                        onClick={() => onSelectDuration(mins)}
                        className={`rounded-xl py-2 font-mono-num text-xs font-extrabold transition-all ${
                          active
                            ? 'bg-emerald-400 text-slate-950 shadow-[0_0_14px_rgba(52,211,153,0.35)]'
                            : 'bg-[#1a2634] text-slate-300 hover:bg-[#233345] hover:text-white'
                        }`}
                      >
                        {mins}m
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: TACTICAL PITCH VIEW (Smooth CSS Position Animation on Formation Change) */}
          <div className="flex flex-col rounded-2xl border border-white/18 bg-[#0c1622]/90 p-4 shadow-2xl lg:col-span-5">
            <div className="mb-2.5 flex items-center justify-between text-[11px] font-extrabold tracking-[0.16em] uppercase">
              <span className="text-slate-300">TACTICAL PITCH VIEW</span>
              <span className="font-mono-num text-emerald-300">{hud.formationId}</span>
            </div>

            <div className="relative mx-auto aspect-[260/320] w-full max-w-[350px] flex-1 overflow-hidden rounded-xl border border-emerald-400/30 bg-[#144323] shadow-inner">
              {/* Crisp 2D Pitch Stripes & Markings SVG */}
              <svg
                viewBox="0 0 260 320"
                className="h-full w-full"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                {[0, 1, 2, 3, 4, 5].map((stripe) => (
                  <rect
                    key={stripe}
                    x={0}
                    y={stripe * (320 / 6)}
                    width={260}
                    height={320 / 6 + 0.5}
                    fill={stripe % 2 === 0 ? '#184e2a' : '#144224'}
                  />
                ))}
                {/* Outer touchline */}
                <rect
                  x={10}
                  y={10}
                  width={240}
                  height={300}
                  fill="none"
                  stroke="rgba(255,255,255,0.42)"
                  strokeWidth="1.6"
                />
                {/* Halfway line + center circle */}
                <line
                  x1={10}
                  y1={160}
                  x2={250}
                  y2={160}
                  stroke="rgba(255,255,255,0.38)"
                  strokeWidth="1.5"
                />
                <circle
                  cx={130}
                  cy={160}
                  r={34}
                  fill="none"
                  stroke="rgba(255,255,255,0.38)"
                  strokeWidth="1.5"
                />
                <circle cx={130} cy={160} r={2.2} fill="rgba(255,255,255,0.5)" />
                {/* Top Penalty Box & 6-yard box */}
                <rect
                  x={60}
                  y={10}
                  width={140}
                  height={50}
                  fill="none"
                  stroke="rgba(255,255,255,0.36)"
                  strokeWidth="1.4"
                />
                <rect
                  x={94}
                  y={10}
                  width={72}
                  height={18}
                  fill="none"
                  stroke="rgba(255,255,255,0.32)"
                  strokeWidth="1.2"
                />
                <rect
                  x={114}
                  y={3}
                  width={32}
                  height={7}
                  fill="none"
                  stroke="rgba(255,255,255,0.45)"
                  strokeWidth="1.4"
                />
                {/* Bottom Penalty Box & 6-yard box */}
                <rect
                  x={60}
                  y={260}
                  width={140}
                  height={50}
                  fill="none"
                  stroke="rgba(255,255,255,0.36)"
                  strokeWidth="1.4"
                />
                <rect
                  x={94}
                  y={292}
                  width={72}
                  height={18}
                  fill="none"
                  stroke="rgba(255,255,255,0.32)"
                  strokeWidth="1.2"
                />
              </svg>

              {/* 7 Smoothly Animated Player Nodes */}
              {activeFormation.slots.map((slot, idx) => {
                const player = mappedPlayers[idx];
                const leftPct = 50 + slot.nx * 36.5;
                const topPct = 90 - slot.nz * 76;
                const isGK = slot.role === 'GK';
                const fillHex = isGK ? '#a3e635' : homeClub.kitColors.primaryHex;
                const ringHex = isGK ? '#166534' : homeClub.kitColors.trimHex;
                const numColor =
                  isGK || homeClub.id === 'galactico' || homeClub.id === 'tiki_taka'
                    ? '#0f172a'
                    : '#ffffff';

                return (
                  <div
                    key={`slot_${idx}`}
                    style={{
                      left: `${leftPct}%`,
                      top: `${topPct}%`,
                      transform: 'translate(-50%, -50%)',
                    }}
                    className="absolute flex flex-col items-center transition-all duration-300 ease-out"
                  >
                    <div
                      style={{
                        backgroundColor: fillHex,
                        borderColor: ringHex,
                        color: numColor,
                      }}
                      className="flex h-8 w-8 items-center justify-center rounded-full border-[2.5px] font-mono-num text-xs font-black shadow-[0_3px_10px_rgba(0,0,0,0.55)]"
                    >
                      {player.number}
                    </div>
                    <span className="mt-1 whitespace-nowrap rounded bg-[#08111b]/88 px-2 py-0.5 text-[10px] font-bold text-white shadow">
                      {player.shortName}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
