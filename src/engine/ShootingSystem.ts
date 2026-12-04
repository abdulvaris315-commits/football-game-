import * as THREE from 'three';
import { BALL_GRAVITY } from './Ball';
import { REGULATION_PITCH } from './Pitch';
import type { StickmanPlayer } from './StickmanPlayer';
import type { ShotKind } from './types';

export interface ShotEvaluationContext {
  shooter: StickmanPlayer;
  ballPos: THREE.Vector3;
  aimDir: THREE.Vector3;
  power: number;
  kind: ShotKind;
  goalLineZ: number;
  opponents: StickmanPlayer[];
  steerRight?: number;
  isAerialBall?: boolean;
  weakFootAngleErrRad?: number;
  weakFootPowerScale?: number;
  powerScale?: number;
  isAI?: boolean;
  aiAccuracy?: number;
}

export interface ShotSolution {
  velocity: THREE.Vector3;
  spin: THREE.Vector3;
  direction: THREE.Vector3;
  isPowerShot: boolean;
  onTarget: boolean;
  shotSuccessProb: number;
  pressureLevel: number;
  targetX: number;
  targetY: number;
}

// Pre-allocated scratch helpers (zero GC in active gameplay)
const _toGoal = new THREE.Vector3();

/**
 * Dynamic Shot-Success & Ballistics Engine:
 * Evaluates defensive pressure, distance & angle to goal, shooter attributes/balance/momentum,
 * and live goalkeeper positioning (lateral offset + distance off goal line) to dynamically
 * calibrate shot power, accuracy, loft, and Magnus curl.
 *
 * Designed so GoalkeeperAI NEVER pre-reacts: ShootingSystem returns the solved impulse,
 * and callers explicitly call `ball.markShotTriggered(team, solution.shotSuccessProb)`
 * strictly AFTER `ball.kick(...)` executes.
 */
export class ShootingSystem {
  public static computeShot(ctx: ShotEvaluationContext): ShotSolution {
    const {
      shooter,
      ballPos,
      aimDir,
      kind,
      goalLineZ,
      opponents,
      steerRight = 0,
      isAerialBall = false,
      weakFootAngleErrRad = 0,
      weakFootPowerScale = 1.0,
      powerScale = 1.0,
      isAI = false,
      aiAccuracy = 0.72,
    } = ctx;

    const clampedPower = THREE.MathUtils.clamp(ctx.power, 0.14, 1.0);
    const halfGoalW = REGULATION_PITCH.goalWidth * 0.5; // 3.66m
    const goalH = REGULATION_PITCH.goalHeight; // 2.44m
    const gravMag = Math.abs(BALL_GRAVITY);

    // 1. Distance & Shooting Angle to Goal
    const dzToGoal = goalLineZ - ballPos.z;
    const distZ = Math.max(1.2, Math.abs(dzToGoal));
    const distToGoal = Math.hypot(ballPos.x, dzToGoal);
    const goalDirSign = dzToGoal < 0 ? -1 : 1;

    _toGoal.set(-ballPos.x, 0, dzToGoal);
    const toGoalLen = _toGoal.length() || 1;
    const goalUnitX = _toGoal.x / toGoalLen;
    const goalUnitZ = _toGoal.z / toGoalLen;

    // Optimal shooting sweet spot on 64m 7v7 pitch is 6m–15.5m; difficulty rises past 16.5m or acute angles
    const distFactor =
      distToGoal <= 15.5
        ? THREE.MathUtils.clamp(0.86 + (1 - Math.abs(distToGoal - 10.2) / 13.5) * 0.14, 0.78, 1.0)
        : THREE.MathUtils.clamp(1.0 - (distToGoal - 15.5) / 22.0, 0.24, 1.0);
    const angleFactor = THREE.MathUtils.clamp(1.0 - Math.abs(ballPos.x) / (distZ + 5.2), 0.26, 1.0);

    // 2. Defensive Pressure Evaluation (opposing outfielders within 3.8m, weighted higher when blocking shot corridor)
    let pressureLevel = 0;
    let closestBlockerDist = Infinity;
    for (let i = 0; i < opponents.length; i++) {
      const opp = opponents[i];
      if (opp.hasRedCard || opp.role === 'GK') continue;
      const ox = opp.position.x - shooter.position.x;
      const oz = opp.position.z - shooter.position.z;
      const d = Math.hypot(ox, oz);
      if (d < 3.8) {
        const towardGoalDot = d > 0.05 ? (ox * goalUnitX + oz * goalUnitZ) / d : 0.5;
        const laneWeight = towardGoalDot > 0.2 ? 1.3 : towardGoalDot > -0.2 ? 0.96 : 0.62;
        const contrib = (1 - d / 3.8) * laneWeight;
        if (contrib > pressureLevel) pressureLevel = contrib;
        if (towardGoalDot > 0.32 && d < closestBlockerDist) {
          closestBlockerDist = d;
        }
      }
    }
    pressureLevel = THREE.MathUtils.clamp(pressureLevel, 0, 1);

    // 3. Goalkeeper Position Analysis (lateral offset + rushing distance off goal line)
    let gkX = 0;
    let gkOffLineDist = 1.8;
    let gkFound = false;
    for (let i = 0; i < opponents.length; i++) {
      const opp = opponents[i];
      if (opp.role === 'GK' && !opp.hasRedCard) {
        gkX = opp.position.x;
        gkOffLineDist = Math.abs(opp.position.z - goalLineZ);
        gkFound = true;
        break;
      }
    }

    // Open corner opposite GK's current lateral position
    const openSideSign = gkX >= 0.14 ? -1 : gkX <= -0.14 ? 1 : ballPos.x >= 0 ? -1 : 1;
    const openCornerX = openSideSign * (halfGoalW - 0.5);
    const gkLateralGap = gkFound ? THREE.MathUtils.clamp(Math.abs(openCornerX - gkX) / 5.0, 0.16, 1.0) : 0.55;
    const gkRushVulnerability = gkFound ? THREE.MathUtils.clamp((gkOffLineDist - 2.1) / 5.2, 0, 1) : 0;

    // 4. Shooter Attributes, Body Orientation, Forward Momentum & Sprint Balance
    const finishingNorm = THREE.MathUtils.clamp(
      ((shooter.impactStats.finishing - 55) / 44) * 0.65 + shooter.attributes.shooting * 0.35,
      0.15,
      1.0
    );
    const rawPowerStat = shooter.impactStats.kicking * 0.55 + shooter.impactStats.strength * 0.45;
    const shotPowerNorm = THREE.MathUtils.clamp((rawPowerStat - 55) / 44, 0.15, 1.0);
    const balanceNorm = THREE.MathUtils.clamp((shooter.impactStats.balance - 55) / 44, 0.15, 1.0);
    const curveNorm = THREE.MathUtils.clamp((shooter.impactStats.curve - 55) / 44, 0.15, 1.0);
    const headingNorm = THREE.MathUtils.clamp((shooter.impactStats.headingAccuracy - 55) / 44, 0.15, 1.0);

    const shooterSpeed = Math.hypot(shooter.velocity.x, shooter.velocity.z);
    const sprintStrain = THREE.MathUtils.clamp((shooterSpeed - 5.4) / 3.4, 0, 1);
    const fwdX = Math.sin(shooter.facingYaw);
    const fwdZ = Math.cos(shooter.facingYaw);
    const bodyAlign = THREE.MathUtils.clamp(fwdX * goalUnitX + fwdZ * goalUnitZ, -1, 1);
    const offBalance = THREE.MathUtils.clamp(
      (1 - bodyAlign) * 0.5 + sprintStrain * (0.4 - balanceNorm * 0.16),
      0,
      1
    );

    const forwardMomentum = THREE.MathUtils.clamp(
      (shooter.velocity.x * goalUnitX + shooter.velocity.z * goalUnitZ) / 7.2,
      -0.25,
      1.0
    );

    // 5. Dynamic Shot-Success Probability [0.12 .. 0.94]
    const kindBonus =
      kind === 'chip'
        ? gkRushVulnerability * 0.25 - (1 - gkRushVulnerability) * 0.11
        : kind === 'finesse'
          ? 0.06 + curveNorm * 0.07
          : isAerialBall
            ? (headingNorm - 0.5) * 0.14
            : 0.03;
    const overchargePenalty =
      clampedPower > 0.9 ? (clampedPower - 0.9) * (0.58 + pressureLevel * 0.85) : 0;
    const aiMod = isAI
      ? THREE.MathUtils.lerp(-0.14, 0.06, THREE.MathUtils.clamp(aiAccuracy, 0, 1))
      : 0;

    const shotSuccessProb = THREE.MathUtils.clamp(
      0.24 +
        finishingNorm * 0.27 +
        distFactor * 0.21 +
        angleFactor * 0.12 +
        gkLateralGap * 0.10 +
        gkRushVulnerability * 0.09 +
        kindBonus +
        aiMod -
        pressureLevel * (0.35 - balanceNorm * 0.09) -
        offBalance * 0.16 -
        overchargePenalty,
      0.12,
      0.94
    );

    // 6. Compute Target Point on Goal Plane (respects user aim + subtle open-corner GK gap placement)
    const aimLen = Math.hypot(aimDir.x, aimDir.z);
    const aimNx = aimLen > 0.05 ? aimDir.x / aimLen : goalUnitX;
    const aimNz = aimLen > 0.05 ? aimDir.z / aimLen : goalUnitZ;
    const aimingTowardGoal = aimNx * goalUnitX + aimNz * goalUnitZ > 0.22;

    let rawTargetX: number;
    if (isAI) {
      // AI places into the open corner opposite GK position with skill-weighted margin
      rawTargetX =
        openSideSign * THREE.MathUtils.lerp(halfGoalW * 0.5, halfGoalW - 0.42, shotSuccessProb);
    } else if (aimingTowardGoal && Math.abs(aimNz) > 0.12) {
      const tPlane = (goalLineZ - ballPos.z) / aimNz;
      const projectedX = ballPos.x + aimNx * Math.min(48, Math.max(1, tPlane));
      const userClampedX = THREE.MathUtils.clamp(projectedX, -(halfGoalW + 1.15), halfGoalW + 1.15);
      // Skill- and pressure-scaled placement assist nudges borderline aims away from GK body
      const assistWeight = THREE.MathUtils.clamp(
        0.16 + shotSuccessProb * 0.26 - pressureLevel * 0.18,
        0.04,
        0.42
      );
      const guidedCornerX =
        Math.abs(userClampedX) < 0.72
          ? openCornerX * 0.74
          : THREE.MathUtils.clamp(userClampedX, -(halfGoalW - 0.36), halfGoalW - 0.36);
      rawTargetX = THREE.MathUtils.lerp(userClampedX, guidedCornerX, assistWeight);
    } else {
      rawTargetX = openCornerX * 0.76;
    }

    // Target Height (Y) governed cleanly by power slider — unlike passes, shots RISE progressively with slider charge!
    // Low slider (0..0.32) -> low driven grass strike (0.30..0.72m)
    // Mid slider (0.32..0.72) -> rising mid-height drive (0.72..1.72m)
    // Full slider (0.72..1.0) -> rising top-corner / crossbar strike (1.72..2.56m)
    let rawTargetY: number;
    if (kind === 'chip') {
      rawTargetY = THREE.MathUtils.lerp(
        1.48,
        2.12,
        THREE.MathUtils.clamp(0.42 + gkRushVulnerability * 0.58, 0, 1)
      );
    } else if (kind === 'finesse') {
      rawTargetY = THREE.MathUtils.lerp(0.45, 2.28, Math.pow(clampedPower, 1.15));
    } else if (isAerialBall) {
      rawTargetY = THREE.MathUtils.lerp(0.48, 2.02, clampedPower);
    } else if (clampedPower <= 0.32) {
      rawTargetY = THREE.MathUtils.lerp(0.30, 0.72, clampedPower / 0.32);
    } else if (clampedPower <= 0.72) {
      const midCap = distToGoal < 10.5 ? 1.58 : 1.74;
      rawTargetY = THREE.MathUtils.lerp(0.72, midCap, (clampedPower - 0.32) / 0.40);
    } else if (clampedPower <= 0.92) {
      rawTargetY = THREE.MathUtils.lerp(1.74, 2.26, (clampedPower - 0.72) / 0.20);
    } else {
      rawTargetY = THREE.MathUtils.lerp(2.26, 2.66, (clampedPower - 0.92) / 0.08);
    }

    // 7. Dynamic Accuracy Spread (driven by pressure, distance, off-balance, weak foot, and shotSuccessProb)
    const errScale =
      (1.0 - shotSuccessProb) * 1.4 +
      pressureLevel * 0.68 +
      offBalance * 0.42 +
      (distToGoal > 17.5 ? (distToGoal - 17.5) * 0.048 : 0);
    const lateralSpreadM = THREE.MathUtils.clamp(errScale * 0.82, 0.12, 2.35);
    const vertSpreadM = THREE.MathUtils.clamp(errScale * 0.36, 0.06, 1.02);
    const weakFootLateralM = Math.tan(weakFootAngleErrRad * 0.6) * Math.min(20, distToGoal);

    const targetX = rawTargetX + (Math.random() * 2 - 1) * lateralSpreadM + weakFootLateralM;
    // Heavy defensive pressure + high power biases shots upward (risking firing over crossbar)
    const skyBias = pressureLevel * Math.max(0, clampedPower - 0.66) * 0.96;
    const targetY = Math.max(0.24, rawTargetY + (Math.random() * 2 - 1) * vertSpreadM + skyBias);

    // 8. Dynamic Shot Power & Ballistic Launch Velocity
    // Pressure reduces clean strike transfer (up to -13%); clean forward momentum & finishing boost pace
    const pressurePowerMult = 1.0 - pressureLevel * 0.13;
    const momentumMult = 1.0 + forwardMomentum * 0.08;
    const statPowerMult =
      (0.88 + shotPowerNorm * 0.14 + finishingNorm * 0.08) *
      THREE.MathUtils.clamp(powerScale * weakFootPowerScale, 0.65, 1.12);
    const isPowerShot = kind === 'power' && clampedPower >= 0.78 && pressureLevel < 0.68;
    const powerShotBoost = isPowerShot ? 1.08 : 1.0;
    const blockerLoftBoost = closestBlockerDist < 2.3 ? 0.32 : 0;

    let launchHorizSpeed: number;
    if (kind === 'chip') {
      launchHorizSpeed = THREE.MathUtils.lerp(10.2, 14.8, clampedPower) * statPowerMult;
    } else if (kind === 'finesse') {
      launchHorizSpeed =
        THREE.MathUtils.lerp(14.0, 23.6, clampedPower) * statPowerMult * pressurePowerMult * momentumMult;
    } else {
      // Scales smoothly from ~50 km/h (14 m/s) controlled placement up to powerful rising strike at full slider
      launchHorizSpeed =
        THREE.MathUtils.lerp(14.4, 27.2, clampedPower) *
        statPowerMult *
        pressurePowerMult *
        momentumMult *
        powerShotBoost;
    }

    // Distance-aware pace scaling: long-range drives stay authoritative, close-range placements stay controlled
    if (kind !== 'chip') {
      if (distToGoal > 15.0) {
        launchHorizSpeed = Math.max(
          launchHorizSpeed,
          THREE.MathUtils.clamp(16.8 + (distToGoal - 15) * 0.44, 16.8, 29.2)
        );
      } else if (distToGoal < 7.5 && clampedPower < 0.72) {
        launchHorizSpeed *= 0.94;
      }
    }
    launchHorizSpeed = THREE.MathUtils.clamp(launchHorizSpeed, 10.2, 30.8);

    const dx = targetX - ballPos.x;
    const dz = goalLineZ - ballPos.z;
    const horizDist = Math.hypot(dx, dz) || 1;
    let dirX = dx / horizDist;
    let dirZ = dz / horizDist;

    // 9. Magnus Spin & Finesse Curve Pre-Compensation
    const spin = new THREE.Vector3(0, 0, 0);
    const flightTime = THREE.MathUtils.clamp(
      horizDist / Math.max(9.5, launchHorizSpeed * 0.93),
      0.16,
      1.85
    );

    if (kind === 'finesse') {
      // Curl around GK toward the open corner (aim wide initially so Magnus bends it back inside the post!)
      const curlSign = targetX >= 0 ? 1 : -1;
      const curlMag = (17.0 + curveNorm * 11.5) * (0.76 + clampedPower * 0.24);
      const userSteerCurl = -steerRight * 5.0 * (0.6 + curveNorm * 0.4);
      // For goalDirSign = -1 (north), spin.y > 0 curves LEFT (-X), spin.y < 0 curves RIGHT (+X)
      const sideSpinY = THREE.MathUtils.clamp(curlSign * goalDirSign * curlMag + userSteerCurl, -33.0, 33.0);
      spin.set(-3.4 * goalDirSign, sideSpinY, 0);
      const lateralComp = curlSign * THREE.MathUtils.clamp(horizDist * 0.068, 0.55, 1.9);
      const compDx = dx + lateralComp;
      const compLen = Math.hypot(compDx, dz) || 1;
      dirX = compDx / compLen;
      dirZ = dz / compLen;
    } else if (kind === 'chip') {
      // Soft backspin so the lob hangs cleanly and drops inside the far post
      spin.set(6.4 * goalDirSign, 0, 0);
    } else {
      // Natural instep topspin dip + user lateral curl steer
      const dipMag = THREE.MathUtils.lerp(2.6, 8.2, clampedPower);
      const userCurl = THREE.MathUtils.clamp(-steerRight * (7.5 + clampedPower * 9.0) * (0.65 + curveNorm * 0.45), -22.0, 22.0);
      spin.set(-dipMag * goalDirSign, userCurl, 0);
    }

    // Solve exact initial vertical velocity vy using BALL_GRAVITY so ball arrives cleanly at targetY
    let vy: number;
    if (kind === 'chip') {
      const peakClearance = Math.max(2.9, 2.42 + gkRushVulnerability * 1.18);
      const chipFlightT = THREE.MathUtils.clamp(
        horizDist / Math.max(9.5, launchHorizSpeed * 0.92),
        0.72,
        1.48
      );
      const vyTarget = (targetY - ballPos.y + 0.5 * gravMag * chipFlightT * chipFlightT) / chipFlightT;
      const vyPeakMin = Math.sqrt(Math.max(1, 2 * gravMag * (peakClearance - ballPos.y)));
      vy = THREE.MathUtils.clamp(Math.max(vyTarget, vyPeakMin * 0.92), 6.2, 11.0);
    } else {
      const vyTarget = (targetY - ballPos.y + 0.5 * gravMag * flightTime * flightTime) / flightTime;
      vy = THREE.MathUtils.clamp(vyTarget + blockerLoftBoost, 1.0, 10.6);
    }

    const velocity = new THREE.Vector3(dirX * launchHorizSpeed, vy, dirZ * launchHorizSpeed);
    const direction = new THREE.Vector3(dirX, 0, dirZ);
    const onTarget = Math.abs(targetX) <= halfGoalW - 0.16 && targetY <= goalH - 0.14;

    return {
      velocity,
      spin,
      direction,
      isPowerShot,
      onTarget,
      shotSuccessProb,
      pressureLevel,
      targetX,
      targetY,
    };
  }
}
