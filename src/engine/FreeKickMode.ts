import * as THREE from 'three';
import type { Ball } from './Ball';
import { REGULATION_PITCH } from './Pitch';
import type { SoundFX } from './SoundFX';
import type { StickmanPlayer } from './StickmanPlayer';
import type { FreeKickStateSummary, InputState } from './types';

export interface SwipePoint {
  x: number; // 0..1 normalized screen X
  y: number; // 0..1 normalized screen Y
}

const DOT_COUNT = 26;

/**
 * Player-Height POV Swipe-Trajectory Free Kick System:
 * - Positions camera directly behind the free-kick taker at shoulder height (y = 1.65m, 3.2m behind ball)
 * - Arranges a 3-man defensive wall 9.15m from the ball along the shot corridor
 * - Renders a live glowing 3D dotted trajectory ribbon responding to curved mouse/touch swipes or WASD/Shoot
 * - Launches the ball along the drawn curve with Magnus spin, dip, and OVR/Curve accuracy scaling
 */
export class FreeKickMode {
  public active = false;
  public phase: 'aim' | 'flight' = 'aim';
  public taker: StickmanPlayer | null = null;
  public targetGoalZ = -REGULATION_PITCH.length / 2;
  public ballSpot = new THREE.Vector3();
  public distanceMeters = 22;

  // Computed launch parameters from drawn swipe (or keyboard aim)
  private aimOffsetX = 0; // -4.5 .. +4.5m target X at goal line
  private aimHeightY = 1.85; // 0.5 .. 3.0m peak / goal arrival height
  private curveSpinY = 0; // rad/s Magnus side curl
  private shotPower = 0.72; // 0.35 .. 1.0
  private hasDrawnCurve = false;

  private readonly launchVel = new THREE.Vector3();
  private readonly launchSpin = new THREE.Vector3();

  // 3D Glowing Dotted Trajectory Ribbon
  private readonly ribbonGroup = new THREE.Group();
  private readonly dots: THREE.Mesh[] = [];
  private readonly dotMat: THREE.MeshBasicMaterial;
  private readonly dotEndMat: THREE.MeshBasicMaterial;
  private readonly disposables: Array<{ dispose: () => void }> = [];

  constructor(scene: THREE.Scene) {
    const dotGeo = new THREE.SphereGeometry(0.11, 10, 8);
    this.dotMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    this.dotEndMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    });

    for (let i = 0; i < DOT_COUNT; i++) {
      const m = new THREE.Mesh(dotGeo, i >= DOT_COUNT - 3 ? this.dotEndMat : this.dotMat);
      const scale = i === DOT_COUNT - 1 ? 1.55 : 0.78 + (i / DOT_COUNT) * 0.35;
      m.scale.setScalar(scale);
      this.ribbonGroup.add(m);
      this.dots.push(m);
    }

    this.ribbonGroup.visible = false;
    scene.add(this.ribbonGroup);
    this.disposables.push(dotGeo, this.dotMat, this.dotEndMat);
  }

  public isInShootingRange(spot: THREE.Vector3, homeAttacksNorth: boolean): boolean {
    const goalZ = homeAttacksNorth ? -REGULATION_PITCH.length / 2 : REGULATION_PITCH.length / 2;
    const dist = Math.hypot(spot.x, goalZ - spot.z);
    return dist <= 26.0 && dist >= 10.5;
  }

  public start(
    spot: THREE.Vector3,
    taker: StickmanPlayer,
    homePlayers: StickmanPlayer[],
    awayPlayers: StickmanPlayer[],
    ball: Ball,
    homeAttacksNorth: boolean
  ): void {
    this.active = true;
    this.phase = 'aim';
    this.taker = taker;
    this.ballSpot.copy(spot).setY(ball.radius);
    this.targetGoalZ = homeAttacksNorth ? -REGULATION_PITCH.length / 2 : REGULATION_PITCH.length / 2;
    this.distanceMeters = Math.round(Math.hypot(spot.x, this.targetGoalZ - spot.z));

    this.aimOffsetX = THREE.MathUtils.clamp(-Math.sign(spot.x || 1) * 1.8, -3.1, 3.1);
    this.aimHeightY = 1.95;
    this.curveSpinY = -Math.sign(spot.x || 1) * 8.0;
    this.shotPower = 0.74;
    this.hasDrawnCurve = false;

    const toGoalX = 0 - spot.x;
    const toGoalZ = this.targetGoalZ - spot.z;
    const dist = Math.hypot(toGoalX, toGoalZ) || 1;
    const dirX = toGoalX / dist;
    const dirZ = toGoalZ / dist;
    const rightX = -dirZ;
    const rightZ = dirX;
    const yawToGoal = Math.atan2(dirX, dirZ);

    // Position ball & taker cleanly behind the ball
    ball.placeAt(spot.x, spot.z);
    taker.position.set(spot.x - dirX * 1.45, 0, spot.z - dirZ * 1.45);
    taker.velocity.set(0, 0, 0);
    taker.facingYaw = yawToGoal;
    taker.rootGroup.position.copy(taker.position);
    taker.rootGroup.rotation.y = yawToGoal;

    // Position 3-man defensive wall 6.8m in front of the ball (7v7 scaled) blocking the near post
    const wallDist = Math.min(6.8, dist * 0.52);
    const wallCenterX = spot.x + dirX * wallDist + rightX * (spot.x > 0 ? -0.45 : 0.45);
    const wallCenterZ = spot.z + dirZ * wallDist + rightZ * (spot.x > 0 ? -0.45 : 0.45);
    let wallPlaced = 0;
    for (const def of awayPlayers) {
      if (def.role === 'GK' || def.hasRedCard) continue;
      if (wallPlaced < 3) {
        const offset = (wallPlaced - 1) * 0.78;
        def.reset(
          new THREE.Vector3(wallCenterX + rightX * offset, 0, wallCenterZ + rightZ * offset),
          Math.atan2(-dirX, -dirZ),
          false
        );
        wallPlaced++;
      }
    }

    // Position defending GK covering opposite post from the wall
    const oppGK = awayPlayers[0];
    if (oppGK) {
      const gkX = THREE.MathUtils.clamp(spot.x > 0 ? -1.45 : 1.45, -2.2, 2.2);
      const gkInward = homeAttacksNorth ? 1.5 : -1.5;
      oppGK.reset(new THREE.Vector3(gkX, 0, this.targetGoalZ + gkInward), Math.atan2(-dirX, -dirZ), false);
    }

    // Keep other home teammates ready for rebounds
    for (const mate of homePlayers) {
      if (mate === taker || mate.role === 'GK' || mate.hasRedCard) continue;
      if (mate.position.distanceTo(spot) < 5.0) {
        mate.position.x += rightX * 5.5;
        mate.rootGroup.position.copy(mate.position);
      }
    }

    this.recomputeLaunchVector(ball);
    this.updateTrajectoryRibbon(ball);
    this.ribbonGroup.visible = true;
  }

  /**
   * Maps a drawn 2D screen swipe path into 3D aim X, height, power, and Magnus curve bend.
   */
  public applySwipePath(points: SwipePoint[], ball: Ball): void {
    if (!this.active || this.phase !== 'aim' || points.length < 2) return;

    const start = points[0];
    const end = points[points.length - 1];
    const mid = points[Math.floor(points.length * 0.52)];

    const dx = end.x - start.x;
    const dy = start.y - end.y; // positive = swiped upward toward goal
    const swipeLen = Math.hypot(dx, dy);
    if (swipeLen < 0.04) return;

    // Horizontal target relative to center of goal
    const goalAimX = THREE.MathUtils.clamp((end.x - 0.5) * 10.5, -4.4, 4.4);

    // Compute signed curvature deviation of mid-point from straight line start->end
    const lineMidX = (start.x + end.x) * 0.5;
    const bendOffset = mid.x - lineMidX; // positive = bows right -> curves left!
    const curveStat = this.taker ? (this.taker.impactStats.curve - 50) / 49 : 0.7;
    const maxCurl = 11.5 + curveStat * 10.5;
    const curlSpin = THREE.MathUtils.clamp(-bendOffset * 68, -maxCurl, maxCurl);

    this.aimOffsetX = goalAimX;
    this.curveSpinY = curlSpin;
    this.shotPower = THREE.MathUtils.clamp(0.45 + swipeLen * 1.15, 0.45, 1.0);
    this.aimHeightY = THREE.MathUtils.clamp(0.95 + dy * 3.1, 0.65, 2.95);
    this.hasDrawnCurve = true;

    this.recomputeLaunchVector(ball);
    this.updateTrajectoryRibbon(ball);
  }

  public releaseSwipeAndFire(ball: Ball, sound: SoundFX): boolean {
    if (!this.active || this.phase !== 'aim' || !this.taker) return false;
    this.fireShot(ball, sound);
    return true;
  }

  public update(dt: number, input: InputState, ball: Ball, sound: SoundFX): boolean {
    if (!this.active || !this.taker) return false;

    if (this.phase === 'aim') {
      // Also allow crisp WASD / Stick aiming + Shoot button fallback
      if (Math.abs(input.moveX) > 0.05) {
        this.aimOffsetX = THREE.MathUtils.clamp(this.aimOffsetX + input.moveX * 4.8 * dt, -4.3, 4.3);
        this.curveSpinY = THREE.MathUtils.clamp(this.curveSpinY - input.moveX * 9.0 * dt, -18, 18);
      }
      if (Math.abs(input.moveZ) > 0.05) {
        this.aimHeightY = THREE.MathUtils.clamp(this.aimHeightY - input.moveZ * 2.2 * dt, 0.65, 2.9);
      }
      if (input.chargePower > 0.05) {
        this.shotPower = THREE.MathUtils.clamp(0.42 + input.chargePower * 0.58, 0.42, 1.0);
      }

      this.recomputeLaunchVector(ball);
      this.updateTrajectoryRibbon(ball);

      // Pulse ribbon dots smoothly
      const pulse = 0.85 + Math.sin(performance.now() * 0.01) * 0.12;
      this.dotMat.opacity = pulse;

      if (input.shootReleased || input.passReleased) {
        this.fireShot(ball, sound);
        return true; // transitions back to live 'playing' physics
      }
    }

    return false;
  }

  private fireShot(ball: Ball, sound: SoundFX): void {
    if (!this.taker) return;
    this.recomputeLaunchVector(ball);

    // Apply OVR / Curve / Finishing accuracy spread (elite FK specialists hit pinpoint!)
    const fkSkill =
      (this.taker.impactStats.curve * 0.55 + this.taker.impactStats.finishing * 0.45 - 60) / 39;
    const spreadRad = (1 - THREE.MathUtils.clamp(fkSkill, 0, 1)) * THREE.MathUtils.degToRad(3.6);
    const errAngle = (Math.random() * 2 - 1) * spreadRad;
    const cosE = Math.cos(errAngle);
    const sinE = Math.sin(errAngle);
    const vx = this.launchVel.x * cosE - this.launchVel.z * sinE;
    const vz = this.launchVel.x * sinE + this.launchVel.z * cosE;

    this.launchVel.x = vx;
    this.launchVel.z = vz;

    this.taker.triggerKickAnim();
    this.taker.dribbleTouchCooldown = 0.4;
    ball.kick(this.launchVel, this.launchSpin, this.taker.team, this.taker.id);
    ball.markShotTriggered(this.taker.team, THREE.MathUtils.clamp(0.48 + fkSkill * 0.38, 0.35, 0.88));
    sound.playKick(0.85);

    this.phase = 'flight';
    this.active = false;
    this.ribbonGroup.visible = false;
  }

  private recomputeLaunchVector(ball: Ball): void {
    const dx = this.aimOffsetX - this.ballSpot.x;
    const dz = this.targetGoalZ - this.ballSpot.z;
    const dist = Math.hypot(dx, dz) || 1;

    // Controlled speed capped cleanly at maxShotSpeed = 27 m/s
    const speed = THREE.MathUtils.lerp(18.5, 26.8, this.shotPower);
    const flightTime = THREE.MathUtils.clamp(dist / Math.max(14, speed * 0.92), 0.55, 1.45);
    const g = Math.abs(ball.gravityAccel);

    // Compensate initial horizontal aim slightly for Magnus curl so the curve bends into the corner
    const curlShift = -this.curveSpinY * 0.042 * flightTime * flightTime * speed * 0.28;
    const adjDx = dx + curlShift;
    const adjDist = Math.hypot(adjDx, dz) || 1;

    const vx = (adjDx / adjDist) * speed;
    const vz = (dz / adjDist) * speed;
    const vy = THREE.MathUtils.clamp(
      (this.aimHeightY - ball.radius + 0.5 * g * flightTime * flightTime) / flightTime,
      4.4,
      11.8
    );

    // Add gentle topspin dip on high-curve takers so the ball clears the wall and dips under the bar!
    const dipSpin = this.shotPower > 0.62 ? -4.5 : -2.2;
    this.launchVel.set(vx, vy, vz);
    this.launchSpin.set(dipSpin * Math.sign(vz), this.curveSpinY, 0);
  }

  private updateTrajectoryRibbon(ball: Ball): void {
    let px = this.ballSpot.x;
    let py = this.ballSpot.y;
    let pz = this.ballSpot.z;
    let vx = this.launchVel.x;
    let vy = this.launchVel.y;
    let vz = this.launchVel.z;
    let sx = this.launchSpin.x;
    let sy = this.launchSpin.y;
    let sz = this.launchSpin.z;

    const stepDt = 0.042;
    const g = ball.gravityAccel;
    const drag = 0.22;
    const magnus = 0.068;

    for (let i = 0; i < DOT_COUNT; i++) {
      // Advance simulation 1 step per dot
      vy += g * stepDt;
      const dF = Math.max(0, 1 - drag * stepDt);
      vx *= dF;
      vy *= dF;
      vz *= dF;

      const mx = (sy * vz - sz * vy) * magnus * stepDt;
      const my = (sz * vx - sx * vz) * magnus * stepDt;
      const mz = (sx * vy - sy * vx) * magnus * stepDt;
      vx += mx;
      vy += my;
      vz += mz;

      sx *= 0.985;
      sy *= 0.985;
      sz *= 0.985;

      px += vx * stepDt;
      py = Math.max(ball.radius, py + vy * stepDt);
      pz += vz * stepDt;

      this.dots[i].position.set(px, py, pz);
    }
  }

  /**
   * Player-Height POV Camera: shoulder height (y = 1.65m), 3.2m directly behind the ball looking past the wall!
   */
  public getCameraFrame(outPos: THREE.Vector3, outLook: THREE.Vector3): void {
    const dx = this.aimOffsetX * 0.45 - this.ballSpot.x;
    const dz = this.targetGoalZ - this.ballSpot.z;
    const dist = Math.hypot(dx, dz) || 1;
    const dirX = dx / dist;
    const dirZ = dz / dist;

    outPos.set(this.ballSpot.x - dirX * 3.2, 1.65, this.ballSpot.z - dirZ * 3.2);
    outLook.set(this.aimOffsetX * 0.55, 1.45, this.targetGoalZ);
  }

  public getSummary(): FreeKickStateSummary {
    return {
      active: this.active,
      takerName: this.taker?.displayName ?? 'TAKER',
      takerCurve: this.taker?.impactStats.curve ?? 85,
      distanceMeters: this.distanceMeters,
      phase: this.phase,
      hasDrawnCurve: this.hasDrawnCurve,
      promptText: 'DRAG A CURVED LINE TO SHOOT · OR AIM (WASD) + SHOOT (K / F)',
    };
  }

  public hide(): void {
    this.active = false;
    this.ribbonGroup.visible = false;
  }

  public dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
