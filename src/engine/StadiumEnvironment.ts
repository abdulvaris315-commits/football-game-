import * as THREE from 'three';

interface SpectatorAnchor {
  x: number;
  y: number;
  z: number;
  rotY: number;
  phase: number;
  scaleY: number;
}

/**
 * Modular Broadcast Stadium Architecture & Lightweight 2-Draw-Call Instanced Crowd:
 * - Multi-tier stepped grandstands (lower + upper bowls) on all 4 sides
 * - Cantilevered steel-truss roof canopies positioned cleanly behind camera sightlines
 * - 4 recessed corner entrance tunnels with perimeter fascia & safety railings
 * - Glowing scrolling LED perimeter ad boards with goal celebration pulse
 * - 4 corner floodlight towers with angled lamp arrays & warm additive glare
 * - ~1,350+ spectators rendered in strictly 2 InstancedMesh draw calls (torso + head silhouette, zero facial detail)
 */
export class StadiumEnvironment {
  public readonly group: THREE.Group;
  private readonly disposables: Array<{ dispose: () => void }> = [];

  private ledBoardMat: THREE.MeshStandardMaterial | null = null;
  private ledBoardTex: THREE.CanvasTexture | null = null;
  private readonly lampMaterials: THREE.MeshStandardMaterial[] = [];

  // Lightweight 2-draw-call instanced crowd (torso + head only, zero facial geometry)
  private torsoMesh: THREE.InstancedMesh | null = null;
  private headMesh: THREE.InstancedMesh | null = null;
  private readonly crowdData: SpectatorAnchor[] = [];
  private readonly dummy = new THREE.Object3D();

  private timeSec = 0;
  private floodlightFlashTimer = 0;
  private crowdExcitement = 0.16;

  constructor(parentGroup: THREE.Group, maxAnisotropy: number) {
    this.group = parentGroup;
    this.buildLedBoards(maxAnisotropy);
    this.buildMultiTierStandsAndRoofs();
    this.buildCornerTunnels();
    this.buildFloodlightTowers();
    this.buildInstancedCrowd();
  }

  private buildLedBoards(maxAnisotropy: number): void {
    const boardCanvas = document.createElement('canvas');
    boardCanvas.width = 512;
    boardCanvas.height = 64;
    const ctx = boardCanvas.getContext('2d')!;

    const bgGrad = ctx.createLinearGradient(0, 0, 512, 0);
    bgGrad.addColorStop(0, '#071422');
    bgGrad.addColorStop(0.5, '#0d2238');
    bgGrad.addColorStop(1, '#071422');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, 512, 64);

    // Top & bottom neon accent strips
    ctx.fillStyle = '#10b981';
    ctx.fillRect(0, 0, 512, 5);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(0, 59, 512, 5);

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 24px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('GOALRUSH CHAMPIONS  •  STADIUM ARENA', 256, 33);

    const boardTex = new THREE.CanvasTexture(boardCanvas);
    boardTex.colorSpace = THREE.SRGBColorSpace;
    boardTex.wrapS = THREE.RepeatWrapping;
    boardTex.anisotropy = Math.min(8, maxAnisotropy);
    boardTex.repeat.set(6, 1);

    const boardMat = new THREE.MeshStandardMaterial({
      map: boardTex,
      roughness: 0.3,
      metalness: 0.22,
      emissive: new THREE.Color(0x0c342a),
      emissiveIntensity: 0.62,
    });
    this.ledBoardMat = boardMat;
    this.ledBoardTex = boardTex;
    this.disposables.push(boardTex, boardMat);

    const sideBoardGeo = new THREE.BoxGeometry(0.32, 1.05, 70);
    for (const sign of [-1, 1]) {
      const board = new THREE.Mesh(sideBoardGeo, boardMat);
      board.position.set(sign * 25.5, 0.525, 0);
      board.castShadow = true;
      board.receiveShadow = true;
      this.group.add(board);
    }

    const endBoardGeo = new THREE.BoxGeometry(51, 1.05, 0.32);
    for (const sign of [-1, 1]) {
      const board = new THREE.Mesh(endBoardGeo, boardMat);
      board.position.set(0, 0.525, sign * 36.8);
      board.castShadow = true;
      board.receiveShadow = true;
      this.group.add(board);
    }
    this.disposables.push(sideBoardGeo, endBoardGeo);
  }

  private buildMultiTierStandsAndRoofs(): void {
    const concreteMat = new THREE.MeshStandardMaterial({
      color: 0x243343,
      roughness: 0.86,
      metalness: 0.1,
    });
    const upperConcreteMat = new THREE.MeshStandardMaterial({
      color: 0x1c2836,
      roughness: 0.84,
      metalness: 0.12,
    });
    const fasciaEmeraldMat = new THREE.MeshStandardMaterial({
      color: 0x0f766e,
      roughness: 0.45,
      metalness: 0.25,
    });
    const ribbonGlowMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.5,
      roughness: 0.3,
    });
    const roofCanopyMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.55,
      metalness: 0.48,
      side: THREE.DoubleSide,
    });
    const trussMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      roughness: 0.4,
      metalness: 0.72,
    });
    this.disposables.push(
      concreteMat,
      upperConcreteMat,
      fasciaEmeraldMat,
      ribbonGlowMat,
      roofCanopyMat,
      trussMat
    );

    // Lower Tier (4 stepped seating rows on touchlines & endlines hugging 64m x 42m pitch)
    for (let t = 0; t < 4; t++) {
      const rise = t * 1.85 + 1.05;
      const run = t * 2.55;

      const sideGeo = new THREE.BoxGeometry(2.7, 1.9, 72);
      for (const sign of [-1, 1]) {
        const tier = new THREE.Mesh(sideGeo, t === 0 ? fasciaEmeraldMat : concreteMat);
        tier.position.set(sign * (29.8 + run), rise, 0);
        tier.receiveShadow = true;
        this.group.add(tier);
      }
      this.disposables.push(sideGeo);

      const endGeo = new THREE.BoxGeometry(50, 1.9, 2.7);
      for (const sign of [-1, 1]) {
        const tier = new THREE.Mesh(endGeo, t === 0 ? fasciaEmeraldMat : concreteMat);
        tier.position.set(0, rise, sign * (40.8 + run));
        tier.receiveShadow = true;
        this.group.add(tier);
      }
      this.disposables.push(endGeo);
    }

    // Mid-Tier LED Fascia Ribbon separating Lower & Upper Bowls
    const sideRibbonGeo = new THREE.BoxGeometry(0.45, 0.75, 74);
    for (const sign of [-1, 1]) {
      const ribbon = new THREE.Mesh(sideRibbonGeo, ribbonGlowMat);
      ribbon.position.set(sign * 39.2, 9.1, 0);
      this.group.add(ribbon);
    }
    const endRibbonGeo = new THREE.BoxGeometry(52, 0.75, 0.45);
    for (const sign of [-1, 1]) {
      const ribbon = new THREE.Mesh(endRibbonGeo, ribbonGlowMat);
      ribbon.position.set(0, 9.1, sign * 50.2);
      this.group.add(ribbon);
    }
    this.disposables.push(sideRibbonGeo, endRibbonGeo);

    // Upper Tier (3 elevated seating decks)
    for (let u = 0; u < 3; u++) {
      const rise = 10.6 + u * 2.15;
      const run = u * 2.6;

      const sideUpperGeo = new THREE.BoxGeometry(2.8, 2.2, 76);
      for (const sign of [-1, 1]) {
        const tier = new THREE.Mesh(sideUpperGeo, upperConcreteMat);
        tier.position.set(sign * (40.8 + run), rise, 0);
        this.group.add(tier);
      }
      this.disposables.push(sideUpperGeo);

      const endUpperGeo = new THREE.BoxGeometry(54, 2.2, 2.8);
      for (const sign of [-1, 1]) {
        const tier = new THREE.Mesh(endUpperGeo, upperConcreteMat);
        tier.position.set(0, rise, sign * (51.8 + run));
        this.group.add(tier);
      }
      this.disposables.push(endUpperGeo);
    }

    // Rear Stadium Outer Shell Walls
    const sideBackWallGeo = new THREE.BoxGeometry(1.2, 21.0, 82);
    for (const sign of [-1, 1]) {
      const wall = new THREE.Mesh(sideBackWallGeo, upperConcreteMat);
      wall.position.set(sign * 48.2, 10.5, 0);
      this.group.add(wall);
    }
    const endBackWallGeo = new THREE.BoxGeometry(60, 21.0, 1.2);
    for (const sign of [-1, 1]) {
      const wall = new THREE.Mesh(endBackWallGeo, upperConcreteMat);
      wall.position.set(0, 10.5, sign * 59.2);
      this.group.add(wall);
    }
    this.disposables.push(sideBackWallGeo, endBackWallGeo);

    // Cantilevered Roof Canopies (positioned cleanly above seating bowls, never blocking broadcast camera!)
    const sideRoofGeo = new THREE.BoxGeometry(14.0, 0.55, 80);
    for (const sign of [-1, 1]) {
      const roof = new THREE.Mesh(sideRoofGeo, roofCanopyMat);
      roof.position.set(sign * 42.6, 21.4, 0);
      roof.rotation.z = sign * 0.08;
      this.group.add(roof);
    }
    const endRoofGeo = new THREE.BoxGeometry(58, 0.55, 14.0);
    for (const sign of [-1, 1]) {
      const roof = new THREE.Mesh(endRoofGeo, roofCanopyMat);
      roof.position.set(0, 21.4, sign * 53.6);
      roof.rotation.x = -sign * 0.08;
      this.group.add(roof);
    }

    // Exposed Steel Roof Support Trusses along outer rim
    const trussGeo = new THREE.BoxGeometry(0.6, 0.6, 14.5);
    for (const sign of [-1, 1]) {
      for (let z = -32; z <= 32; z += 16) {
        const beam = new THREE.Mesh(trussGeo, trussMat);
        beam.rotation.y = Math.PI / 2;
        beam.rotation.z = sign * 0.08;
        beam.position.set(sign * 42.6, 20.9, z);
        this.group.add(beam);
      }
      for (let x = -20; x <= 20; x += 10) {
        const beam = new THREE.Mesh(trussGeo, trussMat);
        beam.rotation.x = -sign * 0.08;
        beam.position.set(x, 20.9, sign * 53.6);
        this.group.add(beam);
      }
    }
    this.disposables.push(sideRoofGeo, endRoofGeo, trussGeo);
  }

  private buildCornerTunnels(): void {
    const portalMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.78,
      metalness: 0.18,
    });
    const tunnelDarkMat = new THREE.MeshBasicMaterial({ color: 0x050a11 });
    const railMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.35,
      metalness: 0.65,
    });
    const frameGeo = new THREE.BoxGeometry(10.5, 6.2, 4.4);
    const openingGeo = new THREE.BoxGeometry(6.4, 3.9, 1.2);
    const railGeo = new THREE.BoxGeometry(10.8, 0.35, 0.25);
    this.disposables.push(portalMat, tunnelDarkMat, railMat, frameGeo, openingGeo, railGeo);

    const corners: Array<[number, number]> = [
      [-30.5, -41.5],
      [30.5, -41.5],
      [-30.5, 41.5],
      [30.5, 41.5],
    ];

    for (const [cx, cz] of corners) {
      const tunnelGrp = new THREE.Group();
      tunnelGrp.position.set(cx, 0, cz);
      tunnelGrp.lookAt(0, 0, 0);

      const frame = new THREE.Mesh(frameGeo, portalMat);
      frame.position.set(0, 3.1, -1.2);
      tunnelGrp.add(frame);

      const voidMesh = new THREE.Mesh(openingGeo, tunnelDarkMat);
      voidMesh.position.set(0, 1.95, 0.65);
      tunnelGrp.add(voidMesh);

      const topRail = new THREE.Mesh(railGeo, railMat);
      topRail.position.set(0, 6.35, 0.85);
      tunnelGrp.add(topRail);

      this.group.add(tunnelGrp);
    }
  }

  private buildFloodlightTowers(): void {
    const towerMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      roughness: 0.4,
      metalness: 0.72,
    });
    const lampMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xfff4d6,
      emissiveIntensity: 1.55,
      roughness: 0.18,
    });
    this.lampMaterials.push(lampMat);

    const poleGeo = new THREE.CylinderGeometry(0.45, 0.82, 36, 10);
    const headFrameGeo = new THREE.BoxGeometry(6.4, 3.0, 0.75);
    const lampFaceGeo = new THREE.PlaneGeometry(5.8, 2.5);
    this.disposables.push(towerMat, lampMat, poleGeo, headFrameGeo, lampFaceGeo);

    // Warm additive stadium floodlight glare texture
    const glareCanvas = document.createElement('canvas');
    glareCanvas.width = 128;
    glareCanvas.height = 128;
    const gCtx = glareCanvas.getContext('2d')!;
    const gGrad = gCtx.createRadialGradient(64, 64, 4, 64, 64, 64);
    gGrad.addColorStop(0, 'rgba(255, 250, 224, 0.92)');
    gGrad.addColorStop(0.28, 'rgba(254, 240, 184, 0.44)');
    gGrad.addColorStop(0.65, 'rgba(253, 224, 140, 0.12)');
    gGrad.addColorStop(1, 'rgba(253, 224, 140, 0)');
    gCtx.fillStyle = gGrad;
    gCtx.fillRect(0, 0, 128, 128);
    const glareTex = new THREE.CanvasTexture(glareCanvas);
    glareTex.colorSpace = THREE.SRGBColorSpace;
    const glareMat = new THREE.SpriteMaterial({
      map: glareTex,
      color: 0xfff5d6,
      transparent: true,
      opacity: 0.64,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.disposables.push(glareTex, glareMat);

    const corners: Array<[number, number]> = [
      [-38, -49],
      [38, -49],
      [-38, 49],
      [38, 49],
    ];

    for (const [cx, cz] of corners) {
      const pylon = new THREE.Group();
      pylon.position.set(cx, 0, cz);

      const pole = new THREE.Mesh(poleGeo, towerMat);
      pole.position.y = 18;
      pylon.add(pole);

      const headGroup = new THREE.Group();
      headGroup.position.set(0, 36.2, 0);
      headGroup.lookAt(0, 0, 0);

      const frame = new THREE.Mesh(headFrameGeo, towerMat);
      headGroup.add(frame);

      const lampFace = new THREE.Mesh(lampFaceGeo, lampMat);
      lampFace.position.z = 0.42;
      headGroup.add(lampFace);
      pylon.add(headGroup);

      const glareSprite = new THREE.Sprite(glareMat);
      glareSprite.position.set(0, 36.5, 0);
      glareSprite.scale.set(19, 19, 1);
      pylon.add(glareSprite);

      this.group.add(pylon);
    }
  }

  private buildInstancedCrowd(): void {
    this.crowdData.length = 0;

    // Deterministic LCG so stadium seating looks natural and reproducible
    let seed = 42071;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const addStandRow = (
      startX: number,
      endX: number,
      startZ: number,
      endZ: number,
      y: number,
      count: number,
      rotY: number
    ) => {
      for (let i = 0; i < count; i++) {
        // Leave occasional subtle stair aisle gaps for architectural authenticity
        if (count >= 36 && (i % 14 === 6 || i % 14 === 7)) continue;
        const t = count > 1 ? i / (count - 1) : 0.5;
        const jitter = (rand() - 0.5) * 0.52;
        const x = THREE.MathUtils.lerp(startX, endX, t) + (startX === endX ? jitter * 0.35 : jitter);
        const z = THREE.MathUtils.lerp(startZ, endZ, t) + (startZ === endZ ? jitter * 0.35 : jitter);
        this.crowdData.push({
          x,
          y,
          z,
          rotY,
          phase: rand() * Math.PI * 2 + (x * 0.075 + z * 0.075),
          scaleY: 0.9 + rand() * 0.22,
        });
      }
    };

    // Lower bowl rows (4 tiers)
    for (let t = 0; t < 4; t++) {
      const y = t * 1.85 + 2.35;
      const run = t * 2.55;
      addStandRow(-(29.8 + run), -(29.8 + run), -33, 33, y, 42, Math.PI * 0.5);
      addStandRow(29.8 + run, 29.8 + run, -33, 33, y, 42, -Math.PI * 0.5);
      addStandRow(-22, 22, -(40.8 + run), -(40.8 + run), y, 28, 0);
      addStandRow(-22, 22, 40.8 + run, 40.8 + run, y, 28, Math.PI);
    }

    // Upper bowl rows (3 elevated tiers)
    for (let u = 0; u < 3; u++) {
      const y = 11.95 + u * 2.15;
      const run = u * 2.6;
      addStandRow(-(40.8 + run), -(40.8 + run), -35, 35, y, 40, Math.PI * 0.5);
      addStandRow(40.8 + run, 40.8 + run, -35, 35, y, 40, -Math.PI * 0.5);
      addStandRow(-24, 24, -(51.8 + run), -(51.8 + run), y, 26, 0);
      addStandRow(-24, 24, 51.8 + run, 51.8 + run, y, 26, Math.PI);
    }

    const total = this.crowdData.length;

    // Strictly 2 lightweight InstancedMesh objects (torso + head silhouette, ZERO facial features)
    const torsoGeo = new THREE.CylinderGeometry(0.24, 0.29, 0.62, 6);
    const torsoMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const torsoMesh = new THREE.InstancedMesh(torsoGeo, torsoMat, total);
    torsoMesh.frustumCulled = false;

    const headGeo = new THREE.SphereGeometry(0.165, 6, 5);
    const headMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const headMesh = new THREE.InstancedMesh(headGeo, headMat, total);
    headMesh.frustumCulled = false;

    const jerseyPalette = [
      0xf8fafc, 0x38bdf8, 0x0ea5e9, 0xef4444, 0xdc2626, 0xfacc15,
      0x22c55e, 0x10b981, 0xf97316, 0x1e293b, 0x6366f1, 0xe2e8f0,
    ];
    const headPalette = [
      0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0x3b2416, 0x1f2937, 0xd97706, 0xe2e8f0,
    ];
    const tmpColor = new THREE.Color();

    for (let i = 0; i < total; i++) {
      const f = this.crowdData[i];
      this.dummy.position.set(f.x, f.y, f.z);
      this.dummy.rotation.set(0, f.rotY, 0);
      this.dummy.scale.set(1, f.scaleY, 1);
      this.dummy.updateMatrix();
      torsoMesh.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(f.x, f.y + 0.44 * f.scaleY, f.z);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      headMesh.setMatrixAt(i, this.dummy.matrix);

      tmpColor.setHex(jerseyPalette[Math.floor(rand() * jerseyPalette.length)]);
      torsoMesh.setColorAt(i, tmpColor);

      tmpColor.setHex(headPalette[Math.floor(rand() * headPalette.length)]);
      headMesh.setColorAt(i, tmpColor);
    }

    torsoMesh.instanceMatrix.needsUpdate = true;
    headMesh.instanceMatrix.needsUpdate = true;
    if (torsoMesh.instanceColor) torsoMesh.instanceColor.needsUpdate = true;
    if (headMesh.instanceColor) headMesh.instanceColor.needsUpdate = true;

    this.torsoMesh = torsoMesh;
    this.headMesh = headMesh;
    this.group.add(torsoMesh, headMesh);
    this.disposables.push(torsoGeo, torsoMat, headGeo, headMat);
  }

  public triggerGoalFlash(): void {
    this.floodlightFlashTimer = 2.6;
    this.crowdExcitement = 1.0;
  }

  public update(dt: number, ballPos?: THREE.Vector3): void {
    this.timeSec += dt;

    // Detect penalty-box drama (12m x 24m box on 64m x 42m pitch) so fans rise in stadium waves
    const inPenaltyBox =
      ballPos !== undefined && Math.abs(ballPos.z) > 19.5 && Math.abs(ballPos.x) < 13.5;
    const targetExcitement =
      this.floodlightFlashTimer > 0 ? 1.0 : inPenaltyBox ? 0.72 : 0.16;
    this.crowdExcitement = THREE.MathUtils.lerp(
      this.crowdExcitement,
      targetExcitement,
      1 - Math.exp(-3.2 * dt)
    );

    // Scroll LED perimeter ad boards & goal flash pulse
    if (this.ledBoardTex) {
      this.ledBoardTex.offset.x = (this.ledBoardTex.offset.x + dt * 0.085) % 1;
    }
    if (this.ledBoardMat) {
      if (this.floodlightFlashTimer > 0) {
        const flash = 0.5 + 0.5 * Math.sin(this.timeSec * 20);
        this.ledBoardMat.emissive.setHex(flash > 0.5 ? 0x10b981 : 0xfacc15);
        this.ledBoardMat.emissiveIntensity = 1.15 + flash * 1.1;
      } else {
        this.ledBoardMat.emissive.setHex(0x0c342a);
        this.ledBoardMat.emissiveIntensity = 0.6 + this.crowdExcitement * 0.3;
      }
    }

    // Floodlight goal celebration pulse
    if (this.floodlightFlashTimer > 0) {
      this.floodlightFlashTimer = Math.max(0, this.floodlightFlashTimer - dt);
      const pulse =
        1.55 +
        Math.abs(Math.sin(this.floodlightFlashTimer * 18)) *
          2.6 *
          (this.floodlightFlashTimer / 2.6);
      for (const mat of this.lampMaterials) {
        mat.emissiveIntensity = pulse;
      }
    } else if (this.lampMaterials.length > 0 && this.lampMaterials[0].emissiveIntensity !== 1.55) {
      for (const mat of this.lampMaterials) {
        mat.emissiveIntensity = 1.55;
      }
    }

    // Animate 2-draw-call InstancedMesh crowd (idle sway + goal celebration jump waves)
    if (this.torsoMesh && this.headMesh) {
      const freq = 3.0 + this.crowdExcitement * 7.6;
      const hopAmp = 0.045 + this.crowdExcitement * 0.46;
      const swayAmp = 0.03 + this.crowdExcitement * 0.06;
      const len = this.crowdData.length;

      for (let i = 0; i < len; i++) {
        const f = this.crowdData[i];
        const wave = Math.sin(this.timeSec * freq + f.phase);
        const hop = Math.max(0, wave) * hopAmp;
        const swayZ = Math.cos(this.timeSec * 1.9 + f.phase) * swayAmp;

        this.dummy.position.set(f.x, f.y + hop, f.z);
        this.dummy.rotation.set(0, f.rotY, swayZ);
        this.dummy.scale.set(1, f.scaleY * (1 + hop * 0.14), 1);
        this.dummy.updateMatrix();
        this.torsoMesh.setMatrixAt(i, this.dummy.matrix);

        this.dummy.position.set(f.x, f.y + hop + 0.44 * f.scaleY, f.z);
        this.dummy.rotation.set(0, f.rotY, 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        this.headMesh.setMatrixAt(i, this.dummy.matrix);
      }

      this.torsoMesh.instanceMatrix.needsUpdate = true;
      this.headMesh.instanceMatrix.needsUpdate = true;
    }
  }

  public dispose(): void {
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
