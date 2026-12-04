import * as THREE from 'three';
import {
  CENTER_CIRCLE_RADIUS,
  PENALTY_BOX_DEPTH,
  PENALTY_BOX_HALF_W,
  PITCH_HALF_L,
  PITCH_HALF_W,
  REGULATION_PITCH,
} from './Pitch';
import type {
  ClubDefinition,
  ClubPlayerSpec,
  DifficultyLevel,
  FormationId,
  PlayerRole,
  TeamSide,
} from './types';

export interface FormationSlot {
  role: PlayerRole;
  label: string;
  squadNumber: number;
  displayName: string;
  /** Normalized width offset in [-1, 1] (-1 = left touchline, +1 = right touchline from team's perspective) */
  nx: number;
  /** Normalized depth from own goal line [0 = own goal line, 1 = halfway line] */
  nz: number;
}

export interface FormationDefinition {
  id: FormationId;
  tag: string;
  slots: FormationSlot[]; // 7 slots: index 0 is always GK
}

export const FORMATION_ORDER: FormationId[] = [
  '3-2-1',
  '2-1-3',
  '2-1-2-1',
  '2-3-1',
  '3-1-2',
  '2-2-2',
  '2-0-4',
];

export const FORMATIONS: Record<FormationId, FormationDefinition> = {
  '3-2-1': {
    id: '3-2-1',
    tag: 'Defensive Shield — 3 Defenders, 2 Midfielders, 1 Striker',
    slots: [
      { role: 'GK', label: 'GK', squadNumber: 1, displayName: 'GOALKEEPER', nx: 0, nz: 0.04 },
      { role: 'DEF', label: 'LB', squadNumber: 3, displayName: 'LEFT BACK', nx: -0.52, nz: 0.27 },
      { role: 'DEF', label: 'CB', squadNumber: 4, displayName: 'SWEEPER', nx: 0, nz: 0.23 },
      { role: 'DEF', label: 'RB', squadNumber: 2, displayName: 'RIGHT BACK', nx: 0.52, nz: 0.27 },
      { role: 'MID', label: 'LCM', squadNumber: 6, displayName: 'BOX MID', nx: -0.28, nz: 0.55 },
      { role: 'MID', label: 'RCM', squadNumber: 8, displayName: 'TEMPO MID', nx: 0.28, nz: 0.55 },
      { role: 'FWD', label: 'ST', squadNumber: 10, displayName: 'STRIKER', nx: 0, nz: 0.86 },
    ],
  },
  '2-1-3': {
    id: '2-1-3',
    tag: 'Total Control 4-3-3 Holding — 2 Defenders, 1 Anchor, 3 Forwards',
    slots: [
      { role: 'GK', label: 'GK', squadNumber: 1, displayName: 'GOALKEEPER', nx: 0, nz: 0.04 },
      { role: 'DEF', label: 'LCB', squadNumber: 5, displayName: 'CENTER BACK', nx: -0.34, nz: 0.25 },
      { role: 'DEF', label: 'RCB', squadNumber: 4, displayName: 'STOPPER', nx: 0.34, nz: 0.25 },
      { role: 'CDM', label: 'CDM', squadNumber: 6, displayName: 'HOLDING MID', nx: 0, nz: 0.48 },
      { role: 'FWD', label: 'LW', squadNumber: 11, displayName: 'LEFT WING', nx: -0.58, nz: 0.8 },
      { role: 'FWD', label: 'ST', squadNumber: 9, displayName: 'STRIKER', nx: 0, nz: 0.88 },
      { role: 'FWD', label: 'RW', squadNumber: 10, displayName: 'RIGHT WING', nx: 0.58, nz: 0.8 },
    ],
  },
  '2-1-2-1': {
    id: '2-1-2-1',
    tag: 'Joga Bonito Diamond — 2 Defenders, 1 CDM, 2 Playmakers, 1 Striker',
    slots: [
      { role: 'GK', label: 'GK', squadNumber: 1, displayName: 'GOALKEEPER', nx: 0, nz: 0.04 },
      { role: 'DEF', label: 'LCB', squadNumber: 4, displayName: 'CENTER BACK', nx: -0.34, nz: 0.26 },
      { role: 'DEF', label: 'RCB', squadNumber: 5, displayName: 'STOPPER', nx: 0.34, nz: 0.26 },
      { role: 'CDM', label: 'CDM', squadNumber: 6, displayName: 'ANCHOR', nx: 0, nz: 0.45 },
      { role: 'CAM', label: 'LCAM', squadNumber: 8, displayName: 'PLAYMAKER', nx: -0.44, nz: 0.65 },
      { role: 'CAM', label: 'RCAM', squadNumber: 10, displayName: 'CREATOR', nx: 0.44, nz: 0.65 },
      { role: 'FWD', label: 'ST', squadNumber: 7, displayName: 'STRIKER', nx: 0, nz: 0.88 },
    ],
  },
  '2-3-1': {
    id: '2-3-1',
    tag: 'Balanced Tiki-Taka — 2 Defenders, 3 Midfielders, 1 Striker',
    slots: [
      { role: 'GK', label: 'GK', squadNumber: 1, displayName: 'GOALKEEPER', nx: 0, nz: 0.04 },
      { role: 'DEF', label: 'LCB', squadNumber: 4, displayName: 'CENTER BACK', nx: -0.34, nz: 0.28 },
      { role: 'DEF', label: 'RCB', squadNumber: 5, displayName: 'STOPPER', nx: 0.34, nz: 0.28 },
      { role: 'MID', label: 'LM', squadNumber: 8, displayName: 'LEFT MID', nx: -0.6, nz: 0.56 },
      { role: 'CAM', label: 'CM', squadNumber: 6, displayName: 'PLAYMAKER', nx: 0, nz: 0.54 },
      { role: 'MID', label: 'RM', squadNumber: 17, displayName: 'RIGHT MID', nx: 0.6, nz: 0.56 },
      { role: 'FWD', label: 'ST', squadNumber: 10, displayName: 'STRIKER', nx: 0, nz: 0.86 },
    ],
  },
  '3-1-2': {
    id: '3-1-2',
    tag: 'Twin-Striker Press — 3 Defenders, 1 Holding Mid, 2 Strikers',
    slots: [
      { role: 'GK', label: 'GK', squadNumber: 1, displayName: 'GOALKEEPER', nx: 0, nz: 0.04 },
      { role: 'DEF', label: 'LB', squadNumber: 3, displayName: 'LEFT BACK', nx: -0.52, nz: 0.26 },
      { role: 'DEF', label: 'CB', squadNumber: 5, displayName: 'SWEEPER', nx: 0, nz: 0.22 },
      { role: 'DEF', label: 'RB', squadNumber: 2, displayName: 'RIGHT BACK', nx: 0.52, nz: 0.26 },
      { role: 'CDM', label: 'CDM', squadNumber: 16, displayName: 'HOLDING MID', nx: 0, nz: 0.49 },
      { role: 'FWD', label: 'LS', squadNumber: 10, displayName: 'SECOND STRIKER', nx: -0.26, nz: 0.84 },
      { role: 'FWD', label: 'RS', squadNumber: 9, displayName: 'STRIKER', nx: 0.26, nz: 0.84 },
    ],
  },
  '2-2-2': {
    id: '2-2-2',
    tag: 'Compact Box-to-Box — 2 Defenders, 2 Engine Mids, 2 Strikers',
    slots: [
      { role: 'GK', label: 'GK', squadNumber: 1, displayName: 'GOALKEEPER', nx: 0, nz: 0.04 },
      { role: 'DEF', label: 'LCB', squadNumber: 5, displayName: 'CENTER BACK', nx: -0.34, nz: 0.29 },
      { role: 'DEF', label: 'RCB', squadNumber: 6, displayName: 'STOPPER', nx: 0.34, nz: 0.29 },
      { role: 'MID', label: 'LCM', squadNumber: 8, displayName: 'BOX MID', nx: -0.32, nz: 0.58 },
      { role: 'MID', label: 'RCM', squadNumber: 5, displayName: 'ENGINE MID', nx: 0.32, nz: 0.58 },
      { role: 'FWD', label: 'LS', squadNumber: 10, displayName: 'SECOND STRIKER', nx: -0.28, nz: 0.85 },
      { role: 'FWD', label: 'RS', squadNumber: 9, displayName: 'STRIKER', nx: 0.28, nz: 0.85 },
    ],
  },
  '2-0-4': {
    id: '2-0-4',
    tag: 'All-Out-Attack 4-2-4 — 2 Defenders, 4 Relentless Forwards',
    slots: [
      { role: 'GK', label: 'GK', squadNumber: 1, displayName: 'GOALKEEPER', nx: 0, nz: 0.04 },
      { role: 'DEF', label: 'LCB', squadNumber: 6, displayName: 'CENTER BACK', nx: -0.34, nz: 0.26 },
      { role: 'DEF', label: 'RCB', squadNumber: 2, displayName: 'STOPPER', nx: 0.34, nz: 0.26 },
      { role: 'FWD', label: 'LW', squadNumber: 10, displayName: 'LEFT WING', nx: -0.65, nz: 0.78 },
      { role: 'FWD', label: 'F9', squadNumber: 14, displayName: 'FALSE 9', nx: -0.22, nz: 0.69 },
      { role: 'FWD', label: 'ST', squadNumber: 9, displayName: 'STRIKER', nx: 0.22, nz: 0.88 },
      { role: 'FWD', label: 'RW', squadNumber: 11, displayName: 'RIGHT WING', nx: 0.65, nz: 0.78 },
    ],
  },
};

export function getClubPlayersForFormation(
  club: ClubDefinition,
  formationId: FormationId
): ClubPlayerSpec[] {
  // Club rosters are ordered [GK, DEF..., MID/CDM/CAM..., FWD...] from back to front.
  // Each formation's slots are also ordered [GK, backline..., midfield..., forwards...],
  // so index-aligned mapping preserves natural back-to-front positioning cleanly!
  const form = FORMATIONS[formationId];
  return form.slots.map((_, idx) => club.players[idx] ?? club.players[0]);
}

export interface DifficultyProfile {
  gkReactionDelay: number;
  gkDiveSpeed: number;
  aiDecisionInterval: number;
  passErrorAngleRad: number;
  aiSprintThreshold: number;
  tackleAggression: number;
  aiTopSpeedScale: number;
}

export const DIFFICULTY_PROFILES: Record<DifficultyLevel, DifficultyProfile> = {
  Amateur: {
    gkReactionDelay: 0.26,
    gkDiveSpeed: 9.6,
    aiDecisionInterval: 0.54,
    passErrorAngleRad: 0.15,
    aiSprintThreshold: 0.52,
    tackleAggression: 0.36,
    aiTopSpeedScale: 0.96,
  },
  Pro: {
    gkReactionDelay: 0.16,
    gkDiveSpeed: 11.4,
    aiDecisionInterval: 0.38,
    passErrorAngleRad: 0.075,
    aiSprintThreshold: 0.72,
    tackleAggression: 0.64,
    aiTopSpeedScale: 1.0,
  },
  Legend: {
    gkReactionDelay: 0.08,
    gkDiveSpeed: 13.0,
    aiDecisionInterval: 0.25,
    passErrorAngleRad: 0.03,
    aiSprintThreshold: 0.9,
    tackleAggression: 0.86,
    aiTopSpeedScale: 1.03,
  },
};

/**
 * Computes kick-off position on the pitch respecting 1st/2nd half sides.
 * When homeAttacksNorth is true: Home owns +Z half & attacks -Z; Away owns -Z half & attacks +Z.
 */
export function getKickoffPosition(
  slot: FormationSlot,
  teamSide: TeamSide,
  isKickoffTeam: boolean,
  isPrimaryTaker: boolean,
  out: THREE.Vector3,
  homeAttacksNorth = true,
  isSecondaryTaker = false
): THREE.Vector3 {
  const halfW = REGULATION_PITCH.width * 0.44;
  const halfL = REGULATION_PITCH.length * 0.5;
  const attacksNorth = teamSide === 'home' ? homeAttacksNorth : !homeAttacksNorth;
  const signZ = attacksNorth ? 1 : -1;
  const signX = attacksNorth ? 1 : -1;

  if (isKickoffTeam && isPrimaryTaker) {
    return out.set(0, 0, signZ * 0.85);
  }

  if (isKickoffTeam && isSecondaryTaker) {
    // Second kick-off taker positioned cleanly beside/behind center spot in own half
    return out.set(signX * 1.65, 0, signZ * 1.45);
  }

  const x = slot.nx * halfW * signX;
  let z = signZ * (halfL * (1 - slot.nz));

  // Ensure all non-takers stay strictly in their own half AND outside the 6.5m 7v7 center circle
  const minCircleClear = CENTER_CIRCLE_RADIUS + 0.85;
  const distFromCenter = Math.hypot(x, z);
  if (distFromCenter < minCircleClear) {
    z = signZ * Math.max(Math.abs(z), minCircleClear + 0.35);
  }
  // Never cross halfway line
  if (signZ > 0) {
    z = Math.max(1.6, z);
  } else {
    z = Math.min(-1.6, z);
  }

  return out.set(x, 0, z);
}

/**
 * Strict structured formation lanes during GK_HOLDING and GOAL_KICK:
 * - Distributing team: CBs wide on the edge of the penalty box, Midfielders central in open
 *   passing pockets, Forwards upfield near the halfway line (strictly onside).
 * - Defending team: Drops cleanly into a structured mid-block outside the box marking passing lanes.
 */
export function getGKDistributionPosition(
  slot: FormationSlot,
  teamSide: TeamSide,
  isHoldingTeam: boolean,
  homeAttacksNorth: boolean,
  out: THREE.Vector3
): THREE.Vector3 {
  const attacksNorth = teamSide === 'home' ? homeAttacksNorth : !homeAttacksNorth;
  const attackDir = attacksNorth ? -1 : 1; // -1 = attacking -Z, +1 = attacking +Z
  const halfL = PITCH_HALF_L;
  const maxX = PITCH_HALF_W - 2.0;
  const maxZ = PITCH_HALF_L - 2.5;
  const ownGoalZ = attacksNorth ? halfL : -halfL;
  const signX = attacksNorth ? 1 : -1;

  if (slot.role === 'GK') {
    return out.set(0, 0, ownGoalZ + attackDir * (isHoldingTeam ? 3.2 : 2.4));
  }

  if (isHoldingTeam) {
    // Distributing team strictly in clean build-up lanes scaled to 64m x 42m (box = 12m x 24m)
    if (slot.role === 'DEF') {
      const lateralSign = slot.nx === 0 ? 0 : Math.sign(slot.nx);
      const wideX =
        lateralSign === 0
          ? 0
          : lateralSign * signX * (Math.abs(slot.nx) > 0.45 ? PENALTY_BOX_HALF_W + 1.5 : PENALTY_BOX_HALF_W - 1.8);
      const edgeDepth = lateralSign === 0 ? PENALTY_BOX_DEPTH + 1.5 : PENALTY_BOX_DEPTH + 0.3;
      return out.set(
        THREE.MathUtils.clamp(wideX, -maxX, maxX),
        0,
        ownGoalZ + attackDir * edgeDepth
      );
    }

    if (slot.role === 'CDM') {
      const x = slot.nx * 10.5 * signX;
      return out.set(x, 0, ownGoalZ + attackDir * 19.5);
    }

    if (slot.role === 'MID' || slot.role === 'CAM') {
      const pocketX =
        slot.nx === 0 ? 0 : Math.sign(slot.nx) * signX * THREE.MathUtils.clamp(Math.abs(slot.nx) * 14, 5.2, 12.5);
      const depth = slot.role === 'CAM' ? 27.5 : 23.0;
      return out.set(pocketX, 0, ownGoalZ + attackDir * depth);
    }

    // Forwards: stretched upfield near the halfway line (strictly onside, ready for punt or buildup)
    const fwdX = slot.nx * 15.5 * signX;
    const fwdDepth = Math.abs(slot.nx) > 0.35 ? 31.0 : 33.0;
    return out.set(
      THREE.MathUtils.clamp(fwdX, -maxX, maxX),
      0,
      THREE.MathUtils.clamp(ownGoalZ + attackDir * fwdDepth, -maxZ, maxZ)
    );
  }

  // Opposing team: structured mid-block marking passing lanes (strictly outside opponent's 12m box)
  if (slot.role === 'DEF') {
    const x = slot.nx * 13.5 * signX;
    return out.set(x, 0, ownGoalZ + attackDir * 19.0);
  }

  if (slot.role === 'CDM' || slot.role === 'MID' || slot.role === 'CAM') {
    const x = slot.nx * 13.5 * signX;
    const depth = slot.role === 'CDM' ? 28.0 : slot.role === 'CAM' ? 37.5 : 33.0;
    return out.set(
      THREE.MathUtils.clamp(x, -maxX, maxX),
      0,
      THREE.MathUtils.clamp(ownGoalZ + attackDir * depth, -maxZ, maxZ)
    );
  }

  // Opposing forwards: screen outside opponent's penalty box (at least 14.5m from opponent's goal line)
  const oppFwdX = slot.nx * 13.0 * signX;
  const maxAllowedDepth = REGULATION_PITCH.length - (PENALTY_BOX_DEPTH + 2.8);
  return out.set(
    THREE.MathUtils.clamp(oppFwdX, -maxX, maxX),
    0,
    THREE.MathUtils.clamp(ownGoalZ + attackDir * maxAllowedDepth, -maxZ, maxZ)
  );
}

/**
 * Strict 100% Zone-Based Tactical Anchor (64m × 42m 7v7):
 * Every role obeys explicit depth & width corridors so defenders hold the backline,
 * midfielders link the center, and forwards lead the line—tracking the ball smoothly
 * within their assigned tactical zone without ever wandering or clumping.
 */
export function getTacticalAnchor(
  slot: FormationSlot,
  teamSide: TeamSide,
  ballPos: THREE.Vector3,
  teamHasPossession: boolean,
  out: THREE.Vector3,
  homeAttacksNorth = true
): THREE.Vector3 {
  const attacksNorth = teamSide === 'home' ? homeAttacksNorth : !homeAttacksNorth;
  const attackDir = attacksNorth ? -1 : 1;
  const halfL = PITCH_HALF_L;
  const ownGoalZ = attacksNorth ? halfL : -halfL;
  const signX = attacksNorth ? 1 : -1;

  if (slot.role === 'GK') {
    const goalZ = ownGoalZ + attackDir * 1.8;
    return out.set(THREE.MathUtils.clamp(ballPos.x * 0.14, -1.9, 1.9), 0, goalZ);
  }

  const halfW = PITCH_HALF_W * 0.86;
  const maxX = PITCH_HALF_W - 1.6;
  const maxZ = PITCH_HALF_L - 2.2;

  // Ball progression ratio [0 = own goal, 1 = opp goal]
  const ballProgress = THREE.MathUtils.clamp(
    ((ballPos.z - ownGoalZ) * attackDir) / REGULATION_PITCH.length,
    0,
    1
  );

  // Hard role depth corridors [minDepth, maxDepth] as fraction of 64m pitch length
  let minDepth = 0.14;
  let maxDepth = 0.88;
  let baseDepth = slot.nz;
  if (slot.role === 'DEF') {
    minDepth = 0.13;
    maxDepth = teamHasPossession ? 0.54 : 0.44;
    baseDepth = teamHasPossession ? 0.34 : 0.24;
  } else if (slot.role === 'CDM') {
    minDepth = 0.24;
    maxDepth = teamHasPossession ? 0.64 : 0.56;
    baseDepth = teamHasPossession ? 0.48 : 0.38;
  } else if (slot.role === 'MID') {
    minDepth = 0.3;
    maxDepth = teamHasPossession ? 0.78 : 0.68;
    baseDepth = teamHasPossession ? 0.56 : 0.46;
  } else if (slot.role === 'CAM') {
    minDepth = 0.38;
    maxDepth = teamHasPossession ? 0.84 : 0.72;
    baseDepth = teamHasPossession ? 0.64 : 0.52;
  } else {
    // FWD
    minDepth = teamHasPossession ? 0.52 : 0.44;
    maxDepth = 0.91;
    baseDepth = teamHasPossession ? 0.76 : 0.62;
  }

  // Smooth ball-tracking shift strictly clamped inside role depth corridor
  const ballShift = (ballProgress - 0.5) * 0.46;
  const effectiveDepth = THREE.MathUtils.clamp(baseDepth + ballShift, minDepth, maxDepth);

  // Lateral lane corridor around slot.nx with disciplined ball sway (no sideline bunching)
  const baseLaneX = slot.nx * halfW * signX * (teamHasPossession ? 0.84 : 0.7);
  const lateralCorridor = Math.abs(slot.nx) < 0.15 ? 7.2 : 6.2;
  const desiredX = baseLaneX + ballPos.x * 0.42;
  const targetX = THREE.MathUtils.clamp(
    THREE.MathUtils.clamp(desiredX, baseLaneX - lateralCorridor, baseLaneX + lateralCorridor),
    -maxX,
    maxX
  );
  const targetZ = ownGoalZ + attackDir * (effectiveDepth * REGULATION_PITCH.length);

  return out.set(targetX, 0, THREE.MathUtils.clamp(targetZ, -maxZ, maxZ));
}
