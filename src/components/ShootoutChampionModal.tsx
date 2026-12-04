import { Home, RotateCcw, Trophy, Users } from 'lucide-react';
import type { ClubId, PenaltyStateSummary } from '../engine/types';
import { ClubCrest } from './ClubCrest';

interface ShootoutChampionModalProps {
  homeClubId: ClubId;
  awayClubId: ClubId;
  homeClubName: string;
  awayClubName: string;
  homeFullName: string;
  awayFullName: string;
  penaltyState: PenaltyStateSummary;
  onPlayAgain: () => void;
  onChangeTeams: () => void;
  onMainMenu: () => void;
}

/**
 * Dedicated Trophy Podium Summary for Standalone Penalty Shootout Mode.
 * Deliberately excludes 90-minute match stats (xG, Possession, Shots) so the
 * standalone shootout feels like its own crisp arcade trophy event.
 */
export function ShootoutChampionModal({
  homeClubId,
  awayClubId,
  homeClubName,
  awayClubName,
  homeFullName,
  awayFullName,
  penaltyState,
  onPlayAgain,
  onChangeTeams,
  onMainMenu,
}: ShootoutChampionModalProps) {
  const homeWon = penaltyState.winner === 'home';
  const championId = homeWon ? homeClubId : awayClubId;
  const championName = homeWon ? homeFullName : awayFullName;

  const blurClick = (fn: () => void) => (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    fn();
  };

  return (
    <div className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-[#040911]/78 p-4">
      <div className="w-full max-w-md rounded-2xl border border-amber-400/40 bg-[#081221]/96 p-5 text-center shadow-[0_20px_60px_rgba(0,0,0,0.72)] sm:p-6">
        {/* Golden Trophy Crest */}
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-300/50 bg-amber-400/15 text-amber-300 shadow-[0_0_28px_rgba(250,204,21,0.28)]">
          <Trophy className="h-7 w-7" />
        </div>

        <p className="mt-3 font-mono-num text-[10px] font-extrabold tracking-[0.28em] text-amber-300 uppercase">
          PENALTY SHOOTOUT
        </p>
        <h2 className="mt-0.5 font-display text-3xl font-black tracking-wider text-white sm:text-4xl">
          SHOOTOUT CHAMPION
        </h2>

        {/* Winning Club Podium Banner */}
        <div className="mt-3 flex items-center justify-center gap-3 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-2.5">
          <ClubCrest clubId={championId} size={34} />
          <div className="text-left">
            <div className="font-mono-num text-[10px] font-bold tracking-widest text-emerald-300 uppercase">
              {homeWon ? 'VICTORY' : 'AI TAKES THE TROPHY'}
            </div>
            <div className="font-display text-lg font-black tracking-wide text-white">
              {championName}
            </div>
          </div>
        </div>

        {/* Final Shootout Score + Round-by-Round Shot Markers */}
        <div className="mt-4 rounded-xl border border-white/12 bg-[#0c1a2e]/90 px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ClubCrest clubId={homeClubId} size={22} />
              <span className="font-display text-sm font-black tracking-wider text-white">
                {homeClubName}
              </span>
            </div>

            <div className="rounded-lg bg-white px-3.5 py-1 font-mono-num text-xl font-black text-slate-950">
              {penaltyState.homeScore} <span className="mx-1 text-slate-400">-</span>{' '}
              {penaltyState.awayScore}
            </div>

            <div className="flex items-center gap-2">
              <span className="font-display text-sm font-black tracking-wider text-amber-300">
                {awayClubName}
              </span>
              <ClubCrest clubId={awayClubId} size={22} />
            </div>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-3 border-t border-white/10 pt-2.5">
            <div className="flex flex-wrap items-center justify-start gap-1.5">
              {penaltyState.homeResults.map((res, i) => (
                <span
                  key={i}
                  className={`h-3 w-3 rounded-full border ${
                    res === 'goal'
                      ? 'border-emerald-300 bg-emerald-400'
                      : res === 'miss'
                        ? 'border-rose-400 bg-rose-500'
                        : 'border-white/30 bg-white/10'
                  }`}
                />
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-end gap-1.5">
              {penaltyState.awayResults.map((res, i) => (
                <span
                  key={i}
                  className={`h-3 w-3 rounded-full border ${
                    res === 'goal'
                      ? 'border-emerald-300 bg-emerald-400'
                      : res === 'miss'
                        ? 'border-rose-400 bg-rose-500'
                        : 'border-white/30 bg-white/10'
                  }`}
                />
              ))}
            </div>
          </div>
        </div>

        {/* Dedicated Shootout Actions */}
        <div className="mt-5 flex flex-col gap-2">
          <button
            type="button"
            onClick={blurClick(onPlayAgain)}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-400 py-2.5 font-display text-sm font-black tracking-wider text-slate-950 transition-colors hover:bg-emerald-300"
          >
            <RotateCcw className="h-4 w-4" />
            <span>PLAY AGAIN</span>
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={blurClick(onChangeTeams)}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-white/18 bg-slate-800/95 py-2.5 text-xs font-bold tracking-wide text-white transition-colors hover:border-cyan-400/50 hover:bg-slate-700"
            >
              <Users className="h-3.5 w-3.5 text-cyan-300" />
              <span>CHANGE TEAMS</span>
            </button>

            <button
              type="button"
              onClick={blurClick(onMainMenu)}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-slate-900/95 py-2.5 text-xs font-bold tracking-wide text-slate-200 transition-colors hover:border-white/30 hover:text-white"
            >
              <Home className="h-3.5 w-3.5 text-amber-300" />
              <span>MAIN MENU</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
