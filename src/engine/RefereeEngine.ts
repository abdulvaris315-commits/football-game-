import * as THREE from 'three';
import { PENALTY_BOX_DEPTH, PENALTY_BOX_HALF_W, PITCH_HALF_L, PITCH_HALF_W } from './Pitch';
import type { SoundFX, WhistleKind } from './SoundFX';
import type { StickmanPlayer } from './StickmanPlayer';

export type RefereeGesture =
  | 'idle'
  | 'point_corner'
  | 'point_goal_kick'
  | 'point_foul'
  | 'whistle_half'
  | 'whistle_full';

export interface RefereeTransitionOptions {
  kind: WhistleKind;
  gesture: RefereeGesture;
  label: string;
  duration?: number; // Default 1.4s authoritative match-state lock
  pointTarget?: THREE.Vector3;
  card?: 'Y' | 'R' | null;
  onComplete: () => void;
}

const _tmpDir = new THREE.Vector3();

/**
 * Authoritative 3D On-Pitch Referee & Transition Lock Engine:
 * - Renders a composite 3D stickman referee (striped black/white kit, shorts, whistle stance, card hand)
 * - Triggers distinct procedural whistle audio cues on Fouls, Offsides, Set Pieces, Halftime, and Fulltime
 * - Locks the match state deterministically for 1.4s while processing the referee decision & pointing gestures
 *   (pointing directly to the corner flag for Corners, 6-yard box for Goal Kicks, spot for Fouls, or raising
 *   cards / arms for Halftime & Fulltime)
 */
export class RefereeEngine {
  public readonly rootGroup = new THREE.Group();
  public readonly position = new THREE.Vector3(6.5, 0, 0);
  public facingYaw = Math.PI * 0.5;

  public active = false;
  public lockTimer = 0;
  public lockDuration = 1.4;
  public activeLabel: string | null = null;
  public activeGesture: RefereeGesture = 'idle';
  public activeCard: 'Y' | 'R' | null = null;

  private onCompleteCb: (() => void) | null = null;
  private readonly pointTarget = new THREE.Vector3();
  private hasPointTarget = false;
  private stridePhase = 0;

  // Articulated referee rig pivots
  private readonly pelvisGroup = new THREE.Group();
  private readonly torsoGroup = new THREE.Group();
  private readonly leftShoulder = new THREE.Group();
  private readonly leftElbow = new THREE.Group();
  private readonly rightShoulder = new THREE.Group();
  private readonly rightElbow = new THREE.Group();
  private readonly leftHip = new THREE.Group();
  private readonly rightHip = new THREE.Group();
  private readonly cardMesh: THREE.Mesh;
  private readonly cardMat: THREE.MeshStandardMaterial;

  private readonly disposables: Array<{ dispose: () => void }> = [];

  constructor(scene: THREE.Scene) {
    this.rootGroup.name = 'MatchReferee3D';

    const skinMat = new THREE.MeshStandardMaterial({
      color: 0x111111,
      roughness: 0.65,
      metalness: 0.05,
    });
    const kitTex = this.createStripedRefereeTexture();
    const kitMat = new THREE.MeshStandardMaterial({
      map: kitTex,
      roughness: 0.55,
      metalness: 0.04,
    });
    const shortsMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.72,
      metalness: 0.04,
    });
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.cardMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xca8a04,
      emissiveIntensity: 0.35,
      roughness: 0.35,
    });

    // Contact shadow
    const shadowGeo = new THREE.CircleGeometry(0.42, 16);
    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.018;
    this.rootGroup.add(shadow);

    // Pelvis & Shorts
    this.pelvisGroup.position.set(0, 0.92, 0);
    this.rootGroup.add(this.pelvisGroup);

    const pelvisGeo = new THREE.CapsuleGeometry(0.145, 0.14, 6, 10);
    const pelvisMesh = new THREE.Mesh(pelvisGeo, shortsMat);
    pelvisMesh.castShadow = true;
    this.pelvisGroup.add(pelvisMesh);

    // Torso (striped referee jersey)
    this.torsoGroup.position.set(0, 0.12, 0);
    this.pelvisGroup.add(this.torsoGroup);

    const torsoGeo = new THREE.CapsuleGeometry(0.155, 0.34, 8, 12);
    const torsoMesh = new THREE.Mesh(torsoGeo, kitMat);
    torsoMesh.position.y = 0.24;
    torsoMesh.castShadow = true;
    this.torsoGroup.add(torsoMesh);

    // Head + crisp white eyes
    const headGeo = new THREE.SphereGeometry(0.155, 14, 12);
    const headMesh = new THREE.Mesh(headGeo, skinMat);
    headMesh.position.y = 0.63;
    headMesh.castShadow = true;
    this.torsoGroup.add(headMesh);

    const eyeGeo = new THREE.SphereGeometry(0.024, 8, 8);
    const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
    eyeL.position.set(-0.052, 0.645, 0.138);
    eyeL.scale.set(0.85, 1.25, 0.45);
    const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
    eyeR.position.set(0.052, 0.645, 0.138);
    eyeR.scale.set(0.85, 1.25, 0.45);
    this.torsoGroup.add(eyeL, eyeR);

    // Arms (upper + forearm)
    const upperArmGeo = new THREE.CapsuleGeometry(0.044, 0.24, 6, 8);
    const forearmGeo = new THREE.CapsuleGeometry(0.038, 0.24, 6, 8);

    this.leftShoulder.position.set(-0.21, 0.43, 0);
    this.torsoGroup.add(this.leftShoulder);
    const lUpper = new THREE.Mesh(upperArmGeo, skinMat);
    lUpper.position.y = -0.14;
    this.leftShoulder.add(lUpper);
    this.leftElbow.position.set(0, -0.28, 0);
    this.leftShoulder.add(this.leftElbow);
    const lFore = new THREE.Mesh(forearmGeo, skinMat);
    lFore.position.y = -0.13;
    this.leftElbow.add(lFore);

    this.rightShoulder.position.set(0.21, 0.43, 0);
    this.torsoGroup.add(this.rightShoulder);
    const rUpper = new THREE.Mesh(upperArmGeo, skinMat);
    rUpper.position.y = -0.14;
    this.rightShoulder.add(rUpper);
    this.rightElbow.position.set(0, -0.28, 0);
    this.rightShoulder.add(this.rightElbow);
    const rFore = new THREE.Mesh(forearmGeo, skinMat);
    rFore.position.y = -0.13;
    this.rightElbow.add(rFore);

    // Booking Card held in right hand (visible only on Yellow/Red card calls)
    const cardGeo = new THREE.BoxGeometry(0.09, 0.13, 0.014);
    this.cardMesh = new THREE.Mesh(cardGeo, this.cardMat);
    this.cardMesh.position.set(0, -0.27, 0.03);
    this.cardMesh.visible = false;
    this.rightElbow.add(this.cardMesh);

    // Legs
    const legGeo = new THREE.CapsuleGeometry(0.056, 0.66, 6, 8);
    this.leftHip.position.set(-0.095, -0.06, 0);
    this.pelvisGroup.add(this.leftHip);
    const lLeg = new THREE.Mesh(legGeo, skinMat);
    lLeg.position.y = -0.4;
    lLeg.castShadow = true;
    this.leftHip.add(lLeg);

    this.rightHip.position.set(0.095, -0.06, 0);
    this.pelvisGroup.add(this.rightHip);
    const rLeg = new THREE.Mesh(legGeo, skinMat);
    rLeg.position.y = -0.4;
    rLeg.castShadow = true;
    this.rightHip.add(rLeg);

    this.rootGroup.position.copy(this.position);
    this.rootGroup.rotation.y = this.facingYaw;
    scene.add(this.rootGroup);

    this.disposables.push(
      skinMat,
      kitTex,
      kitMat,
      shortsMat,
      eyeMat,
      this.cardMat,
      shadowGeo,
      shadowMat,
      pelvisGeo,
      torsoGeo,
      headGeo,
      eyeGeo,
      upperArmGeo,
      forearmGeo,
      cardGeo,
      legGeo
    );
  }

  private createStripedRefereeTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    const stripes = 8;
    const w = canvas.width / stripes;
    for (let i = 0; i < stripes; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#0f172a' : '#f8fafc';
      ctx.fillRect(i * w, 0, w, canvas.height);
    }
    // Crisp bright lime collar stripe for instant on-pitch legibility
    ctx.fillStyle = '#eab308';
    ctx.fillRect(0, 0, canvas.width, 14);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  }

  public get isLocked(): boolean {
    return this.active && this.lockTimer > 0;
  }

  public setVisible(visible: boolean): void {
    this.rootGroup.visible = visible;
  }

  /**
   * Triggers a whistle cue and locks the match state for 1.4s (default) while the referee
   * performs their on-pitch signal (pointing to corner flag, 6-yard box, foul spot, or blowing full/half time).
   */
  public triggerTransition(sound: SoundFX, options: RefereeTransitionOptions): void {
    this.active = true;
    this.lockDuration = options.duration ?? 1.4;
    this.lockTimer = this.lockDuration;
    this.activeLabel = options.label;
    this.activeGesture = options.gesture;
    this.activeCard = options.card ?? null;
    this.onCompleteCb = options.onComplete;

    if (options.pointTarget) {
      this.pointTarget.copy(options.pointTarget);
      this.hasPointTarget = true;
      // Move referee into visible midfield-to-box camera sightline near the decision
      const idealX = THREE.MathUtils.clamp(options.pointTarget.x * 0.42 + (options.pointTarget.x >= 0 ? -6.0 : 6.0), -(PITCH_HALF_W - 3), PITCH_HALF_W - 3);
      const idealZ = THREE.MathUtils.clamp(options.pointTarget.z * 0.65, -(PITCH_HALF_L - 6), PITCH_HALF_L - 6);
      this.position.set(idealX, 0, idealZ);
      this.facingYaw = Math.atan2(
        options.pointTarget.x - this.position.x,
        options.pointTarget.z - this.position.z
      );
      this.rootGroup.position.copy(this.position);
      this.rootGroup.rotation.y = this.facingYaw;
    } else {
      this.hasPointTarget = false;
    }

    if (this.activeCard) {
      this.cardMat.color.setHex(this.activeCard === 'R' ? 0xef4444 : 0xfacc15);
      this.cardMat.emissive.setHex(this.activeCard === 'R' ? 0xb91c1c : 0xca8a04);
      this.cardMesh.visible = true;
    } else {
      this.cardMesh.visible = false;
    }

    sound.playWhistle(options.kind);
  }

  public cancel(): void {
    this.active = false;
    this.lockTimer = 0;
    this.activeLabel = null;
    this.activeGesture = 'idle';
    this.activeCard = null;
    this.onCompleteCb = null;
    this.cardMesh.visible = false;
  }

  /**
   * Steps the referee's 1.4s lock interval and smoothly animates gestures / open-play positioning.
   * Actively steers clear of the ball trajectory, penalty boxes, and players so play is never obstructed.
   * Returns true on the exact frame the lock completes.
   */
  public update(
    dt: number,
    ballPos: THREE.Vector3,
    isOpenPlay: boolean,
    ballVel?: THREE.Vector3,
    players?: StickmanPlayer[]
  ): boolean {
    let completedNow = false;

    if (this.active) {
      this.lockTimer -= dt;
      if (this.hasPointTarget) {
        const targetYaw = Math.atan2(
          this.pointTarget.x - this.position.x,
          this.pointTarget.z - this.position.z
        );
        let diff = targetYaw - this.facingYaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.facingYaw += diff * (1 - Math.exp(-10 * dt));
      }

      if (this.lockTimer <= 0) {
        const cb = this.onCompleteCb;
        this.cancel();
        completedNow = true;
        cb?.();
      }
    } else if (isOpenPlay) {
      // 1. Diagonal viewing lane ~9.5m off the ball (opposite flank to the active play)
      const sideBias = ballPos.x >= 0 ? -9.5 : 9.5;
      let targetX = THREE.MathUtils.clamp(ballPos.x * 0.42 + sideBias, -(PITCH_HALF_W - 2.6), PITCH_HALF_W - 2.6);
      let targetZ = THREE.MathUtils.clamp(ballPos.z * 0.68, -(PITCH_HALF_L - 6.5), PITCH_HALF_L - 6.5);

      // 2. Keep referee outside both penalty boxes during live play (edge of the box gives clear sightline)
      const penEdgeZ = PITCH_HALF_L - PENALTY_BOX_DEPTH - 1.5;
      if (Math.abs(targetZ) > penEdgeZ && Math.abs(targetX) < PENALTY_BOX_HALF_W + 1.5) {
        if (Math.abs(ballPos.x) < 6.0) {
          targetZ = Math.sign(targetZ) * penEdgeZ;
        } else {
          targetX = (targetX >= 0 ? 1 : -1) * Math.min(PITCH_HALF_W - 2.2, PENALTY_BOX_HALF_W + 2.0);
        }
      }

      // 3. Ball-trajectory corridor avoidance: step perpendicular out of any fast pass/shot lane
      let evadeX = 0;
      let evadeZ = 0;
      if (ballVel) {
        const bSpd = Math.hypot(ballVel.x, ballVel.z);
        if (bSpd > 3.2) {
          const bnx = ballVel.x / bSpd;
          const bnz = ballVel.z / bSpd;
          const relX = this.position.x - ballPos.x;
          const relZ = this.position.z - ballPos.z;
          const along = relX * bnx + relZ * bnz;
          if (along > -1.0 && along < Math.min(20.0, bSpd * 1.15)) {
            const perpX = relX - bnx * along;
            const perpZ = relZ - bnz * along;
            const perpDist = Math.hypot(perpX, perpZ);
            if (perpDist < 3.6) {
              const outX = perpDist > 0.05 ? perpX / perpDist : -bnz;
              const outZ = perpDist > 0.05 ? perpZ / perpDist : bnx;
              const strength = ((3.6 - perpDist) / 3.6) * 5.4;
              evadeX += outX * strength;
              evadeZ += outZ * strength;
            }
          }
        }
      }

      // 4. Direct ball & player personal-space avoidance (>= 3.4m from ball, >= 4.0m from any player)
      const dbx = this.position.x - ballPos.x;
      const dbz = this.position.z - ballPos.z;
      const distBall = Math.hypot(dbx, dbz);
      if (distBall < 3.6 && distBall > 0.04) {
        const push = ((3.6 - distBall) / 3.6) * 4.8;
        evadeX += (dbx / distBall) * push;
        evadeZ += (dbz / distBall) * push;
      }

      if (players) {
        for (let i = 0; i < players.length; i++) {
          const p = players[i];
          if (p.hasRedCard) continue;
          const dpx = this.position.x - p.position.x;
          const dpz = this.position.z - p.position.z;
          const dP = Math.hypot(dpx, dpz);
          if (dP < 4.0 && dP > 0.04) {
            const push = ((4.0 - dP) / 4.0) * 4.2;
            evadeX += (dpx / dP) * push;
            evadeZ += (dpz / dP) * push;
          }
        }
      }

      const desiredX = THREE.MathUtils.clamp(targetX + evadeX, -(PITCH_HALF_W - 2.0), PITCH_HALF_W - 2.0);
      const desiredZ = THREE.MathUtils.clamp(targetZ + evadeZ, -(PITCH_HALF_L - 4.0), PITCH_HALF_L - 4.0);
      _tmpDir.set(desiredX - this.position.x, 0, desiredZ - this.position.z);
      const dist = _tmpDir.length();
      const hasUrgentEvade = evadeX * evadeX + evadeZ * evadeZ > 1.2;
      if (dist > 0.45) {
        const maxSpd = hasUrgentEvade ? 6.2 : 4.8;
        const moveSpd = Math.min(maxSpd, dist * (hasUrgentEvade ? 2.1 : 1.4));
        _tmpDir.divideScalar(dist);
        this.position.x = THREE.MathUtils.clamp(this.position.x + _tmpDir.x * moveSpd * dt, -(PITCH_HALF_W - 1.8), PITCH_HALF_W - 1.8);
        this.position.z = THREE.MathUtils.clamp(this.position.z + _tmpDir.z * moveSpd * dt, -(PITCH_HALF_L - 3.5), PITCH_HALF_L - 3.5);
        this.stridePhase += moveSpd * 2.0 * dt;
      }
      const lookYaw = Math.atan2(ballPos.x - this.position.x, ballPos.z - this.position.z);
      let dYaw = lookYaw - this.facingYaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      this.facingYaw += dYaw * (1 - Math.exp(-7 * dt));
    }

    this.rootGroup.position.copy(this.position);
    this.rootGroup.rotation.y = this.facingYaw;

    // Animate arms & legs for clear visual referee calls
    const damp = 1 - Math.exp(-14 * dt);
    let lShX = 0;
    let lShZ = 0.14;
    let lElX = -0.25;
    let rShX = 0;
    let rShZ = -0.14;
    let rElX = -0.25;
    let legSwing = 0;

    if (this.active) {
      if (this.activeCard) {
        // Holding Yellow/Red card straight overhead with right arm; left arm to whistle
        rShX = -2.95;
        rShZ = -0.1;
        rElX = -0.1;
        lShX = -1.65;
        lElX = -1.45;
      } else if (
        this.activeGesture === 'point_corner' ||
        this.activeGesture === 'point_goal_kick' ||
        this.activeGesture === 'point_foul'
      ) {
        // Authoritative outstretched straight arm pointing directly at the corner flag / 6-yard box / spot!
        const elevation = this.activeGesture === 'point_corner' ? -2.05 : -1.55;
        rShX = elevation;
        rShZ = -0.06;
        rElX = -0.04;
        // Left hand brings whistle to mouth during first 0.55s
        const elapsed = this.lockDuration - this.lockTimer;
        lShX = elapsed < 0.55 ? -1.55 : 0.1;
        lElX = elapsed < 0.55 ? -1.55 : -0.25;
      } else if (this.activeGesture === 'whistle_half' || this.activeGesture === 'whistle_full') {
        // Classic halftime/fulltime whistle blow + arms raised toward tunnel
        rShX = -2.35;
        rShZ = -0.38;
        rElX = -0.18;
        lShX = -1.6;
        lElX = -1.55;
      }
    } else if (isOpenPlay) {
      legSwing = Math.sin(this.stridePhase) * 0.42;
      lShX = -legSwing * 0.8;
      rShX = legSwing * 0.8;
      lElX = -0.65;
      rElX = -0.65;
    }

    this.leftShoulder.rotation.x = THREE.MathUtils.lerp(this.leftShoulder.rotation.x, lShX, damp);
    this.leftShoulder.rotation.z = THREE.MathUtils.lerp(this.leftShoulder.rotation.z, lShZ, damp);
    this.leftElbow.rotation.x = THREE.MathUtils.lerp(this.leftElbow.rotation.x, lElX, damp);
    this.rightShoulder.rotation.x = THREE.MathUtils.lerp(this.rightShoulder.rotation.x, rShX, damp);
    this.rightShoulder.rotation.z = THREE.MathUtils.lerp(this.rightShoulder.rotation.z, rShZ, damp);
    this.rightElbow.rotation.x = THREE.MathUtils.lerp(this.rightElbow.rotation.x, rElX, damp);
    this.leftHip.rotation.x = THREE.MathUtils.lerp(this.leftHip.rotation.x, legSwing, damp);
    this.rightHip.rotation.x = THREE.MathUtils.lerp(this.rightHip.rotation.x, -legSwing, damp);

    return completedNow;
  }

  public dispose(): void {
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
