import { ArrowLeftRight, Play, Shield, X } from 'lucide-react';
import { useState } from 'react';
import { FORMATION_ORDER, FORMATIONS } from '../engine/Formations';
import type { ClubPlayerSpec, FormationId, PitchPlayerSummary } from '../engine/types';

interface SubstitutionModalProps {
  homeClubName: string;
  homeKitHex: string;
  formationId: FormationId;
  pitchLineup: PitchPlayerSummary[];
  bench: ClubPlayerSpec[];
  benchStamina?: number[];
  subsUsed: number;
  maxSubs: number;
  onSwapPitchSlots: (slotA: number, slotB: number) => void;
  onSubstitute: (pitchSlotIndex: number, benchIndex: number) => void;
  onChangeFormation: (id: FormationId) => void;
  onClose: () => void;
}

type DragPayload =
  | { kind: 'pitch'; index: number }
  | { kind: 'bench'; index: number }
  | null;

/**
 * In-Match Manual Substitution & Live Tactics Manager:
 * - Left: Interactive 2D Pitch of 7 active starters (Drag-and-Drop OR tap to swap positions / substitute)
 * - Right: 5-Man Legend Bench at 100% stamina (IFAB max 5 substitutions) + Live Formation selector
 */
export function SubstitutionModal({
  homeClubName,
  homeKitHex,
  formationId,
  pitchLineup,
  bench,
  benchStamina = [100, 100, 100, 100, 100],
  subsUsed,
  maxSubs,
  onSwapPitchSlots,
  onSubstitute,
  onChangeFormation,
  onClose,
}: SubstitutionModalProps) {
  const [selectedPitchSlot, setSelectedPitchSlot] = useState<number | null>(null);
  const [selectedBenchIdx, setSelectedBenchIdx] = useState<number | null>(null);
  const [dragPayload, setDragPayload] = useState<DragPayload>(null);
  const [hoverPitchSlot, setHoverPitchSlot] = useState<number | null>(null);

  const formation = FORMATIONS[formationId];
  // Official IFAB match substitution limit (max 5 substitutions)
  const subsExhausted = subsUsed >= maxSubs;
  const subsRemaining = Math.max(0, maxSubs - subsUsed);

  const handlePitchClick = (slotIndex: number) => {
    if (selectedBenchIdx !== null) {
      if (!subsExhausted) {
        onSubstitute(slotIndex, selectedBenchIdx);
      }
      setSelectedBenchIdx(null);
      setSelectedPitchSlot(null);
      return;
    }
    if (selectedPitchSlot === null) {
      setSelectedPitchSlot(slotIndex);
      return;
    }
    if (selectedPitchSlot === slotIndex) {
      setSelectedPitchSlot(null);
      return;
    }
    onSwapPitchSlots(selectedPitchSlot, slotIndex);
    setSelectedPitchSlot(null);
  };

  const handleBenchClick = (benchIndex: number) => {
    if (subsExhausted) return;
    if (selectedPitchSlot !== null) {
      onSubstitute(selectedPitchSlot, benchIndex);
      setSelectedPitchSlot(null);
      setSelectedBenchIdx(null);
      return;
    }
    setSelectedBenchIdx((prev) => (prev === benchIndex ? null : benchIndex));
  };

  const handleDropOnPitch = (targetSlot: number) => {
    setHoverPitchSlot(null);
    if (!dragPayload) return;
    if (dragPayload.kind === 'pitch' && dragPayload.index !== targetSlot) {
      onSwapPitchSlots(dragPayload.index, targetSlot);
    } else if (dragPayload.kind === 'bench' && !subsExhausted) {
      onSubstitute(targetSlot, dragPayload.index);
    }
    setDragPayload(null);
    setSelectedPitchSlot(null);
    setSelectedBenchIdx(null);
  };

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/75 p-3 sm:p-5">
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#08111a] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
          <div>
            <div className="text-[10px] font-bold tracking-[0.2em] text-emerald-300 uppercase">
              Squad Management · {homeClubName}
            </div>
            <h2 className="font-display text-xl font-bold tracking-wider text-white sm:text-2xl">
              SUBSTITUTIONS &amp; LIVE TACTICS
            </h2>
          </div>

          <div className="flex items-center gap-2.5">
            <span
              className={`rounded-lg border px-2.5 py-1 font-mono-num text-xs font-extrabold ${
                subsExhausted
                  ? 'border-rose-400/45 bg-rose-500/15 text-rose-200'
                  : 'border-cyan-400/35 bg-cyan-500/15 text-cyan-200'
              }`}
            >
              SUBS {subsUsed} / {maxSubs}
            </span>
            <button
              type="button"
              onClick={onClose}
              className="flex items-center gap-1.5 rounded-xl bg-emerald-400 px-4 py-2 text-xs font-extrabold text-slate-950 hover:bg-emerald-300"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              RESUME MATCH
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close squad modal"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Instruction hint */}
        <div className="flex items-center justify-between border-b border-white/8 bg-slate-900/70 px-5 py-2 text-[11px] text-slate-300">
          <span className="flex items-center gap-1.5">
            <ArrowLeftRight className="h-3.5 w-3.5 text-cyan-300" />
            Drag &amp; drop (or tap) players to swap positions on the pitch, or drag a bench legend onto a starter to substitute.
          </span>
          {(selectedPitchSlot !== null || selectedBenchIdx !== null) && (
            <button
              type="button"
              onClick={() => {
                setSelectedPitchSlot(null);
                setSelectedBenchIdx(null);
              }}
              className="font-bold text-amber-300 hover:underline"
            >
              Clear Selection
            </button>
          )}
        </div>

        <div className="grid flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 lg:grid-cols-12 sm:p-5">
          {/* Left: Interactive 2D Pitch of 7 Starters */}
          <div className="flex flex-col rounded-xl border border-white/10 bg-slate-950/80 p-3.5 lg:col-span-6">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="font-bold tracking-wider text-slate-300 uppercase">
                Active Pitch XI ({formationId})
              </span>
              <span className="font-mono-num text-[11px] text-emerald-300">Stamina Live</span>
            </div>

            <div className="relative mx-auto aspect-[260/310] w-full max-w-[310px] overflow-hidden rounded-xl border border-emerald-400/25 bg-[#113121]">
              {/* Subtle pitch lines */}
              <div className="absolute inset-x-0 top-1/2 h-px bg-white/20" />
              <div className="absolute top-1/2 left-1/2 h-16 w-16 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/20" />
              <div className="absolute top-0 left-1/2 h-10 w-32 -translate-x-1/2 border-x border-b border-white/20" />
              <div className="absolute bottom-0 left-1/2 h-10 w-32 -translate-x-1/2 border-x border-t border-white/20" />

              {formation.slots.map((slot, idx) => {
                const p = pitchLineup[idx];
                if (!p) return null;
                const leftPct = 50 + slot.nx * 37;
                const topPct = 90 - slot.nz * 78;
                const isSelected = selectedPitchSlot === idx;
                const isDropHover = hoverPitchSlot === idx;
                const stamColor =
                  p.stamina > 50 ? 'bg-emerald-400' : p.stamina > 25 ? 'bg-amber-400' : 'bg-rose-500';

                return (
                  <button
                    key={p.id}
                    type="button"
                    draggable={idx !== 0}
                    onDragStart={() => setDragPayload({ kind: 'pitch', index: idx })}
                    onDragEnd={() => {
                      setDragPayload(null);
                      setHoverPitchSlot(null);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setHoverPitchSlot(idx);
                    }}
                    onDragLeave={() => setHoverPitchSlot((cur) => (cur === idx ? null : cur))}
                    onDrop={(e) => {
                      e.preventDefault();
                      handleDropOnPitch(idx);
                    }}
                    onClick={() => handlePitchClick(idx)}
                    style={{ left: `${leftPct}%`, top: `${topPct}%` }}
                    className={`absolute flex -translate-x-1/2 -translate-y-1/2 cursor-grab flex-col items-center rounded-lg px-1.5 py-1 transition-transform active:cursor-grabbing ${
                      isDropHover
                        ? 'scale-115 bg-cyan-950/90 ring-2 ring-cyan-300'
                        : isSelected
                          ? 'scale-110 bg-slate-900/90 ring-2 ring-amber-300'
                          : 'hover:scale-105'
                    } ${p.hasRedCard ? 'opacity-50' : ''}`}
                  >
                    <div
                      className="flex h-7 w-7 items-center justify-center rounded-full border-2 font-mono-num text-[11px] font-extrabold shadow"
                      style={{
                        backgroundColor: slot.role === 'GK' ? '#a3e635' : homeKitHex,
                        borderColor: isDropHover ? '#67e8f9' : isSelected ? '#fcd34d' : '#ffffff',
                        color:
                          slot.role === 'GK' || homeKitHex.toLowerCase() === '#f8fafc'
                            ? '#0f172a'
                            : '#ffffff',
                      }}
                    >
                      {p.number}
                    </div>
                    <div className="mt-0.5 flex items-center gap-0.5 rounded bg-[#060d14]/90 px-1.5 py-0.5 text-[9px] font-bold text-white">
                      <span>{p.shortName}</span>
                      {p.hasRedCard ? (
                        <span className="inline-block h-2 w-1.5 rounded-[1px] bg-rose-500" />
                      ) : p.hasYellowCard ? (
                        <span className="inline-block h-2 w-1.5 rounded-[1px] bg-amber-400" />
                      ) : null}
                    </div>
                    <div className="mt-0.5 h-1 w-10 overflow-hidden rounded-full bg-slate-800">
                      <div className={`h-full ${stamColor}`} style={{ width: `${p.stamina}%` }} />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: 5-Man Legend Bench + Live Formation Switcher */}
          <div className="flex flex-col justify-between gap-4 lg:col-span-6">
            <div>
              <div className="mb-2 flex items-center justify-between text-xs font-bold tracking-wider text-slate-300 uppercase">
                <span>5-Man Legend Bench (Gradual Recovery +2.2%/s)</span>
                <span
                  className={`font-mono-num text-[11px] ${
                    subsExhausted ? 'text-rose-300' : 'text-cyan-300'
                  }`}
                >
                  {subsExhausted ? 'Sub Limit Reached' : `${subsRemaining} Subs Left`}
                </span>
              </div>

              <div className="space-y-1.5">
                {bench.map((sub, bIdx) => {
                  const active = selectedBenchIdx === bIdx;
                  const stam = Math.round(benchStamina[bIdx] ?? 100);
                  const isReady = stam >= 99;
                  const barColor =
                    stam >= 80 ? 'bg-emerald-400' : stam >= 50 ? 'bg-cyan-400' : 'bg-amber-400';
                  return (
                    <button
                      key={`${sub.name}_${bIdx}`}
                      type="button"
                      disabled={subsExhausted}
                      draggable={!subsExhausted}
                      onDragStart={() => {
                        if (!subsExhausted) setDragPayload({ kind: 'bench', index: bIdx });
                      }}
                      onDragEnd={() => {
                        setDragPayload(null);
                        setHoverPitchSlot(null);
                      }}
                      onClick={() => handleBenchClick(bIdx)}
                      className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left transition-colors ${
                        subsExhausted
                          ? 'cursor-not-allowed border-white/8 bg-slate-900/45 opacity-55'
                          : active
                            ? 'border-amber-400 bg-amber-500/15'
                            : 'cursor-grab border-white/10 bg-slate-900/80 hover:border-white/25 active:cursor-grabbing'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <span
                          className="flex h-6 w-7 items-center justify-center rounded font-mono-num text-xs font-extrabold"
                          style={{
                            backgroundColor: sub.role === 'GK' ? '#a3e635' : homeKitHex,
                            color:
                              sub.role === 'GK' || homeKitHex.toLowerCase() === '#f8fafc'
                                ? '#0f172a'
                                : '#ffffff',
                          }}
                        >
                          {sub.number}
                        </span>
                        <div>
                          <div className="text-xs font-bold text-white">{sub.name}</div>
                          <div className="text-[10px] text-slate-400">
                            {sub.positionTag} · PAC {Math.round(sub.attributes.pace * 90)} · SHO{' '}
                            {Math.round(sub.attributes.shooting * 90)}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-col items-end gap-1">
                        <span
                          className={`rounded px-1.5 py-0.5 font-mono-num text-[10px] font-bold ${
                            isReady
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-cyan-500/20 text-cyan-200'
                          }`}
                        >
                          {isReady ? '100% READY' : `${stam}% RECOVERING`}
                        </span>
                        <div className="h-1 w-16 overflow-hidden rounded-full bg-slate-800">
                          <div className={`h-full ${barColor}`} style={{ width: `${stam}%` }} />
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Live Formation Selector */}
            <div className="rounded-xl border border-white/10 bg-slate-900/75 p-3">
              <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold tracking-wider text-slate-300 uppercase">
                <Shield className="h-3.5 w-3.5 text-emerald-300" />
                Live Formation Switch
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {FORMATION_ORDER.map((id) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onChangeFormation(id)}
                    className={`rounded-lg py-1.5 font-mono-num text-xs font-bold transition-colors ${
                      formationId === id
                        ? 'bg-emerald-400 text-slate-950'
                        : 'bg-slate-800/85 text-slate-300 hover:text-white'
                    }`}
                  >
                    {id}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
