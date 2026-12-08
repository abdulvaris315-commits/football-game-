import * as THREE from 'three';
import type { Ball } from './Ball';
import { HumanoidPlayerMesh } from './HumanoidPlayerMesh';
import { PassingSystem } from './PassingSystem';
import { PENALTY_BOX_DEPTH, PENALTY_BOX_HALF_W, PITCH_HALF_L, PITCH_HALF_W, REGULATION_PITCH } from './Pitch';
import { ShootingSystem } from './ShootingSystem';
import { SkillMoveController, type SkillCarrierContext } from './SkillMoveController';
import type { SoundFX } from './SoundFX';
import { resolveImpactStats } from './TeamsData';
import type {
  ClubDefinition,
  ClubPlayerSpec,
  HairstyleId,
  ImpactStats,
  InputState,
  PassKind,
  PlayerAttributes,
  PlayerPoseMode,
  PlayerRole,
  SetPieceType,
  ShotKind,
  SkillKind,
  TeamSide,
  ThroughKind,
} from './types';

function wrapAngleRad(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

interface PendingKickState {
  timer: number;
  duration: number;
  targetYaw: number;
  action: 'pass' | 'through' | 'shoot';
  passKind?: PassKind;
  throughKind?: ThroughKind;
  shootKind?: ShotKind;
  power: number;
  aimDir: THREE.Vector3;
  steerRight: number;
  isAerial: boolean;
}

// Pre-allocated scratch vectors (zero GC in update loop)
const _toBall = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _kickVel = new THREE.Vector3();
const _kickSpin = new THREE.Vector3();
const _ringChargeColor = new THREE.Color(0xef4444);
const _leftHandWorld = new THREE.Vector3();
const _rightHandWorld = new THREE.Vector3();

export interface StickmanOptions {
  id?: string;
  team?: TeamSide;
  role?: PlayerRole;
  slotIndex?: number;
  squadNumber?: number;
  displayName?: string;
  fullName?: string;
  hairstyle?: HairstyleId;
  hairColor?: number;
  primaryColor?: number;
  shortsColor?: number;
  trimColor?: number;
  bootColor?: number;
  gloveColor?: number;
  attributes?: PlayerAttributes;
  isControlled?: boolean;
  startPosition?: THREE.Vector3;
  facingYaw?: number;
}

export interface PlayerStepResult {
  passedDirection: THREE.Vector3 | null;
  passReceiver: StickmanPlayer | null;
  passAttempted: boolean;
  shotTaken: boolean;
  shotOnTarget: boolean;
  isPowerShot?: boolean;
  consumedBufferedKick?: boolean;
  fakeShotTriggered: boolean;
  skillMoveTriggered: boolean;
  clearedBall: boolean;
  tackleAttempted: boolean;
  standingTackleFouledVictim?: StickmanPlayer;
}

const DEFAULT_ATTRS: PlayerAttributes = {
  pace: 1,
  shooting: 1,
  passing: 1,
  defending: 1,
  dribbling: 1,
};

const DEFAULT_IMPACT_STATS: ImpactStats = {
  sprintSpeed: 82,
  acceleration: 82,
  dribbling: 82,
  ballControl: 82,
  curve: 80,
  crossing: 80,
  finishing: 80,
  weakFoot: 3,
  dominantFoot: 'Right',
  standTackle: 78,
  strength: 78,
  balance: 80,
  jumping: 80,
  headingAccuracy: 78,
  reflexes: 78,
  handling: 78,
  kicking: 80,
  agility: 82,
  awareness: 80,
  heightMeters: 1.82,
  longThrow: false,
};

/**
 * Articulated Matte-Black 3D Stickman Player (~1.85m tall) with:
 * - Sleek matte charcoal-black body (#111111, roughness 0.65)
 * - Fitted team jersey, collar trim, short sleeves, athletic shorts & boots
 * - Expressive pure-white stylized oval eyes only (no nose/mouth)
 * - 5 procedural hairstyles (fade, mohawk, curtain, topknot, afro)
 * - Hierarchical 3-layer ball tracking (Head -> Torso Twist -> Pelvis/Root Pivot + Foot Shuffle)
 * - Alternating-foot impulse dribbling (never magnet-glued), leading passes, and pitched/curled shots
 */
export class StickmanPlayer {
  public readonly id: string;
  public readonly team: TeamSide;
  public role: PlayerRole;
  public positionTag = '';
  public readonly slotIndex: number;
  public squadNumber: number;
  public displayName: string;
  public fullName: string;
  public attributes: PlayerAttributes;
  public impactStats: ImpactStats = { ...DEFAULT_IMPACT_STATS };

  public readonly rootGroup = new THREE.Group();
  public readonly position = new THREE.Vector3(0, 0, 8);
  public readonly velocity = new THREE.Vector3(0, 0, 0);
  public facingYaw = Math.PI;
  private prevFacingYaw = Math.PI;

  // Stamina, Power, Possession, Pose & Card states
  public stamina = 100;
  public shotPower = 0;
  public isChargingShot = false;
  public hasBallPossession = false;
  private wasInPossession = false;
  public isControlled = false;
  public isJockeying = false;
  public poseMode: PlayerPoseMode = 'normal';
  public reactionPoseTimer = 0;
  public gkGetUpTimer = 0;
  public hasYellowCard = false;
  public hasRedCard = false;
  public frozenTimer = 0;
  public skillStunTimer = 0;
  public skillTimer = 0;
  public jumpTimer = 0;
  private jumpDuration = 0.48;
  private jumpPeakY = 0.55;
  public oneTwoRunTimer = 0;
  public possessionGraceTimer = 0;
  private skillLateralSign: 1 | -1 = 1;
  public readonly skillController = new SkillMoveController();
  public lastTriggeredSkill: SkillKind | null = null;
  private activeSkillSpinYaw = 0;
  private pendingKick: PendingKickState | null = null;

  // Slide Tackle, Standing Tackle Recovery, Dispossession Stagger & GK Dive states
  public isTackling = false;
  public isDiving = false;
  public tackleTimer = 0;
  public tackleCooldown = 0;
  public tackleMissRecoveryTimer = 0;
  public dispossessStaggerTimer = 0;
  public slideHitBallFirst = false;
  public slideRecoveryTimer = 0;
  public tripFallTimer = 0;
  public readonly tackleDir = new THREE.Vector3();

  private lastAimTargetX = 0;
  private lastAimTargetZ = 0;
  private hasAimTarget = false;

  private diveTimer = 0;
  private diveDuration = 0.68;
  private diveRollTarget = 0;
  private divePeakY = 0;
  private readonly diveVel = new THREE.Vector3();

  // Anatomical rig pivots (preserved verbatim for all animations)
  private readonly pelvisGroup = new THREE.Group();
  private readonly torsoGroup = new THREE.Group();
  private readonly neckGroup = new THREE.Group();

  private readonly leftShoulderPivot = new THREE.Group();
  private readonly leftElbowPivot = new THREE.Group();
  private readonly rightShoulderPivot = new THREE.Group();
  private readonly rightElbowPivot = new THREE.Group();

  private readonly leftHipPivot = new THREE.Group();
  private readonly leftKneePivot = new THREE.Group();
  private readonly leftAnklePivot = new THREE.Group();
  private readonly rightHipPivot = new THREE.Group();
  private readonly rightKneePivot = new THREE.Group();
  private readonly rightAnklePivot = new THREE.Group();

  // Sculpted Anatomical Humanoid Mesh Controller
  private humanoidMesh!: HumanoidPlayerMesh;

  private readonly selectionRing: THREE.Mesh;
  private readonly selectionRingMat: THREE.MeshBasicMaterial;
  private readonly selectionArrowPivot = new THREE.Group();
  private readonly selectionArrowMesh: THREE.Mesh;
  private readonly selectionArrowMat: THREE.MeshBasicMaterial;
  private readonly powerArcMesh: THREE.Mesh;
  private readonly powerArcMat: THREE.ShaderMaterial;
  private readonly overheadIndicator: THREE.Mesh;
  private readonly contactShadow: THREE.Mesh;

  // Hierarchical Ball-Tracking & Turn Kinematics
  private headTrackYaw = 0;
  private headTrackPitch = 0;
  private torsoTrackYaw = 0;
  private turnLeanRoll = 0;
  private shuffleAnimAmount = 0;

  // Animation state
  private stridePhase = 0;
  private idleTime = 0;
  private kickTimer = 0;
  private kickDuration = 0.34;
  private kickSide: 1 | -1 = 1;
  private standingTackleTimer = 0;
  private readonly standingTackleDuration = 0.38;
  private standingTackleSide: 1 | -1 = 1;
  private standingTackleIsIntercept = false;
  private gkThrowTimer = 0;
  private readonly gkThrowDuration = 0.44;
  private gkThrowOverarm = false;
  private throwInTimer = 0;
  private readonly throwInDuration = 0.42;

  // Unglued impulse-based dribbling & steep-cut recovery state
  private dribbleTouchTimer = 0;
  private dribbleFootSide: -1 | 1 = 1;
  private cutRecoveryTimer = 0;
  private cutTurfCooldown = 0;

  // Optional 3D turf particle emitter hook wired by GameEngine
  public onTurfBurst: ((x: number, z: number, dirX: number, dirZ: number, count: number, speedScale: number) => void) | null = null;

  // Calmer, Weighted Broadcast Football Speeds: walk=3.1, jog=5.0, dribble=6.0, sprint=6.8 m/s
  private readonly walkSpeed = 3.1;
  private readonly baseRunSpeed = 5.0;
  private readonly dribbleSprintSpeed = 6.0;
  private readonly sprintMultiplier = 6.8 / 5.0;
  private readonly accelRate = 11.8;
  private readonly decelRate = 11.4;
  private readonly turnDampLambda = 9.2;

  private staminaRegenDelay = 0;
  private sprintExhaustedLock = false;
  public dribbleTouchCooldown = 0;

  private readonly disposables: Array<{ dispose: () => void }> = [];

  constructor(scene: THREE.Scene, options: StickmanOptions = {}) {
    this.id = options.id ?? 'player_0';
    this.team = options.team ?? 'home';
    this.role = options.role ?? 'FWD';
    this.slotIndex = options.slotIndex ?? 0;
    this.squadNumber = options.squadNumber ?? this.slotIndex + 1;
    this.displayName = options.displayName ?? this.role;
    this.fullName = options.fullName ?? this.displayName;
    this.positionTag = this.role;
    this.attributes = options.attributes ? { ...options.attributes } : { ...DEFAULT_ATTRS };
    this.isControlled = options.isControlled ?? false;

    const primaryColor = options.primaryColor ?? 0x00e5ff;
    const shortsColor = options.shortsColor ?? 0x0f172a;
    const trimColor = options.trimColor ?? (this.team === 'home' ? 0xe0f2fe : 0xfef08a);
    const bootColor = options.bootColor ?? primaryColor;
    const gloveColor = options.gloveColor ?? 0x111111;
    const hairstyle = options.hairstyle ?? 'fade';
    const hairColor = options.hairColor ?? 0x1b1512;

    if (options.startPosition) {
      this.position.copy(options.startPosition);
    }
    if (options.facingYaw !== undefined) {
      this.facingYaw = options.facingYaw;
      this.prevFacingYaw = options.facingYaw;
    }

    this.rootGroup.name = `Stickman_${this.id}`;
    this.humanoidMesh = new HumanoidPlayerMesh(
      {
        rootGroup: this.rootGroup,
        pelvisGroup: this.pelvisGroup,
        torsoGroup: this.torsoGroup,
        neckGroup: this.neckGroup,
        leftShoulderPivot: this.leftShoulderPivot,
        leftElbowPivot: this.leftElbowPivot,
        rightShoulderPivot: this.rightShoulderPivot,
        rightElbowPivot: this.rightElbowPivot,
        leftHipPivot: this.leftHipPivot,
        leftKneePivot: this.leftKneePivot,
        leftAnklePivot: this.leftAnklePivot,
        rightHipPivot: this.rightHipPivot,
        rightKneePivot: this.rightKneePivot,
        rightAnklePivot: this.rightAnklePivot,
      },
      {
        fullName: this.fullName,
        squadNumber: this.squadNumber,
        role: this.role,
        primaryColor,
        shortsColor,
        trimColor,
        bootColor,
        gloveColor,
        hairstyle,
        hairColor,
      }
    );

    // Glowing ground selection ring (visible ONLY on controlled user player)
    const ringGeo = new THREE.RingGeometry(0.46, 0.56, 36);
    this.selectionRingMat = new THREE.MeshBasicMaterial({
      color: primaryColor,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.selectionRing = new THREE.Mesh(ringGeo, this.selectionRingMat);
    this.selectionRing.rotation.x = -Math.PI / 2;
    this.selectionRing.position.y = 0.025;
    this.selectionRing.visible = this.isControlled;
    this.rootGroup.add(this.selectionRing);

    // Tiny 3D directional cursor arrow pointing along user's stick/WASD input direction
    const arrowShape = new THREE.Shape();
    arrowShape.moveTo(0, 0.14);
    arrowShape.lineTo(-0.1, -0.06);
    arrowShape.lineTo(0, -0.01);
    arrowShape.lineTo(0.1, -0.06);
    arrowShape.closePath();
    const arrowGeo = new THREE.ShapeGeometry(arrowShape);
    this.selectionArrowMat = new THREE.MeshBasicMaterial({
      color: 0x34d399,
      transparent: true,
      opacity: 0.94,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.selectionArrowMesh = new THREE.Mesh(arrowGeo, this.selectionArrowMat);
    this.selectionArrowMesh.rotation.x = Math.PI / 2;
    this.selectionArrowMesh.position.set(0, 0.032, 0.69);
    this.selectionArrowPivot.add(this.selectionArrowMesh);
    this.selectionArrowPivot.visible = false;
    this.rootGroup.add(this.selectionArrowPivot);
    this.disposables.push(arrowGeo, this.selectionArrowMat);

    // Sleek 3D Ground Power Arc directly beneath active player's feet (Green -> Yellow -> Red)
    const powerArcGeo = new THREE.RingGeometry(0.6, 0.78, 48);
    this.powerArcMat = new THREE.ShaderMaterial({
      uniforms: {
        uPower: { value: 0 },
      },
      vertexShader: `
        varying vec2 vPos;
        void main() {
          vPos = position.xy;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uPower;
        varying vec2 vPos;
        void main() {
          float angle = atan(vPos.y, vPos.x);
          float norm = fract((angle + 1.5707963) / 6.2831853);
          float inArc = step(norm, clamp(uPower, 0.0, 1.0));
          if (inArc < 0.5) {
            gl_FragColor = vec4(0.08, 0.12, 0.2, 0.32);
            return;
          }
          vec3 cGreen = vec3(0.133, 0.773, 0.369);
          vec3 cYellow = vec3(0.980, 0.800, 0.082);
          vec3 cRed = vec3(0.937, 0.267, 0.267);
          vec3 col = norm < 0.55
            ? mix(cGreen, cYellow, norm / 0.55)
            : mix(cYellow, cRed, (norm - 0.55) / 0.45);
          gl_FragColor = vec4(col, 0.94);
        }
      `,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.powerArcMesh = new THREE.Mesh(powerArcGeo, this.powerArcMat);
    this.powerArcMesh.rotation.x = -Math.PI / 2;
    this.powerArcMesh.position.y = 0.032;
    this.powerArcMesh.visible = false;
    this.rootGroup.add(this.powerArcMesh);

    // Legacy 3D cone kept hidden — replaced by crisp DOM OverheadPlayerTag (Name + Stamina Arrow + Power Bar)
    const triGeo = new THREE.ConeGeometry(0.14, 0.24, 3);
    const triMat = new THREE.MeshBasicMaterial({
      color: 0x00e5ff,
      side: THREE.DoubleSide,
    });
    this.overheadIndicator = new THREE.Mesh(triGeo, triMat);
    this.overheadIndicator.rotation.x = Math.PI;
    this.overheadIndicator.position.set(0, 2.28, 0);
    this.overheadIndicator.visible = false;
    this.rootGroup.add(this.overheadIndicator);

    // Crisp dark contact shadow blob directly on turf for Tele-Broadcast grounding
    const shadowTex = this.createContactShadowTexture();
    const shadowGeo = new THREE.PlaneGeometry(1.24, 1.24);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
    });
    this.contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
    this.contactShadow.rotation.x = -Math.PI / 2;
    this.contactShadow.position.y = 0.015;
    this.rootGroup.add(this.contactShadow);

    this.disposables.push(
      ringGeo,
      this.selectionRingMat,
      powerArcGeo,
      this.powerArcMat,
      triGeo,
      triMat,
      shadowTex,
      shadowGeo,
      shadowMat
    );

    this.rootGroup.position.copy(this.position);
    this.rootGroup.rotation.y = this.facingYaw;
    scene.add(this.rootGroup);
  }

  public setControlled(controlled: boolean): void {
    this.isControlled = controlled;
    this.selectionRing.visible = controlled;
    this.overheadIndicator.visible = false;
    if (!controlled) {
      this.isChargingShot = false;
      this.shotPower = 0;
      this.powerArcMesh.visible = false;
      this.selectionArrowPivot.visible = false;
    }
  }

  public updateDirectionalCursor(worldInputDir: THREE.Vector3): void {
    if (!this.isControlled) {
      this.selectionArrowPivot.visible = false;
      return;
    }
    const lenSq = worldInputDir.x * worldInputDir.x + worldInputDir.z * worldInputDir.z;
    if (lenSq > 0.015) {
      const worldYaw = Math.atan2(worldInputDir.x, worldInputDir.z);
      const skillSpinYaw = this.skillController.isActive ? this.activeSkillSpinYaw : 0;
      this.selectionArrowPivot.rotation.y = worldYaw - (this.facingYaw + skillSpinYaw);
      this.selectionArrowMat.color.setHex(this.hasBallPossession ? 0x34d399 : 0x38bdf8);
      this.selectionArrowPivot.visible = true;
    } else {
      this.selectionArrowPivot.visible = false;
    }
  }

  private createContactShadowTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createRadialGradient(64, 64, 10, 64, 64, 60);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.75)');
    grad.addColorStop(0.5, 'rgba(0, 0, 0, 0.3)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(canvas);
  }

  public applyClubProfile(spec: ClubPlayerSpec, kit: ClubDefinition['kitColors'], roleOverride?: PlayerRole): void {
    this.role = roleOverride ?? spec.role;
    this.positionTag = spec.positionTag;
    this.squadNumber = spec.number;
    this.displayName = spec.shortName.toUpperCase();
    this.fullName = spec.name;
    this.attributes = { ...spec.attributes };
    this.impactStats = resolveImpactStats(spec);

    const heightScale = THREE.MathUtils.clamp(this.impactStats.heightMeters / 1.82, 0.92, 1.07);
    this.rootGroup.scale.set(1, heightScale, 1);

    this.humanoidMesh.applyProfile(spec, kit, roleOverride);
  }

  public reset(pos = new THREE.Vector3(0, 0, 8), yaw = Math.PI, restoreStamina = true): void {
    this.position.copy(pos);
    this.velocity.set(0, 0, 0);
    this.facingYaw = yaw;
    this.prevFacingYaw = yaw;
    if (restoreStamina) {
      this.stamina = 100;
      this.sprintExhaustedLock = false;
    }
    this.shotPower = 0;
    this.isChargingShot = false;
    this.hasBallPossession = false;
    this.wasInPossession = false;
    this.isJockeying = false;
    this.poseMode = 'normal';
    this.reactionPoseTimer = 0;
    this.gkGetUpTimer = 0;
    this.frozenTimer = 0;
    this.skillStunTimer = 0;
    this.skillTimer = 0;
    this.skillController.reset();
    this.lastTriggeredSkill = null;
    this.activeSkillSpinYaw = 0;
    this.pendingKick = null;
    this.jumpTimer = 0;
    this.oneTwoRunTimer = 0;
    this.possessionGraceTimer = 0;
    this.kickTimer = 0;
    this.dribbleTouchTimer = 0;
    this.isTackling = false;
    this.tackleTimer = 0;
    this.tackleCooldown = 0;
    this.isDiving = false;
    this.diveTimer = 0;
    this.headTrackYaw = 0;
    this.headTrackPitch = 0;
    this.torsoTrackYaw = 0;
    this.turnLeanRoll = 0;
    this.shuffleAnimAmount = 0;
    this.pelvisGroup.rotation.set(0, 0, 0);
    this.rootGroup.position.copy(this.position);
    this.rootGroup.rotation.y = this.facingYaw;
  }

  public triggerAerialJump(): void {
    if (this.jumpTimer > 0 || this.isTackling || this.isDiving) return;
    const jumpNorm = THREE.MathUtils.clamp((this.impactStats.jumping - 55) / 44, 0, 1);
    this.jumpDuration = 0.44 + jumpNorm * 0.12;
    this.jumpTimer = this.jumpDuration;
    this.jumpPeakY = 0.42 + jumpNorm * 0.42;
  }

  public triggerGoalkeeperJump(targetHeight: number, duration = 0.52): void {
    if (this.jumpTimer > 0 || this.isDiving) return;
    const jumpNorm = THREE.MathUtils.clamp((this.impactStats.jumping - 55) / 44, 0, 1);
    this.jumpDuration = duration;
    this.jumpTimer = duration;
    this.jumpPeakY = THREE.MathUtils.clamp(targetHeight - 1.55, 0.52, 0.98 + jumpNorm * 0.16);
    this.poseMode = 'gk_high_claim';
  }

  public triggerReactionPose(pose: PlayerPoseMode, duration = 1.35): void {
    if (this.poseMode === 'gk_holding' || this.isDiving || this.isTackling) return;
    this.poseMode = pose;
    this.reactionPoseTimer = Math.max(this.reactionPoseTimer, duration);
  }

  public applySkillStun(duration = 0.65): void {
    this.skillStunTimer = Math.max(this.skillStunTimer, duration);
    this.frozenTimer = Math.max(this.frozenTimer, duration);
  }

  public triggerKickAnim(): void {
    this.kickTimer = this.kickDuration;
    this.kickSide = this.kickSide === 1 ? -1 : 1;
  }

  /**
   * Triggers a visible athletic Standing Tackle or Interception Lunge animation
   * so winning the ball always shows a crisp reaching leg & plant stride (never passive touch-steal).
   */
  public triggerStandingTackleAnim(isInterception = false): void {
    this.standingTackleTimer = this.standingTackleDuration;
    this.standingTackleIsIntercept = isInterception;
    this.standingTackleSide = this.impactStats.dominantFoot === 'Left' ? -1 : 1;
    this.poseMode = isInterception ? 'intercept_lunge' : 'standing_tackle';
    const fwdX = Math.sin(this.facingYaw);
    const fwdZ = Math.cos(this.facingYaw);
    this.onTurfBurst?.(this.position.x, this.position.z, -fwdX, -fwdZ, 7, 0.85);
  }

  /**
   * Triggers an authentic Goalkeeper throwing arm animation (underarm ground bowl OR overarm sling throw).
   */
  public triggerGKThrowAnim(isOverarm: boolean): void {
    this.gkThrowTimer = this.gkThrowDuration;
    this.gkThrowOverarm = isOverarm;
    this.poseMode = 'gk_throw';
  }

  public triggerThrowInAnim(): void {
    this.throwInTimer = this.throwInDuration;
    this.poseMode = 'throw_in_throw';
  }

  /**
   * Immediately syncs rendered rootGroup position after physical personal-space collision resolution
   * so there is zero 1-frame mesh overlap between colliding players.
   */
  public syncPositionImmediate(): void {
    this.rootGroup.position.x = this.position.x;
    this.rootGroup.position.z = this.position.z;
  }

  /**
   * Cleanly dispossesses this player after a genuine tackle or interception, applying a brief
   * believable physical stagger/momentum reaction rather than freezing dead.
   */
  public dispossess(cooldown = 0.52, knockDirX = 0, knockDirZ = 0): void {
    this.hasBallPossession = false;
    this.wasInPossession = false;
    this.possessionGraceTimer = 0;
    this.pendingKick = null;
    this.dribbleTouchCooldown = Math.max(this.dribbleTouchCooldown, cooldown);
    this.dispossessStaggerTimer = Math.max(this.dispossessStaggerTimer, 0.3);
    // Subtle physical knockback impulse away from clean tackle impact
    if (knockDirX !== 0 || knockDirZ !== 0) {
      this.velocity.x = this.velocity.x * 0.48 - knockDirX * 1.4;
      this.velocity.z = this.velocity.z * 0.48 - knockDirZ * 1.4;
    } else {
      this.velocity.multiplyScalar(0.62);
    }
  }

  /**
   * Clears transient combat/action states for set-piece transitions WITHOUT teleporting player.position.
   */
  public clearActiveActionsForSetPiece(): void {
    this.shotPower = 0;
    this.isChargingShot = false;
    this.hasBallPossession = false;
    this.wasInPossession = false;
    this.isJockeying = false;
    this.poseMode = 'normal';
    this.reactionPoseTimer = 0;
    this.gkGetUpTimer = 0;
    this.frozenTimer = 0;
    this.skillStunTimer = 0;
    this.skillTimer = 0;
    this.skillController.reset();
    this.lastTriggeredSkill = null;
    this.activeSkillSpinYaw = 0;
    this.pendingKick = null;
    this.jumpTimer = 0;
    this.oneTwoRunTimer = 0;
    this.possessionGraceTimer = 0;
    this.kickTimer = 0;
    this.standingTackleTimer = 0;
    this.gkThrowTimer = 0;
    this.throwInTimer = 0;
    this.tackleMissRecoveryTimer = 0;
    this.dispossessStaggerTimer = 0;
    this.dribbleTouchTimer = 0;
    this.isTackling = false;
    this.tackleTimer = 0;
    this.tackleCooldown = 0;
    this.slideRecoveryTimer = 0;
    this.tripFallTimer = 0;
    this.isDiving = false;
    this.diveTimer = 0;
  }

  private getMaxSprintSpeed(): number {
    const sprintStatScale = 0.88 + (this.impactStats.sprintSpeed / 99) * 0.2;
    return this.baseRunSpeed * this.sprintMultiplier * sprintStatScale;
  }

  /**
   * Continuous velocity integration (pos += vel * dt) with per-frame displacement clamp
   * (maxStep = maxSprintSpeed * dt * 1.15) so frame spikes or impulses can never warp a player.
   */
  private integrateWithStepClamp(
    dt: number,
    speedCap?: number,
    minX = -(PITCH_HALF_W + 3.2),
    maxX = PITCH_HALF_W + 3.2,
    minZ = -(PITCH_HALF_L + 3.6),
    maxZ = PITCH_HALF_L + 3.6
  ): void {
    let dx = this.velocity.x * dt;
    let dz = this.velocity.z * dt;
    const maxStep = (speedCap ?? this.getMaxSprintSpeed()) * dt * 1.15;
    const stepLen = Math.hypot(dx, dz);
    if (stepLen > maxStep && stepLen > 0.0001) {
      const s = maxStep / stepLen;
      dx *= s;
      dz *= s;
    }
    this.position.x = THREE.MathUtils.clamp(this.position.x + dx, minX, maxX);
    this.position.z = THREE.MathUtils.clamp(this.position.z + dz, minZ, maxZ);
  }

  public stepCelebrationMove(dt: number, moveDir: THREE.Vector3, speed: number): void {
    if (speed > 0.1 && moveDir.lengthSq() > 0.01) {
      const blend = 1 - Math.exp(-10 * dt);
      this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, moveDir.x * speed, blend);
      this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, moveDir.z * speed, blend);
      this.integrateWithStepClamp(dt);
      const yaw = Math.atan2(moveDir.x, moveDir.z);
      this.dampFacingYaw(yaw, dt);
    } else {
      this.velocity.multiplyScalar(Math.exp(-8 * dt));
      this.integrateWithStepClamp(dt);
    }
    this.updateProceduralAnimation(dt, speed > 6.5);
    this.syncVisualRoot();
  }

  public triggerSlideTackle(dir?: THREE.Vector3): boolean {
    if (this.isTackling || this.tackleCooldown > 0 || this.isDiving || this.slideRecoveryTimer > 0) return false;

    this.isTackling = true;
    // Low committed turf-skimming lunge: ~2.4m total slide distance over 0.42s
    this.tackleTimer = 0.42;
    this.tackleCooldown = 0.92;
    this.slideHitBallFirst = false;
    this.isChargingShot = false;
    this.shotPower = 0;

    if (dir && dir.lengthSq() > 0.01) {
      this.tackleDir.copy(dir).setY(0).normalize();
      this.facingYaw = Math.atan2(this.tackleDir.x, this.tackleDir.z);
    } else {
      this.tackleDir.set(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw));
    }

    // Integral of 10.1 * exp(-3.0 * t) over [0, 0.42] = 2.41m exact slide distance
    this.velocity.copy(this.tackleDir).multiplyScalar(10.1);
    this.stamina = Math.max(0, this.stamina - 3.5);
    this.onTurfBurst?.(this.position.x, this.position.z, -this.tackleDir.x, -this.tackleDir.z, 8, 1.0);
    return true;
  }

  public triggerTripFall(duration = 0.72): void {
    this.tripFallTimer = Math.max(this.tripFallTimer, duration);
    this.hasBallPossession = false;
    this.dribbleTouchCooldown = Math.max(this.dribbleTouchCooldown, duration);
    this.poseMode = 'fall_trip';
    this.isChargingShot = false;
    this.shotPower = 0;
  }

  public triggerGoalkeeperDive(lateralDirX: number, targetHeight: number, diveSpeed: number): void {
    if (this.isDiving) return;
    this.isDiving = true;
    this.diveTimer = this.diveDuration;
    const sign = lateralDirX >= 0 ? 1 : -1;
    // Right-handed Z rotation maps head (+Y) to local x' = -sin(roll).
    // Align roll sign with facingYaw so HEAD & OUTSTRETCHED HANDS always lead toward `sign` (never feet-first!).
    const facingZSign = Math.cos(this.facingYaw) >= 0 ? 1 : -1;
    this.diveRollTarget = -sign * facingZSign * THREE.MathUtils.degToRad(80);
    this.diveVel.set(sign * diveSpeed, 0, 0);
    this.divePeakY = THREE.MathUtils.clamp((targetHeight - 0.8) * 0.65, 0, 0.95);
  }

  /**
   * Computes live world-space midpoint of the goalkeeper's outstretched gloved hands
   * directly from the articulated forearm/elbow bone transforms.
   */
  public getGloveWorldCenter(out: THREE.Vector3): THREE.Vector3 {
    this.rootGroup.updateMatrixWorld(true);
    _leftHandWorld.set(0, -0.36, 0).applyMatrix4(this.leftElbowPivot.matrixWorld);
    _rightHandWorld.set(0, -0.36, 0).applyMatrix4(this.rightElbowPivot.matrixWorld);
    return out.copy(_leftHandWorld).add(_rightHandWorld).multiplyScalar(0.5);
  }

  /**
   * Computes live world-space center of the player's upper chest/sternum for save & GK-hold locking.
   */
  public getUpperChestWorldCenter(out: THREE.Vector3): THREE.Vector3 {
    this.rootGroup.updateMatrixWorld(true);
    return out.set(0, 0.34, 0).applyMatrix4(this.torsoGroup.matrixWorld);
  }

  /**
   * User-controlled walking/strafing inside the 18-yard penalty box while securely holding the ball.
   */
  public updateGKHoldingWalk(
    dt: number,
    worldMoveDir: THREE.Vector3,
    lookYaw: number,
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number
  ): void {
    this.isDiving = false;
    this.isTackling = false;
    this.hasBallPossession = true;
    this.poseMode = 'gk_holding';
    this.isJockeying = false;
    if (this.tackleCooldown > 0) this.tackleCooldown = Math.max(0, this.tackleCooldown - dt);
    if (this.dribbleTouchCooldown > 0) this.dribbleTouchCooldown = Math.max(0, this.dribbleTouchCooldown - dt);

    const hasMove = worldMoveDir.lengthSq() > 0.01;
    const walkSpeed = 4.6;
    if (hasMove) {
      const len = Math.hypot(worldMoveDir.x, worldMoveDir.z) || 1;
      const vx = (worldMoveDir.x / len) * Math.min(1, len) * walkSpeed;
      const vz = (worldMoveDir.z / len) * Math.min(1, len) * walkSpeed;
      const alpha = 1 - Math.exp(-12 * dt);
      this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, vx, alpha);
      this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, vz, alpha);
    } else {
      const alpha = 1 - Math.exp(-14 * dt);
      this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, 0, alpha);
      this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, 0, alpha);
    }

    this.integrateWithStepClamp(dt, walkSpeed, minX, maxX, minZ, maxZ);
    this.dampFacingYaw(lookYaw, dt, false);
    this.updateProceduralAnimation(dt, false);
    this.syncVisualRoot();
  }

  /**
   * Holds the ball cleanly overhead with both hands while preparing a Touchline Throw-in (AI or User).
   */
  public stepThrowInHold(dt: number, lookYaw: number, ball: Ball): void {
    this.isDiving = false;
    this.isTackling = false;
    this.hasBallPossession = true;
    this.isJockeying = false;
    this.velocity.multiplyScalar(Math.exp(-14 * dt));
    this.dampFacingYaw(lookYaw, dt, false);
    this.poseMode = 'throw_in_hold';
    const fwdX = Math.sin(this.facingYaw);
    const fwdZ = Math.cos(this.facingYaw);
    ball.velocity.set(0, 0, 0);
    ball.spin.set(0, 0, 0);
    ball.position.set(this.position.x + fwdX * 0.08, 1.92, this.position.z + fwdZ * 0.08);
    ball.commitVisuals();
    this.updateBallTrackingAndTurning(dt, ball.position);
    this.updateProceduralAnimation(dt, false);
    this.syncVisualRoot();
  }

  /**
   * User-controlled update step with natural foot-touch possession, skill moves,
   * dual-context gestures, and charged passing/shooting physics.
   */
  public update(
    dt: number,
    input: InputState,
    worldMoveDir: THREE.Vector3,
    ball: Ball,
    sound: SoundFX,
    teammates: StickmanPlayer[] = [],
    homeAttacksNorth = true,
    setPieceHold = false,
    setPieceType?: SetPieceType,
    setPieceTarget?: THREE.Vector3,
    opponents: StickmanPlayer[] = []
  ): PlayerStepResult {
    this.isJockeying = input.faceUpDribble || (!this.hasBallPossession && !input.isSprinting);
    if (this.tackleCooldown > 0) this.tackleCooldown = Math.max(0, this.tackleCooldown - dt);
    if (this.skillTimer > 0) this.skillTimer = Math.max(0, this.skillTimer - dt);
    if (this.oneTwoRunTimer > 0) this.oneTwoRunTimer = Math.max(0, this.oneTwoRunTimer - dt);
    if (this.frozenTimer > 0) this.frozenTimer = Math.max(0, this.frozenTimer - dt);
    if (this.skillStunTimer > 0) this.skillStunTimer = Math.max(0, this.skillStunTimer - dt);
    if (this.jumpTimer > 0) this.jumpTimer = Math.max(0, this.jumpTimer - dt);
    if (this.slideRecoveryTimer > 0) this.slideRecoveryTimer = Math.max(0, this.slideRecoveryTimer - dt);
    if (this.tripFallTimer > 0) this.tripFallTimer = Math.max(0, this.tripFallTimer - dt);
    if (this.standingTackleTimer > 0) this.standingTackleTimer = Math.max(0, this.standingTackleTimer - dt);
    if (this.gkThrowTimer > 0) this.gkThrowTimer = Math.max(0, this.gkThrowTimer - dt);
    if (this.throwInTimer > 0) this.throwInTimer = Math.max(0, this.throwInTimer - dt);
    if (this.tackleMissRecoveryTimer > 0) this.tackleMissRecoveryTimer = Math.max(0, this.tackleMissRecoveryTimer - dt);
    if (this.dispossessStaggerTimer > 0) this.dispossessStaggerTimer = Math.max(0, this.dispossessStaggerTimer - dt);

    this.poseMode =
      this.tripFallTimer > 0
        ? 'fall_trip'
        : this.slideRecoveryTimer > 0
          ? 'slide_recovery'
          : this.skillStunTimer > 0
            ? 'skill_stun'
            : this.throwInTimer > 0
              ? 'throw_in_throw'
              : this.standingTackleTimer > 0
                ? this.standingTackleIsIntercept
                  ? 'intercept_lunge'
                  : 'standing_tackle'
                : this.gkThrowTimer > 0
                  ? 'gk_throw'
                  : this.jumpTimer > 0
                    ? 'aerial_jump'
                    : 'normal';

    // Update target look lane when in possession (head tracks aim/passing/shooting lane)
    if (worldMoveDir.lengthSq() > 0.04) {
      this.hasAimTarget = true;
      this.lastAimTargetX = this.position.x + worldMoveDir.x * 12;
      this.lastAimTargetZ = this.position.z + worldMoveDir.z * 12;
    } else if (this.hasBallPossession) {
      const targetGoalZ = (this.team === 'home' ? homeAttacksNorth : !homeAttacksNorth) ? -PITCH_HALF_L : PITCH_HALF_L;
      this.hasAimTarget = true;
      this.lastAimTargetX = 0;
      this.lastAimTargetZ = targetGoalZ;
    } else {
      this.hasAimTarget = false;
    }

    const result: PlayerStepResult = {
      passedDirection: null,
      passReceiver: null,
      passAttempted: false,
      shotTaken: false,
      shotOnTarget: false,
      fakeShotTriggered: false,
      skillMoveTriggered: false,
      clearedBall: false,
      tackleAttempted: false,
    };

    if (this.tripFallTimer > 0 || this.slideRecoveryTimer > 0) {
      this.velocity.multiplyScalar(Math.exp(-10 * dt));
      this.integrateWithStepClamp(dt);
      this.hasBallPossession = false;
      this.updateBallTrackingAndTurning(dt, ball.position);
      this.updateProceduralAnimation(dt, false);
      this.syncVisualRoot();
      return result;
    }

    if (setPieceHold) {
      this.pendingKick = null;
      this.skillController.reset();
      this.activeSkillSpinYaw = 0;
      this.velocity.set(0, 0, 0);
      this.hasBallPossession = true;
      if (setPieceTarget) {
        const yawToTarget = Math.atan2(
          setPieceTarget.x - this.position.x,
          setPieceTarget.z - this.position.z
        );
        this.dampFacingYaw(yawToTarget, dt, false);
      } else if (worldMoveDir.lengthSq() > 0.04) {
        this.dampFacingYaw(Math.atan2(worldMoveDir.x, worldMoveDir.z), dt, false);
      }

      // Authentic two-handed overhead Throw-in pose & ball locked in hands above head while aiming!
      if (setPieceType === 'Throw-in' && this.throwInTimer <= 0) {
        this.poseMode = 'throw_in_hold';
        const fwdX = Math.sin(this.facingYaw);
        const fwdZ = Math.cos(this.facingYaw);
        ball.velocity.set(0, 0, 0);
        ball.spin.set(0, 0, 0);
        ball.position.set(this.position.x + fwdX * 0.08, 1.92, this.position.z + fwdZ * 0.08);
        ball.commitVisuals();
      }

      const ballInteraction = this.handleUserBallInteraction(
        dt,
        input,
        worldMoveDir,
        ball,
        sound,
        false,
        teammates,
        homeAttacksNorth,
        true,
        setPieceType,
        setPieceTarget,
        opponents
      );
      this.updateBallTrackingAndTurning(dt, ball.position);
      this.updateProceduralAnimation(dt, false);
      this.syncVisualRoot();
      return ballInteraction;
    }

    // Step 0.15s Plant-Before-Kick pivot whenever a kick was requested >45° away from facing yaw
    if (this.pendingKick && !this.isTackling) {
      const pk = this.pendingKick;
      pk.timer -= dt;
      this.poseMode = 'plant_pivot';
      this.velocity.multiplyScalar(Math.exp(-15 * dt));
      this.integrateWithStepClamp(dt);

      // Smoothly plant & pivot hips/torso toward target yaw over the 0.15s windup
      const yawDiff = wrapAngleRad(pk.targetYaw - this.facingYaw);
      const pivotAlpha = 1 - Math.exp(-20 * dt);
      this.facingYaw += yawDiff * pivotAlpha;

      const distToBall = Math.hypot(ball.position.x - this.position.x, ball.position.z - this.position.z);
      if (distToBall < 1.85 && !ball.goalScoredLock && !ball.outOfBoundsLock) {
        const holdX = this.position.x + Math.sin(this.facingYaw) * 0.54;
        const holdZ = this.position.z + Math.cos(this.facingYaw) * 0.54;
        const holdAlpha = 1 - Math.exp(-18 * dt);
        ball.position.x = THREE.MathUtils.lerp(ball.position.x, holdX, holdAlpha);
        ball.position.z = THREE.MathUtils.lerp(ball.position.z, holdZ, holdAlpha);
        ball.velocity.multiplyScalar(Math.exp(-12 * dt));
      } else {
        // Ball was dispossessed mid-pivot -> cancel cleanly
        this.pendingKick = null;
      }

      if (this.pendingKick && pk.timer <= 0) {
        this.pendingKick = null;
        this.facingYaw = pk.targetYaw;
        const execRes = this.executeQueuedKick(pk, ball, sound, teammates, homeAttacksNorth, opponents);
        this.updateBallTrackingAndTurning(dt, ball.position);
        this.updateProceduralAnimation(dt, false);
        this.syncVisualRoot();
        return execRes;
      }

      this.updateBallTrackingAndTurning(dt, ball.position);
      this.updateProceduralAnimation(dt, false);
      this.syncVisualRoot();
      return result;
    }

    if (input.slideTacklePressed && !this.hasBallPossession) {
      const tackleDir = worldMoveDir.lengthSq() > 0.01 ? worldMoveDir : undefined;
      if (this.triggerSlideTackle(tackleDir)) {
        sound.playBounce(4.5);
        result.tackleAttempted = true;
      }
    } else if (
      input.standingTacklePressed &&
      !this.hasBallPossession &&
      !this.isTackling &&
      this.tackleCooldown <= 0 &&
      this.tackleMissRecoveryTimer <= 0
    ) {
      // Angle-, Distance- & Timing-Dependent Standing Tackle / Interception Lunge
      _toBall.subVectors(ball.position, this.position).setY(0);
      const dist = _toBall.length();
      const tackleStatNorm = THREE.MathUtils.clamp((this.impactStats.standTackle - 55) / 44, 0, 1);
      const maxLungeDist = 2.0 + tackleStatNorm * 0.42;
      const hitRadius = (1.14 + tackleStatNorm * 0.2) * (input.isSprinting ? 0.94 : 1.06);

      if (dist > 0.04 && dist < maxLungeDist) {
        _toBall.divideScalar(dist);
        const lungeAdd = Math.min(2.6, 1.7 + tackleStatNorm * 0.9);
        this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, _toBall.x * (this.baseRunSpeed + lungeAdd), 0.54);
        this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, _toBall.z * (this.baseRunSpeed + lungeAdd), 0.54);
        this.facingYaw = Math.atan2(_toBall.x, _toBall.z);
        this.triggerStandingTackleAnim(false);
        this.tackleCooldown = 0.62;
        this.stamina = Math.max(0, this.stamina - 2.4);
        result.tackleAttempted = true;

        if (!ball.isHeldByGK && ball.position.y < 0.95) {
          let oppCarrier: StickmanPlayer | null = null;
          for (let i = 0; i < opponents.length; i++) {
            if (opponents[i].hasBallPossession && !opponents[i].hasRedCard) {
              oppCarrier = opponents[i];
              break;
            }
          }

          if (oppCarrier) {
            const relX = this.position.x - oppCarrier.position.x;
            const relZ = this.position.z - oppCarrier.position.z;
            const relLen = Math.hypot(relX, relZ) || 1;
            const oppFwdX = Math.sin(oppCarrier.facingYaw);
            const oppFwdZ = Math.cos(oppCarrier.facingYaw);
            // +1 = front-on clean challenge, 0 = side-by-side, -1 = directly from behind
            const angleDot = (relX * oppFwdX + relZ * oppFwdZ) / relLen;
            const isFromBehind = angleDot < -0.42;
            const inGoodAngle = angleDot > -0.22;

            const oppDribNorm = THREE.MathUtils.clamp((oppCarrier.impactStats.dribbling - 55) / 44, 0, 1);
            const oppBalNorm = THREE.MathUtils.clamp((oppCarrier.impactStats.balance - 55) / 44, 0, 1);
            const angleMod = inGoodAngle ? 0.24 : isFromBehind ? -0.34 : 0.04;
            const distMod = THREE.MathUtils.clamp((hitRadius - dist) * 0.42, -0.22, 0.22);
            const winProb = THREE.MathUtils.clamp(
              0.56 + (tackleStatNorm - oppDribNorm * 0.58 - oppBalNorm * 0.22) * 0.32 + angleMod + distMod,
              0.16,
              0.92
            );

            if (dist <= hitRadius && Math.random() < winProb) {
              // Clean tackle win: physical knockback on carrier + crisp ball release into stride
              oppCarrier.dispossess(0.56, _toBall.x, _toBall.z);
              this.hasBallPossession = true;
              this.wasInPossession = true;
              this.possessionGraceTimer = 0.36;
              this.dribbleTouchCooldown = 0;
              const releaseSpd = 3.2 + tackleStatNorm * 1.4;
              _kickVel.set(_toBall.x * releaseSpd, 0.09, _toBall.z * releaseSpd);
              ball.kick(_kickVel, undefined, this.team, this.id);
              sound.playBounce(3.4);
            } else {
              // Missed standing tackle -> brief off-balance recovery window
              this.tackleMissRecoveryTimer = 0.42;
              this.velocity.multiplyScalar(0.54);
              if (isFromBehind && relLen < 1.3 && Math.random() < 0.46) {
                oppCarrier.triggerTripFall(0.72);
                result.standingTackleFouledVictim = oppCarrier;
              }
            }
          } else if (dist <= hitRadius) {
            // Loose ball interception lunge
            this.hasBallPossession = true;
            this.wasInPossession = true;
            this.possessionGraceTimer = 0.34;
            this.dribbleTouchCooldown = 0;
            _kickVel.set(_toBall.x * 3.1, 0.08, _toBall.z * 3.1);
            ball.kick(_kickVel, undefined, this.team, this.id);
            sound.playBounce(3.2);
          } else {
            // Whiffed lunge at distant ball -> short recovery slowdown
            this.tackleMissRecoveryTimer = 0.34;
            this.velocity.multiplyScalar(0.6);
          }
        }
      }
    }

    // FC Mobile 5-Skill-Move Controller (Rainbow Flick, Open Up Fake Shot, Lane Change L/R, Roulette, Heel-to-Heel)
    const carrierCtx: SkillCarrierContext = {
      position: this.position,
      velocity: this.velocity,
      facingYaw: this.facingYaw,
      baseRunSpeed: this.baseRunSpeed,
      agility: this.impactStats.agility,
      dribbling: this.impactStats.dribbling,
      ballControl: this.impactStats.ballControl,
      team: this.team,
      id: this.id,
    };

    const requestedSkill: SkillKind | null =
      input.skillMoveRequested ?? (input.skillTriggered ? 'roulette' : null);
    if (requestedSkill && this.hasBallPossession && !this.isTackling && !this.pendingKick) {
      if (this.skillController.trigger(requestedSkill, carrierCtx, ball, sound, this.dribbleFootSide)) {
        this.lastTriggeredSkill = requestedSkill;
        this.skillTimer = 0.45;
        this.skillLateralSign = this.dribbleFootSide;
        result.skillMoveTriggered = true;
      }
    }

    const skillStep = this.skillController.update(dt, carrierCtx, ball, sound);
    this.facingYaw = carrierCtx.facingYaw;

    if (skillStep.active) {
      this.activeSkillSpinYaw = skillStep.visualSpinYaw;
      this.hasBallPossession = true;
      this.possessionGraceTimer = 0.24;
      if (skillStep.poseOverride) {
        this.poseMode = skillStep.poseOverride;
      }
      this.updateBallTrackingAndTurning(dt, ball.position);
      this.updateProceduralAnimation(dt, true);
      this.syncVisualRoot();
      return result;
    }

    if (skillStep.justExited) {
      this.activeSkillSpinYaw = 0;
      this.dribbleTouchCooldown = 0;
      this.possessionGraceTimer = 0.28;
    }

    let isSprinting = false;

    if (this.isTackling) {
      this.stepSlideTackle(dt, ball, sound);
    } else {
      const speedMod = input.faceUpDribble ? 0.72 : 1.0;
      isSprinting = this.updateLocomotion(dt, worldMoveDir, input.isSprinting && !input.faceUpDribble, speedMod);
    }

    const stepRes = this.handleUserBallInteraction(
      dt,
      input,
      worldMoveDir,
      ball,
      sound,
      isSprinting,
      teammates,
      homeAttacksNorth,
      false,
      setPieceType,
      setPieceTarget,
      opponents
    );
    stepRes.tackleAttempted = stepRes.tackleAttempted || result.tackleAttempted;
    stepRes.skillMoveTriggered = stepRes.skillMoveTriggered || result.skillMoveTriggered;
    if (result.standingTackleFouledVictim) {
      stepRes.standingTackleFouledVictim = result.standingTackleFouledVictim;
    }

    this.updateBallTrackingAndTurning(dt, ball.position);
    this.updateProceduralAnimation(dt, isSprinting);
    this.syncVisualRoot();
    return stepRes;
  }

  /**
   * AI-controlled update step for teammates, opponents, and goalkeepers.
   */
  public updateAI(
    dt: number,
    worldMoveDir: THREE.Vector3,
    wantsSprint: boolean,
    speedScale: number,
    lookYaw: number | null,
    ball: Ball,
    sound: SoundFX,
    allowDribbleMagnet = true,
    jockeying = false,
    opponentPossessesBall = false,
    opponents: StickmanPlayer[] = []
  ): void {
    if (this.hasRedCard) {
      this.hasBallPossession = false;
      this.velocity.set(0, 0, 0);
      this.position.set(-(PITCH_HALF_W + 2.6), 0, this.team === 'home' ? 2.8 : -2.8);
      this.facingYaw = Math.PI * 0.5;
      this.poseMode = 'frustrated_hips';
      this.updateProceduralAnimation(dt, false);
      this.syncVisualRoot();
      return;
    }

    this.isJockeying = jockeying;
    if (this.tackleCooldown > 0) this.tackleCooldown = Math.max(0, this.tackleCooldown - dt);
    if (this.dribbleTouchCooldown > 0) this.dribbleTouchCooldown = Math.max(0, this.dribbleTouchCooldown - dt);
    if (this.oneTwoRunTimer > 0) this.oneTwoRunTimer = Math.max(0, this.oneTwoRunTimer - dt);
    if (this.jumpTimer > 0) this.jumpTimer = Math.max(0, this.jumpTimer - dt);
    if (this.standingTackleTimer > 0) this.standingTackleTimer = Math.max(0, this.standingTackleTimer - dt);
    if (this.gkThrowTimer > 0) this.gkThrowTimer = Math.max(0, this.gkThrowTimer - dt);
    if (this.throwInTimer > 0) this.throwInTimer = Math.max(0, this.throwInTimer - dt);
    if (this.tackleMissRecoveryTimer > 0) this.tackleMissRecoveryTimer = Math.max(0, this.tackleMissRecoveryTimer - dt);
    if (this.dispossessStaggerTimer > 0) this.dispossessStaggerTimer = Math.max(0, this.dispossessStaggerTimer - dt);

    if (this.slideRecoveryTimer > 0) {
      this.slideRecoveryTimer = Math.max(0, this.slideRecoveryTimer - dt);
      this.poseMode = 'slide_recovery';
      this.velocity.multiplyScalar(Math.exp(-10 * dt));
      this.hasBallPossession = false;
      this.updateBallTrackingAndTurning(dt, ball.position);
      this.updateProceduralAnimation(dt, false);
      this.syncVisualRoot();
      return;
    }

    if (this.tripFallTimer > 0) {
      this.tripFallTimer = Math.max(0, this.tripFallTimer - dt);
      this.poseMode = 'fall_trip';
      this.velocity.multiplyScalar(Math.exp(-8 * dt));
      this.integrateWithStepClamp(dt);
      this.hasBallPossession = false;
      this.updateBallTrackingAndTurning(dt, ball.position);
      this.updateProceduralAnimation(dt, false);
      this.syncVisualRoot();
      return;
    }

    if (this.skillStunTimer > 0) {
      this.skillStunTimer = Math.max(0, this.skillStunTimer - dt);
      this.frozenTimer = Math.max(0, this.frozenTimer - dt);
      this.poseMode = 'skill_stun';
      this.velocity.multiplyScalar(Math.exp(-10 * dt));
      this.hasBallPossession = false;
      this.updateBallTrackingAndTurning(dt, ball.position);
      this.updateProceduralAnimation(dt, false);
      this.syncVisualRoot();
      return;
    }

    if (this.frozenTimer > 0) {
      this.frozenTimer = Math.max(0, this.frozenTimer - dt);
      this.poseMode = 'skill_stun';
      this.velocity.multiplyScalar(Math.exp(-14 * dt));
      this.hasBallPossession = false;
      this.updateBallTrackingAndTurning(dt, ball.position);
      this.updateProceduralAnimation(dt, false);
      this.syncVisualRoot();
      return;
    }

    // Track forward stride lane when AI has ball possession
    if (this.hasBallPossession && worldMoveDir.lengthSq() > 0.04) {
      this.hasAimTarget = true;
      this.lastAimTargetX = this.position.x + worldMoveDir.x * 10;
      this.lastAimTargetZ = this.position.z + worldMoveDir.z * 10;
    } else {
      this.hasAimTarget = false;
    }

    if (this.poseMode !== 'throw_in_hold') {
      this.poseMode =
        this.throwInTimer > 0
          ? 'throw_in_throw'
          : this.standingTackleTimer > 0
            ? this.standingTackleIsIntercept
              ? 'intercept_lunge'
              : 'standing_tackle'
            : this.gkThrowTimer > 0
              ? 'gk_throw'
              : this.jumpTimer > 0
                ? this.role === 'GK'
                  ? 'gk_high_claim'
                  : 'aerial_jump'
                : 'normal';
    }
    let isSprinting = false;

    if (this.isDiving) {
      this.stepGoalkeeperDive(dt);
    } else if (this.isTackling) {
      this.stepSlideTackle(dt, ball, sound);
    } else {
      isSprinting = this.updateLocomotion(dt, worldMoveDir, wantsSprint, speedScale, lookYaw);
    }

    this.applyFootTouchDribble(
      dt,
      isSprinting,
      ball,
      sound,
      allowDribbleMagnet,
      false,
      undefined,
      opponents,
      opponentPossessesBall
    );

    this.updateBallTrackingAndTurning(dt, ball.position);
    this.updateProceduralAnimation(dt, isSprinting);
    this.syncVisualRoot();
  }

  /**
   * Soft Magnetic Dribble Tether (BallControl-Scaled):
   * - Attaches an invisible dynamic dribble target point ahead of the carrier's forward
   *   vector (synced subtly left/right with their running stridePhase).
   * - NEVER passively steals from an opposing ball carrier by mere proximity/touch —
   *   opponents must execute a real animated Standing Tackle / Interception Lunge or Slide Tackle!
   */
  private applyFootTouchDribble(
    dt: number,
    isSprinting: boolean,
    ball: Ball,
    sound: SoundFX,
    enabled: boolean,
    faceUpCloseControl: boolean,
    inputDir?: THREE.Vector3,
    opponents: StickmanPlayer[] = [],
    opponentPossessesBall = false
  ): void {
    if (this.skillController.isMagnetDetached) {
      return;
    }

    // 100% Unstealable GK Possession: no outfielder may dribble-steal or tether the ball while held by a GK
    if (ball.isHeldByGK) {
      this.hasBallPossession = false;
      this.wasInPossession = false;
      this.possessionGraceTimer = 0;
      return;
    }

    if (this.dribbleTouchTimer > 0) {
      this.dribbleTouchTimer = Math.max(0, this.dribbleTouchTimer - dt);
    }
    if (this.possessionGraceTimer > 0) {
      this.possessionGraceTimer = Math.max(0, this.possessionGraceTimer - dt);
    }
    if (this.cutRecoveryTimer > 0) {
      this.cutRecoveryTimer = Math.max(0, this.cutRecoveryTimer - dt);
    }
    if (this.cutTurfCooldown > 0) {
      this.cutTurfCooldown = Math.max(0, this.cutTurfCooldown - dt);
    }

    // Check whether an opposing player currently has active possession of the ball
    let oppHasActiveBall = opponentPossessesBall;
    if (!oppHasActiveBall && opponents.length > 0) {
      for (let i = 0; i < opponents.length; i++) {
        if (opponents[i].hasBallPossession) {
          oppHasActiveBall = true;
          break;
        }
      }
    }

    // Prevent "touch-to-steal" slop: if an opponent already holds possession and this player did not,
    // passive foot-dribble pickup is blocked — must win possession via an animated tackle or interception!
    if (oppHasActiveBall && !this.wasInPossession) {
      this.hasBallPossession = false;
      this.possessionGraceTimer = 0;
      return;
    }

    _toBall.subVectors(ball.position, this.position);
    const flatDist = Math.hypot(_toBall.x, _toBall.z);
    const fwdX = Math.sin(this.facingYaw);
    const fwdZ = Math.cos(this.facingYaw);
    const rightX = -fwdZ;
    const rightZ = fwdX;

    // Directional Reception Envelope:
    // Prevents magnetic behind-the-back grabs while giving a realistic foot-reach cushion in front of the receiver
    const ballFrontDot = flatDist > 0.05 ? (_toBall.x * fwdX + _toBall.z * fwdZ) / flatDist : 1.0;
    const isIncomingTeammatePass =
      !this.wasInPossession &&
      ball.lastTouchTeam === this.team &&
      ball.lastTouchPlayerId !== this.id &&
      (ball.activePassTimer > 0 || ball.lastShotTeam === null);
    const frontReachBonus = ballFrontDot > 0.15 ? 0.14 : ballFrontDot < -0.35 ? -0.14 : 0;
    const incomingPassRadius = THREE.MathUtils.clamp(1.1 + frontReachBonus, 0.96, 1.24);
    const baseControlRadius = faceUpCloseControl ? 1.1 : isSprinting ? 1.18 : 1.1;
    const controlRadius = isIncomingTeammatePass ? incomingPassRadius : baseControlRadius;
    const trappableHeight = ball.velocity.y <= 3.2 ? 1.55 : 1.02;
    const rawInZone =
      enabled &&
      !this.hasRedCard &&
      flatDist <= controlRadius &&
      ball.position.y < trappableHeight &&
      !ball.goalScoredLock &&
      !ball.outOfBoundsLock &&
      !this.isTackling &&
      !this.isDiving &&
      this.dribbleTouchCooldown <= 0;

    if (rawInZone) {
      this.possessionGraceTimer = 0.22;
      this.hasBallPossession = true;
    } else if (
      this.possessionGraceTimer > 0 &&
      enabled &&
      !this.hasRedCard &&
      flatDist < 1.38 &&
      ball.position.y < 1.48 &&
      !ball.goalScoredLock &&
      !ball.outOfBoundsLock &&
      !this.isTackling &&
      this.dribbleTouchCooldown <= 0
    ) {
      this.hasBallPossession = true;
    } else {
      this.hasBallPossession = false;
    }

    if (!this.hasBallPossession) {
      this.wasInPossession = false;
      return;
    }

    const isFirstTouch = !this.wasInPossession;
    this.wasInPossession = true;
    ball.lastTouchTeam = this.team;
    ball.lastTouchPlayerId = this.id;
    if (isFirstTouch) {
      ball.clearActivePass();
    }

    const ballCtrlNorm = THREE.MathUtils.clamp((this.impactStats.ballControl - 55) / 44, 0, 1);
    const dribbleNorm = THREE.MathUtils.clamp((this.impactStats.dribbling - 55) / 44, 0, 1);
    const controlSkill = ballCtrlNorm * 0.6 + dribbleNorm * 0.4;

    // Zero-GC nearest-opponent pressure & shielding vector
    let nearestOppDist = 99;
    let nearestOppDirX = 0;
    let nearestOppDirZ = 0;
    for (let i = 0; i < opponents.length; i++) {
      const opp = opponents[i];
      if (opp.hasRedCard) continue;
      const odx = opp.position.x - this.position.x;
      const odz = opp.position.z - this.position.z;
      const od = Math.hypot(odx, odz);
      if (od < nearestOppDist) {
        nearestOppDist = od;
        if (od > 0.001) {
          nearestOppDirX = odx / od;
          nearestOppDirZ = odz / od;
        }
      }
    }

    const playerSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    const inputLenEarly = inputDir ? Math.hypot(inputDir.x, inputDir.z) : 0;

    // Context-Aware First-Touch Reception (depends on relative incoming speed, player movement, BallControl & pressure):
    // - Stationary receiver absorbing a fast pass: soft foot-trap cushioning deadening ball into control pocket (no violent bounce)
    // - Running receiver meeting a pass/through ball: smooth directional touch into stride/inputDir without losing momentum!
    const incomingSpeed = Math.hypot(ball.velocity.x, ball.velocity.z);
    const relSpeed = Math.hypot(ball.velocity.x - this.velocity.x, ball.velocity.z - this.velocity.z);
    const wasAirborne = ball.position.y > ball.radius + 0.16;

    if (wasAirborne && isFirstTouch) {
      const airSettle = THREE.MathUtils.clamp(0.14 + (1 - ballCtrlNorm) * 0.14 + (isSprinting ? 0.08 : 0), 0.12, 0.36);
      const targetDirX =
        inputLenEarly > 0.14 ? inputDir!.x / inputLenEarly : playerSpeed > 0.8 ? this.velocity.x / playerSpeed : fwdX;
      const targetDirZ =
        inputLenEarly > 0.14 ? inputDir!.z / inputLenEarly : playerSpeed > 0.8 ? this.velocity.z / playerSpeed : fwdZ;
      const carrySpd = playerSpeed > 1.0 ? Math.max(playerSpeed * 1.04, 2.2) : 0.9;
      ball.velocity.y = Math.min(0, ball.velocity.y * 0.12);
      ball.velocity.x = ball.velocity.x * airSettle + targetDirX * carrySpd * (1 - airSettle);
      ball.velocity.z = ball.velocity.z * airSettle + targetDirZ * carrySpd * (1 - airSettle);
      ball.spin.multiplyScalar(0.25);
      sound.playBounce(1.5);
    } else if (wasAirborne) {
      ball.velocity.y = Math.min(0, ball.velocity.y * 0.16);
      const airDamp = 0.22 + (1 - ballCtrlNorm) * 0.14;
      ball.velocity.x = ball.velocity.x * airDamp + this.velocity.x * (1 - airDamp);
      ball.velocity.z = ball.velocity.z * airDamp + this.velocity.z * (1 - airDamp);
    } else if (isFirstTouch && incomingSpeed > 2.4) {
      const speedStress = THREE.MathUtils.clamp((relSpeed - 6.0) / 11.0, 0, 1);
      const pressureFactor = nearestOppDist < 2.5 ? (1 - nearestOppDist / 2.5) * 0.14 : 0;
      const sprintFactor = isSprinting ? 0.09 : 0;
      const escapePush = nearestOppDist < 2.6 && (nearestOppDirX !== 0 || nearestOppDirZ !== 0) ? 0.85 : 0;

      // Determine desired first-touch exit direction (user live input > current running stride > facing forward)
      let exitDirX = fwdX;
      let exitDirZ = fwdZ;
      if (inputLenEarly > 0.14) {
        exitDirX = inputDir!.x / inputLenEarly;
        exitDirZ = inputDir!.z / inputLenEarly;
      } else if (playerSpeed > 1.1) {
        exitDirX = this.velocity.x / playerSpeed;
        exitDirZ = this.velocity.z / playerSpeed;
      }

      if (playerSpeed < 1.25 && inputLenEarly <= 0.16) {
        // STATIONARY RECEPTION: absorb fast driven passes smoothly into control pocket (0.45–0.72m ahead)
        const pocketX = this.position.x + fwdX * 0.48 - nearestOppDirX * (escapePush * 0.28);
        const pocketZ = this.position.z + fwdZ * 0.48 - nearestOppDirZ * (escapePush * 0.28);
        // Residual carry scales with relative ball speed, BallControl & pressure (capped so it NEVER ricochets away!)
        const carryFrac = THREE.MathUtils.clamp(
          0.08 + (1 - ballCtrlNorm) * 0.12 + speedStress * 0.11 + pressureFactor,
          0.08,
          0.32
        );
        const rawX = ball.velocity.x * carryFrac + (pocketX - ball.position.x) * 2.8;
        const rawZ = ball.velocity.z * carryFrac + (pocketZ - ball.position.z) * 2.8;
        const maxSettleSpd = THREE.MathUtils.lerp(2.2, 3.8, speedStress * 0.65 + (1 - ballCtrlNorm) * 0.35);
        const rLen = Math.hypot(rawX, rawZ);
        if (rLen > maxSettleSpd) {
          ball.velocity.x = (rawX / rLen) * maxSettleSpd;
          ball.velocity.z = (rawZ / rLen) * maxSettleSpd;
        } else {
          ball.velocity.x = rawX;
          ball.velocity.z = rawZ;
        }
      } else {
        // RUNNING / TURNING RECEPTION: smooth touch in stride!
        // Measure how sharply the player is redirecting relative to ball momentum (0 = same direction in stride, 1 = sharp cut)
        const inNx = ball.velocity.x / incomingSpeed;
        const inNz = ball.velocity.z / incomingSpeed;
        const redirectAwkward = THREE.MathUtils.clamp((1 - (inNx * exitDirX + inNz * exitDirZ)) * 0.5, 0, 1);
        const residualFrac = THREE.MathUtils.clamp(
          0.1 + (1 - ballCtrlNorm) * 0.13 + speedStress * 0.1 + redirectAwkward * 0.08 + sprintFactor + pressureFactor,
          0.1,
          0.38
        );
        const strideCarrySpd = Math.max(
          playerSpeed * (isSprinting ? 1.12 : 1.05),
          inputLenEarly > 0.16 ? 2.6 : 1.8
        );
        const desiredVx = exitDirX * strideCarrySpd - nearestOppDirX * escapePush;
        const desiredVz = exitDirZ * strideCarrySpd - nearestOppDirZ * escapePush;
        ball.velocity.x = ball.velocity.x * residualFrac + desiredVx * (1 - residualFrac);
        ball.velocity.z = ball.velocity.z * residualFrac + desiredVz * (1 - residualFrac);
      }
      ball.velocity.y = 0;
      ball.spin.multiplyScalar(0.3);
      sound.playBounce(1.3);
    }

    const speedRatio = THREE.MathUtils.clamp(playerSpeed / Math.max(4.5, this.baseRunSpeed * this.sprintMultiplier), 0, 1);

    // Context-Aware Shielding & Pull-Back Control:
    // When deliberately pulling stick backward/sideways, place ball on the safe side away from nearest defender
    // while keeping it physically stealable on strong tackles or poor turns (no unstealable magnet).
    let shieldSide = this.dribbleFootSide;
    if (nearestOppDirX !== 0 || nearestOppDirZ !== 0) {
      const oppRightDot = nearestOppDirX * rightX + nearestOppDirZ * rightZ;
      shieldSide = oppRightDot >= 0 ? -1 : 1; // Keep ball on opposite hip from defender
    }

    const inputLen = inputDir ? Math.hypot(inputDir.x, inputDir.z) : 0;
    const alignInputFwd =
      inputLen > 0.1 ? (inputDir!.x * fwdX + inputDir!.z * fwdZ) / inputLen : 1.0;
    const isPullingBackOrShielding = inputLen > 0.15 && (alignInputFwd < -0.2 || (alignInputFwd < 0.25 && nearestOppDist < 2.4));

    if (isPullingBackOrShielding && !isSprinting) {
      const dxIn = inputDir!.x / inputLen;
      const dzIn = inputDir!.z / inputLen;
      const safeDist = THREE.MathUtils.lerp(0.56, 0.44, controlSkill);
      const shieldX = this.position.x + dxIn * safeDist + rightX * (shieldSide * 0.18);
      const shieldZ = this.position.z + dzIn * safeDist + rightZ * (shieldSide * 0.18);
      const steerRate = THREE.MathUtils.lerp(7.5, 13.5, controlSkill);
      const alpha = 1 - Math.exp(-steerRate * dt);
      ball.velocity.x = THREE.MathUtils.lerp(
        ball.velocity.x,
        this.velocity.x * 1.02 + (shieldX - ball.position.x) * 6.8,
        alpha
      );
      ball.velocity.z = THREE.MathUtils.lerp(
        ball.velocity.z,
        this.velocity.z * 1.02 + (shieldZ - ball.position.z) * 6.8,
        alpha
      );
      if (ball.velocity.y < 0) ball.velocity.y = 0;
      return;
    }

    // Dynamic Sprint & Dribble Touch Separation:
    // Scales continuously from player velocity, sprint state, direction change, BallControl/Dribbling,
    // defender pressure, and ball velocity — NEVER a single fixed distance!
    const pressureTighten = nearestOppDist < 2.8 ? (1 - nearestOppDist / 2.8) * 0.14 : 0;
    const turnTighten = alignInputFwd < 0.65 ? (0.65 - alignInputFwd) * 0.18 : 0;
    const ballSpeedNow = Math.hypot(ball.velocity.x, ball.velocity.z);
    const speedExtension = speedRatio * THREE.MathUtils.lerp(0.32, 0.2, controlSkill);
    const sprintExtension = isSprinting ? THREE.MathUtils.lerp(0.28, 0.16, controlSkill) : 0;
    const dynamicPocket = THREE.MathUtils.clamp(
      (faceUpCloseControl ? 0.44 : 0.49) + speedExtension + sprintExtension - pressureTighten - turnTighten,
      0.42,
      isSprinting ? 0.96 : 0.72
    );

    const strideSway =
      playerSpeed > 0.4
        ? Math.sin(this.stridePhase) * (faceUpCloseControl ? 0.06 : 0.11) + (nearestOppDist < 2.5 ? shieldSide * 0.12 : 0)
        : shieldSide * 0.09;

    const pocketX = this.position.x + fwdX * dynamicPocket + rightX * strideSway;
    const pocketZ = this.position.z + fwdZ * dynamicPocket + rightZ * strideSway;
    const errX = pocketX - ball.position.x;
    const errZ = pocketZ - ball.position.z;

    // Stationary / Close-Shielding Cushioning
    if (playerSpeed < 0.45) {
      const cushion = Math.exp(-(8.5 + ballCtrlNorm * 4.5) * dt);
      const steerGain = THREE.MathUtils.lerp(5.2, 8.6, ballCtrlNorm);
      ball.velocity.x = ball.velocity.x * cushion + errX * steerGain * dt * 8.0;
      ball.velocity.z = ball.velocity.z * cushion + errZ * steerGain * dt * 8.0;
      return;
    }

    // Smooth Sharp-Turn Ball Hook (90°–180° cuts without clunky freezes or teleports)
    const alignmentDot =
      ballSpeedNow > 1.0 ? (ball.velocity.x * fwdX + ball.velocity.z * fwdZ) / ballSpeedNow : 1.0;

    if (alignmentDot < 0.22 && this.cutRecoveryTimer <= 0 && ballSpeedNow > 1.6) {
      this.cutRecoveryTimer = 0.15;
      if (this.cutTurfCooldown <= 0) {
        this.cutTurfCooldown = 0.35;
        this.onTurfBurst?.(this.position.x, this.position.z, -fwdX, -fwdZ, 6, 0.8);
      }
    }

    if (this.cutRecoveryTimer > 0) {
      const hookX = this.position.x + fwdX * 0.52 + rightX * (shieldSide * 0.12);
      const hookZ = this.position.z + fwdZ * 0.52 + rightZ * (shieldSide * 0.12);
      const hookAlpha = 1 - Math.exp(-(11.5 + controlSkill * 6.5) * dt);
      ball.velocity.x = THREE.MathUtils.lerp(
        ball.velocity.x,
        this.velocity.x * 1.04 + (hookX - ball.position.x) * 7.2,
        hookAlpha
      );
      ball.velocity.z = THREE.MathUtils.lerp(
        ball.velocity.z,
        this.velocity.z * 1.04 + (hookZ - ball.position.z) * 7.2,
        hookAlpha
      );
      if (ball.velocity.y < 0) ball.velocity.y = 0;
      return;
    }

    // Stride-Synced Foot Touches scaled dynamically by velocity & skill
    if (this.dribbleTouchTimer <= 0 && flatDist <= controlRadius + 0.12) {
      const baseInterval = faceUpCloseControl ? 0.13 : isSprinting ? 0.2 : 0.17;
      this.dribbleTouchTimer = baseInterval * (1.1 - dribbleNorm * 0.22);
      this.dribbleFootSide = this.dribbleFootSide === 1 ? -1 : 1;

      if (isSprinting) {
        const pushMult = THREE.MathUtils.lerp(1.13, 1.07, controlSkill);
        const pushSpeed = Math.max(3.6, playerSpeed * pushMult);
        ball.velocity.x = fwdX * pushSpeed + errX * 4.2;
        ball.velocity.z = fwdZ * pushSpeed + errZ * 4.2;
        if (ball.velocity.y < 0) ball.velocity.y = 0;
        sound.playBounce(1.1);
      } else {
        const touchLead = faceUpCloseControl ? 1.04 : 1.09;
        const pullGain = THREE.MathUtils.lerp(4.4, 7.0, controlSkill);
        ball.velocity.x = this.velocity.x * touchLead + errX * pullGain;
        ball.velocity.z = this.velocity.z * touchLead + errZ * pullGain;
        if (ball.velocity.y < 0) ball.velocity.y = 0;
      }
    } else {
      const gentleRate = isSprinting
        ? THREE.MathUtils.lerp(5.8, 9.6, controlSkill)
        : THREE.MathUtils.lerp(4.8, 8.8, controlSkill);
      const alpha = 1 - Math.exp(-gentleRate * dt);
      ball.velocity.x = THREE.MathUtils.lerp(
        ball.velocity.x,
        this.velocity.x * 1.03 + errX * (isSprinting ? 5.2 : 4.8),
        alpha
      );
      ball.velocity.z = THREE.MathUtils.lerp(
        ball.velocity.z,
        this.velocity.z * 1.03 + errZ * (isSprinting ? 5.2 : 4.8),
        alpha
      );
    }
  }

  /**
   * Hierarchical 3-layer humanoid turning & ball tracking:
   * 1) Head (neckGroup) turns first toward ball (max +-55 deg yaw, +-20 deg pitch)
   * 2) Upper Torso / Shoulders (torsoGroup) counter-rotates smoothly (35% of head turn)
   * 3) Pelvis & Root Body (rootGroup): when stationary/jogging slowly and ball moves past +-45 deg,
   *    smoothly pivots the entire body with subtle foot-shuffle step animation!
   */
  private updateBallTrackingAndTurning(dt: number, ballPos: THREE.Vector3): void {
    if (this.isTackling || this.isDiving) {
      this.headTrackYaw = THREE.MathUtils.lerp(this.headTrackYaw, 0, 1 - Math.exp(-12 * dt));
      this.headTrackPitch = THREE.MathUtils.lerp(this.headTrackPitch, 0, 1 - Math.exp(-12 * dt));
      this.torsoTrackYaw = THREE.MathUtils.lerp(this.torsoTrackYaw, 0, 1 - Math.exp(-12 * dt));
      this.shuffleAnimAmount = THREE.MathUtils.lerp(this.shuffleAnimAmount, 0, 1 - Math.exp(-12 * dt));
      return;
    }

    // Smooth Ball & Target Head Tracking (max ±50° = 0.873 rad yaw, ±18° = 0.314 rad pitch):
    // - Defending / Receiving: look directly at the ball
    // - In Possession: scan smoothly toward the target passing / shooting lane
    const trackLane = this.hasBallPossession && this.hasAimTarget;
    const targetWorldX = trackLane ? this.lastAimTargetX : ballPos.x;
    const targetWorldY = trackLane ? 1.25 : ballPos.y;
    const targetWorldZ = trackLane ? this.lastAimTargetZ : ballPos.z;

    const dx = targetWorldX - this.position.x;
    const dz = targetWorldZ - this.position.z;
    const flatDist = Math.hypot(dx, dz);
    const speed = Math.hypot(this.velocity.x, this.velocity.z);

    let targetHeadYaw = 0;
    let targetHeadPitch = 0;
    let shuffleGoal = 0;

    if (flatDist > 0.25) {
      const worldAngleToTarget = Math.atan2(dx, dz);
      let relYaw = worldAngleToTarget - this.facingYaw;
      while (relYaw > Math.PI) relYaw -= Math.PI * 2;
      while (relYaw < -Math.PI) relYaw += Math.PI * 2;

      // Concentrated Ball Lock: always keep eyes, shoulders, and body smoothly oriented toward the live ball
      if (!trackLane && speed < 3.6 && Math.abs(relYaw) > 0.16 && !this.isChargingShot) {
        const pivotSpeed = speed < 1.2 ? 10.2 : 6.8;
        const turnAlpha = 1 - Math.exp(-pivotSpeed * dt);
        this.facingYaw += relYaw * turnAlpha;
        shuffleGoal = THREE.MathUtils.clamp(Math.abs(relYaw) / Math.PI, 0.14, 0.92);
        relYaw = worldAngleToTarget - this.facingYaw;
        while (relYaw > Math.PI) relYaw -= Math.PI * 2;
        while (relYaw < -Math.PI) relYaw += Math.PI * 2;
      }

      // Layer 1: Head locks cleanly onto the ball up to ±56° (0.98 rad) yaw and ±20° (0.35 rad) pitch
      targetHeadYaw = THREE.MathUtils.clamp(relYaw, -0.98, 0.98);
      const dy = targetWorldY - 1.55;
      targetHeadPitch = THREE.MathUtils.clamp(-Math.atan2(dy, flatDist), -0.35, 0.35);
    }

    // Layer 2: Upper Torso opens 38% toward the ball for alert athletic concentration
    const targetTorsoYaw = targetHeadYaw * 0.38;

    // Bank torso visibly inward into sharp turns (amplified slightly during 0.18s turn-struggle balance)
    let yawDelta = this.facingYaw - this.prevFacingYaw;
    while (yawDelta > Math.PI) yawDelta -= Math.PI * 2;
    while (yawDelta < -Math.PI) yawDelta += Math.PI * 2;
    this.prevFacingYaw = this.facingYaw;
    const yawRate = dt > 0 ? yawDelta / dt : 0;
    const struggleBoost = this.cutRecoveryTimer > 0 ? 1.3 : 1.0;
    const targetTurnLean = THREE.MathUtils.clamp(
      -yawRate * 0.048 * Math.min(1, speed / 3.4) * struggleBoost,
      -0.32,
      0.32
    );

    const trackAlpha = 1 - Math.exp(-9.5 * dt);
    this.headTrackYaw = THREE.MathUtils.lerp(this.headTrackYaw, targetHeadYaw, trackAlpha);
    this.headTrackPitch = THREE.MathUtils.lerp(this.headTrackPitch, targetHeadPitch, trackAlpha);
    this.torsoTrackYaw = THREE.MathUtils.lerp(this.torsoTrackYaw, targetTorsoYaw, trackAlpha);
    this.turnLeanRoll = THREE.MathUtils.lerp(this.turnLeanRoll, targetTurnLean, trackAlpha);
    this.shuffleAnimAmount = THREE.MathUtils.lerp(this.shuffleAnimAmount, shuffleGoal, trackAlpha);
  }

  private stepSlideTackle(dt: number, ball: Ball, sound: SoundFX): void {
    this.tackleTimer -= dt;
    const decay = Math.exp(-3.0 * dt);
    this.velocity.multiplyScalar(decay);
    this.integrateWithStepClamp(dt, Math.max(10.2, this.getMaxSprintSpeed()));

    // Continuous grass/turf particle spray along the committed slide path
    if (Math.random() < 0.62) {
      this.onTurfBurst?.(this.position.x, this.position.z, -this.tackleDir.x, -this.tackleDir.z, 4, 0.82);
    }

    // Extended leading boot hitbox checks clean ball contact FIRST
    if (this.tackleTimer > 0.04 && !ball.isHeldByGK && !ball.goalScoredLock && !ball.outOfBoundsLock) {
      const bootX = this.position.x + this.tackleDir.x * 0.72;
      const bootZ = this.position.z + this.tackleDir.z * 0.72;
      const distBoot = Math.hypot(ball.position.x - bootX, ball.position.z - bootZ);
      const distBody = Math.hypot(ball.position.x - this.position.x, ball.position.z - this.position.z);
      if ((distBoot <= 0.82 || distBody <= 0.92) && ball.position.y < 0.85) {
        this.slideHitBallFirst = true;
        // Clean ball hook/poke away without foul
        _kickVel.set(this.tackleDir.x * 12.2, 1.3, this.tackleDir.z * 12.2);
        ball.kick(_kickVel, undefined, this.team, this.id);
        this.dribbleTouchCooldown = 0.28;
        this.onTurfBurst?.(ball.position.x, ball.position.z, this.tackleDir.x, this.tackleDir.z, 12, 1.15);
        sound.playKick(0.48);
      }
    }

    if (this.tackleTimer <= 0) {
      this.isTackling = false;
      this.tackleTimer = 0;
      // Recovery Window: if slide tackle missed completely, take 0.55s to scramble back to feet
      if (!this.slideHitBallFirst) {
        this.slideRecoveryTimer = 0.55;
        this.poseMode = 'slide_recovery';
      }
    }
  }

  private stepGoalkeeperDive(dt: number): void {
    this.diveTimer -= dt;
    const progress = 1 - Math.max(0, this.diveTimer) / this.diveDuration;
    const speedFade = Math.max(0.05, 1 - progress * 1.25);
    this.position.x = THREE.MathUtils.clamp(
      this.position.x + this.diveVel.x * speedFade * dt,
      -5.5,
      5.5
    );
    this.velocity.set(this.diveVel.x * speedFade, 0, 0);

    if (this.diveTimer <= 0) {
      this.isDiving = false;
      this.diveTimer = 0;
      this.velocity.set(0, 0, 0);
    }
  }

  private updateLocomotion(
    dt: number,
    worldMoveDir: THREE.Vector3,
    wantsSprintInput: boolean,
    speedScale: number,
    overrideLookYaw: number | null = null
  ): boolean {
    const hasMoveInput = worldMoveDir.lengthSq() > 0.001;

    const wantsSprint = wantsSprintInput && hasMoveInput && !this.sprintExhaustedLock;
    const isSprinting = wantsSprint && this.stamina > 0.5;

    const stickMagForStam = Math.min(1, Math.hypot(worldMoveDir.x, worldMoveDir.z));
    if (isSprinting) {
      // Exertion-proportional sprint drain
      this.stamina = Math.max(0, this.stamina - 7.5 * dt);
      this.staminaRegenDelay = 0.75;
      if (this.stamina <= 0.5) {
        this.sprintExhaustedLock = true;
      }
    } else if (hasMoveInput && stickMagForStam >= 0.55) {
      // Active jogging causes gentle gradual exertion drain
      this.stamina = Math.max(0, this.stamina - 0.9 * dt);
      if (this.staminaRegenDelay > 0) this.staminaRegenDelay -= dt * 0.5;
    } else {
      // Walking or standing recovers stamina organically
      if (this.staminaRegenDelay > 0) {
        this.staminaRegenDelay -= dt;
      } else {
        const recoverRate = hasMoveInput ? 4.8 : 8.5;
        this.stamina = Math.min(100, this.stamina + recoverRate * dt);
        if (this.sprintExhaustedLock && this.stamina >= 16) {
          this.sprintExhaustedLock = false;
        }
      }
    }

    const sprintStatScale = 0.88 + (this.impactStats.sprintSpeed / 99) * 0.2;
    const accelStatScale = 0.84 + (this.impactStats.acceleration / 99) * 0.26;
    const stickMag = Math.min(1, Math.hypot(worldMoveDir.x, worldMoveDir.z));
    // Faster athletic speeds: walk=3.8, jog=6.2, dribble=7.4, sprint=8.4 m/s
    const baseDesired =
      stickMag < 0.55
        ? THREE.MathUtils.lerp(this.walkSpeed, this.baseRunSpeed, stickMag / 0.55)
        : this.baseRunSpeed;
    const activeSprintMult = this.hasBallPossession
      ? this.dribbleSprintSpeed / this.baseRunSpeed
      : this.sprintMultiplier;
    const struggleDip =
      this.tackleMissRecoveryTimer > 0
        ? 0.56
        : this.dispossessStaggerTimer > 0
          ? 0.72
          : this.cutRecoveryTimer > 0
            ? 0.78
            : 1.0;
    const maxSpeed =
      baseDesired *
      speedScale *
      sprintStatScale *
      struggleDip *
      (isSprinting && this.tackleMissRecoveryTimer <= 0 ? activeSprintMult : 1.0);
    const chargeSpeedFactor = this.isChargingShot ? 0.85 : 1.0;

    if (hasMoveInput) {
      const inputLen = Math.hypot(worldMoveDir.x, worldMoveDir.z) || 1;
      const dirX = worldMoveDir.x / inputLen;
      const dirZ = worldMoveDir.z / inputLen;

      // Newtonian Momentum, Inertia & Turning Resistance on 90°–180° cuts
      const curSpd = Math.hypot(this.velocity.x, this.velocity.z);
      let cutSpeedScale = 1.0;
      if (curSpd > 1.4) {
        const alignDot = (this.velocity.x * dirX + this.velocity.z * dirZ) / curSpd;
        if (alignDot < 0.55) {
          const agilityNorm = THREE.MathUtils.clamp((this.impactStats.agility - 55) / 44, 0, 1);
          const balanceNorm = THREE.MathUtils.clamp((this.impactStats.balance - 55) / 44, 0, 1);
          const turnSeverity = THREE.MathUtils.clamp((0.55 - alignDot) / 1.55, 0, 1);
          // Carry slight forward inertia while planting outside foot and braking cleanly
          const brakeDamp = Math.exp(-(5.2 + turnSeverity * 8.5) * dt);
          this.velocity.x *= brakeDamp;
          this.velocity.z *= brakeDamp;
          cutSpeedScale = 1.0 - turnSeverity * (0.42 - (agilityNorm * 0.12 + balanceNorm * 0.1));
          if (turnSeverity > 0.45 && curSpd > 3.6 && this.cutTurfCooldown <= 0) {
            this.cutTurfCooldown = 0.4;
            this.onTurfBurst?.(this.position.x, this.position.z, -dirX, -dirZ, 6, 0.8);
          }
        }
      }

      const targetVx = dirX * maxSpeed * chargeSpeedFactor * cutSpeedScale;
      const targetVz = dirZ * maxSpeed * chargeSpeedFactor * cutSpeedScale;
      const blend = 1 - Math.exp(-this.accelRate * accelStatScale * (isSprinting ? 0.82 : 1.0) * dt);
      this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, targetVx, blend);
      this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, targetVz, blend);

      const targetYaw = overrideLookYaw !== null ? overrideLookYaw : Math.atan2(dirX, dirZ);
      this.dampFacingYaw(targetYaw, dt, isSprinting);
    } else {
      const decelAlpha = 1 - Math.exp(-this.decelRate * dt);
      this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, 0, decelAlpha);
      this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, 0, decelAlpha);
      if (this.velocity.lengthSq() < 0.002) {
        this.velocity.set(0, 0, 0);
      }
      if (overrideLookYaw !== null) {
        this.dampFacingYaw(overrideLookYaw, dt, false);
      }
    }

    this.integrateWithStepClamp(dt);
    return isSprinting;
  }

  private dampFacingYaw(targetYaw: number, dt: number, widenTurnRadius = false): void {
    const angleDiff = wrapAngleRad(targetYaw - this.facingYaw);
    const agilityNorm = THREE.MathUtils.clamp((this.impactStats.agility - 55) / 44, 0, 1);
    const maxTurnRate = THREE.MathUtils.lerp(6.0, 10.8, agilityNorm) * (widenTurnRadius ? 0.68 : 1.0);
    const turnLambda = this.turnDampLambda * (0.86 + agilityNorm * 0.28) * (widenTurnRadius ? 0.68 : 1.06);
    const desiredStep = angleDiff * (1 - Math.exp(-turnLambda * dt));
    const maxStep = maxTurnRate * dt;
    this.facingYaw += THREE.MathUtils.clamp(desiredStep, -maxStep, maxStep);
  }

  /**
   * Weak Foot Physics (1★ to 5★):
   * Determines whether striking toward aimDir uses the non-dominant foot, returning
   * angular error cone (radians) and power multiplier inversely scaled by WeakFoot rating.
   */
  private computeWeakFootImpact(aimDirX: number, aimDirZ: number): { angleErrorRad: number; powerScale: number } {
    const fwdX = Math.sin(this.facingYaw);
    const fwdZ = Math.cos(this.facingYaw);
    const rightX = -fwdZ;
    const rightZ = fwdX;
    const lateralAim = aimDirX * rightX + aimDirZ * rightZ;

    // Shooting/passing across the non-dominant side triggers weak-foot physics
    const usingWeakFoot =
      (this.impactStats.dominantFoot === 'Right' && lateralAim < -0.25) ||
      (this.impactStats.dominantFoot === 'Left' && lateralAim > 0.25);

    if (!usingWeakFoot) {
      return { angleErrorRad: 0, powerScale: 1.0 };
    }

    // 5★ = near-zero penalty; 2★ = noticeable sway & power drop
    const penaltyFactor = (5 - this.impactStats.weakFoot) / 4; // 0.0 (5★) .. 1.0 (1★)
    const maxConeRad = penaltyFactor * THREE.MathUtils.degToRad(9.5);
    const angleErrorRad = (Math.random() * 2 - 1) * maxConeRad;
    const powerScale = 1 - penaltyFactor * 0.16;
    return { angleErrorRad, powerScale };
  }

  private findLeadingPassReceiver(
    aimDir: THREE.Vector3,
    teammates: StickmanPlayer[]
  ): StickmanPlayer | null {
    let best: StickmanPlayer | null = null;
    let bestScore = -Infinity;

    for (const mate of teammates) {
      if (mate === this || mate.role === 'GK') continue;
      const dx = mate.position.x - this.position.x;
      const dz = mate.position.z - this.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 2.2 || dist > 42) continue;

      const dot = (dx * aimDir.x + dz * aimDir.z) / dist;
      if (dot > 0.28) {
        const score = dot * 26 - dist * 0.35;
        if (score > bestScore) {
          bestScore = score;
          best = mate;
        }
      }
    }
    return best;
  }

  private handleUserBallInteraction(
    dt: number,
    input: InputState,
    worldMoveDir: THREE.Vector3,
    ball: Ball,
    sound: SoundFX,
    isSprinting: boolean,
    teammates: StickmanPlayer[],
    homeAttacksNorth: boolean,
    setPieceHold: boolean,
    setPieceType?: SetPieceType,
    setPieceTarget?: THREE.Vector3,
    opponents: StickmanPlayer[] = []
  ): PlayerStepResult {
    const result: PlayerStepResult = {
      passedDirection: null,
      passReceiver: null,
      passAttempted: false,
      shotTaken: false,
      shotOnTarget: false,
      fakeShotTriggered: false,
      skillMoveTriggered: false,
      clearedBall: false,
      tackleAttempted: false,
    };

    if (this.dribbleTouchCooldown > 0) {
      this.dribbleTouchCooldown -= dt;
    }

    if (this.isTackling) {
      this.hasBallPossession = false;
      return result;
    }

    const fwdX = Math.sin(this.facingYaw);
    const fwdZ = Math.cos(this.facingYaw);
    _forward.set(fwdX, 0, fwdZ);
    const rightX = -fwdZ;
    const rightZ = fwdX;
    const steerRight = worldMoveDir.x * rightX + worldMoveDir.z * rightZ;

    if (!setPieceHold) {
      this.applyFootTouchDribble(dt, isSprinting, ball, sound, true, input.faceUpDribble, worldMoveDir, opponents);
    }

    // Sync on-demand overhead power bar state directly from InputManager
    this.isChargingShot = input.chargingAction !== 'none';
    this.shotPower = input.chargePower;

    _toBall.subVectors(ball.position, this.position);
    const flatDist = Math.hypot(_toBall.x, _toBall.z);
    const jumpReachY = 1.48 + ((this.impactStats.jumping - 60) / 39) * 0.65 + (this.impactStats.heightMeters - 1.8) * 0.5;
    const isAerialBall = !setPieceHold && ball.position.y > 0.65;
    const canStrikeBall =
      !ball.isHeldByGK &&
      (setPieceHold || flatDist <= (isAerialBall ? 1.85 : 1.62)) &&
      ball.position.y < jumpReachY &&
      !ball.goalScoredLock &&
      !ball.outOfBoundsLock;

    const aimDir = worldMoveDir.lengthSq() > 0.04 ? worldMoveDir : _forward;
    const curveStatScale = 0.72 + ((this.impactStats.curve - 50) / 49) * 0.68;
    const crossStatScale = 0.85 + ((this.impactStats.crossing - 50) / 49) * 0.3;

    // Teammate-Locked Parabolic Set-Piece Delivery (Corner Kick / Throw-in / Goal Kick)
    // Solves exact ballistic flight time so the ball lands directly at the locked teammate's dot!
    if (
      setPieceHold &&
      setPieceTarget &&
      (setPieceType === 'Corner Kick' || setPieceType === 'Throw-in' || setPieceType === 'Goal Kick') &&
      (input.passReleased || input.throughReleased || input.shootReleased || input.clearReleased)
    ) {
      const rawPower = input.passReleased
        ? input.passPower
        : input.throughReleased
          ? input.throughPower
          : input.clearReleased
            ? input.clearPower
            : input.shootPower;
      const power = THREE.MathUtils.clamp(rawPower, 0.25, 1.0);
      const dx = setPieceTarget.x - ball.position.x;
      const dz = setPieceTarget.z - ball.position.z;
      const dist = Math.hypot(dx, dz) || 1;
      const nx = dx / dist;
      const nz = dz / dist;
      const g = Math.abs(ball.gravityAccel);

      if (setPieceType === 'Throw-in') {
        this.triggerThrowInAnim();
      } else {
        this.triggerKickAnim();
      }
      this.facingYaw = Math.atan2(nx, nz);

      if (setPieceType === 'Corner Kick') {
        // Floating parabolic inswinger/outswinger with natural hang-time for headers & volleys
        const flightTime = THREE.MathUtils.clamp(dist / THREE.MathUtils.lerp(10.0, 13.6, power), 1.02, 1.72);
        const horizSpeed = Math.min(14.2, (dist / flightTime) * 1.04);
        const loftVy = THREE.MathUtils.clamp(0.5 * g * flightTime, 7.2, 10.4);
        const cornerSign = Math.sign(ball.position.x || 1);
        _kickVel.set(nx * horizSpeed, loftVy, nz * horizSpeed);
        _kickSpin.set(0, -cornerSign * 8.2 * curveStatScale, 0);
        ball.kick(_kickVel, _kickSpin, this.team, this.id);
      } else if (setPieceType === 'Throw-in') {
        // Authentic two-handed overhead throw-in released cleanly from overhead hand height (1.88m)
        const longThrowBonus = this.impactStats.longThrow ? 1.14 : 1.0;
        const horizSpeed = THREE.MathUtils.clamp(THREE.MathUtils.lerp(7.8, 11.4, power) * longThrowBonus, 7.4, 12.2);
        const flightTime = THREE.MathUtils.clamp(dist / horizSpeed, 0.42, 1.24);
        const releaseY = 1.88;
        const targetRecvY = 0.55;
        const loftVy = THREE.MathUtils.clamp((targetRecvY - releaseY + 0.5 * g * flightTime * flightTime) / flightTime, 0.8, 3.8);
        ball.position.set(this.position.x + nx * 0.35, releaseY, this.position.z + nz * 0.35);
        _kickVel.set(nx * horizSpeed, loftVy, nz * horizSpeed);
        ball.kick(_kickVel, undefined, this.team, this.id);
      } else {
        // Law 16 Goalkeeper Goal Kick: crisp short build-up OR floating parabolic aerial delivery
        const isShortBuildUp = input.passReleased === 'ground' && dist < 24;
        if (isShortBuildUp) {
          const spd = THREE.MathUtils.clamp(dist * 0.52 + 4.0, 8.2, 12.6);
          _kickVel.set(nx * spd, 0.45, nz * spd);
        } else {
          const kickingScale = 0.92 + ((this.impactStats.kicking - 50) / 49) * 0.14;
          const flightTime = THREE.MathUtils.clamp(
            dist / (THREE.MathUtils.lerp(10.4, 14.5, power) * kickingScale),
            1.12,
            1.88
          );
          const horizSpeed = Math.min(15.2, (dist / flightTime) * 1.05);
          const loftVy = THREE.MathUtils.clamp(0.5 * g * flightTime, 7.4, 10.8);
          _kickVel.set(nx * horizSpeed, loftVy, nz * horizSpeed);
        }
        ball.kick(_kickVel, undefined, this.team, this.id);
      }

      this.dribbleTouchCooldown = 0.36;
      this.possessionGraceTimer = 0;
      result.passAttempted = true;
      result.consumedBufferedKick = true;
      result.passedDirection = new THREE.Vector3(nx, 0, nz);
      sound.playKick(0.45 + power * 0.45);
      return result;
    }

    // 1. PASS (Cone-Assisted ±26° PassingSystem + 0.12s Plant-Before-Kick pivot if >55° off-angle)
    if (input.passReleased && canStrikeBall) {
      const power = THREE.MathUtils.clamp(input.passPower, 0.2, 1.0);
      const targetYaw = Math.atan2(aimDir.x, aimDir.z);
      if (!setPieceHold && !isAerialBall && Math.abs(wrapAngleRad(targetYaw - this.facingYaw)) > 0.96) {
        this.pendingKick = {
          timer: 0.12,
          duration: 0.12,
          targetYaw,
          action: 'pass',
          passKind: input.passReleased,
          power,
          aimDir: aimDir.clone(),
          steerRight,
          isAerial: false,
        };
        result.consumedBufferedKick = true;
        return result;
      }
      const res = this.executePass(input.passReleased, power, aimDir, steerRight, isAerialBall, ball, sound, teammates, opponents);
      res.consumedBufferedKick = true;
      return res;
    }

    // 2. THROUGH BALL (Cone-Assisted ±26° Stride-Leading Through Engine)
    if (input.throughReleased && canStrikeBall) {
      const power = THREE.MathUtils.clamp(input.throughPower, 0.25, 1.0);
      const targetYaw = Math.atan2(aimDir.x, aimDir.z);
      if (!setPieceHold && !isAerialBall && Math.abs(wrapAngleRad(targetYaw - this.facingYaw)) > 0.96) {
        this.pendingKick = {
          timer: 0.12,
          duration: 0.12,
          targetYaw,
          action: 'through',
          throughKind: input.throughReleased,
          power,
          aimDir: aimDir.clone(),
          steerRight,
          isAerial: false,
        };
        result.consumedBufferedKick = true;
        return result;
      }
      const res = this.executeThrough(
        input.throughReleased,
        power,
        aimDir,
        steerRight,
        isAerialBall,
        ball,
        sound,
        teammates,
        homeAttacksNorth,
        opponents
      );
      res.consumedBufferedKick = true;
      return res;
    }

    // 3. CLEARANCE (Own Defensive Half / High-Power Defensive Aerial Header or Volley)
    if (input.clearReleased && canStrikeBall) {
      if (isAerialBall) this.triggerAerialJump();
      else this.triggerKickAnim();
      const power = THREE.MathUtils.clamp(input.clearPower, 0.55, 1.0);
      const attackSignZ = homeAttacksNorth ? -1 : 1;
      const clearDirX = worldMoveDir.lengthSq() > 0.04 ? worldMoveDir.x : Math.sin(this.facingYaw) * 0.4;
      const clearDirZ = worldMoveDir.lengthSq() > 0.04 ? worldMoveDir.z : attackSignZ;
      const len = Math.hypot(clearDirX, clearDirZ) || 1;
      const aerialPowerBonus = isAerialBall ? 0.92 + (this.impactStats.headingAccuracy / 99) * 0.14 : 1.0;
      const speed = Math.min(25.0, THREE.MathUtils.lerp(17.5, 24.5, power) * aerialPowerBonus);
      const loftRad = THREE.MathUtils.degToRad(THREE.MathUtils.lerp(24, 34, power));

      _kickVel.set(
        (clearDirX / len) * speed * Math.cos(loftRad),
        speed * Math.sin(loftRad),
        (clearDirZ / len) * speed * Math.cos(loftRad)
      );
      this.facingYaw = Math.atan2(clearDirX, clearDirZ);
      ball.kick(_kickVel, undefined, this.team, this.id);
      this.dribbleTouchCooldown = 0.38;
      this.possessionGraceTimer = 0;
      result.clearedBall = true;
      result.consumedBufferedKick = true;
      sound.playKick(0.85);
      return result;
    }

    // 4. SHOOT (Momentum-Weighted Power / Clinical / Finesse / Chip / Fake Shot)
    if (input.shootReleased) {
      const power = THREE.MathUtils.clamp(input.shootPower, 0.2, 1.0);
      const kind = input.shootReleased;

      if (kind === 'fake' && this.hasBallPossession) {
        const carrierCtx: SkillCarrierContext = {
          position: this.position,
          velocity: this.velocity,
          facingYaw: this.facingYaw,
          baseRunSpeed: this.baseRunSpeed,
          agility: this.impactStats.agility,
          dribbling: this.impactStats.dribbling,
          ballControl: this.impactStats.ballControl,
          team: this.team,
          id: this.id,
        };
        const fakeSide: 1 | -1 = steerRight >= 0 ? 1 : -1;
        if (this.skillController.trigger('open_up_fake_shot', carrierCtx, ball, sound, fakeSide)) {
          this.lastTriggeredSkill = 'open_up_fake_shot';
          this.skillTimer = 0.45;
          result.fakeShotTriggered = true;
          result.skillMoveTriggered = true;
          result.consumedBufferedKick = true;
        }
        return result;
      }

      if (canStrikeBall) {
        const targetYaw = Math.atan2(aimDir.x, aimDir.z);
        if (!setPieceHold && !isAerialBall && Math.abs(wrapAngleRad(targetYaw - this.facingYaw)) > 0.96) {
          this.pendingKick = {
            timer: 0.12,
            duration: 0.12,
            targetYaw,
            action: 'shoot',
            shootKind: kind,
            power,
            aimDir: aimDir.clone(),
            steerRight,
            isAerial: false,
          };
          result.consumedBufferedKick = true;
          return result;
        }
        const res = this.executeShoot(kind, power, aimDir, steerRight, isAerialBall, ball, sound, homeAttacksNorth, opponents);
        res.consumedBufferedKick = true;
        return res;
      }
    }

    return result;
  }

  private executeQueuedKick(
    pk: PendingKickState,
    ball: Ball,
    sound: SoundFX,
    teammates: StickmanPlayer[],
    homeAttacksNorth: boolean,
    opponents: StickmanPlayer[] = []
  ): PlayerStepResult {
    if (pk.action === 'pass' && pk.passKind) {
      return this.executePass(pk.passKind, pk.power, pk.aimDir, pk.steerRight, pk.isAerial, ball, sound, teammates, opponents);
    }
    if (pk.action === 'through' && pk.throughKind) {
      return this.executeThrough(
        pk.throughKind,
        pk.power,
        pk.aimDir,
        pk.steerRight,
        pk.isAerial,
        ball,
        sound,
        teammates,
        homeAttacksNorth,
        opponents
      );
    }
    return this.executeShoot(
      pk.shootKind ?? 'power',
      pk.power,
      pk.aimDir,
      pk.steerRight,
      pk.isAerial,
      ball,
      sound,
      homeAttacksNorth,
      opponents
    );
  }

  private executePass(
    passKind: PassKind,
    power: number,
    aimDir: THREE.Vector3,
    steerRight: number,
    isAerialBall: boolean,
    ball: Ball,
    sound: SoundFX,
    teammates: StickmanPlayer[],
    opponents: StickmanPlayer[] = []
  ): PlayerStepResult {
    const result: PlayerStepResult = {
      passedDirection: null,
      passReceiver: null,
      passAttempted: false,
      shotTaken: false,
      shotOnTarget: false,
      fakeShotTriggered: false,
      skillMoveTriggered: false,
      clearedBall: false,
      tackleAttempted: false,
    };

    if (isAerialBall) this.triggerAerialJump();
    else this.triggerKickAnim();

    const isLob = passKind === 'lob';
    const isOneTwo = passKind === 'one_two';
    const wf = this.computeWeakFootImpact(aimDir.x, aimDir.z);
    const curveStatScale = 0.72 + ((this.impactStats.curve - 50) / 49) * 0.68;
    const crossStatScale = 0.85 + ((this.impactStats.crossing - 50) / 49) * 0.3;

    const passSol = PassingSystem.computePinpointPass(
      this,
      ball.position,
      aimDir,
      teammates,
      power,
      passKind,
      wf.powerScale,
      opponents,
      wf.angleErrorRad
    );

    this.facingYaw = Math.atan2(passSol.direction.x, passSol.direction.z);
    result.passedDirection = passSol.direction;
    result.passReceiver = passSol.receiver;

    const anyLob = isLob || !!passSol.isLobAuto;
    _kickSpin.set(0, -steerRight * 3.2 * curveStatScale, anyLob ? -4.0 * crossStatScale : 0);
    ball.kick(passSol.velocity, _kickSpin, this.team, this.id);
    const targetX = passSol.targetPoint?.x ?? ball.position.x + passSol.direction.x * 12;
    const targetZ = passSol.targetPoint?.z ?? ball.position.z + passSol.direction.z * 12;
    ball.markPassInFlight(
      this.team,
      passSol.receiver?.id ?? null,
      targetX,
      targetZ,
      false,
      Math.max(1.2, (passSol.flightTime ?? 1.0) + 0.55)
    );
    this.dribbleTouchCooldown = 0.34;
    this.possessionGraceTimer = 0;
    if (isOneTwo) {
      this.oneTwoRunTimer = 1.6;
    }
    result.passAttempted = true;
    sound.playKick(0.35 + power * 0.35);
    return result;
  }

  private executeThrough(
    throughKind: ThroughKind,
    power: number,
    aimDir: THREE.Vector3,
    steerRight: number,
    isAerialBall: boolean,
    ball: Ball,
    sound: SoundFX,
    teammates: StickmanPlayer[],
    homeAttacksNorth: boolean,
    opponents: StickmanPlayer[] = []
  ): PlayerStepResult {
    const result: PlayerStepResult = {
      passedDirection: null,
      passReceiver: null,
      passAttempted: false,
      shotTaken: false,
      shotOnTarget: false,
      fakeShotTriggered: false,
      skillMoveTriggered: false,
      clearedBall: false,
      tackleAttempted: false,
    };

    if (isAerialBall) this.triggerAerialJump();
    else this.triggerKickAnim();

    const wf = this.computeWeakFootImpact(aimDir.x, aimDir.z);
    const curveStatScale = 0.72 + ((this.impactStats.curve - 50) / 49) * 0.68;

    const thruSol = PassingSystem.computeThroughBall(
      this,
      ball.position,
      aimDir,
      teammates,
      power,
      throughKind,
      homeAttacksNorth,
      wf.powerScale,
      opponents,
      wf.angleErrorRad
    );

    this.facingYaw = Math.atan2(thruSol.direction.x, thruSol.direction.z);
    result.passedDirection = thruSol.direction;
    result.passReceiver = thruSol.receiver;

    // Lobbed through balls apply subtle backspin so they drop softly onto the landing ring
    const backspinZ = throughKind === 'lob' ? -5.2 : 0;
    _kickSpin.set(0, -steerRight * 4.2 * curveStatScale, backspinZ);
    ball.kick(thruSol.velocity, _kickSpin, this.team, this.id);
    const targetX = thruSol.targetPoint?.x ?? ball.position.x + thruSol.direction.x * 16;
    const targetZ = thruSol.targetPoint?.z ?? ball.position.z + thruSol.direction.z * 16;
    ball.markPassInFlight(
      this.team,
      thruSol.receiver?.id ?? null,
      targetX,
      targetZ,
      true,
      Math.max(1.45, (thruSol.flightTime ?? 1.2) + 0.65)
    );
    this.dribbleTouchCooldown = 0.36;
    this.possessionGraceTimer = 0;
    result.passAttempted = true;
    sound.playKick(0.42 + power * 0.38);
    return result;
  }

  /**
   * Direct Tap-to-Pass: crisp AI-assisted pass to tapped teammate (auto-lobbing over blocking defenders!).
   */
  public executeDirectTapPass(
    targetTeammate: StickmanPlayer,
    ball: Ball,
    sound: SoundFX,
    opponents: StickmanPlayer[] = []
  ): PlayerStepResult {
    this.triggerKickAnim();
    const passSol = PassingSystem.computeDirectTapPass(this, ball.position, targetTeammate, 1.0, opponents);
    this.facingYaw = Math.atan2(passSol.direction.x, passSol.direction.z);
    _kickSpin.set(0, 0, passSol.isLobAuto ? -4.2 : 0);
    ball.kick(passSol.velocity, _kickSpin, this.team, this.id);
    const targetX = passSol.targetPoint?.x ?? targetTeammate.position.x;
    const targetZ = passSol.targetPoint?.z ?? targetTeammate.position.z;
    ball.markPassInFlight(
      this.team,
      targetTeammate.id,
      targetX,
      targetZ,
      false,
      Math.max(1.2, (passSol.flightTime ?? 1.0) + 0.55)
    );
    this.dribbleTouchCooldown = 0.34;
    this.possessionGraceTimer = 0;
    this.hasBallPossession = false;
    sound.playKick(0.52);
    return {
      passedDirection: passSol.direction,
      passReceiver: targetTeammate,
      passAttempted: true,
      shotTaken: false,
      shotOnTarget: false,
      fakeShotTriggered: false,
      skillMoveTriggered: false,
      clearedBall: false,
      tackleAttempted: false,
    };
  }

  /**
   * Direct Tap-Through on Open Grass: space-leading through ball (auto-lobbing over tight blockers).
   */
  public executeDirectTapThrough(
    tapWorldPos: THREE.Vector3,
    teammates: StickmanPlayer[],
    ball: Ball,
    sound: SoundFX,
    homeAttacksNorth: boolean,
    opponents: StickmanPlayer[] = []
  ): PlayerStepResult {
    this.triggerKickAnim();
    const thruSol = PassingSystem.computeTapThroughBall(
      this,
      ball.position,
      tapWorldPos,
      teammates,
      homeAttacksNorth,
      1.0,
      opponents
    );
    this.facingYaw = Math.atan2(thruSol.direction.x, thruSol.direction.z);
    _kickSpin.set(0, 0, thruSol.isLobAuto ? -4.5 : 0);
    ball.kick(thruSol.velocity, _kickSpin, this.team, this.id);
    const targetX = thruSol.targetPoint?.x ?? tapWorldPos.x;
    const targetZ = thruSol.targetPoint?.z ?? tapWorldPos.z;
    ball.markPassInFlight(
      this.team,
      thruSol.receiver?.id ?? null,
      targetX,
      targetZ,
      true,
      Math.max(1.45, (thruSol.flightTime ?? 1.2) + 0.65)
    );
    this.dribbleTouchCooldown = 0.36;
    this.possessionGraceTimer = 0;
    this.hasBallPossession = false;
    sound.playKick(0.58);
    return {
      passedDirection: thruSol.direction,
      passReceiver: thruSol.receiver,
      passAttempted: true,
      shotTaken: false,
      shotOnTarget: false,
      fakeShotTriggered: false,
      skillMoveTriggered: false,
      clearedBall: false,
      tackleAttempted: false,
    };
  }

  private executeShoot(
    kind: ShotKind,
    power: number,
    aimDir: THREE.Vector3,
    steerRight: number,
    isAerialBall: boolean,
    ball: Ball,
    sound: SoundFX,
    homeAttacksNorth: boolean,
    opponents: StickmanPlayer[] = []
  ): PlayerStepResult {
    const result: PlayerStepResult = {
      passedDirection: null,
      passReceiver: null,
      passAttempted: false,
      shotTaken: false,
      shotOnTarget: false,
      fakeShotTriggered: false,
      skillMoveTriggered: false,
      clearedBall: false,
      tackleAttempted: false,
    };

    if (isAerialBall) this.triggerAerialJump();
    else this.triggerKickAnim();

    const oppGoalZ = homeAttacksNorth ? -PITCH_HALF_L : PITCH_HALF_L;
    const distToGoal = Math.hypot(ball.position.x, oppGoalZ - ball.position.z);
    const wf = isAerialBall
      ? {
          angleErrorRad: (1 - this.impactStats.headingAccuracy / 100) * (Math.random() * 2 - 1) * 0.1,
          powerScale: 0.94 + (this.impactStats.headingAccuracy / 99) * 0.14,
        }
      : this.computeWeakFootImpact(aimDir.x, aimDir.z);

    // Dynamic Shot-Success Algorithm (evaluates defensive pressure, distance/angle, balance & live GK position)
    const shotSol = ShootingSystem.computeShot({
      shooter: this,
      ballPos: ball.position,
      aimDir,
      power,
      kind,
      goalLineZ: oppGoalZ,
      opponents,
      steerRight,
      isAerialBall,
      weakFootAngleErrRad: wf.angleErrorRad,
      weakFootPowerScale: wf.powerScale,
      isAI: false,
    });

    this.facingYaw = Math.atan2(shotSol.direction.x, shotSol.direction.z);
    ball.kick(shotSol.velocity, shotSol.spin, this.team, this.id);
    // Explicitly trigger GK reaction STRICTLY AFTER the shot is fired (zero keeper pre-reaction)
    ball.markShotTriggered(this.team, shotSol.shotSuccessProb);

    this.dribbleTouchCooldown = 0.38;
    this.possessionGraceTimer = 0;
    sound.playKick(shotSol.isPowerShot ? 1.0 : Math.min(1, power + 0.15));

    if (shotSol.isPowerShot) {
      result.isPowerShot = true;
      this.onTurfBurst?.(ball.position.x, ball.position.z, -shotSol.direction.x, -shotSol.direction.z, 14, 1.35);
    }

    const dzGoal = oppGoalZ - ball.position.z;
    if (distToGoal < 26.0 && dzGoal * shotSol.direction.z > 0.1) {
      result.shotTaken = true;
      result.shotOnTarget = shotSol.onTarget;
    }
    return result;
  }

  private updateProceduralAnimation(dt: number, isSprinting: boolean): void {
    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    const speedNorm = THREE.MathUtils.clamp(speed / (this.baseRunSpeed * this.sprintMultiplier), 0, 1);

    this.idleTime += dt;

    if (this.kickTimer > 0) {
      this.kickTimer = Math.max(0, this.kickTimer - dt);
    }
    if (this.gkGetUpTimer > 0) {
      this.gkGetUpTimer = Math.max(0, this.gkGetUpTimer - dt);
    }
    if (this.reactionPoseTimer > 0) {
      this.reactionPoseTimer = Math.max(0, this.reactionPoseTimer - dt);
      if (
        this.reactionPoseTimer === 0 &&
        (this.poseMode === 'frustrated_head' ||
          this.poseMode === 'frustrated_hips' ||
          this.poseMode === 'frustrated_knees' ||
          this.poseMode === 'gk_fist_pump')
      ) {
        this.poseMode = 'normal';
      }
    }

    let pelvisY = 0.94;
    let pelvisRoll = 0;
    let torsoPitch = 0;
    let torsoTwist = this.torsoTrackYaw;

    let lHipX = 0;
    let rHipX = 0;
    let lKneeX = 0;
    let rKneeX = 0;
    let lAnkleX = 0;
    let rAnkleX = 0;

    let lShoulderX = 0;
    let rShoulderX = 0;
    let lShoulderZ = 0.14;
    let rShoulderZ = -0.14;
    let lElbowX = -0.22;
    let rElbowX = -0.22;

    if (this.poseMode === 'standing_tackle' || this.poseMode === 'intercept_lunge') {
      // Athletic Standing Tackle / Interception Lunge:
      // Low planted support leg + crisp reaching front leg extending to cut out/poke the ball + balanced torso & arms
      const p = 1 - THREE.MathUtils.clamp(this.standingTackleTimer / this.standingTackleDuration, 0, 1);
      const reachArc = Math.sin(Math.min(1, p * 1.15) * Math.PI);
      const isIntercept = this.poseMode === 'intercept_lunge';
      const leadHip = THREE.MathUtils.lerp(0.15, isIntercept ? -1.32 : -1.18, reachArc);
      const leadKnee = THREE.MathUtils.lerp(0.25, isIntercept ? 0.14 : 0.22, reachArc);
      const plantHip = THREE.MathUtils.lerp(0.0, 0.62, reachArc);
      const plantKnee = THREE.MathUtils.lerp(0.22, 0.96, reachArc);

      pelvisY = 0.94 - reachArc * (isIntercept ? 0.24 : 0.2);
      pelvisRoll = this.standingTackleSide * (isIntercept ? 0.18 : 0.12) * reachArc;
      torsoPitch = 0.18 + reachArc * 0.32;
      torsoTwist = -this.standingTackleSide * 0.38 * reachArc;

      if (this.standingTackleSide === 1) {
        rHipX = leadHip;
        rKneeX = leadKnee;
        rAnkleX = 0.28 * reachArc;
        lHipX = plantHip;
        lKneeX = plantKnee;
        lShoulderX = -0.82 * reachArc;
        rShoulderX = 0.48 * reachArc;
      } else {
        lHipX = leadHip;
        lKneeX = leadKnee;
        lAnkleX = 0.28 * reachArc;
        rHipX = plantHip;
        rKneeX = plantKnee;
        rShoulderX = -0.82 * reachArc;
        lShoulderX = 0.48 * reachArc;
      }
      lShoulderZ = 0.28 + 0.48 * reachArc;
      rShoulderZ = -(0.28 + 0.48 * reachArc);
      lElbowX = -0.58;
      rElbowX = -0.58;
    } else if (this.poseMode === 'throw_in_hold') {
      // Law 15 Two-Handed Overhead Throw-In Ready Pose: both feet planted, arms raised holding ball behind/above head
      const breathe = Math.sin(this.idleTime * 2.8) * 0.03;
      pelvisY = 0.93;
      torsoPitch = -0.16 + breathe;
      torsoTwist = 0;
      lHipX = -0.18;
      rHipX = 0.2;
      lKneeX = 0.22;
      rKneeX = 0.24;
      lShoulderX = -2.82;
      rShoulderX = -2.82;
      lShoulderZ = -0.22;
      rShoulderZ = 0.22;
      lElbowX = -0.68;
      rElbowX = -0.68;
    } else if (this.poseMode === 'throw_in_throw') {
      // Smooth Two-Handed Overhead Throw-In Launch & Athletic Follow-Through
      const p = 1 - THREE.MathUtils.clamp(this.throwInTimer / this.throwInDuration, 0, 1);
      const cock = p < 0.25 ? p / 0.25 : 1;
      const fling = p >= 0.25 ? THREE.MathUtils.clamp((p - 0.25) / 0.45, 0, 1) : 0;
      const settle = p >= 0.7 ? (p - 0.7) / 0.3 : 0;
      pelvisY = 0.93 - Math.sin(fling * Math.PI) * 0.05;
      torsoPitch = THREE.MathUtils.lerp(-0.24 * cock, 0.28, fling) * (1 - settle * 0.45);
      torsoTwist = 0;
      lHipX = THREE.MathUtils.lerp(-0.22, -0.34, fling);
      rHipX = THREE.MathUtils.lerp(0.22, 0.34, fling);
      lKneeX = 0.26;
      rKneeX = 0.26;
      lShoulderX = THREE.MathUtils.lerp(-2.95, -0.52, fling);
      rShoulderX = THREE.MathUtils.lerp(-2.95, -0.52, fling);
      lShoulderZ = -0.18;
      rShoulderZ = 0.18;
      lElbowX = THREE.MathUtils.lerp(-0.75, -0.15, fling);
      rElbowX = THREE.MathUtils.lerp(-0.75, -0.15, fling);
    } else if (this.poseMode === 'gk_throw') {
      // Authentic Goalkeeper Throw Animation (Overarm sling throw OR smooth underarm ground bowl)
      const p = 1 - THREE.MathUtils.clamp(this.gkThrowTimer / this.gkThrowDuration, 0, 1);
      if (this.gkThrowOverarm) {
        // Cock arm high & behind shoulder -> whip forward cleanly through release
        const wind = p < 0.36 ? p / 0.36 : 1;
        const whip = p >= 0.36 ? THREE.MathUtils.clamp((p - 0.36) / 0.42, 0, 1) : 0;
        const follow = p >= 0.78 ? (p - 0.78) / 0.22 : 0;
        pelvisY = 0.92 - Math.sin(whip * Math.PI) * 0.06;
        torsoPitch = THREE.MathUtils.lerp(-0.18 * wind, 0.24, whip) * (1 - follow * 0.45);
        torsoTwist = THREE.MathUtils.lerp(-0.48 * wind, 0.42, whip) * (1 - follow * 0.5);
        lHipX = -0.34 * whip;
        rHipX = 0.28 * whip;
        lKneeX = 0.34;
        rKneeX = 0.28;
        rShoulderX = THREE.MathUtils.lerp(-2.55 * wind, -0.42, whip);
        rShoulderZ = -0.34;
        rElbowX = THREE.MathUtils.lerp(-0.75 * wind, -0.18, whip);
        lShoulderX = THREE.MathUtils.lerp(-0.85, 0.32, whip);
        lShoulderZ = 0.36;
        lElbowX = -0.45;
      } else {
        // Low athletic underarm ground-roll bowling sweep
        const sweep = p < 0.35 ? p / 0.35 : 1;
        const release = p >= 0.35 ? THREE.MathUtils.clamp((p - 0.35) / 0.45, 0, 1) : 0;
        pelvisY = 0.82 - Math.sin(release * Math.PI) * 0.14;
        torsoPitch = 0.32 + Math.sin(release * Math.PI) * 0.22;
        torsoTwist = THREE.MathUtils.lerp(-0.32 * sweep, 0.32, release);
        lHipX = -0.58 * Math.max(sweep, release);
        lKneeX = 0.78 * Math.max(sweep, release);
        rHipX = 0.42 * release;
        rKneeX = 0.48;
        rShoulderX = THREE.MathUtils.lerp(0.85 * sweep, -1.08, release);
        rShoulderZ = -0.22;
        rElbowX = -0.18;
        lShoulderX = -0.42;
        lShoulderZ = 0.42;
        lElbowX = -0.52;
      }
    } else if (this.poseMode === 'skill_fake_windup') {
      // Open Up Fake Shot 0.15s realistic kick windup (planted left boot + cocked right leg)
      pelvisY = 0.89;
      torsoPitch = 0.22;
      torsoTwist = -0.34;
      lHipX = -0.22;
      lKneeX = 0.38;
      rHipX = 0.92;
      rKneeX = 1.28;
      lShoulderX = -0.78;
      rShoulderX = 0.52;
      lShoulderZ = 0.42;
      rShoulderZ = -0.24;
      lElbowX = -0.5;
      rElbowX = -0.4;
    } else if (this.poseMode === 'plant_pivot') {
      // 0.15s Plant-Before-Kick pivot: planted support leg & coiled hips rotating toward strike target
      pelvisY = 0.88;
      torsoPitch = 0.18;
      torsoTwist = -0.26;
      lHipX = -0.28;
      lKneeX = 0.42;
      rHipX = 0.65;
      rKneeX = 0.92;
      lShoulderX = -0.55;
      rShoulderX = 0.38;
      lShoulderZ = 0.48;
      rShoulderZ = -0.32;
      lElbowX = -0.48;
      rElbowX = -0.45;
    } else if (this.poseMode === 'skill_stun') {
      // Widened stance & balance stumble recovery animation (0.65s Skill Stun)
      const wobble = Math.sin(this.idleTime * 16);
      pelvisY = 0.82;
      pelvisRoll = wobble * 0.22;
      torsoPitch = 0.24;
      lHipX = -0.35 + wobble * 0.18;
      rHipX = 0.35 - wobble * 0.18;
      lKneeX = 0.52;
      rKneeX = 0.52;
      lShoulderX = -0.3;
      rShoulderX = -0.3;
      lShoulderZ = 0.95;
      rShoulderZ = -0.95;
      lElbowX = -0.4;
      rElbowX = -0.4;
    } else if (this.poseMode === 'gk_high_claim' && this.jumpTimer > 0) {
      // Explosive GK vertical leap with both gloved hands extended overhead to claim/tip high balls
      const jp = 1 - this.jumpTimer / this.jumpDuration;
      const arc = Math.sin(jp * Math.PI);
      pelvisY = 0.94 + arc * this.jumpPeakY;
      torsoPitch = -0.1 * arc;
      lHipX = -0.45 * arc;
      rHipX = 0.25 * arc;
      lKneeX = 1.05 * arc;
      rKneeX = 0.45 * arc;
      lShoulderX = -2.95 * arc;
      rShoulderX = -2.95 * arc;
      lShoulderZ = 0.22;
      rShoulderZ = -0.22;
      lElbowX = -0.08;
      rElbowX = -0.08;
    } else if (this.poseMode === 'aerial_jump' && this.jumpTimer > 0) {
      // Athletic vertical aerial header/volley leap
      const jp = 1 - this.jumpTimer / this.jumpDuration;
      const arc = Math.sin(jp * Math.PI);
      pelvisY = 0.94 + arc * this.jumpPeakY;
      torsoPitch = 0.28 * arc;
      lHipX = -0.35 * arc;
      rHipX = 0.45 * arc;
      lKneeX = 0.85 * arc;
      rKneeX = 0.95 * arc;
      lShoulderX = -0.5 * arc;
      rShoulderX = -0.5 * arc;
      lShoulderZ = 0.82;
      rShoulderZ = -0.82;
    } else if (this.poseMode === 'celebrate_airplane') {
      const stride = speed > 0.3 ? Math.sin((this.stridePhase += speed * 1.8 * dt)) : 0;
      pelvisY = 0.94 + Math.abs(stride) * 0.05;
      torsoPitch = 0.24;
      lHipX = stride * 0.72;
      rHipX = -stride * 0.72;
      lKneeX = 0.35;
      rKneeX = 0.35;
      // Wide airplane celebration arms
      lShoulderX = -0.15;
      rShoulderX = -0.15;
      lShoulderZ = 1.38;
      rShoulderZ = -1.38;
      lElbowX = -0.1;
      rElbowX = -0.1;
    } else if (this.poseMode === 'celebrate_kneeslide') {
      pelvisY = 0.42;
      torsoPitch = -0.35;
      lHipX = -1.25;
      rHipX = -1.25;
      lKneeX = 2.05;
      rKneeX = 2.05;
      lShoulderX = -1.45;
      rShoulderX = -1.45;
      lShoulderZ = 0.65;
      rShoulderZ = -0.65;
      lElbowX = -0.45;
      rElbowX = -0.45;
      if (speed > 0.8 && Math.random() < 0.45) {
        this.onTurfBurst?.(this.position.x, this.position.z, -Math.sin(this.facingYaw), -Math.cos(this.facingYaw), 3, 0.85);
      }
    } else if (this.poseMode === 'celebrate_siuu') {
      // Iconic Siuu Jump: explosive leap with mid-air spin -> wide triumphant arms-out power landing
      const cycle = this.idleTime % 1.85;
      if (cycle < 0.55) {
        const jumpP = cycle / 0.55;
        const arc = Math.sin(jumpP * Math.PI);
        pelvisY = 0.94 + arc * 0.95;
        torsoPitch = -0.14 * arc;
        torsoTwist = jumpP * Math.PI;
        lHipX = -0.35 * arc;
        rHipX = -0.35 * arc;
        lKneeX = 0.72 * arc;
        rKneeX = 0.72 * arc;
        lShoulderX = -1.6 * arc;
        rShoulderX = -1.6 * arc;
        lShoulderZ = 0.45;
        rShoulderZ = -0.45;
      } else {
        // Wide athletic landing stance with arms flung down & out
        pelvisY = 0.82;
        torsoPitch = -0.18;
        torsoTwist = 0;
        lHipX = -0.22;
        rHipX = -0.22;
        lKneeX = 0.42;
        rKneeX = 0.42;
        lShoulderX = 0.35;
        rShoulderX = 0.35;
        lShoulderZ = 1.25;
        rShoulderZ = -1.25;
        lElbowX = -0.15;
        rElbowX = -0.15;
      }
    } else if (this.poseMode === 'frustrated_head') {
      pelvisY = 0.92;
      torsoPitch = 0.14;
      lShoulderX = -2.45;
      rShoulderX = -2.45;
      lShoulderZ = 0.28;
      rShoulderZ = -0.28;
      lElbowX = -1.65;
      rElbowX = -1.65;
      lKneeX = 0.18;
      rKneeX = 0.18;
    } else if (this.poseMode === 'frustrated_hips') {
      pelvisY = 0.93;
      torsoPitch = 0.18;
      lShoulderX = 0.35;
      rShoulderX = 0.35;
      lShoulderZ = 0.55;
      rShoulderZ = -0.55;
      lElbowX = -1.35;
      rElbowX = -1.35;
    } else if (this.poseMode === 'frustrated_knees') {
      pelvisY = 0.74;
      torsoPitch = 0.72;
      lHipX = -0.52;
      rHipX = -0.52;
      lKneeX = 0.68;
      rKneeX = 0.68;
      lShoulderX = -0.65;
      rShoulderX = -0.65;
      lElbowX = -0.25;
      rElbowX = -0.25;
    } else if (this.poseMode === 'gk_fist_pump') {
      // Energetic goalkeeper post-save fist pump & rally gesture
      const pump = Math.sin(this.idleTime * 11.5);
      pelvisY = 0.94 + Math.max(0, pump) * 0.035;
      torsoPitch = -0.08;
      torsoTwist = 0.18 + pump * 0.08;
      lHipX = -0.1;
      rHipX = 0.1;
      lKneeX = 0.16;
      rKneeX = 0.16;
      lShoulderX = -0.35;
      lShoulderZ = 0.28;
      lElbowX = -0.75;
      rShoulderX = -2.15 + pump * 0.35;
      rShoulderZ = -0.24;
      rElbowX = -1.15 - pump * 0.28;
    } else if (this.poseMode === 'gk_holding') {
      // Goalkeeper cradling the football firmly against the chest with smooth rise from diving catch
      const getUpFrac = this.gkGetUpTimer > 0 ? THREE.MathUtils.clamp(this.gkGetUpTimer / 0.55, 0, 1) : 0;
      const stride = speed > 0.2 && getUpFrac < 0.25 ? Math.sin((this.stridePhase += speed * 1.7 * dt)) : 0;
      const walkNorm = THREE.MathUtils.clamp(speed / 5.0, 0, 1);
      pelvisY = THREE.MathUtils.lerp(0.92 + Math.abs(stride) * 0.025 * walkNorm, 0.52, getUpFrac * getUpFrac);
      pelvisRoll = this.diveRollTarget * 0.45 * getUpFrac;
      torsoPitch = THREE.MathUtils.lerp(0.1, 0.34, getUpFrac);
      torsoTwist = 0;
      lHipX = THREE.MathUtils.lerp(stride * 0.42 * walkNorm, -0.58, getUpFrac);
      rHipX = THREE.MathUtils.lerp(-stride * 0.42 * walkNorm, 0.34, getUpFrac);
      lKneeX = THREE.MathUtils.lerp(0.16 + Math.max(0, -stride) * 0.35 * walkNorm, 1.08, getUpFrac);
      rKneeX = THREE.MathUtils.lerp(0.16 + Math.max(0, stride) * 0.35 * walkNorm, 0.88, getUpFrac);
      lShoulderX = -0.88;
      rShoulderX = -0.88;
      lShoulderZ = -0.18;
      rShoulderZ = 0.18;
      lElbowX = -1.12;
      rElbowX = -1.12;
    } else if (this.isDiving) {
      // Anatomical Hands-First Full-Stretch Goalkeeper Dive:
      // Arms & gloved hands fully outstretched straight ahead of the head; horizontal torso; legs trailing straight behind!
      const p = 1 - this.diveTimer / this.diveDuration;
      const arc = Math.sin(p * Math.PI);
      pelvisY = 0.68 + arc * this.divePeakY;
      pelvisRoll = this.diveRollTarget * Math.min(1, p * 3.0);
      torsoPitch = 0.06;
      torsoTwist = 0;
      lShoulderX = -2.98;
      rShoulderX = -2.98;
      lShoulderZ = 0.12;
      rShoulderZ = -0.12;
      lElbowX = -0.08;
      rElbowX = -0.08;
      lHipX = 0.14;
      rHipX = 0.22;
      lKneeX = 0.12;
      rKneeX = 0.18;
    } else if (this.poseMode === 'fall_trip') {
      // Realistic stumble & turf fall after late/from-behind slide tackle trip
      pelvisY = 0.34;
      pelvisRoll = 0.42;
      torsoPitch = 1.08;
      torsoTwist = 0.28;
      lHipX = 0.45;
      rHipX = -0.35;
      lKneeX = 0.85;
      rKneeX = 1.15;
      lShoulderX = -1.15;
      rShoulderX = -0.92;
      lShoulderZ = 0.55;
      rShoulderZ = -0.55;
      lElbowX = -0.45;
      rElbowX = -0.55;
    } else if (this.poseMode === 'slide_recovery') {
      // Defender scrambling back to feet during 0.55s missed-slide recovery window
      const riseT = 1 - THREE.MathUtils.clamp(this.slideRecoveryTimer / 0.55, 0, 1);
      pelvisY = THREE.MathUtils.lerp(0.38, 0.86, riseT * riseT);
      torsoPitch = THREE.MathUtils.lerp(0.68, 0.16, riseT);
      lHipX = THREE.MathUtils.lerp(-0.95, -0.18, riseT);
      rHipX = THREE.MathUtils.lerp(0.45, 0.12, riseT);
      lKneeX = THREE.MathUtils.lerp(1.25, 0.28, riseT);
      rKneeX = THREE.MathUtils.lerp(1.1, 0.25, riseT);
      lShoulderX = THREE.MathUtils.lerp(-0.85, -0.2, riseT);
      rShoulderX = THREE.MathUtils.lerp(-0.55, 0.15, riseT);
      lShoulderZ = 0.32;
      rShoulderZ = -0.32;
      lElbowX = -0.65;
      rElbowX = -0.65;
    } else if (this.isTackling) {
      pelvisY = 0.34;
      torsoPitch = -0.82;
      torsoTwist = 0;
      lHipX = -1.42;
      lKneeX = 0.08;
      rHipX = 0.45;
      rKneeX = 1.45;
      lShoulderX = 0.45;
      rShoulderX = -0.75;
      lShoulderZ = 0.42;
      rShoulderZ = -0.35;
    } else if (speed < 0.25) {
      // Idle breathing + subtle foot-shuffle step when pivoting whole body toward ball
      const breath = Math.sin(this.idleTime * 2.4);
      const shuffleOsc = Math.sin(this.idleTime * 12.5) * this.shuffleAnimAmount;
      const jockeyCrouch = this.isJockeying ? 0.08 : 0;

      pelvisY = 0.94 - jockeyCrouch + breath * 0.012 + Math.abs(shuffleOsc) * 0.02;
      torsoPitch = (this.isJockeying ? 0.16 : 0.04) + breath * 0.015;
      lHipX = shuffleOsc * 0.28;
      rHipX = -shuffleOsc * 0.28;
      lKneeX = (this.isJockeying ? 0.36 : 0.08) + Math.max(0, -shuffleOsc) * 0.32;
      rKneeX = (this.isJockeying ? 0.36 : 0.08) + Math.max(0, shuffleOsc) * 0.32;
      lShoulderX = breath * 0.04 - shuffleOsc * 0.15;
      rShoulderX = -breath * 0.04 + shuffleOsc * 0.15;
      lShoulderZ = this.isJockeying ? 0.26 : 0.14;
      rShoulderZ = this.isJockeying ? -0.26 : -0.14;
      lElbowX = this.isJockeying ? -0.75 : -0.28;
      rElbowX = this.isJockeying ? -0.75 : -0.28;
    } else {
      const strideFreq = 1.54 + speedNorm * 0.38;
      this.stridePhase += speed * strideFreq * dt;

      const s = Math.sin(this.stridePhase);
      const c = Math.cos(this.stridePhase);

      const hipAmp = 0.42 + speedNorm * 0.54;
      lHipX = s * hipAmp;
      rHipX = -s * hipAmp;

      const jockeyExtraKnee = this.isJockeying ? 0.22 : 0;
      lKneeX = Math.max(0.08, -c * (0.62 + speedNorm * 0.6) + 0.34 + jockeyExtraKnee);
      rKneeX = Math.max(0.08, c * (0.62 + speedNorm * 0.6) + 0.34 + jockeyExtraKnee);

      lAnkleX = -lHipX * 0.25;
      rAnkleX = -rHipX * 0.25;

      pelvisY = (this.isJockeying ? 0.88 : 0.94) + Math.abs(c) * (0.036 + speedNorm * 0.048) - 0.028;

      torsoPitch = 0.07 + speedNorm * (isSprinting ? 0.27 : 0.16) + (this.isJockeying ? 0.1 : 0);
      torsoTwist = this.torsoTrackYaw + s * (0.075 + speedNorm * 0.09);

      // Natural Contralateral Arm Swing (fluidly matched to calmer running stride)
      const armAmp = THREE.MathUtils.lerp(0.3, 0.62, speedNorm);
      lShoulderX = -s * armAmp;
      rShoulderX = s * armAmp;
      const turnBalance = Math.abs(this.turnLeanRoll) * 0.9;
      const sprintOutward = isSprinting ? 0.13 : 0.06;
      lShoulderZ = 0.16 + speedNorm * sprintOutward + turnBalance + (this.isJockeying ? 0.14 : 0);
      rShoulderZ = -0.16 - speedNorm * sprintOutward - turnBalance - (this.isJockeying ? 0.14 : 0);
      const leftForwardFactor = THREE.MathUtils.clamp((-s + 1) * 0.5, 0, 1);
      const rightForwardFactor = THREE.MathUtils.clamp((s + 1) * 0.5, 0, 1);
      lElbowX = -THREE.MathUtils.lerp(0.35, 1.08, leftForwardFactor * (0.5 + speedNorm * 0.5));
      rElbowX = -THREE.MathUtils.lerp(0.35, 1.08, rightForwardFactor * (0.5 + speedNorm * 0.5));
    }

    if (
      this.kickTimer > 0 &&
      !this.isTackling &&
      !this.isDiving &&
      this.standingTackleTimer <= 0 &&
      this.gkThrowTimer <= 0
    ) {
      const progress = 1 - this.kickTimer / this.kickDuration;
      let kickHip = 0;
      let kickKnee = 0;
      if (progress < 0.32) {
        const t = progress / 0.32;
        kickHip = THREE.MathUtils.lerp(0, 0.92, t);
        kickKnee = THREE.MathUtils.lerp(0.2, 1.2, t);
      } else if (progress < 0.72) {
        const t = (progress - 0.32) / 0.4;
        kickHip = THREE.MathUtils.lerp(0.92, -1.2, t);
        kickKnee = THREE.MathUtils.lerp(1.2, 0.12, t);
      } else {
        const t = (progress - 0.72) / 0.28;
        kickHip = THREE.MathUtils.lerp(-1.2, 0, t);
        kickKnee = THREE.MathUtils.lerp(0.12, 0.15, t);
      }

      if (this.kickSide === 1) {
        rHipX = kickHip;
        rKneeX = kickKnee;
        lHipX = 0.18;
        lKneeX = 0.28;
        torsoTwist = -0.26 * Math.sin(progress * Math.PI);
        lShoulderX = -0.66;
        rShoulderX = 0.46;
        lShoulderZ = 0.34;
      } else {
        lHipX = kickHip;
        lKneeX = kickKnee;
        rHipX = 0.18;
        rKneeX = 0.28;
        torsoTwist = 0.26 * Math.sin(progress * Math.PI);
        rShoulderX = -0.66;
        lShoulderX = 0.46;
        rShoulderZ = -0.34;
      }
      torsoPitch += 0.13 * Math.sin(progress * Math.PI);
    }

    // Apply fluid frame-rate-independent exponential damping for smooth runs, passes, tackles & throws
    const animDamp = 1 - Math.exp(-14.5 * dt);
    this.pelvisGroup.position.y = THREE.MathUtils.lerp(this.pelvisGroup.position.y, pelvisY, animDamp);
    this.pelvisGroup.rotation.z = THREE.MathUtils.lerp(this.pelvisGroup.rotation.z, pelvisRoll, animDamp);

    this.torsoGroup.rotation.x = THREE.MathUtils.lerp(this.torsoGroup.rotation.x, torsoPitch, animDamp);
    this.torsoGroup.rotation.y = THREE.MathUtils.lerp(this.torsoGroup.rotation.y, torsoTwist, animDamp);
    this.torsoGroup.rotation.z = THREE.MathUtils.lerp(
      this.torsoGroup.rotation.z,
      this.isDiving || this.isTackling ? 0 : this.turnLeanRoll,
      animDamp
    );

    // Layer 1: Head tracks ball in yaw & pitch (compensating torso pitch)
    this.neckGroup.rotation.y = THREE.MathUtils.lerp(
      this.neckGroup.rotation.y,
      this.headTrackYaw - torsoTwist * 0.55,
      animDamp
    );
    this.neckGroup.rotation.x = THREE.MathUtils.lerp(
      this.neckGroup.rotation.x,
      -torsoPitch * 0.55 + this.headTrackPitch,
      animDamp
    );

    this.leftHipPivot.rotation.x = THREE.MathUtils.lerp(this.leftHipPivot.rotation.x, lHipX, animDamp);
    this.rightHipPivot.rotation.x = THREE.MathUtils.lerp(this.rightHipPivot.rotation.x, rHipX, animDamp);
    this.leftKneePivot.rotation.x = THREE.MathUtils.lerp(this.leftKneePivot.rotation.x, lKneeX, animDamp);
    this.rightKneePivot.rotation.x = THREE.MathUtils.lerp(this.rightKneePivot.rotation.x, rKneeX, animDamp);
    this.leftAnklePivot.rotation.x = THREE.MathUtils.lerp(this.leftAnklePivot.rotation.x, lAnkleX, animDamp);
    this.rightAnklePivot.rotation.x = THREE.MathUtils.lerp(this.rightAnklePivot.rotation.x, rAnkleX, animDamp);

    this.leftShoulderPivot.rotation.x = THREE.MathUtils.lerp(this.leftShoulderPivot.rotation.x, lShoulderX, animDamp);
    this.rightShoulderPivot.rotation.x = THREE.MathUtils.lerp(this.rightShoulderPivot.rotation.x, rShoulderX, animDamp);
    this.leftShoulderPivot.rotation.z = THREE.MathUtils.lerp(this.leftShoulderPivot.rotation.z, lShoulderZ, animDamp);
    this.rightShoulderPivot.rotation.z = THREE.MathUtils.lerp(this.rightShoulderPivot.rotation.z, rShoulderZ, animDamp);
    this.leftElbowPivot.rotation.x = THREE.MathUtils.lerp(this.leftElbowPivot.rotation.x, lElbowX, animDamp);
    this.rightElbowPivot.rotation.x = THREE.MathUtils.lerp(this.rightElbowPivot.rotation.x, rElbowX, animDamp);
  }

  private syncVisualRoot(): void {
    this.rootGroup.position.copy(this.position);
    const skillSpinYaw = this.skillController.isActive ? this.activeSkillSpinYaw : 0;
    this.rootGroup.rotation.y = this.facingYaw + skillSpinYaw;

    if (this.isControlled) {
      if (this.isChargingShot && this.shotPower > 0.02) {
        this.selectionRingMat.color.setHex(0xf59e0b).lerp(_ringChargeColor, this.shotPower);
        this.selectionRing.scale.setScalar(1 + this.shotPower * 0.14);
        this.powerArcMesh.visible = true;
        this.powerArcMat.uniforms.uPower.value = this.shotPower;
      } else {
        this.selectionRingMat.color.setHex(this.hasBallPossession ? 0x10b981 : 0x00e5ff);
        this.selectionRing.scale.setScalar(1.0);
        this.powerArcMesh.visible = false;
      }
    } else {
      this.powerArcMesh.visible = false;
    }
  }

  public dispose(): void {
    this.humanoidMesh.dispose();
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
