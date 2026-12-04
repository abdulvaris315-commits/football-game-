import * as THREE from 'three';
import type { Ball } from './Ball';
import { PITCH_HALF_L, PITCH_HALF_W } from './Pitch';
import type { StickmanPlayer } from './StickmanPlayer';
import { CAMERA_MODES, type CameraMode } from './types';

// Pre-allocated scratch vectors (zero GC in camera loop)
const _desiredPos = new THREE.Vector3();
const _desiredLook = new THREE.Vector3();
const _currentLook = new THREE.Vector3();
const _camForward = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _chaseDir = new THREE.Vector3(0, 0, -1);
const _projVec = new THREE.Vector3();

interface SpringChannel {
  vel: number;
}

function smoothDampScalar(
  current: number,
  target: number,
  channel: SpringChannel,
  smoothTime: number,
  dt: number
): number {
  const safeSmooth = Math.max(0.01, smoothTime);
  const omega = 2 / safeSmooth;
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = current - target;
  const temp = (channel.vel + omega * change) * dt;
  channel.vel = (channel.vel - omega * temp) * exp;
  return target + (change + temp) * exp;
}

/**
 * Broadcast Camera Director supporting 4 gameplay cameras (TV, Action, Follow, Top),
 * Celebration multi-angle cuts, Penalty Shootout alignment, VAR zoom, instant blackout snap,
 * and zero-GC world-to-screen coordinate projection for the overhead player tag.
 */
export class CameraController {
  public readonly camera: THREE.PerspectiveCamera;
  public mode: CameraMode = 'TV';
  public prematchOrbit = true;

  public overrideTarget: { camPos: THREE.Vector3; lookAt: THREE.Vector3; fov: number } | null = null;
  private orbitAngle = 0.6;
  private initialized = false;

  // Critically damped spring velocities
  private readonly posVelX: SpringChannel = { vel: 0 };
  private readonly posVelY: SpringChannel = { vel: 0 };
  private readonly posVelZ: SpringChannel = { vel: 0 };
  private readonly lookVelX: SpringChannel = { vel: 0 };
  private readonly lookVelY: SpringChannel = { vel: 0 };
  private readonly lookVelZ: SpringChannel = { vel: 0 };
  private readonly fovVel: SpringChannel = { vel: 0 };

  // Power Shot FOV zoom punch & micro-shake state
  private shotPunchTimer = 0;
  private shotPunchIntensity = 0;
  private shakeTime = 0;
  private wasOverridden = false;
  private postOverrideBlendTimer = 0;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(42, aspect, 0.25, 450);
    this.camera.position.set(24, 14.5, 0);
    _currentLook.set(0, 0.75, 0);
    this.camera.lookAt(_currentLook);
  }

  public triggerPowerShotEffect(intensity = 1.0): void {
    this.shotPunchTimer = 0.24;
    this.shotPunchIntensity = Math.max(0.4, Math.min(1.4, intensity));
  }

  public triggerGoalNetPulse(): void {
    this.shotPunchTimer = 0.3;
    this.shotPunchIntensity = 1.15;
  }

  public setPrematchOrbit(active: boolean): void {
    this.prematchOrbit = active;
  }

  public setMode(mode: CameraMode): void {
    this.mode = mode;
  }

  public cycleMode(): CameraMode {
    const idx = CAMERA_MODES.indexOf(this.mode);
    const next = CAMERA_MODES[(idx + 1) % CAMERA_MODES.length];
    this.mode = next;
    return next;
  }

  public resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /**
   * Immediately snaps camera & spring channels during a 0.6s Broadcast Blackout midpoint
   * so the fade-in lands cleanly framed on the set-piece / kickoff without swooping across the pitch.
   */
  public snapToMatchFrame(ball: Ball, focusPlayer: StickmanPlayer | null, homeAttacksNorth: boolean): void {
    this.overrideTarget = null;
    this.computeGameplayTarget(0.016, ball, focusPlayer, homeAttacksNorth, _desiredPos, _desiredLook);
    this.camera.position.copy(_desiredPos);
    _currentLook.copy(_desiredLook);
    this.posVelX.vel = 0;
    this.posVelY.vel = 0;
    this.posVelZ.vel = 0;
    this.lookVelX.vel = 0;
    this.lookVelY.vel = 0;
    this.lookVelZ.vel = 0;
    this.camera.lookAt(_currentLook);
    this.camera.updateMatrixWorld();
  }

  /**
   * Projects normalized 2D screen/D-pad input (moveX, moveZ) onto the pitch XZ plane
   * relative to the active camera's horizontal forward & right vectors (`cameraForwardXZ`, `cameraRightXZ`).
   */
  public projectInputToWorld(moveX: number, moveZ: number, out: THREE.Vector3): THREE.Vector3 {
    if (Math.abs(moveX) < 1e-4 && Math.abs(moveZ) < 1e-4) {
      return out.set(0, 0, 0);
    }

    if (this.mode === 'Top') {
      return out.set(moveX, 0, moveZ).normalize();
    }

    this.camera.updateMatrixWorld();
    this.camera.getWorldDirection(_camForward);
    _camForward.y = 0;
    if (_camForward.lengthSq() < 1e-5) {
      _camForward.set(0, 0, -1);
    } else {
      _camForward.normalize();
    }

    _camRight.set(-_camForward.z, 0, _camForward.x).normalize();

    out
      .set(0, 0, 0)
      .addScaledVector(_camRight, moveX)
      .addScaledVector(_camForward, -moveZ);

    if (out.lengthSq() > 1e-5) {
      out.normalize();
    }
    return out;
  }

  /**
   * Zero-GC world-to-screen projection for the player's overhead name + stamina arrow tip + power bar.
   */
  public projectWorldToScreen(
    worldX: number,
    worldY: number,
    worldZ: number,
    viewportW: number,
    viewportH: number,
    out: { x: number; y: number; visible: boolean }
  ): void {
    this.camera.updateMatrixWorld();
    _projVec.set(worldX, worldY, worldZ).project(this.camera);
    if (_projVec.z < -1 || _projVec.z > 1) {
      out.visible = false;
      return;
    }
    out.visible = true;
    out.x = (_projVec.x * 0.5 + 0.5) * viewportW;
    out.y = (-_projVec.y * 0.5 + 0.5) * viewportH;
  }

  private computeGameplayTarget(
    dt: number,
    ball: Ball,
    focusPlayer: StickmanPlayer | null,
    homeAttacksNorth: boolean,
    outPos: THREE.Vector3,
    outLook: THREE.Vector3
  ): number {
    if (!focusPlayer) {
      outPos.set(26, 17, 14);
      outLook.set(0, 0.8, 0);
      return 44;
    }

    const focusX = THREE.MathUtils.lerp(focusPlayer.position.x, ball.position.x, 0.68);
    const focusZ = THREE.MathUtils.lerp(focusPlayer.position.z, ball.position.z, 0.68);
    const attackDir = homeAttacksNorth ? -1 : 1;

    switch (this.mode) {
      case 'TV': {
        // EA Sports FC Tele-Broadcast Camera calibrated for compact 64m x 42m 7v7 pitch
        // with +6m touchline lead-margin so throw-ins & sideline ball/thrower are NEVER cut off!
        const velLeadZ = THREE.MathUtils.clamp(ball.velocity.z * 0.2, -4.5, 4.5);
        const velLeadX = THREE.MathUtils.clamp(ball.velocity.x * 0.14, -3.0, 3.0);

        const touchlineMargin = 6.0;
        const maxLookX = PITCH_HALF_W + touchlineMargin; // ±27m
        const maxLookZ = PITCH_HALF_L + 3.5; // ±35.5m

        // Track X generously when ball approaches either touchline (near +21m or far -21m)
        const nearSidelineRatio = THREE.MathUtils.clamp((focusX - 10.0) / (PITCH_HALF_W - 10.0), 0, 1);
        const farSidelineRatio = THREE.MathUtils.clamp((-focusX - 10.0) / (PITCH_HALF_W - 10.0), 0, 1);
        const sidelinePullOutX = nearSidelineRatio * 10.5;
        const sidelinePullInX = farSidelineRatio * 5.2;

        // Subtle dynamic final-third zoom as play drives into either attacking box (never clips sidelines)
        const finalThirdRatio = THREE.MathUtils.clamp((Math.abs(focusZ) - 16.0) / 14.0, 0, 1);
        const sidelineClearance = 1 - Math.max(nearSidelineRatio, farSidelineRatio) * 0.85;
        const zoomInX = finalThirdRatio * 1.45 * sidelineClearance;

        const baseCamX = 23.5 + focusX * 0.32 + sidelinePullOutX - sidelinePullInX - zoomInX;
        const camX = THREE.MathUtils.clamp(baseCamX, 15.0, PITCH_HALF_W + 17.5);
        const camY = 14.0 + nearSidelineRatio * 2.2 - finalThirdRatio * 0.55 * sidelineClearance;
        const camZ = THREE.MathUtils.clamp(focusZ * 0.78 + velLeadZ * 0.5, -(PITCH_HALF_L - 4.0), PITCH_HALF_L - 4.0);

        // Increase X look-tracking weight near touchlines so thrower, ball & nearby teammates stay dead-center!
        const lookTrackWeightX = THREE.MathUtils.lerp(0.62, 0.96, Math.max(nearSidelineRatio, farSidelineRatio));
        const lookX = THREE.MathUtils.clamp(focusX * lookTrackWeightX + velLeadX * 0.35, -maxLookX, maxLookX);
        const lookZ = THREE.MathUtils.clamp(focusZ * 0.88 + velLeadZ * 0.4, -maxLookZ, maxLookZ);

        outPos.set(camX, camY, camZ);
        outLook.set(lookX, 0.75, lookZ);
        return 42 + nearSidelineRatio * 2.5 - finalThirdRatio * 3.1 * sidelineClearance;
      }
      case 'Action': {
        const behindSign = -attackDir;
        const maxX = PITCH_HALF_W + 6.0;
        const maxZ = PITCH_HALF_L + 8.0;
        outPos.set(
          THREE.MathUtils.clamp(focusX * 0.72 + 5.5, -maxX, maxX),
          11.2,
          THREE.MathUtils.clamp(focusZ + behindSign * 16.5, -maxZ, maxZ)
        );
        outLook.set(
          THREE.MathUtils.clamp(focusX * 0.88, -maxX, maxX),
          0.95,
          THREE.MathUtils.clamp(focusZ + attackDir * 8.5, -(PITCH_HALF_L + 2), PITCH_HALF_L + 2)
        );
        return 49;
      }
      case 'Follow': {
        const toBallX = ball.position.x - focusPlayer.position.x;
        const toBallZ = ball.position.z - focusPlayer.position.z;
        const ballDist = Math.hypot(toBallX, toBallZ);
        let targetDirX = THREE.MathUtils.clamp(toBallX * 0.08, -0.42, 0.42);
        let targetDirZ = attackDir;
        if (ballDist > 1.5 && toBallZ * attackDir > -2.0) {
          targetDirX = THREE.MathUtils.lerp(targetDirX, toBallX / ballDist, 0.45);
          targetDirZ = THREE.MathUtils.lerp(attackDir, toBallZ / ballDist, 0.35);
        }
        const len = Math.hypot(targetDirX, targetDirZ) || 1;
        targetDirX /= len;
        targetDirZ /= len;

        const chaseAlpha = 1 - Math.exp(-3.6 * dt);
        _chaseDir.x = THREE.MathUtils.lerp(_chaseDir.x, targetDirX, chaseAlpha);
        _chaseDir.z = THREE.MathUtils.lerp(_chaseDir.z, targetDirZ, chaseAlpha);
        _chaseDir.y = 0;
        if (_chaseDir.lengthSq() > 1e-5) _chaseDir.normalize();

        outPos.set(
          focusPlayer.position.x - _chaseDir.x * 7.2,
          3.3,
          focusPlayer.position.z - _chaseDir.z * 7.2
        );
        outLook.set(
          THREE.MathUtils.lerp(focusPlayer.position.x + _chaseDir.x * 7.5, ball.position.x, 0.45),
          1.1,
          THREE.MathUtils.lerp(focusPlayer.position.z + _chaseDir.z * 7.5, ball.position.z, 0.45)
        );
        return 54;
      }
      case 'Top': {
        const lookZ = THREE.MathUtils.clamp(focusZ * 0.65, -(PITCH_HALF_L - 12), PITCH_HALF_L - 12);
        const lookX = THREE.MathUtils.clamp(focusX * 0.65, -(PITCH_HALF_W + 4), PITCH_HALF_W + 4);
        outPos.set(lookX * 0.85, 36, lookZ + 4.5);
        outLook.set(lookX, 0, lookZ);
        return 46;
      }
    }
  }

  public update(dt: number, ball: Ball, focusPlayer: StickmanPlayer | null, homeAttacksNorth = true): void {
    let targetFov = 46;
    let posSmoothTime = 0.34;
    let lookSmoothTime = 0.24;

    if (this.overrideTarget) {
      this.wasOverridden = true;
      _desiredPos.copy(this.overrideTarget.camPos);
      _desiredLook.copy(this.overrideTarget.lookAt);
      targetFov = this.overrideTarget.fov;
      posSmoothTime = 0.28;
      lookSmoothTime = 0.18;
    } else if (this.prematchOrbit || !focusPlayer) {
      this.wasOverridden = false;
      this.orbitAngle += dt * 0.16;
      const radius = 24;
      _desiredPos.set(Math.cos(this.orbitAngle) * radius, 15.0, Math.sin(this.orbitAngle) * radius);
      _desiredLook.set(0, 0.8, 0);
      targetFov = 44;
      posSmoothTime = 0.35;
      lookSmoothTime = 0.25;
    } else {
      if (this.wasOverridden) {
        this.wasOverridden = false;
        this.postOverrideBlendTimer = 0.65;
      }
      if (this.postOverrideBlendTimer > 0) {
        this.postOverrideBlendTimer = Math.max(0, this.postOverrideBlendTimer - dt);
        posSmoothTime = 0.42;
        lookSmoothTime = 0.28;
      }
      targetFov = this.computeGameplayTarget(
        dt,
        ball,
        focusPlayer,
        homeAttacksNorth,
        _desiredPos,
        _desiredLook
      );
      if (this.mode === 'Follow') {
        posSmoothTime = 0.18;
        lookSmoothTime = 0.13;
      }
    }

    if (!this.initialized) {
      this.camera.position.copy(_desiredPos);
      _currentLook.copy(_desiredLook);
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
      this.camera.lookAt(_currentLook);
      this.initialized = true;
      return;
    }

    this.camera.position.x = smoothDampScalar(
      this.camera.position.x,
      _desiredPos.x,
      this.posVelX,
      posSmoothTime,
      dt
    );
    this.camera.position.y = smoothDampScalar(
      this.camera.position.y,
      _desiredPos.y,
      this.posVelY,
      posSmoothTime,
      dt
    );
    this.camera.position.z = smoothDampScalar(
      this.camera.position.z,
      _desiredPos.z,
      this.posVelZ,
      posSmoothTime,
      dt
    );

    _currentLook.x = smoothDampScalar(_currentLook.x, _desiredLook.x, this.lookVelX, lookSmoothTime, dt);
    _currentLook.y = smoothDampScalar(_currentLook.y, _desiredLook.y, this.lookVelY, lookSmoothTime, dt);
    _currentLook.z = smoothDampScalar(_currentLook.z, _desiredLook.z, this.lookVelZ, lookSmoothTime, dt);

    // Power Shot FOV zoom punch & micro-shake
    let fovPunchOffset = 0;
    let shakeOffsetX = 0;
    let shakeOffsetY = 0;
    if (this.shotPunchTimer > 0) {
      this.shotPunchTimer = Math.max(0, this.shotPunchTimer - dt);
      this.shakeTime += dt * 58;
      const decay = this.shotPunchTimer / 0.24;
      fovPunchOffset = -3.4 * this.shotPunchIntensity * Math.sin(decay * Math.PI);
      const shakeAmp = 0.22 * this.shotPunchIntensity * decay;
      shakeOffsetX = Math.sin(this.shakeTime * 1.3) * shakeAmp;
      shakeOffsetY = Math.cos(this.shakeTime * 1.9) * shakeAmp;
    }

    const effectiveTargetFov = targetFov + fovPunchOffset;
    if (Math.abs(this.camera.fov - effectiveTargetFov) > 0.04) {
      this.camera.fov = smoothDampScalar(
        this.camera.fov,
        effectiveTargetFov,
        this.fovVel,
        this.shotPunchTimer > 0 ? 0.09 : 0.26,
        dt
      );
      this.camera.updateProjectionMatrix();
    }

    if (shakeOffsetX !== 0 || shakeOffsetY !== 0) {
      this.camera.lookAt(_currentLook.x + shakeOffsetX, _currentLook.y + shakeOffsetY, _currentLook.z);
    } else {
      this.camera.lookAt(_currentLook);
    }
  }
}
