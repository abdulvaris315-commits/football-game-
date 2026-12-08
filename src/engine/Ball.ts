import * as THREE from 'three';
import { PITCH_HALF_L, PITCH_HALF_W, SIX_YARD_DEPTH, type Pitch } from './Pitch';
import type { SoundFX } from './SoundFX';
import type { GoalScoredEvent, OutOfBoundsEvent, TeamSide } from './types';

// Pre-allocated scratch math helpers (zero GC in physics/render loop)
const _rollAxis = new THREE.Vector3();
const _deltaQuat = new THREE.Quaternion();
const _magnusForce = new THREE.Vector3();
const _closestPt = new THREE.Vector3();
const _segVec = new THREE.Vector3();
const _toBall = new THREE.Vector3();
const _normal = new THREE.Vector3();

export const BALL_GRAVITY = -16.2; // Balanced gravity for soft, readable lob arcs & header timing
export const BALL_AIR_DRAG = 0.20;
export const BALL_ROLL_FRICTION_LOW = 1.42; // Deceleration at slow rolling speeds (<= 6 m/s)
export const BALL_ROLL_FRICTION_HIGH = 0.72; // Smooth turf glide at fast driven pass speeds (>= 20 m/s)

/**
 * Smooth continuous turf rolling deceleration (m/s^2) as a function of ground speed.
 * Shared by Ball.stepPhysics and PassingSystem solvers so predicted arrival speeds & flight times match 1:1.
 */
export function computeGroundRollAccel(horizSpeed: number): number {
  const speedT = THREE.MathUtils.clamp((horizSpeed - 6.0) / 14.0, 0, 1);
  return THREE.MathUtils.lerp(BALL_ROLL_FRICTION_LOW, BALL_ROLL_FRICTION_HIGH, speedT);
}

/**
 * 3D Football with procedural panel texture, contact shadow,
 * quaternion rolling kinematics, and sub-stepped Magnus/collision physics.
 */
export class Ball {
  public readonly radius = 0.22;
  public readonly mesh: THREE.Mesh;
  public readonly shadowMesh: THREE.Mesh;

  public readonly position = new THREE.Vector3(0, 0.22, 0);
  public readonly velocity = new THREE.Vector3(0, 0, 0);
  public readonly spin = new THREE.Vector3(0, 0, 0); // rad/s angular spin (spin.y = side curl)
  private readonly prevPosition = new THREE.Vector3(0, 0.22, 0);

  public goalScoredLock = false;
  public outOfBoundsLock = false;
  public manageResetExternally = true;
  public homeAttacksNorth = true;
  public lastTouchTeam: TeamSide | null = null;
  public lastTouchPlayerId: string | null = null;
  public lastKickTimeSec = -10;
  public lastKickSpeed = 0;
  public lastKickTeam: TeamSide | null = null;
  public lastShotTimeSec = -10;
  public lastShotId = 0;
  public lastShotTeam: TeamSide | null = null;
  public lastShotSuccessProb = 0.5;
  public isHeldByGK = false;
  public heldByGKTeam: TeamSide | null = null;

  // Live pass-in-flight metadata (zero GC) so receivers anticipate & body deflections never sabotage receptions
  public activePassTeam: TeamSide | null = null;
  public activePassReceiverId: string | null = null;
  public readonly activePassTargetPos = new THREE.Vector3();
  public activePassIsThrough = false;
  public activePassTimer = 0;

  public onWoodworkHit: ((pos: THREE.Vector3, normal: THREE.Vector3, speed: number, goalIndex: number) => void) | null = null;
  private autoResetTimer = 0;

  private readonly disposables: Array<{ dispose: () => void }> = [];

  // Physics constants (Controlled ground passes + soft parabolic lob drops)
  public readonly gravityAccel = BALL_GRAVITY; // -16.2 m/s^2 soft hang-time on lobs
  private readonly gravity = BALL_GRAVITY;
  private readonly groundRestitution = 0.44;
  private readonly airDrag = BALL_AIR_DRAG;
  public readonly magnusCoeff = 0.068; // Pronounced Finesse & Bézier penalty curl around the keeper
  public lastGoalMarginMeters = 0.5;

  // [HOOK: Part 4 VAR Replay] Record per-tick ball transform/velocity snapshots into ring buffer here.

  constructor(scene: THREE.Scene, maxAnisotropy: number) {
    const ballGeo = new THREE.SphereGeometry(this.radius, 32, 24);
    const ballTex = this.createFootballTexture(maxAnisotropy);
    const ballMat = new THREE.MeshPhysicalMaterial({
      map: ballTex,
      roughness: 0.28,
      metalness: 0.04,
      clearcoat: 0.42,
      clearcoatRoughness: 0.24,
    });

    this.mesh = new THREE.Mesh(ballGeo, ballMat);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.position.copy(this.position);
    scene.add(this.mesh);

    // Soft radial contact shadow on turf
    const shadowTex = this.createShadowBlobTexture();
    const shadowGeo = new THREE.PlaneGeometry(this.radius * 3.1, this.radius * 3.1);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    this.shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    this.shadowMesh.rotation.x = -Math.PI / 2;
    this.shadowMesh.position.set(0, 0.015, 0);
    scene.add(this.shadowMesh);

    this.disposables.push(ballGeo, ballTex, ballMat, shadowTex, shadowGeo, shadowMat);
  }

  private createFootballTexture(maxAnisotropy: number): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;

    // Crisp matte-white stitched leather base
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Subtle hexagonal leather panel seams across the entire sphere
    const hexR = 26;
    const hexDx = hexR * 1.5;
    const hexDy = hexR * Math.sqrt(3);
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 2.0;

    for (let row = -1; row <= 8; row++) {
      for (let col = -1; col <= 16; col++) {
        const cx = col * hexDx;
        const cy = row * hexDy + (col % 2 === 0 ? 0 : hexDy * 0.5);
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI) / 3;
          const px = cx + Math.cos(a) * hexR;
          const py = cy + Math.sin(a) * hexR;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();
      }
    }

    // Classic black pentagonal match-ball panels with crisp stitched borders & connecting seams
    const cols = 6;
    const rows = 3;
    const cellW = canvas.width / cols;
    const cellH = canvas.height / rows;

    const drawPentagon = (cx: number, cy: number, r: number) => {
      // Connecting panel spoke seams radiating outward from each pentagon vertex
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 2.2;
      for (let i = 0; i < 5; i++) {
        const a = (i * 2 * Math.PI) / 5 - Math.PI / 2;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
        ctx.lineTo(cx + Math.cos(a) * (r * 1.72), cy + Math.sin(a) * (r * 1.72));
        ctx.stroke();
      }

      // Pentagon fill with subtle inner highlight
      ctx.beginPath();
      for (let i = 0; i < 5; i++) {
        const a = (i * 2 * Math.PI) / 5 - Math.PI / 2;
        const px = cx + Math.cos(a) * r;
        const py = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = '#0f172a';
      ctx.fill();
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 2.2;
      ctx.stroke();
    };

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cx = (c + 0.5) * cellW + (r % 2 === 0 ? 0 : cellW * 0.5);
        const cy = (r + 0.5) * cellH;
        drawPentagon(cx % canvas.width, cy, 18.5);
        if (cx + 28 > canvas.width) {
          drawPentagon(cx - canvas.width, cy, 18.5);
        }
      }
    }

    // Polar cap pentagons
    drawPentagon(canvas.width * 0.5, 4, 17);
    drawPentagon(canvas.width * 0.5, canvas.height - 4, 17);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(8, maxAnisotropy);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    return texture;
  }

  private createShadowBlobTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
    grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.25)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(canvas);
  }

  public resetToCenter(): void {
    this.position.set(0, this.radius, 0);
    this.prevPosition.copy(this.position);
    this.velocity.set(0, 0, 0);
    this.spin.set(0, 0, 0);
    this.goalScoredLock = false;
    this.outOfBoundsLock = false;
    this.isHeldByGK = false;
    this.heldByGKTeam = null;
    this.autoResetTimer = 0;
    this.lastTouchTeam = null;
    this.lastTouchPlayerId = null;
    this.lastShotTimeSec = -10;
    this.lastShotTeam = null;
    this.clearActivePass();
    this.syncVisuals();
  }

  public placeAt(x: number, z: number): void {
    this.position.set(x, this.radius, z);
    this.prevPosition.copy(this.position);
    this.velocity.set(0, 0, 0);
    this.spin.set(0, 0, 0);
    this.goalScoredLock = false;
    this.outOfBoundsLock = false;
    this.isHeldByGK = false;
    this.heldByGKTeam = null;
    this.autoResetTimer = 0;
    this.lastShotTimeSec = -10;
    this.lastShotTeam = null;
    this.clearActivePass();
    this.syncVisuals();
  }

  public markPassInFlight(
    team: TeamSide,
    receiverId: string | null,
    targetX: number,
    targetZ: number,
    isThrough = false,
    duration = 2.4
  ): void {
    this.activePassTeam = team;
    this.activePassReceiverId = receiverId;
    this.activePassTargetPos.set(targetX, this.radius, targetZ);
    this.activePassIsThrough = isThrough;
    this.activePassTimer = duration;
  }

  public clearActivePass(): void {
    this.activePassTeam = null;
    this.activePassReceiverId = null;
    this.activePassIsThrough = false;
    this.activePassTimer = 0;
  }

  /**
   * Predicts where a rolling ground ball will be after `tSec` seconds using the exact
   * airDrag + continuous turf rolling friction equations from stepPhysics (zero GC).
   */
  public predictGroundPosition(tSec: number, out: THREE.Vector3): THREE.Vector3 {
    let px = this.position.x;
    let pz = this.position.z;
    let vx = this.velocity.x;
    let vz = this.velocity.z;
    const clampedT = THREE.MathUtils.clamp(tSec, 0, 2.2);
    const steps = 6;
    const stepDt = clampedT / steps;

    for (let i = 0; i < steps; i++) {
      const spd = Math.hypot(vx, vz);
      if (spd <= 0.04) break;
      const dragScale = Math.max(0, 1 - this.airDrag * stepDt);
      vx *= dragScale;
      vz *= dragScale;
      const postDragSpd = Math.hypot(vx, vz);
      if (postDragSpd > 0.02) {
        const drop = computeGroundRollAccel(postDragSpd) * stepDt;
        const rollScale = Math.max(0, postDragSpd - drop) / postDragSpd;
        vx *= rollScale;
        vz *= rollScale;
      }
      px += vx * stepDt;
      pz += vz * stepDt;
    }

    return out.set(
      THREE.MathUtils.clamp(px, -(PITCH_HALF_W - 0.6), PITCH_HALF_W - 0.6),
      this.radius,
      THREE.MathUtils.clamp(pz, -(PITCH_HALF_L - 0.8), PITCH_HALF_L - 0.8)
    );
  }

  /**
   * Explicitly records a live shot-on-goal trigger so GoalkeeperAI ONLY reacts AFTER a real shot is struck
   * (zero keeper pre-reaction during windup, dribbling, or normal passes).
   */
  public markShotTriggered(team: TeamSide, successProb = 0.5): number {
    this.clearActivePass();
    this.lastShotId += 1;
    this.lastShotTimeSec = performance.now() * 0.001;
    this.lastShotTeam = team;
    this.lastShotSuccessProb = THREE.MathUtils.clamp(successProb, 0.05, 0.99);
    return this.lastShotId;
  }

  public kick(
    impulseVel: THREE.Vector3,
    spinVec?: THREE.Vector3,
    touchTeam?: TeamSide,
    touchPlayerId?: string
  ): void {
    this.isHeldByGK = false;
    this.heldByGKTeam = null;
    this.clearActivePass();
    // Invalidate any prior shot trigger; ONLY actual shots explicitly call ball.markShotTriggered() AFTER kick()
    this.lastShotTeam = null;
    this.lastShotTimeSec = -10;
    this.velocity.copy(impulseVel);
    // Raise top-speed ceiling to 32.5 m/s so full-power strikes & top-bin curlers feel explosive and crisp
    const speed = this.velocity.length();
    if (speed > 32.5) {
      this.velocity.multiplyScalar(32.5 / speed);
    }
    this.lastKickTimeSec = performance.now() * 0.001;
    this.lastKickSpeed = this.velocity.length();
    if (spinVec) {
      this.spin.copy(spinVec);
    } else {
      this.spin.set(0, 0, 0);
    }
    if (touchTeam) {
      this.lastTouchTeam = touchTeam;
      this.lastKickTeam = touchTeam;
    }
    if (touchPlayerId) this.lastTouchPlayerId = touchPlayerId;
  }

  /**
   * Exact 120Hz physics forward integrator mirroring stepSingleSubStep's airborne forces
   * (gravity = -20.601, airDrag = 0.22, magnusCoeff = 0.068, spinDecay = 0.18).
   * Shared by PenaltySwipeDrawer & PenaltyMode so the 3D aim guide IS the real physical flight curve!
   */
  public static simulateAirborneTrajectory(
    startPos: THREE.Vector3,
    initVel: THREE.Vector3,
    initSpin: THREE.Vector3,
    goalLineZ: number,
    outPoints: THREE.Vector3[],
    sampleCount = 26
  ): { arrivalX: number; arrivalY: number; flightTime: number } {
    const dt = 1 / 120;
    const gravity = BALL_GRAVITY;
    const airDrag = 0.20;
    const magnusCoeff = 0.068;
    const spinDecayRate = 0.18;
    const radius = 0.22;
    const restitution = 0.44;

    let px = startPos.x;
    let py = startPos.y;
    let pz = startPos.z;
    let vx = initVel.x;
    let vy = initVel.y;
    let vz = initVel.z;
    let sx = initSpin.x;
    let sy = initSpin.y;
    let sz = initSpin.z;

    const goingNorth = goalLineZ < startPos.z;
    const maxSteps = 210;
    const traceX: number[] = [px];
    const traceY: number[] = [py];
    const traceZ: number[] = [pz];

    let elapsed = 0;
    for (let step = 0; step < maxSteps; step++) {
      vy += gravity * dt;

      const dragFactor = Math.max(0, 1 - airDrag * dt);
      vx *= dragFactor;
      vy *= dragFactor;
      vz *= dragFactor;

      if (sx * sx + sy * sy + sz * sz > 0.001) {
        const mx = (sy * vz - sz * vy) * magnusCoeff * dt;
        const my = (sz * vx - sx * vz) * magnusCoeff * dt;
        const mz = (sx * vy - sy * vx) * magnusCoeff * dt;
        vx += mx;
        vy += my;
        vz += mz;
        const spinDecay = Math.max(0, 1 - spinDecayRate * dt);
        sx *= spinDecay;
        sy *= spinDecay;
        sz *= spinDecay;
      }

      const prevX = px;
      const prevY = py;
      const prevZ = pz;
      px += vx * dt;
      py += vy * dt;
      pz += vz * dt;
      elapsed += dt;

      if (py < radius) {
        py = radius;
        if (vy < -0.85) {
          vy = Math.abs(vy) * restitution;
        } else {
          vy = 0;
        }
      }

      const crossedGoal = goingNorth ? pz <= goalLineZ : pz >= goalLineZ;
      if (crossedGoal) {
        const segZ = pz - prevZ;
        const frac = Math.abs(segZ) > 0.0001 ? THREE.MathUtils.clamp((goalLineZ - prevZ) / segZ, 0, 1) : 1;
        px = prevX + (px - prevX) * frac;
        py = Math.max(radius, prevY + (py - prevY) * frac);
        pz = goalLineZ;
        traceX.push(px);
        traceY.push(py);
        traceZ.push(pz);
        break;
      }

      traceX.push(px);
      traceY.push(py);
      traceZ.push(pz);
    }

    const lastIdx = traceX.length - 1;
    while (outPoints.length < sampleCount) {
      outPoints.push(new THREE.Vector3());
    }
    for (let i = 0; i < sampleCount; i++) {
      const f = ((i + 1) / sampleCount) * lastIdx;
      const idx0 = Math.floor(f);
      const idx1 = Math.min(lastIdx, idx0 + 1);
      const frac = f - idx0;
      outPoints[i].set(
        traceX[idx0] + (traceX[idx1] - traceX[idx0]) * frac,
        traceY[idx0] + (traceY[idx1] - traceY[idx0]) * frac,
        traceZ[idx0] + (traceZ[idx1] - traceZ[idx0]) * frac
      );
    }

    return {
      arrivalX: traceX[lastIdx],
      arrivalY: traceY[lastIdx],
      flightTime: elapsed,
    };
  }

  /**
   * Iterative 120Hz Physics Shot Solver for Penalty Kicks:
   * Solves exact initial velocity (vx, vy, vz) and Magnus spin so the 120Hz physics
   * simulator lands precisely at (targetX, targetY) on goalLineZ with realistic curl!
   */
  public static solvePenaltyLaunch(
    spotZ: number,
    goalLineZ: number,
    targetX: number,
    targetY: number,
    bendLateral: number,
    power: number,
    topspinX = -4.0
  ): { vel: THREE.Vector3; spin: THREE.Vector3 } {
    const startPos = new THREE.Vector3(0, 0.22, spotZ);
    const distZ = Math.abs(goalLineZ - spotZ);
    const dirZ = goalLineZ < spotZ ? -1 : 1;

    const vzMag = THREE.MathUtils.lerp(17.4, 29.2, THREE.MathUtils.clamp(power, 0.2, 1.0));
    const estT = distZ / Math.max(12, vzMag * 0.94);

    // bendLateral > 0 bows RIGHT mid-flight then curls LEFT back into goal
    // For dirZ = -1 (shooting north), a_x = spinY * vz * magnusCoeff => spinY > 0 accelerates LEFT (-X)!
    const spinY = THREE.MathUtils.clamp(bendLateral * 26.0, -34.0, 34.0) * (dirZ < 0 ? 1 : -1);
    const spin = new THREE.Vector3(topspinX, spinY, 0);

    let vx = targetX / estT + bendLateral * 4.4;
    let vy = (targetY - 0.22 + 0.5 * Math.abs(BALL_GRAVITY) * estT * estT) / estT;
    const vz = dirZ * vzMag;

    const tmpVel = new THREE.Vector3(vx, vy, vz);
    const scratchPts: THREE.Vector3[] = [];

    for (let iter = 0; iter < 5; iter++) {
      tmpVel.set(vx, vy, vz);
      if (tmpVel.length() > 32.0) {
        tmpVel.setLength(32.0);
      }
      const sim = Ball.simulateAirborneTrajectory(startPos, tmpVel, spin, goalLineZ, scratchPts, 6);
      const t = Math.max(0.22, sim.flightTime);
      vx += ((targetX - sim.arrivalX) / t) * 1.03;
      vy += ((targetY - sim.arrivalY) / t) * 1.03;
    }

    tmpVel.set(vx, vy, vz);
    if (tmpVel.length() > 32.0) {
      tmpVel.setLength(32.0);
    }
    return { vel: tmpVel, spin };
  }

  /**
   * Real-Time Trajectory Intersection Solver:
   * Simulates the ball's forward flight path (accounting for gravity, air drag, and
   * Magnus spin) to calculate the exact goal-line arrival point (targetX, targetY)
   * and time-to-impact (t_impact) for Predictive Goalkeeper Physics.
   */
  public predictGoalLineIntersection(
    goalZ: number,
    outPos: THREE.Vector3
  ): { headingTowardGoal: boolean; timeToGoal: number } {
    const dz = goalZ - this.position.z;
    const vz = this.velocity.z;
    // Must be moving toward goalZ and fast enough to be a shot/cross (> 7.5 m/s)
    if (dz * vz <= 0 || this.velocity.length() < 7.5) {
      return { headingTowardGoal: false, timeToGoal: Infinity };
    }

    let px = this.position.x;
    let py = this.position.y;
    let pz = this.position.z;
    let vx = this.velocity.x;
    let vy = this.velocity.y;
    let vzi = this.velocity.z;
    let sx = this.spin.x;
    let sy = this.spin.y;
    let sz = this.spin.z;

    const simDt = 0.02;
    const maxSteps = 110; // up to 2.2s forward lookahead
    const signToGoal = Math.sign(dz);

    for (let step = 1; step <= maxSteps; step++) {
      const prevPx = px;
      const prevPy = py;
      const prevPz = pz;

      // Gravity + drag
      vy += this.gravity * simDt;
      const drag = Math.max(0, 1 - this.airDrag * simDt);
      vx *= drag;
      vy *= drag;
      vzi *= drag;

      // Magnus effect: spin x velocity
      if (sx * sx + sy * sy + sz * sz > 0.001) {
        const mx = (sy * vzi - sz * vy) * this.magnusCoeff * simDt;
        const my = (sz * vx - sx * vzi) * this.magnusCoeff * simDt;
        const mz = (sx * vy - sy * vx) * this.magnusCoeff * simDt;
        vx += mx;
        vy += my;
        vzi += mz;
        const spinDecay = Math.max(0, 1 - 0.18 * simDt);
        sx *= spinDecay;
        sy *= spinDecay;
        sz *= spinDecay;
      }

      px += vx * simDt;
      py += vy * simDt;
      pz += vzi * simDt;

      // Bounce off turf during predicted trajectory
      if (py < this.radius) {
        py = this.radius;
        if (vy < -0.85) {
          vy = Math.abs(vy) * this.groundRestitution;
        } else {
          vy = 0;
        }
      }

      const crossedGoalPlane = (goalZ - pz) * signToGoal <= 0;
      if (crossedGoalPlane) {
        const segZ = pz - prevPz;
        const frac = Math.abs(segZ) > 0.0001 ? THREE.MathUtils.clamp((goalZ - prevPz) / segZ, 0, 1) : 1;
        const hitX = THREE.MathUtils.lerp(prevPx, px, frac);
        const hitY = Math.max(this.radius, THREE.MathUtils.lerp(prevPy, py, frac));
        const timeToGoal = (step - 1 + frac) * simDt;

        outPos.set(hitX, hitY, goalZ);
        const headingTowardGoal = Math.abs(hitX) <= 5.4 && hitY <= 3.55;
        return { headingTowardGoal, timeToGoal };
      }
    }

    return { headingTowardGoal: false, timeToGoal: Infinity };
  }

  public update(
    dt: number,
    pitch: Pitch,
    sound: SoundFX,
    onGoalScored: (evt: GoalScoredEvent) => void,
    onOutOfBounds?: (evt: OutOfBoundsEvent) => void
  ): void {
    if (this.goalScoredLock && !this.manageResetExternally) {
      this.autoResetTimer -= dt;
      if (this.autoResetTimer <= 0) {
        this.resetToCenter();
      }
    }

    // 120Hz deterministic sub-stepping (at least 2 sub-steps per frame)
    const subSteps = Math.max(2, Math.ceil(dt * 120));
    const subDt = dt / subSteps;

    for (let step = 0; step < subSteps; step++) {
      this.stepPhysics(subDt, pitch, sound, onGoalScored, onOutOfBounds);
    }

    this.syncVisuals();
  }

  public stepSingleSubStep(
    subDt: number,
    pitch: Pitch,
    sound: SoundFX,
    onGoalScored: (evt: GoalScoredEvent) => void,
    onOutOfBounds?: (evt: OutOfBoundsEvent) => void
  ): void {
    this.stepPhysics(subDt, pitch, sound, onGoalScored, onOutOfBounds);
  }

  public commitVisuals(): void {
    this.syncVisuals();
  }

  private stepPhysics(
    dt: number,
    pitch: Pitch,
    sound: SoundFX,
    onGoalScored: (evt: GoalScoredEvent) => void,
    onOutOfBounds?: (evt: OutOfBoundsEvent) => void
  ): void {
    // Ball is locked cleanly inside the goalkeeper's hands — zero physics drift or bounce
    if (this.isHeldByGK) {
      this.velocity.set(0, 0, 0);
      this.spin.set(0, 0, 0);
      this.clearActivePass();
      return;
    }

    if (this.activePassTimer > 0) {
      this.activePassTimer = Math.max(0, this.activePassTimer - dt);
      if (this.activePassTimer <= 0) {
        this.clearActivePass();
      }
    }

    // 1. Gravity
    this.velocity.y += this.gravity * dt;

    // 2. Aerodynamic drag
    const speed = this.velocity.length();
    if (speed > 0.001) {
      const dragFactor = Math.max(0, 1 - this.airDrag * dt);
      this.velocity.multiplyScalar(dragFactor);
    }

    // 3. Magnus Effect (F_magnus ~ spin x velocity)
    if (this.spin.lengthSq() > 0.001 && speed > 0.5) {
      _magnusForce.crossVectors(this.spin, this.velocity).multiplyScalar(this.magnusCoeff * dt);
      this.velocity.add(_magnusForce);
      this.spin.multiplyScalar(Math.max(0, 1 - 0.18 * dt));
    }

    // 4. Integrate position (record prevPosition for swept continuous goal-line & endline checks)
    this.prevPosition.copy(this.position);
    this.position.addScaledVector(this.velocity, dt);

    // 5. Ground collision, spin-induced kick-off bounce & smooth continuous turf friction
    if (this.position.y <= this.radius) {
      this.position.y = this.radius;

      if (this.velocity.y < -0.85) {
        const impactVy = Math.abs(this.velocity.y);
        sound.playBounce(impactVy);
        this.velocity.y = impactVy * this.groundRestitution;

        // Spin-induced kick-off bounce (topspin accelerates forward, side-spin kicks laterally)
        const horizSpd = Math.hypot(this.velocity.x, this.velocity.z);
        if (horizSpd > 1.2) {
          const dirX = this.velocity.x / horizSpd;
          const dirZ = this.velocity.z / horizSpd;
          const rightX = -dirZ;
          const rightZ = dirX;
          const sideKick = THREE.MathUtils.clamp(this.spin.y * 0.14, -2.4, 2.4);
          const topKick = THREE.MathUtils.clamp(Math.hypot(this.spin.x, this.spin.z) * 0.08, 0, 1.8);
          this.velocity.x += rightX * sideKick + dirX * topKick;
          this.velocity.z += rightZ * sideKick + dirZ * topKick;
        }
        this.spin.multiplyScalar(0.66);
      } else {
        this.velocity.y = 0;
        const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
        if (horizSpeed > 0.02) {
          // Smooth continuous rolling deceleration (eliminates abrupt speed-threshold braking jumps)
          const drop = computeGroundRollAccel(horizSpeed) * dt;
          const scale = Math.max(0, horizSpeed - drop) / horizSpeed;
          this.velocity.x *= scale;
          this.velocity.z *= scale;
        } else {
          this.velocity.x = 0;
          this.velocity.z = 0;
          this.spin.set(0, 0, 0);
        }
      }
    }

    // 6. Goalpost & crossbar cylinder colliders (preserves shooter's lastTouchTeam on pure woodwork ricochet)
    for (const seg of pitch.postColliders) {
      _segVec.subVectors(seg.end, seg.start);
      const segLenSq = _segVec.lengthSq();
      if (segLenSq < 1e-6) continue;

      _toBall.subVectors(this.position, seg.start);
      const t = THREE.MathUtils.clamp(_toBall.dot(_segVec) / segLenSq, 0, 1);
      _closestPt.copy(seg.start).addScaledVector(_segVec, t);

      _normal.subVectors(this.position, _closestPt);
      const dist = _normal.length();
      const minDist = this.radius + seg.radius;

      if (dist < minDist && dist > 1e-5) {
        _normal.divideScalar(dist);
        this.position.addScaledVector(_normal, minDist - dist);

        const vn = this.velocity.dot(_normal);
        if (vn < 0) {
          const impactSpeed = Math.abs(vn);
          const goalIndex = seg.start.z < 0 ? 0 : 1;
          sound.playPostClang(impactSpeed);
          pitch.triggerWoodworkShake(goalIndex, impactSpeed);
          if (impactSpeed > 2.2) {
            this.onWoodworkHit?.(_closestPt, _normal, impactSpeed, goalIndex);
          }
          this.velocity.addScaledVector(_normal, -(1 + seg.restitution) * vn);
          this.spin.multiplyScalar(0.5);
        }
      }
    }

    // 7. Law 10 Swept Continuous Goal Detection (100% Spherical Volume) & Inside-Net Containment
    for (let i = 0; i < pitch.goalBoxes.length; i++) {
      const box = pitch.goalBoxes[i];
      const prevRelZ = (this.prevPosition.z - box.lineZ) * box.outwardSign;
      const curRelZ = (this.position.z - box.lineZ) * box.outwardSign;

      // Continuous swept crossing of the exact 100%-sphere goal-completion plane (relZ === this.radius)
      if (!this.goalScoredLock && !this.outOfBoundsLock && curRelZ >= this.radius && curRelZ < box.depth + 2.5) {
        const dz = curRelZ - prevRelZ;
        const frac = dz > 1e-5 ? THREE.MathUtils.clamp((this.radius - prevRelZ) / dz, 0, 1) : 1;
        const crossX = THREE.MathUtils.lerp(this.prevPosition.x, this.position.x, frac);
        const crossY = THREE.MathUtils.lerp(this.prevPosition.y, this.position.y, frac);

        const clearInsidePosts = Math.abs(crossX) < box.halfWidth - this.radius;
        const clearBelowCrossbar = crossY < box.height - this.radius;

        if (clearInsidePosts && clearBelowCrossbar) {
          this.goalScoredLock = true;
          this.outOfBoundsLock = true; // Guarantee corner/goal-kick can NEVER fire after a goal!
          this.lastGoalMarginMeters = Math.max(0.005, curRelZ - this.radius);
          this.autoResetTimer = 2.5;
          const impactSpeed = this.velocity.length();
          pitch.triggerNetRipple(i, this.position, Math.max(12, impactSpeed));
          sound.playGoalCelebration();

          const shotSpeedKmh = Math.round(impactSpeed * 3.6);
          const spinRpm = Math.round(Math.abs(this.spin.y) * 9.55);
          const defendingTeam: TeamSide =
            box.id === 'north'
              ? this.homeAttacksNorth
                ? 'away'
                : 'home'
              : this.homeAttacksNorth
                ? 'home'
                : 'away';
          const scoringTeam: TeamSide = defendingTeam === 'home' ? 'away' : 'home';
          onGoalScored({
            goalId: box.id,
            scoringTeam,
            shotSpeedKmh,
            spinRpm,
          });
        }
      }

      // Inside-net pocket containment & natural net-pocket velocity damping
      const insideFrameX = Math.abs(this.position.x) <= box.halfWidth - 0.02;
      const insideFrameY = this.position.y <= box.height - 0.02;
      if (curRelZ > 0 && curRelZ < box.depth + 2.0 && insideFrameX && insideFrameY) {
        if (this.goalScoredLock && curRelZ > 0.35) {
          // Gentle aerodynamic/net-pocket damping so the ball settles naturally inside the net
          const pocketDrag = Math.max(0, 1 - 2.6 * dt);
          this.velocity.x *= pocketDrag;
          this.velocity.z *= pocketDrag;
        }

        const maxBackZ = box.depth - this.radius;
        if (curRelZ > maxBackZ) {
          const hitSpd = this.velocity.length();
          this.position.z = box.lineZ + box.outwardSign * maxBackZ;
          this.velocity.z *= -0.18;
          this.velocity.x *= 0.48;
          this.velocity.y *= 0.52;
          if (hitSpd > 2.2) {
            pitch.triggerNetRipple(i, this.position, hitSpd);
          }
        }

        const maxSideX = box.halfWidth - this.radius;
        if (Math.abs(this.position.x) > maxSideX) {
          const hitSpd = this.velocity.length();
          this.position.x = Math.sign(this.position.x) * maxSideX;
          this.velocity.x *= -0.22;
          this.velocity.z *= 0.62;
          if (hitSpd > 2.2) {
            pitch.triggerNetRipple(i, this.position, hitSpd);
          }
        }

        const maxRoofY = box.height - this.radius;
        if (this.position.y > maxRoofY) {
          const hitSpd = this.velocity.length();
          this.position.y = maxRoofY;
          this.velocity.y *= -0.22;
          if (hitSpd > 2.2) {
            pitch.triggerNetRipple(i, this.position, hitSpd);
          }
        }
      }
    }

    // 8. Swept Out-of-bounds detection (touchlines |x| > 34 or goal lines |z| > 52.5 strictly outside goal frame)
    if (onOutOfBounds && !this.goalScoredLock && !this.outOfBoundsLock) {
      const halfW = pitch.config.width / 2; // 34
      const halfL = pitch.config.length / 2; // 52.5
      const halfGoalW = pitch.config.goalWidth / 2; // 3.66
      const lastTeam: TeamSide = this.lastTouchTeam ?? 'home';
      const otherTeam: TeamSide = lastTeam === 'home' ? 'away' : 'home';

      if (Math.abs(this.position.x) > halfW + this.radius) {
        this.outOfBoundsLock = true;
        const clampedX = Math.sign(this.position.x) * (halfW - 0.5);
        const clampedZ = THREE.MathUtils.clamp(this.position.z, -halfL + 1.5, halfL - 1.5);
        onOutOfBounds({
          type: 'Throw-in',
          awardedTo: otherTeam,
          restartPos: new THREE.Vector3(clampedX, this.radius, clampedZ),
        });
      } else if (Math.abs(this.position.z) > halfL + this.radius) {
        const isNorthLine = this.position.z < 0;
        const linePlaneZ = (isNorthLine ? -1 : 1) * (halfL + this.radius);
        const segZ = this.position.z - this.prevPosition.z;
        const frac = Math.abs(segZ) > 1e-5 ? THREE.MathUtils.clamp((linePlaneZ - this.prevPosition.z) / segZ, 0, 1) : 1;
        const crossX = THREE.MathUtils.lerp(this.prevPosition.x, this.position.x, frac);
        const crossY = THREE.MathUtils.lerp(this.prevPosition.y, this.position.y, frac);

        const strictlyInsideGoalFrame =
          Math.abs(crossX) < halfGoalW - this.radius && crossY < pitch.config.goalHeight - this.radius;

        if (!strictlyInsideGoalFrame) {
          this.outOfBoundsLock = true;
          const defendingTeam: TeamSide = isNorthLine
            ? this.homeAttacksNorth
              ? 'away'
              : 'home'
            : this.homeAttacksNorth
              ? 'home'
              : 'away';
          const attackingTeam: TeamSide = defendingTeam === 'home' ? 'away' : 'home';

          if (lastTeam === defendingTeam) {
            // Corner kick for attacking team (deflecting defender or goalkeeper last touched)
            const cornerX = Math.sign(crossX || 1) * (halfW - 0.5);
            const cornerZ = (isNorthLine ? -1 : 1) * (halfL - 0.5);
            onOutOfBounds({
              type: 'Corner Kick',
              awardedTo: attackingTeam,
              restartPos: new THREE.Vector3(cornerX, this.radius, cornerZ),
            });
          } else {
            // Goal kick for defending team (6-yard box)
            const goalKickZ = (isNorthLine ? -1 : 1) * (halfL - SIX_YARD_DEPTH);
            const goalKickX = Math.sign(crossX || 1) * 3.5;
            onOutOfBounds({
              type: 'Goal Kick',
              awardedTo: defendingTeam,
              restartPos: new THREE.Vector3(goalKickX, this.radius, goalKickZ),
            });
          }
        }
      }
    }

    // 9. Soft perimeter ad-board rebound (scaled to 64m x 42m LED perimeter)
    const boundX = PITCH_HALF_W + 4.0 - this.radius;
    const boundZ = PITCH_HALF_L + 4.4 - this.radius;
    if (Math.abs(this.position.x) > boundX) {
      this.position.x = Math.sign(this.position.x) * boundX;
      this.velocity.x *= -0.58;
    }
    if (Math.abs(this.position.z) > boundZ) {
      const inGoalX = Math.abs(this.position.x) < pitch.config.goalWidth / 2;
      if (!inGoalX || Math.abs(this.position.z) > boundZ) {
        this.position.z = Math.sign(this.position.z) * boundZ;
        this.velocity.z *= -0.58;
      }
    }

    // 10. Accurate quaternion rolling rotation (up x velocity) + mid-air spin
    const horizVx = this.velocity.x;
    const horizVz = this.velocity.z;
    const horizSpeed = Math.hypot(horizVx, horizVz);

    if (this.position.y <= this.radius + 0.03 && horizSpeed > 0.02) {
      _rollAxis.set(horizVz, 0, -horizVx).normalize();
      const angle = (horizSpeed * dt) / this.radius;
      _deltaQuat.setFromAxisAngle(_rollAxis, angle);
      this.mesh.quaternion.premultiply(_deltaQuat);
    } else if (speed > 0.2) {
      _rollAxis.set(horizVz, this.spin.y * 0.25, -horizVx);
      if (_rollAxis.lengthSq() > 1e-5) {
        _rollAxis.normalize();
        const angle = (speed * dt) / (this.radius * 1.15);
        _deltaQuat.setFromAxisAngle(_rollAxis, angle);
        this.mesh.quaternion.premultiply(_deltaQuat);
      }
    }
  }

  private syncVisuals(): void {
    this.mesh.position.copy(this.position);

    const heightAboveGround = Math.max(0, this.position.y - this.radius);
    const scale = Math.max(0.45, 1 - heightAboveGround * 0.12);
    this.shadowMesh.position.set(this.position.x, 0.015, this.position.z);
    this.shadowMesh.scale.set(scale, scale, 1);
    (this.shadowMesh.material as THREE.MeshBasicMaterial).opacity = Math.max(
      0.1,
      0.48 - heightAboveGround * 0.08
    );
  }

  public dispose(): void {
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
