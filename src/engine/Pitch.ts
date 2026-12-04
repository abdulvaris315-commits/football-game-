import * as THREE from 'three';
import { StadiumEnvironment } from './StadiumEnvironment';
import type { CylinderSegmentCollider, GoalBox, PitchConfig } from './types';

export const REGULATION_PITCH: PitchConfig = {
  length: 64,
  width: 42,
  goalWidth: 6.8,
  goalHeight: 2.44,
  goalDepth: 2.2,
  postRadius: 0.078,
};

export const PITCH_HALF_L = REGULATION_PITCH.length * 0.5; // 32m
export const PITCH_HALF_W = REGULATION_PITCH.width * 0.5; // 21m
export const PENALTY_BOX_DEPTH = 12; // 12m deep
export const PENALTY_BOX_HALF_W = 12; // 24m wide
export const SIX_YARD_DEPTH = 4.5; // 4.5m deep
export const SIX_YARD_HALF_W = 6; // 12m wide
export const PENALTY_SPOT_DIST = 8.5; // 8.5m from goal line (spotZ = ±23.5m)
export const CENTER_CIRCLE_RADIUS = 6.5; // 6.5m radius

/**
 * Constructs the 3D regulation pitch, procedural mowed turf texture,
 * crisp pitch markings, 3D goals with woodwork colliders & nets,
 * stadium lighting rig, and modular perimeter stands.
 */
export class Pitch {
  public readonly config: PitchConfig = REGULATION_PITCH;
  public readonly group = new THREE.Group();
  public readonly stadiumGroup = new THREE.Group(); // [HOOK: Part 6 Custom Stadium] Swap this group for custom 3D stadium GLTF/procedural arena
  public readonly goalBoxes: GoalBox[] = [];
  public readonly postColliders: CylinderSegmentCollider[] = [];
  public readonly netMeshes: THREE.Mesh[] = [];

  private readonly disposables: Array<{ dispose: () => void }> = [];
  private readonly goalGroups: THREE.Group[] = [];
  private readonly goalNets: Array<{
    outwardSign: 1 | -1;
    lineZ: number;
    backZ: number;
    backMesh: THREE.Mesh;
    backBase: Float32Array;
    leftMesh: THREE.Mesh;
    leftBase: Float32Array;
    rightMesh: THREE.Mesh;
    rightBase: Float32Array;
    topMesh: THREE.Mesh;
    topBase: Float32Array;
    timer: number;
    maxDuration: number;
    strength: number;
    impactLocalX: number;
    impactLocalY: number;
    impactLocalZ: number;
    dirty: boolean;
  }> = [];
  private woodworkShakeTimers: number[] = [0, 0];
  private woodworkShakeAmp: number[] = [0, 0];

  // Modular Stadium Architecture + 2-Draw-Call Instanced Crowd + Corner Flags
  private stadiumEnv!: StadiumEnvironment;
  private readonly cornerFlags: Array<{
    pivot: THREE.Group;
    cloth: THREE.Mesh;
    x: number;
    z: number;
    bendX: number;
    bendZ: number;
  }> = [];
  private stadiumTime = 0;

  constructor(scene: THREE.Scene, maxAnisotropy: number, isSoftwareGl: boolean) {
    this.group.name = 'RegulationPitch';
    this.stadiumGroup.name = 'BroadcastStadium';

    this.buildLighting(scene, isSoftwareGl);
    this.buildTurf(maxAnisotropy);
    this.buildPitchLines();
    this.buildGoals();
    this.stadiumEnv = new StadiumEnvironment(this.stadiumGroup, maxAnisotropy);
    this.buildCornerFlags();

    this.group.add(this.stadiumGroup);
    scene.add(this.group);
  }

  private buildLighting(scene: THREE.Scene, isSoftwareGl: boolean): void {
    // Cool sky / rich turf ground hemisphere fill
    const hemiLight = new THREE.HemisphereLight(0xcbe5ff, 0x1e3f20, 0.85);
    hemiLight.position.set(0, 60, 0);
    scene.add(hemiLight);

    // Warm stadium sun / primary floodlight key light
    const keyLight = new THREE.DirectionalLight(0xfff5e4, 2.0);
    keyLight.position.set(42, 68, 34);
    keyLight.castShadow = !isSoftwareGl;
    if (keyLight.castShadow) {
      keyLight.shadow.mapSize.width = 2048;
      keyLight.shadow.mapSize.height = 2048;
      keyLight.shadow.camera.near = 12;
      keyLight.shadow.camera.far = 150;
      keyLight.shadow.camera.left = -45;
      keyLight.shadow.camera.right = 45;
      keyLight.shadow.camera.top = 45;
      keyLight.shadow.camera.bottom = -45;
      keyLight.shadow.bias = -0.0004;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    // Subtle cool rim directional light from opposite stadium corner
    const rimLight = new THREE.DirectionalLight(0x9ecbff, 0.55);
    rimLight.position.set(-48, 35, -45);
    scene.add(rimLight);
  }

  private createGrassTexture(maxAnisotropy: number): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 1024;
    const ctx = canvas.getContext('2d')!;

    // Base rich pitch green
    ctx.fillStyle = '#2e7d32';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Alternating mowed horizontal bands (across 64m Z length of 7v7 pitch)
    const stripeCount = 12;
    const stripeHeight = canvas.height / stripeCount;
    for (let i = 0; i < stripeCount; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#2e7d32' : '#388e3c';
      ctx.fillRect(0, i * stripeHeight, canvas.width, stripeHeight);
    }

    // Subtle turf grain noise so ball & player speed are clearly legible
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const pixels = imgData.data;
    let seed = 1337;
    const nextRand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let i = 0; i < pixels.length; i += 4) {
      const grain = (nextRand() - 0.5) * 18;
      pixels[i] = Math.max(0, Math.min(255, pixels[i] + grain * 0.7));
      pixels[i + 1] = Math.max(0, Math.min(255, pixels[i + 1] + grain));
      pixels[i + 2] = Math.max(0, Math.min(255, pixels[i + 2] + grain * 0.6));
    }
    ctx.putImageData(imgData, 0, 0);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(16, maxAnisotropy);
    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    this.disposables.push(texture);
    return texture;
  }

  private buildTurf(maxAnisotropy: number): void {
    const grassTex = this.createGrassTexture(maxAnisotropy);

    // Playable + technical margin turf (74m x 52m around 64m x 42m 7v7 field)
    const turfGeo = new THREE.PlaneGeometry(this.config.width + 10, this.config.length + 10);
    const turfMat = new THREE.MeshStandardMaterial({
      map: grassTex,
      roughness: 0.92,
      metalness: 0.0,
    });
    const turfMesh = new THREE.Mesh(turfGeo, turfMat);
    turfMesh.rotation.x = -Math.PI / 2;
    turfMesh.position.y = 0;
    turfMesh.receiveShadow = true;
    this.group.add(turfMesh);
    this.disposables.push(turfGeo, turfMat);

    // Surrounding stadium concrete / athletic track apron
    const apronGeo = new THREE.PlaneGeometry(140, 165);
    const apronMat = new THREE.MeshStandardMaterial({
      color: 0x1e2c36,
      roughness: 0.95,
      metalness: 0.05,
    });
    const apronMesh = new THREE.Mesh(apronGeo, apronMat);
    apronMesh.rotation.x = -Math.PI / 2;
    apronMesh.position.y = -0.025;
    apronMesh.receiveShadow = true;
    this.group.add(apronMesh);
    this.disposables.push(apronGeo, apronMat);

    // Expansive outer horizon ground fading seamlessly into scene.fog
    const horizonGeo = new THREE.CircleGeometry(420, 48);
    const horizonMat = new THREE.MeshStandardMaterial({
      color: 0x101c26,
      roughness: 1.0,
      metalness: 0.0,
    });
    const horizonMesh = new THREE.Mesh(horizonGeo, horizonMat);
    horizonMesh.rotation.x = -Math.PI / 2;
    horizonMesh.position.y = -0.05;
    this.group.add(horizonMesh);
    this.disposables.push(horizonGeo, horizonMat);
  }

  private buildPitchLines(): void {
    const linesGroup = new THREE.Group();
    const y = 0.02;
    const lineWidth = 0.14;
    const halfW = this.config.width / 2; // 34
    const halfL = this.config.length / 2; // 52.5

    const lineMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.65,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.disposables.push(lineMat);

    const addRectLine = (x1: number, z1: number, x2: number, z2: number) => {
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      const geo = new THREE.PlaneGeometry(len + lineWidth, lineWidth);
      const mesh = new THREE.Mesh(geo, lineMat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.rotation.z = -Math.atan2(dz, dx);
      mesh.position.set((x1 + x2) * 0.5, y, (z1 + z2) * 0.5);
      mesh.receiveShadow = true;
      linesGroup.add(mesh);
      this.disposables.push(geo);
    };

    const addArc = (
      cx: number,
      cz: number,
      radius: number,
      startAngle: number,
      endAngle: number,
      segments = 48
    ) => {
      const geo = new THREE.RingGeometry(
        radius - lineWidth * 0.5,
        radius + lineWidth * 0.5,
        segments,
        1,
        startAngle,
        endAngle - startAngle
      );
      const mesh = new THREE.Mesh(geo, lineMat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(cx, y, cz);
      mesh.receiveShadow = true;
      linesGroup.add(mesh);
      this.disposables.push(geo);
    };

    const addSpot = (cx: number, cz: number, radius = 0.24) => {
      const geo = new THREE.CircleGeometry(radius, 20);
      const mesh = new THREE.Mesh(geo, lineMat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(cx, y, cz);
      mesh.receiveShadow = true;
      linesGroup.add(mesh);
      this.disposables.push(geo);
    };

    // Outer boundary touchlines & goal lines
    addRectLine(-halfW, -halfL, halfW, -halfL);
    addRectLine(-halfW, halfL, halfW, halfL);
    addRectLine(-halfW, -halfL, -halfW, halfL);
    addRectLine(halfW, -halfL, halfW, halfL);

    // Halfway line, center circle (r = 6.5m), center spot
    addRectLine(-halfW, 0, halfW, 0);
    addArc(0, 0, CENTER_CIRCLE_RADIUS, 0, Math.PI * 2, 64);
    addSpot(0, 0, 0.26);

    // Penalty boxes (12m x 24m), 6-yard boxes (4.5m x 12m), penalty spots (8.5m), arcs for both ends
    for (const sign of [-1, 1] as const) {
      const goalZ = sign * halfL;
      const dirIn = -sign;

      // 7v7 Penalty area (24m wide x 12m deep)
      const penHalfW = PENALTY_BOX_HALF_W;
      const penEndZ = goalZ + dirIn * PENALTY_BOX_DEPTH;
      addRectLine(-penHalfW, goalZ, -penHalfW, penEndZ);
      addRectLine(penHalfW, goalZ, penHalfW, penEndZ);
      addRectLine(-penHalfW, penEndZ, penHalfW, penEndZ);

      // 7v7 6-yard goal area (12m wide x 4.5m deep)
      const sixHalfW = SIX_YARD_HALF_W;
      const sixEndZ = goalZ + dirIn * SIX_YARD_DEPTH;
      addRectLine(-sixHalfW, goalZ, -sixHalfW, sixEndZ);
      addRectLine(sixHalfW, goalZ, sixHalfW, sixEndZ);
      addRectLine(-sixHalfW, sixEndZ, sixHalfW, sixEndZ);

      // Penalty spot (8.5m from goal line)
      const spotZ = goalZ + dirIn * PENALTY_SPOT_DIST;
      addSpot(0, spotZ, 0.22);

      // Penalty arc outside the 12m box (radius 5.6m from 8.5m spot -> extends 2.1m past box line)
      const penArcRadius = 5.6;
      const arcLimit = Math.acos((PENALTY_BOX_DEPTH - PENALTY_SPOT_DIST) / penArcRadius);
      if (sign === -1) {
        addArc(0, spotZ, penArcRadius, -Math.PI / 2 - arcLimit, -Math.PI / 2 + arcLimit, 32);
      } else {
        addArc(0, spotZ, penArcRadius, Math.PI / 2 - arcLimit, Math.PI / 2 + arcLimit, 32);
      }
    }

    // 4 Corner arcs (r = 1.0m)
    // (-halfW, -halfL): inside pitch is +X (cos>0) and +Z (-sin>0 => sin<0): [-PI/2, 0]
    addArc(-halfW, -halfL, 1.0, -Math.PI / 2, 0, 16);
    // (+halfW, -halfL): inside pitch is -X (cos<0) and +Z (sin<0): [-PI, -PI/2]
    addArc(halfW, -halfL, 1.0, -Math.PI, -Math.PI / 2, 16);
    // (-halfW, +halfL): inside pitch is +X (cos>0) and -Z (-sin<0 => sin>0): [0, PI/2]
    addArc(-halfW, halfL, 1.0, 0, Math.PI / 2, 16);
    // (+halfW, +halfL): inside pitch is -X (cos<0) and -Z (sin>0): [PI/2, PI]
    addArc(halfW, halfL, 1.0, Math.PI / 2, Math.PI, 16);

    this.group.add(linesGroup);
  }

  private createNetTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, 128, 128);

    // Crisp tileable hexagonal honeycomb goal net cord pattern
    ctx.strokeStyle = 'rgba(241, 245, 249, 0.78)';
    ctx.lineWidth = 3.2;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    const r = 21.333; // radius so 3 horizontal hexes tile seamlessly across 128px
    const dx = r * 1.5; // 32px
    const dy = r * Math.sqrt(3); // ~36.95px -> scale Y slightly to tile 4 rows cleanly in 128px
    const rowStep = 32;

    const drawHex = (cx: number, cy: number) => {
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        const px = cx + Math.cos(a) * r;
        const py = cy + Math.sin(a) * (rowStep * 0.577);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    };

    for (let row = -1; row <= 5; row++) {
      for (let col = -1; col <= 5; col++) {
        const cx = col * dx;
        const cy = row * rowStep + (col % 2 === 0 ? 0 : rowStep * 0.5);
        drawHex(cx, cy);
      }
    }
    void dy;

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    this.disposables.push(texture);
    return texture;
  }

  private buildGoals(): void {
    const halfL = this.config.length / 2;
    const halfGoalW = this.config.goalWidth / 2; // 3.66
    const goalH = this.config.goalHeight; // 2.44
    const goalD = this.config.goalDepth; // 2.2
    const r = this.config.postRadius;

    const postMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.22,
      metalness: 0.52,
    });
    const stanchionMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.32,
      metalness: 0.64,
    });
    const netBaseTex = this.createNetTexture();
    this.disposables.push(postMat, stanchionMat);

    const buildGoalAt = (
      id: 'north' | 'south',
      teamTarget: 'home' | 'away',
      lineZ: number,
      outwardSign: 1 | -1
    ) => {
      const goalGroup = new THREE.Group();
      const backZ = lineZ + outwardSign * goalD;

      // Left & Right front posts
      const postGeo = new THREE.CylinderGeometry(r, r, goalH, 16);
      const leftPost = new THREE.Mesh(postGeo, postMat);
      leftPost.position.set(-halfGoalW, goalH / 2, lineZ);
      leftPost.castShadow = true;

      const rightPost = new THREE.Mesh(postGeo, postMat);
      rightPost.position.set(halfGoalW, goalH / 2, lineZ);
      rightPost.castShadow = true;

      // Crossbar
      const barGeo = new THREE.CylinderGeometry(r, r, this.config.goalWidth + r * 2, 16);
      const crossbar = new THREE.Mesh(barGeo, postMat);
      crossbar.rotation.z = Math.PI / 2;
      crossbar.position.set(0, goalH, lineZ);
      crossbar.castShadow = true;

      // Corner joints
      const jointGeo = new THREE.SphereGeometry(r * 1.05, 14, 14);
      const leftJoint = new THREE.Mesh(jointGeo, postMat);
      leftJoint.position.set(-halfGoalW, goalH, lineZ);
      const rightJoint = new THREE.Mesh(jointGeo, postMat);
      rightJoint.position.set(halfGoalW, goalH, lineZ);

      goalGroup.add(leftPost, rightPost, crossbar, leftJoint, rightJoint);
      this.disposables.push(postGeo, barGeo, jointGeo);

      // Rear ground bars & top stanchions
      const sideBarGeo = new THREE.CylinderGeometry(r * 0.6, r * 0.6, goalD, 10);
      const backGroundBarGeo = new THREE.CylinderGeometry(r * 0.6, r * 0.6, this.config.goalWidth, 10);
      const backVertGeo = new THREE.CylinderGeometry(r * 0.55, r * 0.55, goalH, 10);

      for (const side of [-1, 1]) {
        const x = side * halfGoalW;
        const groundSide = new THREE.Mesh(sideBarGeo, stanchionMat);
        groundSide.rotation.x = Math.PI / 2;
        groundSide.position.set(x, r * 0.6, (lineZ + backZ) * 0.5);

        const topSide = new THREE.Mesh(sideBarGeo, stanchionMat);
        topSide.rotation.x = Math.PI / 2;
        topSide.position.set(x, goalH - r * 0.3, (lineZ + backZ) * 0.5);

        const backVert = new THREE.Mesh(backVertGeo, stanchionMat);
        backVert.position.set(x, goalH / 2, backZ);

        goalGroup.add(groundSide, topSide, backVert);
      }

      const backGroundBar = new THREE.Mesh(backGroundBarGeo, stanchionMat);
      backGroundBar.rotation.z = Math.PI / 2;
      backGroundBar.position.set(0, r * 0.6, backZ);
      goalGroup.add(backGroundBar);

      const backTopBar = new THREE.Mesh(backGroundBarGeo, stanchionMat);
      backTopBar.rotation.z = Math.PI / 2;
      backTopBar.position.set(0, goalH - r * 0.3, backZ);
      goalGroup.add(backTopBar);
      this.disposables.push(sideBarGeo, backGroundBarGeo, backVertGeo);

      // Semi-transparent net surfaces (back, left, right, roof)
      const backNetTex = netBaseTex.clone();
      backNetTex.needsUpdate = true;
      backNetTex.repeat.set(14, 5);
      const backNetMat = new THREE.MeshBasicMaterial({
        map: backNetTex,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        depthWrite: false,
      });

      const sideNetTex = netBaseTex.clone();
      sideNetTex.needsUpdate = true;
      sideNetTex.repeat.set(4.5, 5);
      const sideNetMat = new THREE.MeshBasicMaterial({
        map: sideNetTex,
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
        depthWrite: false,
      });

      const topNetTex = netBaseTex.clone();
      topNetTex.needsUpdate = true;
      topNetTex.repeat.set(14, 4.5);
      const topNetMat = new THREE.MeshBasicMaterial({
        map: topNetTex,
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
        depthWrite: false,
      });

      const backNetGeo = new THREE.PlaneGeometry(this.config.goalWidth, goalH, 16, 8);
      const backNet = new THREE.Mesh(backNetGeo, backNetMat);
      backNet.position.set(0, goalH / 2, backZ);

      const leftNetGeo = new THREE.PlaneGeometry(goalD, goalH, 6, 8);
      const leftNet = new THREE.Mesh(leftNetGeo, sideNetMat);
      leftNet.rotation.y = Math.PI / 2;
      leftNet.position.set(-halfGoalW, goalH / 2, (lineZ + backZ) * 0.5);

      const rightNetGeo = new THREE.PlaneGeometry(goalD, goalH, 6, 8);
      const rightNet = new THREE.Mesh(rightNetGeo, sideNetMat);
      rightNet.rotation.y = Math.PI / 2;
      rightNet.position.set(halfGoalW, goalH / 2, (lineZ + backZ) * 0.5);

      const topNetGeo = new THREE.PlaneGeometry(this.config.goalWidth, goalD, 14, 6);
      const topNet = new THREE.Mesh(topNetGeo, topNetMat);
      topNet.rotation.x = Math.PI / 2;
      topNet.position.set(0, goalH - 0.02, (lineZ + backZ) * 0.5);

      goalGroup.add(backNet, leftNet, rightNet, topNet);
      this.netMeshes.push(backNet);
      this.goalGroups.push(goalGroup);
      this.goalNets.push({
        outwardSign,
        lineZ,
        backZ,
        backMesh: backNet,
        backBase: new Float32Array((backNetGeo.attributes.position as THREE.BufferAttribute).array as Float32Array),
        leftMesh: leftNet,
        leftBase: new Float32Array((leftNetGeo.attributes.position as THREE.BufferAttribute).array as Float32Array),
        rightMesh: rightNet,
        rightBase: new Float32Array((rightNetGeo.attributes.position as THREE.BufferAttribute).array as Float32Array),
        topMesh: topNet,
        topBase: new Float32Array((topNetGeo.attributes.position as THREE.BufferAttribute).array as Float32Array),
        timer: 0,
        maxDuration: 1.05,
        strength: 0,
        impactLocalX: 0,
        impactLocalY: goalH * 0.5,
        impactLocalZ: backZ,
        dirty: false,
      });
      this.disposables.push(
        backNetTex,
        sideNetTex,
        topNetTex,
        backNetMat,
        sideNetMat,
        topNetMat,
        backNetGeo,
        leftNetGeo,
        rightNetGeo,
        topNetGeo
      );

      this.group.add(goalGroup);

      // Register goal detection box & cylinder woodwork colliders
      this.goalBoxes.push({
        id,
        teamTarget,
        lineZ,
        outwardSign,
        halfWidth: halfGoalW,
        height: goalH,
        depth: goalD,
      });

      // Left post collider
      this.postColliders.push({
        start: new THREE.Vector3(-halfGoalW, 0, lineZ),
        end: new THREE.Vector3(-halfGoalW, goalH, lineZ),
        radius: r,
        restitution: 0.78,
      });
      // Right post collider
      this.postColliders.push({
        start: new THREE.Vector3(halfGoalW, 0, lineZ),
        end: new THREE.Vector3(halfGoalW, goalH, lineZ),
        radius: r,
        restitution: 0.78,
      });
      // Crossbar collider
      this.postColliders.push({
        start: new THREE.Vector3(-halfGoalW, goalH, lineZ),
        end: new THREE.Vector3(halfGoalW, goalH, lineZ),
        radius: r,
        restitution: 0.78,
      });
    };

    buildGoalAt('north', 'away', -halfL, -1);
    buildGoalAt('south', 'home', halfL, 1);
  }

  private buildCornerFlags(): void {
    const halfW = this.config.width / 2;
    const halfL = this.config.length / 2;
    const poleGeo = new THREE.CylinderGeometry(0.028, 0.032, 1.55, 8);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 });
    const flagGeo = new THREE.PlaneGeometry(0.54, 0.34, 4, 1);
    flagGeo.translate(0.27, 0, 0);
    const flagMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xca8a04,
      emissiveIntensity: 0.25,
      roughness: 0.55,
      side: THREE.DoubleSide,
    });
    this.disposables.push(poleGeo, poleMat, flagGeo, flagMat);

    const coords: Array<[number, number]> = [
      [-halfW, -halfL],
      [halfW, -halfL],
      [-halfW, halfL],
      [halfW, halfL],
    ];

    for (const [fx, fz] of coords) {
      const pivot = new THREE.Group();
      pivot.position.set(fx, 0, fz);

      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.position.y = 0.775;
      pivot.add(pole);

      const cloth = new THREE.Mesh(flagGeo, flagMat);
      cloth.position.set(0, 1.38, 0);
      cloth.rotation.y = fx < 0 ? 0.3 : Math.PI - 0.3;
      pivot.add(cloth);

      this.group.add(pivot);
      this.cornerFlags.push({ pivot, cloth, x: fx, z: fz, bendX: 0, bendZ: 0 });
    }
  }

  public triggerNetRipple(goalIndex: number, impactWorldPos?: THREE.Vector3, impactSpeed = 16): void {
    const net = this.goalNets[goalIndex];
    if (!net) return;
    net.maxDuration = 1.05;
    net.timer = net.maxDuration;
    net.strength = THREE.MathUtils.clamp(impactSpeed / 16, 0.55, 1.55);
    if (impactWorldPos) {
      net.impactLocalX = THREE.MathUtils.clamp(impactWorldPos.x, -this.config.goalWidth * 0.5, this.config.goalWidth * 0.5);
      net.impactLocalY = THREE.MathUtils.clamp(impactWorldPos.y, 0.18, this.config.goalHeight - 0.12);
      net.impactLocalZ = impactWorldPos.z;
    } else {
      net.impactLocalX = 0;
      net.impactLocalY = this.config.goalHeight * 0.48;
      net.impactLocalZ = net.backZ;
    }
    net.dirty = true;
  }

  public triggerWoodworkShake(goalIndex: number, impactSpeed = 14): void {
    if (goalIndex < 0 || goalIndex >= this.woodworkShakeTimers.length) return;
    this.woodworkShakeTimers[goalIndex] = 0.42;
    this.woodworkShakeAmp[goalIndex] = THREE.MathUtils.clamp(impactSpeed / 22, 0.35, 1.25);
  }

  public triggerGoalFlash(): void {
    this.stadiumEnv.triggerGoalFlash();
  }

  private deformNetPlane(
    mesh: THREE.Mesh,
    base: Float32Array,
    elapsed: number,
    decay: number,
    outwardDir: number,
    impactU: number,
    impactV: number,
    amplitude: number,
    halfU: number,
    halfV: number
  ): void {
    const attr = mesh.geometry.attributes.position as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    const count = attr.count;
    for (let v = 0; v < count; v++) {
      const i3 = v * 3;
      const bx = base[i3];
      const by = base[i3 + 1];
      const bz = base[i3 + 2];

      // Pin perimeter edges fixed to the stanchions & crossbar
      const edgeU = 1 - Math.min(1, Math.abs(bx) / Math.max(0.01, halfU));
      const edgeV = 1 - Math.min(1, Math.abs(by) / Math.max(0.01, halfV));
      const pinMask = Math.min(1, edgeU * 3.4) * Math.min(1, edgeV * 3.4);

      if (pinMask <= 0.001) {
        arr[i3 + 2] = bz;
        continue;
      }

      const dist = Math.hypot(bx - impactU, by - impactV);
      const radialFalloff = Math.exp(-dist * 0.72);
      const bulge = radialFalloff * Math.exp(-elapsed * 3.6) * amplitude * 0.56;
      const wave =
        Math.sin(dist * 4.4 - elapsed * 24.0) *
        Math.exp(-dist * 0.45) *
        decay *
        amplitude *
        0.22;
      arr[i3 + 2] = bz + outwardDir * (bulge + wave) * pinMask;
    }
    attr.needsUpdate = true;
  }

  private restoreNetPlane(mesh: THREE.Mesh, base: Float32Array): void {
    const attr = mesh.geometry.attributes.position as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    arr.set(base);
    attr.needsUpdate = true;
  }

  public update(dt: number, ballPos?: THREE.Vector3): void {
    this.stadiumTime += dt;

    // 1. Vertex-level physical net bulge & ripple propagation
    const halfGoalW = this.config.goalWidth * 0.5;
    const halfGoalH = this.config.goalHeight * 0.5;
    const halfGoalD = this.config.goalDepth * 0.5;
    for (let i = 0; i < this.goalNets.length; i++) {
      const net = this.goalNets[i];
      if (net.timer > 0) {
        net.timer = Math.max(0, net.timer - dt);
        const elapsed = net.maxDuration - net.timer;
        const decay = net.timer / net.maxDuration;
        const amp = net.strength * 0.92;

        // Back net: local X = world X, local Y = world Y - halfGoalH, local +Z = world +Z
        this.deformNetPlane(
          net.backMesh,
          net.backBase,
          elapsed,
          decay,
          net.outwardSign,
          net.impactLocalX,
          net.impactLocalY - halfGoalH,
          amp,
          halfGoalW,
          halfGoalH
        );

        // Left & right side nets (rotated +PI/2 around Y -> local +Z points to world +X, local +X points to world -Z)
        const midZ = (net.lineZ + net.backZ) * 0.5;
        const localSideU = midZ - net.impactLocalZ;
        const localSideV = net.impactLocalY - halfGoalH;
        const leftBoost = net.impactLocalX < -halfGoalW * 0.35 ? 1.05 : 0.42;
        const rightBoost = net.impactLocalX > halfGoalW * 0.35 ? 1.05 : 0.42;
        this.deformNetPlane(
          net.leftMesh,
          net.leftBase,
          elapsed,
          decay,
          -1,
          localSideU,
          localSideV,
          amp * leftBoost,
          halfGoalD,
          halfGoalH
        );
        this.deformNetPlane(
          net.rightMesh,
          net.rightBase,
          elapsed,
          decay,
          1,
          localSideU,
          localSideV,
          amp * rightBoost,
          halfGoalD,
          halfGoalH
        );

        // Top roof net (rotated +PI/2 around X -> local +Z points to world -Y, so -1 pushes upward!)
        const topBoost = net.impactLocalY > this.config.goalHeight * 0.58 ? 0.85 : 0.32;
        this.deformNetPlane(
          net.topMesh,
          net.topBase,
          elapsed,
          decay,
          -1,
          net.impactLocalX,
          net.impactLocalZ - midZ,
          amp * topBoost,
          halfGoalW,
          halfGoalD
        );
      } else if (net.dirty) {
        this.restoreNetPlane(net.backMesh, net.backBase);
        this.restoreNetPlane(net.leftMesh, net.leftBase);
        this.restoreNetPlane(net.rightMesh, net.rightBase);
        this.restoreNetPlane(net.topMesh, net.topBase);
        net.dirty = false;
      }
    }

    // 2. Visible metallic woodwork vibration shake on post/crossbar impacts
    for (let i = 0; i < this.goalGroups.length; i++) {
      const grp = this.goalGroups[i];
      if (this.woodworkShakeTimers[i] > 0) {
        this.woodworkShakeTimers[i] = Math.max(0, this.woodworkShakeTimers[i] - dt);
        const p = this.woodworkShakeTimers[i] / 0.42;
        const amp = 0.068 * this.woodworkShakeAmp[i] * p * p;
        grp.position.set(
          Math.sin(this.stadiumTime * 88 + i) * amp,
          Math.cos(this.stadiumTime * 112 + i) * amp * 0.55,
          Math.sin(this.stadiumTime * 74 + i * 2) * amp
        );
      } else if (grp.position.x !== 0 || grp.position.y !== 0 || grp.position.z !== 0) {
        grp.position.set(0, 0, 0);
      }
    }

    // 3. Modular Stadium Architecture, LED Boards, Floodlights & 2-Draw-Call Instanced Crowd
    this.stadiumEnv.update(dt, ballPos);

    // Animate 4 bending corner flags (breeze flutter + ball brush bend)
    for (let i = 0; i < this.cornerFlags.length; i++) {
      const cf = this.cornerFlags[i];
      cf.cloth.rotation.y =
        (cf.x < 0 ? 0.3 : Math.PI - 0.3) + Math.sin(this.stadiumTime * 7.5 + i * 1.4) * 0.24;

      let targetBendX = 0;
      let targetBendZ = 0;
      if (ballPos) {
        const dx = cf.x - ballPos.x;
        const dz = cf.z - ballPos.z;
        const d = Math.hypot(dx, dz);
        if (d < 1.35 && d > 0.01) {
          const bendAmt = (1 - d / 1.35) * 0.62;
          targetBendX = (dz / d) * bendAmt;
          targetBendZ = -(dx / d) * bendAmt;
        }
      }
      const bendAlpha = 1 - Math.exp(-9 * dt);
      cf.bendX = THREE.MathUtils.lerp(cf.bendX, targetBendX, bendAlpha);
      cf.bendZ = THREE.MathUtils.lerp(cf.bendZ, targetBendZ, bendAlpha);
      cf.pivot.rotation.x = cf.bendX;
      cf.pivot.rotation.z = cf.bendZ;
    }
  }

  public dispose(): void {
    this.stadiumEnv.dispose();
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
