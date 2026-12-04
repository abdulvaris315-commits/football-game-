import { getPlayerIdentity } from '../engine/PlayerIdentityConfig';
import type { ClubPlayerSpec, SixCoreStats } from '../engine/types';

interface PlayerPortraitSvgProps {
  player: ClubPlayerSpec;
  kitPrimaryHex?: string;
  size?: number;
}

/**
 * Stylized vector face/hair/beard bust preview driven directly by PlayerIdentityConfig
 * so every legend in the 49-player draft pool is instantly recognizable.
 */
export function PlayerPortraitSvg({
  player,
  kitPrimaryHex = '#0f172a',
  size = 40,
}: PlayerPortraitSvgProps) {
  const id = getPlayerIdentity(player.name, player.hairstyle, player.hairColor);
  const skin = id.skinTone;
  const hair = id.hairColor;
  const beard = id.beardColor ?? hair;
  const rx = id.faceShape === 'broad_square' || id.faceShape === 'broad_round' ? 14.5 : id.faceShape.startsWith('narrow') ? 11.8 : 13.2;
  const ry = id.faceShape === 'long_oval' ? 16.5 : 15;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      className="shrink-0 overflow-hidden rounded-full border border-white/15 bg-[#0c1624]"
      aria-hidden="true"
    >
      {/* Jersey shoulders */}
      <path d="M8 64 C11 50, 21 47, 32 47 C43 47, 53 50, 56 64 Z" fill={kitPrimaryHex} />
      {/* Neck */}
      <rect x="26.5" y="40" width="11" height="10" rx="4" fill={skin} />

      {/* Back long hair layers */}
      {(id.hairStyle === 'long_curls' ||
        id.hairStyle === 'ronaldinho_curls' ||
        id.hairStyle === 'swept_back' ||
        id.hairStyle === 'modric_swept') && (
        <path
          d="M15 26 C13 38, 16 46, 22 47 L42 47 C48 46, 51 38, 49 26 C49 14, 15 14, 15 26 Z"
          fill={hair}
        />
      )}
      {id.hairStyle === 'afro_curls' && (
        <circle cx="32" cy="23" r="19" fill={hair} />
      )}
      {(id.hairStyle === 'tied_curls' || id.hairStyle === 'haaland_ponytail') && (
        <circle cx="46" cy="25" r="5.5" fill={hair} />
      )}

      {/* Ears */}
      <ellipse cx={32 - rx} cy="30" rx="2.4" ry="4" fill={skin} />
      <ellipse cx={32 + rx} cy="30" rx="2.4" ry="4" fill={skin} />

      {/* Head / Face */}
      <ellipse cx="32" cy="29" rx={rx} ry={ry} fill={skin} />

      {/* Hair top layers */}
      {id.hairStyle === 'yashin_cap' ? (
        <>
          <path d="M16 23 C17 11, 47 11, 48 23 Z" fill="#111318" />
          <path d="M18 22 H46 C44 25, 20 25, 18 22 Z" fill="#1e293b" />
        </>
      ) : id.hairStyle === 'r9_2002_patch' ? (
        <path d="M25 18 Q32 14 39 18 L37 22 H27 Z" fill={hair} />
      ) : id.hairStyle === 'bald' ? null : id.hairStyle === 'shaved' ? (
        <path d="M19 23 C20 14, 44 14, 45 23 C40 19, 24 19, 19 23 Z" fill={hair} opacity="0.55" />
      ) : id.hairStyle === 'neymar_curls' ? (
        <path d="M20 21 C20 11, 44 11, 44 21 C38 17, 26 17, 20 21 Z" fill={hair} />
      ) : (
        <path d="M17 24 C17 11, 47 11, 47 24 C42 18, 22 18, 17 24 Z" fill={hair} />
      )}

      {id.headbandColor && (
        <rect x="19" y="18" width="26" height="3" rx="1.5" fill={id.headbandColor} />
      )}

      {/* Brows */}
      <line x1="23.5" y1="25.5" x2="29" y2="26" stroke={beard} strokeWidth={1.6 * id.browThickness} strokeLinecap="round" />
      <line x1="35" y1="26" x2="40.5" y2="25.5" stroke={beard} strokeWidth={1.6 * id.browThickness} strokeLinecap="round" />

      {/* Eyes */}
      <ellipse cx="26.5" cy="29" rx="2.2" ry="1.5" fill="#ffffff" />
      <circle cx="26.5" cy="29" r="1.1" fill="#111827" />
      <ellipse cx="37.5" cy="29" rx="2.2" ry="1.5" fill="#ffffff" />
      <circle cx="37.5" cy="29" r="1.1" fill="#111827" />

      {/* Nose */}
      <path d="M32 28.5 L31 33.8 H33.2" fill="none" stroke="rgba(15,23,42,0.38)" strokeWidth="1.2" strokeLinecap="round" />

      {/* Facial Hair */}
      {(id.facialHair === 'full_beard' || id.facialHair === 'short_beard') && (
        <path
          d={`M${32 - rx + 1.5} 32 C${32 - rx + 2} 44, ${32 + rx - 2} 44, ${32 + rx - 1.5} 32 C${32 + rx - 4} 37, ${32 - rx + 4} 37, ${32 - rx + 1.5} 32 Z`}
          fill={beard}
          opacity={id.facialHair === 'full_beard' ? 0.92 : 0.72}
        />
      )}
      {id.facialHair === 'stubble' && (
        <path
          d={`M${32 - rx + 2.5} 34 C${32 - rx + 3} 43, ${32 + rx - 3} 43, ${32 + rx - 2.5} 34 Z`}
          fill={beard}
          opacity="0.28"
        />
      )}
      {id.facialHair === 'goatee' && (
        <path d="M27.5 36.5 Q32 43 36.5 36.5 Z" fill={beard} opacity="0.85" />
      )}
      {(id.facialHair === 'moustache' || id.facialHair === 'goatee') && (
        <line x1="28.5" y1="35.8" x2="35.5" y2="35.8" stroke={beard} strokeWidth="2.1" strokeLinecap="round" />
      )}

      {/* Mouth */}
      <path d="M28.5 37.8 Q32 39.4 35.5 37.8" fill="none" stroke="rgba(120,45,35,0.75)" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}

interface PlayerRadarChartProps {
  currentLabel: string;
  currentStats: SixCoreStats;
  candidateLabel?: string;
  candidateStats?: SixCoreStats | null;
  size?: number;
}

const AXES: Array<{ key: keyof Omit<SixCoreStats, 'ovr'>; label: string }> = [
  { key: 'pace', label: 'PAC' },
  { key: 'shooting', label: 'SHO' },
  { key: 'passing', label: 'PAS' },
  { key: 'dribbling', label: 'DRI' },
  { key: 'defending', label: 'DEF' },
  { key: 'physicality', label: 'PHY' },
];

/**
 * Interactive 6-Axis Spider-Web (Radar) SVG Chart overlaying two legends side-by-side.
 * Player A (Current Slot): Emerald polygon | Player B (Hovered/Selected Candidate): Amber polygon.
 */
export function PlayerRadarChart({
  currentLabel,
  currentStats,
  candidateLabel,
  candidateStats,
  size = 198,
}: PlayerRadarChartProps) {
  const cx = 110;
  const cy = 104;
  const maxR = 70;

  const pointFor = (axisIdx: number, value0to100: number): [number, number] => {
    const angle = -Math.PI / 2 + (axisIdx * Math.PI * 2) / 6;
    const norm = Math.max(0.12, Math.min(1, value0to100 / 99));
    return [cx + Math.cos(angle) * maxR * norm, cy + Math.sin(angle) * maxR * norm];
  };

  const toPoly = (stats: SixCoreStats) =>
    AXES.map((a, i) => pointFor(i, stats[a.key]).join(',')).join(' ');

  const rings = [0.33, 0.66, 1.0];

  return (
    <div className="flex flex-col items-center">
      <svg
        width={size}
        height={size * 0.94}
        viewBox="0 0 220 206"
        className="overflow-visible"
        aria-label="6-stat player comparison radar chart"
      >
        {/* Concentric spider-web hexagons */}
        {rings.map((r) => (
          <polygon
            key={r}
            points={AXES.map((_, i) => pointFor(i, r * 99).join(',')).join(' ')}
            fill={r === 1 ? 'rgba(15, 23, 42, 0.65)' : 'none'}
            stroke="rgba(148, 163, 184, 0.25)"
            strokeWidth="1"
          />
        ))}

        {/* Axis spokes */}
        {AXES.map((axis, i) => {
          const [ex, ey] = pointFor(i, 99);
          const [lx, ly] = pointFor(i, 122);
          const curVal = currentStats[axis.key];
          const candVal = candidateStats ? candidateStats[axis.key] : null;
          const delta = candVal !== null ? candVal - curVal : 0;

          return (
            <g key={axis.key}>
              <line
                x1={cx}
                y1={cy}
                x2={ex}
                y2={ey}
                stroke="rgba(148, 163, 184, 0.22)"
                strokeWidth="1"
              />
              <text
                x={lx}
                y={ly - 2}
                textAnchor="middle"
                fill="#cbd5e1"
                fontSize="9.5"
                fontWeight="800"
                fontFamily="sans-serif"
              >
                {axis.label}
              </text>
              <text
                x={lx}
                y={ly + 9}
                textAnchor="middle"
                fill={candVal !== null ? (delta > 0 ? '#34d399' : delta < 0 ? '#fb7185' : '#fbbf24') : '#34d399'}
                fontSize="9"
                fontWeight="800"
                fontFamily="monospace"
              >
                {candVal !== null ? `${candVal} (${delta >= 0 ? `+${delta}` : delta})` : curVal}
              </text>
            </g>
          );
        })}

        {/* Current Slot Player Polygon (Emerald) */}
        <polygon
          points={toPoly(currentStats)}
          fill="rgba(16, 185, 129, 0.28)"
          stroke="#34d399"
          strokeWidth="2"
          strokeLinejoin="round"
        />

        {/* Candidate Player Overlay Polygon (Amber) */}
        {candidateStats && (
          <polygon
            points={toPoly(candidateStats)}
            fill="rgba(250, 204, 21, 0.26)"
            stroke="#facc15"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
        )}
      </svg>

      {/* Legend Row */}
      <div className="mt-1 flex flex-wrap items-center justify-center gap-3 text-[10px] font-bold">
        <span className="flex items-center gap-1.5 text-emerald-300">
          <span className="h-2 w-2 rounded-sm bg-emerald-400" />
          {currentLabel} ({currentStats.ovr})
        </span>
        {candidateStats && candidateLabel && (
          <span className="flex items-center gap-1.5 text-amber-300">
            <span className="h-2 w-2 rounded-sm bg-amber-400" />
            {candidateLabel} ({candidateStats.ovr})
          </span>
        )}
      </div>
    </div>
  );
}
