import * as THREE from 'three';
import type { Ball } from './Ball';
import type { FormationDefinition, FormationSlot } from './Formations';
import { PITCH_HALF_L, PITCH_HALF_W, REGULATION_PITCH } from './Pitch';
import type { SoundFX } from './SoundFX';
import type { StickmanPlayer } from './StickmanPlayer';
import type { TeamSide } from './types';

export interface RigidZoneBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  anchorX: number;
  anchorZ: number;
}

const _normal = new THREE.Vector3();
const _relVel = new THREE.Vector3();
const _landingPos = new THREE.Vector3();
const _pDummy = new THREE.Object3D();
const _zoneScratch: RigidZoneBounds = {
  minX: 0,
  maxX: 0,
  minZ: 0,
  maxZ: 0,
  anchorX: 0,
  anchorZ: 0,
};

interface TurfParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  vRot: number;
  life: number;
  maxLife: number;
  scale: number;
}

const MAX_TURF_PARTICLES = 140;
const MAX_SPARK_PARTICLES = 48;

export interface AerialContestInfo {
  active: boolean;
  landingX: number;
  landingZ: number;
  timeToLand: number;
  attacker: StickmanPlayer | null;
  defender: StickmanPlayer | null;
}

/**
 * Impact Engine Physics Supervisor:
 * - 120Hz fixed-timestep accumulator helper
 * - Glowing 3D Aerial Landing Zone Ring whenever ball.y > 0.65
 * - Parabolic landing zone prediction with Magnus-aware estimation
 * - Realistic body-hitbox ball deflections
 * - Strength vs Balance shoulder-to-shoulder physical duel solver
 */
export class PhysicsEngine {
  public readonly fixedDt = 1 / 120;
  private accumulator = 0;

  private readonly landingRingGroup = new THREE.Group();
  private readonly outerRing: THREE.Mesh;
  private readonly innerRing: THREE.Mesh;
  private readonly centerDot: THREE.Mesh;
  private readonly outerMat: THREE.MeshBasicMaterial;
  private readonly innerMat: THREE.MeshBasicMaterial;
  private readonly centerDotMat: THREE.MeshBasicMaterial;
  private readonly disposables: Array<{ dispose: () => void }> = [];
  private readonly turfMesh: THREE.InstancedMesh;
  private readonly turfParticles: TurfParticle[] = [];
  private turfCursor = 0;
  private readonly sparkMesh: THREE.InstancedMesh;
  private readonly sparkParticles: TurfParticle[] = [];
  private sparkCursor = 0;

  public readonly aerialContest: AerialContestInfo = {
    active: false,
    landingX: 0,
    landingZ: 0,
    timeToLand: 0,
    attacker: null,
    defender: null,
  };

  constructor(scene: THREE.Scene) {
    const outerGeo = new THREE.RingGeometry(0.72, 0.94, 36);
    this.outerMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.outerRing = new THREE.Mesh(outerGeo, this.outerMat);
    this.outerRing.rotation.x = -Math.PI / 2;
    this.landingRingGroup.add(this.outerRing);

    const innerGeo = new THREE.RingGeometry(0.32, 0.42, 24);
    this.innerMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.innerRing = new THREE.Mesh(innerGeo, this.innerMat);
    this.innerRing.rotation.x = -Math.PI / 2;
    this.landingRingGroup.add(this.innerRing);

    const dotGeo = new THREE.CircleGeometry(0.16, 20);
    this.centerDotMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.centerDot = new THREE.Mesh(dotGeo, this.centerDotMat);
    this.centerDot.rotation.x = -Math.PI / 2;
    this.centerDot.position.y = 0.005;
    this.landingRingGroup.add(this.centerDot);

    this.landingRingGroup.position.set(0, 0.03, 0);
    this.landingRingGroup.visible = false;
    scene.add(this.landingRingGroup);

    // Pooled 3D grass/turf particle bursts (sharp cuts, slide tackles, knee slides, power shots)
    const bladeGeo = new THREE.BoxGeometry(0.06, 0.14, 0.025);
    const bladeMat = new THREE.MeshLambertMaterial({ color: 0x4ade80 });
    this.turfMesh = new THREE.InstancedMesh(bladeGeo, bladeMat, MAX_TURF_PARTICLES);
    this.turfMesh.frustumCulled = false;
    const turfColors = [0x22c55e, 0x4ade80, 0x16a34a, 0x65a30d, 0x854d0e];
    const tmpColor = new THREE.Color();
    _pDummy.scale.setScalar(0);
    _pDummy.updateMatrix();
    for (let i = 0; i < MAX_TURF_PARTICLES; i++) {
      this.turfParticles.push({
        active: false,
        x: 0,
        y: -5,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        vRot: 0,
        life: 0,
        maxLife: 0.45,
        scale: 1,
      });
      this.turfMesh.setMatrixAt(i, _pDummy.matrix);
      tmpColor.setHex(turfColors[i % turfColors.length]);
      this.turfMesh.setColorAt(i, tmpColor);
    }
    this.turfMesh.instanceMatrix.needsUpdate = true;
    if (this.turfMesh.instanceColor) this.turfMesh.instanceColor.needsUpdate = true;
    scene.add(this.turfMesh);

    // Pooled 3D woodwork metallic spark/dust puff particles
    const sparkGeo = new THREE.BoxGeometry(0.055, 0.055, 0.055);
    const sparkMat = new THREE.MeshBasicMaterial({ color: 0xfff3b0 });
    this.sparkMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, MAX_SPARK_PARTICLES);
    this.sparkMesh.frustumCulled = false;
    const sparkColors = [0xffffff, 0xfef08a, 0xfacc15, 0xfbbf24, 0xe2e8f0];
    for (let i = 0; i < MAX_SPARK_PARTICLES; i++) {
      this.sparkParticles.push({
        active: false,
        x: 0,
        y: -5,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        vRot: 0,
        life: 0,
        maxLife: 0.35,
        scale: 1,
      });
      this.sparkMesh.setMatrixAt(i, _pDummy.matrix);
      tmpColor.setHex(sparkColors[i % sparkColors.length]);
      this.sparkMesh.setColorAt(i, tmpColor);
    }
    this.sparkMesh.instanceMatrix.needsUpdate = true;
    if (this.sparkMesh.instanceColor) this.sparkMesh.instanceColor.needsUpdate = true;
    scene.add(this.sparkMesh);

    this.disposables.push(
      outerGeo,
      this.outerMat,
      innerGeo,
      this.innerMat,
      dotGeo,
      this.centerDotMat,
      bladeGeo,
      bladeMat,
      sparkGeo,
      sparkMat
    );
  }

  public emitTurfBurst(
    x: number,
    z: number,
    dirX = 0,
    dirZ = 0,
    count = 10,
    speedScale = 1.0
  ): void {
    const dirLen = Math.hypot(dirX, dirZ);
    const nx = dirLen > 0.01 ? dirX / dirLen : 0;
    const nz = dirLen > 0.01 ? dirZ / dirLen : 0;

    for (let i = 0; i < count; i++) {
      const p = this.turfParticles[this.turfCursor];
      this.turfCursor = (this.turfCursor + 1) % MAX_TURF_PARTICLES;

      const angle = Math.random() * Math.PI * 2;
      const spreadSpd = (1.1 + Math.random() * 2.4) * speedScale;
      p.active = true;
      p.x = x + (Math.random() - 0.5) * 0.28;
      p.y = 0.06 + Math.random() * 0.08;
      p.z = z + (Math.random() - 0.5) * 0.28;
      p.vx = Math.cos(angle) * spreadSpd + nx * (2.2 + Math.random() * 1.8) * speedScale;
      p.vy = (2.2 + Math.random() * 2.8) * speedScale;
      p.vz = Math.sin(angle) * spreadSpd + nz * (2.2 + Math.random() * 1.8) * speedScale;
      p.rotX = Math.random() * Math.PI;
      p.rotY = Math.random() * Math.PI;
      p.rotZ = Math.random() * Math.PI;
      p.vRot = (Math.random() - 0.5) * 14;
      p.maxLife = 0.36 + Math.random() * 0.28;
      p.life = p.maxLife;
      p.scale = 0.75 + Math.random() * 0.75;
    }
  }

  public emitSparkBurst(
    x: number,
    y: number,
    z: number,
    nx = 0,
    ny = 1,
    nz = 0,
    count = 16
  ): void {
    for (let i = 0; i < count; i++) {
      const p = this.sparkParticles[this.sparkCursor];
      this.sparkCursor = (this.sparkCursor + 1) % MAX_SPARK_PARTICLES;

      const theta = Math.random() * Math.PI * 2;
      const spread = 1.6 + Math.random() * 4.4;
      p.active = true;
      p.x = x + (Math.random() - 0.5) * 0.08;
      p.y = y + (Math.random() - 0.5) * 0.08;
      p.z = z + (Math.random() - 0.5) * 0.08;
      p.vx = nx * (2.6 + Math.random() * 3.8) + Math.cos(theta) * spread;
      p.vy = ny * (1.8 + Math.random() * 2.5) + (1.4 + Math.random() * 3.4);
      p.vz = nz * (2.6 + Math.random() * 3.8) + Math.sin(theta) * spread;
      p.rotX = Math.random() * Math.PI;
      p.rotY = Math.random() * Math.PI;
      p.rotZ = Math.random() * Math.PI;
      p.vRot = (Math.random() - 0.5) * 20;
      p.maxLife = 0.24 + Math.random() * 0.24;
      p.life = p.maxLife;
      p.scale = 0.7 + Math.random() * 0.9;
    }
  }

  public updateParticles(dt: number): void {
    let anyDirty = false;
    for (let i = 0; i < MAX_TURF_PARTICLES; i++) {
      const p = this.turfParticles[i];
      if (!p.active) continue;
      anyDirty = true;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        _pDummy.position.set(0, -10, 0);
        _pDummy.scale.setScalar(0);
        _pDummy.updateMatrix();
        this.turfMesh.setMatrixAt(i, _pDummy.matrix);
        continue;
      }

      p.vy -= 14.5 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < 0.03) {
        p.y = 0.03;
        p.vy *= -0.25;
        p.vx *= 0.7;
        p.vz *= 0.7;
      }
      p.rotX += p.vRot * dt;
      p.rotZ += p.vRot * 0.7 * dt;

      const fade = Math.min(1, p.life / (p.maxLife * 0.45));
      _pDummy.position.set(p.x, p.y, p.z);
      _pDummy.rotation.set(p.rotX, p.rotY, p.rotZ);
      _pDummy.scale.setScalar(p.scale * fade);
      _pDummy.updateMatrix();
      this.turfMesh.setMatrixAt(i, _pDummy.matrix);
    }
    if (anyDirty) {
      this.turfMesh.instanceMatrix.needsUpdate = true;
    }

    let sparkDirty = false;
    for (let i = 0; i < MAX_SPARK_PARTICLES; i++) {
      const p = this.sparkParticles[i];
      if (!p.active) continue;
      sparkDirty = true;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        _pDummy.position.set(0, -10, 0);
        _pDummy.scale.setScalar(0);
        _pDummy.updateMatrix();
        this.sparkMesh.setMatrixAt(i, _pDummy.matrix);
        continue;
      }

      p.vy -= 12.5 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.rotX += p.vRot * dt;
      p.rotY += p.vRot * 0.8 * dt;

      const fade = Math.min(1, p.life / (p.maxLife * 0.55));
      _pDummy.position.set(p.x, p.y, p.z);
      _pDummy.rotation.set(p.rotX, p.rotY, p.rotZ);
      _pDummy.scale.setScalar(p.scale * fade);
      _pDummy.updateMatrix();
      this.sparkMesh.setMatrixAt(i, _pDummy.matrix);
    }
    if (sparkDirty) {
      this.sparkMesh.instanceMatrix.needsUpdate = true;
    }
  }

  /**
   * Executes a fixed 120Hz sub-stepped physics loop with spiral-of-death clamping.
   */
  public stepFixed120Hz(frameDt: number, onSubStep: (subDt: number) => void): void {
    this.accumulator = Math.min(this.accumulator + frameDt, 0.06);
    while (this.accumulator >= this.fixedDt) {
      onSubStep(this.fixedDt);
      this.accumulator -= this.fixedDt;
    }
  }

  public resetAccumulator(): void {
    this.accumulator = 0;
  }

  /**
   * Updates the 3D Aerial Landing Zone Ring when ball.y > 0.65 and identifies the
   * nearest Home & Away aerial duelists.
   */
  public updateAerialLandingZone(
    ball: Ball,
    homePlayers: StickmanPlayer[],
    awayPlayers: StickmanPlayer[],
    showVisual: boolean
  ): AerialContestInfo {
    if (ball.isHeldByGK) {
      this.aerialContest.active = false;
      this.aerialContest.attacker = null;
      this.aerialContest.defender = null;
      return this.aerialContest;
    }

    const isAirborne =
      showVisual &&
      ball.position.y > 0.75 &&
      !ball.goalScoredLock &&
      !ball.outOfBoundsLock;

    if (!isAirborne) {
      this.landingRingGroup.visible = false;
      this.aerialContest.active = false;
      this.aerialContest.attacker = null;
      this.aerialContest.defender = null;
      return this.aerialContest;
    }

    const g = Math.abs(ball.gravityAccel);
    const h = Math.max(0.01, ball.position.y - ball.radius);
    const vy = ball.velocity.y;
    const disc = Math.max(0, vy * vy + 2 * g * h);
    const tLand = THREE.MathUtils.clamp((vy + Math.sqrt(disc)) / g, 0.05, 3.2);

    const landX = THREE.MathUtils.clamp(ball.position.x + ball.velocity.x * tLand * 0.94, -(PITCH_HALF_W + 2), PITCH_HALF_W + 2);
    const landZ = THREE.MathUtils.clamp(ball.position.z + ball.velocity.z * tLand * 0.94, -(PITCH_HALF_L + 2), PITCH_HALF_L + 2);
    _landingPos.set(landX, 0.03, landZ);

    this.landingRingGroup.visible = true;
    this.landingRingGroup.position.copy(_landingPos);

    // Tighten outer ring smoothly as the ball descends toward landing impact
    const shrink = THREE.MathUtils.clamp(0.45 + tLand * 0.45, 0.42, 1.6);
    this.outerRing.scale.setScalar(shrink);
    this.innerRing.scale.setScalar(0.85 + Math.sin(performance.now() * 0.014) * 0.14);
    this.centerDot.scale.setScalar(0.9 + Math.cos(performance.now() * 0.014) * 0.12);

    // Lock nearest Home and Away outfielders contesting the aerial drop zone
    let bestHome: StickmanPlayer | null = null;
    let bestHomeD = Infinity;
    for (const p of homePlayers) {
      if (p.role === 'GK') continue;
      const d = Math.hypot(p.position.x - landX, p.position.z - landZ);
      if (d < bestHomeD) {
        bestHomeD = d;
        bestHome = p;
      }
    }

    let bestAway: StickmanPlayer | null = null;
    let bestAwayD = Infinity;
    for (const p of awayPlayers) {
      if (p.role === 'GK') continue;
      const d = Math.hypot(p.position.x - landX, p.position.z - landZ);
      if (d < bestAwayD) {
        bestAwayD = d;
        bestAway = p;
      }
    }

    this.aerialContest.active = true;
    this.aerialContest.landingX = landX;
    this.aerialContest.landingZ = landZ;
    this.aerialContest.timeToLand = tLand;
    this.aerialContest.attacker = bestHome;
    this.aerialContest.defender = bestAway;

    return this.aerialContest;
  }

  public showGKPuntTarget(x: number, z: number): void {
    this.landingRingGroup.visible = true;
    this.landingRingGroup.position.set(
      THREE.MathUtils.clamp(x, -(PITCH_HALF_W - 1.0), PITCH_HALF_W - 1.0),
      0.035,
      THREE.MathUtils.clamp(z, -(PITCH_HALF_L - 1.5), PITCH_HALF_L - 1.5)
    );
    const pulse = 1.0 + Math.sin(performance.now() * 0.01) * 0.12;
    this.outerRing.scale.setScalar(1.05 * pulse);
    this.innerRing.scale.setScalar(0.92);
    this.centerDot.scale.setScalar(1.15);
  }

  public hideVisuals(): void {
    this.landingRingGroup.visible = false;
    this.aerialContest.active = false;
  }

  /**
   * Resolves physical body impact deflections when a fast ball strikes a non-possessing
   * player's torso/legs hitbox.
   */
  public resolveBallBodyDeflections(
    ball: Ball,
    players: StickmanPlayer[],
    sound: SoundFX
  ): void {
    if (ball.isHeldByGK || ball.goalScoredLock || ball.outOfBoundsLock) return;
    const speed = ball.velocity.length();
    if (speed < 7.8) return;

    // Anti-flicker possession arbitration: if any outfield player currently has active close
    // dribble possession, never ping-pong the ball off overlapping defender hitboxes!
    for (const p of players) {
      if (p.hasBallPossession && p.role !== 'GK' && !p.hasRedCard) {
        const dPoss = Math.hypot(ball.position.x - p.position.x, ball.position.z - p.position.z);
        if (dPoss < 0.92 && ball.position.y < 0.72) {
          return;
        }
      }
    }

    for (const p of players) {
      if (p.role === 'GK' || p.hasBallPossession || p.dribbleTouchCooldown > 0.12 || p.hasRedCard) continue;
      if (ball.lastTouchPlayerId === p.id) continue;

      // Never ricochet a teammate's pass off the receiving player's body before first-touch cushioning runs!
      const isTeammatePassReception =
        p.team === ball.lastTouchTeam &&
        ball.lastShotTeam === null &&
        (ball.activePassTimer > 0 || speed < 17.8) &&
        ball.position.y < 1.38;
      if (isTeammatePassReception) continue;

      const playerTopY = p.isTackling ? 0.65 : 1.72 + (p.impactStats.heightMeters - 1.8) * 0.6;
      if (ball.position.y > playerTopY + ball.radius) continue;

      const dx = ball.position.x - p.position.x;
      const dz = ball.position.z - p.position.z;
      const dist = Math.hypot(dx, dz);
      const hitRadius = 0.34 + ball.radius;

      if (dist < hitRadius && dist > 0.001) {
        _normal.set(dx / dist, 0.14, dz / dist).normalize();
        const vn = ball.velocity.dot(_normal);
        if (vn < -2.2) {
          ball.position.x = p.position.x + (dx / dist) * (hitRadius + 0.12);
          ball.position.z = p.position.z + (dz / dist) * (hitRadius + 0.12);

          // Restitution reflects cleanly off the stickman body
          const restitution = 0.54;
          ball.velocity.addScaledVector(_normal, -(1 + restitution) * vn);
          ball.velocity.y = Math.max(1.0, ball.velocity.y * 0.65);
          ball.spin.multiplyScalar(0.5);
          ball.lastTouchTeam = p.team;
          ball.lastTouchPlayerId = p.id;
          ball.clearActivePass();
          p.dribbleTouchCooldown = 0.24;
          sound.playBounce(Math.min(10, Math.abs(vn) * 0.55));
          return;
        }
      }
    }
  }

  /**
   * Resolves shoulder-to-shoulder physical duels and realistic personal-space separation using
   * Strength vs Balance weights across 2 relaxation passes so players never clip, stack,
   * or overlap with each other or with a holding/diving goalkeeper.
   */
  public resolveShoulderDuels(homePlayers: StickmanPlayer[], awayPlayers: StickmanPlayer[]): void {
    const oppMinDist = 1.04;
    const mateMinDist = 1.2;
    const gkHoldMinDist = 1.42;
    const allCount = homePlayers.length + awayPlayers.length;

    const getPlayer = (idx: number): StickmanPlayer =>
      idx < homePlayers.length ? homePlayers[idx] : awayPlayers[idx - homePlayers.length];

    const maxPitchX = PITCH_HALF_W - 0.55;
    const maxPitchZ = PITCH_HALF_L - 0.55;

    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < allCount; i++) {
        const a = getPlayer(i);
        if (a.hasRedCard) continue;
        for (let j = i + 1; j < allCount; j++) {
          const b = getPlayer(j);
          if (b.hasRedCard) continue;

          const aGkProtected = a.poseMode === 'gk_holding' || a.isDiving;
          const bGkProtected = b.poseMode === 'gk_holding' || b.isDiving;
          const minDist =
            aGkProtected || bGkProtected
              ? gkHoldMinDist
              : a.team === b.team
                ? mateMinDist
                : oppMinDist;

          let dx = b.position.x - a.position.x;
          let dz = b.position.z - a.position.z;
          let distSq = dx * dx + dz * dz;
          if (distSq >= minDist * minDist) continue;

          // Deterministic fallback normal if two players somehow share exact coordinates
          if (distSq < 0.0001) {
            dx = i % 2 === 0 ? 0.05 : -0.05;
            dz = j % 2 === 0 ? 0.05 : -0.05;
            distSq = dx * dx + dz * dz;
          }

          const dist = Math.sqrt(distSq);
          const overlap = Math.min(minDist - dist, 0.38);
          const nx = dx / dist;
          const nz = dz / dist;

          // Protect a holding/diving goalkeeper from displacement while pushing the other player 100% clear
          if (aGkProtected && !bGkProtected) {
            b.position.x = THREE.MathUtils.clamp(b.position.x + nx * overlap, -maxPitchX, maxPitchX);
            b.position.z = THREE.MathUtils.clamp(b.position.z + nz * overlap, -maxPitchZ, maxPitchZ);
            const inward = b.velocity.x * nx + b.velocity.z * nz;
            if (inward < 0) {
              b.velocity.x -= nx * inward * 0.9;
              b.velocity.z -= nz * inward * 0.9;
            }
            b.syncPositionImmediate();
            continue;
          }
          if (bGkProtected && !aGkProtected) {
            a.position.x = THREE.MathUtils.clamp(a.position.x - nx * overlap, -maxPitchX, maxPitchX);
            a.position.z = THREE.MathUtils.clamp(a.position.z - nz * overlap, -maxPitchZ, maxPitchZ);
            const inward = a.velocity.x * nx + a.velocity.z * nz;
            if (inward > 0) {
              a.velocity.x -= nx * inward * 0.9;
              a.velocity.z -= nz * inward * 0.9;
            }
            a.syncPositionImmediate();
            continue;
          }

          if (a.team !== b.team) {
            // Opposing shoulder-to-shoulder physical duel:
            // Ball carriers resist knockback using Balance (0.56) & Strength (0.44);
            // ensure total separation share always resolves >= 100% of overlap so bodies stay solid!
            const weightA = a.hasBallPossession
              ? a.impactStats.balance * 0.56 + a.impactStats.strength * 0.44
              : a.impactStats.strength * 0.62 + a.impactStats.balance * 0.38;
            const weightB = b.hasBallPossession
              ? b.impactStats.balance * 0.56 + b.impactStats.strength * 0.44
              : b.impactStats.strength * 0.62 + b.impactStats.balance * 0.38;

            const rawShareA = weightB / (weightA + weightB || 1);
            const rawShareB = weightA / (weightA + weightB || 1);
            const biasA = a.hasBallPossession ? rawShareA * 0.78 : rawShareA;
            const biasB = b.hasBallPossession ? rawShareB * 0.78 : rawShareB;
            const normSum = biasA + biasB || 1;
            const shareA = biasA / normSum;
            const shareB = biasB / normSum;

            a.position.x = THREE.MathUtils.clamp(a.position.x - nx * overlap * shareA, -maxPitchX, maxPitchX);
            a.position.z = THREE.MathUtils.clamp(a.position.z - nz * overlap * shareA, -maxPitchZ, maxPitchZ);
            b.position.x = THREE.MathUtils.clamp(b.position.x + nx * overlap * shareB, -maxPitchX, maxPitchX);
            b.position.z = THREE.MathUtils.clamp(b.position.z + nz * overlap * shareB, -maxPitchZ, maxPitchZ);

            // Physical shoulder-to-shoulder velocity exchange (only on first pass)
            if (pass === 0) {
              _relVel.subVectors(a.velocity, b.velocity);
              const closing = _relVel.x * nx + _relVel.z * nz;
              if (closing > 1.2) {
                const pushBias = THREE.MathUtils.clamp((weightA - weightB) / 34, -0.45, 0.45);
                const impA = Math.max(0.14, (0.42 - pushBias * 0.28) * shareA * 1.45);
                const impB = Math.max(0.14, (0.42 + pushBias * 0.28) * shareB * 1.45);
                a.velocity.x -= nx * closing * impA;
                a.velocity.z -= nz * closing * impA;
                b.velocity.x += nx * closing * impB;
                b.velocity.z += nz * closing * impB;
              }
            }
          } else {
            // Teammate personal-space separation: crisp equal split + damp closing velocity
            const push = overlap * 0.52;
            a.position.x = THREE.MathUtils.clamp(a.position.x - nx * push, -maxPitchX, maxPitchX);
            a.position.z = THREE.MathUtils.clamp(a.position.z - nz * push, -maxPitchZ, maxPitchZ);
            b.position.x = THREE.MathUtils.clamp(b.position.x + nx * push, -maxPitchX, maxPitchX);
            b.position.z = THREE.MathUtils.clamp(b.position.z + nz * push, -maxPitchZ, maxPitchZ);
            if (pass === 0) {
              _relVel.subVectors(a.velocity, b.velocity);
              const closing = _relVel.x * nx + _relVel.z * nz;
              if (closing > 0.4) {
                a.velocity.x -= nx * closing * 0.28;
                a.velocity.z -= nz * closing * 0.28;
                b.velocity.x += nx * closing * 0.28;
                b.velocity.z += nz * closing * 0.28;
              }
            }
          }

          a.syncPositionImmediate();
          b.syncPositionImmediate();
        }
      }
    }
  }

  /**
   * Authoritative Tactical Zone Corridor Calculator (Defensive & Offensive Anchoring):
   * Keeps each role structured in its lane while preserving natural football width
   * and allowing purposeful attacking runs without collapsing teammates onto the ball.
   */
  public static computeRigidZoneBounds(
    slot: FormationSlot,
    teamSide: TeamSide,
    ballPos: THREE.Vector3,
    teamHasPossession: boolean,
    homeAttacksNorth: boolean,
    out: RigidZoneBounds
  ): RigidZoneBounds {
    const attacksNorth = teamSide === 'home' ? homeAttacksNorth : !homeAttacksNorth;
    const attackDir = attacksNorth ? -1 : 1; // -1 = attacking -Z, +1 = attacking +Z
    const ownGoalZ = attacksNorth ? PITCH_HALF_L : -PITCH_HALF_L;
    const signX = attacksNorth ? 1 : -1;

    const maxX = PITCH_HALF_W - 1.5;
    const maxZ = PITCH_HALF_L - 2.0;

    if (slot.role === 'GK') {
      const gx = THREE.MathUtils.clamp(ballPos.x * 0.14, -2.2, 2.2);
      const gz = ownGoalZ + attackDir * 1.8;
      out.anchorX = gx;
      out.anchorZ = gz;
      out.minX = -4.5;
      out.maxX = 4.5;
      out.minZ = Math.min(ownGoalZ, ownGoalZ + attackDir * 5.0);
      out.maxZ = Math.max(ownGoalZ, ownGoalZ + attackDir * 5.0);
      return out;
    }

    const ballProgress = THREE.MathUtils.clamp(
      ((ballPos.z - ownGoalZ) * attackDir) / REGULATION_PITCH.length,
      0,
      1
    );

    const isWideSlot = Math.abs(slot.nx) >= 0.42;

    // Role depth bands [minDepth, maxDepth] & corridor dimensions
    let minDepth = 0.14;
    let maxDepth = 0.9;
    let baseDepth = slot.nz;
    let latHalfW = 5.4;
    let depthHalfBand = 5.0;

    if (slot.role === 'DEF') {
      minDepth = teamHasPossession ? 0.19 : 0.11;
      maxDepth = teamHasPossession ? 0.52 : 0.39;
      baseDepth = teamHasPossession ? 0.34 : 0.22;
      latHalfW = teamHasPossession ? 5.6 : 4.8;
      depthHalfBand = 4.2;
    } else if (slot.role === 'CDM') {
      minDepth = teamHasPossession ? 0.30 : 0.21;
      maxDepth = teamHasPossession ? 0.64 : 0.50;
      baseDepth = teamHasPossession ? 0.46 : 0.34;
      latHalfW = teamHasPossession ? 6.2 : 5.2;
      depthHalfBand = 4.8;
    } else if (slot.role === 'MID') {
      minDepth = teamHasPossession ? 0.36 : 0.27;
      maxDepth = teamHasPossession ? 0.82 : 0.62;
      baseDepth = teamHasPossession ? 0.56 : 0.44;
      latHalfW = teamHasPossession ? 6.6 : 5.2;
      depthHalfBand = 5.8;
    } else if (slot.role === 'CAM') {
      minDepth = teamHasPossession ? 0.44 : 0.33;
      maxDepth = teamHasPossession ? 0.88 : 0.66;
      baseDepth = teamHasPossession ? 0.65 : 0.50;
      latHalfW = teamHasPossession ? 6.8 : 5.4;
      depthHalfBand = 6.2;
    } else {
      // FWD
      minDepth = teamHasPossession ? 0.52 : 0.40;
      maxDepth = teamHasPossession ? 0.93 : 0.76;
      baseDepth = teamHasPossession ? 0.76 : 0.58;
      latHalfW = teamHasPossession ? 7.2 : 5.6;
      depthHalfBand = 7.0;
    }

    const ballShift = (ballProgress - 0.5) * (teamHasPossession ? 0.42 : 0.38);
    const effectiveDepth = THREE.MathUtils.clamp(baseDepth + ballShift, minDepth, maxDepth);
    const anchorZ = THREE.MathUtils.clamp(
      ownGoalZ + attackDir * (effectiveDepth * REGULATION_PITCH.length),
      -maxZ,
      maxZ
    );

    // Preserve natural pitch width in possession (especially wingers) and compact defensively without collapsing into one spot
    const halfW = PITCH_HALF_W * 0.9;
    const widthScale = teamHasPossession ? (isWideSlot ? 0.98 : 0.88) : 0.72;
    const baseLaneX = slot.nx * halfW * signX * widthScale;
    const swayFactor = teamHasPossession ? (isWideSlot ? 0.14 : 0.22) : 0.28;
    const ballSway = ballPos.x * swayFactor;
    const anchorX = THREE.MathUtils.clamp(
      THREE.MathUtils.clamp(baseLaneX + ballSway, baseLaneX - latHalfW, baseLaneX + latHalfW),
      -maxX,
      maxX
    );

    const bandZ1 = THREE.MathUtils.clamp(ownGoalZ + attackDir * (minDepth * REGULATION_PITCH.length), -maxZ, maxZ);
    const bandZ2 = THREE.MathUtils.clamp(ownGoalZ + attackDir * (maxDepth * REGULATION_PITCH.length), -maxZ, maxZ);
    const roleMinZ = Math.min(bandZ1, bandZ2);
    const roleMaxZ = Math.max(bandZ1, bandZ2);

    out.anchorX = anchorX;
    out.anchorZ = anchorZ;
    out.minX = THREE.MathUtils.clamp(Math.max(baseLaneX - latHalfW, anchorX - latHalfW * 0.9), -maxX, maxX);
    out.maxX = THREE.MathUtils.clamp(Math.min(baseLaneX + latHalfW, anchorX + latHalfW * 0.9), -maxX, maxX);
    if (out.minX > out.maxX) {
      out.minX = anchorX - 2.0;
      out.maxX = anchorX + 2.0;
    }
    out.minZ = Math.max(roleMinZ, anchorZ - depthHalfBand);
    out.maxZ = Math.min(roleMaxZ, anchorZ + depthHalfBand);
    if (out.minZ > out.maxZ) {
      out.minZ = roleMinZ;
      out.maxZ = roleMaxZ;
    }

    return out;
  }

  /**
   * Enforces smooth tactical zone corridors on non-exempt off-ball AI players strictly via
   * velocity damping & gentle inward steering (ZERO direct position teleports or snapping!).
   */
  public enforceTacticalZoneAnchors(
    dt: number,
    teamSide: TeamSide,
    players: StickmanPlayer[],
    formation: FormationDefinition,
    ball: Ball,
    teamHasPossession: boolean,
    homeAttacksNorth: boolean,
    exemptIds: ReadonlySet<string>
  ): void {
    if (ball.isHeldByGK || ball.goalScoredLock || ball.outOfBoundsLock) return;

    const dampOutward = Math.exp(-10 * dt);
    const steerAlpha = 1 - Math.exp(-8 * dt);

    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      if (
        p.role === 'GK' ||
        p.isControlled ||
        p.hasRedCard ||
        p.hasBallPossession ||
        p.isTackling ||
        p.slideRecoveryTimer > 0 ||
        p.tripFallTimer > 0 ||
        exemptIds.has(p.id)
      ) {
        continue;
      }

      const slot = formation.slots[p.slotIndex] ?? formation.slots[1];
      PhysicsEngine.computeRigidZoneBounds(
        slot,
        teamSide,
        ball.position,
        teamHasPossession,
        homeAttacksNorth,
        _zoneScratch
      );

      if (p.position.x < _zoneScratch.minX - 0.6) {
        if (p.velocity.x < 0) p.velocity.x *= dampOutward;
        const returnSpd = THREE.MathUtils.clamp((_zoneScratch.minX - p.position.x) * 2.4, 0.8, 5.2);
        p.velocity.x = THREE.MathUtils.lerp(p.velocity.x, returnSpd, steerAlpha);
      } else if (p.position.x > _zoneScratch.maxX + 0.6) {
        if (p.velocity.x > 0) p.velocity.x *= dampOutward;
        const returnSpd = THREE.MathUtils.clamp((_zoneScratch.maxX - p.position.x) * 2.4, -5.2, -0.8);
        p.velocity.x = THREE.MathUtils.lerp(p.velocity.x, returnSpd, steerAlpha);
      }

      if (p.position.z < _zoneScratch.minZ - 0.8) {
        if (p.velocity.z < 0) p.velocity.z *= dampOutward;
        const returnSpd = THREE.MathUtils.clamp((_zoneScratch.minZ - p.position.z) * 2.4, 0.8, 5.2);
        p.velocity.z = THREE.MathUtils.lerp(p.velocity.z, returnSpd, steerAlpha);
      } else if (p.position.z > _zoneScratch.maxZ + 0.8) {
        if (p.velocity.z > 0) p.velocity.z *= dampOutward;
        const returnSpd = THREE.MathUtils.clamp((_zoneScratch.maxZ - p.position.z) * 2.4, -5.2, -0.8);
        p.velocity.z = THREE.MathUtils.lerp(p.velocity.z, returnSpd, steerAlpha);
      }
    }
  }

  public dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
