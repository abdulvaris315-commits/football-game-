import * as THREE from 'three';
import { BALL_GRAVITY } from './Ball';
import { PITCH_HALF_L, PITCH_HALF_W } from './Pitch';
import type { StickmanPlayer } from './StickmanPlayer';
import type { PassKind, ThroughKind } from './types';

export interface PinpointPassSolution {
  receiver: StickmanPlayer | null;
  velocity: THREE.Vector3;
  direction: THREE.Vector3;
  targetPoint?: THREE.Vector3;
  isLobAuto?: boolean;
}

const COS_58_DEG = Math.cos(THREE.MathUtils.degToRad(58)); // Configurable forward/lateral directional cone
const COS_72_DEG = Math.cos(THREE.MathUtils.degToRad(72)); // Slight widening near sidelines only
const GRAVITY_MAG = Math.abs(BALL_GRAVITY);
const MIN_PASS_SPEED = 7.0;
const MAX_DRIVEN_PASS_SPEED = 13.9; // 50.0 km/h driven grass pass / through ball at full power slider
const MIN_LOB_SPEED = 8.0;
const MAX_LOB_SPEED = 13.0;
const EFF_TURF_DRAG = 1.18; // Calibrated to Ball.ts grassRollingFriction = 1.78 on 64m x 42m pitch

const _tmpTarget = new THREE.Vector3();

/**
 * Directional Cone-Assisted Passing Engine:
 * - Respects user's intended direction via configurable forward/lateral assistance cone (no 180° fallback)
 * - Scores targets by angle alignment, charge-distance match, openness, and passing-lane risk
 * - Smart AI Auto Ground vs. Lob selection: checks opponent blockers along the lane and automatically
 *   lofts an accurate lob over defenders when the ground corridor is obstructed (both button & tap passes)
 * - Dynamic Through Balls: lead distance computed from runner velocity, direction, offside line, and space
 */
export class PassingSystem {
  public static evaluatePassLane(
    fromPos: THREE.Vector3,
    toPos: THREE.Vector3,
    opponents: StickmanPlayer[],
    corridorHalfWidth = 1.25
  ): { blocked: boolean; blockerDist: number; blockerCount: number } {
    const segX = toPos.x - fromPos.x;
    const segZ = toPos.z - fromPos.z;
    const segLenSq = segX * segX + segZ * segZ;
    if (segLenSq < 1.0) return { blocked: false, blockerDist: Infinity, blockerCount: 0 };
    const segLen = Math.sqrt(segLenSq);

    let blocked = false;
    let nearestBlocker = Infinity;
    let blockerCount = 0;

    for (const opp of opponents) {
      if (opp.hasRedCard) continue;
      const relX = opp.position.x - fromPos.x;
      const relZ = opp.position.z - fromPos.z;
      const t = (relX * segX + relZ * segZ) / segLenSq;
      if (t <= 0.1 || t >= 0.92) continue;
      const projX = fromPos.x + segX * t;
      const projZ = fromPos.z + segZ * t;
      const perpDist = Math.hypot(opp.position.x - projX, opp.position.z - projZ);
      const effectiveWidth = corridorHalfWidth + t * 0.35;
      if (perpDist <= effectiveWidth) {
        blocked = true;
        blockerCount += 1;
        const alongDist = t * segLen;
        if (alongDist < nearestBlocker) {
          nearestBlocker = alongDist;
        }
      }
    }

    return { blocked, blockerDist: nearestBlocker, blockerCount };
  }

  /**
   * Directional Cone-Assisted Receiver Search:
   * Searches strictly inside a configurable forward/lateral cone around the user's stick direction
   * (NEVER falls back to an unrestricted 180° backward/nearest search).
   * Scores candidates by angle alignment, distance match to charge power, openness, and lane risk.
   */
  public static findStickLockedReceiver(
    passer: StickmanPlayer,
    stickDir: THREE.Vector3,
    teammates: StickmanPlayer[],
    power = 0.5,
    opponents: StickmanPlayer[] = []
  ): StickmanPlayer | null {
    const dirLen = Math.hypot(stickDir.x, stickDir.z);
    if (dirLen < 0.01) return null;
    const nx = stickDir.x / dirLen;
    const nz = stickDir.z / dirLen;

    const clampedPower = THREE.MathUtils.clamp(power, 0.0, 1.0);
    const desiredDist = THREE.MathUtils.lerp(6.5, 29.0, clampedPower);
    const nearTouchline = Math.abs(passer.position.x) > PITCH_HALF_W - 4.5;
    const minCos = nearTouchline ? COS_72_DEG : COS_58_DEG;

    let bestInCone: StickmanPlayer | null = null;
    let bestScore = -Infinity;

    for (const mate of teammates) {
      if (mate === passer || mate.hasRedCard) continue;
      const dx = mate.position.x - passer.position.x;
      const dz = mate.position.z - passer.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 2.0 || dist > 44.0) continue;

      const dot = (dx * nx + dz * nz) / dist;
      if (dot < minCos) continue; // Strictly respect directional cone; preserve stick direction otherwise!

      const angleAlign = (dot - minCos) / (1 - minCos);
      const distDiff = Math.abs(dist - desiredDist);
      const powerDistMatch = Math.max(0, 1 - distDiff / 22.0);
      const gkPenalty = mate.role === 'GK' ? -0.35 : 0;

      // Measure teammate openness (distance to nearest opponent) & passing-lane interception risk
      let nearestOppDist = 12.0;
      for (const opp of opponents) {
        if (opp.hasRedCard) continue;
        const dOpp = Math.hypot(opp.position.x - mate.position.x, opp.position.z - mate.position.z);
        if (dOpp < nearestOppDist) nearestOppDist = dOpp;
      }
      const openness = THREE.MathUtils.clamp((nearestOppDist - 1.4) / 5.5, 0, 1);
      const lane =
        opponents.length > 0
          ? this.evaluatePassLane(passer.position, mate.position, opponents, 1.05)
          : { blocked: false, blockerDist: Infinity, blockerCount: 0 };
      const lanePenalty = lane.blocked ? -0.22 : 0;

      const score =
        angleAlign * 0.48 +
        powerDistMatch * 0.28 +
        openness * 0.24 +
        lanePenalty +
        gkPenalty;

      if (score > bestScore) {
        bestScore = score;
        bestInCone = mate;
      }
    }

    return bestInCone;
  }

  /**
   * Realistic skill-, pressure-, distance-, and body-orientation-dependent angular accuracy.
   */
  private static computeStatAngularSpreadRad(
    passer: StickmanPlayer,
    targetDirX: number,
    targetDirZ: number,
    passDist = 12.0,
    opponents: StickmanPlayer[] = []
  ): number {
    const passQuality = THREE.MathUtils.clamp((passer.attributes.passing - 0.58) / 0.38, 0, 1);
    const balanceQuality = THREE.MathUtils.clamp((passer.impactStats.balance - 55) / 44, 0, 1);

    const speed = Math.hypot(passer.velocity.x, passer.velocity.z);
    const sprintStress = THREE.MathUtils.clamp((speed - 5.2) / 3.0, 0, 1);
    const fwdX = Math.sin(passer.facingYaw);
    const fwdZ = Math.cos(passer.facingYaw);
    const bodyAlign = THREE.MathUtils.clamp(fwdX * targetDirX + fwdZ * targetDirZ, -1, 1);
    const offBalanceFactor = THREE.MathUtils.clamp((1 - bodyAlign) * 0.55 + sprintStress * 0.45, 0, 1);

    // Defensive pressure factor (opponent pressing within 2.8m)
    let pressure = 0;
    for (const opp of opponents) {
      if (opp.hasRedCard) continue;
      const d = Math.hypot(opp.position.x - passer.position.x, opp.position.z - passer.position.z);
      if (d < 2.8) {
        pressure = Math.max(pressure, 1 - d / 2.8);
      }
    }

    const distStress = THREE.MathUtils.clamp((passDist - 10) / 28, 0, 1);
    const skillErr = Math.max(0.08, 1 - (passQuality * 0.78 + balanceQuality * 0.22));
    const maxDeg = THREE.MathUtils.clamp(
      skillErr * 2.4 + offBalanceFactor * 1.9 + pressure * 1.6 + distStress * 1.1,
      0.25,
      4.6
    );
    return (Math.random() * 2 - 1) * THREE.MathUtils.degToRad(maxDeg);
  }

  private static rotateXZ(x: number, z: number, rad: number): { x: number; z: number } {
    if (Math.abs(rad) < 0.0001) return { x, z };
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    return { x: x * c - z * s, z: x * s + z * c };
  }

  private static solveTurfLaunchSpeed(dist: number, vArrive: number, minSpd: number, maxSpd: number): number {
    const solved = Math.sqrt(vArrive * vArrive + 2 * EFF_TURF_DRAG * Math.max(2, dist));
    return THREE.MathUtils.clamp(solved, minSpd, maxSpd);
  }

  /**
   * Computes a physics-solved lofted lob clearing defenders cleanly onto (targetX, targetZ).
   */
  private static solveAutoLobVelocity(
    rx: number,
    rz: number,
    dist: number,
    powerScale: number
  ): THREE.Vector3 {
    const horizSpeed = THREE.MathUtils.clamp((6.8 + dist * 0.22) * powerScale, MIN_LOB_SPEED, MAX_LOB_SPEED);
    const flightTime = THREE.MathUtils.clamp(dist / Math.max(7.6, horizSpeed * 0.94), 0.68, 1.48);
    const loftVy = THREE.MathUtils.clamp(0.5 * GRAVITY_MAG * flightTime, 5.2, 9.2);
    return new THREE.Vector3(rx * horizSpeed, loftVy, rz * horizSpeed);
  }

  /**
   * Direct Tap-to-Pass with Smart AI Auto Ground vs. Lob:
   * - Leads slightly into teammate's running stride
   * - Automatically lofts an accurate lob over blocking opponents if the ground lane is obstructed!
   */
  public static computeDirectTapPass(
    passer: StickmanPlayer,
    ballPos: THREE.Vector3,
    targetTeammate: StickmanPlayer,
    powerScale = 1.0,
    opponents: StickmanPlayer[] = []
  ): PinpointPassSolution {
    const rawDist = Math.hypot(targetTeammate.position.x - ballPos.x, targetTeammate.position.z - ballPos.z);
    const desiredArrive = THREE.MathUtils.clamp(4.2 + rawDist * 0.1, 4.2, 6.6);
    const solvedSpd = this.solveTurfLaunchSpeed(rawDist, desiredArrive, MIN_PASS_SPEED, MAX_DRIVEN_PASS_SPEED);
    const finalSpeed = THREE.MathUtils.clamp(solvedSpd * powerScale, MIN_PASS_SPEED, MAX_DRIVEN_PASS_SPEED);
    const flightTime = THREE.MathUtils.clamp(rawDist / Math.max(7.6, finalSpeed * 0.9), 0.14, 1.65);

    const clampX = PITCH_HALF_W - 1.2;
    const clampZ = PITCH_HALF_L - 1.2;
    const targetX = THREE.MathUtils.clamp(
      targetTeammate.position.x + targetTeammate.velocity.x * flightTime * 0.42,
      -clampX,
      clampX
    );
    const targetZ = THREE.MathUtils.clamp(
      targetTeammate.position.z + targetTeammate.velocity.z * flightTime * 0.42,
      -clampZ,
      clampZ
    );

    const dx = targetX - ballPos.x;
    const dz = targetZ - ballPos.z;
    const dist = Math.hypot(dx, dz) || 1;
    const baseRx = dx / dist;
    const baseRz = dz / dist;

    // Slight realistic skill spread even on tap passes (tighter than blind free passes)
    const spreadRad = this.computeStatAngularSpreadRad(passer, baseRx, baseRz, dist, opponents) * 0.45;
    const { x: rx, z: rz } = this.rotateXZ(baseRx, baseRz, spreadRad);

    // Smart AI Auto Ground vs. Lob check on passing lane
    _tmpTarget.set(targetX, 0.22, targetZ);
    const lane =
      opponents.length > 0
        ? this.evaluatePassLane(ballPos, _tmpTarget, opponents, 1.15)
        : { blocked: false, blockerDist: Infinity, blockerCount: 0 };
    const shouldAutoLob = (lane.blocked && dist >= 6.5) || (dist >= 23.0 && lane.blockerCount > 0);

    if (shouldAutoLob) {
      return {
        receiver: targetTeammate,
        direction: new THREE.Vector3(rx, 0, rz),
        velocity: this.solveAutoLobVelocity(rx, rz, dist, powerScale),
        targetPoint: new THREE.Vector3(targetX, 0.22, targetZ),
        isLobAuto: true,
      };
    }

    return {
      receiver: targetTeammate,
      direction: new THREE.Vector3(rx, 0, rz),
      velocity: new THREE.Vector3(rx * finalSpeed, 0.18, rz * finalSpeed),
      targetPoint: new THREE.Vector3(targetX, 0.22, targetZ),
      isLobAuto: false,
    };
  }

  /**
   * Direct Tap-Through on Open Grass:
   * Plays a realistic, turf-weighted lead pass into the tapped space (auto-lobbing over blockers if obstructed),
   * and selects the best attacking runner without violating pitch boundaries.
   */
  public static computeTapThroughBall(
    passer: StickmanPlayer,
    ballPos: THREE.Vector3,
    tapWorldPos: THREE.Vector3,
    teammates: StickmanPlayer[],
    homeAttacksNorth: boolean,
    powerScale = 1.0,
    opponents: StickmanPlayer[] = []
  ): PinpointPassSolution {
    const clampX = PITCH_HALF_W - 1.2;
    const clampZ = PITCH_HALF_L - 1.2;
    const targetX = THREE.MathUtils.clamp(tapWorldPos.x, -clampX, clampX);
    const targetZ = THREE.MathUtils.clamp(tapWorldPos.z, -clampZ, clampZ);

    const dx = targetX - ballPos.x;
    const dz = targetZ - ballPos.z;
    const dist = Math.hypot(dx, dz) || 1;
    const baseRx = dx / dist;
    const baseRz = dz / dist;

    // Pick best outfield runner able to reach tapped space
    const attackSign = homeAttacksNorth ? -1 : 1;
    let bestRunner: StickmanPlayer | null = null;
    let bestScore = Infinity;
    for (const mate of teammates) {
      if (mate === passer || mate.role === 'GK' || mate.hasRedCard) continue;
      const distToTap = Math.hypot(mate.position.x - targetX, mate.position.z - targetZ);
      const roleBonus = mate.role === 'FWD' ? -2.2 : mate.role === 'CAM' || mate.role === 'MID' ? -1.0 : 0;
      const aheadPenalty = (mate.position.z - targetZ) * attackSign > 2.5 ? 2.5 : 0;
      const score = distToTap + roleBonus + aheadPenalty;
      if (score < bestScore) {
        bestScore = score;
        bestRunner = mate;
      }
    }

    const spreadRad = this.computeStatAngularSpreadRad(passer, baseRx, baseRz, dist, opponents) * 0.5;
    const { x: rx, z: rz } = this.rotateXZ(baseRx, baseRz, spreadRad);

    _tmpTarget.set(targetX, 0.22, targetZ);
    const lane =
      opponents.length > 0
        ? this.evaluatePassLane(ballPos, _tmpTarget, opponents, 1.15)
        : { blocked: false, blockerDist: Infinity, blockerCount: 0 };

    if (lane.blocked && dist >= 8.5) {
      return {
        receiver: bestRunner,
        direction: new THREE.Vector3(rx, 0, rz),
        velocity: this.solveAutoLobVelocity(rx, rz, dist, powerScale),
        targetPoint: new THREE.Vector3(targetX, 0.22, targetZ),
        isLobAuto: true,
      };
    }

    const desiredArrive = THREE.MathUtils.clamp(3.5 + dist * 0.09, 3.6, 5.8);
    const solvedSpd = this.solveTurfLaunchSpeed(dist, desiredArrive, MIN_PASS_SPEED, MAX_DRIVEN_PASS_SPEED + 0.6);
    const finalSpeed = THREE.MathUtils.clamp(solvedSpd * powerScale, MIN_PASS_SPEED, MAX_DRIVEN_PASS_SPEED + 0.6);

    return {
      receiver: bestRunner,
      direction: new THREE.Vector3(rx, 0, rz),
      velocity: new THREE.Vector3(rx * finalSpeed, 0.2, rz * finalSpeed),
      targetPoint: new THREE.Vector3(targetX, 0.22, targetZ),
      isLobAuto: false,
    };
  }

  public static computePinpointPass(
    passer: StickmanPlayer,
    ballPos: THREE.Vector3,
    stickDir: THREE.Vector3,
    teammates: StickmanPlayer[],
    power: number,
    kind: PassKind,
    powerScale = 1.0,
    opponents: StickmanPlayer[] = []
  ): PinpointPassSolution {
    const clampedPower = THREE.MathUtils.clamp(power, 0.15, 1.0);
    const explicitLob = kind === 'lob';
    const isOneTwo = kind === 'one_two';
    const receiver = this.findStickLockedReceiver(passer, stickDir, teammates, clampedPower, opponents);
    const passStatBonus = 0.96 + passer.attributes.passing * 0.06;
    const clampX = PITCH_HALF_W - 1.2;
    const clampZ = PITCH_HALF_L - 1.2;

    if (receiver) {
      const rawDist = Math.hypot(receiver.position.x - ballPos.x, receiver.position.z - ballPos.z);

      // Ground passes NEVER auto-rise into the air — only explicit lob passes lift off the grass!
      const isLob = explicitLob;

      const isDrivenGround = !isLob && clampedPower > 0.6;
      const minSpeed = isLob ? MIN_LOB_SPEED : MIN_PASS_SPEED;
      const maxSpeed = isLob ? MAX_LOB_SPEED : MAX_DRIVEN_PASS_SPEED;

      const desiredArriveSpeed = isDrivenGround
        ? THREE.MathUtils.lerp(5.8, 8.6, (clampedPower - 0.6) / 0.4)
        : THREE.MathUtils.lerp(3.6, 6.2, clampedPower);
      const physicsSpeed = this.solveTurfLaunchSpeed(rawDist, desiredArriveSpeed, minSpeed, maxSpeed);
      const sliderCurve = Math.pow(THREE.MathUtils.clamp((clampedPower - 0.15) / 0.85, 0, 1), 0.9);
      const userDrivenSpeed =
        THREE.MathUtils.lerp(minSpeed, maxSpeed, sliderCurve) * passStatBonus * powerScale;
      const sliderWeight = clampedPower > 0.65 ? 0.78 : clampedPower > 0.35 ? 0.58 : 0.44;
      let finalSpeed = THREE.MathUtils.lerp(physicsSpeed, userDrivenSpeed, sliderWeight);
      if (!isLob && clampedPower >= 0.85) {
        // Full power slider guarantees crisp 50 km/h (13.9 m/s) driven pace along the grass
        const topBoost = THREE.MathUtils.lerp(12.6, MAX_DRIVEN_PASS_SPEED, (clampedPower - 0.85) / 0.15);
        finalSpeed = Math.max(finalSpeed, topBoost * powerScale);
      }
      finalSpeed = THREE.MathUtils.clamp(finalSpeed, minSpeed, maxSpeed);
      const flightTime = THREE.MathUtils.clamp(rawDist / Math.max(7.2, finalSpeed * 0.9), 0.14, 1.65);

      const leadMult = isOneTwo ? 0.58 : isLob ? 0.52 : 0.42;
      const targetX = THREE.MathUtils.clamp(
        receiver.position.x + receiver.velocity.x * flightTime * leadMult,
        -clampX,
        clampX
      );
      const targetZ = THREE.MathUtils.clamp(
        receiver.position.z + receiver.velocity.z * flightTime * leadMult,
        -clampZ,
        clampZ
      );

      const dx = targetX - ballPos.x;
      const dz = targetZ - ballPos.z;
      const dist = Math.hypot(dx, dz) || 1;
      const baseRx = dx / dist;
      const baseRz = dz / dist;

      const spreadRad = this.computeStatAngularSpreadRad(passer, baseRx, baseRz, dist, opponents);
      const { x: rx, z: rz } = this.rotateXZ(baseRx, baseRz, spreadRad);

      if (isLob) {
        return {
          receiver,
          direction: new THREE.Vector3(rx, 0, rz),
          velocity: this.solveAutoLobVelocity(rx, rz, dist, powerScale),
          targetPoint: new THREE.Vector3(targetX, 0.22, targetZ),
          isLobAuto: false,
        };
      }

      // Ground pass stays strictly flat on the grass (zero rising bounce even at 50 km/h full slider!)
      const flatGroundVy = 0.04;
      return {
        receiver,
        direction: new THREE.Vector3(rx, 0, rz),
        velocity: new THREE.Vector3(rx * finalSpeed, flatGroundVy, rz * finalSpeed),
        targetPoint: new THREE.Vector3(targetX, 0.22, targetZ),
        isLobAuto: false,
      };
    }

    // No teammate inside user's directional cone -> preserve the user's exact intended direction!
    const len = Math.hypot(stickDir.x, stickDir.z) || 1;
    const baseRx = stickDir.x / len;
    const baseRz = stickDir.z / len;
    const spreadRad = this.computeStatAngularSpreadRad(passer, baseRx, baseRz, 14.0, opponents);
    const { x: rx, z: rz } = this.rotateXZ(baseRx, baseRz, spreadRad);
    const minFreeSpd = explicitLob ? MIN_LOB_SPEED : MIN_PASS_SPEED;
    const maxFreeSpd = explicitLob ? MAX_LOB_SPEED : MAX_DRIVEN_PASS_SPEED;
    const sliderCurve = Math.pow(THREE.MathUtils.clamp((clampedPower - 0.15) / 0.85, 0, 1), 0.9);
    const speed = THREE.MathUtils.clamp(
      THREE.MathUtils.lerp(minFreeSpd, maxFreeSpd, sliderCurve) * passStatBonus * powerScale,
      minFreeSpd,
      maxFreeSpd
    );
    const loftVy = explicitLob ? THREE.MathUtils.lerp(5.8, 9.2, clampedPower) : 0.04;
    return {
      receiver: null,
      direction: new THREE.Vector3(rx, 0, rz),
      velocity: new THREE.Vector3(rx * speed, loftVy, rz * speed),
      isLobAuto: false,
    };
  }

  /**
   * Dynamic Velocity- & Offside-Aware Through Ball:
   * - Respects user's intended stick direction inside the directional cone (never blindly forces straight forward)
   * - Computes lead distance dynamically from runner velocity, direction, offside defensive line, space, and ball travel time
   * - Auto-threads laterally around blocking defenders or lifts over tight traffic when lobbed
   */
  public static computeThroughBall(
    passer: StickmanPlayer,
    ballPos: THREE.Vector3,
    stickDir: THREE.Vector3,
    teammates: StickmanPlayer[],
    power: number,
    kind: ThroughKind,
    homeAttacksNorth: boolean,
    powerScale = 1.0,
    opponents: StickmanPlayer[] = []
  ): PinpointPassSolution {
    const clampedPower = THREE.MathUtils.clamp(power, 0.2, 1.0);
    const explicitLob = kind === 'lob';
    const attackSignZ = passer.team === 'home' ? (homeAttacksNorth ? -1 : 1) : homeAttacksNorth ? 1 : -1;
    const passStatBonus = 0.96 + passer.attributes.passing * 0.06;
    const clampX = PITCH_HALF_W - 1.5;
    const clampZ = PITCH_HALF_L - 1.8;

    const stickLen = Math.hypot(stickDir.x, stickDir.z);
    const snx = stickLen > 0.05 ? stickDir.x / stickLen : Math.sin(passer.facingYaw);
    const snz = stickLen > 0.05 ? stickDir.z / stickLen : Math.cos(passer.facingYaw);

    // Compute opponent second-last defender offside line Z so through balls time runs cleanly
    let offsideLineZ = attackSignZ < 0 ? -PITCH_HALF_L + 10 : PITCH_HALF_L - 10;
    if (opponents.length > 0) {
      const oppZs = opponents
        .filter((o) => !o.hasRedCard)
        .map((o) => o.position.z)
        .sort((a, b) => (attackSignZ < 0 ? a - b : b - a));
      if (oppZs.length >= 2) {
        offsideLineZ = oppZs[1];
      }
    }

    // Search strictly inside user's directional cone (±62° for diagonal through balls)
    const minThruCos = Math.cos(THREE.MathUtils.degToRad(62));
    let receiver: StickmanPlayer | null = null;
    let bestRunnerScore = -Infinity;
    for (const mate of teammates) {
      if (mate === passer || mate.role === 'GK' || mate.hasRedCard) continue;
      const dx = mate.position.x - passer.position.x;
      const dz = mate.position.z - passer.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 2.2 || dist > 38.0) continue;

      const dot = (dx * snx + dz * snz) / dist;
      if (dot < minThruCos) continue;

      // Prefer runners already onside or making an attacking run
      const isOffsideNow = (mate.position.z - offsideLineZ) * attackSignZ > 0.45 && (mate.position.z - ballPos.z) * attackSignZ > 0.2;
      const offsidePenalty = isOffsideNow ? -1.1 : 0;
      const mateSpd = Math.hypot(mate.velocity.x, mate.velocity.z);
      const runIntent = mateSpd > 1.2 ? (mate.velocity.x * snx + mate.velocity.z * snz) / mateSpd : 0;
      const roleBoost = mate.role === 'FWD' ? 0.42 : mate.role === 'CAM' ? 0.3 : mate.role === 'MID' ? 0.18 : 0;

      const score = dot * 1.25 + runIntent * 0.38 + roleBoost + offsidePenalty - Math.abs(dist - THREE.MathUtils.lerp(9, 24, clampedPower)) * 0.025;
      if (score > bestRunnerScore) {
        bestRunnerScore = score;
        receiver = mate;
      }
    }

    if (receiver) {
      // Dynamic Lead Calculation from runner velocity, direction, charge power, and available space
      const mateSpd = Math.hypot(receiver.velocity.x, receiver.velocity.z);
      const rawDistToMate = Math.hypot(receiver.position.x - ballPos.x, receiver.position.z - ballPos.z);
      const estTravelTime = THREE.MathUtils.clamp(rawDistToMate / THREE.MathUtils.lerp(9.6, 13.0, clampedPower), 0.38, 1.45);

      let leadDirX: number;
      let leadDirZ: number;
      if (mateSpd > 1.5) {
        // Blend runner's live movement vector (65%) with user's stick intent (35%)
        leadDirX = (receiver.velocity.x / mateSpd) * 0.65 + snx * 0.35;
        leadDirZ = (receiver.velocity.z / mateSpd) * 0.65 + snz * 0.35;
      } else {
        leadDirX = snx;
        leadDirZ = snz;
      }
      const leadLen = Math.hypot(leadDirX, leadDirZ) || 1;
      leadDirX /= leadLen;
      leadDirZ /= leadLen;

      // Dynamic lead distance: proportional to runner speed * travelTime + charge space extension
      const dynamicLead = THREE.MathUtils.clamp(
        mateSpd * estTravelTime * 0.72 + THREE.MathUtils.lerp(2.4, 7.2, clampedPower),
        2.6,
        9.8
      );

      let targetX = THREE.MathUtils.clamp(receiver.position.x + leadDirX * dynamicLead, -clampX, clampX);
      let targetZ = THREE.MathUtils.clamp(receiver.position.z + leadDirZ * dynamicLead, -clampZ, clampZ);

      // Defender sightline avoidance OR smart auto-lob if passing lane is tightly congested
      _tmpTarget.set(targetX, 0.22, targetZ);
      const laneCheck =
        !explicitLob && opponents.length > 0
          ? this.evaluatePassLane(ballPos, _tmpTarget, opponents, 1.15)
          : { blocked: false, blockerDist: Infinity, blockerCount: 0 };

      if (!explicitLob && laneCheck.blocked && opponents.length > 0) {
        const segDx = targetX - ballPos.x;
        const segDz = targetZ - ballPos.z;
        const segLen = Math.hypot(segDx, segDz) || 1;
        const segDirX = segDx / segLen;
        const segDirZ = segDz / segLen;
        const perpX = -segDirZ;
        const perpZ = segDirX;

        let closestBlockerSide = 0;
        let closestClearance = 1.85;
        for (const opp of opponents) {
          if (opp.role === 'GK' || opp.hasRedCard) continue;
          const ox = opp.position.x - ballPos.x;
          const oz = opp.position.z - ballPos.z;
          const proj = ox * segDirX + oz * segDirZ;
          if (proj < 1.8 || proj > segLen - 1.0) continue;
          const lat = ox * perpX + oz * perpZ;
          if (Math.abs(lat) < closestClearance) {
            closestClearance = Math.abs(lat);
            closestBlockerSide = lat >= 0 ? 1 : -1;
          }
        }
        if (closestBlockerSide !== 0) {
          const avoidShift = (2.1 - closestClearance) * 1.1;
          targetX = THREE.MathUtils.clamp(targetX - perpX * closestBlockerSide * avoidShift, -clampX, clampX);
          targetZ = THREE.MathUtils.clamp(targetZ - perpZ * closestBlockerSide * avoidShift, -clampZ, clampZ);
        }
      }

      const dx = targetX - ballPos.x;
      const dz = targetZ - ballPos.z;
      const dist = Math.hypot(dx, dz) || 1;
      const baseRx = dx / dist;
      const baseRz = dz / dist;

      const spreadRad = this.computeStatAngularSpreadRad(passer, baseRx, baseRz, dist, opponents) * 0.72;
      const { x: rx, z: rz } = this.rotateXZ(baseRx, baseRz, spreadRad);

      if (explicitLob) {
        return {
          receiver,
          direction: new THREE.Vector3(rx, 0, rz),
          velocity: this.solveAutoLobVelocity(rx, rz, dist, powerScale),
          targetPoint: new THREE.Vector3(targetX, 0.22, targetZ),
          isLobAuto: false,
        };
      }

      const runnerDist = Math.hypot(targetX - receiver.position.x, targetZ - receiver.position.z);
      const runnerTime = Math.max(0.48, runnerDist / Math.max(5.0, mateSpd + 2.0));
      const timedAvgSpeed = dist / runnerTime;
      const turfLaunch = this.solveTurfLaunchSpeed(dist, 4.2, MIN_PASS_SPEED + 0.3, MAX_DRIVEN_PASS_SPEED);
      const sliderCurve = Math.pow(THREE.MathUtils.clamp((clampedPower - 0.2) / 0.8, 0, 1), 0.9);
      const sliderDrivenSpeed =
        THREE.MathUtils.lerp(MIN_PASS_SPEED + 0.4, MAX_DRIVEN_PASS_SPEED, sliderCurve) *
        passStatBonus *
        powerScale;
      let finalSpeed = THREE.MathUtils.lerp(
        THREE.MathUtils.lerp(turfLaunch, timedAvgSpeed * 1.04, 0.28),
        sliderDrivenSpeed,
        clampedPower > 0.65 ? 0.76 : 0.5
      );
      if (clampedPower >= 0.85) {
        const topBoost = THREE.MathUtils.lerp(12.6, MAX_DRIVEN_PASS_SPEED, (clampedPower - 0.85) / 0.15);
        finalSpeed = Math.max(finalSpeed, topBoost * powerScale);
      }
      finalSpeed = THREE.MathUtils.clamp(finalSpeed, MIN_PASS_SPEED + 0.2, MAX_DRIVEN_PASS_SPEED);

      // Ground through ball ALWAYS stays flat along the turf (never rises on high power!)
      return {
        receiver,
        direction: new THREE.Vector3(rx, 0, rz),
        velocity: new THREE.Vector3(rx * finalSpeed, 0.04, rz * finalSpeed),
        targetPoint: new THREE.Vector3(targetX, 0.22, targetZ),
        isLobAuto: false,
      };
    }

    // No runner in cone -> preserve user's exact directional input into open space!
    const spreadRad = this.computeStatAngularSpreadRad(passer, snx, snz, 15.0, opponents);
    const { x: rx, z: rz } = this.rotateXZ(snx, snz, spreadRad);
    if (explicitLob) {
      const distFree = THREE.MathUtils.lerp(12, 26, clampedPower);
      return {
        receiver: null,
        direction: new THREE.Vector3(rx, 0, rz),
        velocity: this.solveAutoLobVelocity(rx, rz, distFree, powerScale),
        isLobAuto: false,
      };
    }

    const sliderCurve = Math.pow(THREE.MathUtils.clamp((clampedPower - 0.2) / 0.8, 0, 1), 0.9);
    const speed = THREE.MathUtils.clamp(
      THREE.MathUtils.lerp(MIN_PASS_SPEED + 0.4, MAX_DRIVEN_PASS_SPEED, sliderCurve) * passStatBonus * powerScale,
      MIN_PASS_SPEED + 0.3,
      MAX_DRIVEN_PASS_SPEED
    );
    return {
      receiver: null,
      direction: new THREE.Vector3(rx, 0, rz),
      velocity: new THREE.Vector3(rx * speed, 0.04, rz * speed),
      isLobAuto: false,
    };
  }
}
