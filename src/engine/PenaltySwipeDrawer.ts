import * as THREE from 'three';
import { Ball } from './Ball';
import { REGULATION_PITCH } from './Pitch';

export interface PenaltySwipePoint {
  x: number; // 0..1 normalized screen X
  y: number; // 0..1 normalized screen Y
  t: number; // timestamp in ms (performance.now())
}

export interface PenaltyShotSolution {
  valid: boolean;
  targetX: number;
  targetY: number;
  controlX: number; // 3D Quadratic Bézier mid-flight lateral control point
  power: number; // 0..1 ease-out velocity-mapped power
  curveSpinY: number; // Magnus lateral spin (rad/s)
  topspinX: number; // Topspin dip (rad/s)
  bendLateral: number; // Signed mid-drag horizontal bend (-1..1)
  isExtremePower: boolean; // power > 0.90
}

const DOT_COUNT = 26;
const COLOR_EMERALD = new THREE.Color(0x10b981);
const COLOR_AMBER = new THREE.Color(0xf59e0b);
const COLOR_ORANGE = new THREE.Color(0xf97316);
const COLOR_RED = new THREE.Color(0xef4444);

const _raycaster = new THREE.Raycaster();
const _ndc = new THREE.Vector2();
const _hitPoint = new THREE.Vector3();
const _p0 = new THREE.Vector3();
const _sample = new THREE.Vector3();
const _tmpColor = new THREE.Color();

/**
 * Freehand Swipe-to-Shoot 3D Bézier Trajectory Drawer:
 * - Zero static aim reticle or target circle inside the goal
 * - Projects live pointer drag onto the goal plane & curves a glowing 3D Bézier trajectory ribbon
 * - Maps swipe speed (pathLength / swipeDuration) through a smooth ease-out power ramp
 * - Transitions glow Emerald Green -> Amber/Orange -> Red with >90% extreme-power jitter & risk cone
 */
export class PenaltySwipeDrawer {
  private readonly spotZ: number;
  private readonly goalLineZ: number;
  private readonly goalPlane: THREE.Plane;
  private readonly ballRadius = 0.22;

  private readonly group = new THREE.Group();
  private readonly dots: THREE.Mesh[] = [];
  private readonly halos: THREE.Mesh[] = [];
  private readonly dotMat: THREE.MeshBasicMaterial;
  private readonly haloMat: THREE.MeshBasicMaterial;
  private readonly lineGeo: THREE.BufferGeometry;
  private readonly lineMat: THREE.LineBasicMaterial;
  private readonly lineMesh: THREE.Line;
  private readonly linePositions: Float32Array;
  private readonly simPoints: THREE.Vector3[] = [];
  private readonly disposables: Array<{ dispose: () => void }> = [];

  private currentSolution: PenaltyShotSolution = {
    valid: false,
    targetX: 0,
    targetY: 1.25,
    controlX: 0,
    power: 0.5,
    curveSpinY: 0,
    topspinX: -3.0,
    bendLateral: 0,
    isExtremePower: false,
  };

  private controlX = 0;
  private controlY = 1.2;
  private isVisible = false;
  private jitterTime = 0;

  constructor(spotZ: number, goalLineZ: number) {
    this.spotZ = spotZ;
    this.goalLineZ = goalLineZ;
    // Plane equation: normal (0, 0, 1) · P + (-goalLineZ) = 0  =>  z = goalLineZ
    this.goalPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -goalLineZ);

    const dotGeo = new THREE.SphereGeometry(0.085, 10, 8);
    const haloGeo = new THREE.SphereGeometry(0.155, 10, 8);
    this.dotMat = new THREE.MeshBasicMaterial({
      color: 0x10b981,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
    });
    this.haloMat = new THREE.MeshBasicMaterial({
      color: 0x10b981,
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    for (let i = 0; i < DOT_COUNT; i++) {
      const t = (i + 1) / DOT_COUNT;
      const scale = 0.55 + Math.sin(t * Math.PI * 0.85) * 0.55 + (i === DOT_COUNT - 1 ? 0.35 : 0);

      const dot = new THREE.Mesh(dotGeo, this.dotMat);
      dot.scale.setScalar(scale);
      this.group.add(dot);
      this.dots.push(dot);

      const halo = new THREE.Mesh(haloGeo, this.haloMat);
      halo.scale.setScalar(scale * 1.15);
      this.group.add(halo);
      this.halos.push(halo);
    }

    // Subtle continuous glowing Bézier spine connecting the dotted beads
    const spineCount = DOT_COUNT + 1;
    this.linePositions = new Float32Array(spineCount * 3);
    this.lineGeo = new THREE.BufferGeometry();
    this.lineGeo.setAttribute('position', new THREE.BufferAttribute(this.linePositions, 3));
    this.lineMat = new THREE.LineBasicMaterial({
      color: 0x10b981,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    this.lineMesh = new THREE.Line(this.lineGeo, this.lineMat);
    this.group.add(this.lineMesh);

    this.group.visible = false;
    this.disposables.push(dotGeo, haloGeo, this.dotMat, this.haloMat, this.lineGeo, this.lineMat);
  }

  public attachToScene(scene: THREE.Scene): void {
    if (!this.group.parent) {
      scene.add(this.group);
    }
  }

  public hide(): void {
    this.isVisible = false;
    this.group.visible = false;
    this.currentSolution.valid = false;
  }

  /**
   * Animates live high-frequency jitter whenever power exceeds 90% and subtle dot pulse.
   */
  public tick(dt: number): void {
    if (!this.isVisible || !this.currentSolution.valid) return;
    this.jitterTime += dt;
    this.refreshBezierMeshes();
  }

  /**
   * Maps a live freehand screen drag into a 3D Bézier trajectory ribbon & physics shot parameters.
   */
  public updateFromSwipe(points: PenaltySwipePoint[], camera: THREE.PerspectiveCamera): PenaltyShotSolution {
    if (points.length < 2) {
      this.hide();
      return { ...this.currentSolution, valid: false };
    }

    const start = points[0];
    const end = points[points.length - 1];
    const upwardDrag = start.y - end.y; // positive when dragging upward toward goal

    // Measure total freehand arc length and duration for ease-out swipe velocity power
    let pathLength = 0;
    for (let i = 1; i < points.length; i++) {
      pathLength += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    }

    if (pathLength < 0.04 || upwardDrag < 0.02) {
      this.group.visible = false;
      this.isVisible = false;
      this.currentSolution.valid = false;
      return { ...this.currentSolution, valid: false };
    }

    const durationSec = Math.max(0.06, (end.t - start.t) / 1000);
    const swipeVelocity = pathLength / durationSec; // normalized screen units / sec

    // Smooth ease-out curve for power: responsive without feeling twitchy
    // Combines swipe velocity (primary) with a gentle length contribution for deliberate long drags
    const velNorm = THREE.MathUtils.clamp((swipeVelocity - 0.32) / 2.55, 0, 1);
    const lenNorm = THREE.MathUtils.clamp((pathLength - 0.06) / 0.52, 0, 1);
    const blendedInput = THREE.MathUtils.clamp(velNorm * 0.78 + lenNorm * 0.22, 0, 1);
    const easeOutPower = 1 - Math.pow(1 - blendedInput, 2.25);
    const power = THREE.MathUtils.clamp(0.24 + easeOutPower * 0.76, 0.24, 1.0);

    // Raycast end of swipe directly onto the 3D goal plane (z = goalLineZ)
    _ndc.set(end.x * 2 - 1, -(end.y * 2 - 1));
    _raycaster.setFromCamera(_ndc, camera);
    const hit = _raycaster.ray.intersectPlane(this.goalPlane, _hitPoint);

    const maxAimX = REGULATION_PITCH.goalWidth * 0.5 + 0.78;
    let targetX: number;
    let targetY: number;
    if (hit) {
      // Generous goal frame range so players can graze inside posts or risk going slightly wide/over
      targetX = THREE.MathUtils.clamp(_hitPoint.x, -maxAimX, maxAimX);
      targetY = THREE.MathUtils.clamp(_hitPoint.y, 0.32, 3.05);
    } else {
      targetX = THREE.MathUtils.clamp((end.x - 0.5) * 9.6, -maxAimX, maxAimX);
      targetY = THREE.MathUtils.clamp(0.45 + upwardDrag * 4.4, 0.32, 3.05);
    }

    // Measure mid-drag curvature deviation from straight start -> end chord
    const chordX = end.x - start.x;
    const chordY = end.y - start.y;
    const chordLen = Math.hypot(chordX, chordY) || 1;
    // Perpendicular vector pointing right of the drag direction
    const perpX = -chordY / chordLen;
    const perpY = chordX / chordLen;

    let signedBendSum = 0;
    let maxAbsBend = 0;
    let sampleCount = 0;
    for (let i = 1; i < points.length - 1; i++) {
      const p = points[i];
      const frac = i / (points.length - 1);
      // Emphasize mid-drag points (20%..80%)
      if (frac < 0.18 || frac > 0.82) continue;
      const projX = start.x + chordX * frac;
      const projY = start.y + chordY * frac;
      const dx = p.x - projX;
      const dy = p.y - projY;
      // Signed lateral bow (positive = bows right on screen, meaning ball curves back LEFT!)
      const signedDev = dx * perpX + dy * perpY;
      signedBendSum += signedDev;
      if (Math.abs(signedDev) > Math.abs(maxAbsBend)) {
        maxAbsBend = signedDev;
      }
      sampleCount++;
    }

    const avgBend = sampleCount > 0 ? signedBendSum / sampleCount : 0;
    const combinedBend = avgBend * 0.55 + maxAbsBend * 0.45;
    // Positive bendLateral means curve bows RIGHT mid-flight then curls LEFT into goal
    const bendLateral = THREE.MathUtils.clamp(combinedBend * 5.6, -1, 1);

    // Shape 3D Quadratic Bézier control point to match player's drawn arc
    const midX = targetX * 0.5 + bendLateral * 3.15;
    const naturalArcBoost = THREE.MathUtils.lerp(0.95, 0.22, power) + Math.abs(bendLateral) * 0.25;
    const midY = THREE.MathUtils.clamp(
      (this.ballRadius + targetY) * 0.5 + naturalArcBoost,
      0.45,
      3.35
    );

    this.controlX = THREE.MathUtils.clamp(midX, -4.8, 4.8);
    this.controlY = midY;

    // Matching Magnus side-spin (exact spinY is further solved in PenaltyMode from controlX & flight time T)
    const curveSpinY = THREE.MathUtils.clamp(-bendLateral * 22.0, -24.0, 24.0);
    // Topspin dip increases on driven strikes so high curlers dip under the crossbar
    const topspinX = power > 0.58 ? THREE.MathUtils.lerp(-3.5, -9.2, (power - 0.58) / 0.42) : -2.2;

    this.currentSolution = {
      valid: true,
      targetX,
      targetY,
      controlX: this.controlX,
      power,
      curveSpinY,
      topspinX,
      bendLateral,
      isExtremePower: power > 0.9,
    };

    this.isVisible = true;
    this.group.visible = true;
    this.refreshBezierMeshes();

    return { ...this.currentSolution };
  }

  /**
   * Returns the finalized launch target on swipe release, applying the small extreme-power
   * accuracy variance cone ONLY when power > 90% (genuine post/bar risk on top-corner rockets).
   */
  public finalizeReleaseSolution(): PenaltyShotSolution {
    const sol = { ...this.currentSolution };
    if (!sol.valid) return sol;

    if (sol.power > 0.9) {
      const excess = THREE.MathUtils.clamp((sol.power - 0.9) / 0.1, 0, 1);
      // Small accuracy variance cone at extreme power (clips post/bar if pushed to the edge)
      const jitterX = (Math.random() * 2 - 1) * (0.24 + excess * 0.34);
      const jitterY = (Math.random() * 2 - 1) * (0.16 + excess * 0.24);
      sol.targetX = THREE.MathUtils.clamp(sol.targetX + jitterX, -REGULATION_PITCH.goalWidth * 0.65, REGULATION_PITCH.goalWidth * 0.65);
      sol.targetY = THREE.MathUtils.clamp(sol.targetY + jitterY, 0.28, 3.25);
    }
    return sol;
  }

  private refreshBezierMeshes(): void {
    const sol = this.currentSolution;
    const p = sol.power;

    // Dynamic Power Color: Emerald Green (0..0.58) -> Amber/Orange (0.58..0.88) -> Red (0.88..1.0)
    if (p <= 0.58) {
      const k = THREE.MathUtils.clamp((p - 0.24) / 0.34, 0, 1);
      _tmpColor.copy(COLOR_EMERALD).lerp(COLOR_AMBER, k * 0.55);
    } else if (p <= 0.88) {
      const k = THREE.MathUtils.clamp((p - 0.58) / 0.3, 0, 1);
      _tmpColor.copy(COLOR_AMBER).lerp(COLOR_ORANGE, k);
    } else {
      const k = THREE.MathUtils.clamp((p - 0.88) / 0.12, 0, 1);
      _tmpColor.copy(COLOR_ORANGE).lerp(COLOR_RED, k);
    }

    this.dotMat.color.copy(_tmpColor);
    this.haloMat.color.copy(_tmpColor);
    this.lineMat.color.copy(_tmpColor);

    const pulse = 0.86 + Math.sin(this.jitterTime * 9.5) * 0.1;
    this.dotMat.opacity = pulse;
    this.haloMat.opacity = sol.isExtremePower ? 0.36 : 0.24;

    // Run exact 120Hz Ball physics simulation so the visual aim guide IS the real curved flight path!
    _p0.set(0, this.ballRadius, this.spotZ);
    const { vel: solvedVel, spin: solvedSpin } = Ball.solvePenaltyLaunch(
      this.spotZ,
      this.goalLineZ,
      sol.targetX,
      sol.targetY,
      sol.bendLateral,
      sol.power,
      sol.topspinX
    );
    Ball.simulateAirborneTrajectory(
      _p0,
      solvedVel,
      solvedSpin,
      this.goalLineZ,
      this.simPoints,
      DOT_COUNT
    );

    // Extreme-power (>90%) high-frequency visual jitter along the glowing trajectory
    const jitterAmp = sol.isExtremePower
      ? 0.035 + ((p - 0.9) / 0.1) * 0.095
      : 0;

    // Spine point 0 at penalty spot
    this.linePositions[0] = _p0.x;
    this.linePositions[1] = _p0.y + 0.03;
    this.linePositions[2] = _p0.z;

    for (let i = 0; i < DOT_COUNT; i++) {
      const t = (i + 1) / DOT_COUNT;
      const pt = this.simPoints[i];
      let bx = pt.x;
      let by = pt.y;
      const bz = pt.z;

      if (jitterAmp > 0) {
        const weight = t * t;
        bx += Math.sin(this.jitterTime * 54 + i * 2.7) * jitterAmp * weight;
        by += Math.cos(this.jitterTime * 61 + i * 3.1) * jitterAmp * 0.72 * weight;
      }

      _sample.set(bx, Math.max(this.ballRadius, by), bz);
      this.dots[i].position.copy(_sample);
      this.halos[i].position.copy(_sample);

      const idx = (i + 1) * 3;
      this.linePositions[idx] = _sample.x;
      this.linePositions[idx + 1] = _sample.y;
      this.linePositions[idx + 2] = _sample.z;
    }

    const posAttr = this.lineGeo.getAttribute('position') as THREE.BufferAttribute;
    posAttr.needsUpdate = true;
  }

  public dispose(): void {
    if (this.group.parent) {
      this.group.parent.remove(this.group);
    }
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
