import * as THREE from 'three';

export type CameraMode = 'TV' | 'Action' | 'Follow' | 'Top';

export const CAMERA_MODES: CameraMode[] = ['TV', 'Action', 'Follow', 'Top'];

export type FormationId =
  | '3-2-1'
  | '2-1-3'
  | '2-1-2-1'
  | '2-3-1'
  | '3-1-2'
  | '2-2-2'
  | '2-0-4';

export type PresetClubId =
  | 'galactico'
  | 'total_control'
  | 'joga_bonito'
  | 'tiki_taka'
  | 'twin_press'
  | 'box_to_box'
  | 'all_out_attack';

export type ClubId = PresetClubId | (string & {});

export type DifficultyLevel = 'Amateur' | 'Pro' | 'Legend';

export type MatchDurationMinutes = 2 | 3 | 5;

export type PlayerRole = 'GK' | 'DEF' | 'CDM' | 'MID' | 'CAM' | 'FWD';

export type TeamSide = 'home' | 'away';

export type MatchPhase =
  | 'prematch'
  | 'kickoff_ready'
  | 'playing'
  | 'set_piece_ready'
  | 'free_kick_pov'
  | 'goal_slowmo'
  | 'celebration'
  | 'goal_replay'
  | 'var_review'
  | 'offside_freeze'
  | 'referee_lock'
  | 'blackout'
  | 'halftime'
  | 'penalties'
  | 'fulltime'
  | 'paused';

export type SetPieceType = 'Throw-in' | 'Corner Kick' | 'Goal Kick' | 'Free Kick' | 'Penalty';

export type MenuScreen = 'title' | 'clubs' | 'formation';

export type HairstyleId = 'fade' | 'mohawk' | 'curtain' | 'topknot' | 'afro';

export type PassKind = 'ground' | 'lob' | 'one_two';
export type ThroughKind = 'ground' | 'lob';
export type ShotKind = 'power' | 'finesse' | 'chip' | 'fake';
export type SkillKind =
  | 'rainbow_flick'
  | 'open_up_fake_shot'
  | 'lane_change_left'
  | 'lane_change_right'
  | 'roulette'
  | 'heel_to_heel';
export type ChargingAction = 'none' | 'pass' | 'through' | 'clear' | 'shoot';

export type FootPreference = 'Left' | 'Right';

export type PlayerPoseMode =
  | 'normal'
  | 'standing_tackle'
  | 'intercept_lunge'
  | 'gk_throw'
  | 'throw_in_hold'
  | 'throw_in_throw'
  | 'skill_stun'
  | 'skill_fake_windup'
  | 'plant_pivot'
  | 'aerial_jump'
  | 'gk_high_claim'
  | 'gk_holding'
  | 'gk_fist_pump'
  | 'celebrate_airplane'
  | 'celebrate_kneeslide'
  | 'celebrate_siuu'
  | 'frustrated_hips'
  | 'frustrated_knees'
  | 'frustrated_head'
  | 'fall_trip'
  | 'slide_recovery';

export interface ImpactStats {
  sprintSpeed: number; // 50..99
  acceleration: number; // 50..99
  dribbling: number; // 50..99
  ballControl: number; // 50..99
  curve: number; // 50..99
  crossing: number; // 50..99
  finishing: number; // 50..99
  weakFoot: 1 | 2 | 3 | 4 | 5;
  dominantFoot: FootPreference;
  standTackle: number; // 50..99
  strength: number; // 50..99
  balance: number; // 50..99
  jumping: number; // 50..99
  headingAccuracy: number; // 50..99
  reflexes: number; // 50..99
  handling: number; // 50..99
  kicking: number; // 50..99
  agility: number; // 50..99
  awareness: number; // 50..99
  heightMeters: number; // 1.68..1.98
  longThrow: boolean;
}

export interface PlayerAttributes {
  pace: number;
  shooting: number;
  passing: number;
  defending: number;
  dribbling: number;
}

export interface SixCoreStats {
  pace: number; // 0..99
  shooting: number; // 0..99
  passing: number; // 0..99
  dribbling: number; // 0..99
  defending: number; // 0..99
  physicality: number; // 0..99
  ovr: number; // 0..99
}

export interface ClubPlayerSpec {
  name: string;
  shortName: string;
  number: number;
  positionTag: string;
  role: PlayerRole;
  hairstyle: HairstyleId;
  hairColor: number;
  attributes: PlayerAttributes;
  impact?: Partial<ImpactStats>;
}

export interface ClubDefinition {
  id: ClubId;
  name: string;
  shortCode: string;
  kitLabel: string;
  defaultFormation: FormationId;
  tacticalStyle: string;
  kitColors: {
    primary: number;
    trim: number;
    shorts: number;
    boot: number;
    gkPrimary: number;
    primaryHex: string;
    trimHex: string;
    gkPrimaryHex?: string;
  };
  players: ClubPlayerSpec[]; // 7 starters: index 0 is GK, 1..6 outfield
  bench: ClubPlayerSpec[]; // 5-Man Legend Bench
  isCustom?: boolean;
}

export interface InputState {
  moveX: number;
  moveZ: number;
  isSprinting: boolean;
  faceUpDribble: boolean;

  // Skill move trigger (FC Mobile 5-skill directional gesture system)
  skillTriggered: boolean;
  skillMoveRequested: SkillKind | null;

  // Pass / Through / Clear / Shoot with charge power (0..1)
  chargingAction: ChargingAction;
  chargePower: number; // 0..1 while charging

  passReleased: PassKind | null;
  passPower: number;

  throughReleased: ThroughKind | null;
  throughPower: number;

  clearReleased: boolean;
  clearPower: number;

  shootReleased: ShotKind | null;
  shootPower: number;

  // Defending controls
  standingTacklePressed: boolean;
  slideTacklePressed: boolean;
  secondDefHeld: boolean;
  rushGkTriggered: boolean;
  switchPressed: boolean;

  // Protected GK distribution controls
  gkKickPressed: boolean;
  gkThrowPressed: boolean;
  gkDropPressed: boolean;

  // System
  cameraCyclePressed: boolean;
  pausePressed: boolean;
  anyGameplayInputThisFrame: boolean;
  timeSinceLastUserInput: number;
}

export interface CylinderSegmentCollider {
  start: THREE.Vector3;
  end: THREE.Vector3;
  radius: number;
  restitution: number;
}

export interface GoalBox {
  id: 'north' | 'south';
  teamTarget: TeamSide;
  lineZ: number;
  outwardSign: 1 | -1;
  halfWidth: number;
  height: number;
  depth: number;
}

export interface GoalScoredEvent {
  goalId: 'north' | 'south';
  scoringTeam: TeamSide;
  shotSpeedKmh: number;
  spinRpm: number;
}

export interface OutOfBoundsEvent {
  type: SetPieceType;
  awardedTo: TeamSide;
  restartPos: THREE.Vector3;
}

export interface RadarEntity {
  x: number;
  z: number;
  team: TeamSide;
  isControlled: boolean;
  isGK: boolean;
}

export interface RadarSnapshot {
  players: RadarEntity[];
  ballX: number;
  ballZ: number;
}

export interface MatchGoalRecord {
  scorerName: string;
  scorerNumber: number;
  assistName?: string;
  team: TeamSide;
  minute: number;
}

export interface MatchCardRecord {
  playerName: string;
  team: TeamSide;
  card: 'Y' | 'R';
  minute: number;
}

export interface MatchReportSummary {
  homeScore: number;
  awayScore: number;
  homePossessionPct: number;
  homeShots: number;
  awayShots: number;
  homeShotsOnTarget: number;
  awayShotsOnTarget: number;
  homeXG: number;
  awayXG: number;
  homePassAccuracy: number;
  awayPassAccuracy: number;
  homeSaves: number;
  awaySaves: number;
  homeFouls: number;
  awayFouls: number;
  goals: MatchGoalRecord[];
  cards: MatchCardRecord[];
  motmName: string;
  motmRating: number;
  motmTeam: TeamSide;
  decidedByPenalties: boolean;
  penaltyHomeScore: number;
  penaltyAwayScore: number;
}

export interface PenaltyStateSummary {
  active: boolean;
  isStandalone: boolean;
  round: number;
  currentTurnTeam: TeamSide;
  phase: 'aim' | 'running' | 'result' | 'finished';
  homeResults: Array<'goal' | 'miss' | 'pending'>;
  awayResults: Array<'goal' | 'miss' | 'pending'>;
  homeScore: number;
  awayScore: number;
  promptText: string;
  aimZoneLabel?: string;
  winner: TeamSide | null;
}

export interface FreeKickStateSummary {
  active: boolean;
  takerName: string;
  takerCurve: number;
  distanceMeters: number;
  phase: 'aim' | 'flight';
  promptText: string;
  hasDrawnCurve: boolean;
}

export interface PitchPlayerSummary {
  id: string;
  slotIndex: number;
  name: string;
  shortName: string;
  number: number;
  role: PlayerRole;
  positionTag: string;
  stamina: number;
  hasYellowCard: boolean;
  hasRedCard: boolean;
  attributes: PlayerAttributes;
}

export interface OverheadTagState {
  visible: boolean;
  screenX: number;
  screenY: number;
  playerName: string;
  stamina: number; // 0..100
  isCharging: boolean;
  chargePower: number; // 0..1
  chargeLabel: string; // 'SHOT' | 'PASS' | 'THROUGH' | 'CLEAR'
}

export interface GameHudState {
  matchPhase: MatchPhase;
  homeClubId: ClubId;
  awayClubId: ClubId;
  homeClubName: string;
  awayClubName: string;
  homeFullName: string;
  awayFullName: string;
  homeKitHex: string;
  awayKitHex: string;
  formationId: FormationId;
  awayFormationId: FormationId;
  difficulty: DifficultyLevel;
  matchDurationMinutes: MatchDurationMinutes;
  broadcastMinute: number;
  broadcastClockLabel: string;
  injuryTimeMinutes: number;
  inInjuryTime: boolean;
  matchHalf: 1 | 2;
  homeScore: number;
  awayScore: number;
  stamina: number;
  chargePower: number;
  chargingAction: ChargingAction;
  cameraMode: CameraMode;
  lastGoal: GoalScoredEvent | null;
  lastScorerName: string | null;
  setPieceBanner: string | null;
  waitingForUserSetPiece: boolean;
  possessionSide: TeamSide | null;
  isUserTeamInPossession: boolean;
  isInOwnHalf: boolean;
  activePlayerNumber: number;
  activePlayerName: string;
  activePlayerRole: PlayerRole;
  kickoffIntroRemaining: number;
  isUserKickoff: boolean;
  kickoffCountdownRemaining: number;
  isAutoAiActive: boolean;
  secondDefActive: boolean;
  blackoutOpacity: number;
  varBanner: string | null;
  varGoalLinePct: number | null;
  cornerTargetZone: 'Near Post' | 'Penalty Spot' | 'Far Post' | null;
  lockedSetPieceTeammate: string | null;
  aerialDuelActive: boolean;
  activePlayerWeakFoot: number;
  activePlayerFoot: FootPreference;
  commentaryText: string | null;
  speechMuted: boolean;
  muted: boolean;
  penaltyState: PenaltyStateSummary | null;
  freeKickState: FreeKickStateSummary | null;
  advantageTeam: TeamSide | null;
  offsideBanner: boolean;
  subsUsed: number;
  maxSubs: number;
  matchReport: MatchReportSummary | null;
  homePitchLineup: PitchPlayerSummary[];
  homeBench: ClubPlayerSpec[];
  homeBenchStamina: number[];
  isUserGkHolding: boolean;
  gkHoldRemaining: number;
  isGoalReplay: boolean;
  refereeCallBanner: string | null;
  webglError: string | null;
}

export interface PitchConfig {
  length: number;
  width: number;
  goalWidth: number;
  goalHeight: number;
  goalDepth: number;
  postRadius: number;
}
