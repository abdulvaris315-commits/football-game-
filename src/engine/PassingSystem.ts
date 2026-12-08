import * as THREE from 'three';
import { BALL_AIR_DRAG, BALL_GRAVITY, computeGroundRollAccel } from './Ball';
import { PITCH_HALF_L, PITCH_HALF_W } from './Pitch';
import type { StickmanPlayer } from './StickmanPlayer';
import type { PassKind, ThroughKind } from './types';

export type PassBehaviour =
  | 'short_ground'
  | 'long_ground'
  | 'lead_ground'
  | 'through_ground'
  | 'lofted_pass'
  | 'lob_through'
  | 'pressured_pass';

export interface PinpointPassSolution {
  receiver: StickmanPlayer | null;
  velocity: THREE.Vector3;
  direction: THREE.Vector3;
  targetPoint?: THREE.Vector3;
  isLobAuto?: boolean;
  behaviour?: PassBehaviour;
  flightTime?: number;
}

const COS_38_DEG = Math.cos(THREE.MathUtils.degToRad(38)); // Primary tight directional cone
const COS_50_DEG = Math.cos(THREE.MathUtils.degToRad(50)); // Secondary fallback cone (only if primary empty)
const COS_46_DEG = Math.cos(THREE.MathUtils.degToRad(46)); // Directional cone for through balls
const GRAVITY_MAG = Math.abs(BALL_GRAVITY);

// Calibrated launch bounds matched 1:1 with Ball.ts continuous turf rolling deceleration & air drag
const MIN_SHORT_PASS_SPEED = 5.8;
const MAX_SHORT_PASS_SPEED = 11.4;
const MAX_DRIVEN_PASS_SPEED = 15.8; // ~56.8 km/h crisp driven grass switches (stays strictly flat on turf)
const MIN_LOB_HORIZ_SPEED = 7.4;
const MAX_LOB_HORIZ_SPEED = 17.6;

const _tmpTarget = new THREE.Vector3();

/**
 * Overhauled Directional & Physics-Calibrated Passing Engine:
 * - Strict directional fidelity (primary ±38° cone, secondary ±50° fallback, NEVER passes backward when aiming forward)
 * - Clean differentiation of closely positioned teammates via stick angle + Gaussian charge-distance curve
 * - Exact 1:1 physics launch solvers matching Ball.ts continuous turf friction + air drag
 * - Distinct pass behaviours: short ground, long driven ground, moving-receiver lead, through ball, lofted/lob, pressured
 */
export class PassingSystem {
  /**
   * Exact spatial backward-integration ground pass solver matched 1:1 to Ball.stepPhysics:
   * a(v) = BALL_AIR_DRAG * v + computeGroundRollAccel(v).
   * Returns exact horizontal launch speed and ground travel time to cover `dist` and arrive at `targetArriveSpeed`.
   */
  public static solveGroundLaunch(
    dist: number,
    targetArriveSpeed: number,
    minSpd = MIN_SHORT_PASS_SPEED,
    maxSpd = MAX_DRIVEN_PASS_SPEED
  ): { launchSpeed: number; flightTime: number; predictedArriveSpeed: number } {
    const safeDist = Math.max(1.5, dist);
    const steps = 14;
    const ds = safeDist / steps;
    let v = Math.max(1.6, targetArriveSpeed);
    let totalTime = 0;

    for (let i = 0; i < steps; i++) {
      const a0 = BALL_AIR_DRAG * v + computeGroundRollAccel(v);
      const vMid = Math.sqrt(v * v + a0 * ds);
      const aMid = BALL_AIR_DRAG * vMid + computeGroundRollAccel(vMid);
      const vNext = Math.sqrt(v * v + 2 * aMid * ds);
      totalTime += (2 * ds) / Math.max(0.5, v + vNext);
      v = vNext;
    }

    const launchSpeed = THREE.MathUtils.clamp(v, minSpd, maxSpd);
    if (Math.abs(launchSpeed - v) > 0.05) {
      // Forward-integrate clamped launch speed to get exact flight time & arrival speed
      let vf = launchSpeed;
      let tFwd = 0;
      for (let i = 0; i < steps; i++) {
        const a0 = BALL_AIR_DRAG * vf + computeGroundRollAccel(vf);
        const vSqNext = Math.max(0.25, vf * vf - 2 * a0 * ds);
        const vNext = Math.sqrt(vSqNext);
        tFwd += (2 * ds) / Math.max(0.5, vf + vNext);
        vf = vNext;
      }
      return {
        launchSpeed,
        flightTime: THREE.MathUtils.clamp(tFwd, 0.14, 2.8),
        predictedArriveSpeed: vf,
      };
    }

    return {
      launchSpeed,
      flightTime: THREE.MathUtils.clamp(totalTime, 0.14, 2.8),
      predictedArriveSpeed: targetArriveSpeed,
    };
  }

  /**
   * Exact airborne parabolic lob solver compensating for Ball.ts exponential air drag (BALL_AIR_DRAG = 0.20)
   * and gravity (BALL_GRAVITY = -16.2) so lobs clear blockers cleanly and land directly on target.
   */
  public static solveLobLaunch(
    rx: number,
    rz: number,
    dist: number,
    releaseY = 0.22,
    targetY = 0.42,
    powerScale = 1.0,
    flightBias = 1.0
  ): { velocity: THREE.Vector3; flightTime: number } {
    const safeDist = Math.max(4.5, dist);
    const preferredT = THREE.MathUtils.clamp((0.68 + safeDist * 0.036) * flightBias, 0.78, 1.62);
    const k = BALL_AIR_DRAG;
    const horizFactor = (1 - Math.exp(-k * preferredT)) / k;
    const rawHoriz = (safeDist / Math.max(0.45, horizFactor)) * THREE.MathUtils.clamp(powerScale, 0.86, 1.06);
    const horizSpeed = THREE.MathUtils.clamp(rawHoriz, MIN_LOB_HORIZ_SPEED, MAX_LOB_HORIZ_SPEED);

    // Recompute exact flight time if clamped so the landing distance still tracks the target
    let flightTime = preferredT;
    if (Math.abs(horizSpeed - rawHoriz) > 0.2) {
      const ratio = THREE.MathUtils.clamp(1 - (safeDist * k) / Math.max(1, horizSpeed), 0.18, 0.94);
      flightTime = THREE.MathUtils.clamp(-Math.log(ratio) / k, 0.72, 1.68);
    }

    const dragVertComp = 1 + 0.09 * k * flightTime;
    const rawVy = ((targetY - releaseY + 0.5 * GRAVITY_MAG * flightTime * flightTime) / flightTime) * dragVertComp;
    const loftVy = THREE.MathUtils.clamp(rawVy, 5.4, 12.2);

    return {
      velocity: new THREE.Vector3(rx * horizSpeed, loftVy, rz * horizSpeed),
      flightTime,
    };
  }

  public static evaluatePassLane(
    fromPos: THREE.Vector3,
    toPos: THREE.Vector3,
    opponents: StickmanPlayer[],
    corridorHalfWidth = 1.18
  ): { blocked: boolean; blockerDist: number; blockerCount: number; nearestBlockerLat: number } {
    const segX = toPos.x - fromPos.x;
    const segZ = toPos.z - fromPos.z;
    const segLenSq = segX * segX + segZ * segZ;
    if (segLenSq < 1.0) {
      return { blocked: false, blockerDist: Infinity, blockerCount: 0, nearestBlockerLat: 0 };
    }
    const segLen = Math.sqrt(segLenSq);
    const dirX = segX / segLen;
    const dirZ = segZ / segLen;
    const perpX = -dirZ;
    const perpZ = dirX;

    let blocked = false;
    let nearestBlocker = Infinity;
    let blockerCount = 0;
    let nearestBlockerLat = 0;

    for (const opp of opponents) {
      if (opp.hasRedCard) continue;
      const relX = opp.position.x - fromPos.x;
      const relZ = opp.position.z - fromPos.z;
      const t = (relX * segX + relZ * segZ) / segLenSq;
      if (t <= 0.1 || t >= 0.92) continue;
      const lat = relX * perpX + relZ * perpZ;
      const perpDist = Math.abs(lat);
      const effectiveWidth = corridorHalfWidth + t * 0.32;
      if (perpDist <= effectiveWidth) {
        blocked = true;
        blockerCount += 1;
        const alongDist = t * segLen;
        if (alongDist < nearestBlocker) {
          nearestBlocker = alongDist;
          nearestBlockerLat = lat;
        }
      }
    }

    return { blocked, blockerDist: nearestBlocker, blockerCount, nearestBlockerLat };
  }

  /**
   * Computes immediate defensive pressure on the passer (0 = completely free, 1 = tackler at feet).
   */
  public static computePasserPressure(passer: StickmanPlayer, opponents: StickmanPlayer[]): number {
    let pressure = 0;
    for (const opp of opponents) {
      if (opp.hasRedCard) continue;
      const d = Math.hypot(opp.position.x - passer.position.x, opp.position.z - passer.position.z);
      if (d < 2.65) {
        pressure = Math.max(pressure, 1 - d / 2.65);
      }
    }
    return THREE.MathUtils.clamp(pressure, 0, 1);
  }

  /**
   * Predictable, Input-Faithful Receiver Search:
   * - Tier 1: Strictly searches primary directional cone (±38°, widened to ±44° near touchline).
   * - Tier 2: Only if Tier 1 has zero teammates, searches secondary fallback cone (±50°).
   * - Hard rejects any teammate outside ±50° (NEVER passes backward when aiming forward!).
   * - Prioritizes stick angle alignment first (0.54), sharp Gaussian charge-distance fit second (0.34),
   *   and lane safety/openness as intelligent tie-breakers when two teammates share a similar angle.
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
    // Calibrated power-to-distance curve: tap (0.12) -> ~7.5m, medium (0.50) -> ~17.0m, full (1.0) -> ~30.5m
    const desiredDist = THREE.MathUtils.lerp(4.6, 30.5, Math.pow(clampedPower, 1.06));
    const distTolerance = THREE.MathUtils.lerp(4.8, 8.6, clampedPower);
    const nearTouchline = Math.abs(passer.position.x) > PITCH_HALF_W - 4.2;
    const primaryMinCos = nearTouchline ? Math.cos(THREE.MathUtils.degToRad(44)) : COS_38_DEG;
    const fallbackMinCos = COS_50_DEG;

    const scoreCandidate = (mate: StickmanPlayer, dot: number, dist: number, coneMinCos: number): number => {
      const rawAlign = THREE.MathUtils.clamp((dot - coneMinCos) / Math.max(0.05, 1 - coneMinCos), 0, 1);
      const angleAlign = Math.pow(rawAlign, 1.38);

      // Sharp Gaussian match to user's charge power so nearby vs distant teammates in same lane separate cleanly
      const distNorm = (dist - desiredDist) / distTolerance;
      const powerDistMatch = Math.exp(-distNorm * distNorm);

      // Only lightly penalize GK if user is aiming directly at them (e.g. intentional backpass)
      const gkPenalty = mate.role === 'GK' ? (dot > 0.92 ? -0.14 : -0.34) : 0;

      let nearestOppDist = 12.0;
      for (const opp of opponents) {
        if (opp.hasRedCard) continue;
        const dOpp = Math.hypot(opp.position.x - mate.position.x, opp.position.z - mate.position.z);
        if (dOpp < nearestOppDist) nearestOppDist = dOpp;
      }
      const openness = THREE.MathUtils.clamp((nearestOppDist - 1.5) / 5.5, 0, 1);
      const tightlyMarkedPenalty = nearestOppDist < 1.85 ? -0.16 : 0;

      const lane =
        opponents.length > 0
          ? this.evaluatePassLane(passer.position, mate.position, opponents, 1.12)
          : { blocked: false, blockerDist: Infinity, blockerCount: 0, nearestBlockerLat: 0 };
      const lanePenalty = lane.blocked ? -(0.18 + Math.min(2, lane.blockerCount) * 0.06) : 0;

      const mateSpeed = Math.hypot(mate.velocity.x, mate.velocity.z);
      const runningIntoSpaceBonus = mateSpeed > 2.2 && nearestOppDist > 2.5 ? 0.06 : 0;

      return (
        angleAlign * 0.54 +
        powerDistMatch * 0.34 +
        openness * 0.16 +
        runningIntoSpaceBonus +
        tightlyMarkedPenalty +
        lanePenalty +
        gkPenalty
      );
    };

    let bestPrimary: StickmanPlayer | null = null;
    let bestPrimaryScore = -Infinity;
    let bestFallback: StickmanPlayer | null = null;
    let bestFallbackScore = -Infinity;

    for (const mate of teammates) {
      if (mate === passer || mate.hasRedCard) continue;
      const dx = mate.position.x - passer.position.x;
      const dz = mate.position.z - passer.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 2.0 || dist > 44.0) continue;

      const dot = (dx * nx + dz * nz) / dist;
      if (dot < fallbackMinCos) continue; // Hard reject outside ±50°

      if (dot >= primaryMinCos) {
        const s = scoreCandidate(mate, dot, dist, primaryMinCos);
        if (s > bestPrimaryScore) {
          bestPrimaryScore = s;
          bestPrimary = mate;
        }
      } else {
        const s = scoreCandidate(mate, dot, dist, fallbackMinCos);
        if (s > bestFallbackScore) {
          bestFallbackScore = s;
          bestFallback = mate;
        }
      }
    }

    return bestPrimary ?? bestFallback;
  }

  /**
   * Realistic skill-, pressure-, distance-, body-orientation-, and weak-foot-dependent angular accuracy.
   */
  private static computeStatAngularSpreadRad(
    passer: StickmanPlayer,
    targetDirX: number,
    targetDirZ: number,
    passDist = 12.0,
    opponents: StickmanPlayer[] = [],
    weakFootAngleRad = 0
  ): number {
    const passQuality = THREE.MathUtils.clamp((passer.attributes.passing - 0.58) / 0.38, 0, 1);
    const balanceQuality = THREE.MathUtils.clamp((passer.impactStats.balance - 55) / 44, 0, 1);

    const speed = Math.hypot(passer.velocity.x, passer.velocity.z);
    const sprintStress = THREE.MathUtils.clamp((speed - 5.2) / 3.0, 0, 1);
    const fwdX = Math.sin(passer.facingYaw);
    const fwdZ = Math.cos(passer.facingYaw);
    const bodyAlign = THREE.MathUtils.clamp(fwdX * targetDirX + fwdZ * targetDirZ, -1, 1);
    const offBalanceFactor = THREE.MathUtils.clamp((1 - bodyAlign) * 0.55 + sprintStress * 0.42, 0, 1);

    const pressure = this.computePasserPressure(passer, opponents);
    const distStress = THREE.MathUtils.clamp((passDist - 12) / 28, 0, 1);
    const skillErr = Math.max(0.05, 1 - (passQuality * 0.78 + balanceQuality * 0.22));
    const maxDeg = THREE.MathUtils.clamp(
      skillErr * 1.45 + offBalanceFactor * 1.4 + pressure * 1.75 + distStress * 0.8,
      0.14,
      4.4
    );
    const baseSpread = (Math.random() * 2 - 1) * THREE.MathUtils.degToRad(maxDeg);
    return baseSpread + weakFootAngleRad * 0.65;
  }

  private static rotateXZ(x: number, z: number, rad: number): { x: number; z: number } {
    if (Math.abs(rad) < 0.0001) return { x, z };
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    return { x: x * c - z * s, z: x * s + z * c };
  }

  /**
   * Subtle ground lane-threading offset: if a single defender clips the edge of the ground passing lane,
   * bends the target point 0.55–0.95m to the open side so the ball threads past their boot cleanly.
   */
  private static applySubtleLaneThread(
    ballPos: THREE.Vector3,
    targetX: number,
    targetZ: number,
    opponents: StickmanPlayer[],
    clampX: number,
    clampZ: number
  ): { x: number; z: number; lane: ReturnType<typeof PassingSystem.evaluatePassLane> } {
    _tmpTarget.set(targetX, 0.22, targetZ);
    const lane =
      opponents.length > 0
        ? this.evaluatePassLane(ballPos, _tmpTarget, opponents, 1.12)
        : { blocked: false, blockerDist: Infinity, blockerCount: 0, nearestBlockerLat: 0 };

    if (!lane.blocked || lane.blockerCount > 2) {
      return { x: targetX, z: targetZ, lane };
    }

    const segX = targetX - ballPos.x;
    const segZ = targetZ - ballPos.z;
    const segLen = Math.hypot(segX, segZ);
    if (segLen < 4.0) return { x: targetX, z: targetZ, lane };

    const perpX = -segZ / segLen;
    const perpZ = segX / segLen;
    const shiftSide = lane.nearestBlockerLat >= 0 ? -1 : 1;
    const shiftMag = THREE.MathUtils.clamp(1.35 - Math.abs(lane.nearestBlockerLat) * 0.45, 0.55, 0.98);
    const nx = THREE.MathUtils.clamp(targetX + perpX * shiftSide * shiftMag, -clampX, clampX);
    const nz = THREE.MathUtils.clamp(targetZ + perpZ * shiftSide * shiftMag, -clampZ, clampZ);
    return { x: nx, z: nz, lane };
  }

  /**
   * Direct Tap-to-Pass with exact physics calibration & smart auto-lob when ground lane is blocked.
   */
  public static computeDirectTapPass(
    passer: StickmanPlayer,
    ballPos: THREE.Vector3,
    targetTeammate: StickmanPlayer,
    powerScale = 1.0,
    opponents: StickmanPlayer[] = [],
    weakFootAngleRad = 0
  ): PinpointPassSolution {
    const rawDist = Math.hypot(targetTeammate.position.x - ballPos.x, targetTeammate.position.z - ballPos.z);
    const desiredArrive = THREE.MathUtils.clamp(4.0 + rawDist * 0.1, 4.0, 6.4);
    const estGround = this.solveGroundLaunch(rawDist, desiredArrive, MIN_SHORT_PASS_SPEED, MAX_DRIVEN_PASS_SPEED);
    const mateSpd = Math.hypot(targetTeammate.velocity.x, targetTeammate.velocity.z);
    const leadMult = mateSpd > 1.8 ? 0.58 : 0.34;

    const clampX = PITCH_HALF_W - 1.2;
    const clampZ = PITCH_HALF_L - 1.2;
    let targetX = THREE.MathUtils.clamp(
      targetTeammate.position.x + targetTeammate.velocity.x * estGround.flightTime * leadMult,
      -clampX,
      clampX
    );
    let targetZ = THREE.MathUtils.clamp(
      targetTeammate.position.z + targetTeammate.velocity.z * estGround.flightTime * leadMult,
      -clampZ,
      clampZ
    );

    const threaded = this.applySubtleLaneThread(ballPos, targetX, targetZ, opponents, clampX, clampZ);
    const shouldAutoLob =
      (threaded.lane.blocked && rawDist >= 8.5 && threaded.lane.blockerDist > 2.2) ||
      (rawDist >= 24.0 && threaded.lane.blockerCount > 0);

    if (!shouldAutoLob && threaded.lane.blocked) {
      targetX = threaded.x;
      targetZ = threaded.z;
    }

    const dx = targetX - ballPos.x;
    const dz = targetZ - ballPos.z;
    const dist = Math.hypot(dx, dz) || 1;
    const baseRx = dx / dist;
    const baseRz = dz / dist;

    const spreadRad =
      this.computeStatAngularSpreadRad(passer, baseRx, baseRz, dist, opponents, weakFootAngleRad) * 0.42;
    const { x: rx, z: rz } = this.rotateXZ(baseRx, baseRz, spreadRad);

    if (shouldAutoLob) {
      const lob = this.solveLobLaunch(rx, rz, dist, ballPos.y, 0.45, powerScale);
      return {
        receiver: targetTeammate,
        direction: new THREE.Vector3(rx, 0, rz),
        velocity: lob.velocity,
        targetPoint: new THREE.Vector3(targetX, 0.22, targetZ),
        isLobAuto: true,
        behaviour: 'lofted_pass',
        flightTime: lob.flightTime,
      };
    }

    const solved = this.solveGroundLaunch(dist, desiredArrive, MIN_SHORT_PASS_SPEED, MAX_DRIVEN_PASS_SPEED);
    const finalSpeed = THREE.MathUtils.clamp(solved.launchSpeed * powerScale, MIN_SHORT_PASS_SPEED, MAX_DRIVEN_PASS_SPEED);
    const pressure = this.computePasserPressure(passer, opponents);
    const behaviour: PassBehaviour =
      pressure > 0.45
        ? 'pressured_pass'
        : mateSpd > 2.2
          ? 'lead_ground'
          : dist >= 14.5
            ? 'long_ground'
            : 'short_ground';

    return {
      receiver: targetTeammate,
      direction: new THREE.Vector3(rx, 0, rz),
      velocity: new THREE.Vector3(rx * finalSpeed, 0.03, rz * finalSpeed),
      targetPoint: new THREE.Vector3(targetX, 0.22, targetZ),
      isLobAuto: false,
      behaviour,
      flightTime: solved.flightTime,
    };
  }

  /**
   * Direct Tap-Through on Open Grass: calibrated turf-weighted lead pass into tapped space.
   */
  public static computeTapThroughBall(
    passer: StickmanPlayer,
    ballPos: THREE.Vector3,
    tapWorldPos: THREE.Vector3,
    teammates: StickmanPlayer[],
    homeAttacksNorth: boolean,
    powerScale = 1.0,
    opponents: StickmanPlayer[] = [],
    weakFootAngleRad = 0
  ): PinpointPassSolution {
    const clampX = PITCH_HALF_W - 1.2;
    const clampZ = PITCH_HALF_L - 1.4;
    const targetX = THREE.MathUtils.clamp(tapWorldPos.x, -clampX, clampX);
    const targetZ = THREE.MathUtils.clamp(tapWorldPos.z, -clampZ, clampZ);

    const dx = targetX - ballPos.x;
    const dz = targetZ - ballPos.z;
    const dist = Math.hypot(dx, dz) || 1;
    const baseRx = dx / dist;
    const baseRz = dz / dist;

    const attackSign = passer.team === 'home' ? (homeAttacksNorth ? -1 : 1) : homeAttacksNorth ? 1 : -1;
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

    const spreadRad =
      this.computeStatAngularSpreadRad(passer, baseRx, baseRz, dist, opponents, weakFootAngleRad) * 0.46;
    const { x: rx, z: rz } = this.rotateXZ(baseRx, baseRz, spreadRad);

    _tmpTarget.set(targetX, 0.22, targetZ);
    const lane =
      opponents.length > 0
        ? this.evaluatePassLane(ballPos, _tmpTarget, opponents, 1.15)
        : { blocked: false, blockerDist: Infinity, blockerCount: 0, nearestBlockerLat: 0 };

    if (lane.blocked && dist >= 9.0 && lane.blockerDist > 2.0) {
      const lob = this.solveLobLaunch(rx, rz, dist, ballPos.y, 0.45, powerScale);
      return {
        receiver: bestRunner,
        direction: new THREE.Vector3(rx, 0, rz),
        velocity: lob.velocity,
        targetPoint: new THREE.Vector3(targetX, 0.22, targetZ),
        isLobAuto: true,
        behaviour: 'lob_through',
        flightTime: lob.flightTime,
      };
    }

    const desiredArrive = THREE.MathUtils.clamp(3.6 + dist * 0.08, 3.6, 5.4);
    const solved = this.solveGroundLaunch(dist, desiredArrive, MIN_SHORT_PASS_SPEED + 0.4, MAX_DRIVEN_PASS_SPEED);
    const finalSpeed = THREE.MathUtils.clamp(solved.launchSpeed * powerScale, MIN_SHORT_PASS_SPEED + 0.4, MAX_DRIVEN_PASS_SPEED);

    return {
      receiver: bestRunner,
      direction: new THREE.Vector3(rx, 0, rz),
      velocity: new THREE.Vector3(rx * finalSpeed, 0.03, rz * finalSpeed),
      targetPoint: new THREE.Vector3(targetX, 0.22, targetZ),
      isLobAuto: false,
      behaviour: 'through_ground',
      flightTime: solved.flightTime,
    };
  }

  /**
   * Main User Button Pass Solver (Short Ground, Long Driven Ground, Moving Lead, Lofted Lob, Pressured Pass):
   * - Separately calibrates short vs. long passes so short passes NEVER overshoot and long switches carry crisp pace.
   * - Strictly keeps ground passes flat on the grass (vy = 0.03) even at full power slider.
   * - Respects passer velocity, body orientation, weak foot, and defender pressure.
   */
  public static computePinpointPass(
    passer: StickmanPlayer,
    ballPos: THREE.Vector3,
    stickDir: THREE.Vector3,
    teammates: StickmanPlayer[],
    power: number,
    kind: PassKind,
    powerScale = 1.0,
    opponents: StickmanPlayer[] = [],
    weakFootAngleRad = 0
  ): PinpointPassSolution {
    const clampedPower = THREE.MathUtils.clamp(power, 0.12, 1.0);
    const explicitLob = kind === 'lob';
    const isOneTwo = kind === 'one_two';
    const receiver = this.findStickLockedReceiver(passer, stickDir, teammates, clampedPower, opponents);
    const passQuality = THREE.MathUtils.clamp((passer.attributes.passing - 0.58) / 0.38, 0, 1);
    const pressure = this.computePasserPressure(passer, opponents);
    const pressureSpeedMod = 1 - pressure * 0.08 * (1 - passQuality * 0.65);
    const clampX = PITCH_HALF_W - 1.2;
    const clampZ = PITCH_HALF_L - 1.2;

    if (receiver) {
      const rawDist = Math.hypot(receiver.position.x - ballPos.x, receiver.position.z - ballPos.z);
      const mateSpd = Math.hypot(receiver.velocity.x, receiver.velocity.z);
      const isShortPass = !explicitLob && rawDist < 12.0 && clampedPower < 0.62;
      const isLongDriven = !explicitLob && (rawDist >= 14.5 || clampedPower >= 0.68);
      const isLeadPass = !explicitLob && mateSpd >= 2.2;

      // Calibrate arrival speed separately for short vs medium vs long driven passes
      let desiredArriveSpeed: number;
      if (isShortPass) {
        // Short pass: gentle, controllable arrival (3.2–4.8 m/s) so it NEVER rockets past a nearby teammate
        const shortT = THREE.MathUtils.clamp((clampedPower - 0.12) / 0.5, 0, 1);
        desiredArriveSpeed = THREE.MathUtils.lerp(3.2, 4.8, shortT);
      } else if (isLongDriven) {
        // Long driven ground pass / cross-field switch: crisp arrival (5.4–7.4 m/s) that beats interceptors
        const longT = THREE.MathUtils.clamp((clampedPower - 0.45) / 0.55, 0, 1);
        desiredArriveSpeed = THREE.MathUtils.lerp(5.4, 7.4, longT);
      } else {
        // Medium pass: crisp everyday tempo (4.2–5.8 m/s)
        desiredArriveSpeed = THREE.MathUtils.lerp(4.2, 5.8, clampedPower);
      }

      const maxGroundSpd = isShortPass ? MAX_SHORT_PASS_SPEED : MAX_DRIVEN_PASS_SPEED;
      const estGround = this.solveGroundLaunch(rawDist, desiredArriveSpeed, MIN_SHORT_PASS_SPEED, maxGroundSpd);
      const estFlight = explicitLob
        ? THREE.MathUtils.clamp(0.68 + rawDist * 0.036, 0.78, 1.58)
        : estGround.flightTime;

      // Distinct receiver lead: stationary mates get feet pass; moving mates get stride lead!
      const leadMult = isOneTwo
        ? 0.68
        : explicitLob
          ? 0.62
          : isLeadPass
            ? 0.66
            : mateSpd > 0.9
              ? 0.44
              : 0.18;

      let targetX = THREE.MathUtils.clamp(
        receiver.position.x + receiver.velocity.x * estFlight * leadMult,
        -clampX,
        clampX
      );
      let targetZ = THREE.MathUtils.clamp(
        receiver.position.z + receiver.velocity.z * estFlight * leadMult,
        -clampZ,
        clampZ
      );

      if (!explicitLob) {
        const threaded = this.applySubtleLaneThread(ballPos, targetX, targetZ, opponents, clampX, clampZ);
        if (threaded.lane.blocked) {
          targetX = threaded.x;
          targetZ = threaded.z;
        }
      }

      const dx = targetX - ballPos.x;
      const dz = targetZ - ballPos.z;
      const dist = Math.hypot(dx, dz) || 1;
      const baseRx = dx / dist;
      const baseRz = dz / dist;

      // Body orientation adjustment: off-balance/back-to-target passes lose slight pace
      const fwdX = Math.sin(passer.facingYaw);
      const fwdZ = Math.cos(passer.facingYaw);
      const bodyAlign = THREE.MathUtils.clamp(fwdX * baseRx + fwdZ * baseRz, -1, 1);
      const orientMod = bodyAlign < 0 ? 1 + bodyAlign * 0.06 : 1.0;

      const spreadRad = this.computeStatAngularSpreadRad(
        passer,
        baseRx,
        baseRz,
        dist,
        opponents,
        weakFootAngleRad
      );
      const { x: rx, z: rz } = this.rotateXZ(baseRx, baseRz, spreadRad);

      if (explicitLob) {
        const lobFlightBias = THREE.MathUtils.lerp(0.94, 1.08, clampedPower);
        const lob = this.solveLobLaunch(rx, rz, dist, ballPos.y, 0.42, powerScale * pressureSpeedMod * orientMod, lobFlightBias);
        return {
          receiver,
          direction: new THREE.Vector3(rx, 0, rz),
          velocity: lob.velocity,
          targetPoint: new THREE.Vector3(targetX, 0.22, targetZ),
          isLobAuto: false,
          behaviour: 'lofted_pass',
          flightTime: lob.flightTime,
        };
      }

      // Re-solve exact launch speed for the final lead target distance
      const solved = this.solveGroundLaunch(dist, desiredArriveSpeed, MIN_SHORT_PASS_SPEED, maxGroundSpd);
      // Respect user power bar for extra zip on full-slider driven passes without breaking short pass calibration
      let finalSpeed = solved.launchSpeed * powerScale * pressureSpeedMod * orientMod;
      if (clampedPower >= 0.85) {
        const fullSliderFloor = THREE.MathUtils.lerp(13.6, MAX_DRIVEN_PASS_SPEED, (clampedPower - 0.85) / 0.15);
        finalSpeed = Math.max(finalSpeed, fullSliderFloor * powerScale * pressureSpeedMod);
      }
      finalSpeed = THREE.MathUtils.clamp(finalSpeed, MIN_SHORT_PASS_SPEED, maxGroundSpd);

      const behaviour: PassBehaviour =
        pressure > 0.45
          ? 'pressured_pass'
          : isLeadPass
            ? 'lead_ground'
            : isLongDriven
              ? 'long_ground'
              : 'short_ground';

      // Ground pass ALWAYS stays strictly flat on the grass (zero rising bounce even at full slider!)
      return {
        receiver,
        direction: new THREE.Vector3(rx, 0, rz),
        velocity: new THREE.Vector3(rx * finalSpeed, 0.03, rz * finalSpeed),
        targetPoint: new THREE.Vector3(targetX, 0.22, targetZ),
        isLobAuto: false,
        behaviour,
        flightTime: solved.flightTime,
      };
    }

    // No teammate inside user's directional cone -> pass faithfully along user's exact stick direction
    // with physics-calibrated distance matching charge duration!
    const len = Math.hypot(stickDir.x, stickDir.z) || 1;
    const baseRx = stickDir.x / len;
    const baseRz = stickDir.z / len;
    const desiredFreeDist = THREE.MathUtils.lerp(7.5, 29.0, Math.pow(clampedPower, 1.05));
    const spreadRad = this.computeStatAngularSpreadRad(
      passer,
      baseRx,
      baseRz,
      desiredFreeDist,
      opponents,
      weakFootAngleRad
    );
    const { x: rx, z: rz } = this.rotateXZ(baseRx, baseRz, spreadRad);
    const freeTargetX = THREE.MathUtils.clamp(ballPos.x + rx * desiredFreeDist, -clampX, clampX);
    const freeTargetZ = THREE.MathUtils.clamp(ballPos.z + rz * desiredFreeDist, -clampZ, clampZ);

    if (explicitLob) {
      const lob = this.solveLobLaunch(rx, rz, desiredFreeDist, ballPos.y, 0.42, powerScale * pressureSpeedMod);
      return {
        receiver: null,
        direction: new THREE.Vector3(rx, 0, rz),
        velocity: lob.velocity,
        targetPoint: new THREE.Vector3(freeTargetX, 0.22, freeTargetZ),
        isLobAuto: false,
        behaviour: 'lofted_pass',
        flightTime: lob.flightTime,
      };
    }

    const desiredArriveFree = THREE.MathUtils.lerp(3.2, 6.2, clampedPower);
    const solvedFree = this.solveGroundLaunch(desiredFreeDist, desiredArriveFree, MIN_SHORT_PASS_SPEED, MAX_DRIVEN_PASS_SPEED);
    const speed = THREE.MathUtils.clamp(
      solvedFree.launchSpeed * powerScale * pressureSpeedMod,
      MIN_SHORT_PASS_SPEED,
      MAX_DRIVEN_PASS_SPEED
    );
    return {
      receiver: null,
      direction: new THREE.Vector3(rx, 0, rz),
      velocity: new THREE.Vector3(rx * speed, 0.03, rz * speed),
      targetPoint: new THREE.Vector3(freeTargetX, 0.22, freeTargetZ),
      isLobAuto: false,
      behaviour: pressure > 0.45 ? 'pressured_pass' : desiredFreeDist >= 15 ? 'long_ground' : 'short_ground',
      flightTime: solvedFree.flightTime,
    };
  }

  /**
   * Dynamic Velocity-, Space-, Offside- & GK-Aware Through Ball:
   * - Strict ±46° directional cone around user input (respects diagonal/wide through balls cleanly)
   * - Leads dynamically into open space ahead of the runner's stride
   * - Prevents central through balls from overrunning straight into the opposing GK's hands
   * - Uses exact Ball.ts physics solvers for both flat turf through balls and lobbed through balls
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
    opponents: StickmanPlayer[] = [],
    weakFootAngleRad = 0
  ): PinpointPassSolution {
    const clampedPower = THREE.MathUtils.clamp(power, 0.16, 1.0);
    const explicitLob = kind === 'lob';
    const attackSignZ = passer.team === 'home' ? (homeAttacksNorth ? -1 : 1) : homeAttacksNorth ? 1 : -1;
    const oppGoalZ = attackSignZ * PITCH_HALF_L;
    const pressure = this.computePasserPressure(passer, opponents);
    const passQuality = THREE.MathUtils.clamp((passer.attributes.passing - 0.58) / 0.38, 0, 1);
    const pressureSpeedMod = 1 - pressure * 0.08 * (1 - passQuality * 0.65);

    const clampX = PITCH_HALF_W - 1.4;
    const clampZ = PITCH_HALF_L - 1.8;

    const stickLen = Math.hypot(stickDir.x, stickDir.z);
    const snx = stickLen > 0.05 ? stickDir.x / stickLen : Math.sin(passer.facingYaw);
    const snz = stickLen > 0.05 ? stickDir.z / stickLen : Math.cos(passer.facingYaw);

    // Opponent 2nd-last defender offside line Z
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

    const desiredRunnerDist = THREE.MathUtils.lerp(7.5, 25.0, Math.pow(clampedPower, 1.04));
    const distTol = THREE.MathUtils.lerp(6.5, 10.5, clampedPower);

    let receiver: StickmanPlayer | null = null;
    let bestRunnerScore = -Infinity;
    for (const mate of teammates) {
      if (mate === passer || mate.role === 'GK' || mate.hasRedCard) continue;
      const dx = mate.position.x - passer.position.x;
      const dz = mate.position.z - passer.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 2.2 || dist > 38.0) continue;

      const dot = (dx * snx + dz * snz) / dist;
      if (dot < COS_46_DEG) continue;

      const angleAlign = Math.pow(THREE.MathUtils.clamp((dot - COS_46_DEG) / (1 - COS_46_DEG), 0, 1), 1.25);
      const isOffsideNow =
        (mate.position.z - offsideLineZ) * attackSignZ > 0.45 && (mate.position.z - ballPos.z) * attackSignZ > 0.2;
      const offsidePenalty = isOffsideNow ? -0.95 : 0;
      const mateSpd = Math.hypot(mate.velocity.x, mate.velocity.z);
      const runIntent = mateSpd > 1.2 ? (mate.velocity.x * snx + mate.velocity.z * snz) / mateSpd : 0;
      const roleBoost = mate.role === 'FWD' ? 0.28 : mate.role === 'CAM' ? 0.2 : mate.role === 'MID' ? 0.12 : 0;
      const dNorm = (dist - desiredRunnerDist) / distTol;
      const distFit = Math.exp(-dNorm * dNorm);

      const score = angleAlign * 0.5 + distFit * 0.24 + Math.max(-0.2, runIntent) * 0.26 + roleBoost + offsidePenalty;
      if (score > bestRunnerScore) {
        bestRunnerScore = score;
        receiver = mate;
      }
    }

    if (receiver) {
      const mateSpd = Math.hypot(receiver.velocity.x, receiver.velocity.z);
      const rawDistToMate = Math.hypot(receiver.position.x - ballPos.x, receiver.position.z - ballPos.z);
      const estGround = this.solveGroundLaunch(rawDistToMate + 4.0, 4.2, MIN_SHORT_PASS_SPEED + 0.5, MAX_DRIVEN_PASS_SPEED);
      const estTravelTime = explicitLob
        ? THREE.MathUtils.clamp(0.75 + (rawDistToMate + 4.0) * 0.036, 0.82, 1.55)
        : THREE.MathUtils.clamp(estGround.flightTime, 0.42, 1.65);

      let leadDirX: number;
      let leadDirZ: number;
      if (mateSpd > 1.5) {
        leadDirX = (receiver.velocity.x / mateSpd) * 0.68 + snx * 0.32;
        leadDirZ = (receiver.velocity.z / mateSpd) * 0.68 + snz * 0.32;
      } else {
        leadDirX = snx;
        leadDirZ = snz;
      }
      const leadLen = Math.hypot(leadDirX, leadDirZ) || 1;
      leadDirX /= leadLen;
      leadDirZ /= leadLen;

      // Dynamic space-leading distance calibrated to runner speed + power hold
      const dynamicLead = THREE.MathUtils.clamp(
        mateSpd * estTravelTime * 0.78 + THREE.MathUtils.lerp(2.6, 7.6, clampedPower),
        2.8,
        10.4
      );

      let targetX = THREE.MathUtils.clamp(receiver.position.x + leadDirX * dynamicLead, -clampX, clampX);
      let targetZ = THREE.MathUtils.clamp(receiver.position.z + leadDirZ * dynamicLead, -clampZ, clampZ);

      // GK Exclusion Buffer: keep central through balls >= 7.2m outside opponent goal line
      // unless the runner is already inside that zone, so through balls don't roll into GK's arms!
      if (Math.abs(targetX) < 9.5) {
        const distTargetToOppGoal = (oppGoalZ - targetZ) * attackSignZ;
        const distRunnerToOppGoal = (oppGoalZ - receiver.position.z) * attackSignZ;
        const minSafeGoalDist = Math.min(7.2, Math.max(3.8, distRunnerToOppGoal - 1.2));
        if (distTargetToOppGoal < minSafeGoalDist) {
          targetZ = oppGoalZ - attackSignZ * minSafeGoalDist;
        }
      }

      // Defender sightline avoidance for flat ground through balls
      if (!explicitLob && opponents.length > 0) {
        const threaded = this.applySubtleLaneThread(ballPos, targetX, targetZ, opponents, clampX, clampZ);
        if (threaded.lane.blocked) {
          targetX = threaded.x;
          targetZ = threaded.z;
        }
      }

      const dx = targetX - ballPos.x;
      const dz = targetZ - ballPos.z;
      const dist = Math.hypot(dx, dz) || 1;
      const baseRx = dx / dist;
      const baseRz = dz / dist;

      const spreadRad =
        this.computeStatAngularSpreadRad(passer, baseRx, baseRz, dist, opponents, weakFootAngleRad) * 0.68;
      const { x: rx, z: rz } = this.rotateXZ(baseRx, baseRz, spreadRad);

      if (explicitLob) {
        const lob = this.solveLobLaunch(rx, rz, dist, ballPos.y, 0.45, powerScale * pressureSpeedMod);
        return {
          receiver,
          direction: new THREE.Vector3(rx, 0, rz),
          velocity: lob.velocity,
          targetPoint: new THREE.Vector3(targetX, 0.22, targetZ),
          isLobAuto: false,
          behaviour: 'lob_through',
          flightTime: lob.flightTime,
        };
      }

      // Arrive softly enough (3.4–5.0 m/s) for the sprinting striker to glide straight onto it in stride
      const desiredArrive = THREE.MathUtils.lerp(3.4, 5.2, clampedPower);
      const solved = this.solveGroundLaunch(dist, desiredArrive, MIN_SHORT_PASS_SPEED + 0.5, MAX_DRIVEN_PASS_SPEED);
      let finalSpeed = solved.launchSpeed * powerScale * pressureSpeedMod;
      if (clampedPower >= 0.88) {
        finalSpeed = Math.max(finalSpeed, THREE.MathUtils.lerp(13.8, MAX_DRIVEN_PASS_SPEED, (clampedPower - 0.88) / 0.12));
      }
      finalSpeed = THREE.MathUtils.clamp(finalSpeed, MIN_SHORT_PASS_SPEED + 0.5, MAX_DRIVEN_PASS_SPEED);

      // Ground through ball ALWAYS stays flat along the turf (never rises on high power!)
      return {
        receiver,
        direction: new THREE.Vector3(rx, 0, rz),
        velocity: new THREE.Vector3(rx * finalSpeed, 0.03, rz * finalSpeed),
        targetPoint: new THREE.Vector3(targetX, 0.22, targetZ),
        isLobAuto: false,
        behaviour: 'through_ground',
        flightTime: solved.flightTime,
      };
    }

    // No runner in cone -> play calibrated through ball strictly along user's stick direction into space
    const desiredFreeDist = THREE.MathUtils.lerp(10.0, 27.5, Math.pow(clampedPower, 1.04));
    const spreadRad = this.computeStatAngularSpreadRad(
      passer,
      snx,
      snz,
      desiredFreeDist,
      opponents,
      weakFootAngleRad
    );
    const { x: rx, z: rz } = this.rotateXZ(snx, snz, spreadRad);
    const freeTargetX = THREE.MathUtils.clamp(ballPos.x + rx * desiredFreeDist, -clampX, clampX);
    const freeTargetZ = THREE.MathUtils.clamp(ballPos.z + rz * desiredFreeDist, -clampZ, clampZ);

    if (explicitLob) {
      const lob = this.solveLobLaunch(rx, rz, desiredFreeDist, ballPos.y, 0.45, powerScale * pressureSpeedMod);
      return {
        receiver: null,
        direction: new THREE.Vector3(rx, 0, rz),
        velocity: lob.velocity,
        targetPoint: new THREE.Vector3(freeTargetX, 0.22, freeTargetZ),
        isLobAuto: false,
        behaviour: 'lob_through',
        flightTime: lob.flightTime,
      };
    }

    const solvedFree = this.solveGroundLaunch(
      desiredFreeDist,
      THREE.MathUtils.lerp(3.4, 5.2, clampedPower),
      MIN_SHORT_PASS_SPEED + 0.5,
      MAX_DRIVEN_PASS_SPEED
    );
    const speed = THREE.MathUtils.clamp(
      solvedFree.launchSpeed * powerScale * pressureSpeedMod,
      MIN_SHORT_PASS_SPEED + 0.5,
      MAX_DRIVEN_PASS_SPEED
    );
    return {
      receiver: null,
      direction: new THREE.Vector3(rx, 0, rz),
      velocity: new THREE.Vector3(rx * speed, 0.03, rz * speed),
      targetPoint: new THREE.Vector3(freeTargetX, 0.22, freeTargetZ),
      isLobAuto: false,
      behaviour: 'through_ground',
      flightTime: solvedFree.flightTime,
    };
  }

  /**
   * Calibrated AI Pass Solver:
   * Gives AI teams the exact same Ball.ts-matched ground, long switch, lead, through, and lob physics
   * as user passes (eliminating under-powered switches and overshot short passes).
   */
  public static computeAIPass(
    passer: StickmanPlayer,
    ballPos: THREE.Vector3,
    targetMate: StickmanPlayer,
    mode: 'short' | 'long' | 'through' | 'lob',
    opponents: StickmanPlayer[],
    homeAttacksNorth: boolean,
    extraAngleErrorRad = 0
  ): PinpointPassSolution {
    const clampX = PITCH_HALF_W - 1.4;
    const clampZ = PITCH_HALF_L - 1.8;
    const attackSignZ = passer.team === 'home' ? (homeAttacksNorth ? -1 : 1) : homeAttacksNorth ? 1 : -1;
    const oppGoalZ = attackSignZ * PITCH_HALF_L;

    const rawDist = Math.hypot(targetMate.position.x - ballPos.x, targetMate.position.z - ballPos.z);
    const mateSpd = Math.hypot(targetMate.velocity.x, targetMate.velocity.z);
    const desiredArrive =
      mode === 'short'
        ? THREE.MathUtils.clamp(3.6 + rawDist * 0.08, 3.6, 4.8)
        : mode === 'through'
          ? THREE.MathUtils.clamp(3.8 + rawDist * 0.07, 3.8, 5.2)
          : THREE.MathUtils.clamp(5.2 + rawDist * 0.08, 5.2, 7.0);

    const estGround = this.solveGroundLaunch(rawDist, desiredArrive, MIN_SHORT_PASS_SPEED, MAX_DRIVEN_PASS_SPEED);
    const estFlight = mode === 'lob' ? THREE.MathUtils.clamp(0.7 + rawDist * 0.036, 0.78, 1.55) : estGround.flightTime;

    const leadMult = mode === 'through' ? 0.72 : mode === 'lob' ? 0.62 : mateSpd > 1.8 ? 0.56 : 0.28;
    const extraThroughZ = mode === 'through' ? attackSignZ * THREE.MathUtils.clamp(2.4 + mateSpd * 0.45, 2.4, 5.2) : 0;

    let targetX = THREE.MathUtils.clamp(
      targetMate.position.x + targetMate.velocity.x * estFlight * leadMult,
      -clampX,
      clampX
    );
    let targetZ = THREE.MathUtils.clamp(
      targetMate.position.z + targetMate.velocity.z * estFlight * leadMult + extraThroughZ,
      -clampZ,
      clampZ
    );

    if (mode === 'through' && Math.abs(targetX) < 9.5) {
      const distTargetToOppGoal = (oppGoalZ - targetZ) * attackSignZ;
      const distMateToOppGoal = (oppGoalZ - targetMate.position.z) * attackSignZ;
      const minSafe = Math.min(7.2, Math.max(3.8, distMateToOppGoal - 1.2));
      if (distTargetToOppGoal < minSafe) {
        targetZ = oppGoalZ - attackSignZ * minSafe;
      }
    }

    if (mode !== 'lob') {
      const threaded = this.applySubtleLaneThread(ballPos, targetX, targetZ, opponents, clampX, clampZ);
      if (threaded.lane.blocked) {
        targetX = threaded.x;
        targetZ = threaded.z;
      }
    }

    const dx = targetX - ballPos.x;
    const dz = targetZ - ballPos.z;
    const dist = Math.hypot(dx, dz) || 1;
    const baseRx = dx / dist;
    const baseRz = dz / dist;

    const { x: rx, z: rz } = this.rotateXZ(baseRx, baseRz, extraAngleErrorRad);

    if (mode === 'lob') {
      const lob = this.solveLobLaunch(rx, rz, dist, ballPos.y, 0.45, 1.0);
      return {
        receiver: targetMate,
        direction: new THREE.Vector3(rx, 0, rz),
        velocity: lob.velocity,
        targetPoint: new THREE.Vector3(targetX, 0.22, targetZ),
        isLobAuto: true,
        behaviour: 'lofted_pass',
        flightTime: lob.flightTime,
      };
    }

    const maxSpd = mode === 'short' ? MAX_SHORT_PASS_SPEED : MAX_DRIVEN_PASS_SPEED;
    const solved = this.solveGroundLaunch(dist, desiredArrive, MIN_SHORT_PASS_SPEED, maxSpd);
    const pressure = this.computePasserPressure(passer, opponents);
    const behaviour: PassBehaviour =
      pressure > 0.45
        ? 'pressured_pass'
        : mode === 'through'
          ? 'through_ground'
          : mode === 'long'
            ? 'long_ground'
            : mateSpd > 2.2
              ? 'lead_ground'
              : 'short_ground';

    return {
      receiver: targetMate,
      direction: new THREE.Vector3(rx, 0, rz),
      velocity: new THREE.Vector3(rx * solved.launchSpeed, 0.03, rz * solved.launchSpeed),
      targetPoint: new THREE.Vector3(targetX, 0.22, targetZ),
      isLobAuto: false,
      behaviour,
      flightTime: solved.flightTime,
    };
  }
}
