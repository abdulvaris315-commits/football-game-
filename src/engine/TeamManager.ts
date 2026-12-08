import * as THREE from 'three';
import { AerialSystem } from './AerialSystem';
import { AIController } from './AIController';
import { BALL_AIR_DRAG, type Ball } from './Ball';
import {
  DIFFICULTY_PROFILES,
  FORMATIONS,
  getClubPlayersForFormation,
  getGKDistributionPosition,
  getKickoffPosition,
  getTacticalAnchor,
} from './Formations';
import { GoalkeeperAI } from './GoalkeeperAI';
import { PassingSystem } from './PassingSystem';
import type { PhysicsEngine } from './PhysicsEngine';
import {
  PENALTY_BOX_DEPTH,
  PENALTY_BOX_HALF_W,
  PITCH_HALF_L,
  PITCH_HALF_W,
} from './Pitch';
import type { SoundFX } from './SoundFX';
import { StickmanPlayer } from './StickmanPlayer';
import {
  CLUB_ORDER,
  LEGENDARY_CLUBS,
  getClubById,
  getContrastingOpponentId,
  resolveImpactStats,
} from './TeamsData';
import type {
  ClubId,
  ClubPlayerSpec,
  DifficultyLevel,
  FormationId,
  InputState,
  OutOfBoundsEvent,
  PitchPlayerSummary,
  RadarEntity,
  RadarSnapshot,
  TeamSide,
} from './types';

const _posTmp = new THREE.Vector3();
const _predBallPos = new THREE.Vector3();
const _kickVelTmp = new THREE.Vector3();

export interface TeamUpdateCallbacks {
  onResetIdleTimer: () => void;
  onPassAttempt?: (player: StickmanPlayer, exemptSetPiece?: boolean) => void;
  onPassCompletion?: (player: StickmanPlayer) => void;
  onShotTaken?: (player: StickmanPlayer, onTarget: boolean) => void;
  onSave?: (gk: StickmanPlayer) => void;
  onFoul?: (offender: StickmanPlayer, victimPos: THREE.Vector3, inPenaltyArea: boolean) => void;
  onTackleWon?: (tackler: StickmanPlayer) => void;
  onControlSwitched?: () => void;
  onPowerShot?: () => void;
  onConsumedBufferedKick?: () => void;
}

/**
 * Manages both 7-player squads (1 GK + 6 Outfield each) + 5-Man Legend Bench:
 * - Manual Substitution & Live 2D Tactics Slot Swapping
 * - Set-piece waiting (never steals user Kickoffs, Throw-ins, Corners, Goal Kicks, Free Kicks)
 * - Automatic Attack/Possession switching + Manual SWITCH (Q) + 2ND DEF double-team + RUSH GK
 * - Fake Shot 0.6s defender stun & slide-tackle foul evaluation
 */
export class TeamManager {
  public readonly homePlayers: StickmanPlayer[] = [];
  public readonly awayPlayers: StickmanPlayer[] = [];

  public readonly homeGK: GoalkeeperAI;
  public readonly awayGK: GoalkeeperAI;
  private readonly aiController = new AIController();
  private readonly aerialSystem = new AerialSystem();

  public activeUserPlayer: StickmanPlayer;
  public secondDefPlayer: StickmanPlayer | null = null;
  public homeClubId: ClubId = 'galactico';
  public awayClubId: ClubId = getContrastingOpponentId('galactico');
  public formationId: FormationId = LEGENDARY_CLUBS.galactico.defaultFormation;
  public difficulty: DifficultyLevel = 'Pro';
  public homeAttacksNorth = true;
  public kickoffWaitForTouch = false;
  public kickoffTeam: TeamSide = 'home';

  // Live rosters (7 Pitch Starters + 5 Bench with rapid rolling stamina recovery)
  public homeLineupSpecs: ClubPlayerSpec[] = [];
  public homeBenchSpecs: ClubPlayerSpec[] = [];
  public homeBenchStamina: number[] = [100, 100, 100, 100, 100];

  // Seamless AI handoff timers (only during active 'playing' phase, never during user set-pieces)
  public kickoffAutoTimer = 0;
  public isAutoAiActive = false;

  // Switching hysteresis, possession buffer & foul cooldown
  private autoSwitchEvalTimer = 0;
  private autoSwitchCooldown = 0;
  private foulCheckCooldown = 0;
  private lastTouchPlayerId: string | null = null;
  private onControlSwitchedHook: (() => void) | null = null;
  private stablePossessionSide: TeamSide | null = null;
  private pendingPossessionSide: TeamSide | null = null;
  private possessionBufferTimer = 0;

  // Ball-Locked Automatic Pass Reception (ground & aerial)
  private incomingPassReceiverId: string | null = null;
  private incomingPassTimer = 0;

  // Smooth velocity-steered set-piece formation targets (zero player teleporting & zero ghost kicks)
  private readonly setPieceTargets = new Map<string, THREE.Vector3>();
  private activeSetPieceTakerId: string | null = null;
  private pendingSetPieceKickInput: InputState | null = null;
  private readonly pendingSetPieceAimDir = new THREE.Vector3();

  // Match telemetry counters
  public homeShots = 0;
  public awayShots = 0;
  public homePossessionTicks = 0;
  public awayPossessionTicks = 0;

  private readonly radarPlayers: RadarEntity[] = [];
  private readonly radarSnapshot: RadarSnapshot = {
    players: this.radarPlayers,
    ballX: 0,
    ballZ: 0,
  };

  constructor(scene: THREE.Scene) {
    const homeClub = getClubById(this.homeClubId);
    const awayClub = getClubById(this.awayClubId);
    const homeForm = FORMATIONS[this.formationId];
    const awayForm = FORMATIONS[awayClub.defaultFormation];
    const homeSpecs = getClubPlayersForFormation(homeClub, this.formationId);
    const awaySpecs = getClubPlayersForFormation(awayClub, awayClub.defaultFormation);

    this.homeLineupSpecs = homeSpecs.map((s) => ({ ...s, attributes: { ...s.attributes } }));
    this.homeBenchSpecs = homeClub.bench.map((s) => ({ ...s, attributes: { ...s.attributes } }));
    this.homeBenchStamina = this.homeBenchSpecs.map(() => 100);

    for (let i = 0; i < 7; i++) {
      const slot = homeForm.slots[i];
      const spec = this.homeLineupSpecs[i];
      const isGK = slot.role === 'GK';
      const player = new StickmanPlayer(scene, {
        id: `home_${i}`,
        team: 'home',
        role: slot.role,
        slotIndex: i,
        squadNumber: spec.number,
        displayName: spec.shortName.toUpperCase(),
        fullName: spec.name,
        hairstyle: spec.hairstyle,
        hairColor: spec.hairColor,
        primaryColor: isGK ? homeClub.kitColors.gkPrimary : homeClub.kitColors.primary,
        shortsColor: homeClub.kitColors.shorts,
        trimColor: homeClub.kitColors.trim,
        bootColor: isGK ? homeClub.kitColors.gkPrimary : homeClub.kitColors.boot,
        gloveColor: isGK ? 0xfacc15 : 0x111111,
        attributes: spec.attributes,
        isControlled: false,
        facingYaw: Math.PI,
      });
      player.fullName = spec.name;
      player.positionTag = spec.positionTag;
      player.impactStats = resolveImpactStats(spec);
      const heightScale = THREE.MathUtils.clamp(player.impactStats.heightMeters / 1.82, 0.92, 1.07);
      player.rootGroup.scale.set(1, heightScale, 1);
      this.homePlayers.push(player);
      this.radarPlayers.push({ x: 0, z: 0, team: 'home', isControlled: false, isGK });
    }

    for (let i = 0; i < 7; i++) {
      const slot = awayForm.slots[i];
      const spec = awaySpecs[i];
      const isGK = slot.role === 'GK';
      const player = new StickmanPlayer(scene, {
        id: `away_${i}`,
        team: 'away',
        role: slot.role,
        slotIndex: i,
        squadNumber: spec.number,
        displayName: spec.shortName.toUpperCase(),
        fullName: spec.name,
        hairstyle: spec.hairstyle,
        hairColor: spec.hairColor,
        primaryColor: isGK ? awayClub.kitColors.gkPrimary : awayClub.kitColors.primary,
        shortsColor: awayClub.kitColors.shorts,
        trimColor: awayClub.kitColors.trim,
        bootColor: isGK ? awayClub.kitColors.gkPrimary : awayClub.kitColors.boot,
        gloveColor: isGK ? 0xfacc15 : 0x111111,
        attributes: spec.attributes,
        isControlled: false,
        facingYaw: 0,
      });
      player.fullName = spec.name;
      player.positionTag = spec.positionTag;
      player.impactStats = resolveImpactStats(spec);
      const heightScale = THREE.MathUtils.clamp(player.impactStats.heightMeters / 1.82, 0.92, 1.07);
      player.rootGroup.scale.set(1, heightScale, 1);
      this.awayPlayers.push(player);
      this.radarPlayers.push({ x: 0, z: 0, team: 'away', isControlled: false, isGK });
    }

    this.homeGK = new GoalkeeperAI(this.homePlayers[0]);
    this.awayGK = new GoalkeeperAI(this.awayPlayers[0]);

    this.activeUserPlayer = this.homePlayers[6];
    this.activeUserPlayer.setControlled(true);

    this.arrangeKickoff('home', false);
  }

  public setOnControlSwitched(cb: (() => void) | null): void {
    this.onControlSwitchedHook = cb;
  }

  public setHomeClub(id: ClubId, syncDefaultFormation = true): void {
    this.homeClubId = id;
    const club = getClubById(id);
    if (syncDefaultFormation) {
      this.formationId = club.defaultFormation;
    }
    this.homeLineupSpecs = getClubPlayersForFormation(club, this.formationId).map((s) => ({
      ...s,
      attributes: { ...s.attributes },
    }));
    this.homeBenchSpecs = club.bench.map((s) => ({ ...s, attributes: { ...s.attributes } }));
    this.homeBenchStamina = this.homeBenchSpecs.map(() => 100);
    this.applyHomeClubAndFormation();

    if (this.awayClubId === id) {
      const nextAway = CLUB_ORDER.find((c) => c !== id) ?? getContrastingOpponentId(id);
      this.setAwayClub(nextAway);
    }
  }

  public setAwayClub(id: ClubId): void {
    this.awayClubId = id;
    const club = getClubById(id);
    const form = FORMATIONS[club.defaultFormation];
    const specs = getClubPlayersForFormation(club, club.defaultFormation);
    for (let i = 0; i < 7; i++) {
      this.awayPlayers[i].applyClubProfile(specs[i], club.kitColors, form.slots[i].role);
    }
  }

  public setFormation(id: FormationId): void {
    this.formationId = id;
    const form = FORMATIONS[this.formationId];
    const club = getClubById(this.homeClubId);
    for (let i = 0; i < 7; i++) {
      const spec = this.homeLineupSpecs[i];
      if (spec) {
        this.homePlayers[i].applyClubProfile(spec, club.kitColors, form.slots[i].role);
      }
    }
  }

  private applyHomeClubAndFormation(): void {
    const club = getClubById(this.homeClubId);
    const form = FORMATIONS[this.formationId];
    for (let i = 0; i < 7; i++) {
      const spec = this.homeLineupSpecs[i] ?? club.players[i];
      this.homePlayers[i].applyClubProfile(spec, club.kitColors, form.slots[i].role);
      this.homePlayers[i].hasYellowCard = false;
      this.homePlayers[i].hasRedCard = false;
    }
  }

  public swapPitchSlots(slotA: number, slotB: number): void {
    if (slotA < 0 || slotA >= 7 || slotB < 0 || slotB >= 7 || slotA === slotB) return;
    // Prevent moving GK out unless intended, or allow outfield swaps seamlessly
    if (slotA === 0 || slotB === 0) return;

    const tempSpec = this.homeLineupSpecs[slotA];
    this.homeLineupSpecs[slotA] = this.homeLineupSpecs[slotB];
    this.homeLineupSpecs[slotB] = tempSpec;

    const pA = this.homePlayers[slotA];
    const pB = this.homePlayers[slotB];
    const stamA = pA.stamina;
    const stamB = pB.stamina;
    const yA = pA.hasYellowCard;
    const yB = pB.hasYellowCard;

    const club = getClubById(this.homeClubId);
    const form = FORMATIONS[this.formationId];
    pA.applyClubProfile(this.homeLineupSpecs[slotA], club.kitColors, form.slots[slotA].role);
    pB.applyClubProfile(this.homeLineupSpecs[slotB], club.kitColors, form.slots[slotB].role);
    pA.stamina = stamB;
    pB.stamina = stamA;
    pA.hasYellowCard = yB;
    pB.hasYellowCard = yA;
  }

  public substituteBenchPlayer(pitchSlotIndex: number, benchIndex: number): boolean {
    if (pitchSlotIndex < 0 || pitchSlotIndex >= 7) return false;
    if (benchIndex < 0 || benchIndex >= this.homeBenchSpecs.length) return false;

    const incoming = this.homeBenchSpecs[benchIndex];
    const outgoing = this.homeLineupSpecs[pitchSlotIndex];
    if (!incoming || !outgoing) return false;

    const player = this.homePlayers[pitchSlotIndex];
    const incomingStamina = THREE.MathUtils.clamp(this.homeBenchStamina[benchIndex] ?? 100, 10, 100);
    const outgoingStamina = THREE.MathUtils.clamp(player.stamina, 5, 100);

    this.homeLineupSpecs[pitchSlotIndex] = incoming;
    this.homeBenchSpecs[benchIndex] = outgoing;
    // Preserve outgoing starter's live stamina on the bench so it recovers rapidly at +15%/sec
    this.homeBenchStamina[benchIndex] = outgoingStamina;

    const club = getClubById(this.homeClubId);
    const form = FORMATIONS[this.formationId];
    player.applyClubProfile(incoming, club.kitColors, form.slots[pitchSlotIndex].role);
    player.stamina = incomingStamina;
    player.hasYellowCard = false;
    player.hasRedCard = false;
    return true;
  }

  public getHomePitchSummary(): PitchPlayerSummary[] {
    return this.homePlayers.map((p, idx) => {
      const spec = this.homeLineupSpecs[idx];
      return {
        id: p.id,
        slotIndex: idx,
        name: spec?.name ?? p.fullName,
        shortName: spec?.shortName ?? p.displayName,
        number: p.squadNumber,
        role: p.role,
        positionTag: spec?.positionTag ?? p.positionTag,
        stamina: Math.round(p.stamina),
        hasYellowCard: p.hasYellowCard,
        hasRedCard: p.hasRedCard,
        attributes: { ...p.attributes },
      };
    });
  }

  public setDifficulty(diff: DifficultyLevel): void {
    this.difficulty = diff;
  }

  public resetMatchStats(): void {
    this.homeShots = 0;
    this.awayShots = 0;
    this.homePossessionTicks = 0;
    this.awayPossessionTicks = 0;
    this.aiController.reset();
    for (const p of this.homePlayers) {
      p.hasYellowCard = false;
      p.hasRedCard = false;
      p.stamina = 100;
    }
    for (const p of this.awayPlayers) {
      p.hasYellowCard = false;
      p.hasRedCard = false;
      p.stamina = 100;
    }
    this.homeBenchStamina = this.homeBenchSpecs.map(() => 100);
  }

  public setHalfSide(homeAttacksNorth: boolean): void {
    this.homeAttacksNorth = homeAttacksNorth;
    this.homeGK.setDefendingNorth(!homeAttacksNorth);
    this.awayGK.setDefendingNorth(homeAttacksNorth);
  }

  public arrangeKickoff(
    kickoffTeam: TeamSide,
    restoreFullStamina = false,
    enableKickoffIntro = false
  ): void {
    const homeForm = FORMATIONS[this.formationId];
    const awayClub = getClubById(this.awayClubId);
    const awayForm = FORMATIONS[awayClub.defaultFormation];

    this.kickoffTeam = kickoffTeam;
    this.kickoffWaitForTouch = true;
    this.kickoffAutoTimer = enableKickoffIntro ? 6.0 : 0;
    this.isAutoAiActive = enableKickoffIntro;
    this.secondDefPlayer = null;
    this.autoSwitchEvalTimer = 0;
    this.autoSwitchCooldown = 0;
    this.incomingPassReceiverId = null;
    this.incomingPassTimer = 0;
    this.aerialSystem.reset();

    const homeYaw = this.homeAttacksNorth ? Math.PI : 0;
    const awayYaw = this.homeAttacksNorth ? 0 : Math.PI;

    for (let i = 0; i < 7; i++) {
      if (!this.homePlayers[i].hasRedCard) {
        getKickoffPosition(
          homeForm.slots[i],
          'home',
          kickoffTeam === 'home',
          i === 6,
          _posTmp,
          this.homeAttacksNorth,
          i === 5
        );
        this.homePlayers[i].reset(_posTmp, homeYaw, restoreFullStamina);
      } else {
        this.homePlayers[i].position.set(-(PITCH_HALF_W + 2.6), 0, 2.8);
        this.homePlayers[i].rootGroup.position.copy(this.homePlayers[i].position);
      }

      if (!this.awayPlayers[i].hasRedCard) {
        getKickoffPosition(
          awayForm.slots[i],
          'away',
          kickoffTeam === 'away',
          i === 6,
          _posTmp,
          this.homeAttacksNorth,
          i === 5
        );
        this.awayPlayers[i].reset(_posTmp, awayYaw, restoreFullStamina);
      } else {
        this.awayPlayers[i].position.set(-(PITCH_HALF_W + 2.6), 0, -2.8);
        this.awayPlayers[i].rootGroup.position.copy(this.awayPlayers[i].position);
      }
    }

    this.homeGK.setDefendingNorth(!this.homeAttacksNorth);
    this.awayGK.setDefendingNorth(this.homeAttacksNorth);
    this.homeGK.reset();
    this.awayGK.reset();

    // Ensure primary striker is cleanly positioned at center spot facing pitch center
    const homeTaker = this.getFirstActiveOutfield('home', 6);
    if (kickoffTeam === 'home') {
      homeTaker.position.set(0, 0, this.homeAttacksNorth ? 0.85 : -0.85);
      homeTaker.facingYaw = homeYaw;
      homeTaker.rootGroup.position.copy(homeTaker.position);
      homeTaker.rootGroup.rotation.y = homeYaw;
    }

    this.switchControlTo(homeTaker);
    this.activeUserPlayer.setControlled(true);
  }

  public getFirstActiveOutfield(side: TeamSide, preferredSlot = 6): StickmanPlayer {
    const squad = side === 'home' ? this.homePlayers : this.awayPlayers;
    const pref = squad[preferredSlot];
    if (pref && !pref.hasRedCard && pref.role !== 'GK') return pref;
    for (let i = 6; i >= 1; i--) {
      if (!squad[i].hasRedCard) return squad[i];
    }
    return squad[0];
  }

  /**
   * Law 3 & 12: Send off a player with a Red Card while enforcing the 7v7 minimum 5-player floor.
   */
  public sendOffPlayer(player: StickmanPlayer): boolean {
    const squad = player.team === 'home' ? this.homePlayers : this.awayPlayers;
    const activeCount = squad.filter((p) => !p.hasRedCard).length;
    if (activeCount <= 5 || player.role === 'GK') {
      return false; // Minimum 5 players on pitch in 7v7 rules
    }
    player.hasRedCard = true;
    player.hasBallPossession = false;
    player.setControlled(false);
    player.velocity.set(0, 0, 0);
    player.position.set(-(PITCH_HALF_W + 2.6), 0, player.team === 'home' ? 2.8 : -2.8);
    player.rootGroup.position.copy(player.position);
    if (this.activeUserPlayer === player) {
      this.switchControlTo(this.getFirstActiveOutfield('home', 6));
    }
    return true;
  }

  /**
   * Law 8: 100% Guaranteed Kick-Off Pass — crisp, zero-error ground pass directly to a supporting
   * midfielder strictly inside the team's own half so kick-offs NEVER spray out for a corner or throw-in.
   */
  public executeGuaranteedKickoffPass(
    team: TeamSide,
    ball: Ball,
    sound: SoundFX,
    preferredReceiver: StickmanPlayer | null = null
  ): { passer: StickmanPlayer; receiver: StickmanPlayer } {
    const squad = team === 'home' ? this.homePlayers : this.awayPlayers;
    const passer = team === 'home' ? this.activeUserPlayer : this.getFirstActiveOutfield('away', 6);
    const attacksNorth = team === 'home' ? this.homeAttacksNorth : !this.homeAttacksNorth;
    // Own-half Z sign: if team attacks north (-Z), own half is +Z (+1); if attacks south (+Z), own half is -Z (-1)
    const ownHalfSign = attacksNorth ? 1 : -1;

    let receiver: StickmanPlayer | null =
      preferredReceiver &&
      preferredReceiver !== passer &&
      preferredReceiver.role !== 'GK' &&
      !preferredReceiver.hasRedCard
        ? preferredReceiver
        : null;

    // For opponent AI kick-offs (or fallback), strictly select a safe central midfielder / partner inside own half
    if (!receiver) {
      let bestScore = -Infinity;
      for (const mate of squad) {
        if (mate === passer || mate.role === 'GK' || mate.hasRedCard) continue;
        const dist = Math.hypot(mate.position.x - ball.position.x, mate.position.z - ball.position.z);
        if (dist < 1.6 || dist > 16.0) continue;
        const inOwnHalf = mate.position.z * ownHalfSign >= -0.35;
        const centralBonus = Math.max(0, 12 - Math.abs(mate.position.x)) * 0.65;
        const midRoleBonus = mate.role === 'MID' || mate.role === 'CDM' || mate.role === 'CAM' ? 4.5 : 0;
        const score = (inOwnHalf ? 18 : -12) + centralBonus + midRoleBonus - Math.abs(dist - 6.8) * 1.1;
        if (score > bestScore) {
          bestScore = score;
          receiver = mate;
        }
      }
    }

    if (!receiver || receiver === passer) {
      receiver = this.getFirstActiveOutfield(team, 4);
    }

    const dx = receiver.position.x - ball.position.x;
    const dz = receiver.position.z - ball.position.z;
    const dist = Math.hypot(dx, dz) || 1;
    // Calibrated low-powered, 100%-accurate ground pass directly to the teammate's feet
    const kickoffSolved = PassingSystem.solveGroundLaunch(dist, 3.6, 6.0, 10.2);

    _kickVelTmp.set((dx / dist) * kickoffSolved.launchSpeed, 0.03, (dz / dist) * kickoffSolved.launchSpeed);
    passer.facingYaw = Math.atan2(dx, dz);
    passer.triggerKickAnim();
    passer.dribbleTouchCooldown = 0.4;
    passer.possessionGraceTimer = 0;
    ball.kick(_kickVelTmp, undefined, team, passer.id);
    ball.markPassInFlight(
      team,
      receiver.id,
      receiver.position.x,
      receiver.position.z,
      false,
      Math.max(1.25, kickoffSolved.flightTime + 0.5)
    );
    sound.playKick(0.42);
    this.kickoffWaitForTouch = false;

    if (team === 'home') {
      this.switchControlTo(receiver);
      this.incomingPassReceiverId = receiver.id;
      this.incomingPassTimer = 1.45;
      this.autoSwitchCooldown = 0.55;
    }

    return { passer, receiver };
  }

  /**
   * Zone-Based Free Kick / Dead-Ball Taker Selection (for Offsides & Fouls):
   * - Own penalty box -> Goalkeeper
   * - Defensive half -> Nearest active DEF
   * - Middle third -> Nearest active CDM / MID / CAM
   * - Attacking third -> Nearest active FWD
   */
  private selectZoneFreeKickTaker(side: TeamSide, restartPos: THREE.Vector3): StickmanPlayer {
    const squad = side === 'home' ? this.homePlayers : this.awayPlayers;
    const attacksNorth = side === 'home' ? this.homeAttacksNorth : !this.homeAttacksNorth;
    const ownGoalZ = attacksNorth ? PITCH_HALF_L : -PITCH_HALF_L;
    const attackDirZ = attacksNorth ? -1 : 1;
    const distFromOwnGoal = (restartPos.z - ownGoalZ) * attackDirZ;

    // 1. Inside own 7v7 penalty area -> Goalkeeper takes it
    if (distFromOwnGoal <= PENALTY_BOX_DEPTH && Math.abs(restartPos.x) <= PENALTY_BOX_HALF_W) {
      return squad[0];
    }

    const pickNearestByRoles = (roles: Array<StickmanPlayer['role']>): StickmanPlayer | null => {
      let best: StickmanPlayer | null = null;
      let bestDist = Infinity;
      for (const p of squad) {
        if (p.role === 'GK' || p.hasRedCard) continue;
        if (!roles.includes(p.role)) continue;
        const d = p.position.distanceTo(restartPos);
        if (d < bestDist) {
          bestDist = d;
          best = p;
        }
      }
      return best;
    };

    // 2. Defensive half -> DEF
    if (distFromOwnGoal < PITCH_HALF_L) {
      return pickNearestByRoles(['DEF']) ?? pickNearestByRoles(['CDM', 'MID']) ?? this.getFirstActiveOutfield(side, 2);
    }

    // 3. Middle third -> MID / CDM / CAM
    if (distFromOwnGoal < PITCH_HALF_L * 1.48) {
      return pickNearestByRoles(['MID', 'CDM', 'CAM']) ?? this.getFirstActiveOutfield(side, 4);
    }

    // 4. Attacking third -> FWD (or high-curve attacking specialist)
    return pickNearestByRoles(['FWD']) ?? pickNearestByRoles(['CAM']) ?? this.getFirstActiveOutfield(side, 6);
  }

  public snapAllToSetPiece(evt: OutOfBoundsEvent, ball: Ball): StickmanPlayer {
    const homeForm = FORMATIONS[this.formationId];
    const awayClub = getClubById(this.awayClubId);
    const awayForm = FORMATIONS[awayClub.defaultFormation];

    this.kickoffAutoTimer = 0;
    this.isAutoAiActive = false;
    this.secondDefPlayer = null;
    this.incomingPassReceiverId = null;
    this.incomingPassTimer = 0;

    // Position all active players cleanly around their tactical anchors relative to restart ball spot
    const pushAwayFromRestart = (pos: THREE.Vector3, minDist: number) => {
      const dx = pos.x - evt.restartPos.x;
      const dz = pos.z - evt.restartPos.z;
      const d = Math.hypot(dx, dz);
      if (d < minDist) {
        if (d > 0.05) {
          pos.x = evt.restartPos.x + (dx / d) * minDist;
          pos.z = evt.restartPos.z + (dz / d) * minDist;
        } else {
          // Push toward center of pitch if stacked exactly on restart spot
          const toCenterX = -evt.restartPos.x;
          const toCenterZ = -evt.restartPos.z;
          const cLen = Math.hypot(toCenterX, toCenterZ) || 1;
          pos.x = evt.restartPos.x + (toCenterX / cLen) * minDist;
          pos.z = evt.restartPos.z + (toCenterZ / cLen) * minDist;
        }
        pos.x = THREE.MathUtils.clamp(pos.x, -(PITCH_HALF_W - 1.2), PITCH_HALF_W - 1.2);
        pos.z = THREE.MathUtils.clamp(pos.z, -(PITCH_HALF_L - 1.4), PITCH_HALF_L - 1.4);
      }
    };

    this.aerialSystem.reset();
    this.setPieceTargets.clear();

    const storeTarget = (id: string, x: number, z: number) => {
      this.setPieceTargets.set(id, new THREE.Vector3(x, 0, z));
    };

    for (let i = 1; i < 7; i++) {
      const hp = this.homePlayers[i];
      if (!hp.hasRedCard) {
        if (evt.type === 'Goal Kick') {
          getGKDistributionPosition(
            homeForm.slots[i],
            'home',
            evt.awardedTo === 'home',
            this.homeAttacksNorth,
            _posTmp
          );
        } else {
          getTacticalAnchor(homeForm.slots[i], 'home', evt.restartPos, evt.awardedTo === 'home', _posTmp, this.homeAttacksNorth);
          if (evt.awardedTo === 'away') {
            pushAwayFromRestart(_posTmp, 8.2);
          }
        }
        hp.clearActiveActionsForSetPiece();
        storeTarget(hp.id, _posTmp.x, _posTmp.z);
      }

      const ap = this.awayPlayers[i];
      if (!ap.hasRedCard) {
        if (evt.type === 'Goal Kick') {
          getGKDistributionPosition(
            awayForm.slots[i],
            'away',
            evt.awardedTo === 'away',
            this.homeAttacksNorth,
            _posTmp
          );
        } else {
          getTacticalAnchor(awayForm.slots[i], 'away', evt.restartPos, evt.awardedTo === 'away', _posTmp, this.homeAttacksNorth);
          if (evt.awardedTo === 'home') {
            pushAwayFromRestart(_posTmp, 8.2);
          }
        }
        ap.clearActiveActionsForSetPiece();
        storeTarget(ap.id, _posTmp.x, _posTmp.z);
      }
    }

    // Store GK home-line anchors cleanly without teleporting
    const homeGkZ = this.homeAttacksNorth ? PITCH_HALF_L - 1.5 : -(PITCH_HALF_L - 1.5);
    const awayGkZ = this.homeAttacksNorth ? -(PITCH_HALF_L - 1.5) : PITCH_HALF_L - 1.5;
    this.homePlayers[0].clearActiveActionsForSetPiece();
    this.awayPlayers[0].clearActiveActionsForSetPiece();
    storeTarget(this.homePlayers[0].id, 0, homeGkZ);
    storeTarget(this.awayPlayers[0].id, 0, awayGkZ);

    const squad = evt.awardedTo === 'home' ? this.homePlayers : this.awayPlayers;
    const oppSquad = evt.awardedTo === 'home' ? this.awayPlayers : this.homePlayers;
    let taker = this.getFirstActiveOutfield(evt.awardedTo, 6);
    if (evt.type === 'Goal Kick') {
      // Law 16: Goalkeeper takes Goal Kicks from the 6-yard goal area
      taker = squad[0];
    } else if (evt.type === 'Free Kick') {
      // Zone-based Free Kick taker (own box -> GK, def half -> DEF, mid third -> MID, att third -> FWD)
      taker = this.selectZoneFreeKickTaker(evt.awardedTo, evt.restartPos);
    } else if (evt.type === 'Penalty') {
      taker = this.getFirstActiveOutfield(evt.awardedTo, 6);
    } else {
      // Corner Kick & Throw-in: always pick the nearest active outfielder so they reach the corner/touchline immediately
      let minD = Infinity;
      for (const p of squad) {
        if (p.role === 'GK' || p.hasRedCard) continue;
        const d = p.position.distanceTo(evt.restartPos);
        if (d < minD) {
          minD = d;
          taker = p;
        }
      }
    }

    // Realistic Throw-In Receiver & Defender Positioning (Law 15):
    // Offer 3 clear passing options (short check-in, down-the-line runner, central outlet) & keep defenders >= 3.2m away
    if (evt.type === 'Throw-in') {
      const inwardX = evt.restartPos.x >= 0 ? -1 : 1;
      const attacksNorth = evt.awardedTo === 'home' ? this.homeAttacksNorth : !this.homeAttacksNorth;
      const atkDirZ = attacksNorth ? -1 : 1;
      const candidates = squad
        .filter((p) => p !== taker && p.role !== 'GK' && !p.hasRedCard)
        .sort((a, b) => a.position.distanceTo(evt.restartPos) - b.position.distanceTo(evt.restartPos));

      if (candidates[0]) {
        // Short check-in option ~6.2m inside the pitch
        const sx = THREE.MathUtils.clamp(evt.restartPos.x + inwardX * 6.0, -(PITCH_HALF_W - 2.0), PITCH_HALF_W - 2.0);
        const sz = THREE.MathUtils.clamp(evt.restartPos.z - atkDirZ * 1.6, -(PITCH_HALF_L - 3.0), PITCH_HALF_L - 3.0);
        storeTarget(candidates[0].id, sx, sz);
      }
      if (candidates[1]) {
        // Down-the-line wing run ~10.8m forward along flank
        const wx = THREE.MathUtils.clamp(evt.restartPos.x + inwardX * 3.4, -(PITCH_HALF_W - 2.2), PITCH_HALF_W - 2.2);
        const wz = THREE.MathUtils.clamp(evt.restartPos.z + atkDirZ * 10.5, -(PITCH_HALF_L - 3.0), PITCH_HALF_L - 3.0);
        storeTarget(candidates[1].id, wx, wz);
      }
      if (candidates[2]) {
        // Central midfield support triangle ~11.5m inward
        const cx = THREE.MathUtils.clamp(evt.restartPos.x + inwardX * 11.2, -(PITCH_HALF_W - 2.5), PITCH_HALF_W - 2.5);
        const cz = THREE.MathUtils.clamp(evt.restartPos.z + atkDirZ * 3.4, -(PITCH_HALF_L - 3.5), PITCH_HALF_L - 3.5);
        storeTarget(candidates[2].id, cx, cz);
      }

      // Enforce Law 15 defender clearance (>= 3.4m from throw-in spot)
      for (const opp of oppSquad) {
        if (opp.role === 'GK' || opp.hasRedCard) continue;
        const t = this.setPieceTargets.get(opp.id);
        if (t) {
          pushAwayFromRestart(t, 4.2);
        }
      }
    }

    const targetGoalZ =
      evt.awardedTo === 'home'
        ? this.homeAttacksNorth
          ? -PITCH_HALF_L
          : PITCH_HALF_L
        : this.homeAttacksNorth
          ? PITCH_HALF_L
          : -PITCH_HALF_L;
    const lookX = evt.type === 'Throw-in' ? 0 : 0;
    const lookZ =
      evt.type === 'Corner Kick' || evt.type === 'Free Kick' || evt.type === 'Penalty'
        ? targetGoalZ
        : evt.type === 'Throw-in'
          ? evt.restartPos.z
          : 0;
    const yawToTarget = Math.atan2(lookX - evt.restartPos.x, lookZ - evt.restartPos.z);

    // Smoothly steer taker right up to the ball spot via velocity integration (zero teleporting, zero ghost kicks!)
    taker.clearActiveActionsForSetPiece();
    this.activeSetPieceTakerId = taker.id;
    this.pendingSetPieceKickInput = null;
    if (evt.type === 'Throw-in') {
      const sideSign = evt.restartPos.x >= 0 ? 1 : -1;
      storeTarget(taker.id, sideSign * (PITCH_HALF_W + 0.14), evt.restartPos.z);
    } else {
      storeTarget(
        taker.id,
        evt.restartPos.x - Math.sin(yawToTarget) * 0.72,
        evt.restartPos.z - Math.cos(yawToTarget) * 0.72
      );
    }

    ball.placeAt(evt.restartPos.x, evt.restartPos.z);

    if (evt.awardedTo === 'home') {
      this.switchControlTo(taker);
      this.activeUserPlayer.setControlled(true);
    }

    return taker;
  }

  /**
   * Smoothly runs the AI set-piece taker right up to the ball AND moves all other 13 players into
   * their set-piece formation spots before allowing executeAISetPiece to kick (eliminates ghost corner kicks!).
   */
  public updateAISetPieceWait(
    dt: number,
    evt: OutOfBoundsEvent,
    ball: Ball,
    sound: SoundFX
  ): { takerReady: boolean } {
    const taker =
      this.getPlayerById(this.activeSetPieceTakerId) ??
      (evt.type === 'Goal Kick'
        ? (evt.awardedTo === 'home' ? this.homePlayers[0] : this.awayPlayers[0])
        : this.getFirstActiveOutfield(evt.awardedTo, 6));
    const takerTarget = this.setPieceTargets.get(taker.id);
    let takerReady = true;

    if (takerTarget) {
      const dx = takerTarget.x - taker.position.x;
      const dz = takerTarget.z - taker.position.z;
      const d = Math.hypot(dx, dz);
      const yawToBall = Math.atan2(ball.position.x - taker.position.x, ball.position.z - taker.position.z);
      if (d > 0.85) {
        takerReady = false;
        const approach = THREE.MathUtils.clamp(d / 1.15, 0.55, 1.0);
        _posTmp.set((dx / d) * approach, 0, (dz / d) * approach);
        taker.updateAI(dt, _posTmp, d > 1.35, 1.32, d < 2.2 ? yawToBall : null, ball, sound, false, false, false);
      } else if (evt.type === 'Throw-in') {
        const inwardYaw = Math.atan2(-taker.position.x, 0);
        taker.stepThrowInHold(dt, inwardYaw, ball);
      } else {
        taker.updateAI(dt, _posTmp.set(0, 0, 0), false, 0.85, yawToBall, ball, sound, false, false, false);
      }
    }

    const steerOther = (p: StickmanPlayer) => {
      if (p.id === taker.id) return;
      const yaw = Math.atan2(ball.position.x - p.position.x, ball.position.z - p.position.z);
      const targetSpot = this.setPieceTargets.get(p.id);
      if (targetSpot && !p.hasRedCard) {
        const dx = targetSpot.x - p.position.x;
        const dz = targetSpot.z - p.position.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.55) {
          const approach = THREE.MathUtils.clamp(d / 1.5, 0.45, 1.0);
          _posTmp.set((dx / d) * approach, 0, (dz / d) * approach);
          p.updateAI(dt, _posTmp, d > 3.2, 1.12, d < 2.2 ? yaw : null, ball, sound, false, false, false);
          return;
        }
      }
      p.updateAI(dt, _posTmp.set(0, 0, 0), false, 0.8, yaw, ball, sound, false, false, false);
    };

    for (let i = 0; i < 7; i++) {
      steerOther(this.homePlayers[i]);
      steerOther(this.awayPlayers[i]);
    }

    return { takerReady };
  }

  public executeAISetPiece(evt: OutOfBoundsEvent, ball: Ball, sound: SoundFX): StickmanPlayer {
    const squad = evt.awardedTo === 'home' ? this.homePlayers : this.awayPlayers;
    const oppSquad = evt.awardedTo === 'home' ? this.awayPlayers : this.homePlayers;
    let taker = this.getPlayerById(this.activeSetPieceTakerId);
    if (!taker || taker.team !== evt.awardedTo || taker.hasRedCard) {
      taker = this.getFirstActiveOutfield(evt.awardedTo, 6);
      if (evt.type === 'Goal Kick') taker = squad[0];
      else if (evt.type === 'Free Kick') taker = this.selectZoneFreeKickTaker(evt.awardedTo, evt.restartPos);
    }

    let target = this.getFirstActiveOutfield(evt.awardedTo, 4);
    let bestScore = -Infinity;
    for (const mate of squad) {
      if (mate === taker || mate.role === 'GK' || mate.hasRedCard) continue;
      const dist = mate.position.distanceTo(ball.position);
      const preferredDist = evt.type === 'Goal Kick' ? 19 : evt.type === 'Throw-in' ? 10 : evt.type === 'Corner Kick' ? 16 : 14;
      let nearestOpp = 10.0;
      for (const opp of oppSquad) {
        if (opp.hasRedCard) continue;
        const dO = opp.position.distanceTo(mate.position);
        if (dO < nearestOpp) nearestOpp = dO;
      }
      const opennessBonus = nearestOpp < 2.2 ? -10.0 : Math.min(nearestOpp, 7.5) * 1.5;
      const score = 28 - Math.abs(dist - preferredDist) + opennessBonus;
      if (score > bestScore) {
        bestScore = score;
        target = mate;
      }
    }

    const g = Math.abs(ball.gravityAccel);
    if (evt.type === 'Penalty') {
      const targetGoalZ =
        evt.awardedTo === 'home'
          ? this.homeAttacksNorth
            ? -PITCH_HALF_L
            : PITCH_HALF_L
          : this.homeAttacksNorth
            ? PITCH_HALF_L
            : -PITCH_HALF_L;
      const aimX = (Math.random() > 0.5 ? 1 : -1) * 2.3;
      taker.facingYaw = Math.atan2(aimX - ball.position.x, targetGoalZ - ball.position.z);
      _kickVelTmp.set(aimX - ball.position.x, 0, targetGoalZ - ball.position.z).normalize().multiplyScalar(22.5);
      _kickVelTmp.y = 3.0;
    } else if (evt.type === 'Goal Kick') {
      // Law 16: Controlled parabolic aerial Goal Kick from GK
      const dx = target.position.x - ball.position.x;
      const dz = target.position.z - ball.position.z;
      const dist = Math.hypot(dx, dz) || 1;
      taker.facingYaw = Math.atan2(dx, dz);
      const horizSpeed = THREE.MathUtils.clamp(dist * 0.46 + 3.6, 10.0, 14.2);
      const flightTime = THREE.MathUtils.clamp(dist / Math.max(8.0, horizSpeed * 0.94), 1.0, 1.75);
      const vy = THREE.MathUtils.clamp(0.5 * g * flightTime, 7.2, 10.6);
      _kickVelTmp.set((dx / dist) * horizSpeed, vy, (dz / dist) * horizSpeed);
    } else if (evt.type === 'Throw-in') {
      // True two-handed overhead Throw-In release from head height (1.88m) — NEVER kicked!
      const dx = target.position.x - taker.position.x;
      const dz = target.position.z - taker.position.z;
      const dist = Math.hypot(dx, dz) || 1;
      const nx = dx / dist;
      const nz = dz / dist;
      taker.facingYaw = Math.atan2(nx, nz);
      const horizSpeed = THREE.MathUtils.clamp(dist * 0.62 + 2.8, 7.4, 11.4);
      const flightTime = THREE.MathUtils.clamp(dist / horizSpeed, 0.36, 1.15);
      const releaseY = 1.88;
      ball.position.set(taker.position.x + nx * 0.32, releaseY, taker.position.z + nz * 0.32);
      const vy = THREE.MathUtils.clamp((0.45 - releaseY + 0.5 * g * flightTime * flightTime) / flightTime, 0.9, 3.6);
      _kickVelTmp.set(nx * horizSpeed, vy, nz * horizSpeed);
    } else {
      const dx = target.position.x - ball.position.x;
      const dz = target.position.z - ball.position.z;
      const dist = Math.hypot(dx, dz) || 1;
      taker.facingYaw = Math.atan2(dx, dz);
      const speed = THREE.MathUtils.clamp(dist * 0.52 + 3.8, 8.8, 12.6);
      const loft =
        evt.type === 'Corner Kick'
          ? THREE.MathUtils.clamp(0.5 * g * THREE.MathUtils.clamp(dist / Math.max(8.0, speed), 0.95, 1.55), 7.0, 10.2)
          : 0.06;
      _kickVelTmp.set((dx / dist) * speed, loft, (dz / dist) * speed);
    }

    if (evt.type === 'Throw-in') {
      taker.triggerThrowInAnim();
      sound.playBounce(2.4);
    } else {
      taker.triggerKickAnim();
      sound.playKick(0.56);
    }
    taker.dribbleTouchCooldown = 0.38;
    ball.kick(_kickVelTmp, undefined, evt.awardedTo, taker.id);
    if (evt.type === 'Penalty') {
      ball.markShotTriggered(evt.awardedTo, 0.78);
    } else if (target) {
      ball.markPassInFlight(evt.awardedTo, target.id, target.position.x, target.position.z, false, 1.9);
    }
    this.setPieceTargets.clear();
    this.activeSetPieceTakerId = null;
    return taker;
  }

  /**
   * Direct Tap-to-Pass & Tap-Through on the 3D Pitch (EA FC Mobile style):
   * - Tap on/near a Home teammate (<= 2.6m) -> 100%-accurate crisp ground pass straight to their feet.
   * - Tap on open green grass -> 100%-accurate space-leading through ball into the tapped coordinate
   *   with the nearest forward sprinting onto it.
   */
  public handlePitchTap(
    worldPos: THREE.Vector3,
    ball: Ball,
    sound: SoundFX,
    callbacks: TeamUpdateCallbacks
  ): { kind: 'pass' | 'through'; targetPos: THREE.Vector3 } | null {
    if (ball.isHeldByGK || ball.goalScoredLock || ball.outOfBoundsLock) return null;

    if (this.isAutoAiActive) {
      const carrier = this.homePlayers.find((p) => p.role !== 'GK' && !p.hasRedCard && p.hasBallPossession);
      if (!carrier) return null;
      this.isAutoAiActive = false;
      this.kickoffAutoTimer = 0;
      this.switchControlTo(carrier);
    }

    const passer = this.activeUserPlayer;
    if (!passer || passer.hasRedCard || passer.isTackling) return null;
    const distToBall = Math.hypot(passer.position.x - ball.position.x, passer.position.z - ball.position.z);
    if (!passer.hasBallPossession && (distToBall > 1.85 || ball.position.y > 1.35)) {
      return null;
    }

    // 1. Check if the user tapped directly on/near a Home outfield teammate
    let tappedMate: StickmanPlayer | null = null;
    let bestMateDist = 2.6;
    for (const mate of this.homePlayers) {
      if (mate === passer || mate.role === 'GK' || mate.hasRedCard) continue;
      const d = Math.hypot(mate.position.x - worldPos.x, mate.position.z - worldPos.z);
      if (d < bestMateDist) {
        bestMateDist = d;
        tappedMate = mate;
      }
    }

    if (tappedMate) {
      const res = passer.executeDirectTapPass(tappedMate, ball, sound, this.awayPlayers);
      callbacks.onPassAttempt?.(passer, false);
      callbacks.onConsumedBufferedKick?.();
      if (res.passReceiver) {
        this.switchControlTo(res.passReceiver);
        this.incomingPassReceiverId = res.passReceiver.id;
        this.incomingPassTimer = 1.65;
        this.autoSwitchCooldown = 0.95;
      }
      return { kind: 'pass', targetPos: tappedMate.position.clone() };
    }

    // 2. Otherwise treat tap on open green grass as a Direct Tap-Through into space
    if (
      Math.abs(worldPos.x) > PITCH_HALF_W + 1.5 ||
      Math.abs(worldPos.z) > PITCH_HALF_L + 1.5
    ) {
      return null;
    }
    const distFromBall = Math.hypot(worldPos.x - ball.position.x, worldPos.z - ball.position.z);
    if (distFromBall < 2.2) return null;

    const clampedTarget = new THREE.Vector3(
      THREE.MathUtils.clamp(worldPos.x, -(PITCH_HALF_W - 1.2), PITCH_HALF_W - 1.2),
      0,
      THREE.MathUtils.clamp(worldPos.z, -(PITCH_HALF_L - 1.2), PITCH_HALF_L - 1.2)
    );
    const res = passer.executeDirectTapThrough(
      clampedTarget,
      this.homePlayers,
      ball,
      sound,
      this.homeAttacksNorth,
      this.awayPlayers
    );
    callbacks.onPassAttempt?.(passer, false);
    callbacks.onConsumedBufferedKick?.();
    if (res.passReceiver) {
      this.switchControlTo(res.passReceiver);
      this.incomingPassReceiverId = res.passReceiver.id;
      this.incomingPassTimer = 1.85;
      this.autoSwitchCooldown = 0.85;
    }
    return { kind: 'through', targetPos: clampedTarget };
  }

  public switchControlTo(target: StickmanPlayer): void {
    if (this.activeUserPlayer !== target) {
      this.activeUserPlayer.isChargingShot = false;
      this.activeUserPlayer.shotPower = 0;
      this.activeUserPlayer.setControlled(false);
      this.activeUserPlayer = target;
      this.onControlSwitchedHook?.();
    }
    this.activeUserPlayer.setControlled(!this.isAutoAiActive);
  }

  public switchControlManual(ball: Ball): void {
    let best: StickmanPlayer | null = null;
    let bestDist = Infinity;
    for (const p of this.homePlayers) {
      if (p.role === 'GK' || p.hasRedCard || p === this.activeUserPlayer) continue;
      const d = Math.hypot(p.position.x - ball.position.x, p.position.z - ball.position.z);
      if (d < bestDist) {
        bestDist = d;
        best = p;
      }
    }
    if (best) {
      this.switchControlTo(best);
      this.autoSwitchCooldown = 0.85;
    }
  }

  public switchControlToNearest(ball: Ball): void {
    let best: StickmanPlayer | null = null;
    let bestDist = Infinity;
    for (const p of this.homePlayers) {
      if (p.role === 'GK' || p.hasRedCard) continue;
      const d = Math.hypot(p.position.x - ball.position.x, p.position.z - ball.position.z);
      if (d < bestDist) {
        bestDist = d;
        best = p;
      }
    }
    if (best) {
      this.switchControlTo(best);
    }
  }

  private getRawPossessionSide(ball: Ball): TeamSide | null {
    if (ball.isHeldByGK && ball.heldByGKTeam) return ball.heldByGKTeam;
    let homeHas = false;
    let awayHas = false;
    for (const p of this.homePlayers) {
      if (p.hasBallPossession) {
        homeHas = true;
        break;
      }
    }
    for (const p of this.awayPlayers) {
      if (p.hasBallPossession) {
        awayHas = true;
        break;
      }
    }
    if (homeHas && !awayHas) return 'home';
    if (awayHas && !homeHas) return 'away';
    if (homeHas && awayHas) return this.stablePossessionSide ?? ball.lastTouchTeam;
    return ball.lastTouchTeam;
  }

  private updatePossessionHysteresis(dt: number, ball: Ball): void {
    const raw = this.getRawPossessionSide(ball);
    if (ball.isHeldByGK && ball.heldByGKTeam) {
      this.stablePossessionSide = ball.heldByGKTeam;
      this.pendingPossessionSide = ball.heldByGKTeam;
      this.possessionBufferTimer = 0;
      return;
    }
    if (raw === this.stablePossessionSide) {
      this.pendingPossessionSide = raw;
      this.possessionBufferTimer = 0;
      return;
    }
    if (this.stablePossessionSide === null) {
      this.stablePossessionSide = raw;
      this.pendingPossessionSide = raw;
      this.possessionBufferTimer = 0;
      return;
    }
    if (raw !== this.pendingPossessionSide) {
      this.pendingPossessionSide = raw;
      this.possessionBufferTimer = 0;
    }
    this.possessionBufferTimer += dt;
    // Strict 0.25s contact hysteresis buffer prevents Attack/Defense HUD flicker during 50/50 tackles
    if (this.possessionBufferTimer >= 0.25) {
      this.stablePossessionSide = raw;
      this.possessionBufferTimer = 0;
    }
  }

  public getPossessionSide(ball: Ball): TeamSide | null {
    if (ball.isHeldByGK && ball.heldByGKTeam) return ball.heldByGKTeam;
    return this.stablePossessionSide ?? this.getRawPossessionSide(ball);
  }

  public getPlayerById(id: string | null): StickmanPlayer | null {
    if (!id) return null;
    for (const p of this.homePlayers) if (p.id === id) return p;
    for (const p of this.awayPlayers) if (p.id === id) return p;
    return null;
  }

  public getRadarSnapshot(ball: Ball): RadarSnapshot {
    for (let i = 0; i < 7; i++) {
      const hp = this.homePlayers[i];
      const hr = this.radarPlayers[i];
      hr.x = hp.position.x;
      hr.z = hp.position.z;
      hr.team = 'home';
      hr.isControlled = hp.isControlled;
      hr.isGK = hp.role === 'GK';

      const ap = this.awayPlayers[i];
      const ar = this.radarPlayers[7 + i];
      ar.x = ap.position.x;
      ar.z = ap.position.z;
      ar.team = 'away';
      ar.isControlled = false;
      ar.isGK = ap.role === 'GK';
    }
    this.radarSnapshot.ballX = ball.position.x;
    this.radarSnapshot.ballZ = ball.position.z;
    return this.radarSnapshot;
  }

  /**
   * Dedicated update step when waiting for user to pass/kick on Kickoff or Set Piece.
   * Ensures 100% responsive user aiming + power bar, while keeping AI teammates & opponents ready.
   */
  public updateSetPieceWait(
    dt: number,
    input: InputState,
    worldMoveDir: THREE.Vector3,
    ball: Ball,
    sound: SoundFX,
    isKickoff: boolean,
    evt: OutOfBoundsEvent | null,
    callbacks: TeamUpdateCallbacks,
    setPieceTarget?: THREE.Vector3,
    kickoffTargetReceiver: StickmanPlayer | null = null
  ): { kickedOff: boolean } {
    this.isAutoAiActive = false;
    this.activeUserPlayer.setControlled(true);

    // Law 8: Interactive Kick-Off Frozen Ready State
    // Moving joystick ONLY aims the FC Mobile 3D directional arrow; pressing KICK OFF / PASS plays
    // the crisp, low-powered, 100%-accurate ground pass directly to the aimed teammate's feet!
    if (isKickoff) {
      if (input.passReleased || input.throughReleased || input.shootReleased) {
        const { passer } = this.executeGuaranteedKickoffPass('home', ball, sound, kickoffTargetReceiver);
        callbacks.onPassAttempt?.(passer, true);
        callbacks.onConsumedBufferedKick?.();
        return { kickedOff: true };
      }

      // Keep taker cleanly aimed toward the targeted receiver & hold all other 13 players completely still!
      const targetPos = kickoffTargetReceiver ? kickoffTargetReceiver.position : setPieceTarget;
      this.activeUserPlayer.updateDirectionalCursor(worldMoveDir);
      this.activeUserPlayer.update(
        dt,
        {
          ...input,
          passReleased: null,
          throughReleased: null,
          shootReleased: null,
          clearReleased: false,
        },
        worldMoveDir,
        ball,
        sound,
        this.homePlayers,
        this.homeAttacksNorth,
        true,
        undefined,
        targetPos,
        this.awayPlayers
      );

      for (let i = 0; i < 7; i++) {
        const hp = this.homePlayers[i];
        if (!hp.isControlled) {
          const yaw = Math.atan2(ball.position.x - hp.position.x, ball.position.z - hp.position.z);
          hp.velocity.set(0, 0, 0);
          hp.updateAI(dt, _posTmp.set(0, 0, 0), false, 0, yaw, ball, sound, false, false);
        }
        const ap = this.awayPlayers[i];
        const yawA = Math.atan2(ball.position.x - ap.position.x, ball.position.z - ap.position.z);
        ap.velocity.set(0, 0, 0);
        ap.updateAI(dt, _posTmp.set(0, 0, 0), false, 0, yawA, ball, sound, false, false);
      }

      return { kickedOff: false };
    }

    this.activeUserPlayer.updateDirectionalCursor(worldMoveDir);
    const takerTarget = this.setPieceTargets.get(this.activeUserPlayer.id);
    const userRequestedKick = Boolean(
      input.passReleased || input.throughReleased || input.shootReleased || input.clearReleased
    );
    const takerDistToSpot = takerTarget
      ? Math.hypot(takerTarget.x - this.activeUserPlayer.position.x, takerTarget.z - this.activeUserPlayer.position.z)
      : 0;

    let stepRes;
    if (takerTarget && takerDistToSpot > 0.85) {
      // NEVER let a ghost kick the corner/set-piece! If user pressed kick early while taker is still jogging up,
      // buffer that exact kick input and hustle the taker visibly right up to the ball first!
      if (userRequestedKick) {
        this.pendingSetPieceKickInput = { ...input };
        this.pendingSetPieceAimDir.copy(worldMoveDir);
      }
      const dx = takerTarget.x - this.activeUserPlayer.position.x;
      const dz = takerTarget.z - this.activeUserPlayer.position.z;
      const d = Math.hypot(dx, dz) || 1;
      _posTmp.set(dx / d, 0, dz / d).multiplyScalar(THREE.MathUtils.clamp(d / 1.1, 0.55, 1.0));
      const yawToBall = Math.atan2(ball.position.x - this.activeUserPlayer.position.x, ball.position.z - this.activeUserPlayer.position.z);
      this.activeUserPlayer.updateAI(dt, _posTmp, d > 1.35, 1.32, yawToBall, ball, sound, false, false, false);
      stepRes = {
        passedDirection: null,
        passReceiver: null,
        passAttempted: false,
        shotTaken: false,
        shotOnTarget: false,
        fakeShotTriggered: false,
        skillMoveTriggered: false,
        clearedBall: false,
        tackleAttempted: false,
      };
    } else {
      const effectiveKickInput =
        !userRequestedKick && this.pendingSetPieceKickInput ? this.pendingSetPieceKickInput : input;
      const effectiveAimDir =
        !userRequestedKick && this.pendingSetPieceKickInput ? this.pendingSetPieceAimDir : worldMoveDir;
      this.pendingSetPieceKickInput = null;
      stepRes = this.activeUserPlayer.update(
        dt,
        effectiveKickInput,
        effectiveAimDir,
        ball,
        sound,
        this.homePlayers,
        this.homeAttacksNorth,
        true,
        evt?.type,
        setPieceTarget,
        this.awayPlayers
      );
    }

    const isCorner = evt?.type === 'Corner Kick';
    const timeSec = performance.now() * 0.001;

    // Smoothly run all other 13 players into their set-piece formation targets (zero position snapping!)
    const steerToSetPieceSpot = (p: StickmanPlayer, idx: number, isHome: boolean) => {
      const yaw = Math.atan2(ball.position.x - p.position.x, ball.position.z - p.position.z);
      const targetSpot = this.setPieceTargets.get(p.id);
      if (targetSpot && !p.hasRedCard) {
        const dx = targetSpot.x - p.position.x;
        const dz = targetSpot.z - p.position.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.55) {
          const approach = THREE.MathUtils.clamp(d / 1.6, 0.4, 1.0);
          _posTmp.set((dx / d) * approach, 0, (dz / d) * approach);
          p.updateAI(dt, _posTmp, d > 3.6, 1.02, d < 2.2 ? yaw : null, ball, sound, false, false);
          return;
        }
      }
      if (isCorner && p.role !== 'GK' && !p.hasRedCard && setPieceTarget) {
        const jX = (isHome ? Math.sin(timeSec * 2.1 + idx * 1.4) : Math.cos(timeSec * 2.0 + idx * 1.7)) * 0.42;
        const jZ = (isHome ? Math.cos(timeSec * 1.8 + idx * 1.9) : Math.sin(timeSec * 1.7 + idx * 1.3)) * 0.42;
        _posTmp.set(setPieceTarget.x - p.position.x + jX, 0, setPieceTarget.z - p.position.z + jZ);
        const d = _posTmp.length();
        if (d > 2.3) _posTmp.normalize().multiplyScalar(0.4);
        else _posTmp.set(jX * 0.32, 0, jZ * 0.32);
        p.updateAI(dt, _posTmp, false, 0.54, yaw, ball, sound, false, true);
      } else {
        p.updateAI(dt, _posTmp.set(0, 0, 0), false, 0.8, yaw, ball, sound, false, false);
      }
    };

    for (let i = 0; i < 7; i++) {
      const hp = this.homePlayers[i];
      if (!hp.isControlled) {
        steerToSetPieceSpot(hp, i, true);
      }
      const ap = this.awayPlayers[i];
      steerToSetPieceSpot(ap, i, false);
    }

    const isOffsideExempt =
      evt?.type === 'Goal Kick' ||
      evt?.type === 'Throw-in' ||
      evt?.type === 'Corner Kick';
    if (stepRes.consumedBufferedKick) callbacks.onConsumedBufferedKick?.();
    if (stepRes.passAttempted) callbacks.onPassAttempt?.(this.activeUserPlayer, isOffsideExempt);
    if (stepRes.shotTaken) {
      this.homeShots += 1;
      callbacks.onShotTaken?.(this.activeUserPlayer, stepRes.shotOnTarget);
      if (stepRes.isPowerShot) callbacks.onPowerShot?.();
    }
    if (stepRes.passReceiver) {
      this.switchControlTo(stepRes.passReceiver);
      this.incomingPassReceiverId = stepRes.passReceiver.id;
      this.incomingPassTimer = 1.65;
      this.autoSwitchCooldown = 0.85;
    } else if (evt?.type === 'Goal Kick' && (stepRes.passAttempted || stepRes.shotTaken || stepRes.clearedBall)) {
      // Return user control from GK back to nearest outfield receiver after Goal Kick
      this.switchControlToNearest(ball);
      this.incomingPassReceiverId = this.activeUserPlayer.id;
      this.incomingPassTimer = 1.65;
      this.autoSwitchCooldown = 0.85;
    }

    const kickedOff =
      stepRes.passAttempted ||
      stepRes.shotTaken ||
      stepRes.clearedBall;

    if (kickedOff) {
      this.kickoffWaitForTouch = false;
      this.setPieceTargets.clear();
      this.activeSetPieceTakerId = null;
      this.pendingSetPieceKickInput = null;
    }
    return { kickedOff };
  }

  public update(
    dt: number,
    input: InputState,
    worldMoveDir: THREE.Vector3,
    ball: Ball,
    sound: SoundFX,
    callbacks: TeamUpdateCallbacks,
    physics?: PhysicsEngine
  ): void {
    const profile = DIFFICULTY_PROFILES[this.difficulty];
    const homeForm = FORMATIONS[this.formationId];
    const awayForm = FORMATIONS[getClubById(this.awayClubId).defaultFormation];

    if (this.autoSwitchCooldown > 0) {
      this.autoSwitchCooldown = Math.max(0, this.autoSwitchCooldown - dt);
    }
    if (this.foulCheckCooldown > 0) {
      this.foulCheckCooldown = Math.max(0, this.foulCheckCooldown - dt);
    }
    // Gradual realistic bench recovery (+2.2% per second up to 100%)
    for (let i = 0; i < this.homeBenchStamina.length; i++) {
      if (this.homeBenchStamina[i] < 100) {
        this.homeBenchStamina[i] = Math.min(100, this.homeBenchStamina[i] + 2.2 * dt);
      }
    }
    if (this.incomingPassTimer > 0) {
      this.incomingPassTimer = Math.max(0, this.incomingPassTimer - dt);
      if (this.incomingPassTimer <= 0 || ball.lastTouchTeam !== 'home') {
        this.incomingPassReceiverId = null;
        this.incomingPassTimer = 0;
      }
    }

    if (this.kickoffWaitForTouch && ball.velocity.lengthSq() > 0.2) {
      this.kickoffWaitForTouch = false;
    }

    // Track pass completions cleanly
    if (ball.lastTouchPlayerId && ball.lastTouchPlayerId !== this.lastTouchPlayerId) {
      const receiver = this.getPlayerById(ball.lastTouchPlayerId);
      if (receiver) {
        callbacks.onPassCompletion?.(receiver);
      }
      this.lastTouchPlayerId = ball.lastTouchPlayerId;
    }

    // 6.0s Kick-Off AI Intro + 4.0s AFK Auto-Play (0ms instant return to user on any input)
    if (input.anyGameplayInputThisFrame) {
      this.kickoffAutoTimer = 0;
      if (this.isAutoAiActive) {
        this.isAutoAiActive = false;
        this.switchControlToNearest(ball);
      }
    } else if (this.kickoffAutoTimer > 0) {
      this.kickoffAutoTimer = Math.max(0, this.kickoffAutoTimer - dt);
      this.isAutoAiActive = true;
      if (this.kickoffAutoTimer <= 0 && input.timeSinceLastUserInput < 4.0) {
        this.isAutoAiActive = false;
        this.switchControlToNearest(ball);
      }
    } else if (input.timeSinceLastUserInput >= 4.0 && !this.kickoffWaitForTouch) {
      this.isAutoAiActive = true;
    }

    const aiControlsAllHome = this.isAutoAiActive;
    const userGkHolding = this.homeGK.isHoldingBall && !aiControlsAllHome;

    // Automatic User Control Transfer onto Home GK the instant they catch the ball
    if (userGkHolding && this.activeUserPlayer !== this.homePlayers[0]) {
      this.switchControlTo(this.homePlayers[0]);
    }

    if (aiControlsAllHome && this.activeUserPlayer.isControlled) {
      this.activeUserPlayer.setControlled(false);
    } else if (!aiControlsAllHome && !this.activeUserPlayer.isControlled) {
      this.activeUserPlayer.setControlled(true);
    }

    const userDribblingWithGk =
      !aiControlsAllHome &&
      !this.homeGK.isHoldingBall &&
      this.activeUserPlayer === this.homePlayers[0] &&
      this.homePlayers[0].hasBallPossession;

    // Manual SWITCH (Q / SWITCH button), Stick-Assisted Off-Ball Chasing, Auto-Pressuring & Rush Goalkeeper
    if (!aiControlsAllHome && !userGkHolding) {
      if (input.switchPressed) {
        this.switchControlManual(ball);
      }
      if (input.rushGkTriggered) {
        this.homeGK.triggerRush();
      }

      const homeHasBall = this.homePlayers.some((p) => p.hasBallPossession);
      let effectiveMoveDir = worldMoveDir;
      let effectiveInput = input;

      // Clear incoming pass lock as soon as the receiver traps the ball cleanly
      if (
        this.incomingPassReceiverId === this.activeUserPlayer.id &&
        this.activeUserPlayer.hasBallPossession
      ) {
        this.incomingPassReceiverId = null;
        this.incomingPassTimer = 0;
      }

      // Ball-Locked Automatic Pass Reception (ground & aerial!):
      // Smoothly guides the receiving teammate onto the exact ground/landing intercept spot
      // even if the user starts steering toward goal before the ball arrives.
      const isReceivingIncomingPass =
        this.incomingPassTimer > 0 &&
        this.incomingPassReceiverId === this.activeUserPlayer.id &&
        !this.activeUserPlayer.hasBallPossession &&
        !ball.isHeldByGK &&
        !ball.goalScoredLock &&
        ball.lastTouchTeam === 'home';

      if (isReceivingIncomingPass) {
        const isAerial = ball.position.y > 0.65 || ball.velocity.y > 1.2;
        let interceptX: number;
        let interceptZ: number;
        if (isAerial) {
          // Solve remaining flight time to reachable trap height (~0.50m) with exact horizontal air drag
          const g = Math.abs(ball.gravityAccel);
          const h = Math.max(0, ball.position.y - 0.5);
          const disc = ball.velocity.y * ball.velocity.y + 2 * g * h;
          const tLead = THREE.MathUtils.clamp((ball.velocity.y + Math.sqrt(Math.max(0, disc))) / g, 0.1, 1.35);
          const horizDragDist = (1 - Math.exp(-BALL_AIR_DRAG * tLead)) / BALL_AIR_DRAG;
          interceptX = THREE.MathUtils.clamp(
            ball.position.x + ball.velocity.x * horizDragDist,
            -(PITCH_HALF_W - 0.8),
            PITCH_HALF_W - 0.8
          );
          interceptZ = THREE.MathUtils.clamp(
            ball.position.z + ball.velocity.z * horizDragDist,
            -(PITCH_HALF_L - 1.0),
            PITCH_HALF_L - 1.0
          );
        } else {
          const distNow = Math.hypot(
            ball.position.x - this.activeUserPlayer.position.x,
            ball.position.z - this.activeUserPlayer.position.z
          );
          const ballSpd = Math.hypot(ball.velocity.x, ball.velocity.z);
          const tLead = THREE.MathUtils.clamp(distNow / Math.max(6.8, ballSpd + 4.2), 0.08, 0.62);
          ball.predictGroundPosition(tLead, _predBallPos);
          // For through balls still far away, blend slightly toward target space so striker sprints cleanly onto the path
          if (ball.activePassIsThrough && distNow > 5.0) {
            _predBallPos.x = THREE.MathUtils.lerp(_predBallPos.x, ball.activePassTargetPos.x, 0.35);
            _predBallPos.z = THREE.MathUtils.lerp(_predBallPos.z, ball.activePassTargetPos.z, 0.35);
          }
          interceptX = THREE.MathUtils.clamp(_predBallPos.x, -(PITCH_HALF_W - 0.8), PITCH_HALF_W - 0.8);
          interceptZ = THREE.MathUtils.clamp(_predBallPos.z, -(PITCH_HALF_L - 1.0), PITCH_HALF_L - 1.0);
        }

        const ix = interceptX - this.activeUserPlayer.position.x;
        const iz = interceptZ - this.activeUserPlayer.position.z;
        const iDist = Math.hypot(ix, iz);
        const moveLen = worldMoveDir.length();

        if (iDist > 0.34) {
          const toIX = ix / iDist;
          const toIZ = iz / iDist;
          // Smoothly taper lock assist as receiver reaches the ball so user steering transitions seamlessly into first touch!
          const distTaper = THREE.MathUtils.clamp((iDist - 0.34) / 2.2, 0.25, 1.0);
          const lockWeight = moveLen > 0.14 ? 0.32 + distTaper * 0.48 : 0.92;
          const ux = moveLen > 0.14 ? worldMoveDir.x / moveLen : 0;
          const uz = moveLen > 0.14 ? worldMoveDir.z / moveLen : 0;
          const bx = ux * (1 - lockWeight) + toIX * lockWeight;
          const bz = uz * (1 - lockWeight) + toIZ * lockWeight;
          const bLen = Math.hypot(bx, bz) || 1;
          // Approach cleanly without overshooting when user isn't steering
          const mag = moveLen > 0.14 ? Math.max(moveLen, 0.72) : THREE.MathUtils.clamp(iDist / 1.35, 0.38, 1.0);
          _posTmp.set((bx / bLen) * mag, 0, (bz / bLen) * mag);
          effectiveMoveDir = _posTmp;
        } else if (moveLen > 0.16) {
          // User is actively steering into their stride/turn -> NEVER force a dead stop!
          effectiveMoveDir = worldMoveDir;
        } else {
          // Stationary reception: hold position cleanly to cushion the incoming ball at feet
          _posTmp.set(0, 0, 0);
          effectiveMoveDir = _posTmp;
        }
      } else if (!homeHasBall && !this.activeUserPlayer.isTackling && !ball.goalScoredLock) {
        const oppCarrier = this.awayPlayers.find((p) => p.hasBallPossession) ?? null;
        const ownGoalZ = this.homeAttacksNorth ? PITCH_HALF_L : -PITCH_HALF_L;

        // Goal-side jockey point mirrors attacker's lateral cuts instead of overshooting past them
        let chaseX: number;
        let chaseZ: number;
        if (oppCarrier) {
          const gx = 0 - oppCarrier.position.x;
          const gz = ownGoalZ - oppCarrier.position.z;
          const gLen = Math.hypot(gx, gz) || 1;
          chaseX = oppCarrier.position.x + (gx / gLen) * 0.85 + oppCarrier.velocity.x * 0.24;
          chaseZ = oppCarrier.position.z + (gz / gLen) * 0.85 + oppCarrier.velocity.z * 0.14;
        } else {
          chaseX = ball.position.x + ball.velocity.x * 0.16;
          chaseZ = ball.position.z + ball.velocity.z * 0.16;
        }

        const dx = chaseX - this.activeUserPlayer.position.x;
        const dz = chaseZ - this.activeUserPlayer.position.z;
        const distToChase = Math.hypot(dx, dz);
        const distToBall = Math.hypot(
          ball.position.x - this.activeUserPlayer.position.x,
          ball.position.z - this.activeUserPlayer.position.z
        );

        if (distToChase > 0.14) {
          const toX = dx / distToChase;
          const toZ = dz / distToChase;
          const moveLen = worldMoveDir.length();
          const dotWithBall = moveLen > 0.1 ? (worldMoveDir.x * toX + worldMoveDir.z * toZ) / moveLen : 1.0;

          if (input.isSprinting) {
            // Responsive Sprint & Tackle + Athletic Jockeying:
            // Pulling stick away -> contain shape. Closing in on carrier (< 2.3m) -> mirror lateral cuts smoothly without overshooting.
            const isHoldingContain = moveLen > 0.25 && dotWithBall < -0.25;
            const blend = isHoldingContain ? 0.22 : moveLen > 0.1 ? 0.82 : 1.0;
            const bx = (moveLen > 0.1 ? worldMoveDir.x / moveLen : 0) * (1 - blend) + toX * blend;
            const bz = (moveLen > 0.1 ? worldMoveDir.z / moveLen : 0) * (1 - blend) + toZ * blend;
            const bLen = Math.hypot(bx, bz) || 1;
            const jockeyClose = Boolean(oppCarrier) && !isHoldingContain && distToChase < 2.2;
            const approachMag = jockeyClose ? THREE.MathUtils.clamp(distToChase / 1.45, 0.42, 1.0) : 1.0;
            _posTmp.set((bx / bLen) * approachMag, 0, (bz / bLen) * approachMag);
            effectiveMoveDir = _posTmp;

            const shouldAutoTackle =
              !isHoldingContain &&
              distToBall <= 1.15 &&
              ball.position.y < 1.1 &&
              this.activeUserPlayer.dribbleTouchCooldown <= 0 &&
              this.activeUserPlayer.tackleCooldown <= 0;

            if (jockeyClose || shouldAutoTackle) {
              effectiveInput = {
                ...input,
                faceUpDribble: jockeyClose && distToChase < 1.65 ? true : input.faceUpDribble,
                standingTacklePressed: input.standingTacklePressed || shouldAutoTackle,
              };
            }
          } else if (moveLen > 0.18) {
            // Athletic Jockeying / Stick-Assisted Chasing: smooth lateral match + reliable standing tackle at 1.12m
            if (dotWithBall > 0.2 && distToChase < 16.0) {
              const assist = THREE.MathUtils.clamp(0.45 + dotWithBall * 0.22, 0.45, 0.68);
              const bx = (worldMoveDir.x / moveLen) * (1 - assist) + toX * assist;
              const bz = (worldMoveDir.z / moveLen) * (1 - assist) + toZ * assist;
              const bLen = Math.hypot(bx, bz) || 1;
              _posTmp.set((bx / bLen) * moveLen, 0, (bz / bLen) * moveLen);
              effectiveMoveDir = _posTmp;
            }
            if (
              dotWithBall > 0.25 &&
              distToBall <= 1.12 &&
              ball.position.y < 1.1 &&
              this.activeUserPlayer.dribbleTouchCooldown <= 0 &&
              this.activeUserPlayer.tackleCooldown <= 0
            ) {
              effectiveInput = { ...input, standingTacklePressed: true };
            }
          }
        }
      }

      // Tiny 3D directional cursor arrow beneath the controlled player's ground ring
      this.activeUserPlayer.updateDirectionalCursor(worldMoveDir);

      const stepRes = this.activeUserPlayer.update(
        dt,
        effectiveInput,
        effectiveMoveDir,
        ball,
        sound,
        this.homePlayers,
        this.homeAttacksNorth,
        false,
        undefined,
        undefined,
        this.awayPlayers
      );

      if (stepRes.consumedBufferedKick) {
        callbacks.onConsumedBufferedKick?.();
      }
      if (stepRes.passAttempted) {
        callbacks.onPassAttempt?.(this.activeUserPlayer);
      }
      if (stepRes.fakeShotTriggered) {
        // Freeze nearby Away defenders within 5.5m for 0.65s
        for (const opp of this.awayPlayers) {
          if (opp.role !== 'GK' && opp.position.distanceTo(this.activeUserPlayer.position) < 5.5) {
            opp.applySkillStun(0.65);
          }
        }
      }
      if (stepRes.skillMoveTriggered) {
        // Skill Stun Window: executing any skill move within 2.2m of a defender guarantees a 0.65s
        // off-balance recovery animation so they cannot immediately auto-tackle back!
        const isFakeShot = this.activeUserPlayer.lastTriggeredSkill === 'open_up_fake_shot';
        const stunRadius = isFakeShot ? 2.85 : 2.2;
        const fwdX = Math.sin(this.activeUserPlayer.facingYaw);
        const fwdZ = Math.cos(this.activeUserPlayer.facingYaw);
        for (const opp of this.awayPlayers) {
          if (opp.role === 'GK' || opp.hasRedCard) continue;
          const distToOpp = opp.position.distanceTo(this.activeUserPlayer.position);
          if (distToOpp <= stunRadius) {
            opp.applySkillStun(0.65);
            // Smooth stumble velocity impulse instead of teleporting defender position
            opp.velocity.x = -fwdX * 2.6;
            opp.velocity.z = -fwdZ * 2.6;
          }
        }
      }

      if (stepRes.passReceiver) {
        this.switchControlTo(stepRes.passReceiver);
        this.incomingPassReceiverId = stepRes.passReceiver.id;
        this.incomingPassTimer = 1.65;
        this.autoSwitchCooldown = 0.85;
      } else if (stepRes.passedDirection) {
        const receiver = this.findNearestDirectionalReceiver(stepRes.passedDirection);
        if (receiver) {
          this.switchControlTo(receiver);
          this.incomingPassReceiverId = receiver.id;
          this.incomingPassTimer = 1.5;
          this.autoSwitchCooldown = 0.85;
        }
      }

      if (stepRes.shotTaken) {
        this.homeShots += 1;
        callbacks.onShotTaken?.(this.activeUserPlayer, stepRes.shotOnTarget);
        if (stepRes.isPowerShot) {
          callbacks.onPowerShot?.();
        }
      }

      if (stepRes.standingTackleFouledVictim && this.foulCheckCooldown <= 0 && !ball.goalScoredLock && !ball.outOfBoundsLock) {
        this.foulCheckCooldown = 2.4;
        const victim = stepRes.standingTackleFouledVictim;
        const inBox = this.isInOffenderPenaltyBox(this.activeUserPlayer.team, victim.position);
        callbacks.onFoul?.(this.activeUserPlayer, victim.position, inBox);
      }

      // If GK just passed/kicked/cleared after DROP BALL, switch user control cleanly back to outfielder
      if (
        this.activeUserPlayer === this.homePlayers[0] &&
        (stepRes.passAttempted || stepRes.shotTaken || stepRes.clearedBall)
      ) {
        if (stepRes.passReceiver) {
          this.switchControlTo(stepRes.passReceiver);
        } else {
          this.switchControlToNearest(ball);
        }
        this.autoSwitchCooldown = 0.85;
      }
    }

    // Select 2ND DEF double-team presser while held
    this.secondDefPlayer = null;
    if (!aiControlsAllHome && !userGkHolding && input.secondDefHeld) {
      let bestDist = Infinity;
      for (const p of this.homePlayers) {
        if (p.role === 'GK' || p === this.activeUserPlayer) continue;
        const d = p.position.distanceTo(ball.position);
        if (d < bestDist) {
          bestDist = d;
          this.secondDefPlayer = p;
        }
      }
    }

    this.updatePossessionHysteresis(dt, ball);
    const possessionSide = this.getPossessionSide(ball);
    if (possessionSide === 'home') this.homePossessionTicks += 1;
    else if (possessionSide === 'away') this.awayPossessionTicks += 1;

    // Update Home & Away Goalkeepers (with 2.5m Holding Exclusion Zone & User GK Distribution!)
    if (!userDribblingWithGk) {
      this.homeGK.update(
        dt,
        ball,
        this.homePlayers,
        profile,
        sound,
        callbacks.onSave,
        this.awayPlayers,
        {
          active: !aiControlsAllHome,
          input,
          worldMoveDir,
          physics,
          onDistribute: (mode, receiver) => {
            if (mode === 'kick' || mode === 'throw') {
              if (mode === 'throw' || receiver !== null) {
                callbacks.onPassAttempt?.(this.homePlayers[0], true);
              }
              if (receiver) {
                this.switchControlTo(receiver);
                this.incomingPassReceiverId = receiver.id;
                this.incomingPassTimer = 1.75;
              } else {
                this.switchControlToNearest(ball);
              }
              this.autoSwitchCooldown = 0.55;
            } else {
              // DROP BALL: keep active selection cursor on GK so user can dribble out or pass normally
              this.switchControlTo(this.homePlayers[0]);
              this.autoSwitchCooldown = 0.4;
            }
          },
        }
      );

      // If Home GK just caught the ball this frame, snap cursor onto GK immediately with 0ms delay
      if (this.homeGK.isHoldingBall && !aiControlsAllHome && this.activeUserPlayer !== this.homePlayers[0]) {
        this.switchControlTo(this.homePlayers[0]);
        this.activeUserPlayer.setControlled(true);
      }
    }
    this.awayGK.update(dt, ball, this.awayPlayers, profile, sound, callbacks.onSave, this.homePlayers, {
      active: false,
      input,
      worldMoveDir,
      onDistribute: (mode, receiver) => {
        if (mode === 'throw' || (mode === 'kick' && receiver !== null)) {
          callbacks.onPassAttempt?.(this.awayPlayers[0], true);
        }
      },
    });

    const homeShotCb = (p: StickmanPlayer, onTarget: boolean) => {
      this.homeShots += 1;
      callbacks.onShotTaken?.(p, onTarget);
    };
    const awayShotCb = (p: StickmanPlayer, onTarget: boolean) => {
      this.awayShots += 1;
      callbacks.onShotTaken?.(p, onTarget);
    };
    const standingFoulCb = (offender: StickmanPlayer, victim: StickmanPlayer) => {
      if (this.foulCheckCooldown > 0 || ball.goalScoredLock || ball.outOfBoundsLock) return;
      this.foulCheckCooldown = 2.4;
      const inBox = this.isInOffenderPenaltyBox(offender.team, victim.position);
      callbacks.onFoul?.(offender, victim.position, inBox);
    };

    const homeCircleHold = this.kickoffWaitForTouch && !(aiControlsAllHome && this.kickoffTeam === 'home');
    const awayCircleHold = this.kickoffWaitForTouch && this.kickoffTeam !== 'away';

    this.aiController.updateTeamOutfield(
      dt,
      'home',
      this.homePlayers,
      this.awayPlayers,
      homeForm,
      ball,
      aiControlsAllHome && this.kickoffWaitForTouch && this.kickoffTeam === 'home' ? 'home' : possessionSide,
      homeCircleHold,
      profile,
      sound,
      this.homeAttacksNorth,
      homeShotCb,
      callbacks.onPassAttempt,
      this.secondDefPlayer,
      standingFoulCb
    );
    this.aiController.updateTeamOutfield(
      dt,
      'away',
      this.awayPlayers,
      this.homePlayers,
      awayForm,
      ball,
      this.kickoffWaitForTouch && this.kickoffTeam === 'away' ? 'away' : possessionSide,
      awayCircleHold,
      profile,
      sound,
      this.homeAttacksNorth,
      awayShotCb,
      callbacks.onPassAttempt,
      null,
      standingFoulCb
    );

    if (!aiControlsAllHome && !this.homeGK.isHoldingBall && !userDribblingWithGk) {
      this.evaluateAutomaticSwitching(dt, ball, input);
    }

    if (physics && !ball.isHeldByGK) {
      const headerEvt = this.aerialSystem.update(
        dt,
        ball,
        physics,
        this.homePlayers,
        this.awayPlayers,
        this.homeAttacksNorth,
        sound
      );
      if (headerEvt?.isShotOnGoal) {
        if (headerEvt.winner.team === 'home') this.homeShots += 1;
        else this.awayShots += 1;
        callbacks.onShotTaken?.(headerEvt.winner, true);
      }
    }

    this.evaluateSlideTackleFouls(ball, callbacks);
    if (physics) {
      physics.resolveShoulderDuels(this.homePlayers, this.awayPlayers);
      if (!this.kickoffWaitForTouch) {
        physics.enforceTacticalZoneAnchors(
          dt,
          'home',
          this.homePlayers,
          homeForm,
          ball,
          possessionSide === 'home',
          this.homeAttacksNorth,
          this.aiController.getZoneExemptIds('home')
        );
        physics.enforceTacticalZoneAnchors(
          dt,
          'away',
          this.awayPlayers,
          awayForm,
          ball,
          possessionSide === 'away',
          this.homeAttacksNorth,
          this.aiController.getZoneExemptIds('away')
        );
      }
    } else {
      this.resolvePlayerSeparation();
    }
    void callbacks.onResetIdleTimer;
  }

  private isInOffenderPenaltyBox(offenderTeam: TeamSide, spot: THREE.Vector3): boolean {
    const offenderDefGoalZ =
      offenderTeam === 'home'
        ? this.homeAttacksNorth
          ? PITCH_HALF_L
          : -PITCH_HALF_L
        : this.homeAttacksNorth
          ? -PITCH_HALF_L
          : PITCH_HALF_L;
    return (
      Math.abs(spot.x) <= PENALTY_BOX_HALF_W &&
      Math.abs(spot.z - offenderDefGoalZ) <= PENALTY_BOX_DEPTH
    );
  }

  private evaluateSlideTackleFouls(ball: Ball, callbacks: TeamUpdateCallbacks): void {
    if (this.foulCheckCooldown > 0 || ball.goalScoredLock || ball.outOfBoundsLock) return;

    const checkSquad = (tacklers: StickmanPlayer[], victims: StickmanPlayer[]) => {
      for (const t of tacklers) {
        if (!t.isTackling) continue;
        const bootX = t.position.x + t.tackleDir.x * 0.76;
        const bootZ = t.position.z + t.tackleDir.z * 0.76;

        for (const v of victims) {
          if (v.role === 'GK' || v.hasRedCard) continue;
          const distBootToVictim = Math.hypot(v.position.x - bootX, v.position.z - bootZ);
          const distBodyToVictim = t.position.distanceTo(v.position);
          const distToBall = Math.hypot(ball.position.x - bootX, ball.position.z - bootZ);

          // Reckless / late / from-behind slide contact tripping opponent legs
          const victimFwdX = Math.sin(v.facingYaw);
          const victimFwdZ = Math.cos(v.facingYaw);
          const fromBehindDot = t.tackleDir.x * victimFwdX + t.tackleDir.z * victimFwdZ;
          const contactHit = distBootToVictim < 0.96 || distBodyToVictim < 0.92;
          const ballNotTouched = !t.slideHitBallFirst && distToBall > 0.72;
          const recklessFromBehind = fromBehindDot > 0.58 && distBodyToVictim < 0.88;

          if (contactHit && (ballNotTouched || recklessFromBehind) && (v.hasBallPossession || fromBehindDot > 0.25)) {
            this.foulCheckCooldown = 2.4;
            // Realistic stumble/fall animation on tripped attacker
            v.triggerTripFall(0.75);
            const inBox = this.isInOffenderPenaltyBox(t.team, v.position);
            callbacks.onFoul?.(t, v.position, inBox);
            return;
          }
        }
      }
    };

    checkSquad(this.homePlayers, this.awayPlayers);
    checkSquad(this.awayPlayers, this.homePlayers);
  }

  private evaluateAutomaticSwitching(dt: number, ball: Ball, input: InputState): void {
    // 1. Lock Control While Charging, Dribbling, or Locked Onto an Incoming Pass
    if (input.chargingAction !== 'none' || this.activeUserPlayer.isChargingShot) {
      return;
    }

    if (
      this.incomingPassReceiverId === this.activeUserPlayer.id &&
      this.incomingPassTimer > 0
    ) {
      return;
    }

    const toBallX = ball.position.x - this.activeUserPlayer.position.x;
    const toBallZ = ball.position.z - this.activeUserPlayer.position.z;
    const activeDistNow = Math.hypot(toBallX, toBallZ);
    if (this.activeUserPlayer.hasBallPossession || activeDistNow <= 2.4) {
      return;
    }

    // Never switch away prematurely while the user is actively closing in on the ball
    const activeSpd = Math.hypot(this.activeUserPlayer.velocity.x, this.activeUserPlayer.velocity.z);
    if (activeDistNow <= 8.5 && activeSpd >= 1.4) {
      const approachDot =
        (this.activeUserPlayer.velocity.x * toBallX + this.activeUserPlayer.velocity.z * toBallZ) /
        (activeSpd * Math.max(0.01, activeDistNow));
      if (approachDot > 0.25) {
        return;
      }
    }

    // If a teammate cleanly received the ball, switch to them (respecting cooldown)
    let homeCarrier: StickmanPlayer | null = null;
    for (const p of this.homePlayers) {
      if (p.role !== 'GK' && !p.hasRedCard && p.hasBallPossession) {
        homeCarrier = p;
        break;
      }
    }
    if (homeCarrier) {
      if (homeCarrier !== this.activeUserPlayer && this.autoSwitchCooldown <= 0) {
        this.switchControlTo(homeCarrier);
        this.autoSwitchCooldown = 0.95;
      }
      return;
    }

    // 2. Strict 0.95s Minimum Switch Cooldown & Throttled Evaluation
    this.autoSwitchEvalTimer -= dt;
    if (this.autoSwitchEvalTimer > 0) return;
    this.autoSwitchEvalTimer = 0.24;

    if (this.autoSwitchCooldown > 0) return;

    _predBallPos.copy(ball.position).addScaledVector(ball.velocity, 0.45);
    const ownGoalZ = this.homeAttacksNorth ? PITCH_HALF_L : -PITCH_HALF_L;
    const defDirSign = this.homeAttacksNorth ? 1 : -1; // +1 = toward own goal

    let bestCandidate: StickmanPlayer | null = null;
    let bestScore = Infinity;
    let activeScore = Infinity;

    for (const p of this.homePlayers) {
      if (p.role === 'GK' || p.hasRedCard) continue;
      const distToBall = Math.hypot(p.position.x - ball.position.x, p.position.z - ball.position.z);
      const distToPred = Math.hypot(p.position.x - _predBallPos.x, p.position.z - _predBallPos.z);

      // Goal-side defensive cover bonus: prefer players between the ball and own goal
      const isGoalSide = (p.position.z - ball.position.z) * defDirSign > -0.5;
      const goalSideBonus = isGoalSide ? -0.9 : 0.65;
      const closeGoalUrgency =
        Math.abs(ball.position.z - ownGoalZ) < 18 && isGoalSide ? -0.45 : 0;

      const score = distToBall + (distToPred - distToBall) * 0.65 + goalSideBonus + closeGoalUrgency;

      if (p === this.activeUserPlayer) {
        activeScore = score;
      }
      if (score < bestScore) {
        bestScore = score;
        bestCandidate = p;
      }
    }

    // 3. Strict 3.0-meter Hysteresis Advantage before auto-switching (prevents premature steals of control)
    if (
      bestCandidate &&
      bestCandidate !== this.activeUserPlayer &&
      activeScore - bestScore >= 3.0
    ) {
      this.switchControlTo(bestCandidate);
      this.autoSwitchCooldown = 0.95;
    }
  }

  private findNearestDirectionalReceiver(passDir: THREE.Vector3): StickmanPlayer | null {
    let best: StickmanPlayer | null = null;
    let bestScore = -Infinity;

    for (const mate of this.homePlayers) {
      if (mate.role === 'GK' || mate === this.activeUserPlayer) continue;
      const dx = mate.position.x - this.activeUserPlayer.position.x;
      const dz = mate.position.z - this.activeUserPlayer.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 1.5 || dist > 38.0) continue;

      const dot = (dx * passDir.x + dz * passDir.z) / dist;
      if (dot > 0.62) {
        const score = dot * 24 - dist * 0.28;
        if (score > bestScore) {
          bestScore = score;
          best = mate;
        }
      }
    }
    return best;
  }

  private resolvePlayerSeparation(): void {
    const minDist = 0.94;
    const all = [...this.homePlayers, ...this.awayPlayers];

    for (let i = 0; i < all.length; i++) {
      const a = all[i];
      for (let j = i + 1; j < all.length; j++) {
        const b = all[j];
        const dx = b.position.x - a.position.x;
        const dz = b.position.z - a.position.z;
        const distSq = dx * dx + dz * dz;
        if (distSq > 0.0001 && distSq < minDist * minDist) {
          const dist = Math.sqrt(distSq);
          const push = Math.min((minDist - dist) * 0.5, 0.08);
          const nx = dx / dist;
          const nz = dz / dist;
          a.position.x -= nx * push;
          a.position.z -= nz * push;
          b.position.x += nx * push;
          b.position.z += nz * push;
        }
      }
    }
  }

  public dispose(): void {
    for (const p of this.homePlayers) p.dispose();
    for (const p of this.awayPlayers) p.dispose();
  }
}
