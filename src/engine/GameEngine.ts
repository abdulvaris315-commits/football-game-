import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Ball } from './Ball';
import { CameraController } from './CameraController';
import { CelebrationDirector, type CelebrationCameraTarget } from './CelebrationDirector';
import { CommentaryManager } from './CommentaryManager';
import { DynamicAudioManager } from './DynamicAudioManager';
import { FreeKickMode, type SwipePoint } from './FreeKickMode';
import { GoalReplayRecorder, type ReplayCameraOutput } from './GoalReplayRecorder';
import { HUDManager } from './HUDManager';
import { InputManager } from './InputManager';
import { MatchClock } from './MatchClock';
import { MatchStateMachine } from './MatchStateMachine';
import { MatchStatsTracker } from './MatchStatsTracker';
import { PenaltyMode } from './PenaltyMode';
import type { PenaltySwipePoint } from './PenaltySwipeDrawer';
import { PhysicsEngine } from './PhysicsEngine';
import {
  PENALTY_SPOT_DIST,
  PITCH_HALF_L,
  SIX_YARD_DEPTH,
  Pitch,
} from './Pitch';
import { RefereeEngine } from './RefereeEngine';
import { RulesEngine, type PendingAdvantageFoul } from './RulesEngine';
import { SetPieceManager } from './SetPieceManager';
import { SoundFX } from './SoundFX';
import type { StickmanPlayer } from './StickmanPlayer';
import { TeamManager, type TeamUpdateCallbacks } from './TeamManager';
import { getClubById } from './TeamsData';
import type {
  CameraMode,
  ChargingAction,
  ClubId,
  DifficultyLevel,
  FormationId,
  GameHudState,
  GoalScoredEvent,
  MatchDurationMinutes,
  MatchReportSummary,
  OutOfBoundsEvent,
  OverheadTagState,
  TeamSide,
} from './types';
import { VARManager } from './VARManager';

const _worldMoveDir = new THREE.Vector3();
const _projOut = { x: 0, y: 0, visible: false };
const _celebCam: CelebrationCameraTarget = {
  camPos: new THREE.Vector3(),
  lookAt: new THREE.Vector3(),
  fov: 45,
};
const _penCamPos = new THREE.Vector3();
const _penCamLook = new THREE.Vector3();
const _penOverride = {
  camPos: _penCamPos,
  lookAt: _penCamLook,
  fov: 46,
};
const _fkCamPos = new THREE.Vector3();
const _fkCamLook = new THREE.Vector3();
const _fkOverride = {
  camPos: _fkCamPos,
  lookAt: _fkCamLook,
  fov: 48,
};
const _replayCam: ReplayCameraOutput = {
  camPos: new THREE.Vector3(),
  lookAt: new THREE.Vector3(),
  fov: 40,
};
const _tapRaycaster = new THREE.Raycaster();
const _tapNdc = new THREE.Vector2();
const _tapGroundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const _tapHitWorld = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

/**
 * Master Game Engine Orchestrator:
 * - Strict MatchStateMachine (Prematch, Kickoff, Playing, Set Piece, Celebration, VAR, Blackout, Halftime, Penalties, Fulltime)
 * - 90-Minute Scaled Broadcast Clock + Dynamic Injury Time
 * - 5-Second Multi-Angle Goal Celebrations & 1.8s Frustration Cutaways + 0.6s Broadcast Blackout Transitions
 * - Overhead Player Name + Stamina Arrow Tip + On-Demand Power Bar Projection
 * - Mini-VAR, Commentary, Substitutions/Tactics, Conditional Penalty Shootout & Full-Time Report
 */
export class GameEngine {
  private readonly container: HTMLElement;
  private readonly onHudUpdate: (state: GameHudState) => void;
  private readonly onOverheadUpdate: (tag: OverheadTagState) => void;

  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private pitch!: Pitch;
  private ball!: Ball;
  private teams!: TeamManager;
  private physics!: PhysicsEngine;
  private rulesEngine!: RulesEngine;
  private referee!: RefereeEngine;
  private freeKickMode!: FreeKickMode;
  private setPieceManager!: SetPieceManager;
  private cameraCtrl!: CameraController;
  private readonly allPlayers: StickmanPlayer[] = [];
  private refereeLockGkTarget: { gk: StickmanPlayer; target: THREE.Vector3 } | null = null;
  private readonly refereeMoveScratch = new THREE.Vector3();

  private readonly hudManager = new HUDManager();
  private readonly stateMachine = new MatchStateMachine();
  private readonly matchClock = new MatchClock();
  private readonly statsTracker = new MatchStatsTracker();
  private readonly celebrationDirector = new CelebrationDirector();
  private readonly replayRecorder = new GoalReplayRecorder();
  private readonly penaltyMode = new PenaltyMode();
  private readonly varManager = new VARManager();
  private readonly commentary = new CommentaryManager();
  private readonly dynamicAudio = new DynamicAudioManager();
  private resizeObserver: ResizeObserver | null = null;

  // Calmer, Smooth Broadcast Football Match Tempo (deliberate build-up & readable animations)
  private readonly gameSpeed = 0.78;

  public readonly input: InputManager;
  public readonly sound: SoundFX;

  private radarCanvas: HTMLCanvasElement | null = null;
  private isSoftwareGl = false;
  private frameId = 0;
  private lastTimeMs = 0;
  private destroyed = false;

  private homeScore = 0;
  private awayScore = 0;
  private lastGoal: GoalScoredEvent | null = null;
  private lastScorerName: string | null = null;
  private pendingGoalMeta: { evt: GoalScoredEvent; scorer: StickmanPlayer } | null = null;
  private pendingSlowmoGoal: { evt: GoalScoredEvent; scorer: StickmanPlayer } | null = null;
  private pendingOffsideEvt: OutOfBoundsEvent | null = null;
  private pendingHalfEvent: 'halftime' | 'fulltime' | null = null;
  private pendingKickoffTeam: TeamSide = 'home';
  private setPieceBanner: string | null = null;
  private matchReport: MatchReportSummary | null = null;

  // Brief power-bar flash after releasing kick & Kickoff Auto-AI idle grace
  private activeChargingAction: ChargingAction = 'none';
  private activeChargePower = 0;
  private postReleaseChargeTimer = 0;
  private postReleaseChargePower = 0;
  private postReleaseChargeLabel = 'SHOT';
  private kickoffIdleGraceTimer = 0;

  private hudEmitAccum = 0;
  private webglError: string | null = null;

  // Direct 3D Tap-to-Pass / Tap-Through state & pooled 3D ground ripple ring
  private tapRippleMesh: THREE.Mesh | null = null;
  private tapRippleMat: THREE.MeshBasicMaterial | null = null;
  private tapRippleTimer = 0;
  private readonly tapRippleDuration = 0.45;
  private tapDownPointerId: number | null = null;
  private tapDownX = 0;
  private tapDownY = 0;
  private tapDownTimeMs = 0;
  private orientationResizeTimer = 0;

  private readonly onResizeBound: () => void;
  private readonly onOrientationChangeBound: () => void;
  private readonly onCanvasPointerDownBound: (e: PointerEvent) => void;
  private readonly onCanvasPointerUpBound: (e: PointerEvent) => void;
  private readonly onContextLostBound: (e: Event) => void;
  private readonly onContextRestoredBound: () => void;

  constructor(
    container: HTMLElement,
    onHudUpdate: (state: GameHudState) => void,
    onOverheadUpdate: (tag: OverheadTagState) => void = () => {}
  ) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;
    this.onOverheadUpdate = onOverheadUpdate;
    this.input = new InputManager();
    this.sound = new SoundFX();
    this.stateMachine.setForceCleanupCallback(() => {
      this.forceHideTransitionOverlayDOM();
      if (!this.destroyed) this.emitHudState();
    });

    this.onResizeBound = this.handleResize.bind(this);
    this.onOrientationChangeBound = () => {
      this.handleResize();
      window.clearTimeout(this.orientationResizeTimer);
      this.orientationResizeTimer = window.setTimeout(() => this.handleResize(), 140);
    };
    this.onCanvasPointerDownBound = this.handleCanvasPointerDown.bind(this);
    this.onCanvasPointerUpBound = this.handleCanvasPointerUp.bind(this);
    this.onContextLostBound = (e: Event) => {
      e.preventDefault();
      this.webglError = 'WebGL rendering context lost. Waiting for GPU recovery...';
      this.emitHudState();
    };
    this.onContextRestoredBound = () => {
      this.webglError = null;
      this.emitHudState();
    };

    this.initScene();
    this.startLoop();
  }

  private initScene(): void {
    this.isSoftwareGl = detectSoftwareWebGL();
    const width = Math.max(1, this.container.clientWidth || window.innerWidth);
    const height = Math.max(1, this.container.clientHeight || window.innerHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const canvas = this.renderer.domElement;
    canvas.id = 'game-canvas';
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.addEventListener('webglcontextlost', this.onContextLostBound);
    canvas.addEventListener('webglcontextrestored', this.onContextRestoredBound);
    canvas.addEventListener('pointerdown', this.onCanvasPointerDownBound);
    canvas.addEventListener('pointerup', this.onCanvasPointerUpBound);

    this.container.innerHTML = '';
    this.container.appendChild(canvas);

    this.scene = new THREE.Scene();
    const skyHorizon = new THREE.Color(0x0c1926);
    this.scene.background = skyHorizon;
    this.scene.fog = new THREE.FogExp2(0x0c1926, 0.0042);

    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.scene.environment = pmremGenerator.fromScene(roomEnv, 0.04).texture;
    roomEnv.dispose();
    pmremGenerator.dispose();

    const maxAnisotropy = this.renderer.capabilities.getMaxAnisotropy();

    this.pitch = new Pitch(this.scene, maxAnisotropy, this.isSoftwareGl);
    this.ball = new Ball(this.scene, maxAnisotropy);
    this.ball.manageResetExternally = true;
    this.teams = new TeamManager(this.scene);
    this.allPlayers.length = 0;
    this.allPlayers.push(...this.teams.homePlayers, ...this.teams.awayPlayers);
    this.physics = new PhysicsEngine(this.scene);
    for (const p of this.allPlayers) {
      p.onTurfBurst = (x, z, dx, dz, count, speed) => {
        this.physics.emitTurfBurst(x, z, dx, dz, count, speed);
      };
    }
    this.teams.setOnControlSwitched(() => {
      this.input.clearCharge();
      this.input.clearBufferedKicks();
      this.postReleaseChargeTimer = 0;
      this.activeChargingAction = 'none';
      this.activeChargePower = 0;
    });
    this.rulesEngine = new RulesEngine(this.scene);
    this.referee = new RefereeEngine(this.scene);
    this.referee.setVisible(false);
    this.freeKickMode = new FreeKickMode(this.scene);
    this.setPieceManager = new SetPieceManager(this.scene);
    this.penaltyMode.attachToScene(this.scene);
    this.cameraCtrl = new CameraController(width / height);
    this.cameraCtrl.setPrematchOrbit(true);

    this.ball.onWoodworkHit = (pos, normal, speed) => {
      this.physics.emitSparkBurst(pos.x, pos.y, pos.z, normal.x, normal.y, normal.z, 18);
      this.cameraCtrl.triggerPowerShotEffect(Math.min(0.85, speed / 22));
      this.dynamicAudio.onWoodwork(this.sound);
    };

    // Pooled 3D glowing ground tap-ripple ring for Tap-to-Pass / Tap-Through feedback
    const rippleGeo = new THREE.RingGeometry(0.32, 0.56, 32);
    rippleGeo.rotateX(-Math.PI / 2);
    this.tapRippleMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.tapRippleMesh = new THREE.Mesh(rippleGeo, this.tapRippleMat);
    this.tapRippleMesh.position.y = 0.045;
    this.tapRippleMesh.visible = false;
    this.scene.add(this.tapRippleMesh);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.cameraCtrl.camera);
    }

    window.addEventListener('resize', this.onResizeBound);
    window.addEventListener('orientationchange', this.onOrientationChangeBound);
    window.visualViewport?.addEventListener('resize', this.onResizeBound);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(this.container);
    }
    this.emitHudState();
  }

  private spawnTapRipple(pos: THREE.Vector3, kind: 'pass' | 'through'): void {
    if (!this.tapRippleMesh || !this.tapRippleMat) return;
    this.tapRippleMat.color.setHex(kind === 'pass' ? 0x38bdf8 : 0x34d399);
    this.tapRippleMat.opacity = 0.92;
    this.tapRippleMesh.position.set(pos.x, 0.045, pos.z);
    this.tapRippleMesh.scale.setScalar(0.6);
    this.tapRippleMesh.visible = true;
    this.tapRippleTimer = this.tapRippleDuration;
  }

  private updateTapRipple(dt: number): void {
    if (this.tapRippleTimer <= 0 || !this.tapRippleMesh || !this.tapRippleMat) return;
    this.tapRippleTimer = Math.max(0, this.tapRippleTimer - dt);
    const t = 1 - this.tapRippleTimer / this.tapRippleDuration;
    this.tapRippleMesh.scale.setScalar(0.6 + t * 1.55);
    this.tapRippleMat.opacity = (1 - t) * 0.9;
    if (this.tapRippleTimer <= 0) {
      this.tapRippleMesh.visible = false;
    }
  }

  private handleCanvasPointerDown(e: PointerEvent): void {
    if (e.target !== this.renderer?.domElement) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const phase = this.stateMachine.phase;
    if (phase !== 'playing' && !(phase === 'kickoff_ready' && this.stateMachine.kickoffTeam === 'home')) {
      return;
    }
    // Strict touch priority: ignore touches inside bottom-left virtual joystick or bottom-right action pad
    if (e.pointerType === 'touch') {
      const vw = window.innerWidth || 1;
      const vh = window.innerHeight || 1;
      const inLeftStickZone = e.clientX < Math.min(200, vw * 0.28) && e.clientY > vh - 210;
      const inRightButtonsZone = e.clientX > vw - Math.min(275, vw * 0.36) && e.clientY > vh - 260;
      if (inLeftStickZone || inRightButtonsZone) {
        return;
      }
    }
    this.tapDownPointerId = e.pointerId;
    this.tapDownX = e.clientX;
    this.tapDownY = e.clientY;
    this.tapDownTimeMs = performance.now();
  }

  private handleCanvasPointerUp(e: PointerEvent): void {
    if (this.tapDownPointerId === null || e.pointerId !== this.tapDownPointerId) return;
    this.tapDownPointerId = null;

    const elapsedMs = performance.now() - this.tapDownTimeMs;
    const dragDist = Math.hypot(e.clientX - this.tapDownX, e.clientY - this.tapDownY);
    if (elapsedMs > 280 || dragDist > 16) return;

    const canvas = this.renderer?.domElement;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    _tapNdc.set(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1
    );
    _tapRaycaster.setFromCamera(_tapNdc, this.cameraCtrl.camera);
    if (!_tapRaycaster.ray.intersectPlane(_tapGroundPlane, _tapHitWorld)) return;

    const phase = this.stateMachine.phase;
    if (phase === 'kickoff_ready' && this.stateMachine.kickoffTeam === 'home') {
      let bestMate: StickmanPlayer | null = null;
      let bestDist = 3.0;
      for (const mate of this.teams.homePlayers) {
        if (mate === this.teams.activeUserPlayer || mate.role === 'GK' || mate.hasRedCard) continue;
        const d = Math.hypot(mate.position.x - _tapHitWorld.x, mate.position.z - _tapHitWorld.z);
        if (d < bestDist) {
          bestDist = d;
          bestMate = mate;
        }
      }
      if (bestMate) {
        this.sound.unlock();
        this.input.notifyUserActivity();
        this.rulesEngine.hideKickoffAimArrow();
        this.setPieceBanner = null;
        this.kickoffIdleGraceTimer = 0;
        const { passer } = this.teams.executeGuaranteedKickoffPass('home', this.ball, this.sound, bestMate);
        this.spawnTapRipple(bestMate.position, 'pass');
        this.rulesEngine.markSetPieceRestart('Kick-off', passer.id);
        this.stateMachine.startPlaying();
        this.commentary.say('Play is underway!', 2.4);
        this.emitHudState();
      }
      return;
    }

    if (phase === 'playing') {
      const tapRes = this.teams.handlePitchTap(
        _tapHitWorld,
        this.ball,
        this.sound,
        this.createTeamCallbacks()
      );
      if (tapRes) {
        this.sound.unlock();
        this.input.notifyUserActivity();
        this.spawnTapRipple(tapRes.targetPos, tapRes.kind);
      }
    }
  }

  public registerRadarCanvas(canvas: HTMLCanvasElement | null): void {
    this.radarCanvas = canvas;
    if (canvas && this.teams && this.ball) {
      this.renderRadarFrame();
    }
  }

  private renderRadarFrame(): void {
    if (!this.radarCanvas) return;
    const homeHex = getClubById(this.teams.homeClubId).kitColors.primaryHex;
    const awayHex = getClubById(this.teams.awayClubId).kitColors.primaryHex;
    this.hudManager.renderRadar(
      this.radarCanvas,
      this.teams.getRadarSnapshot(this.ball),
      homeHex,
      awayHex
    );
  }

  private startLoop(): void {
    this.lastTimeMs = performance.now();
    const tick = () => {
      if (this.destroyed) return;

      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTimeMs) / 1000));
      this.lastTimeMs = now;

      this.update(dt);
      this.renderer.render(this.scene, this.cameraCtrl.camera);

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    this.frameId = requestAnimationFrame(tick);
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
    gl.flush();
    if (!sync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const poll = () => {
      if (this.destroyed) {
        gl.deleteSync(sync);
        return;
      }
      const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private createTeamCallbacks(): TeamUpdateCallbacks {
    return {
      onResetIdleTimer: () => this.input.resetIdleTimer(),
      onPassAttempt: (player, exemptSetPiece) => {
        this.statsTracker.recordPassAttempt(player.team, player.id, player.displayName);
        const atkSquad = player.team === 'home' ? this.teams.homePlayers : this.teams.awayPlayers;
        const defSquad = player.team === 'home' ? this.teams.awayPlayers : this.teams.homePlayers;
        this.rulesEngine.recordPassSnapshot(
          player,
          atkSquad,
          defSquad,
          this.ball.position,
          this.teams.homeAttacksNorth,
          !!exemptSetPiece
        );
      },
      onPassCompletion: (player) => {
        this.statsTracker.recordPassCompletion(player.team, player.id, player.displayName);
      },
      onShotTaken: (player, onTarget) => {
        const oppGoalZ =
          player.team === 'home'
            ? this.teams.homeAttacksNorth
              ? -PITCH_HALF_L
              : PITCH_HALF_L
            : this.teams.homeAttacksNorth
              ? PITCH_HALF_L
              : -PITCH_HALF_L;
        this.statsTracker.recordShot(
          player.team,
          player.id,
          player.displayName,
          player.position,
          oppGoalZ,
          onTarget
        );
        this.dynamicAudio.onShot(this.sound, onTarget, false);
      },
      onSave: (gk) => {
        this.statsTracker.recordSave(gk.team, gk.id, gk.displayName);
        this.commentary.say(`Big save by ${gk.displayName}!`, 2.8);
        this.dynamicAudio.onSave(this.sound);
      },
      onFoul: (offender, victimPos, inBox) => {
        this.handleFoulIncident(offender, victimPos, inBox);
      },
      onPowerShot: () => {
        this.cameraCtrl.triggerPowerShotEffect(1.0);
        this.dynamicAudio.onShot(this.sound, true, true);
      },
      onConsumedBufferedKick: () => {
        this.input.consumeBufferedKick();
      },
    };
  }

  private update(dt: number): void {
    const inputState = this.input.sample(dt);
    this.commentary.update(dt);
    this.updateTapRipple(dt);

    // Track live charging state & brief post-release power bar flash (0.25s)
    this.activeChargingAction = inputState.chargingAction;
    this.activeChargePower = inputState.chargePower;
    if (inputState.chargingAction !== 'none') {
      this.postReleaseChargeTimer = 0.25;
      this.postReleaseChargePower = inputState.chargePower;
      this.postReleaseChargeLabel =
        inputState.chargingAction === 'shoot'
          ? 'SHOT'
          : inputState.chargingAction === 'through'
            ? 'THROUGH'
            : inputState.chargingAction === 'clear'
              ? 'CLEAR'
              : 'PASS';
    } else if (this.postReleaseChargeTimer > 0) {
      this.postReleaseChargeTimer = Math.max(0, this.postReleaseChargeTimer - dt);
    }

    if (inputState.pausePressed) {
      this.togglePause();
    }

    if (inputState.cameraCyclePressed) {
      this.cameraCtrl.cycleMode();
      this.emitHudState();
    }

    if (inputState.anyGameplayInputThisFrame) {
      this.sound.unlock();
    }

    const phase = this.stateMachine.phase;
    this.referee.setVisible(phase !== 'penalties' && phase !== 'prematch');

    // Failsafe Blackout Watchdog: whenever match is active (playing, kickoff_ready, set_piece_ready, etc.),
    // guarantee the blackout overlay is completely cleared (opacity 0, display: none) so it can NEVER get stuck!
    if (phase !== 'blackout') {
      if (this.stateMachine.blackoutOpacity > 0) {
        this.stateMachine.forceClearBlackout();
        this.forceHideTransitionOverlayDOM();
        this.emitHudState();
      } else {
        this.forceHideTransitionOverlayDOM();
      }
    }

    // 1. Pre-Match Orbit
    if (phase === 'prematch') {
      this.physics.hideVisuals();
      this.rulesEngine.hideVisuals();
      this.freeKickMode.hide();
      this.setPieceManager.hide();
      this.penaltyMode.hideReticle();
      this.pitch.update(dt);
      this.cameraCtrl.overrideTarget = null;
      this.cameraCtrl.update(dt, this.ball, null, this.teams.homeAttacksNorth);
      this.hideOverheadTag();
      return;
    }

    // 2. Paused / Halftime / Fulltime
    if (phase === 'paused' || phase === 'halftime' || phase === 'fulltime') {
      this.physics.hideVisuals();
      this.setPieceManager.hide();
      this.penaltyMode.hideReticle();
      this.pitch.update(dt * 0.15);
      this.cameraCtrl.update(dt, this.ball, this.teams.activeUserPlayer, this.teams.homeAttacksNorth);
      this.renderRadarFrame();
      this.hideOverheadTag();
      return;
    }

    // 3. Deterministic <= 0.4s Broadcast Blackout Transition (0 -> 1 -> 0, instant snap at midpoint)
    if (phase === 'blackout') {
      this.physics.hideVisuals();
      this.setPieceManager.hide();
      const finished = this.stateMachine.stepBlackout(dt);
      if (finished) {
        this.forceHideTransitionOverlayDOM();
      }
      this.pitch.update(dt);
      this.cameraCtrl.update(dt, this.ball, this.teams.activeUserPlayer, this.teams.homeAttacksNorth);
      this.renderRadarFrame();
      this.hideOverheadTag();
      this.emitHudState();
      return;
    }

    // 4. Mini-VAR Review (1.8s) -> flows directly (zero blackout) into Penalty or Goal Slow-Mo
    if (phase === 'var_review') {
      this.physics.hideVisuals();
      this.physics.updateParticles(dt);
      this.setPieceManager.hide();
      this.stateMachine.phaseTimer -= dt;
      this.ball.update(dt, this.pitch, this.sound, () => {});
      this.pitch.update(dt, this.ball.position);
      this.cameraCtrl.update(dt, this.ball, this.teams.activeUserPlayer, this.teams.homeAttacksNorth);
      this.renderRadarFrame();
      this.hideOverheadTag();

      if (this.stateMachine.phaseTimer <= 0.7 && this.varManager.activeBanner?.startsWith('VAR REVIEW')) {
        const decision = this.varManager.resolveBanner();
        this.commentary.say(decision, 2.8, true);
        this.emitHudState();
      }
      if (this.stateMachine.phaseTimer <= 0) {
        const outcome = this.varManager.pendingOutcome;
        this.varManager.clear();
        if (outcome === 'penalty_awarded') {
          const team = this.varManager.pendingTeam;
          const penEvt: OutOfBoundsEvent = {
            type: 'Penalty',
            awardedTo: team,
            restartPos: new THREE.Vector3(0, this.ball.radius, this.getAttackGoalSpotZ(team)),
          };
          this.setPieceBanner = `PENALTY KICK · ${team === 'home' ? 'HOME' : 'AWAY'}`;
          this.ball.velocity.set(0, 0, 0);
          this.ball.spin.set(0, 0, 0);
          this.stateMachine.startSetPieceReady(penEvt);
          this.stateMachine.phaseTimer = team === 'away' ? 0.95 : 0;
          this.teams.snapAllToSetPiece(penEvt, this.ball);
          this.cameraCtrl.snapToMatchFrame(this.ball, this.teams.activeUserPlayer, this.teams.homeAttacksNorth);
        } else if (this.pendingGoalMeta) {
          const meta = this.pendingGoalMeta;
          this.pendingGoalMeta = null;
          this.beginGoalSlowmo(meta.evt, meta.scorer);
        } else {
          this.stateMachine.startPlaying();
        }
        this.emitHudState();
      }
      return;
    }

    // 4B. Instant 1.4-Second Offside Freeze with Synchronized Laser Line -> Direct Set-Piece (Zero Blackout)
    if (phase === 'offside_freeze') {
      this.physics.hideVisuals();
      this.physics.updateParticles(dt * 0.25);
      this.setPieceManager.hide();
      this.ball.velocity.set(0, 0, 0);
      this.ball.spin.set(0, 0, 0);
      for (const p of this.allPlayers) {
        p.velocity.set(0, 0, 0);
      }
      this.rulesEngine.tickOffsideVisualsOnly(dt);
      this.pitch.update(dt * 0.2, this.ball.position);
      this.cameraCtrl.update(dt, this.ball, this.teams.activeUserPlayer, this.teams.homeAttacksNorth);
      this.renderRadarFrame();
      this.hideOverheadTag();

      this.stateMachine.phaseTimer -= dt;
      if (this.stateMachine.phaseTimer <= 0) {
        const fkEvt = this.pendingOffsideEvt;
        this.pendingOffsideEvt = null;
        this.rulesEngine.hideVisuals();
        if (fkEvt) {
          this.stateMachine.startSetPieceReady(fkEvt);
          this.stateMachine.phaseTimer = fkEvt.awardedTo === 'away' ? 0.85 : 0;
          this.teams.snapAllToSetPiece(fkEvt, this.ball);
          this.cameraCtrl.snapToMatchFrame(this.ball, this.teams.activeUserPlayer, this.teams.homeAttacksNorth);
        } else {
          this.stateMachine.startPlaying();
        }
        this.emitHudState();
      }
      return;
    }

    // 4B-2. Authoritative 1.4-Second Referee Whistle & Signal Lock (Fouls, Corners, Goal Kicks, Halftime, Fulltime)
    if (phase === 'referee_lock') {
      this.physics.hideVisuals();
      this.physics.updateParticles(dt);
      this.setPieceManager.hide();
      this.ball.update(dt * 0.65, this.pitch, this.sound, () => {});
      this.pitch.update(dt, this.ball.position);

      for (const p of this.allPlayers) {
        if (this.refereeLockGkTarget && p === this.refereeLockGkTarget.gk) {
          const tgt = this.refereeLockGkTarget.target;
          this.refereeMoveScratch.set(tgt.x - p.position.x, 0, tgt.z - p.position.z);
          const d = this.refereeMoveScratch.length();
          if (d > 0.35) {
            this.refereeMoveScratch.divideScalar(d);
            p.stepCelebrationMove(dt, this.refereeMoveScratch, 4.4);
          } else {
            this.refereeMoveScratch.set(0, 0, 0);
            p.stepCelebrationMove(dt, this.refereeMoveScratch, 0);
          }
        } else {
          this.refereeMoveScratch.set(0, 0, 0);
          p.stepCelebrationMove(dt, this.refereeMoveScratch, 0);
        }
      }

      const completed = this.referee.update(dt, this.ball.position, false);
      this.cameraCtrl.update(dt, this.ball, this.teams.activeUserPlayer, this.teams.homeAttacksNorth);
      this.renderRadarFrame();
      this.hideOverheadTag();

      if (completed) {
        this.refereeLockGkTarget = null;
        this.emitHudState();
      } else {
        this.hudEmitAccum += dt;
        if (this.hudEmitAccum >= 0.05) {
          this.hudEmitAccum = 0;
          this.emitHudState();
        }
      }
      return;
    }

    // 4C. Dramatic 0.5-Second Goal Impact Slow-Motion (0.4x) -> Personality Celebration
    if (phase === 'goal_slowmo') {
      this.physics.hideVisuals();
      this.setPieceManager.hide();
      const slowDt = dt * 0.4;
      this.ball.update(slowDt, this.pitch, this.sound, () => {});
      this.physics.updateParticles(slowDt);
      this.pitch.update(slowDt, this.ball.position);
      this.replayRecorder.record(slowDt, this.ball, this.allPlayers);
      this.cameraCtrl.update(dt, this.ball, this.teams.activeUserPlayer, this.teams.homeAttacksNorth);
      this.hideOverheadTag();

      this.stateMachine.phaseTimer -= dt;
      if (this.stateMachine.phaseTimer <= 0) {
        const meta = this.pendingSlowmoGoal;
        this.pendingSlowmoGoal = null;
        if (meta) {
          this.beginGoalCelebration(meta.evt, meta.scorer);
        } else {
          this.finishGoalSequenceToKickoff();
        }
        this.emitHudState();
      }
      return;
    }

    // 5. Personality Goal Celebration (3.4s: Knee Slide / Siuu Jump / Airplane Run) -> 6s Skippable Replay
    if (phase === 'celebration') {
      this.physics.hideVisuals();
      this.physics.updateParticles(dt);
      this.setPieceManager.hide();
      this.ball.update(dt, this.pitch, this.sound, () => {});
      this.pitch.update(dt, this.ball.position);
      const finished = this.celebrationDirector.update(dt, this.sound, _celebCam);
      this.cameraCtrl.overrideTarget = _celebCam;
      this.cameraCtrl.update(dt, this.ball, this.teams.activeUserPlayer, this.teams.homeAttacksNorth);
      this.hideOverheadTag();

      if (finished) {
        this.finishGoalSequenceToKickoff();
      }
      return;
    }

    // 5B. Skippable 6-Second Broadcast Goal Replay (0.78x) -> Direct No-Blackout Kickoff
    if (phase === 'goal_replay') {
      this.physics.hideVisuals();
      this.physics.updateParticles(dt * 0.78);
      this.setPieceManager.hide();
      this.pitch.update(dt * 0.78, this.ball.position);
      const replayDone = this.replayRecorder.updatePlayback(dt, this.ball, this.allPlayers, _replayCam);
      this.cameraCtrl.overrideTarget = _replayCam;
      this.cameraCtrl.update(dt, this.ball, null, this.teams.homeAttacksNorth);
      this.hideOverheadTag();

      if (replayDone) {
        this.finishGoalSequenceToKickoff();
      }
      return;
    }

    // 6. Penalty Shootout Mode
    if (phase === 'penalties') {
      this.physics.hideVisuals();
      this.physics.updateParticles(dt);
      this.setPieceManager.hide();
      this.ball.update(dt, this.pitch, this.sound, () => {});
      this.pitch.update(dt, this.ball.position);
      this.penaltyMode.update(
        dt,
        inputState,
        this.ball,
        this.teams.homePlayers,
        this.teams.awayPlayers,
        this.sound,
        (team, shooter, scored) => {
          if (scored) {
            this.pitch.triggerGoalFlash();
            this.cameraCtrl.triggerGoalNetPulse();
            this.sound.playGoalCelebration();
            this.dynamicAudio.onGoal(this.sound, team === 'home');
            this.commentary.say(`${shooter.displayName} buries the spot-kick!`, 2.6, true);
          } else {
            this.dynamicAudio.onSave(this.sound);
            this.commentary.say(
              team === 'home' ? 'Saved by the keeper!' : 'Crucial stop in the shootout!',
              2.6,
              true
            );
          }
        },
        this.teams.difficulty
      );

      this.dynamicAudio.update(dt, this.sound, {
        ballPos: this.ball.position,
        ballSpeed: this.ball.velocity.length(),
        homeScore: this.penaltyMode.homeScore,
        awayScore: this.penaltyMode.awayScore,
        broadcastMinute: 90,
        inInjuryTime: true,
        isPenaltyMode: true,
        isPlaying: false,
      });

      this.penaltyMode.getCameraFrame(_penCamPos, _penCamLook);
      this.cameraCtrl.overrideTarget = _penOverride;
      this.cameraCtrl.update(dt, this.ball, null, true);
      // Keep Penalty Mode 100% unobstructed (hide overhead player tag & skip hidden radar)
      this.hideOverheadTag();

      if (this.penaltyMode.phase === 'finished') {
        if (this.penaltyMode.isStandalone) {
          // Dedicated Standalone Shootout Champion summary (never triggers full-match stats screen!)
          this.hudEmitAccum += dt;
          if (this.hudEmitAccum >= 0.05) {
            this.hudEmitAccum = 0;
            this.emitHudState();
          }
          return;
        }
        this.cameraCtrl.overrideTarget = null;
        this.matchReport = this.statsTracker.buildSummary(
          this.homeScore,
          this.awayScore,
          true,
          this.penaltyMode.homeScore,
          this.penaltyMode.awayScore
        );
        this.stateMachine.startFulltime();
        this.emitHudState();
        return;
      }

      this.hudEmitAccum += dt;
      if (this.hudEmitAccum >= 0.033) {
        this.hudEmitAccum = 0;
        this.emitHudState();
      }
      return;
    }

    // 6B. Player-Height POV Swipe-Trajectory Free Kick Mode
    if (phase === 'free_kick_pov') {
      this.physics.hideVisuals();
      this.setPieceManager.hide();
      this.ball.update(dt, this.pitch, this.sound, () => {});
      this.pitch.update(dt);

      const fired = this.freeKickMode.update(dt, inputState, this.ball, this.sound);
      this.freeKickMode.getCameraFrame(_fkCamPos, _fkCamLook);
      this.cameraCtrl.overrideTarget = _fkOverride;
      this.cameraCtrl.update(dt, this.ball, this.freeKickMode.taker, this.teams.homeAttacksNorth);
      this.renderRadarFrame();
      this.hideOverheadTag();

      if (fired) {
        this.cameraCtrl.overrideTarget = null;
        this.setPieceBanner = null;
        this.rulesEngine.markSetPieceRestart('Free Kick', this.freeKickMode.taker?.id ?? null);
        this.stateMachine.startPlaying();
        this.commentary.say(`${this.freeKickMode.taker?.displayName ?? 'Taker'} curls it over the wall!`, 2.6);
        this.emitHudState();
        return;
      }

      this.hudEmitAccum += dt;
      if (this.hudEmitAccum >= 0.04) {
        this.hudEmitAccum = 0;
        this.emitHudState();
      }
      return;
    }

    // Project camera-relative movement vector
    this.cameraCtrl.overrideTarget = null;
    this.cameraCtrl.projectInputToWorld(inputState.moveX, inputState.moveZ, _worldMoveDir);
    const callbacks = this.createTeamCallbacks();

    // 7. Interactive 6.0-Second Kick-Off Window (Frozen Ready State + FC Mobile 3D Directional Aim Arrow)
    if (phase === 'kickoff_ready') {
      const KICKOFF_WINDOW_SEC = 6.0;
      this.physics.hideVisuals();
      this.setPieceManager.hide();

      if (this.stateMachine.kickoffTeam === 'home') {
        this.setPieceBanner = 'KICK-OFF · AIM & PRESS KICK OFF';
        this.kickoffIdleGraceTimer += dt;

        // Render FC Mobile 3D glowing ground directional arrow snapping onto targeted teammate
        const targetMate = this.rulesEngine.updateKickoffAimArrow(
          this.ball.position,
          _worldMoveDir,
          this.teams.activeUserPlayer,
          this.teams.homePlayers,
          dt
        );

        const { kickedOff } = this.teams.updateSetPieceWait(
          dt,
          inputState,
          _worldMoveDir,
          this.ball,
          this.sound,
          true,
          null,
          callbacks,
          undefined,
          targetMate
        );
        this.ball.update(dt, this.pitch, this.sound, () => {});
        this.pitch.update(dt);
        this.cameraCtrl.update(dt, this.ball, this.teams.activeUserPlayer, this.teams.homeAttacksNorth);
        this.renderRadarFrame();
        this.updateOverheadTag(this.teams.activeUserPlayer, inputState);

        if (kickedOff) {
          this.rulesEngine.hideKickoffAimArrow();
          this.setPieceBanner = null;
          this.kickoffIdleGraceTimer = 0;
          this.rulesEngine.markSetPieceRestart('Kick-off', this.teams.activeUserPlayer.id);
          this.stateMachine.startPlaying();
          this.commentary.say('Play is underway!', 2.4);
          this.emitHudState();
        } else if (this.kickoffIdleGraceTimer >= KICKOFF_WINDOW_SEC) {
          // Only after full 6.0s expires without user kick-off command -> clean pass to aimed teammate
          this.rulesEngine.hideKickoffAimArrow();
          this.setPieceBanner = null;
          this.kickoffIdleGraceTimer = 0;
          const { passer } = this.teams.executeGuaranteedKickoffPass('home', this.ball, this.sound, targetMate);
          this.rulesEngine.markSetPieceRestart('Kick-off', passer.id);
          this.stateMachine.startPlaying();
          this.commentary.say('Kick-off taken — play is underway!', 2.4);
          this.emitHudState();
        }
      } else {
        this.rulesEngine.hideKickoffAimArrow();
        this.setPieceBanner = `KICK-OFF · ${getClubById(this.teams.awayClubId).shortCode}`;
        this.stateMachine.phaseTimer -= dt;
        this.ball.update(dt, this.pitch, this.sound, () => {});
        this.pitch.update(dt);
        this.cameraCtrl.update(dt, this.ball, this.teams.activeUserPlayer, this.teams.homeAttacksNorth);
        this.renderRadarFrame();
        this.updateOverheadTag(this.teams.activeUserPlayer, inputState);

        if (this.stateMachine.phaseTimer <= 0) {
          this.setPieceBanner = null;
          const { passer } = this.teams.executeGuaranteedKickoffPass('away', this.ball, this.sound);
          this.rulesEngine.markSetPieceRestart('Kick-off', passer.id);
          this.stateMachine.startPlaying();
          this.emitHudState();
        }
      }

      this.hudEmitAccum += dt;
      if (this.hudEmitAccum >= 0.05) {
        this.hudEmitAccum = 0;
        this.emitHudState();
      }
      return;
    }

    // 8. Waiting for Set Piece (Throw-in / Corner / Goal Kick / Free Kick / Penalty)
    if (phase === 'set_piece_ready' && this.stateMachine.activeSetPiece) {
      const evt = this.stateMachine.activeSetPiece;
      this.physics.hideVisuals();
      this.setPieceBanner = `${evt.type.toUpperCase()} · ${evt.awardedTo === 'home' ? 'YOUR BALL' : 'OPPONENT'}`;

      if (evt.awardedTo === 'home') {
        this.setPieceManager.update(
          dt,
          evt,
          this.teams.activeUserPlayer,
          this.ball,
          _worldMoveDir,
          inputState.chargePower,
          this.teams.homeAttacksNorth,
          this.teams.homePlayers
        );

        const { kickedOff } = this.teams.updateSetPieceWait(
          dt,
          inputState,
          _worldMoveDir,
          this.ball,
          this.sound,
          false,
          evt,
          callbacks,
          this.setPieceManager.targetPoint
        );
        if (evt.type === 'Throw-in' && !kickedOff) {
          this.ball.commitVisuals();
        } else {
          this.ball.update(dt, this.pitch, this.sound, () => {});
        }
        this.pitch.update(dt);
        this.cameraCtrl.update(dt, this.ball, this.teams.activeUserPlayer, this.teams.homeAttacksNorth);
        this.renderRadarFrame();
        this.updateOverheadTag(this.teams.activeUserPlayer, inputState);

        if (kickedOff) {
          this.setPieceManager.hide();
          this.setPieceBanner = null;
          this.rulesEngine.markSetPieceRestart(evt.type, this.teams.activeUserPlayer.id);
          this.stateMachine.startPlaying();
          this.emitHudState();
        }
      } else {
        this.setPieceManager.hide();
        // Run the AI taker visibly up to the corner flag / set-piece spot & position all 13 other players
        const { takerReady } = this.teams.updateAISetPieceWait(dt, evt, this.ball, this.sound);
        if (takerReady) {
          this.stateMachine.phaseTimer -= dt;
        }
        if (evt.type === 'Throw-in') {
          this.ball.commitVisuals();
        } else {
          this.ball.update(dt, this.pitch, this.sound, () => {});
        }
        this.pitch.update(dt);
        this.cameraCtrl.update(dt, this.ball, this.teams.activeUserPlayer, this.teams.homeAttacksNorth);
        this.renderRadarFrame();
        this.updateOverheadTag(this.teams.activeUserPlayer, inputState);

        if (takerReady && this.stateMachine.phaseTimer <= 0) {
          this.setPieceBanner = null;
          const aiTaker = this.teams.executeAISetPiece(evt, this.ball, this.sound);
          this.rulesEngine.markSetPieceRestart(evt.type, aiTaker.id);
          this.stateMachine.startPlaying();
          this.emitHudState();
        }
      }

      this.hudEmitAccum += dt;
      if (this.hudEmitAccum >= 0.05) {
        this.hudEmitAccum = 0;
        this.emitHudState();
      }
      return;
    }

    // 9. Active Open Gameplay ('playing') — 120Hz Impact Engine Physics at Natural Broadcast Pace (0.78x)
    this.setPieceBanner = null;
    this.setPieceManager.hide();
    const clockEvent = this.matchClock.update(dt);
    if (clockEvent === 'entered_injury') {
      this.commentary.say(`+${this.matchClock.injuryTimeMinutes} minutes of added time!`, 3.2, true);
    } else if (clockEvent === 'halftime' || clockEvent === 'fulltime') {
      this.pendingHalfEvent = clockEvent;
    }

    // Halftime / Fulltime Mid-Shot Grace Guard: never cut off a live shot flying inside the penalty box!
    if (this.pendingHalfEvent) {
      const ballMidShotInBox =
        Math.abs(this.ball.position.z) > PITCH_HALF_L - 12.5 &&
        Math.abs(this.ball.velocity.z) > 7.5 &&
        !this.ball.isHeldByGK;
      if (!ballMidShotInBox) {
        const halfEvt = this.pendingHalfEvent;
        this.pendingHalfEvent = null;
        this.physics.hideVisuals();
        this.input.clearCharge();
        this.input.clearBufferedKicks();
        this.refereeLockGkTarget = null;

        if (halfEvt === 'halftime') {
          this.commentary.say('Halftime whistle! Time for tactical adjustments.', 3.4, true);
          this.stateMachine.startRefereeLock(1.4);
          this.referee.triggerTransition(this.sound, {
            kind: 'halftime',
            gesture: 'whistle_half',
            label: 'HALF-TIME WHISTLE',
            duration: 1.4,
            onComplete: () => {
              this.stateMachine.startHalftime();
              this.emitHudState();
            },
          });
        } else if (this.homeScore === this.awayScore) {
          this.commentary.say('All square after 90 minutes — Penalty Shootout decides it!', 3.8, true);
          this.stateMachine.startRefereeLock(1.4);
          this.referee.triggerTransition(this.sound, {
            kind: 'fulltime',
            gesture: 'whistle_full',
            label: 'FULL-TIME · PENALTIES',
            duration: 1.4,
            onComplete: () => {
              this.penaltyMode.start(this.ball, this.teams.homePlayers, this.teams.awayPlayers, false);
              this.stateMachine.startPenalties();
              this.emitHudState();
            },
          });
        } else {
          this.commentary.say('Full-time whistle! What a match!', 3.6, true);
          this.stateMachine.startRefereeLock(1.4);
          this.referee.triggerTransition(this.sound, {
            kind: 'fulltime',
            gesture: 'whistle_full',
            label: 'FULL-TIME WHISTLE',
            duration: 1.4,
            onComplete: () => {
              this.matchReport = this.statsTracker.buildSummary(this.homeScore, this.awayScore);
              this.stateMachine.startFulltime();
              this.emitHudState();
            },
          });
        }
        this.emitHudState();
        return;
      }
    }

    const simDt = dt * this.gameSpeed;

    // Refresh Aerial Landing Zone before team/aerial duel resolution
    this.physics.updateAerialLandingZone(this.ball, this.teams.homePlayers, this.teams.awayPlayers, true);

    // Update Teams, Skill Stun, Aerial Duels, Shoulder Duels & Possession Analytics
    this.teams.update(simDt, inputState, _worldMoveDir, this.ball, this.sound, callbacks, this.physics);
    const livePossSide = this.teams.getPossessionSide(this.ball);
    this.statsTracker.tickPossession(dt, livePossSide);

    // Evaluate Authoritative IFAB Laws (Law 5 Advantage pullback + Law 11 Offside detection)
    const ruleCheck = this.rulesEngine.update(
      dt,
      this.ball,
      this.teams.homePlayers,
      this.teams.awayPlayers,
      livePossSide
    );
    if (ruleCheck.offside) {
      const off = ruleCheck.offside;
      this.matchClock.addStoppageEvent(0.6);
      this.sound.playWhistle('offside');
      this.commentary.say(`OFFSIDE! ${off.offendingPlayerName} caught ahead of the line.`, 2.8, true);
      // Freeze all 14 players & ball immediately on the exact frame offside triggers
      this.ball.velocity.set(0, 0, 0);
      this.ball.spin.set(0, 0, 0);
      for (const p of this.allPlayers) {
        p.velocity.set(0, 0, 0);
      }
      // Render red offside laser line simultaneously (0ms delay) with OFFSIDE banner for 1.4s
      this.rulesEngine.showOffsideLine(off.lineZ);
      this.pendingOffsideEvt = {
        type: 'Free Kick',
        awardedTo: off.awardedTo,
        restartPos: off.spot.clone(),
      };
      this.setPieceBanner = 'OFFSIDE · INDIRECT FREE KICK';
      this.stateMachine.startOffsideFreeze(1.4);
      this.emitHudState();
      return;
    }
    if (ruleCheck.pullBackFoul) {
      this.awardStoppedPlayFoul(ruleCheck.pullBackFoul);
      return;
    }

    // Fixed 120Hz sub-stepped Ball Physics + Body-Hitbox Deflections
    this.physics.stepFixed120Hz(simDt, (subDt) => {
      this.ball.stepSingleSubStep(
        subDt,
        this.pitch,
        this.sound,
        (evt) => this.handleGoalEvent(evt),
        (oob) => this.handleOutOfBoundsEvent(oob)
      );
      this.physics.resolveBallBodyDeflections(this.ball, this.allPlayers, this.sound);
    });
    this.ball.commitVisuals();
    this.physics.updateParticles(dt);
    this.physics.updateAerialLandingZone(this.ball, this.teams.homePlayers, this.teams.awayPlayers, true);

    // Record zero-GC 30Hz replay frames while play is live
    this.replayRecorder.record(dt, this.ball, this.allPlayers);

    // Dynamic Audio Manager: variable stadium cheering driven by goal proximity, match tension, tempo & events
    this.dynamicAudio.update(dt, this.sound, {
      ballPos: this.ball.position,
      ballSpeed: this.ball.velocity.length(),
      homeScore: this.homeScore,
      awayScore: this.awayScore,
      broadcastMinute: this.matchClock.broadcastMinute,
      inInjuryTime: this.matchClock.inInjuryTime,
      isPenaltyMode: false,
      isPlaying: true,
    });

    this.referee.update(simDt, this.ball.position, true, this.ball.velocity, this.allPlayers);
    this.pitch.update(dt, this.ball.position);
    this.cameraCtrl.update(dt, this.ball, this.teams.activeUserPlayer, this.teams.homeAttacksNorth);
    this.renderRadarFrame();
    this.updateOverheadTag(this.teams.activeUserPlayer, inputState);

    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.033) {
      this.hudEmitAccum = 0;
      this.emitHudState();
    }
  }

  private getAttackGoalSpotZ(team: TeamSide): number {
    const attacksNorth = team === 'home' ? this.teams.homeAttacksNorth : !this.teams.homeAttacksNorth;
    return attacksNorth ? -(PITCH_HALF_L - PENALTY_SPOT_DIST) : PITCH_HALF_L - PENALTY_SPOT_DIST;
  }

  private handleGoalEvent(evt: GoalScoredEvent): void {
    // Law 15: A goal CANNOT be scored directly from a Throw-in without a 2nd touch!
    if (this.rulesEngine.lastRestartWasThrowIn) {
      this.rulesEngine.lastRestartWasThrowIn = false;
      this.rulesEngine.throwInTakerId = null;
      const defendingTeam: TeamSide = evt.scoringTeam === 'home' ? 'away' : 'home';
      const defGoalZ =
        defendingTeam === 'home'
          ? this.teams.homeAttacksNorth
            ? PITCH_HALF_L - SIX_YARD_DEPTH
            : -(PITCH_HALF_L - SIX_YARD_DEPTH)
          : this.teams.homeAttacksNorth
            ? -(PITCH_HALF_L - SIX_YARD_DEPTH)
            : PITCH_HALF_L - SIX_YARD_DEPTH;
      this.commentary.say('No goal! A throw-in cannot score directly — Goal Kick awarded.', 3.0, true);
      this.handleOutOfBoundsEvent({
        type: 'Goal Kick',
        awardedTo: defendingTeam,
        restartPos: new THREE.Vector3(0, this.ball.radius, defGoalZ),
      });
      return;
    }

    // Law 11: Deterministic Goal-Line Offside Verification — cancel goal if scorer was flagged offside!
    const offsideOnGoal = this.rulesEngine.checkOffsideOnGoal(
      evt.scoringTeam,
      this.ball.lastTouchPlayerId,
      this.teams.homePlayers,
      this.teams.awayPlayers
    );
    if (offsideOnGoal) {
      this.ball.goalScoredLock = false;
      this.ball.velocity.set(0, 0, 0);
      this.ball.spin.set(0, 0, 0);
      for (const p of this.allPlayers) {
        p.velocity.set(0, 0, 0);
      }
      this.matchClock.addStoppageEvent(0.8);
      this.sound.playWhistle('offside');
      this.commentary.say(`NO GOAL! ${offsideOnGoal.offendingPlayerName} caught OFFSIDE!`, 3.0, true);
      this.rulesEngine.showOffsideLine(offsideOnGoal.lineZ);
      this.pendingOffsideEvt = {
        type: 'Free Kick',
        awardedTo: offsideOnGoal.awardedTo,
        restartPos: offsideOnGoal.spot.clone(),
      };
      this.setPieceBanner = 'OFFSIDE · GOAL DISALLOWED';
      this.stateMachine.startOffsideFreeze(1.4);
      this.emitHudState();
      return;
    }

    this.rulesEngine.clearAdvantage();
    this.rulesEngine.clearOffside();
    this.statsTracker.cancelPendingPass();
    this.input.clearCharge();
    this.input.clearBufferedKicks();

    if (evt.scoringTeam === 'home') this.homeScore += 1;
    else this.awayScore += 1;

    this.matchClock.addStoppageEvent(1.4);
    this.pitch.triggerGoalFlash();
    this.cameraCtrl.triggerGoalNetPulse();
    this.sound.playGoalCelebration();
    this.dynamicAudio.onGoal(this.sound, evt.scoringTeam === 'home');

    const scorerCandidate =
      this.teams.getPlayerById(this.ball.lastTouchPlayerId) ??
      (evt.scoringTeam === 'home' ? this.teams.homePlayers[6] : this.teams.awayPlayers[6]);

    this.lastGoal = evt;
    this.lastScorerName = scorerCandidate.displayName;
    this.pendingKickoffTeam = evt.scoringTeam === 'home' ? 'away' : 'home';

    this.statsTracker.recordGoal(
      evt.scoringTeam,
      scorerCandidate.id,
      scorerCandidate.displayName,
      scorerCandidate.squadNumber,
      this.matchClock.broadcastMinute
    );

    // Go straight to compact goal impact & celebration (no routine VAR pause or slow-motion instant replay)
    this.beginGoalSlowmo(evt, scorerCandidate);
    this.emitHudState();
  }

  private beginGoalSlowmo(evt: GoalScoredEvent, scorer: StickmanPlayer): void {
    this.pendingSlowmoGoal = { evt, scorer };
    this.stateMachine.startGoalSlowmo(0.42);
    this.commentary.say(
      `GOAL! ${scorer.displayName} fires it in at ${evt.shotSpeedKmh} km/h!`,
      3.0,
      true
    );
  }

  private beginGoalCelebration(evt: GoalScoredEvent, scorer: StickmanPlayer): void {
    const scoringSquad = evt.scoringTeam === 'home' ? this.teams.homePlayers : this.teams.awayPlayers;
    const concedingSquad = evt.scoringTeam === 'home' ? this.teams.awayPlayers : this.teams.homePlayers;
    this.celebrationDirector.start(
      evt.scoringTeam,
      evt.goalId,
      scorer,
      scoringSquad,
      concedingSquad,
      this.ball.position
    );
    this.stateMachine.startCelebration(2.4);
  }

  private finishGoalSequenceToKickoff(): void {
    this.replayRecorder.stop();
    this.replayRecorder.clear();
    this.cameraCtrl.overrideTarget = null;
    this.lastGoal = null;
    this.lastScorerName = null;
    this.pendingSlowmoGoal = null;
    this.kickoffIdleGraceTimer = 0;
    this.input.clearCharge();
    this.input.clearBufferedKicks();
    this.ball.resetToCenter();
    this.teams.arrangeKickoff(this.pendingKickoffTeam, false);
    this.stateMachine.startKickoffReady(this.pendingKickoffTeam);
    this.cameraCtrl.snapToMatchFrame(this.ball, this.teams.activeUserPlayer, this.teams.homeAttacksNorth);
    this.sound.setCrowdIntensity(0.32);
    this.emitHudState();
  }

  public skipGoalReplay(): void {
    if (this.stateMachine.phase !== 'goal_replay') return;
    this.finishGoalSequenceToKickoff();
  }

  private handleOutOfBoundsEvent(oob: OutOfBoundsEvent): void {
    this.rulesEngine.clearOffside();
    this.statsTracker.cancelPendingPass();
    this.input.clearCharge();
    this.input.clearBufferedKicks();
    this.matchClock.addStoppageEvent(0.45);
    const teamTag = oob.awardedTo === 'home' ? 'YOUR BALL' : 'AWAY';
    this.setPieceBanner = `${oob.type.toUpperCase()} · ${teamTag}`;
    this.commentary.say(`${oob.type} awarded to ${oob.awardedTo === 'home' ? 'Home' : 'Away'}.`, 2.4);

    if (oob.type === 'Corner Kick' || oob.type === 'Goal Kick') {
      const lastTouchPlayer = this.teams.getPlayerById(this.ball.lastTouchPlayerId);
      if (oob.type === 'Goal Kick') {
        // Clear Miss Reaction: striker puts hands on head while defending GK jogs to 6-yard spot!
        if (lastTouchPlayer && lastTouchPlayer.team !== oob.awardedTo) {
          lastTouchPlayer.triggerReactionPose('frustrated_head', 1.45);
        }
        const defendingGk =
          oob.awardedTo === 'home' ? this.teams.homePlayers[0] : this.teams.awayPlayers[0];
        this.refereeLockGkTarget = { gk: defendingGk, target: oob.restartPos.clone() };
      } else {
        // Corner Kick: if keeper parried wide/over bar, keeper pumps fist while ref points to corner flag!
        const defendingTeam: TeamSide = oob.awardedTo === 'home' ? 'away' : 'home';
        const defendingGk =
          defendingTeam === 'home' ? this.teams.homePlayers[0] : this.teams.awayPlayers[0];
        if (lastTouchPlayer && lastTouchPlayer.id === defendingGk.id) {
          defendingGk.triggerReactionPose('gk_fist_pump', 1.35);
        }
        this.refereeLockGkTarget = null;
      }

      this.stateMachine.startRefereeLock(1.4);
      this.referee.triggerTransition(this.sound, {
        kind: 'set_piece',
        gesture: oob.type === 'Corner Kick' ? 'point_corner' : 'point_goal_kick',
        label: oob.type === 'Corner Kick' ? `CORNER KICK · ${teamTag}` : `GOAL KICK · ${teamTag}`,
        duration: 1.4,
        pointTarget: oob.restartPos,
        onComplete: () => {
          this.ball.velocity.set(0, 0, 0);
          this.ball.spin.set(0, 0, 0);
          this.stateMachine.startSetPieceReady(oob);
          this.stateMachine.phaseTimer = oob.awardedTo === 'away' ? 0.55 : 0;
          this.teams.snapAllToSetPiece(oob, this.ball);
          this.cameraCtrl.snapToMatchFrame(
            this.ball,
            this.teams.activeUserPlayer,
            this.teams.homeAttacksNorth
          );
          this.emitHudState();
        },
      });
      this.emitHudState();
      return;
    }

    // Touchline Throw-in: crisp whistle & instant deterministic snap (zero blackout)
    this.sound.playWhistle('set_piece');
    this.ball.velocity.set(0, 0, 0);
    this.ball.spin.set(0, 0, 0);
    this.stateMachine.startSetPieceReady(oob);
    this.stateMachine.phaseTimer = oob.awardedTo === 'away' ? 0.55 : 0;
    this.teams.snapAllToSetPiece(oob, this.ball);
    this.cameraCtrl.snapToMatchFrame(this.ball, this.teams.activeUserPlayer, this.teams.homeAttacksNorth);
    this.emitHudState();
  }

  private handleFoulIncident(offender: StickmanPlayer, victimPos: THREE.Vector3, inPenaltyArea: boolean): void {
    this.statsTracker.cancelPendingPass();
    const awardedTo: TeamSide = offender.team === 'home' ? 'away' : 'home';
    let card: 'Y' | 'R' | null = null;
    if (offender.hasYellowCard) {
      if (this.teams.sendOffPlayer(offender)) {
        card = 'R';
      } else {
        card = 'Y';
      }
    } else if (Math.random() < 0.72) {
      offender.hasYellowCard = true;
      card = 'Y';
    }

    this.matchClock.addStoppageEvent(1.0);
    this.dynamicAudio.onHeavyTackle(this.sound, true);
    this.statsTracker.recordFoul(
      offender.team,
      offender.id,
      offender.displayName,
      card,
      this.matchClock.broadcastMinute
    );

    // Law 5: Check Referee Advantage before stopping play!
    const possSide = this.teams.getPossessionSide(this.ball);
    if (
      this.rulesEngine.evaluateFoulAdvantage(
        offender,
        victimPos,
        inPenaltyArea,
        card,
        possSide,
        this.ball,
        this.teams.homeAttacksNorth
      )
    ) {
      this.commentary.say('Advantage played by the referee!', 2.4);
      this.emitHudState();
      return;
    }

    this.awardStoppedPlayFoul({
      offender,
      victimTeam: awardedTo,
      spot: victimPos.clone(),
      inPenaltyArea,
      card,
    });
  }

  private awardStoppedPlayFoul(foul: PendingAdvantageFoul): void {
    const awardedTo = foul.victimTeam;
    if (foul.inPenaltyArea) {
      this.sound.playWhistle('foul');
      this.varManager.startPenaltyCheck(awardedTo);
      this.stateMachine.startVarReview(1.8);
      this.commentary.say(
        `Late challenge in the box by ${foul.offender.displayName}! VAR reviewing...`,
        3.0,
        true
      );
      this.emitHudState();
      return;
    }

    const fkSpot = foul.spot.clone().setY(this.ball.radius);
    const fkEvt: OutOfBoundsEvent = {
      type: 'Free Kick',
      awardedTo,
      restartPos: fkSpot,
    };
    const cardLabel = foul.card ? ` (${foul.card === 'Y' ? 'YELLOW CARD' : 'RED CARD'})` : '';
    this.commentary.say(
      `Foul by ${foul.offender.displayName}${foul.card ? ` — ${foul.card === 'Y' ? 'Yellow Card!' : 'Sent off with a Red Card!'}` : '.'}`,
      2.8,
      true
    );

    this.input.clearCharge();
    this.input.clearBufferedKicks();
    this.ball.velocity.set(0, 0, 0);
    this.ball.spin.set(0, 0, 0);
    this.refereeLockGkTarget = null;

    // 1.4s authoritative Referee Whistle + Card/Pointing Lock before Free Kick setup!
    this.stateMachine.startRefereeLock(1.4);
    this.referee.triggerTransition(this.sound, {
      kind: 'foul',
      gesture: 'point_foul',
      label: `FOUL${cardLabel}`,
      duration: 1.4,
      pointTarget: fkSpot,
      card: foul.card,
      onComplete: () => {
        if (awardedTo === 'home' && this.freeKickMode.isInShootingRange(fkSpot, this.teams.homeAttacksNorth)) {
          this.setPieceBanner = `DIRECT FREE KICK${cardLabel}`;
          this.stateMachine.startFreeKickPov(fkEvt);
          const taker = this.teams.getFirstActiveOutfield('home', 6);
          this.teams.switchControlTo(taker);
          this.freeKickMode.start(
            fkSpot,
            taker,
            this.teams.homePlayers,
            this.teams.awayPlayers,
            this.ball,
            this.teams.homeAttacksNorth
          );
          this.emitHudState();
          return;
        }

        this.setPieceBanner = `FREE KICK${cardLabel}`;
        this.stateMachine.startSetPieceReady(fkEvt);
        this.stateMachine.phaseTimer = awardedTo === 'away' ? 0.85 : 0;
        this.teams.snapAllToSetPiece(fkEvt, this.ball);
        this.cameraCtrl.snapToMatchFrame(this.ball, this.teams.activeUserPlayer, this.teams.homeAttacksNorth);
        this.emitHudState();
      },
    });
    this.emitHudState();
  }

  public updateFreeKickSwipe(points: SwipePoint[]): void {
    if (this.stateMachine.phase !== 'free_kick_pov' || !this.freeKickMode.active) return;
    this.freeKickMode.applySwipePath(points, this.ball);
  }

  public releaseFreeKickSwipe(): void {
    if (this.stateMachine.phase !== 'free_kick_pov' || !this.freeKickMode.active) return;
    if (this.freeKickMode.releaseSwipeAndFire(this.ball, this.sound)) {
      this.cameraCtrl.overrideTarget = null;
      this.setPieceBanner = null;
      this.rulesEngine.markSetPieceRestart('Free Kick', this.freeKickMode.taker?.id ?? null);
      this.stateMachine.startPlaying();
      this.commentary.say(`${this.freeKickMode.taker?.displayName ?? 'Taker'} bends the free kick!`, 2.6);
      this.emitHudState();
    }
  }

  private updateOverheadTag(player: StickmanPlayer | null, input: { chargingAction: string; chargePower: number }): void {
    if (!player) {
      this.hideOverheadTag();
      return;
    }
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.cameraCtrl.projectWorldToScreen(
      player.position.x,
      2.34,
      player.position.z,
      w,
      h,
      _projOut
    );

    const activeCharging = input.chargingAction !== 'none';
    const showPower = activeCharging || this.postReleaseChargeTimer > 0;

    this.onOverheadUpdate({
      visible: _projOut.visible,
      screenX: _projOut.x,
      screenY: _projOut.y,
      playerName: player.displayName,
      stamina: Math.round(player.stamina),
      isCharging: showPower,
      chargePower: activeCharging ? input.chargePower : this.postReleaseChargePower,
      chargeLabel: this.postReleaseChargeLabel,
    });
  }

  private hideOverheadTag(): void {
    this.onOverheadUpdate({
      visible: false,
      screenX: -999,
      screenY: -999,
      playerName: '',
      stamina: 100,
      isCharging: false,
      chargePower: 0,
      chargeLabel: 'SHOT',
    });
  }

  // --- Public Club, Match, Substitution & Camera Controls ---

  public setHomeClub(id: ClubId): void {
    this.teams.setHomeClub(id, true);
    if (this.stateMachine.phase === 'prematch') {
      this.teams.arrangeKickoff('home', true);
    }
    this.emitHudState();
  }

  public setAwayClub(id: ClubId): void {
    this.teams.setAwayClub(id);
    if (this.stateMachine.phase === 'prematch') {
      this.teams.arrangeKickoff('home', true);
    }
    this.emitHudState();
  }

  public setFormation(id: FormationId): void {
    this.teams.setFormation(id);
    if (this.stateMachine.phase === 'prematch') {
      this.teams.arrangeKickoff('home', true);
    }
    this.emitHudState();
  }

  public swapPitchPlayers(slotA: number, slotB: number): void {
    this.teams.swapPitchSlots(slotA, slotB);
    this.emitHudState();
  }

  public substituteBenchPlayer(pitchSlotIndex: number, benchIndex: number): void {
    if (!this.rulesEngine.canSubstitute('home')) return;
    if (this.teams.substituteBenchPlayer(pitchSlotIndex, benchIndex)) {
      this.rulesEngine.recordSubstitution('home');
      this.matchClock.addStoppageEvent(0.4);
      const player = this.teams.homePlayers[pitchSlotIndex];
      this.commentary.say(
        `Substitution! ${player.displayName} enters at ${Math.round(player.stamina)}% stamina (${this.rulesEngine.homeSubsUsed}/${this.rulesEngine.maxSubs}).`,
        2.6
      );
      this.emitHudState();
    }
  }

  public setDifficulty(diff: DifficultyLevel): void {
    this.teams.setDifficulty(diff);
    this.emitHudState();
  }

  public setMatchDuration(mins: MatchDurationMinutes): void {
    this.matchClock.matchDurationMinutes = mins;
    this.emitHudState();
  }

  public startMatch(): void {
    this.sound.unlock();
    this.dynamicAudio.reset();
    this.sound.setCrowdIntensity(0.28);
    this.homeScore = 0;
    this.awayScore = 0;
    this.lastGoal = null;
    this.lastScorerName = null;
    this.pendingGoalMeta = null;
    this.pendingSlowmoGoal = null;
    this.pendingHalfEvent = null;
    this.setPieceBanner = null;
    this.matchReport = null;
    this.penaltyMode.active = false;
    this.penaltyMode.hideReticle();
    this.varManager.clear();
    this.celebrationDirector.stop();
    this.replayRecorder.clear();
    this.matchClock.reset();
    this.statsTracker.reset();
    this.teams.resetMatchStats();
    this.teams.setHalfSide(true);
    this.ball.homeAttacksNorth = true;
    this.ball.resetToCenter();
    this.physics.resetAccumulator();
    this.physics.hideVisuals();
    this.rulesEngine.resetMatch();
    this.referee.cancel();
    this.refereeLockGkTarget = null;
    this.freeKickMode.hide();
    this.setPieceManager.hide();
    this.kickoffIdleGraceTimer = 0;
    this.input.clearCharge();
    this.input.clearBufferedKicks();
    this.teams.arrangeKickoff('home', true);
    this.stateMachine.startKickoffReady('home');
    this.input.resetIdleTimer();
    this.cameraCtrl.overrideTarget = null;
    this.cameraCtrl.setPrematchOrbit(false);
    this.cameraCtrl.snapToMatchFrame(this.ball, this.teams.activeUserPlayer, true);
    this.commentary.say(
      `Welcome! ${getClubById(this.teams.homeClubId).name} vs ${getClubById(this.teams.awayClubId).name}!`,
      3.5,
      true
    );
    this.emitHudState();
  }

  public startPenaltyShootoutDirect(): void {
    this.sound.unlock();
    this.dynamicAudio.reset();
    this.homeScore = 0;
    this.awayScore = 0;
    this.lastGoal = null;
    this.matchReport = null;
    this.varManager.clear();
    this.referee.cancel();
    this.refereeLockGkTarget = null;
    this.celebrationDirector.stop();
    this.teams.setHalfSide(true);
    this.ball.homeAttacksNorth = true;
    this.cameraCtrl.setPrematchOrbit(false);
    this.penaltyMode.start(this.ball, this.teams.homePlayers, this.teams.awayPlayers, true);
    this.stateMachine.startPenalties();
    this.hideOverheadTag();
    this.commentary.say('Penalty Shootout! Swipe toward goal to strike!', 3.2, true);
    this.emitHudState();
  }

  public updatePenaltySwipe(points: PenaltySwipePoint[]): void {
    if (this.stateMachine.phase !== 'penalties') return;
    this.penaltyMode.updateUserSwipe(points, this.cameraCtrl.camera);
  }

  public releasePenaltySwipe(points: PenaltySwipePoint[]): void {
    if (this.stateMachine.phase !== 'penalties') return;
    this.penaltyMode.releaseUserSwipe(
      points,
      this.cameraCtrl.camera,
      this.teams.homePlayers,
      this.teams.awayPlayers
    );
    this.emitHudState();
  }

  public cancelPenaltySwipe(): void {
    this.penaltyMode.cancelUserSwipe();
  }

  public continueSecondHalf(): void {
    this.sound.unlock();
    this.lastGoal = null;
    this.pendingOffsideEvt = null;
    this.pendingHalfEvent = null;
    this.setPieceBanner = null;
    this.referee.cancel();
    this.refereeLockGkTarget = null;
    this.replayRecorder.clear();
    this.input.clearCharge();
    this.input.clearBufferedKicks();
    this.matchClock.startSecondHalf();
    this.teams.setHalfSide(false);
    this.ball.homeAttacksNorth = false;
    // ZERO BLACKOUT on 2nd-Half Start: crisp direct switch of ends keeping stadium 100% visible
    this.ball.resetToCenter();
    this.teams.arrangeKickoff('away', false);
    this.stateMachine.startKickoffReady('away');
    this.cameraCtrl.overrideTarget = null;
    this.cameraCtrl.snapToMatchFrame(this.ball, this.teams.activeUserPlayer, false);
    this.input.resetIdleTimer();
    this.emitHudState();
  }

  public togglePause(): void {
    if (this.stateMachine.togglePause()) {
      this.input.resetIdleTimer();
      this.emitHudState();
    }
  }

  public setPaused(paused: boolean): void {
    if (paused && this.stateMachine.phase !== 'paused') {
      this.stateMachine.togglePause();
      this.emitHudState();
    } else if (!paused && this.stateMachine.phase === 'paused') {
      this.stateMachine.togglePause();
      this.input.resetIdleTimer();
      this.emitHudState();
    }
  }

  public forfeitMatch(): void {
    this.sound.unlock();
    this.physics.hideVisuals();
    this.rulesEngine.hideVisuals();
    this.rulesEngine.hideKickoffAimArrow();
    this.setPieceManager.hide();
    this.freeKickMode.hide();
    this.varManager.clear();
    this.referee.cancel();
    this.refereeLockGkTarget = null;
    this.celebrationDirector.stop();
    this.replayRecorder.clear();
    this.pendingGoalMeta = null;
    this.pendingSlowmoGoal = null;
    this.pendingOffsideEvt = null;
    this.pendingHalfEvent = null;
    this.setPieceBanner = null;
    this.kickoffIdleGraceTimer = 0;
    this.input.clearCharge();
    this.input.clearBufferedKicks();
    this.penaltyMode.active = false;
    this.penaltyMode.hideReticle();
    this.cameraCtrl.overrideTarget = null;

    // Award official 3-goal forfeit victory to opponent and open Full-Time Match Report
    this.awayScore = Math.max(this.awayScore, this.homeScore + 3);
    this.sound.playWhistle('fulltime');
    this.matchReport = this.statsTracker.buildSummary(this.homeScore, this.awayScore, false, 0, 0);
    this.stateMachine.startFulltime();
    this.hideOverheadTag();
    this.commentary.say(
      `Match forfeited — ${getClubById(this.teams.awayClubId).name} awarded the victory.`,
      3.5,
      true
    );
    this.emitHudState();
  }

  public openFormationMenu(): void {
    this.stateMachine.setPrematch();
    this.lastGoal = null;
    this.lastScorerName = null;
    this.setPieceBanner = null;
    this.matchReport = null;
    this.penaltyMode.active = false;
    this.penaltyMode.hideReticle();
    this.varManager.clear();
    this.referee.cancel();
    this.refereeLockGkTarget = null;
    this.celebrationDirector.stop();
    this.replayRecorder.clear();
    this.pendingSlowmoGoal = null;
    this.pendingHalfEvent = null;
    this.dynamicAudio.reset();
    this.sound.setCrowdIntensity(0.1);
    this.matchClock.reset();
    this.rulesEngine.resetMatch();
    this.freeKickMode.hide();
    this.teams.setHalfSide(true);
    this.ball.homeAttacksNorth = true;
    this.ball.resetToCenter();
    this.teams.arrangeKickoff('home', true);
    this.cameraCtrl.overrideTarget = null;
    this.cameraCtrl.setPrematchOrbit(true);
    this.hideOverheadTag();
    this.emitHudState();
  }

  public setCameraMode(mode: CameraMode): void {
    this.cameraCtrl.setMode(mode);
    this.emitHudState();
  }

  public cycleCamera(): void {
    this.cameraCtrl.cycleMode();
    this.emitHudState();
  }

  public resetPlay(): void {
    this.setPieceBanner = null;
    this.lastGoal = null;
    this.pendingSlowmoGoal = null;
    this.pendingHalfEvent = null;
    this.referee.cancel();
    this.refereeLockGkTarget = null;
    this.replayRecorder.clear();
    this.input.clearCharge();
    this.input.clearBufferedKicks();
    this.ball.resetToCenter();
    this.teams.arrangeKickoff('home', false);
    this.stateMachine.startKickoffReady('home');
    this.cameraCtrl.overrideTarget = null;
    this.cameraCtrl.snapToMatchFrame(this.ball, this.teams.activeUserPlayer, this.teams.homeAttacksNorth);
    this.input.resetIdleTimer();
    this.emitHudState();
  }

  public toggleMute(): void {
    this.sound.muted = !this.sound.muted;
    this.sound.setCrowdIntensity(this.sound.muted ? 0 : 0.32);
    this.emitHudState();
  }

  public toggleSpeechMute(): void {
    this.commentary.speechMuted = !this.commentary.speechMuted;
    this.emitHudState();
  }

  private emitHudState(): void {
    const active = this.teams.activeUserPlayer;
    const homeClub = getClubById(this.teams.homeClubId);
    const awayClub = getClubById(this.teams.awayClubId);
    const possSide = this.teams.getPossessionSide(this.ball);
    const isUserTeamInPossession =
      this.stateMachine.phase === 'kickoff_ready'
        ? this.stateMachine.kickoffTeam === 'home'
        : this.stateMachine.phase === 'set_piece_ready'
          ? this.stateMachine.activeSetPiece?.awardedTo === 'home'
          : possSide === 'home' || active.hasBallPossession;

    const isInOwnHalf = this.teams.homeAttacksNorth
      ? active.position.z > 2.0
      : active.position.z < -2.0;

    const isUserKickoff =
      this.stateMachine.phase === 'kickoff_ready' && this.stateMachine.kickoffTeam === 'home';
    const kickoffCountdownRemaining = isUserKickoff
      ? Math.max(0, 6.0 - this.kickoffIdleGraceTimer)
      : 0;

    const waitingForUserSetPiece =
      isUserKickoff ||
      (this.stateMachine.phase === 'set_piece_ready' &&
        this.stateMachine.activeSetPiece?.awardedTo === 'home');

    this.onHudUpdate({
      matchPhase: this.stateMachine.phase,
      homeClubId: this.teams.homeClubId,
      awayClubId: this.teams.awayClubId,
      homeClubName: homeClub.shortCode,
      awayClubName: awayClub.shortCode,
      homeFullName: homeClub.name,
      awayFullName: awayClub.name,
      homeKitHex: homeClub.kitColors.primaryHex,
      awayKitHex: awayClub.kitColors.primaryHex,
      formationId: this.teams.formationId,
      awayFormationId: awayClub.defaultFormation,
      difficulty: this.teams.difficulty,
      matchDurationMinutes: this.matchClock.matchDurationMinutes,
      broadcastMinute: this.matchClock.broadcastMinute,
      broadcastClockLabel: this.matchClock.formattedClockLabel,
      injuryTimeMinutes: this.matchClock.injuryTimeMinutes,
      inInjuryTime: this.matchClock.inInjuryTime,
      matchHalf: this.matchClock.matchHalf,
      homeScore: this.homeScore,
      awayScore: this.awayScore,
      stamina: Math.round(active.stamina),
      chargePower:
        this.activeChargingAction !== 'none'
          ? this.activeChargePower
          : this.postReleaseChargeTimer > 0
            ? this.postReleaseChargePower
            : active.shotPower,
      chargingAction:
        this.activeChargingAction !== 'none'
          ? this.activeChargingAction
          : active.isChargingShot
            ? 'shoot'
            : 'none',
      cameraMode: this.cameraCtrl.mode,
      lastGoal: this.lastGoal,
      lastScorerName: this.lastScorerName,
      setPieceBanner: this.setPieceBanner,
      waitingForUserSetPiece,
      possessionSide: possSide,
      isUserTeamInPossession,
      isInOwnHalf,
      activePlayerNumber: active.squadNumber,
      activePlayerName: active.displayName,
      activePlayerRole: active.role,
      kickoffIntroRemaining: this.teams.kickoffAutoTimer,
      isAutoAiActive: this.teams.isAutoAiActive,
      secondDefActive: this.teams.secondDefPlayer !== null,
      blackoutOpacity: this.stateMachine.blackoutOpacity,
      varBanner: this.varManager.activeBanner,
      varGoalLinePct: this.varManager.goalLinePct,
      cornerTargetZone: this.setPieceManager?.activeCornerZone ?? null,
      lockedSetPieceTeammate: this.setPieceManager?.lockedTeammateName ?? null,
      aerialDuelActive: this.physics?.aerialContest.active ?? false,
      activePlayerWeakFoot: active.impactStats.weakFoot,
      activePlayerFoot: active.impactStats.dominantFoot,
      commentaryText: this.commentary.currentLine,
      speechMuted: this.commentary.speechMuted,
      muted: this.sound.muted,
      penaltyState: this.penaltyMode.active ? this.penaltyMode.getSummary() : null,
      freeKickState: this.freeKickMode.active ? this.freeKickMode.getSummary() : null,
      advantageTeam: this.rulesEngine?.advantageTeam ?? null,
      offsideBanner: (this.rulesEngine?.offsideBannerTimer ?? 0) > 0,
      subsUsed: this.rulesEngine?.homeSubsUsed ?? 0,
      maxSubs: this.rulesEngine?.maxSubs ?? 5,
      matchReport: this.matchReport,
      homePitchLineup: this.teams.getHomePitchSummary(),
      homeBench: [...this.teams.homeBenchSpecs],
      homeBenchStamina: this.teams.homeBenchStamina.map((s) => Math.round(s)),
      isUserGkHolding:
        this.teams.homeGK.isHoldingBall &&
        !this.teams.isAutoAiActive &&
        this.stateMachine.phase === 'playing',
      gkHoldRemaining: this.teams.homeGK.holdTimeRemaining,
      isUserKickoff,
      kickoffCountdownRemaining,
      isGoalReplay: this.stateMachine.phase === 'goal_replay',
      refereeCallBanner: this.referee?.activeLabel ?? null,
      webglError: this.webglError,
    });
  }

  private handleResize(): void {
    if (this.destroyed) return;
    const width = Math.max(1, this.container.clientWidth || window.innerWidth);
    const height = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.cameraCtrl.resize(width / height);
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
  }

  private forceHideTransitionOverlayDOM(): void {
    const el = document.getElementById('transition-overlay');
    if (el) {
      el.style.opacity = '0';
      el.style.display = 'none';
      el.style.pointerEvents = 'none';
    }
  }

  public dispose(): void {
    this.destroyed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    window.clearTimeout(this.orientationResizeTimer);
    window.removeEventListener('resize', this.onResizeBound);
    window.removeEventListener('orientationchange', this.onOrientationChangeBound);
    window.visualViewport?.removeEventListener('resize', this.onResizeBound);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;

    const canvas = this.renderer?.domElement;
    if (canvas) {
      canvas.removeEventListener('webglcontextlost', this.onContextLostBound);
      canvas.removeEventListener('webglcontextrestored', this.onContextRestoredBound);
      canvas.removeEventListener('pointerdown', this.onCanvasPointerDownBound);
      canvas.removeEventListener('pointerup', this.onCanvasPointerUpBound);
    }

    if (this.tapRippleMesh) {
      this.scene?.remove(this.tapRippleMesh);
      this.tapRippleMesh.geometry.dispose();
      this.tapRippleMesh = null;
    }
    if (this.tapRippleMat) {
      this.tapRippleMat.dispose();
      this.tapRippleMat = null;
    }

    this.stateMachine.dispose();
    this.commentary.dispose();
    this.input.dispose();
    this.sound.dispose();
    this.physics?.dispose();
    this.rulesEngine?.dispose();
    this.referee?.dispose();
    this.freeKickMode?.dispose();
    this.setPieceManager?.dispose();
    this.penaltyMode.dispose();
    this.pitch.dispose();
    this.ball.dispose();
    this.teams.dispose();
    this.renderer.dispose();
  }
}
