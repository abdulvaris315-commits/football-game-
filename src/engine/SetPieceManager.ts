import * as THREE from 'three';
import type { Ball } from './Ball';
import { PENALTY_BOX_DEPTH, PENALTY_BOX_HALF_W, PITCH_HALF_L, PITCH_HALF_W } from './Pitch';
import type { StickmanPlayer } from './StickmanPlayer';
import type { OutOfBoundsEvent } from './types';

export type CornerTargetZone = 'Near Post' | 'Penalty Spot' | 'Far Post';

const ARC_SAMPLES = 22;

/**
 * 3D Set-Piece Targeting & Trajectory Visual Director:
 * - Corner Kicks: Interactive 3D box target reticle (Near Post / Penalty Spot / Far Post)
 *   + live curved Magnus trajectory arc weighted by taker's Crossing & Curve stats.
 * - Free Kicks / Goal Kicks / Throw-Ins: Live directional aim & parabolic curve preview.
 */
export class SetPieceManager {
  private readonly group = new THREE.Group();
  private readonly reticleRing: THREE.Mesh;
  private readonly reticleCore: THREE.Mesh;
  private readonly arcLine: THREE.Line;
  private readonly arcPositions: Float32Array;
  private readonly disposables: Array<{ dispose: () => void }> = [];

  public readonly targetPoint = new THREE.Vector3();
  private readonly rawAimPoint = new THREE.Vector3();
  public activeCornerZone: CornerTargetZone | null = null;
  public lockedTeammate: StickmanPlayer | null = null;
  public lockedTeammateName: string | null = null;
  private initializedForEvent: OutOfBoundsEvent | null = null;

  constructor(scene: THREE.Scene) {
    const ringGeo = new THREE.RingGeometry(0.9, 1.18, 36);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.reticleRing = new THREE.Mesh(ringGeo, ringMat);
    this.reticleRing.rotation.x = -Math.PI / 2;
    this.reticleRing.position.y = 0.04;
    this.group.add(this.reticleRing);

    const coreGeo = new THREE.CircleGeometry(0.28, 20);
    const coreMat = new THREE.MeshBasicMaterial({
      color: 0x10b981,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.reticleCore = new THREE.Mesh(coreGeo, coreMat);
    this.reticleCore.rotation.x = -Math.PI / 2;
    this.reticleCore.position.y = 0.045;
    this.group.add(this.reticleCore);

    this.arcPositions = new Float32Array(ARC_SAMPLES * 3);
    const arcGeo = new THREE.BufferGeometry();
    arcGeo.setAttribute('position', new THREE.BufferAttribute(this.arcPositions, 3));
    const arcMat = new THREE.LineBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.9,
    });
    this.arcLine = new THREE.Line(arcGeo, arcMat);
    this.arcLine.frustumCulled = false;
    this.group.add(this.arcLine);

    this.group.visible = false;
    scene.add(this.group);

    this.disposables.push(ringGeo, ringMat, coreGeo, coreMat, arcGeo, arcMat);
  }

  public hide(): void {
    this.group.visible = false;
    this.activeCornerZone = null;
    this.lockedTeammate = null;
    this.lockedTeammateName = null;
    this.initializedForEvent = null;
  }

  public update(
    dt: number,
    evt: OutOfBoundsEvent | null,
    taker: StickmanPlayer,
    ball: Ball,
    worldMoveDir: THREE.Vector3,
    chargePower: number,
    homeAttacksNorth: boolean,
    teammates: StickmanPlayer[] = []
  ): void {
    if (!evt || evt.awardedTo !== 'home') {
      this.hide();
      return;
    }

    const oppGoalZ = homeAttacksNorth ? -PITCH_HALF_L : PITCH_HALF_L;
    const inwardFromGoalZ = homeAttacksNorth ? 1 : -1;

    // Initialize default target anchor once per set-piece event
    if (this.initializedForEvent !== evt) {
      this.initializedForEvent = evt;
      if (evt.type === 'Corner Kick') {
        this.rawAimPoint.set(0, 0.04, oppGoalZ + inwardFromGoalZ * 8.0);
      } else if (evt.type === 'Goal Kick') {
        this.rawAimPoint.set(
          Math.sign(ball.position.x || 1) * 7.5,
          0.04,
          ball.position.z - inwardFromGoalZ * 16.0
        );
      } else if (evt.type === 'Throw-in') {
        const inwardX = -Math.sign(ball.position.x || 1) * 6.5;
        this.rawAimPoint.set(ball.position.x + inwardX, 0.04, ball.position.z - inwardFromGoalZ * 4.0);
      } else {
        this.rawAimPoint.set(0, 0.04, oppGoalZ);
      }
      this.targetPoint.copy(this.rawAimPoint);
    }

    // Steer 3D Target Reticle cleanly with WASD / Stick
    if (worldMoveDir.lengthSq() > 0.02) {
      const steerSpeed = evt.type === 'Corner Kick' ? 12.5 : 18.0;
      this.rawAimPoint.x += worldMoveDir.x * steerSpeed * dt;
      this.rawAimPoint.z += worldMoveDir.z * steerSpeed * dt;
    }

    if (evt.type === 'Corner Kick') {
      const minZ = Math.min(oppGoalZ + inwardFromGoalZ * 2.8, oppGoalZ + inwardFromGoalZ * (PENALTY_BOX_DEPTH + 1.5));
      const maxZ = Math.max(oppGoalZ + inwardFromGoalZ * 2.8, oppGoalZ + inwardFromGoalZ * (PENALTY_BOX_DEPTH + 1.5));
      this.rawAimPoint.x = THREE.MathUtils.clamp(this.rawAimPoint.x, -(PENALTY_BOX_HALF_W - 1.2), PENALTY_BOX_HALF_W - 1.2);
      this.rawAimPoint.z = THREE.MathUtils.clamp(this.rawAimPoint.z, minZ, maxZ);
    } else {
      this.rawAimPoint.x = THREE.MathUtils.clamp(this.rawAimPoint.x, -(PITCH_HALF_W - 1.2), PITCH_HALF_W - 1.2);
      this.rawAimPoint.z = THREE.MathUtils.clamp(this.rawAimPoint.z, -(PITCH_HALF_L - 1.2), PITCH_HALF_L - 1.2);
    }

    // Teammate-Locked Magnetic Snapping for Corner Kicks, Goal Kicks, and Throw-Ins
    this.lockedTeammate = null;
    this.lockedTeammateName = null;
    if (
      teammates.length > 0 &&
      (evt.type === 'Corner Kick' || evt.type === 'Goal Kick' || evt.type === 'Throw-in')
    ) {
      const snapRadius = evt.type === 'Goal Kick' ? 16.0 : evt.type === 'Corner Kick' ? 9.5 : 8.0;
      let bestMate: StickmanPlayer | null = null;
      let bestDist = snapRadius;

      for (const mate of teammates) {
        if (mate === taker || mate.role === 'GK') continue;
        const d = Math.hypot(mate.position.x - this.rawAimPoint.x, mate.position.z - this.rawAimPoint.z);
        if (d < bestDist) {
          bestDist = d;
          bestMate = mate;
        }
      }

      if (bestMate) {
        this.lockedTeammate = bestMate;
        this.lockedTeammateName = `${bestMate.displayName} (${bestMate.positionTag})`;
        this.targetPoint.set(bestMate.position.x, 0.04, bestMate.position.z);
      } else {
        this.targetPoint.copy(this.rawAimPoint);
      }
    } else {
      this.targetPoint.copy(this.rawAimPoint);
    }

    if (evt.type === 'Corner Kick') {
      const cornerSign = Math.sign(ball.position.x || 1);
      const sideMetric = this.targetPoint.x * cornerSign;
      if (sideMetric > 2.6) this.activeCornerZone = 'Near Post';
      else if (sideMetric < -2.6) this.activeCornerZone = 'Far Post';
      else this.activeCornerZone = 'Penalty Spot';
    } else {
      this.activeCornerZone = null;
    }

    this.group.visible = true;
    this.reticleRing.position.set(this.targetPoint.x, 0.04, this.targetPoint.z);
    this.reticleCore.position.set(this.targetPoint.x, 0.045, this.targetPoint.z);

    const pulse = 1 + Math.sin(performance.now() * 0.008) * 0.08 + chargePower * 0.16;
    this.reticleRing.scale.setScalar(pulse);

    // Draw curved parabolic trajectory preview weighted by taker's Curve & Crossing stats
    const curveFactor = ((taker.impactStats.curve - 50) / 49) * 3.6;
    const cornerSign = Math.sign(ball.position.x || 1);
    const lateralBow =
      evt.type === 'Corner Kick'
        ? -cornerSign * curveFactor
        : evt.type === 'Free Kick'
          ? -Math.sign(ball.position.x || 1) * curveFactor * 0.65
          : 0;

    const peakY =
      evt.type === 'Corner Kick'
        ? 3.8 + chargePower * 1.8
        : evt.type === 'Goal Kick'
          ? 2.0 + chargePower * 4.5
          : evt.type === 'Throw-in'
            ? 0.35 + chargePower * 0.35
            : 1.8 + chargePower * 2.6;

    const sx = ball.position.x;
    const sy = evt.type === 'Throw-in' ? 1.55 : ball.position.y;
    const sz = ball.position.z;
    const ex = this.targetPoint.x;
    const ez = this.targetPoint.z;

    const dx = ex - sx;
    const dz = ez - sz;
    const len = Math.hypot(dx, dz) || 1;
    const perpX = -dz / len;
    const perpZ = dx / len;

    for (let i = 0; i < ARC_SAMPLES; i++) {
      const t = i / (ARC_SAMPLES - 1);
      const bow = Math.sin(t * Math.PI) * lateralBow;
      const px = sx + dx * t + perpX * bow;
      const pz = sz + dz * t + perpZ * bow;
      const py = THREE.MathUtils.lerp(sy, 0.24, t) + 4 * t * (1 - t) * peakY;
      this.arcPositions[i * 3] = px;
      this.arcPositions[i * 3 + 1] = py;
      this.arcPositions[i * 3 + 2] = pz;
    }

    const posAttr = this.arcLine.geometry.getAttribute('position') as THREE.BufferAttribute;
    posAttr.needsUpdate = true;
  }

  public dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
