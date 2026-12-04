import { RotateCcw, Star, Trophy } from 'lucide-react';
import type { FormationId, MatchReportSummary } from '../engine/types';

interface PostMatchStatsProps {
  homeClubName: string;
  awayClubName: string;
  homeKitHex: string;
  awayKitHex: string;
  homeFormation: FormationId;
  awayFormation: FormationId;
  report: MatchReportSummary;
  onPlayAgain: () => void;
  onMainMenu: () => void;
}

interface StatRowProps {
  label: string;
  homeVal: number | string;
  awayVal: number | string;
  homeRaw: number;
  awayRaw: number;
  lowerIsBetter?: boolean;
}

function StatComparisonRow({
  label,
  homeVal,
  awayVal,
  homeRaw,
  awayRaw,
  lowerIsBetter = false,
}: StatRowProps) {
  const total = Math.max(0.001, homeRaw + awayRaw);
  const homePct = Math.round((homeRaw / total) * 100);
  const homeLeads = lowerIsBetter ? homeRaw < awayRaw : homeRaw > awayRaw;
  const awayLeads = lowerIsBetter ? awayRaw < homeRaw : awayRaw > homeRaw;

  return (
    <div className="space-y-1 rounded-lg bg-slate-950/45 px-3 py-1.5">
      <div className="flex items-center justify-between text-xs">
        <span
          className={`font-mono-num font-bold ${homeLeads ? 'text-emerald-300' : 'text-slate-300'}`}
        >
          {homeVal}
        </span>
        <span className="text-[10.5px] font-semibold tracking-wider text-slate-400 uppercase">
          {label}
        </span>
        <span
          className={`font-mono-num font-bold ${awayLeads ? 'text-amber-300' : 'text-slate-300'}`}
        >
          {awayVal}
        </span>
      </div>
      <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
        <div
          className="h-full bg-emerald-400"
          style={{ width: `${homePct}%` }}
        />
        <div
          className="h-full bg-amber-400"
          style={{ width: `${100 - homePct}%` }}
        />
      </div>
    </div>
  );
}

/**
 * Full-Time Broadcast Match Report:
 * - Team A (Form) Score - Score Team B (Form) + Penalty summary if decided on spot-kicks
 * - Goalscorers, Assists, Yellow/Red Cards, ★ Man of the Match & Rating
 * - Highlighted Match Stat Leaders (Possession, Shots (On Target), xG, Pass Accuracy, Saves, Fouls)
 */
export function PostMatchStats({
  homeClubName,
  awayClubName,
  homeKitHex,
  awayKitHex,
  homeFormation,
  awayFormation,
  report,
  onPlayAgain,
  onMainMenu,
}: PostMatchStatsProps) {
  const homeWon = report.decidedByPenalties
    ? report.penaltyHomeScore > report.penaltyAwayScore
    : report.homeScore > report.awayScore;
  const awayWon = report.decidedByPenalties
    ? report.penaltyAwayScore > report.penaltyHomeScore
    : report.awayScore > report.homeScore;

  const headline = homeWon
    ? `${homeClubName} VICTORY`
    : awayWon
      ? `${awayClubName} VICTORY`
      : 'FULL TIME — DRAW';

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/75 p-2.5 sm:p-4">
      <div className="flex max-h-[94dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-amber-400/35 bg-[#071019] shadow-2xl">
        {/* Top Banner */}
        <div className="shrink-0 border-b border-white/10 bg-[#0b1724] px-4 py-2.5 text-center sm:px-5 sm:py-3.5">
          <div className="flex items-center justify-center gap-1.5 text-[10px] font-bold tracking-[0.2em] text-amber-300 uppercase sm:text-[11px]">
            <Trophy className="h-3.5 w-3.5" />
            FULL-TIME BROADCAST REPORT
          </div>
          <h2 className="mt-0.5 font-display text-2xl font-extrabold tracking-wider text-white sm:text-3xl">
            {headline}
          </h2>

          {/* Match Scoreline */}
          <div className="mt-2 flex items-center justify-center gap-4">
            <div className="text-right">
              <div className="flex items-center justify-end gap-1.5">
                <span
                  className="h-3 w-1.5 rounded-sm"
                  style={{ backgroundColor: homeKitHex }}
                />
                <span className="font-display text-base font-bold text-white sm:text-lg">
                  {homeClubName}
                </span>
              </div>
              <div className="font-mono-num text-[10px] text-slate-400">({homeFormation})</div>
            </div>

            <div className="flex items-center gap-2 rounded-xl border border-white/12 bg-slate-900 px-3.5 py-1 font-mono-num text-2xl font-extrabold text-white sm:px-4 sm:py-1.5 sm:text-3xl">
              <span>{report.homeScore}</span>
              <span className="text-slate-600">-</span>
              <span className="text-amber-300">{report.awayScore}</span>
            </div>

            <div className="text-left">
              <div className="flex items-center gap-1.5">
                <span className="font-display text-base font-bold text-white sm:text-lg">
                  {awayClubName}
                </span>
                <span
                  className="h-3 w-1.5 rounded-sm"
                  style={{ backgroundColor: awayKitHex }}
                />
              </div>
              <div className="font-mono-num text-[10px] text-slate-400">({awayFormation})</div>
            </div>
          </div>

          {report.decidedByPenalties && (
            <div className="mt-1 font-mono-num text-xs font-bold text-cyan-300">
              PENALTIES: {homeClubName} {report.penaltyHomeScore} - {report.penaltyAwayScore}{' '}
              {awayClubName}
            </div>
          )}
        </div>

        {/* Scrollable Report Body */}
        <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto px-4 py-3 sm:space-y-3 sm:px-5 sm:py-3.5">
          {/* MOTM Highlight Banner */}
          <div className="flex items-center justify-between rounded-xl border border-amber-400/30 bg-amber-500/10 px-3.5 py-2">
            <div className="flex items-center gap-2">
              <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
              <span className="text-xs font-bold tracking-wider text-amber-200 uppercase">
                Man of the Match
              </span>
            </div>
            <div className="font-mono-num text-sm font-extrabold text-white">
              {report.motmName}{' '}
              <span className="text-amber-300">({report.motmRating.toFixed(1)})</span>
            </div>
          </div>

          {/* Goalscorers & Cards Timeline */}
          {(report.goals.length > 0 || report.cards.length > 0) && (
            <div className="grid grid-cols-1 gap-3 rounded-xl border border-white/10 bg-slate-900/70 p-3 text-xs sm:grid-cols-2">
              <div>
                <div className="mb-1 text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                  Goals &amp; Assists
                </div>
                {report.goals.length === 0 ? (
                  <p className="text-slate-500">No goals in open play</p>
                ) : (
                  <ul className="space-y-1">
                    {report.goals.map((g, idx) => (
                      <li key={idx} className="flex items-center justify-between text-slate-200">
                        <span>
                          <strong className={g.team === 'home' ? 'text-emerald-300' : 'text-amber-300'}>
                            {g.scorerName}
                          </strong>{' '}
                          {g.assistName ? (
                            <span className="text-[11px] text-slate-400">({g.assistName})</span>
                          ) : null}
                        </span>
                        <span className="font-mono-num text-[11px] font-bold text-slate-400">
                          {g.minute}&apos;
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div>
                <div className="mb-1 text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                  Discipline
                </div>
                {report.cards.length === 0 ? (
                  <p className="text-slate-500">Clean match — no bookings</p>
                ) : (
                  <ul className="space-y-1">
                    {report.cards.map((c, idx) => (
                      <li key={idx} className="flex items-center justify-between text-slate-200">
                        <span className="flex items-center gap-1.5">
                          <span
                            className={`inline-block h-3 w-2 rounded-[1px] ${
                              c.card === 'Y' ? 'bg-amber-400' : 'bg-rose-500'
                            }`}
                          />
                          <span>{c.playerName}</span>
                        </span>
                        <span className="font-mono-num text-[11px] text-slate-400">
                          {c.minute}&apos;
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          {/* Match Analytics Bars (Explicitly Scrollable Container) */}
          <div className="max-h-[44vh] space-y-1.5 overflow-y-auto rounded-xl border border-white/10 bg-slate-900/60 p-2.5 sm:p-3">
            <StatComparisonRow
              label="Possession"
              homeVal={`${report.homePossessionPct}%`}
              awayVal={`${100 - report.homePossessionPct}%`}
              homeRaw={report.homePossessionPct}
              awayRaw={100 - report.homePossessionPct}
            />
            <StatComparisonRow
              label="Shots (On Target)"
              homeVal={`${report.homeShots} (${report.homeShotsOnTarget})`}
              awayVal={`${report.awayShots} (${report.awayShotsOnTarget})`}
              homeRaw={report.homeShots}
              awayRaw={report.awayShots}
            />
            <StatComparisonRow
              label="Expected Goals (xG)"
              homeVal={report.homeXG.toFixed(2)}
              awayVal={report.awayXG.toFixed(2)}
              homeRaw={report.homeXG}
              awayRaw={report.awayXG}
            />
            <StatComparisonRow
              label="Pass Accuracy"
              homeVal={`${report.homePassAccuracy}%`}
              awayVal={`${report.awayPassAccuracy}%`}
              homeRaw={report.homePassAccuracy}
              awayRaw={report.awayPassAccuracy}
            />
            <StatComparisonRow
              label="Goalkeeper Saves"
              homeVal={report.homeSaves}
              awayVal={report.awaySaves}
              homeRaw={report.homeSaves}
              awayRaw={report.awaySaves}
            />
            <StatComparisonRow
              label="Fouls Committed"
              homeVal={report.homeFouls}
              awayVal={report.awayFouls}
              homeRaw={report.homeFouls}
              awayRaw={report.awayFouls}
              lowerIsBetter
            />
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex shrink-0 gap-2.5 border-t border-white/10 bg-[#0b1724] px-4 py-2.5 sm:px-5 sm:py-3">
          <button
            type="button"
            onClick={onPlayAgain}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-400 py-2.5 text-sm font-extrabold text-slate-950 hover:bg-emerald-300"
          >
            <RotateCcw className="h-4 w-4" />
            PLAY AGAIN
          </button>
          <button
            type="button"
            onClick={onMainMenu}
            className="flex-1 rounded-xl border border-white/15 bg-slate-800 py-2.5 text-sm font-semibold text-white hover:bg-slate-700"
          >
            MAIN MENU
          </button>
        </div>
      </div>
    </div>
  );
}
