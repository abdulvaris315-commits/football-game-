import { RotateCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { GameHud } from './components/GameHud';
import { MenuFlow } from './components/MenuFlow';
import { OverheadPlayerTag, type OverheadTagHandle } from './components/OverheadPlayerTag';
import { SubstitutionModal } from './components/SubstitutionModal';
import { TouchControls } from './components/TouchControls';
import { GameEngine } from './engine/GameEngine';
import { LEGENDARY_CLUBS, getClubById, getContrastingOpponentId } from './engine/TeamsData';
import type {
  ClubId,
  DifficultyLevel,
  FormationId,
  GameHudState,
  MatchDurationMinutes,
  MenuScreen,
} from './engine/types';

function detectMobilePortrait(): boolean {
  if (typeof window === 'undefined') return false;
  const isPortrait = window.innerHeight > window.innerWidth;
  if (!isPortrait) return false;
  const isCoarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  return isCoarsePointer || window.innerWidth <= 640;
}

function tryLockLandscape(): void {
  try {
    const orientation = screen.orientation as { lock?: (mode: string) => Promise<void> } | undefined;
    orientation?.lock?.('landscape')?.catch(() => {});
  } catch {
    // Browsers without orientation lock support fall back to the portrait rotation prompt
  }
}

const DEFAULT_HOME = LEGENDARY_CLUBS.galactico;
const DEFAULT_AWAY = getClubById(getContrastingOpponentId('galactico'));

const INITIAL_HUD: GameHudState = {
  matchPhase: 'prematch',
  homeClubId: DEFAULT_HOME.id,
  awayClubId: DEFAULT_AWAY.id,
  homeClubName: DEFAULT_HOME.shortCode,
  awayClubName: DEFAULT_AWAY.shortCode,
  homeFullName: DEFAULT_HOME.name,
  awayFullName: DEFAULT_AWAY.name,
  homeKitHex: DEFAULT_HOME.kitColors.primaryHex,
  awayKitHex: DEFAULT_AWAY.kitColors.primaryHex,
  formationId: DEFAULT_HOME.defaultFormation,
  awayFormationId: DEFAULT_AWAY.defaultFormation,
  difficulty: 'Pro',
  matchDurationMinutes: 3,
  broadcastMinute: 1,
  broadcastClockLabel: '00:00',
  injuryTimeMinutes: 0,
  inInjuryTime: false,
  matchHalf: 1,
  homeScore: 0,
  awayScore: 0,
  stamina: 100,
  chargePower: 0,
  chargingAction: 'none',
  cameraMode: 'TV',
  lastGoal: null,
  lastScorerName: null,
  setPieceBanner: null,
  waitingForUserSetPiece: false,
  possessionSide: null,
  isUserTeamInPossession: true,
  isInOwnHalf: false,
  activePlayerNumber: 7,
  activePlayerName: 'CR7',
  activePlayerRole: 'FWD',
  kickoffIntroRemaining: 0,
  isAutoAiActive: false,
  secondDefActive: false,
  blackoutOpacity: 0,
  varBanner: null,
  varGoalLinePct: null,
  cornerTargetZone: null,
  lockedSetPieceTeammate: null,
  aerialDuelActive: false,
  activePlayerWeakFoot: 4,
  activePlayerFoot: 'Right',
  commentaryText: null,
  speechMuted: true,
  muted: false,
  penaltyState: null,
  freeKickState: null,
  advantageTeam: null,
  offsideBanner: false,
  subsUsed: 0,
  maxSubs: 5,
  matchReport: null,
  homePitchLineup: [],
  homeBench: [...DEFAULT_HOME.bench],
  homeBenchStamina: [100, 100, 100, 100, 100],
  isUserGkHolding: false,
  gkHoldRemaining: 0,
  isUserKickoff: false,
  kickoffCountdownRemaining: 0,
  isGoalReplay: false,
  refereeCallBanner: null,
  webglError: null,
};

export default function App() {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const radarCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overheadTagRef = useRef<OverheadTagHandle | null>(null);
  const [engine, setEngine] = useState<GameEngine | null>(null);

  const [hud, setHud] = useState<GameHudState>(INITIAL_HUD);
  const [menuScreen, setMenuScreen] = useState<MenuScreen>('title');
  const [showControlsHelp, setShowControlsHelp] = useState(false);
  const [showTouchOverlay, setShowTouchOverlay] = useState(true);
  const [showSubsModal, setShowSubsModal] = useState(false);
  const [isMobilePortrait, setIsMobilePortrait] = useState<boolean>(() => detectMobilePortrait());

  useEffect(() => {
    const updateOrientation = () => {
      setIsMobilePortrait(detectMobilePortrait());
    };
    updateOrientation();
    window.addEventListener('resize', updateOrientation);
    window.addEventListener('orientationchange', updateOrientation);
    return () => {
      window.removeEventListener('resize', updateOrientation);
      window.removeEventListener('orientationchange', updateOrientation);
    };
  }, []);

  useEffect(() => {
    const container = viewportRef.current;
    if (!container) return;

    const instance = new GameEngine(
      container,
      (nextHud) => {
        setHud(nextHud);
      },
      (tagState) => {
        overheadTagRef.current?.update(tagState);
      }
    );
    setEngine(instance);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'KeyH' && !e.repeat) {
        setShowControlsHelp((prev) => !prev);
      } else if (
        !e.repeat &&
        (e.code === 'Space' || e.code === 'Enter' || e.code === 'Escape' || e.code === 'KeyJ' || e.code === 'KeyK')
      ) {
        instance.skipGoalReplay();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      instance.dispose();
      setEngine(null);
    };
  }, []);

  const isPrematch = hud.matchPhase === 'prematch';
  const isPenaltyMode = hud.matchPhase === 'penalties';

  // Bind 2D tactical radar canvas to GameEngine only during open-play match view
  useEffect(() => {
    if (!engine) return;
    engine.registerRadarCanvas(isPrematch || isPenaltyMode ? null : radarCanvasRef.current);
  }, [engine, isPrematch, isPenaltyMode]);

  const handleSelectHomeClub = (id: ClubId) => {
    engine?.setHomeClub(id);
  };

  const handleSelectAwayClub = (id: ClubId) => {
    engine?.setAwayClub(id);
  };

  const handleSelectFormation = (id: FormationId) => {
    engine?.setFormation(id);
  };

  const handleSelectDifficulty = (diff: DifficultyLevel) => {
    engine?.setDifficulty(diff);
  };

  const handleSelectDuration = (mins: MatchDurationMinutes) => {
    engine?.setMatchDuration(mins);
  };

  const handleStartMatch = () => {
    tryLockLandscape();
    setShowSubsModal(false);
    engine?.startMatch();
  };

  const handleStartPenalties = () => {
    tryLockLandscape();
    setShowSubsModal(false);
    engine?.startPenaltyShootoutDirect();
  };

  const handleOpenSubsModal = () => {
    if (hud.matchPhase === 'playing' || hud.matchPhase === 'kickoff_ready' || hud.matchPhase === 'set_piece_ready') {
      engine?.setPaused(true);
    }
    setShowSubsModal(true);
  };

  const handleCloseSubsModal = () => {
    setShowSubsModal(false);
    if (hud.matchPhase === 'paused') {
      engine?.setPaused(false);
    }
  };

  const handleOpenFormationMenu = () => {
    setShowSubsModal(false);
    setMenuScreen('formation');
    engine?.openFormationMenu();
  };

  const handleOpenClubSelect = () => {
    setShowSubsModal(false);
    setMenuScreen('clubs');
    engine?.openFormationMenu();
  };

  const handleOpenMainMenu = () => {
    setShowSubsModal(false);
    setMenuScreen('title');
    engine?.openFormationMenu();
  };

  const showTouchControls =
    !isPrematch &&
    !isPenaltyMode &&
    showTouchOverlay &&
    !showSubsModal &&
    engine !== null &&
    hud.matchPhase !== 'paused' &&
    hud.matchPhase !== 'halftime' &&
    hud.matchPhase !== 'fulltime' &&
    hud.matchPhase !== 'free_kick_pov' &&
    hud.matchPhase !== 'offside_freeze' &&
    hud.matchPhase !== 'referee_lock' &&
    hud.matchPhase !== 'goal_slowmo' &&
    hud.matchPhase !== 'celebration' &&
    hud.matchPhase !== 'goal_replay';

  return (
    <main className="relative h-[100dvh] w-[100vw] overflow-hidden bg-[#081018]">
      {/* Isolated 3D WebGL Canvas Mount (Zero Blank Screen: always fixed inset-0 z-[1]) */}
      <div id="game-canvas" ref={viewportRef} className="fixed inset-0 z-[1] h-full w-full" />

      {/* Crisp DOM-Projected Active Player Tag (hidden in prematch & unobstructed Penalty Mode) */}
      {!isPrematch && !isPenaltyMode && <OverheadPlayerTag ref={overheadTagRef} />}

      {hud.webglError && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-6">
          <div className="max-w-md rounded-2xl border border-rose-500/30 bg-slate-900 p-6 text-center">
            <h2 className="font-display text-2xl font-bold text-white">Graphics Context Interrupted</h2>
            <p className="mt-2 text-sm text-slate-300">{hud.webglError}</p>
          </div>
        </div>
      )}

      {/* 3-Stage Pre-Match UI Flow (Title -> 7 Legendary Clubs -> Formation & Tactics) */}
      {isPrematch && (
        <MenuFlow
          screen={menuScreen}
          hud={hud}
          onChangeScreen={setMenuScreen}
          onSelectHomeClub={handleSelectHomeClub}
          onSelectAwayClub={handleSelectAwayClub}
          onSelectFormation={handleSelectFormation}
          onSelectDifficulty={handleSelectDifficulty}
          onSelectDuration={handleSelectDuration}
          onStartMatch={handleStartMatch}
          onStartPenaltyMode={handleStartPenalties}
        />
      )}

      {/* Broadcast Match HUD */}
      {!isPrematch && (
        <GameHud
          hud={hud}
          radarCanvasRef={radarCanvasRef}
          showControlsHelp={showControlsHelp}
          showTouchOverlay={showTouchOverlay}
          onToggleControlsHelp={() => setShowControlsHelp((v) => !v)}
          onToggleTouchOverlay={() => setShowTouchOverlay((v) => !v)}
          onOpenSubsModal={handleOpenSubsModal}
          onCycleCamera={() => engine?.cycleCamera()}
          onResetBall={() => engine?.resetPlay()}
          onToggleMute={() => engine?.toggleMute()}
          onToggleSpeechMute={() => engine?.toggleSpeechMute()}
          onTogglePause={() => engine?.togglePause()}
          onContinueSecondHalf={() => engine?.continueSecondHalf()}
          onRestartMatch={handleStartMatch}
          onForfeitMatch={() => engine?.forfeitMatch()}
          onOpenFormationMenu={handleOpenFormationMenu}
          onPlayAgainPenalty={handleStartPenalties}
          onChangeTeams={handleOpenClubSelect}
          onMainMenu={handleOpenMainMenu}
          onFreeKickSwipeMove={(pts) => engine?.updateFreeKickSwipe(pts)}
          onFreeKickSwipeEnd={() => engine?.releaseFreeKickSwipe()}
          onPenaltySwipeMove={(pts) => engine?.updatePenaltySwipe(pts)}
          onPenaltySwipeEnd={(pts) => engine?.releasePenaltySwipe(pts)}
          onPenaltySwipeCancel={() => engine?.cancelPenaltySwipe()}
          onSkipReplay={() => engine?.skipGoalReplay()}
        />
      )}

      {/* In-Match Manual Substitution & Live Tactics Modal */}
      {!isPrematch && showSubsModal && (
        <SubstitutionModal
          homeClubName={hud.homeClubName}
          homeKitHex={hud.homeKitHex}
          formationId={hud.formationId}
          pitchLineup={hud.homePitchLineup}
          bench={hud.homeBench}
          benchStamina={hud.homeBenchStamina}
          subsUsed={hud.subsUsed}
          maxSubs={hud.maxSubs}
          onSwapPitchSlots={(a, b) => engine?.swapPitchPlayers(a, b)}
          onSubstitute={(pitchSlot, benchIdx) => engine?.substituteBenchPlayer(pitchSlot, benchIdx)}
          onChangeFormation={(id) => engine?.setFormation(id)}
          onClose={handleCloseSubsModal}
        />
      )}

      {/* Visible Dual-Context Translucent Virtual Analog Stick & Gesture Diamond */}
      {showTouchControls && (
        <TouchControls
          input={engine.input}
          isAttackContext={hud.isUserTeamInPossession}
          isInOwnHalf={hud.isInOwnHalf}
          isUserGkHolding={hud.isUserGkHolding}
          gkHoldRemaining={hud.gkHoldRemaining}
          isUserKickoff={hud.isUserKickoff}
          kickoffCountdownRemaining={hud.kickoffCountdownRemaining}
        />
      )}

      {/* Lightweight Mobile Portrait Rotation Prompt (auto-hides immediately in landscape) */}
      {isMobilePortrait && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#060d17]/95 px-6 text-center select-none">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-emerald-400/40 bg-emerald-500/12 text-emerald-300 shadow-[0_0_24px_rgba(16,185,129,0.25)]">
            <RotateCw className="h-8 w-8" />
          </div>
          <h2 className="mt-4 font-display text-2xl font-black tracking-[0.12em] text-white uppercase">
            ROTATE PHONE TO LANDSCAPE
          </h2>
          <p className="mt-1.5 max-w-xs text-xs font-medium text-slate-300">
            Hold your device horizontally for full-pitch visibility and thumb-anchored controls.
          </p>
        </div>
      )}
    </main>
  );
}
