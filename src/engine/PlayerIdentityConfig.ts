import type { ClubPlayerSpec, HairstyleId, SixCoreStats } from './types';
import { resolveImpactStats } from './TeamsData';

export type FaceShapeId =
  | 'long_oval'
  | 'oval'
  | 'angular_oval'
  | 'broad_round'
  | 'narrow_oval'
  | 'broad_square'
  | 'narrow_angular';

export type DetailedHairStyle =
  | 'cr7_fade'
  | 'short_crop'
  | 'swept_back'
  | 'modric_swept'
  | 'modern_fade'
  | 'side_part'
  | 'tied_curls'
  | 'short_trimmed'
  | 'shaved'
  | 'bald'
  | 'r9_2002_patch'
  | 'long_curls'
  | 'ronaldinho_curls'
  | 'tight_curls'
  | 'short_blond'
  | 'afro_curls'
  | 'haaland_ponytail'
  | 'yashin_cap'
  | 'neymar_curls'
  | 'short_wavy'
  | 'messi_short'
  | 'beckham_blond'
  | 'mullet_wavy';

export type FacialHairStyle =
  | 'none'
  | 'stubble'
  | 'goatee'
  | 'moustache'
  | 'short_beard'
  | 'full_beard';

export interface PlayerIdentityProfile {
  skinTone: string;
  faceShape: FaceShapeId;
  jawWidth: number; // 0.85..1.18
  chinTaper: number; // 0.85..1.12
  cheekboneProminence: number; // 0.9..1.15
  browThickness: number; // 0.8..1.35
  noseLength: number; // 0.88..1.16
  noseWidth: number; // 0.85..1.2
  mouthWidth: number; // 0.88..1.12
  hairStyle: DetailedHairStyle;
  hairColor: string;
  facialHair: FacialHairStyle;
  beardColor?: string;
  shoulderScale: number; // 0.92..1.14
  chestScale: number; // 0.92..1.12
  legScale: number; // 0.92..1.14
  armSleeveTattoo?: boolean;
  headbandColor?: string;
  allBlackGkKit?: boolean;
}

/**
 * Exhaustive 49-Legend Anatomical & Facial Identity Registry (Squads 1–7).
 * Ensures every single starter on the pitch has an immediately recognizable face,
 * sculpted 3D hair, facial hair, skin tone, and athletic silhouette.
 */
export const LEGEND_IDENTITIES: Record<string, PlayerIdentityProfile> = {
  // ═══════════════════════════════════════════════════════════════
  // SQUAD 1 — GALACTICO FC (3-2-1)
  // ═══════════════════════════════════════════════════════════════
  'Thibaut Courtois': {
    skinTone: '#f1c7a5',
    faceShape: 'long_oval',
    jawWidth: 0.95,
    chinTaper: 0.94,
    cheekboneProminence: 1.02,
    browThickness: 1.0,
    noseLength: 1.1,
    noseWidth: 0.92,
    mouthWidth: 0.98,
    hairStyle: 'short_crop',
    hairColor: '#5a3d28',
    facialHair: 'stubble',
    beardColor: '#4c3220',
    shoulderScale: 1.06,
    chestScale: 1.02,
    legScale: 1.04,
  },
  'Sergio Ramos': {
    skinTone: '#e5b28a',
    faceShape: 'angular_oval',
    jawWidth: 1.08,
    chinTaper: 1.0,
    cheekboneProminence: 1.08,
    browThickness: 1.2,
    noseLength: 1.06,
    noseWidth: 1.0,
    mouthWidth: 1.0,
    hairStyle: 'modern_fade',
    hairColor: '#2d2018',
    facialHair: 'full_beard',
    beardColor: '#261a14',
    shoulderScale: 1.08,
    chestScale: 1.06,
    legScale: 1.06,
    armSleeveTattoo: true,
  },
  'Roberto Carlos': {
    skinTone: '#b8764a',
    faceShape: 'broad_round',
    jawWidth: 1.12,
    chinTaper: 1.06,
    cheekboneProminence: 1.04,
    browThickness: 1.05,
    noseLength: 0.95,
    noseWidth: 1.12,
    mouthWidth: 1.05,
    hairStyle: 'shaved',
    hairColor: '#1b1411',
    facialHair: 'none',
    shoulderScale: 1.04,
    chestScale: 1.08,
    legScale: 1.16,
  },
  'Franz Beckenbauer': {
    skinTone: '#f0c4a0',
    faceShape: 'oval',
    jawWidth: 1.0,
    chinTaper: 0.96,
    cheekboneProminence: 1.03,
    browThickness: 1.02,
    noseLength: 1.04,
    noseWidth: 0.96,
    mouthWidth: 0.98,
    hairStyle: 'swept_back',
    hairColor: '#4a3322',
    facialHair: 'none',
    shoulderScale: 1.02,
    chestScale: 1.01,
    legScale: 1.02,
  },
  'Zinedine Zidane': {
    skinTone: '#e5b58d',
    faceShape: 'oval',
    jawWidth: 1.04,
    chinTaper: 0.98,
    cheekboneProminence: 1.06,
    browThickness: 1.15,
    noseLength: 1.04,
    noseWidth: 1.0,
    mouthWidth: 0.98,
    hairStyle: 'bald',
    hairColor: '#201814',
    facialHair: 'stubble',
    beardColor: '#2a221d',
    shoulderScale: 1.06,
    chestScale: 1.04,
    legScale: 1.04,
  },
  'Luka Modrić': {
    skinTone: '#f2c8a6',
    faceShape: 'narrow_angular',
    jawWidth: 0.9,
    chinTaper: 0.88,
    cheekboneProminence: 1.08,
    browThickness: 0.92,
    noseLength: 1.08,
    noseWidth: 0.9,
    mouthWidth: 0.94,
    hairStyle: 'modric_swept',
    hairColor: '#a67f48',
    facialHair: 'none',
    shoulderScale: 0.94,
    chestScale: 0.94,
    legScale: 0.96,
  },
  'Cristiano Ronaldo': {
    skinTone: '#dba277',
    faceShape: 'angular_oval',
    jawWidth: 1.05,
    chinTaper: 0.95,
    cheekboneProminence: 1.12,
    browThickness: 1.15,
    noseLength: 1.04,
    noseWidth: 0.95,
    mouthWidth: 1.02,
    hairStyle: 'cr7_fade',
    hairColor: '#191310',
    facialHair: 'none',
    shoulderScale: 1.09,
    chestScale: 1.08,
    legScale: 1.1,
  },

  // ═══════════════════════════════════════════════════════════════
  // SQUAD 2 — TOTAL CONTROL FC (2-1-3)
  // ═══════════════════════════════════════════════════════════════
  'Manuel Neuer': {
    skinTone: '#f3cab0',
    faceShape: 'broad_square',
    jawWidth: 1.1,
    chinTaper: 1.04,
    cheekboneProminence: 1.02,
    browThickness: 1.0,
    noseLength: 1.02,
    noseWidth: 1.0,
    mouthWidth: 1.0,
    hairStyle: 'short_blond',
    hairColor: '#8d6d43',
    facialHair: 'none',
    shoulderScale: 1.12,
    chestScale: 1.09,
    legScale: 1.06,
  },
  'Virgil van Dijk': {
    skinTone: '#b5744a',
    faceShape: 'broad_square',
    jawWidth: 1.1,
    chinTaper: 1.02,
    cheekboneProminence: 1.06,
    browThickness: 1.12,
    noseLength: 1.02,
    noseWidth: 1.08,
    mouthWidth: 1.04,
    hairStyle: 'tied_curls',
    hairColor: '#1b1411',
    facialHair: 'short_beard',
    beardColor: '#1b1411',
    shoulderScale: 1.14,
    chestScale: 1.12,
    legScale: 1.1,
  },
  'Paolo Maldini': {
    skinTone: '#e6b48c',
    faceShape: 'angular_oval',
    jawWidth: 1.04,
    chinTaper: 0.96,
    cheekboneProminence: 1.1,
    browThickness: 1.15,
    noseLength: 1.04,
    noseWidth: 0.94,
    mouthWidth: 0.98,
    hairStyle: 'swept_back',
    hairColor: '#231812',
    facialHair: 'stubble',
    beardColor: '#231812',
    shoulderScale: 1.06,
    chestScale: 1.04,
    legScale: 1.05,
  },
  'Johan Cruyff': {
    skinTone: '#f1c6a4',
    faceShape: 'narrow_angular',
    jawWidth: 0.92,
    chinTaper: 0.9,
    cheekboneProminence: 1.1,
    browThickness: 0.98,
    noseLength: 1.06,
    noseWidth: 0.92,
    mouthWidth: 0.96,
    hairStyle: 'modric_swept',
    hairColor: '#6d4c2d',
    facialHair: 'none',
    shoulderScale: 0.96,
    chestScale: 0.95,
    legScale: 0.98,
  },
  'Arjen Robben': {
    skinTone: '#f2c8a8',
    faceShape: 'narrow_oval',
    jawWidth: 0.94,
    chinTaper: 0.92,
    cheekboneProminence: 1.04,
    browThickness: 0.95,
    noseLength: 1.04,
    noseWidth: 0.94,
    mouthWidth: 0.96,
    hairStyle: 'bald',
    hairColor: '#7a5c3c',
    facialHair: 'stubble',
    beardColor: '#7a5c3c',
    shoulderScale: 1.0,
    chestScale: 0.99,
    legScale: 1.04,
  },
  'Marco van Basten': {
    skinTone: '#f1c7a6',
    faceShape: 'long_oval',
    jawWidth: 0.98,
    chinTaper: 0.95,
    cheekboneProminence: 1.05,
    browThickness: 1.04,
    noseLength: 1.04,
    noseWidth: 0.95,
    mouthWidth: 0.98,
    hairStyle: 'short_wavy',
    hairColor: '#483121',
    facialHair: 'none',
    shoulderScale: 1.05,
    chestScale: 1.04,
    legScale: 1.05,
  },
  'Kylian Mbappé': {
    skinTone: '#9e623d',
    faceShape: 'oval',
    jawWidth: 0.98,
    chinTaper: 0.96,
    cheekboneProminence: 1.06,
    browThickness: 1.06,
    noseLength: 0.94,
    noseWidth: 1.12,
    mouthWidth: 1.04,
    hairStyle: 'short_trimmed',
    hairColor: '#171210',
    facialHair: 'none',
    shoulderScale: 1.02,
    chestScale: 1.02,
    legScale: 1.08,
  },

  // ═══════════════════════════════════════════════════════════════
  // SQUAD 3 — JOGA BONITO XI (2-1-2-1)
  // ═══════════════════════════════════════════════════════════════
  'Alisson Becker': {
    skinTone: '#eab994',
    faceShape: 'oval',
    jawWidth: 1.05,
    chinTaper: 1.0,
    cheekboneProminence: 1.04,
    browThickness: 1.08,
    noseLength: 1.02,
    noseWidth: 0.98,
    mouthWidth: 1.0,
    hairStyle: 'side_part',
    hairColor: '#4a3120',
    facialHair: 'full_beard',
    beardColor: '#422b1b',
    shoulderScale: 1.1,
    chestScale: 1.08,
    legScale: 1.06,
  },
  'Cafu': {
    skinTone: '#8d5330',
    faceShape: 'oval',
    jawWidth: 1.02,
    chinTaper: 0.98,
    cheekboneProminence: 1.06,
    browThickness: 1.05,
    noseLength: 0.96,
    noseWidth: 1.14,
    mouthWidth: 1.06,
    hairStyle: 'tight_curls',
    hairColor: '#16110e',
    facialHair: 'none',
    shoulderScale: 1.03,
    chestScale: 1.02,
    legScale: 1.06,
  },
  'Marcelo': {
    skinTone: '#be7d52',
    faceShape: 'broad_round',
    jawWidth: 1.06,
    chinTaper: 1.04,
    cheekboneProminence: 1.02,
    browThickness: 1.08,
    noseLength: 0.95,
    noseWidth: 1.1,
    mouthWidth: 1.06,
    hairStyle: 'afro_curls',
    hairColor: '#1b1310',
    facialHair: 'stubble',
    beardColor: '#1d1511',
    shoulderScale: 1.02,
    chestScale: 1.02,
    legScale: 1.05,
  },
  'Kaká': {
    skinTone: '#ebb993',
    faceShape: 'oval',
    jawWidth: 0.96,
    chinTaper: 0.95,
    cheekboneProminence: 1.04,
    browThickness: 1.04,
    noseLength: 1.02,
    noseWidth: 0.95,
    mouthWidth: 1.0,
    hairStyle: 'short_wavy',
    hairColor: '#2c1e16',
    facialHair: 'none',
    shoulderScale: 1.04,
    chestScale: 1.02,
    legScale: 1.04,
  },
  'Ronaldinho': {
    skinTone: '#a8673e',
    faceShape: 'long_oval',
    jawWidth: 0.98,
    chinTaper: 0.96,
    cheekboneProminence: 1.08,
    browThickness: 1.05,
    noseLength: 1.0,
    noseWidth: 1.14,
    mouthWidth: 1.12,
    hairStyle: 'ronaldinho_curls',
    hairColor: '#18120f',
    facialHair: 'none',
    headbandColor: '#facc15',
    shoulderScale: 1.02,
    chestScale: 1.01,
    legScale: 1.05,
  },
  'Neymar Jr.': {
    skinTone: '#c8895d',
    faceShape: 'narrow_oval',
    jawWidth: 0.93,
    chinTaper: 0.92,
    cheekboneProminence: 1.06,
    browThickness: 1.06,
    noseLength: 0.98,
    noseWidth: 1.0,
    mouthWidth: 1.0,
    hairStyle: 'neymar_curls',
    hairColor: '#1b1410',
    facialHair: 'stubble',
    beardColor: '#221914',
    shoulderScale: 0.95,
    chestScale: 0.94,
    legScale: 0.98,
    armSleeveTattoo: true,
  },
  'Ronaldo Nazário': {
    skinTone: '#b9784c',
    faceShape: 'broad_round',
    jawWidth: 1.1,
    chinTaper: 1.04,
    cheekboneProminence: 1.06,
    browThickness: 1.06,
    noseLength: 0.96,
    noseWidth: 1.14,
    mouthWidth: 1.08,
    hairStyle: 'r9_2002_patch',
    hairColor: '#181310',
    facialHair: 'none',
    shoulderScale: 1.08,
    chestScale: 1.08,
    legScale: 1.12,
  },

  // ═══════════════════════════════════════════════════════════════
  // SQUAD 4 — TIKI-TAKA MAESTROS (2-3-1)
  // ═══════════════════════════════════════════════════════════════
  'Iker Casillas': {
    skinTone: '#e8b792',
    faceShape: 'oval',
    jawWidth: 1.0,
    chinTaper: 0.98,
    cheekboneProminence: 1.02,
    browThickness: 1.12,
    noseLength: 1.02,
    noseWidth: 0.96,
    mouthWidth: 0.98,
    hairStyle: 'short_crop',
    hairColor: '#2c1e16',
    facialHair: 'stubble',
    beardColor: '#2a1c14',
    shoulderScale: 1.04,
    chestScale: 1.03,
    legScale: 1.02,
  },
  'Carles Puyol': {
    skinTone: '#e3b088',
    faceShape: 'broad_square',
    jawWidth: 1.12,
    chinTaper: 1.04,
    cheekboneProminence: 1.08,
    browThickness: 1.25,
    noseLength: 1.04,
    noseWidth: 1.02,
    mouthWidth: 1.0,
    hairStyle: 'long_curls',
    hairColor: '#3a2618',
    facialHair: 'stubble',
    beardColor: '#352216',
    shoulderScale: 1.08,
    chestScale: 1.07,
    legScale: 1.08,
  },
  'Dani Alves': {
    skinTone: '#be7d52',
    faceShape: 'narrow_angular',
    jawWidth: 0.96,
    chinTaper: 0.94,
    cheekboneProminence: 1.08,
    browThickness: 1.06,
    noseLength: 0.98,
    noseWidth: 1.06,
    mouthWidth: 1.02,
    hairStyle: 'modern_fade',
    hairColor: '#191310',
    facialHair: 'goatee',
    beardColor: '#1c1511',
    shoulderScale: 0.98,
    chestScale: 0.98,
    legScale: 1.02,
    armSleeveTattoo: true,
  },
  'Sergio Busquets': {
    skinTone: '#ecc09c',
    faceShape: 'long_oval',
    jawWidth: 0.94,
    chinTaper: 0.94,
    cheekboneProminence: 1.0,
    browThickness: 1.14,
    noseLength: 1.06,
    noseWidth: 0.96,
    mouthWidth: 0.96,
    hairStyle: 'short_crop',
    hairColor: '#241a14',
    facialHair: 'stubble',
    beardColor: '#261b14',
    shoulderScale: 1.0,
    chestScale: 0.97,
    legScale: 1.0,
  },
  'Xavi Hernández': {
    skinTone: '#e9b994',
    faceShape: 'oval',
    jawWidth: 0.98,
    chinTaper: 0.96,
    cheekboneProminence: 1.02,
    browThickness: 1.1,
    noseLength: 1.02,
    noseWidth: 0.96,
    mouthWidth: 0.98,
    hairStyle: 'short_crop',
    hairColor: '#221812',
    facialHair: 'stubble',
    beardColor: '#241a14',
    shoulderScale: 0.96,
    chestScale: 0.96,
    legScale: 0.98,
  },
  'Andrés Iniesta': {
    skinTone: '#f4ceb0',
    faceShape: 'oval',
    jawWidth: 0.96,
    chinTaper: 0.96,
    cheekboneProminence: 1.0,
    browThickness: 1.0,
    noseLength: 1.0,
    noseWidth: 0.95,
    mouthWidth: 0.96,
    hairStyle: 'short_trimmed',
    hairColor: '#2b2019',
    facialHair: 'none',
    shoulderScale: 0.95,
    chestScale: 0.95,
    legScale: 0.98,
  },
  'Lionel Messi': {
    skinTone: '#eab995',
    faceShape: 'oval',
    jawWidth: 1.0,
    chinTaper: 0.96,
    cheekboneProminence: 1.04,
    browThickness: 1.08,
    noseLength: 1.04,
    noseWidth: 0.95,
    mouthWidth: 0.98,
    hairStyle: 'messi_short',
    hairColor: '#3b281c',
    facialHair: 'short_beard',
    beardColor: '#4c3020',
    shoulderScale: 0.97,
    chestScale: 0.98,
    legScale: 1.06,
    armSleeveTattoo: true,
  },

  // ═══════════════════════════════════════════════════════════════
  // SQUAD 5 — TWIN-STRIKER PRESS (3-1-2)
  // ═══════════════════════════════════════════════════════════════
  'Gianluigi Buffon': {
    skinTone: '#e8b690',
    faceShape: 'long_oval',
    jawWidth: 1.02,
    chinTaper: 0.96,
    cheekboneProminence: 1.06,
    browThickness: 1.18,
    noseLength: 1.1,
    noseWidth: 0.96,
    mouthWidth: 0.98,
    hairStyle: 'swept_back',
    hairColor: '#261b14',
    facialHair: 'stubble',
    beardColor: '#261b14',
    shoulderScale: 1.09,
    chestScale: 1.06,
    legScale: 1.05,
  },
  'Alessandro Nesta': {
    skinTone: '#e9b892',
    faceShape: 'angular_oval',
    jawWidth: 1.0,
    chinTaper: 0.96,
    cheekboneProminence: 1.08,
    browThickness: 1.1,
    noseLength: 1.06,
    noseWidth: 0.94,
    mouthWidth: 0.96,
    hairStyle: 'swept_back',
    hairColor: '#2e2017',
    facialHair: 'none',
    shoulderScale: 1.05,
    chestScale: 1.04,
    legScale: 1.04,
  },
  'Fabio Cannavaro': {
    skinTone: '#e3b088',
    faceShape: 'angular_oval',
    jawWidth: 1.06,
    chinTaper: 1.0,
    cheekboneProminence: 1.08,
    browThickness: 1.14,
    noseLength: 1.02,
    noseWidth: 0.96,
    mouthWidth: 0.98,
    hairStyle: 'shaved',
    hairColor: '#241a14',
    facialHair: 'stubble',
    beardColor: '#281d16',
    shoulderScale: 1.04,
    chestScale: 1.04,
    legScale: 1.06,
  },
  'Jaap Stam': {
    skinTone: '#f1c7a6',
    faceShape: 'broad_square',
    jawWidth: 1.16,
    chinTaper: 1.08,
    cheekboneProminence: 1.08,
    browThickness: 1.1,
    noseLength: 1.02,
    noseWidth: 1.04,
    mouthWidth: 1.02,
    hairStyle: 'bald',
    hairColor: '#5e4632',
    facialHair: 'none',
    shoulderScale: 1.15,
    chestScale: 1.13,
    legScale: 1.12,
  },
  "N'Golo Kanté": {
    skinTone: '#693c22',
    faceShape: 'broad_round',
    jawWidth: 1.0,
    chinTaper: 1.02,
    cheekboneProminence: 1.04,
    browThickness: 1.02,
    noseLength: 0.92,
    noseWidth: 1.16,
    mouthWidth: 1.08,
    hairStyle: 'bald',
    hairColor: '#120d0a',
    facialHair: 'none',
    shoulderScale: 0.98,
    chestScale: 0.98,
    legScale: 1.04,
  },
  'Thierry Henry': {
    skinTone: '#7d4a2b',
    faceShape: 'long_oval',
    jawWidth: 0.98,
    chinTaper: 0.96,
    cheekboneProminence: 1.08,
    browThickness: 1.06,
    noseLength: 1.0,
    noseWidth: 1.1,
    mouthWidth: 1.04,
    hairStyle: 'shaved',
    hairColor: '#15100d',
    facialHair: 'goatee',
    beardColor: '#15100d',
    shoulderScale: 1.05,
    chestScale: 1.04,
    legScale: 1.08,
  },
  'Erling Haaland': {
    skinTone: '#f5cfb2',
    faceShape: 'broad_square',
    jawWidth: 1.12,
    chinTaper: 1.02,
    cheekboneProminence: 1.08,
    browThickness: 0.9,
    noseLength: 0.98,
    noseWidth: 1.04,
    mouthWidth: 1.04,
    hairStyle: 'haaland_ponytail',
    hairColor: '#d9be76',
    facialHair: 'none',
    shoulderScale: 1.14,
    chestScale: 1.12,
    legScale: 1.13,
  },

  // ═══════════════════════════════════════════════════════════════
  // SQUAD 6 — BOX-TO-BOX ENGINE (2-2-2)
  // ═══════════════════════════════════════════════════════════════
  'Peter Schmeichel': {
    skinTone: '#f3cab0',
    faceShape: 'broad_square',
    jawWidth: 1.14,
    chinTaper: 1.06,
    cheekboneProminence: 1.04,
    browThickness: 1.04,
    noseLength: 1.04,
    noseWidth: 1.04,
    mouthWidth: 1.02,
    hairStyle: 'short_blond',
    hairColor: '#c9a662',
    facialHair: 'none',
    shoulderScale: 1.15,
    chestScale: 1.13,
    legScale: 1.1,
  },
  'Rio Ferdinand': {
    skinTone: '#995e3a',
    faceShape: 'long_oval',
    jawWidth: 1.02,
    chinTaper: 0.98,
    cheekboneProminence: 1.06,
    browThickness: 1.06,
    noseLength: 1.0,
    noseWidth: 1.12,
    mouthWidth: 1.06,
    hairStyle: 'short_trimmed',
    hairColor: '#17110e',
    facialHair: 'short_beard',
    beardColor: '#17110e',
    shoulderScale: 1.09,
    chestScale: 1.07,
    legScale: 1.07,
  },
  'Ashley Cole': {
    skinTone: '#a16640',
    faceShape: 'oval',
    jawWidth: 0.98,
    chinTaper: 0.96,
    cheekboneProminence: 1.04,
    browThickness: 1.04,
    noseLength: 0.96,
    noseWidth: 1.08,
    mouthWidth: 1.02,
    hairStyle: 'short_trimmed',
    hairColor: '#17120f',
    facialHair: 'stubble',
    beardColor: '#1a1410',
    shoulderScale: 0.99,
    chestScale: 0.99,
    legScale: 1.04,
  },
  'Patrick Vieira': {
    skinTone: '#64381f',
    faceShape: 'long_oval',
    jawWidth: 1.04,
    chinTaper: 0.98,
    cheekboneProminence: 1.06,
    browThickness: 1.08,
    noseLength: 0.98,
    noseWidth: 1.16,
    mouthWidth: 1.06,
    hairStyle: 'shaved',
    hairColor: '#120d0a',
    facialHair: 'none',
    shoulderScale: 1.12,
    chestScale: 1.09,
    legScale: 1.1,
  },
  'Steven Gerrard': {
    skinTone: '#f0c5a5',
    faceShape: 'angular_oval',
    jawWidth: 1.04,
    chinTaper: 1.0,
    cheekboneProminence: 1.05,
    browThickness: 1.12,
    noseLength: 1.02,
    noseWidth: 0.98,
    mouthWidth: 0.98,
    hairStyle: 'short_crop',
    hairColor: '#3a281c',
    facialHair: 'stubble',
    beardColor: '#3c2a1e',
    shoulderScale: 1.07,
    chestScale: 1.06,
    legScale: 1.07,
  },
  'Wayne Rooney': {
    skinTone: '#f3c6a8',
    faceShape: 'broad_round',
    jawWidth: 1.14,
    chinTaper: 1.06,
    cheekboneProminence: 1.04,
    browThickness: 1.08,
    noseLength: 0.96,
    noseWidth: 1.04,
    mouthWidth: 1.02,
    hairStyle: 'short_crop',
    hairColor: '#4c3424',
    facialHair: 'stubble',
    beardColor: '#563926',
    shoulderScale: 1.1,
    chestScale: 1.1,
    legScale: 1.12,
  },
  'Didier Drogba': {
    skinTone: '#6b3e24',
    faceShape: 'angular_oval',
    jawWidth: 1.08,
    chinTaper: 1.0,
    cheekboneProminence: 1.1,
    browThickness: 1.12,
    noseLength: 1.0,
    noseWidth: 1.16,
    mouthWidth: 1.06,
    hairStyle: 'tied_curls',
    hairColor: '#130e0b',
    facialHair: 'goatee',
    beardColor: '#15100d',
    shoulderScale: 1.13,
    chestScale: 1.11,
    legScale: 1.12,
  },

  // ═══════════════════════════════════════════════════════════════
  // SQUAD 7 — ALL-OUT ATTACK XI (2-0-4)
  // ═══════════════════════════════════════════════════════════════
  'Lev Yashin': {
    skinTone: '#ecc2a0',
    faceShape: 'angular_oval',
    jawWidth: 1.04,
    chinTaper: 0.98,
    cheekboneProminence: 1.08,
    browThickness: 1.15,
    noseLength: 1.06,
    noseWidth: 0.98,
    mouthWidth: 0.98,
    hairStyle: 'yashin_cap',
    hairColor: '#1c1816',
    facialHair: 'none',
    shoulderScale: 1.08,
    chestScale: 1.06,
    legScale: 1.06,
    allBlackGkKit: true,
  },
  'Nemanja Vidić': {
    skinTone: '#efc3a2',
    faceShape: 'broad_square',
    jawWidth: 1.12,
    chinTaper: 1.04,
    cheekboneProminence: 1.08,
    browThickness: 1.18,
    noseLength: 1.06,
    noseWidth: 1.02,
    mouthWidth: 1.0,
    hairStyle: 'short_trimmed',
    hairColor: '#2c1f17',
    facialHair: 'none',
    shoulderScale: 1.12,
    chestScale: 1.1,
    legScale: 1.1,
  },
  'Gerard Piqué': {
    skinTone: '#ecc09d',
    faceShape: 'long_oval',
    jawWidth: 1.02,
    chinTaper: 0.98,
    cheekboneProminence: 1.05,
    browThickness: 1.1,
    noseLength: 1.06,
    noseWidth: 0.96,
    mouthWidth: 1.0,
    hairStyle: 'short_wavy',
    hairColor: '#3a271b',
    facialHair: 'short_beard',
    beardColor: '#3a271b',
    shoulderScale: 1.1,
    chestScale: 1.07,
    legScale: 1.07,
  },
  'Diego Maradona': {
    skinTone: '#dfa87f',
    faceShape: 'broad_round',
    jawWidth: 1.08,
    chinTaper: 1.04,
    cheekboneProminence: 1.06,
    browThickness: 1.2,
    noseLength: 0.98,
    noseWidth: 1.04,
    mouthWidth: 1.04,
    hairStyle: 'afro_curls',
    hairColor: '#18120f',
    facialHair: 'none',
    shoulderScale: 1.05,
    chestScale: 1.08,
    legScale: 1.14,
  },
  'Pelé': {
    skinTone: '#6f4024',
    faceShape: 'oval',
    jawWidth: 1.02,
    chinTaper: 0.98,
    cheekboneProminence: 1.08,
    browThickness: 1.08,
    noseLength: 0.96,
    noseWidth: 1.14,
    mouthWidth: 1.08,
    hairStyle: 'tight_curls',
    hairColor: '#140f0c',
    facialHair: 'none',
    shoulderScale: 1.05,
    chestScale: 1.05,
    legScale: 1.09,
  },
  'Zlatan Ibrahimović': {
    skinTone: '#e8ba94',
    faceShape: 'long_oval',
    jawWidth: 1.06,
    chinTaper: 0.96,
    cheekboneProminence: 1.12,
    browThickness: 1.16,
    noseLength: 1.16,
    noseWidth: 1.02,
    mouthWidth: 1.02,
    hairStyle: 'tied_curls',
    hairColor: '#2d2017',
    facialHair: 'short_beard',
    beardColor: '#2a1d15',
    shoulderScale: 1.14,
    chestScale: 1.11,
    legScale: 1.11,
    armSleeveTattoo: true,
  },
  'Robert Lewandowski': {
    skinTone: '#f1c8a8',
    faceShape: 'angular_oval',
    jawWidth: 1.04,
    chinTaper: 0.98,
    cheekboneProminence: 1.08,
    browThickness: 1.08,
    noseLength: 1.04,
    noseWidth: 0.96,
    mouthWidth: 0.98,
    hairStyle: 'modern_fade',
    hairColor: '#36261a',
    facialHair: 'stubble',
    beardColor: '#38281c',
    shoulderScale: 1.08,
    chestScale: 1.07,
    legScale: 1.07,
  },

  // Notable Bench Legends for extra fidelity when subbed on or drafted
  'David Beckham': {
    skinTone: '#f2c8a6',
    faceShape: 'angular_oval',
    jawWidth: 1.02,
    chinTaper: 0.96,
    cheekboneProminence: 1.1,
    browThickness: 1.02,
    noseLength: 1.02,
    noseWidth: 0.94,
    mouthWidth: 0.98,
    hairStyle: 'beckham_blond',
    hairColor: '#c9a664',
    facialHair: 'stubble',
    beardColor: '#8d6c45',
    shoulderScale: 1.04,
    chestScale: 1.03,
    legScale: 1.04,
    armSleeveTattoo: true,
  },
  'Ruud Gullit': {
    skinTone: '#8a5332',
    faceShape: 'oval',
    jawWidth: 1.06,
    chinTaper: 1.0,
    cheekboneProminence: 1.08,
    browThickness: 1.1,
    noseLength: 1.0,
    noseWidth: 1.12,
    mouthWidth: 1.04,
    hairStyle: 'ronaldinho_curls',
    hairColor: '#16110e',
    facialHair: 'moustache',
    beardColor: '#16110e',
    shoulderScale: 1.12,
    chestScale: 1.1,
    legScale: 1.12,
  },
  'Andrea Pirlo': {
    skinTone: '#eab993',
    faceShape: 'oval',
    jawWidth: 1.0,
    chinTaper: 0.96,
    cheekboneProminence: 1.04,
    browThickness: 1.1,
    noseLength: 1.04,
    noseWidth: 0.96,
    mouthWidth: 0.98,
    hairStyle: 'swept_back',
    hairColor: '#312118',
    facialHair: 'full_beard',
    beardColor: '#2d1e15',
    shoulderScale: 1.0,
    chestScale: 0.99,
    legScale: 1.0,
  },
  'Mohamed Salah': {
    skinTone: '#c78c62',
    faceShape: 'oval',
    jawWidth: 1.0,
    chinTaper: 0.96,
    cheekboneProminence: 1.04,
    browThickness: 1.16,
    noseLength: 1.02,
    noseWidth: 1.02,
    mouthWidth: 1.0,
    hairStyle: 'afro_curls',
    hairColor: '#17120f',
    facialHair: 'full_beard',
    beardColor: '#17120f',
    shoulderScale: 1.02,
    chestScale: 1.02,
    legScale: 1.05,
  },
  'Kevin De Bruyne': {
    skinTone: '#f6d2b6',
    faceShape: 'oval',
    jawWidth: 1.02,
    chinTaper: 0.98,
    cheekboneProminence: 1.02,
    browThickness: 0.92,
    noseLength: 1.02,
    noseWidth: 0.96,
    mouthWidth: 0.98,
    hairStyle: 'short_blond',
    hairColor: '#c9884c',
    facialHair: 'none',
    shoulderScale: 1.04,
    chestScale: 1.03,
    legScale: 1.04,
  },
  'Vinícius Jr.': {
    skinTone: '#6f4024',
    faceShape: 'oval',
    jawWidth: 0.98,
    chinTaper: 0.96,
    cheekboneProminence: 1.06,
    browThickness: 1.06,
    noseLength: 0.95,
    noseWidth: 1.14,
    mouthWidth: 1.06,
    hairStyle: 'tight_curls',
    hairColor: '#15100d',
    facialHair: 'none',
    shoulderScale: 1.0,
    chestScale: 1.0,
    legScale: 1.05,
  },
};

function mapFallbackHairStyle(legacy: HairstyleId): DetailedHairStyle {
  switch (legacy) {
    case 'afro':
      return 'afro_curls';
    case 'curtain':
      return 'swept_back';
    case 'topknot':
      return 'tied_curls';
    case 'mohawk':
      return 'modern_fade';
    case 'fade':
    default:
      return 'short_crop';
  }
}

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const FALLBACK_SKINS = ['#f1c7a5', '#e5b38c', '#c88c60', '#9f643e', '#764528'];

export function getPlayerIdentity(
  fullName: string,
  fallbackHairstyle: HairstyleId = 'fade',
  fallbackHairColor = 0x1b1512
): PlayerIdentityProfile {
  const exact = LEGEND_IDENTITIES[fullName];
  if (exact) return exact;

  const h = hashString(fullName || 'Legend');
  const hexHair = `#${fallbackHairColor.toString(16).padStart(6, '0')}`;
  return {
    skinTone: FALLBACK_SKINS[h % FALLBACK_SKINS.length],
    faceShape: (['oval', 'angular_oval', 'long_oval', 'broad_square'] as FaceShapeId[])[h % 4],
    jawWidth: 0.96 + ((h >> 3) % 14) * 0.01,
    chinTaper: 0.94 + ((h >> 6) % 10) * 0.01,
    cheekboneProminence: 1.0 + ((h >> 9) % 8) * 0.01,
    browThickness: 0.98 + ((h >> 12) % 16) * 0.01,
    noseLength: 0.96 + ((h >> 15) % 12) * 0.01,
    noseWidth: 0.95 + ((h >> 18) % 12) * 0.01,
    mouthWidth: 0.96 + ((h >> 21) % 10) * 0.01,
    hairStyle: mapFallbackHairStyle(fallbackHairstyle),
    hairColor: hexHair,
    facialHair: h % 3 === 0 ? 'stubble' : 'none',
    beardColor: hexHair,
    shoulderScale: 1.02,
    chestScale: 1.01,
    legScale: 1.03,
  };
}

/**
 * Computes FIFA / EA FC-style 6 Core Attributes (0–99) + Overall Rating (OVR)
 * deterministically from each legend's real in-game attributes & impactStats.
 */
export function computeSixCoreStats(spec: ClubPlayerSpec): SixCoreStats {
  const imp = resolveImpactStats(spec);
  const a = spec.attributes;
  const clamp99 = (v: number) => Math.max(40, Math.min(99, Math.round(v)));

  if (spec.role === 'GK') {
    const pace = clamp99(imp.sprintSpeed * 0.52 + imp.acceleration * 0.48);
    const shooting = clamp99(imp.kicking * 0.85 + a.shooting * 15);
    const passing = clamp99(imp.kicking * 0.58 + a.passing * 40);
    const dribbling = clamp99(imp.handling * 0.55 + imp.agility * 0.45);
    const defending = clamp99(imp.reflexes * 0.58 + imp.awareness * 0.42);
    const physicality = clamp99(imp.strength * 0.45 + imp.jumping * 0.55);
    const ovr = clamp99(imp.reflexes * 0.34 + imp.handling * 0.3 + imp.kicking * 0.16 + imp.awareness * 0.2);
    return { pace, shooting, passing, dribbling, defending, physicality, ovr };
  }

  const pace = clamp99(imp.sprintSpeed * 0.55 + imp.acceleration * 0.45);
  const shooting = clamp99(imp.finishing * 0.52 + a.shooting * 32 + imp.curve * 0.16);
  const passing = clamp99(a.passing * 44 + imp.crossing * 0.28 + imp.curve * 0.28);
  const dribbling = clamp99(imp.dribbling * 0.4 + imp.ballControl * 0.36 + imp.agility * 0.24);
  const defending = clamp99(imp.standTackle * 0.45 + imp.awareness * 0.3 + a.defending * 25);
  const physicality = clamp99(imp.strength * 0.44 + imp.jumping * 0.3 + imp.balance * 0.26);

  let ovrRaw: number;
  if (spec.role === 'FWD') {
    ovrRaw = pace * 0.22 + shooting * 0.32 + dribbling * 0.26 + passing * 0.1 + physicality * 0.1;
  } else if (spec.role === 'CAM' || spec.role === 'MID') {
    ovrRaw = passing * 0.28 + dribbling * 0.26 + pace * 0.15 + shooting * 0.14 + defending * 0.09 + physicality * 0.08;
  } else if (spec.role === 'CDM') {
    ovrRaw = defending * 0.28 + passing * 0.24 + physicality * 0.2 + dribbling * 0.16 + pace * 0.12;
  } else {
    // DEF
    ovrRaw = defending * 0.38 + physicality * 0.24 + pace * 0.18 + passing * 0.12 + dribbling * 0.08;
  }

  return {
    pace,
    shooting,
    passing,
    dribbling,
    defending,
    physicality,
    ovr: clamp99(ovrRaw + 4),
  };
}
