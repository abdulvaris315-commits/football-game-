import * as THREE from 'three';
import {
  getPlayerIdentity,
  type DetailedHairStyle,
  type FacialHairStyle,
  type PlayerIdentityProfile,
} from './PlayerIdentityConfig';
import type { ClubDefinition, ClubPlayerSpec, HairstyleId, PlayerRole } from './types';

export interface HumanoidRigPivots {
  rootGroup: THREE.Group;
  pelvisGroup: THREE.Group;
  torsoGroup: THREE.Group;
  neckGroup: THREE.Group;
  leftShoulderPivot: THREE.Group;
  leftElbowPivot: THREE.Group;
  rightShoulderPivot: THREE.Group;
  rightElbowPivot: THREE.Group;
  leftHipPivot: THREE.Group;
  leftKneePivot: THREE.Group;
  leftAnklePivot: THREE.Group;
  rightHipPivot: THREE.Group;
  rightKneePivot: THREE.Group;
  rightAnklePivot: THREE.Group;
}

export interface HumanoidInitialOptions {
  fullName: string;
  squadNumber: number;
  role: PlayerRole;
  primaryColor: number;
  shortsColor: number;
  trimColor: number;
  bootColor: number;
  gloveColor: number;
  hairstyle: HairstyleId;
  hairColor: number;
}

/**
 * Shared unit LatheGeometries created once and reused across all 14 players
 * for 60 FPS GPU efficiency with realistic anatomical silhouettes.
 */
interface SharedAnatomicalGeos {
  torso: THREE.BufferGeometry;
  pelvisShorts: THREE.BufferGeometry;
  upperArmSleeve: THREE.BufferGeometry;
  lowerUpperArm: THREE.BufferGeometry;
  forearm: THREE.BufferGeometry;
  thighShort: THREE.BufferGeometry;
  thighSkin: THREE.BufferGeometry;
  calfSock: THREE.BufferGeometry;
  kneeSkin: THREE.BufferGeometry;
  headBase: THREE.BufferGeometry;
  neck: THREE.BufferGeometry;
  ear: THREE.BufferGeometry;
  hand: THREE.BufferGeometry;
  glove: THREE.BufferGeometry;
  bootUpper: THREE.BufferGeometry;
  bootSole: THREE.BufferGeometry;
  bootStripe: THREE.BufferGeometry;
}

let _sharedGeos: SharedAnatomicalGeos | null = null;

function createLatheFromProfile(points: Array<[number, number]>, segments = 14): THREE.LatheGeometry {
  const vecs = points.map(([r, y]) => new THREE.Vector2(r, y));
  const geo = new THREE.LatheGeometry(vecs, segments);
  geo.computeVertexNormals();
  return geo;
}

function getSharedGeos(): SharedAnatomicalGeos {
  if (_sharedGeos) return _sharedGeos;

  // Sculpted athletic torso (y = 0.00 waist -> y = 0.50 collar/traps), flattened front-to-back into chest oval
  const torso = createLatheFromProfile(
    [
      [0.01, 0.0],
      [0.148, 0.02],
      [0.145, 0.12],
      [0.158, 0.24],
      [0.188, 0.36],
      [0.194, 0.43],
      [0.138, 0.48],
      [0.078, 0.505],
      [0.01, 0.508],
    ],
    18
  );
  torso.scale(1.12, 1.0, 0.72); // athletic chest breadth, natural front/back depth

  // Pelvis & fitted athletic shorts waist
  const pelvisShorts = createLatheFromProfile(
    [
      [0.01, -0.105],
      [0.146, -0.095],
      [0.158, -0.02],
      [0.154, 0.055],
      [0.142, 0.095],
      [0.01, 0.1],
    ],
    16
  );
  pelvisShorts.scale(1.08, 1.0, 0.78);

  // Short-sleeve jersey shoulder + upper deltoid (local y: +0.04 down to -0.16)
  const upperArmSleeve = createLatheFromProfile(
    [
      [0.056, -0.16],
      [0.064, -0.08],
      [0.072, -0.01],
      [0.062, 0.038],
      [0.01, 0.052],
    ],
    12
  );

  // Bare bicep/tricep lower half (y: -0.15 down to -0.285)
  const lowerUpperArm = createLatheFromProfile(
    [
      [0.045, -0.285],
      [0.052, -0.22],
      [0.057, -0.15],
    ],
    12
  );

  // Sculpted tapered forearm (elbow 0 -> wrist -0.245)
  const forearm = createLatheFromProfile(
    [
      [0.032, -0.245],
      [0.039, -0.16],
      [0.048, -0.06],
      [0.047, 0.0],
      [0.01, 0.015],
    ],
    12
  );

  // Fitted shorts leg cuff (hip 0 down to -0.25)
  const thighShort = createLatheFromProfile(
    [
      [0.082, -0.25],
      [0.09, -0.14],
      [0.096, -0.03],
      [0.082, 0.04],
      [0.01, 0.055],
    ],
    14
  );

  // Muscular lower thigh / quad above knee (-0.23 down to -0.43)
  const thighSkin = createLatheFromProfile(
    [
      [0.058, -0.435],
      [0.068, -0.34],
      [0.079, -0.23],
    ],
    12
  );

  // Anatomical kneecap joint
  const kneeSkin = new THREE.SphereGeometry(0.058, 12, 10);

  // Tapered calf + team sock + shin guard contour (knee -0.03 down to ankle -0.425)
  const calfSock = createLatheFromProfile(
    [
      [0.042, -0.425],
      [0.048, -0.33],
      [0.066, -0.21],
      [0.069, -0.13],
      [0.058, -0.035],
      [0.054, -0.01],
    ],
    14
  );

  // Sculpted anatomical cranium + jaw + chin (centered roughly at y=0, height ~0.24m)
  const headBase = createLatheFromProfile(
    [
      [0.004, -0.122], // chin tip
      [0.052, -0.105], // jawline
      [0.078, -0.062], // lower cheeks
      [0.089, -0.01], // cheekbones
      [0.093, 0.042], // temples
      [0.089, 0.085], // forehead
      [0.066, 0.114], // upper crown
      [0.028, 0.126],
      [0.002, 0.13],
    ],
    18
  );
  headBase.scale(0.96, 1.0, 1.06);

  const neck = createLatheFromProfile(
    [
      [0.068, -0.01],
      [0.056, 0.045],
      [0.054, 0.1],
    ],
    12
  );

  const ear = new THREE.SphereGeometry(0.022, 8, 8);
  ear.scale(0.55, 1.35, 0.85);

  const hand = new THREE.BoxGeometry(0.048, 0.086, 0.068);
  const glove = new THREE.BoxGeometry(0.078, 0.115, 0.095);

  // Sculpted football boot (rounded forefoot + heel counter + soleplate)
  const bootUpper = new THREE.BoxGeometry(0.094, 0.074, 0.255);
  const bootSole = new THREE.BoxGeometry(0.098, 0.022, 0.262);
  const bootStripe = new THREE.BoxGeometry(0.098, 0.022, 0.14);

  _sharedGeos = {
    torso,
    pelvisShorts,
    upperArmSleeve,
    lowerUpperArm,
    forearm,
    thighShort,
    thighSkin,
    calfSock,
    kneeSkin,
    headBase,
    neck,
    ear,
    hand,
    glove,
    bootUpper,
    bootSole,
    bootStripe,
  };
  return _sharedGeos;
}

function getContrastTextColor(hexColor: number): string {
  const c = new THREE.Color(hexColor);
  const lum = 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
  return lum > 0.62 ? '#0f172a' : '#ffffff';
}

function hexNumToCss(hex: number): string {
  return `#${hex.toString(16).padStart(6, '0')}`;
}

/**
 * Generates a crisp club jersey CanvasTexture with subtle fabric shading,
 * chest accent band, and sharp back squad number legible from broadcast cameras.
 */
function createJerseyTexture(
  primaryHex: number,
  trimHex: number,
  squadNumber: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const baseCss = hexNumToCss(primaryHex);
  const trimCss = hexNumToCss(trimHex);
  const numCss = getContrastTextColor(primaryHex);

  ctx.fillStyle = baseCss;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle vertical jersey weave stripes
  ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
  for (let x = 0; x < 256; x += 16) {
    ctx.fillRect(x, 0, 6, 256);
  }

  // Collar trim band at top UV edge
  ctx.fillStyle = trimCss;
  ctx.fillRect(0, 0, 256, 18);

  // Side flank accent stripes
  ctx.fillStyle = trimCss;
  ctx.fillRect(0, 42, 10, 190);
  ctx.fillRect(122, 42, 12, 190);
  ctx.fillRect(246, 42, 10, 190);

  // In LatheGeometry (angle 0 -> +X, PI/2 -> -Z back, PI -> -X, 3PI/2 -> +Z front):
  // Back center sits at u ~ 0.75 (x = 192) or u ~ 0.25 (x = 64).
  // Specifically for Three.js LatheGeometry: x = r*sin(phi), z = r*cos(phi), phi = u * 2*PI.
  // So u = 0.0 -> +Z (front!), u = 0.5 -> -Z (back!).
  // Front chest crest badge & mini number at u = 0 / 1 (x = 0/256)
  // Back large squad number centered cleanly at u = 0.5 (x = 128)!
  ctx.save();
  ctx.fillStyle = numCss;
  ctx.font = '900 84px "Barlow Condensed", "Chakra Petch", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 5;
  ctx.strokeStyle = numCss === '#ffffff' ? 'rgba(15,23,42,0.45)' : 'rgba(255,255,255,0.45)';
  const numStr = String(squadNumber);
  ctx.strokeText(numStr, 128, 128);
  ctx.fillText(numStr, 128, 128);
  ctx.restore();

  // Small front chest club trim stripe near u = 0 and u = 1
  ctx.fillStyle = trimCss;
  ctx.fillRect(0, 88, 22, 10);
  ctx.fillRect(234, 88, 22, 10);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Sculpted Anatomical 3D Humanoid Footballer Builder.
 * Attaches all anatomical body parts, fitted kit with squad number, distinct sculpted face,
 * 3D volumetric hairstyle, and 3D facial hair directly onto StickmanPlayer's existing bone pivots.
 */
export class HumanoidPlayerMesh {
  private readonly pivots: HumanoidRigPivots;
  private readonly jerseyMat: THREE.MeshStandardMaterial;
  private readonly sleeveMat: THREE.MeshStandardMaterial;
  private readonly shortsMat: THREE.MeshStandardMaterial;
  private readonly trimMat: THREE.MeshStandardMaterial;
  private readonly sockMat: THREE.MeshStandardMaterial;
  private readonly bootMat: THREE.MeshStandardMaterial;
  private readonly gloveMat: THREE.MeshStandardMaterial;
  private readonly skinMat: THREE.MeshStandardMaterial;
  private readonly armSkinMat: THREE.MeshStandardMaterial;
  private readonly hairMat: THREE.MeshStandardMaterial;
  private readonly beardMat: THREE.MeshStandardMaterial;
  private readonly eyeWhiteMat: THREE.MeshStandardMaterial;
  private readonly irisMat: THREE.MeshStandardMaterial;
  private readonly lipMat: THREE.MeshStandardMaterial;
  private readonly soleMat: THREE.MeshStandardMaterial;

  private jerseyTex: THREE.CanvasTexture | null = null;
  private headContainer = new THREE.Group();
  private headMesh!: THREE.Mesh;
  private faceFeaturesGroup = new THREE.Group();
  private hairGroup: THREE.Group | null = null;
  private facialHairGroup: THREE.Group | null = null;

  private leftHandMesh!: THREE.Mesh;
  private rightHandMesh!: THREE.Mesh;
  private leftGloveMesh!: THREE.Mesh;
  private rightGloveMesh!: THREE.Mesh;
  private torsoMesh!: THREE.Mesh;
  private leftThighGroup = new THREE.Group();
  private rightThighGroup = new THREE.Group();

  private readonly dynamicDisposables: Array<{ dispose: () => void }> = [];
  private readonly baseMaterials: Array<{ dispose: () => void }> = [];

  constructor(pivots: HumanoidRigPivots, opts: HumanoidInitialOptions) {
    this.pivots = pivots;
    const identity = getPlayerIdentity(opts.fullName, opts.hairstyle, opts.hairColor);

    const effectivePrimary = identity.allBlackGkKit && opts.role === 'GK' ? 0x111317 : opts.primaryColor;
    const effectiveShorts = identity.allBlackGkKit && opts.role === 'GK' ? 0x0c0e12 : opts.shortsColor;
    const effectiveTrim = identity.allBlackGkKit && opts.role === 'GK' ? 0x334155 : opts.trimColor;

    this.jerseyTex = createJerseyTexture(effectivePrimary, effectiveTrim, opts.squadNumber);
    this.jerseyMat = new THREE.MeshStandardMaterial({
      map: this.jerseyTex,
      roughness: 0.56,
      metalness: 0.04,
    });
    this.sleeveMat = new THREE.MeshStandardMaterial({
      color: effectivePrimary,
      roughness: 0.56,
      metalness: 0.04,
    });
    this.shortsMat = new THREE.MeshStandardMaterial({
      color: effectiveShorts,
      roughness: 0.62,
      metalness: 0.03,
    });
    this.trimMat = new THREE.MeshStandardMaterial({
      color: effectiveTrim,
      roughness: 0.45,
      metalness: 0.1,
    });
    this.sockMat = new THREE.MeshStandardMaterial({
      color: effectivePrimary,
      roughness: 0.68,
      metalness: 0.02,
    });
    this.bootMat = new THREE.MeshStandardMaterial({
      color: opts.bootColor,
      roughness: 0.34,
      metalness: 0.18,
    });
    this.gloveMat = new THREE.MeshStandardMaterial({
      color: opts.gloveColor,
      roughness: 0.44,
      metalness: 0.06,
    });
    this.skinMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(identity.skinTone),
      roughness: 0.62,
      metalness: 0.02,
    });
    this.armSkinMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(identity.skinTone),
      roughness: 0.62,
      metalness: 0.02,
    });
    this.hairMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(identity.hairColor),
      roughness: 0.72,
      metalness: 0.04,
    });
    this.beardMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(identity.beardColor ?? identity.hairColor),
      roughness: 0.78,
      metalness: 0.02,
    });
    this.eyeWhiteMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.25,
      metalness: 0.0,
    });
    this.irisMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.2,
      metalness: 0.05,
    });
    this.lipMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(identity.skinTone).multiplyScalar(0.8),
      roughness: 0.52,
      metalness: 0.02,
    });
    this.soleMat = new THREE.MeshStandardMaterial({
      color: 0x111827,
      roughness: 0.75,
      metalness: 0.1,
    });

    this.baseMaterials.push(
      this.jerseyMat,
      this.sleeveMat,
      this.shortsMat,
      this.trimMat,
      this.sockMat,
      this.bootMat,
      this.gloveMat,
      this.skinMat,
      this.armSkinMat,
      this.hairMat,
      this.beardMat,
      this.eyeWhiteMat,
      this.irisMat,
      this.lipMat,
      this.soleMat
    );

    this.buildBodyHierarchy(opts.role === 'GK');
    this.applyIdentityVisuals(identity, opts.role === 'GK');
  }

  private buildBodyHierarchy(isGK: boolean): void {
    const g = getSharedGeos();
    const p = this.pivots;

    // Preserve exact bone pivot positions expected by StickmanPlayer's animation engine
    p.pelvisGroup.position.set(0, 0.94, 0);
    p.rootGroup.add(p.pelvisGroup);

    // 1. Pelvis / Shorts Waist
    const pelvisMesh = new THREE.Mesh(g.pelvisShorts, this.shortsMat);
    pelvisMesh.castShadow = true;
    pelvisMesh.receiveShadow = true;
    p.pelvisGroup.add(pelvisMesh);

    // 2. Sculpted Athletic Torso + Fitted Jersey
    p.torsoGroup.position.set(0, 0.06, 0);
    p.pelvisGroup.add(p.torsoGroup);

    this.torsoMesh = new THREE.Mesh(g.torso, this.jerseyMat);
    this.torsoMesh.castShadow = true;
    this.torsoMesh.receiveShadow = true;
    p.torsoGroup.add(this.torsoMesh);

    // Collar trim ring at base of neck
    const collarGeo = new THREE.TorusGeometry(0.08, 0.015, 8, 18);
    const collarMesh = new THREE.Mesh(collarGeo, this.trimMat);
    collarMesh.rotation.x = Math.PI / 2;
    collarMesh.position.y = 0.495;
    p.torsoGroup.add(collarMesh);
    this.baseMaterials.push(collarGeo);

    // 3. Neck & Sculpted Head Pivot
    p.neckGroup.position.set(0, 0.52, 0);
    p.torsoGroup.add(p.neckGroup);

    const neckMesh = new THREE.Mesh(g.neck, this.skinMat);
    neckMesh.position.y = -0.02;
    neckMesh.castShadow = true;
    p.neckGroup.add(neckMesh);

    this.headContainer.position.set(0, 0.175, 0.008);
    p.neckGroup.add(this.headContainer);

    this.headMesh = new THREE.Mesh(g.headBase, this.skinMat);
    this.headMesh.castShadow = true;
    this.headMesh.receiveShadow = true;
    this.headContainer.add(this.headMesh);

    // Left & Right Ears
    const leftEar = new THREE.Mesh(g.ear, this.skinMat);
    leftEar.position.set(-0.088, 0.004, -0.004);
    const rightEar = new THREE.Mesh(g.ear, this.skinMat);
    rightEar.position.set(0.088, 0.004, -0.004);
    this.headContainer.add(leftEar, rightEar);

    this.headContainer.add(this.faceFeaturesGroup);

    // 4. Sculpted Arms (Left & Right) — Exact pivots at (±0.215, 0.44, 0) & elbow (0, -0.28, 0)
    const buildArm = (side: -1 | 1, shoulderPivot: THREE.Group, elbowPivot: THREE.Group) => {
      shoulderPivot.position.set(side * 0.215, 0.44, 0);
      p.torsoGroup.add(shoulderPivot);

      const sleeve = new THREE.Mesh(g.upperArmSleeve, this.sleeveMat);
      sleeve.castShadow = true;
      shoulderPivot.add(sleeve);

      const bicep = new THREE.Mesh(g.lowerUpperArm, this.armSkinMat);
      bicep.castShadow = true;
      shoulderPivot.add(bicep);

      elbowPivot.position.set(0, -0.28, 0);
      shoulderPivot.add(elbowPivot);

      const forearmMesh = new THREE.Mesh(g.forearm, this.armSkinMat);
      forearmMesh.castShadow = true;
      elbowPivot.add(forearmMesh);

      const handMesh = new THREE.Mesh(g.hand, this.skinMat);
      handMesh.position.set(0, -0.275, 0.008);
      handMesh.castShadow = true;
      handMesh.visible = !isGK;
      elbowPivot.add(handMesh);

      const gloveMesh = new THREE.Mesh(g.glove, this.gloveMat);
      gloveMesh.position.set(0, -0.28, 0.012);
      gloveMesh.castShadow = true;
      gloveMesh.visible = isGK;
      elbowPivot.add(gloveMesh);

      if (side === -1) {
        this.leftHandMesh = handMesh;
        this.leftGloveMesh = gloveMesh;
      } else {
        this.rightHandMesh = handMesh;
        this.rightGloveMesh = gloveMesh;
      }
    };

    buildArm(-1, p.leftShoulderPivot, p.leftElbowPivot);
    buildArm(1, p.rightShoulderPivot, p.rightElbowPivot);

    // 5. Sculpted Legs (Left & Right) — Exact pivots at hip (±0.115, -0.02, 0), knee (0, -0.44, 0), ankle (0, -0.43, 0)
    const buildLeg = (
      side: -1 | 1,
      hipPivot: THREE.Group,
      kneePivot: THREE.Group,
      anklePivot: THREE.Group,
      thighGroup: THREE.Group
    ) => {
      hipPivot.position.set(side * 0.115, -0.02, 0);
      p.pelvisGroup.add(hipPivot);

      const shortsLeg = new THREE.Mesh(g.thighShort, this.shortsMat);
      shortsLeg.castShadow = true;
      thighGroup.add(shortsLeg);

      const lowerThigh = new THREE.Mesh(g.thighSkin, this.skinMat);
      lowerThigh.castShadow = true;
      thighGroup.add(lowerThigh);
      hipPivot.add(thighGroup);

      kneePivot.position.set(0, -0.44, 0);
      hipPivot.add(kneePivot);

      const kneeCap = new THREE.Mesh(g.kneeSkin, this.skinMat);
      kneeCap.position.set(0, 0.0, 0.006);
      kneePivot.add(kneeCap);

      const sockMesh = new THREE.Mesh(g.calfSock, this.sockMat);
      sockMesh.castShadow = true;
      kneePivot.add(sockMesh);

      // Sock turnover band near top of calf
      const sockBandGeo = new THREE.CylinderGeometry(0.061, 0.062, 0.042, 12);
      const sockBand = new THREE.Mesh(sockBandGeo, this.trimMat);
      sockBand.position.y = -0.065;
      kneePivot.add(sockBand);
      this.baseMaterials.push(sockBandGeo);

      anklePivot.position.set(0, -0.43, 0);
      kneePivot.add(anklePivot);

      // Sculpted Boot + Soleplate + Trim Stripe
      const bootUpper = new THREE.Mesh(g.bootUpper, this.bootMat);
      bootUpper.position.set(0, -0.015, 0.052);
      bootUpper.castShadow = true;
      anklePivot.add(bootUpper);

      const bootSole = new THREE.Mesh(g.bootSole, this.soleMat);
      bootSole.position.set(0, -0.056, 0.052);
      anklePivot.add(bootSole);

      const bootStripe = new THREE.Mesh(g.bootStripe, this.trimMat);
      bootStripe.position.set(0, -0.012, 0.062);
      anklePivot.add(bootStripe);
    };

    buildLeg(-1, p.leftHipPivot, p.leftKneePivot, p.leftAnklePivot, this.leftThighGroup);
    buildLeg(1, p.rightHipPivot, p.rightKneePivot, p.rightAnklePivot, this.rightThighGroup);
  }

  private clearDynamicFaceAndHair(): void {
    while (this.faceFeaturesGroup.children.length > 0) {
      this.faceFeaturesGroup.remove(this.faceFeaturesGroup.children[0]);
    }
    if (this.hairGroup) {
      this.headContainer.remove(this.hairGroup);
      this.hairGroup = null;
    }
    if (this.facialHairGroup) {
      this.headContainer.remove(this.facialHairGroup);
      this.facialHairGroup = null;
    }
    for (const d of this.dynamicDisposables) {
      d.dispose();
    }
    this.dynamicDisposables.length = 0;
  }

  private applyIdentityVisuals(profile: PlayerIdentityProfile, isGK: boolean): void {
    this.clearDynamicFaceAndHair();

    // Skin, hair, beard, lip tones
    const skinColor = new THREE.Color(profile.skinTone);
    this.skinMat.color.copy(skinColor);
    // Subtle dark ink tint on forearm/bicep for sleeved-tattoo legends (Neymar, Ramos, Messi, Beckham, Zlatan)
    if (profile.armSleeveTattoo) {
      this.armSkinMat.color.copy(skinColor).lerp(new THREE.Color(0x28343d), 0.24);
    } else {
      this.armSkinMat.color.copy(skinColor);
    }
    this.hairMat.color.set(profile.hairColor);
    this.beardMat.color.set(profile.beardColor ?? profile.hairColor);
    this.lipMat.color.copy(skinColor).multiplyScalar(0.76);

    // Proportions (chest/shoulder/leg athletic silhouette)
    this.torsoMesh.scale.set(profile.shoulderScale, 1.0, profile.chestScale);
    this.leftThighGroup.scale.set(profile.legScale, 1.0, profile.legScale);
    this.rightThighGroup.scale.set(profile.legScale, 1.0, profile.legScale);

    // GK glove visibility
    this.leftHandMesh.visible = !isGK;
    this.rightHandMesh.visible = !isGK;
    this.leftGloveMesh.visible = isGK;
    this.rightGloveMesh.visible = isGK;

    // Face shape scaling on sculpted cranium
    let sx = profile.jawWidth * 0.96;
    let sy = 1.0;
    let sz = 1.02;
    switch (profile.faceShape) {
      case 'long_oval':
        sx *= 0.94;
        sy = 1.09;
        break;
      case 'angular_oval':
        sx *= 0.98;
        sy = 1.04;
        sz = 1.05;
        break;
      case 'broad_round':
        sx *= 1.06;
        sy = 0.96;
        sz = 1.04;
        break;
      case 'broad_square':
        sx *= 1.09;
        sy = 1.01;
        sz = 1.05;
        break;
      case 'narrow_oval':
        sx *= 0.92;
        sy = 1.04;
        break;
      case 'narrow_angular':
        sx *= 0.9;
        sy = 1.06;
        sz = 1.04;
        break;
      case 'oval':
      default:
        break;
    }
    this.headMesh.scale.set(sx, sy, sz);

    this.buildFaceFeatures(profile);
    this.buildVolumetricHair(profile.hairStyle, profile.headbandColor);
    this.buildFacialHair(profile.facialHair);
  }

  private buildFaceFeatures(profile: PlayerIdentityProfile): void {
    // 1. Stylized Eyes (Sclera + Dark Iris/Pupil)
    const scleraGeo = new THREE.SphereGeometry(0.0155, 10, 8);
    scleraGeo.scale(1.15, 0.78, 0.65);
    const irisGeo = new THREE.SphereGeometry(0.0085, 8, 8);
    irisGeo.scale(1.0, 1.0, 0.6);

    for (const side of [-1, 1] as const) {
      const eyeX = side * 0.032;
      const sclera = new THREE.Mesh(scleraGeo, this.eyeWhiteMat);
      sclera.position.set(eyeX, 0.02, 0.082);
      const iris = new THREE.Mesh(irisGeo, this.irisMat);
      iris.position.set(eyeX, 0.02, 0.089);
      this.faceFeaturesGroup.add(sclera, iris);
    }

    // 2. Sculpted Eyebrows (color matched to hair/beard)
    const browGeo = new THREE.BoxGeometry(0.031, 0.0085 * profile.browThickness, 0.012);
    for (const side of [-1, 1] as const) {
      const brow = new THREE.Mesh(browGeo, this.beardMat);
      brow.position.set(side * 0.033, 0.04, 0.084);
      brow.rotation.z = side * -0.07;
      brow.rotation.y = side * -0.18;
      this.faceFeaturesGroup.add(brow);
    }

    // 3. Sculpted Nose (Bridge + Tip)
    const noseBridgeGeo = new THREE.BoxGeometry(
      0.016 * profile.noseWidth,
      0.034 * profile.noseLength,
      0.022
    );
    const noseBridge = new THREE.Mesh(noseBridgeGeo, this.skinMat);
    noseBridge.position.set(0, 0.004, 0.09);
    noseBridge.rotation.x = -0.18;

    const noseTipGeo = new THREE.SphereGeometry(0.012 * profile.noseWidth, 8, 8);
    noseTipGeo.scale(1.15, 0.82, 1.0);
    const noseTip = new THREE.Mesh(noseTipGeo, this.skinMat);
    noseTip.position.set(0, -0.014, 0.096);
    this.faceFeaturesGroup.add(noseBridge, noseTip);

    // 4. Sculpted Mouth / Lips
    const mouthGeo = new THREE.CapsuleGeometry(0.0055, 0.026 * profile.mouthWidth, 4, 8);
    mouthGeo.rotateZ(Math.PI / 2);
    const mouth = new THREE.Mesh(mouthGeo, this.lipMat);
    mouth.position.set(0, -0.048, 0.084);
    this.faceFeaturesGroup.add(mouth);

    this.dynamicDisposables.push(scleraGeo, irisGeo, browGeo, noseBridgeGeo, noseTipGeo, mouthGeo);
  }

  private buildVolumetricHair(style: DetailedHairStyle, headbandColor?: string): void {
    const grp = new THREE.Group();
    const addMesh = (
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      x: number,
      y: number,
      z: number,
      rx = 0,
      ry = 0,
      rz = 0,
      sx = 1,
      sy = 1,
      sz = 1
    ) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, rz);
      m.scale.set(sx, sy, sz);
      m.castShadow = true;
      grp.add(m);
      return m;
    };

    // Low athletic crown dome sitting naturally along the brow & temples (no receding forehead)
    const domeGeo = new THREE.SphereGeometry(0.097, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.59);
    const fadeBandGeo = new THREE.CylinderGeometry(0.092, 0.088, 0.036, 16, 1, false, Math.PI * 0.22, Math.PI * 1.56);
    const templeGeo = new THREE.BoxGeometry(0.022, 0.044, 0.046);
    const hairlineGeo = new THREE.BoxGeometry(0.132, 0.024, 0.056);
    this.dynamicDisposables.push(domeGeo, fadeBandGeo, templeGeo, hairlineGeo);

    // Helper: crisp low hairline & sculpted temple tapers for athletic 20-30yo footballers
    const addAthleticBase = (topScaleY = 1.0, hasMidFade = true) => {
      // Base crown pitched slightly forward so hairline hugs the upper brow cleanly
      addMesh(domeGeo, this.hairMat, 0, 0.017, 0.004, 0.05, 0, 0, 1.01, topScaleY, 1.05);
      // Low frontal hairline ledge
      addMesh(hairlineGeo, this.hairMat, 0, 0.078, 0.058, 0.22, 0, 0, 1.0, 0.92, 1.0);
      if (hasMidFade) {
        // Wrap-around nape & side mid-fade taper
        addMesh(fadeBandGeo, this.hairMat, 0, 0.012, -0.005, 0.06, Math.PI, 0, 1.02, 1.0, 1.04);
        // Sculpted left & right temple tapers
        addMesh(templeGeo, this.hairMat, -0.085, 0.032, 0.024, 0.08, 0.22, -0.06);
        addMesh(templeGeo, this.hairMat, 0.085, 0.032, 0.024, 0.08, -0.22, 0.06);
      }
    };

    switch (style) {
      case 'bald': {
        // Clean shaved / bald head (iconic Zidane / Roberto Carlos / Cannavaro look)
        break;
      }

      case 'shaved': {
        // Sharp modern buzzcut with crisp low hairline & tapered temples
        const buzzGeo = new THREE.SphereGeometry(0.0955, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56);
        addMesh(buzzGeo, this.hairMat, 0, 0.016, 0.004, 0.04, 0, 0, 1.0, 0.98, 1.04);
        addMesh(templeGeo, this.hairMat, -0.084, 0.03, 0.024, 0.06, 0.22, -0.04, 0.85, 0.82, 0.9);
        addMesh(templeGeo, this.hairMat, 0.084, 0.03, 0.024, 0.06, -0.22, 0.04, 0.85, 0.82, 0.9);
        this.dynamicDisposables.push(buzzGeo);
        break;
      }

      case 'r9_2002_patch': {
        // Iconic 2002 World Cup Ronaldo Nazário triangular front fringe patch on shaved head
        const patchGeo = new THREE.BoxGeometry(0.076, 0.02, 0.046);
        addMesh(patchGeo, this.hairMat, 0, 0.074, 0.072, 0.44, 0, 0);
        this.dynamicDisposables.push(patchGeo);
        break;
      }

      case 'yashin_cap': {
        // Lev Yashin's legendary Black Spider flat goalkeeper cap
        const capMat = new THREE.MeshStandardMaterial({
          color: 0x101318,
          roughness: 0.55,
          metalness: 0.08,
        });
        const crownGeo = new THREE.SphereGeometry(0.103, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56);
        addMesh(crownGeo, capMat, 0, 0.028, 0.002, 0.02, 0, 0, 1.02, 0.84, 1.08);
        const visorGeo = new THREE.CylinderGeometry(0.093, 0.099, 0.012, 14, 1, false, -Math.PI * 0.36, Math.PI * 0.72);
        addMesh(visorGeo, capMat, 0, 0.05, 0.068, 0.16, 0, 0, 1.0, 1.0, 1.14);
        this.dynamicDisposables.push(capMat, crownGeo, visorGeo);
        break;
      }

      case 'cr7_fade':
      case 'modern_fade': {
        // Textured modern mid-fade with sculpted angular athletic quiff & crisp brow taper
        addAthleticBase(0.98, true);
        const quiffGeo = new THREE.BoxGeometry(0.112, 0.044, 0.132);
        addMesh(quiffGeo, this.hairMat, 0, 0.106, 0.024, 0.16, 0, 0);
        const crestGeo = new THREE.CapsuleGeometry(0.028, 0.078, 4, 8);
        crestGeo.rotateX(Math.PI * 0.48);
        addMesh(crestGeo, this.hairMat, -0.028, 0.112, 0.028, 0.12, 0.08, 0);
        addMesh(crestGeo, this.hairMat, 0.028, 0.112, 0.028, 0.12, -0.08, 0);
        this.dynamicDisposables.push(quiffGeo, crestGeo);
        break;
      }

      case 'short_crop':
      case 'short_trimmed':
      case 'short_blond':
      case 'messi_short': {
        // Athletic textured French crop / low tapered fringe sitting right along the brow
        addAthleticBase(1.0, true);
        const cropTopGeo = new THREE.BoxGeometry(0.126, 0.036, 0.126);
        addMesh(cropTopGeo, this.hairMat, 0, 0.096, 0.022, 0.14, 0, 0);
        const fringeGeo = new THREE.CapsuleGeometry(0.02, 0.086, 4, 8);
        fringeGeo.rotateZ(Math.PI * 0.5);
        addMesh(fringeGeo, this.hairMat, 0, 0.072, 0.074, 0.25, 0, 0);
        this.dynamicDisposables.push(cropTopGeo, fringeGeo);
        break;
      }

      case 'side_part':
      case 'beckham_blond': {
        // Swept athletic fringe with crisp side taper & textured diagonal volume
        addAthleticBase(1.01, true);
        const sweepGeo = new THREE.BoxGeometry(0.13, 0.046, 0.136);
        addMesh(sweepGeo, this.hairMat, 0.015, 0.104, 0.026, 0.14, -0.14, -0.12);
        const fringeLockGeo = new THREE.CapsuleGeometry(0.022, 0.075, 4, 8);
        fringeLockGeo.rotateZ(Math.PI * 0.42);
        addMesh(fringeLockGeo, this.hairMat, 0.026, 0.076, 0.075, 0.18, -0.15, 0);
        this.dynamicDisposables.push(sweepGeo, fringeLockGeo);
        break;
      }

      case 'short_wavy': {
        // Volumetric athletic waves with low brow fringe & full temple coverage
        addAthleticBase(1.02, true);
        const waveGeo = new THREE.SphereGeometry(0.044, 10, 8);
        const pts: Array<[number, number, number]> = [
          [-0.046, 0.098, 0.048],
          [0.0, 0.108, 0.056],
          [0.046, 0.098, 0.048],
          [-0.068, 0.066, -0.018],
          [0.068, 0.066, -0.018],
          [0.0, 0.078, -0.068],
          [-0.036, 0.112, -0.008],
          [0.036, 0.112, -0.008],
        ];
        for (const [x, y, z] of pts) {
          addMesh(waveGeo, this.hairMat, x, y, z);
        }
        this.dynamicDisposables.push(waveGeo);
        break;
      }

      case 'swept_back':
      case 'modric_swept': {
        // Flowing swept-back athletic locks with sculpted hairline & ear-framing strands
        addAthleticBase(1.02, true);
        const flowBackGeo = new THREE.BoxGeometry(0.158, 0.128, 0.076);
        addMesh(flowBackGeo, this.hairMat, 0, 0.012, -0.08, 0.18, 0, 0);
        const sideLockGeo = new THREE.CapsuleGeometry(0.027, 0.094, 4, 8);
        addMesh(sideLockGeo, this.hairMat, -0.086, 0.018, -0.008, 0.16, 0, 0.12);
        addMesh(sideLockGeo, this.hairMat, 0.086, 0.018, -0.008, 0.16, 0, -0.12);
        const crownFlowGeo = new THREE.CapsuleGeometry(0.032, 0.095, 4, 8);
        crownFlowGeo.rotateX(Math.PI * 0.45);
        addMesh(crownFlowGeo, this.hairMat, -0.032, 0.102, 0.018);
        addMesh(crownFlowGeo, this.hairMat, 0.032, 0.102, 0.018);
        this.dynamicDisposables.push(flowBackGeo, sideLockGeo, crownFlowGeo);
        break;
      }

      case 'tied_curls': {
        // Sleek athletic top-knot / man-bun with tapered sides & clean low hairline
        addAthleticBase(1.0, true);
        const bunGeo = new THREE.SphereGeometry(0.046, 12, 8);
        addMesh(bunGeo, this.hairMat, 0, 0.068, -0.112, 0, 0, 0, 1.02, 0.92, 1.18);
        const bandGeo = new THREE.TorusGeometry(0.036, 0.007, 6, 14);
        addMesh(bandGeo, this.hairMat, 0, 0.064, -0.088, 0.2, 0, 0);
        this.dynamicDisposables.push(bunGeo, bandGeo);
        break;
      }

      case 'haaland_ponytail': {
        // Swept-back athletic Viking ponytail with clean low hairline & flowing tail
        addAthleticBase(1.02, true);
        const ponyGeo = new THREE.CapsuleGeometry(0.03, 0.145, 5, 8);
        addMesh(ponyGeo, this.hairMat, 0, 0.018, -0.122, 0.36, 0, 0);
        const crownSweepGeo = new THREE.BoxGeometry(0.132, 0.034, 0.14);
        addMesh(crownSweepGeo, this.hairMat, 0, 0.096, 0.005, -0.06, 0, 0);
        this.dynamicDisposables.push(ponyGeo, crownSweepGeo);
        break;
      }

      case 'tight_curls': {
        // Modern tapered curly crop with low lined-up hairline & dense top curls
        addAthleticBase(1.02, true);
        const curlGeo = new THREE.SphereGeometry(0.035, 8, 8);
        const spots: Array<[number, number, number]> = [
          [0, 0.11, 0.044],
          [-0.048, 0.098, 0.046],
          [0.048, 0.098, 0.046],
          [-0.06, 0.092, -0.012],
          [0.06, 0.092, -0.012],
          [0, 0.114, 0.0],
          [0, 0.098, -0.054],
        ];
        for (const [x, y, z] of spots) addMesh(curlGeo, this.hairMat, x, y, z);
        this.dynamicDisposables.push(curlGeo);
        break;
      }

      case 'neymar_curls': {
        // Textured athletic fade with lively forward-curled mohawk/fringe tufts
        addAthleticBase(0.99, true);
        const tuftGeo = new THREE.SphereGeometry(0.039, 8, 8);
        const spots: Array<[number, number, number]> = [
          [0, 0.116, 0.052],
          [-0.038, 0.108, 0.048],
          [0.038, 0.108, 0.048],
          [0, 0.12, 0.008],
          [-0.034, 0.11, -0.01],
          [0.034, 0.11, -0.01],
          [0, 0.106, -0.046],
        ];
        for (const [x, y, z] of spots) addMesh(tuftGeo, this.hairMat, x, y, z);
        this.dynamicDisposables.push(tuftGeo);
        break;
      }

      case 'afro_curls': {
        // Full volumetric athletic curls framing the brow & temples cleanly
        addAthleticBase(1.02, false);
        const puffGeo = new THREE.SphereGeometry(0.062, 10, 8);
        const spots: Array<[number, number, number]> = [
          [0, 0.112, 0.022],
          [-0.066, 0.088, 0.04],
          [0.066, 0.088, 0.04],
          [0, 0.088, 0.072],
          [-0.076, 0.062, -0.032],
          [0.076, 0.062, -0.032],
          [0, 0.07, -0.078],
          [-0.042, 0.12, -0.024],
          [0.042, 0.12, -0.024],
        ];
        for (const [x, y, z] of spots) addMesh(puffGeo, this.hairMat, x, y, z);
        this.dynamicDisposables.push(puffGeo);
        break;
      }

      case 'long_curls':
      case 'ronaldinho_curls':
      case 'mullet_wavy': {
        // Volumetric shoulder-skimming athletic curls with low hairline & optional headband
        addAthleticBase(1.03, true);
        const curlGeo = new THREE.SphereGeometry(0.048, 10, 8);
        const spots: Array<[number, number, number]> = [
          [-0.086, 0.036, -0.006],
          [0.086, 0.036, -0.006],
          [-0.092, -0.026, -0.028],
          [0.092, -0.026, -0.028],
          [-0.062, -0.055, -0.075],
          [0.062, -0.055, -0.075],
          [0, -0.042, -0.094],
          [0, 0.025, -0.094],
          [-0.052, 0.086, -0.052],
          [0.052, 0.086, -0.052],
          [0, 0.098, 0.048],
        ];
        for (const [x, y, z] of spots) addMesh(curlGeo, this.hairMat, x, y, z);
        this.dynamicDisposables.push(curlGeo);

        if (headbandColor) {
          const bandMat = new THREE.MeshStandardMaterial({
            color: new THREE.Color(headbandColor),
            roughness: 0.5,
          });
          const bandGeo = new THREE.TorusGeometry(0.096, 0.012, 8, 22);
          addMesh(bandGeo, bandMat, 0, 0.064, 0.006, Math.PI * 0.44, 0, 0, 1.0, 1.06, 1.0);
          this.dynamicDisposables.push(bandMat, bandGeo);
        }
        break;
      }
    }

    this.hairGroup = grp;
    this.headContainer.add(grp);
  }

  private buildFacialHair(style: FacialHairStyle): void {
    if (style === 'none') return;
    const grp = new THREE.Group();

    if (style === 'stubble') {
      const stubGeo = new THREE.SphereGeometry(0.082, 12, 8, 0, Math.PI * 2, Math.PI * 0.55, Math.PI * 0.42);
      const m = new THREE.Mesh(stubGeo, this.beardMat);
      m.position.set(0, -0.022, 0.018);
      m.scale.set(0.95, 0.98, 0.92);
      grp.add(m);
      this.dynamicDisposables.push(stubGeo);
    } else if (style === 'moustache') {
      const stacheGeo = new THREE.BoxGeometry(0.044, 0.012, 0.016);
      const m = new THREE.Mesh(stacheGeo, this.beardMat);
      m.position.set(0, -0.032, 0.088);
      grp.add(m);
      this.dynamicDisposables.push(stacheGeo);
    } else if (style === 'goatee') {
      const chinGeo = new THREE.BoxGeometry(0.042, 0.038, 0.032);
      const chin = new THREE.Mesh(chinGeo, this.beardMat);
      chin.position.set(0, -0.072, 0.074);
      const stacheGeo = new THREE.BoxGeometry(0.04, 0.01, 0.016);
      const stache = new THREE.Mesh(stacheGeo, this.beardMat);
      stache.position.set(0, -0.032, 0.088);
      grp.add(chin, stache);
      this.dynamicDisposables.push(chinGeo, stacheGeo);
    } else if (style === 'short_beard' || style === 'full_beard') {
      const bulk = style === 'full_beard' ? 1.14 : 1.02;
      const jawBeardGeo = new THREE.SphereGeometry(
        0.086 * bulk,
        14,
        10,
        -Math.PI * 0.25,
        Math.PI * 1.5,
        Math.PI * 0.52,
        Math.PI * 0.46
      );
      const jawBeard = new THREE.Mesh(jawBeardGeo, this.beardMat);
      jawBeard.position.set(0, -0.025, 0.018);
      jawBeard.scale.set(0.96, style === 'full_beard' ? 1.12 : 1.0, 0.98);
      const stacheGeo = new THREE.BoxGeometry(0.046, 0.013, 0.018);
      const stache = new THREE.Mesh(stacheGeo, this.beardMat);
      stache.position.set(0, -0.032, 0.088);
      grp.add(jawBeard, stache);
      this.dynamicDisposables.push(jawBeardGeo, stacheGeo);
    }

    this.facialHairGroup = grp;
    this.headContainer.add(grp);
  }

  /**
   * Live-updates jersey number texture, kit colors, gloves, and anatomical/facial identity
   * whenever squads, formations, or substitutions change.
   */
  public applyProfile(
    spec: ClubPlayerSpec,
    kit: ClubDefinition['kitColors'],
    roleOverride?: PlayerRole
  ): void {
    const role = roleOverride ?? spec.role;
    const isGK = role === 'GK';
    const identity = getPlayerIdentity(spec.name, spec.hairstyle, spec.hairColor);

    const effectivePrimary = identity.allBlackGkKit && isGK
      ? 0x111317
      : isGK
        ? kit.gkPrimary
        : kit.primary;
    const effectiveShorts = identity.allBlackGkKit && isGK ? 0x0c0e12 : kit.shorts;
    const effectiveTrim = identity.allBlackGkKit && isGK ? 0x334155 : kit.trim;

    if (this.jerseyTex) {
      this.jerseyTex.dispose();
    }
    this.jerseyTex = createJerseyTexture(effectivePrimary, effectiveTrim, spec.number);
    this.jerseyMat.map = this.jerseyTex;
    this.jerseyMat.needsUpdate = true;

    this.sleeveMat.color.setHex(effectivePrimary);
    this.shortsMat.color.setHex(effectiveShorts);
    this.trimMat.color.setHex(effectiveTrim);
    this.sockMat.color.setHex(effectivePrimary);
    this.bootMat.color.setHex(isGK ? effectivePrimary : kit.boot);
    this.gloveMat.color.setHex(isGK ? (identity.allBlackGkKit ? 0x1e293b : 0xfacc15) : 0x111111);

    this.applyIdentityVisuals(identity, isGK);
  }

  public dispose(): void {
    this.clearDynamicFaceAndHair();
    if (this.jerseyTex) {
      this.jerseyTex.dispose();
      this.jerseyTex = null;
    }
    for (const m of this.baseMaterials) {
      m.dispose();
    }
  }
}
