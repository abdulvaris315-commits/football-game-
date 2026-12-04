import { Check, Search, Sparkles, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { FORMATIONS, FORMATION_ORDER } from '../engine/Formations';
import { computeSixCoreStats } from '../engine/PlayerIdentityConfig';
import {
  LEGENDARY_CLUBS,
  getAllLegendPool,
  saveCustomClub,
  type DraftLegendEntry,
} from '../engine/TeamsData';
import type { ClubDefinition, ClubPlayerSpec, FormationId, PlayerRole } from '../engine/types';
import { ClubCrest } from './ClubCrest';
import { PlayerPortraitSvg, PlayerRadarChart } from './PlayerRadarChart';

interface CustomTeamModalProps {
  initialClub?: ClubDefinition | null;
  onSave: (savedClub: ClubDefinition) => void;
  onClose: () => void;
}

const KIT_SWATCHES = [
  '#dc2626',
  '#1d4ed8',
  '#0f766e',
  '#facc15',
  '#f8fafc',
  '#111827',
  '#7c3aed',
  '#ea580c',
  '#0284c7',
  '#be123c',
  '#16a34a',
];

const TRIM_SWATCHES = [
  '#f8fafc',
  '#facc15',
  '#111827',
  '#38bdf8',
  '#ef4444',
  '#10b981',
  '#f97316',
];

const GK_SWATCHES = [
  '#0f766e',
  '#111317',
  '#f59e0b',
  '#22c55e',
  '#7c3aed',
  '#ef4444',
  '#0ea5e9',
];

function hexCssToNumber(hex: string): number {
  const clean = hex.replace('#', '').trim();
  const parsed = Number.parseInt(clean, 16);
  return Number.isFinite(parsed) ? parsed : 0x1d4ed8;
}

function defaultShortsHex(primaryHex: string): number {
  const lower = primaryHex.toLowerCase();
  if (lower === '#f8fafc' || lower === '#ffffff') return 0xe2e8f0;
  return 0x0f172a;
}

type RoleFilter = 'ALL' | 'GK' | 'DEF' | 'MID' | 'FWD';

function matchesRoleFilter(role: PlayerRole, filter: RoleFilter): boolean {
  if (filter === 'ALL') return true;
  if (filter === 'MID') return role === 'CDM' || role === 'MID' || role === 'CAM';
  return role === filter;
}

export function CustomTeamModal({ initialClub, onSave, onClose }: CustomTeamModalProps) {
  const legendPool = useMemo(() => getAllLegendPool(), []);
  const seedClub = initialClub ?? LEGENDARY_CLUBS.tiki_taka;

  const [clubName, setClubName] = useState(initialClub ? initialClub.name : 'LAMASIA XI');
  const [shortCode, setShortCode] = useState(initialClub ? initialClub.shortCode : 'LAM');
  const [formationId, setFormationId] = useState<FormationId>(seedClub.defaultFormation);
  const [primaryHex, setPrimaryHex] = useState(
    initialClub ? initialClub.kitColors.primaryHex : '#881337'
  );
  const [trimHex, setTrimHex] = useState(
    initialClub ? initialClub.kitColors.trimHex : '#facc15'
  );
  const [gkHex, setGkHex] = useState(
    initialClub?.kitColors.gkPrimaryHex ?? '#0f766e'
  );

  const [starters, setStarters] = useState<ClubPlayerSpec[]>(() =>
    seedClub.players.map((p) => ({ ...p, attributes: { ...p.attributes } }))
  );
  const [bench, setBench] = useState<ClubPlayerSpec[]>(() =>
    seedClub.bench.map((p) => ({ ...p, attributes: { ...p.attributes } }))
  );

  // Active slot being drafted: { target: 'starter', index: 0..6 } | { target: 'bench', index: 0..4 }
  const [selectedSlot, setSelectedSlot] = useState<{ target: 'starter' | 'bench'; index: number }>({
    target: 'starter',
    index: 6,
  });
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [hoveredCandidate, setHoveredCandidate] = useState<DraftLegendEntry | null>(null);

  const formation = FORMATIONS[formationId];
  const currentSlotPlayer =
    selectedSlot.target === 'starter'
      ? starters[selectedSlot.index]
      : bench[selectedSlot.index];

  const currentSlotStats = useMemo(
    () => computeSixCoreStats(currentSlotPlayer),
    [currentSlotPlayer]
  );

  const candidateStats = useMemo(
    () => (hoveredCandidate ? computeSixCoreStats(hoveredCandidate.spec) : null),
    [hoveredCandidate]
  );

  const squadNameSet = useMemo(() => {
    const s = new Set<string>();
    for (const p of starters) s.add(p.name);
    for (const p of bench) s.add(p.name);
    return s;
  }, [starters, bench]);

  const filteredPool = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return legendPool.filter((entry) => {
      if (!matchesRoleFilter(entry.spec.role, roleFilter)) return false;
      if (
        q &&
        !entry.spec.name.toLowerCase().includes(q) &&
        !entry.spec.shortName.toLowerCase().includes(q) &&
        !entry.spec.positionTag.toLowerCase().includes(q) &&
        !entry.originClubCode.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [legendPool, roleFilter, searchQuery]);

  const handleDraftPlayer = (entry: DraftLegendEntry) => {
    const nextSpec: ClubPlayerSpec = {
      ...entry.spec,
      attributes: { ...entry.spec.attributes },
    };

    if (selectedSlot.target === 'starter') {
      const idx = selectedSlot.index;
      // Swap cleanly if player is already elsewhere in starters or bench
      const existingStarterIdx = starters.findIndex((p) => p.name === nextSpec.name);
      const existingBenchIdx = bench.findIndex((p) => p.name === nextSpec.name);
      const outgoing = starters[idx];

      if (existingStarterIdx !== -1 && existingStarterIdx !== idx) {
        const nextStarters = [...starters];
        nextStarters[idx] = nextSpec;
        nextStarters[existingStarterIdx] = outgoing;
        setStarters(nextStarters);
      } else if (existingBenchIdx !== -1) {
        const nextStarters = [...starters];
        const nextBench = [...bench];
        nextStarters[idx] = nextSpec;
        nextBench[existingBenchIdx] = outgoing;
        setStarters(nextStarters);
        setBench(nextBench);
      } else {
        const nextStarters = [...starters];
        nextStarters[idx] = nextSpec;
        setStarters(nextStarters);
      }
    } else {
      const idx = selectedSlot.index;
      const existingStarterIdx = starters.findIndex((p) => p.name === nextSpec.name);
      const existingBenchIdx = bench.findIndex((p) => p.name === nextSpec.name);
      const outgoing = bench[idx];

      if (existingBenchIdx !== -1 && existingBenchIdx !== idx) {
        const nextBench = [...bench];
        nextBench[idx] = nextSpec;
        nextBench[existingBenchIdx] = outgoing;
        setBench(nextBench);
      } else if (existingStarterIdx !== -1) {
        const nextStarters = [...starters];
        const nextBench = [...bench];
        nextBench[idx] = nextSpec;
        nextStarters[existingStarterIdx] = outgoing;
        setStarters(nextStarters);
        setBench(nextBench);
      } else {
        const nextBench = [...bench];
        nextBench[idx] = nextSpec;
        setBench(nextBench);
      }
    }
  };

  const handleSaveSquad = () => {
    const cleanName = clubName.trim() || 'CUSTOM DREAM XI';
    const cleanCode = (shortCode.trim() || cleanName.slice(0, 3)).toUpperCase().slice(0, 3);
    const id = initialClub?.id ?? `custom_${Date.now()}`;

    const builtClub: ClubDefinition = {
      id,
      name: cleanName,
      shortCode: cleanCode,
      kitLabel: 'Custom Kit',
      defaultFormation: formationId,
      tacticalStyle: `Custom ${formationId} Dream XI drafted from the 49-Legend Pool.`,
      kitColors: {
        primary: hexCssToNumber(primaryHex),
        trim: hexCssToNumber(trimHex),
        shorts: defaultShortsHex(primaryHex),
        boot: hexCssToNumber(trimHex),
        gkPrimary: hexCssToNumber(gkHex),
        primaryHex,
        trimHex,
        gkPrimaryHex: gkHex,
      },
      players: starters,
      bench,
      isCustom: true,
    };

    saveCustomClub(builtClub);
    onSave(builtClub);
  };

  const teamAvgOvr = useMemo(() => {
    const sum = starters.reduce((acc, p) => acc + computeSixCoreStats(p).ovr, 0);
    return Math.round(sum / starters.length);
  }, [starters]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/78 p-2 sm:p-4">
      <div className="flex max-h-[95dvh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-emerald-400/35 bg-[#071019]/98 shadow-2xl">
        {/* Top Modal Header */}
        <div className="flex items-center justify-between border-b border-white/10 bg-[#0a1624] px-4 py-2.5 sm:px-5">
          <div className="flex items-center gap-3">
            <ClubCrest
              clubId="custom_preview"
              size={34}
              customPrimaryHex={primaryHex}
              customTrimHex={trimHex}
              customShortCode={shortCode || 'CST'}
            />
            <div>
              <h2 className="font-display text-lg font-black tracking-wider text-white uppercase sm:text-xl">
                {initialClub ? 'EDIT CUSTOM SQUAD' : 'CREATE CUSTOM SQUAD'}
              </h2>
              <p className="text-[10px] font-semibold text-slate-400">
                Draft any 7 starters + 5 bench legends · 6-Stat Radar Comparison · Auto-Saved
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="hidden rounded-lg border border-emerald-400/30 bg-emerald-500/12 px-2.5 py-1 font-mono-num text-xs font-black text-emerald-300 sm:inline-flex">
              TEAM OVR {teamAvgOvr}
            </span>
            <button
              type="button"
              onClick={handleSaveSquad}
              className="flex items-center gap-1.5 rounded-xl bg-emerald-400 px-3.5 py-2 font-display text-xs font-black tracking-wider text-slate-950 transition hover:bg-emerald-300 sm:px-4"
            >
              <Check className="h-4 w-4" />
              SAVE SQUAD
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close custom team builder"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-slate-900 text-slate-300 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Main 3-Column Body */}
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto p-3 lg:grid-cols-12 sm:p-4">
          {/* LEFT COLUMN (4 cols): Club Identity + Kits + Formation + 2D Tactical Pitch */}
          <div className="flex flex-col gap-3 lg:col-span-4">
            {/* Club Name & Code */}
            <div className="rounded-xl border border-white/10 bg-[#0b1520] p-3">
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label className="text-[9px] font-bold tracking-widest text-slate-400 uppercase">
                    Club Name
                  </label>
                  <input
                    type="text"
                    maxLength={24}
                    value={clubName}
                    onChange={(e) => setClubName(e.target.value)}
                    placeholder="LAMASIA XI"
                    className="mt-1 w-full rounded-lg border border-white/15 bg-slate-950 px-2.5 py-1.5 font-display text-sm font-bold text-white outline-none focus:border-emerald-400"
                  />
                </div>
                <div>
                  <label className="text-[9px] font-bold tracking-widest text-slate-400 uppercase">
                    3-Letter
                  </label>
                  <input
                    type="text"
                    maxLength={3}
                    value={shortCode}
                    onChange={(e) => setShortCode(e.target.value.toUpperCase())}
                    placeholder="LAM"
                    className="mt-1 w-full rounded-lg border border-white/15 bg-slate-950 px-2.5 py-1.5 text-center font-mono-num text-sm font-black tracking-widest text-amber-300 uppercase outline-none focus:border-emerald-400"
                  />
                </div>
              </div>

              {/* Kit Color Pickers */}
              <div className="mt-2.5 grid grid-cols-3 gap-2">
                <div>
                  <div className="flex items-center justify-between text-[9px] font-bold text-slate-400 uppercase">
                    <span>Primary</span>
                    <input
                      type="color"
                      value={primaryHex}
                      onChange={(e) => setPrimaryHex(e.target.value)}
                      aria-label="Primary kit color"
                      className="h-4 w-5 cursor-pointer rounded border-0 bg-transparent p-0"
                    />
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {KIT_SWATCHES.slice(0, 6).map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setPrimaryHex(c)}
                        style={{ backgroundColor: c }}
                        className={`h-4 w-4 rounded-full border ${
                          primaryHex.toLowerCase() === c ? 'border-emerald-300 ring-1 ring-emerald-300' : 'border-white/25'
                        }`}
                      />
                    ))}
                  </div>
                </div>
                <div>
                  <div className="flex items-center justify-between text-[9px] font-bold text-slate-400 uppercase">
                    <span>Trim</span>
                    <input
                      type="color"
                      value={trimHex}
                      onChange={(e) => setTrimHex(e.target.value)}
                      aria-label="Secondary trim color"
                      className="h-4 w-5 cursor-pointer rounded border-0 bg-transparent p-0"
                    />
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {TRIM_SWATCHES.slice(0, 6).map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setTrimHex(c)}
                        style={{ backgroundColor: c }}
                        className={`h-4 w-4 rounded-full border ${
                          trimHex.toLowerCase() === c ? 'border-emerald-300 ring-1 ring-emerald-300' : 'border-white/25'
                        }`}
                      />
                    ))}
                  </div>
                </div>
                <div>
                  <div className="flex items-center justify-between text-[9px] font-bold text-slate-400 uppercase">
                    <span>GK Kit</span>
                    <input
                      type="color"
                      value={gkHex}
                      onChange={(e) => setGkHex(e.target.value)}
                      aria-label="Goalkeeper kit color"
                      className="h-4 w-5 cursor-pointer rounded border-0 bg-transparent p-0"
                    />
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {GK_SWATCHES.slice(0, 6).map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setGkHex(c)}
                        style={{ backgroundColor: c }}
                        className={`h-4 w-4 rounded-full border ${
                          gkHex.toLowerCase() === c ? 'border-emerald-300 ring-1 ring-emerald-300' : 'border-white/25'
                        }`}
                      />
                    ))}
                  </div>
                </div>
              </div>

              {/* Formation Selector */}
              <div className="mt-2.5">
                <div className="text-[9px] font-bold tracking-widest text-slate-400 uppercase">
                  7v7 Formation
                </div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {FORMATION_ORDER.map((fId) => (
                    <button
                      key={fId}
                      type="button"
                      onClick={() => setFormationId(fId)}
                      className={`rounded-md border px-2 py-0.5 font-mono-num text-[10px] font-black transition ${
                        formationId === fId
                          ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                          : 'border-white/10 bg-slate-900 text-slate-400 hover:text-white'
                      }`}
                    >
                      {fId}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Interactive 2D Tactical Pitch (Click any of the 7 slots to draft) */}
            <div className="rounded-xl border border-emerald-400/25 bg-[#0d2d1d] p-2.5">
              <div className="mb-1.5 flex items-center justify-between text-[10px] font-bold text-emerald-200">
                <span>STARTING 7 · CLICK SLOT TO DRAFT</span>
                <span className="font-mono-num text-amber-300">{formationId}</span>
              </div>
              <div className="relative aspect-[5/4] w-full overflow-hidden rounded-lg border border-white/20 bg-gradient-to-b from-[#1a4d2e] via-[#215c37] to-[#1a4d2e]">
                {/* Pitch lines */}
                <div className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-white/20" />
                <div className="pointer-events-none absolute top-1/2 left-1/2 h-14 w-14 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/20" />
                <div className="pointer-events-none absolute bottom-0 left-1/2 h-10 w-28 -translate-x-1/2 border-x border-t border-white/20" />

                {formation.slots.map((slot, idx) => {
                  const p = starters[idx];
                  const stats = computeSixCoreStats(p);
                  const isSel = selectedSlot.target === 'starter' && selectedSlot.index === idx;
                  // Map normalized slot.nx (-1..1 -> 12%..88%) & slot.nz (0..1 -> 88%..14%, GK at bottom, FWD at top)
                  const leftPct = Math.max(10, Math.min(90, 50 + slot.nx * 38));
                  const topPct = Math.max(12, Math.min(88, 88 - slot.nz * 74));

                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setSelectedSlot({ target: 'starter', index: idx });
                        setRoleFilter(slot.role === 'GK' ? 'GK' : slot.role === 'DEF' ? 'DEF' : slot.role === 'FWD' ? 'FWD' : 'MID');
                      }}
                      style={{ left: `${leftPct}%`, top: `${topPct}%` }}
                      className={`absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center rounded-lg px-1.5 py-0.5 transition ${
                        isSel
                          ? 'z-10 scale-105 bg-emerald-400/25 ring-2 ring-emerald-300'
                          : 'hover:bg-white/10'
                      }`}
                    >
                      <div
                        className="flex h-7 w-7 items-center justify-center rounded-full border-2 font-mono-num text-[10px] font-black shadow"
                        style={{
                          backgroundColor: idx === 0 ? gkHex : primaryHex,
                          borderColor: isSel ? '#34d399' : trimHex,
                          color: (idx === 0 ? gkHex : primaryHex).toLowerCase() === '#f8fafc' ? '#0f172a' : '#ffffff',
                        }}
                      >
                        {stats.ovr}
                      </div>
                      <span className="mt-0.5 max-w-[66px] truncate rounded bg-slate-950/85 px-1 text-[9px] font-bold text-white">
                        {p.shortName}
                      </span>
                      <span className="text-[8px] font-extrabold text-emerald-300">{slot.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* 5-Man Bench Row */}
              <div className="mt-2">
                <div className="mb-1 text-[9px] font-bold tracking-widest text-slate-300 uppercase">
                  5-Man Bench
                </div>
                <div className="grid grid-cols-5 gap-1">
                  {bench.map((bp, idx) => {
                    const isSel = selectedSlot.target === 'bench' && selectedSlot.index === idx;
                    const st = computeSixCoreStats(bp);
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => {
                          setSelectedSlot({ target: 'bench', index: idx });
                          setRoleFilter('ALL');
                        }}
                        className={`flex flex-col items-center rounded-lg border px-1 py-1 text-center transition ${
                          isSel
                            ? 'border-amber-300 bg-amber-400/20 text-white'
                            : 'border-white/10 bg-[#08131d] text-slate-300 hover:border-white/30'
                        }`}
                      >
                        <span className="font-mono-num text-[10px] font-black text-emerald-300">
                          {st.ovr}
                        </span>
                        <span className="w-full truncate text-[9px] font-bold">{bp.shortName}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* CENTER COLUMN (3 cols): Live 6-Axis Spider-Web Radar Comparison */}
          <div className="flex flex-col justify-between rounded-xl border border-white/10 bg-[#0b1520] p-3 lg:col-span-3">
            <div>
              <div className="flex items-center justify-between">
                <span className="font-mono-num text-[10px] font-black tracking-widest text-emerald-300 uppercase">
                  6-STAT RADAR
                </span>
                <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono-num text-[9px] font-bold text-slate-200">
                  {selectedSlot.target === 'starter'
                    ? `SLOT: ${formation.slots[selectedSlot.index].label}`
                    : `BENCH #${selectedSlot.index + 1}`}
                </span>
              </div>

              {/* Current Slot Player Card */}
              <div className="mt-2 flex items-center gap-2.5 rounded-xl border border-emerald-400/25 bg-emerald-500/8 p-2">
                <PlayerPortraitSvg
                  player={currentSlotPlayer}
                  kitPrimaryHex={selectedSlot.target === 'starter' && selectedSlot.index === 0 ? gkHex : primaryHex}
                  size={42}
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-display text-sm font-black text-white">
                    {currentSlotPlayer.name}
                  </div>
                  <div className="flex items-center gap-1.5 text-[10px] font-bold text-emerald-300">
                    <span>{currentSlotPlayer.positionTag}</span>
                    <span>·</span>
                    <span className="font-mono-num">OVR {currentSlotStats.ovr}</span>
                  </div>
                </div>
              </div>

              {/* Spider-Web Radar SVG */}
              <div className="my-2 flex justify-center">
                <PlayerRadarChart
                  currentLabel={currentSlotPlayer.shortName}
                  currentStats={currentSlotStats}
                  candidateLabel={hoveredCandidate?.spec.shortName}
                  candidateStats={candidateStats}
                  size={196}
                />
              </div>

              {/* Candidate Comparison Box */}
              {hoveredCandidate && candidateStats ? (
                <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-2">
                  <div className="flex items-center gap-2">
                    <PlayerPortraitSvg
                      player={hoveredCandidate.spec}
                      kitPrimaryHex={primaryHex}
                      size={36}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-display text-xs font-black text-amber-200">
                        {hoveredCandidate.spec.name}
                      </div>
                      <div className="text-[10px] font-bold text-slate-300">
                        {hoveredCandidate.spec.positionTag} · {hoveredCandidate.originClubCode} · OVR{' '}
                        <span className="text-amber-300">{candidateStats.ovr}</span>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-white/12 p-2.5 text-center text-[10px] text-slate-400">
                  Hover or tap any legend on the right to compare all 6 radar attributes side-by-side.
                </div>
              )}
            </div>

            <div className="mt-2 rounded-lg border border-white/8 bg-slate-950/60 px-2.5 py-2 text-[10px] text-slate-400">
              <div className="flex items-center gap-1 font-bold text-emerald-300">
                <Sparkles className="h-3 w-3" />
                <span>3D Identity Preserved</span>
              </div>
              <p className="mt-0.5 leading-snug">
                Every drafted legend brings their authentic 3D sculpted face, hairstyle, build, and live stats onto the pitch.
              </p>
            </div>
          </div>

          {/* RIGHT COLUMN (5 cols): Searchable 49+ Legend Draft Pool */}
          <div className="flex min-h-[300px] flex-col rounded-xl border border-white/10 bg-[#0b1520] p-3 lg:col-span-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search 49+ Legends (Messi, R9, Yashin, Haaland...)"
                  className="w-full rounded-lg border border-white/15 bg-slate-950 py-1.5 pr-3 pl-8 text-xs font-medium text-white outline-none focus:border-emerald-400"
                />
              </div>
              <div className="flex items-center gap-1">
                {(['ALL', 'GK', 'DEF', 'MID', 'FWD'] as RoleFilter[]).map((rf) => (
                  <button
                    key={rf}
                    type="button"
                    onClick={() => setRoleFilter(rf)}
                    className={`rounded-md px-2 py-1 font-mono-num text-[10px] font-black transition ${
                      roleFilter === rf
                        ? 'bg-emerald-400 text-slate-950'
                        : 'bg-slate-900 text-slate-300 hover:text-white'
                    }`}
                  >
                    {rf}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-2.5 grid max-h-[430px] flex-1 grid-cols-1 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2">
              {filteredPool.map((entry) => {
                const stats = computeSixCoreStats(entry.spec);
                const inSquad = squadNameSet.has(entry.spec.name);
                const isCurrentSlot = currentSlotPlayer.name === entry.spec.name;

                return (
                  <button
                    key={entry.spec.name}
                    type="button"
                    onMouseEnter={() => setHoveredCandidate(entry)}
                    onFocus={() => setHoveredCandidate(entry)}
                    onClick={() => handleDraftPlayer(entry)}
                    className={`flex items-center gap-2 rounded-xl border p-2 text-left transition ${
                      isCurrentSlot
                        ? 'border-emerald-400 bg-emerald-500/18'
                        : inSquad
                          ? 'border-cyan-400/35 bg-cyan-500/10 hover:border-amber-300'
                          : 'border-white/10 bg-[#08121c] hover:border-amber-400/70 hover:bg-[#102030]'
                    }`}
                  >
                    <PlayerPortraitSvg
                      player={entry.spec}
                      kitPrimaryHex={primaryHex}
                      size={36}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate font-display text-xs font-black text-white">
                          {entry.spec.shortName}
                        </span>
                        <span className="font-mono-num text-xs font-black text-amber-300">
                          {stats.ovr}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[9px] font-bold text-slate-400">
                        <span>
                          {entry.spec.positionTag} · #{entry.spec.number} · {entry.originClubCode}
                        </span>
                        {isCurrentSlot ? (
                          <span className="text-emerald-300">ACTIVE</span>
                        ) : inSquad ? (
                          <span className="text-cyan-300">SWAP</span>
                        ) : (
                          <span className="text-amber-300/80">DRAFT</span>
                        )}
                      </div>
                      <div className="mt-1 flex gap-1.5 font-mono-num text-[8.5px] font-bold text-slate-300">
                        <span>PAC {stats.pace}</span>
                        <span>SHO {stats.shooting}</span>
                        <span>PAS {stats.passing}</span>
                        <span>DRI {stats.dribbling}</span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
