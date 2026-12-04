import { forwardRef, useImperativeHandle, useRef } from 'react';
import type { OverheadTagState } from '../engine/types';

export interface OverheadTagHandle {
  update: (state: OverheadTagState) => void;
}

/**
 * Crisp DOM-projected Floating Player Tag above the active controlled stickman:
 * - Uppercase Player Name (e.g. CR7, MESSI)
 * - Small SVG downward arrow tip (▼) directly under name representing live Stamina (green -> amber -> red)
 * - On-demand Power Bar ONLY rendered while charging Shot / Pass / Through / Clear (hidden otherwise)
 * Uses direct DOM style transforms at 60 FPS for zero React re-render overhead.
 */
export const OverheadPlayerTag = forwardRef<OverheadTagHandle>(function OverheadPlayerTag(_, ref) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const nameRef = useRef<HTMLSpanElement | null>(null);
  const arrowFillRectRef = useRef<SVGRectElement | null>(null);
  const arrowStrokeRef = useRef<SVGPolygonElement | null>(null);
  const powerWrapRef = useRef<HTMLDivElement | null>(null);
  const powerLabelRef = useRef<HTMLSpanElement | null>(null);
  const powerFillRef = useRef<HTMLDivElement | null>(null);

  useImperativeHandle(ref, () => ({
    update(state: OverheadTagState) {
      const root = rootRef.current;
      if (!root) return;

      if (!state.visible || !state.playerName) {
        root.style.opacity = '0';
        return;
      }

      root.style.opacity = '1';
      root.style.transform = `translate3d(${state.screenX.toFixed(1)}px, ${state.screenY.toFixed(1)}px, 0) translate(-50%, -100%)`;

      if (nameRef.current && nameRef.current.textContent !== state.playerName) {
        nameRef.current.textContent = state.playerName;
      }

      // Update SVG Arrow Tip Stamina fill (bottom-to-top or top-to-bottom inside 14x10 triangle)
      const pct = Math.max(0, Math.min(100, state.stamina)) / 100;
      const fillColor =
        pct > 0.5 ? '#10b981' : pct > 0.24 ? '#f59e0b' : '#ef4444';

      if (arrowFillRectRef.current) {
        const h = 11 * pct;
        arrowFillRectRef.current.setAttribute('y', String(11 - h));
        arrowFillRectRef.current.setAttribute('height', String(h));
        arrowFillRectRef.current.setAttribute('fill', fillColor);
      }
      if (arrowStrokeRef.current) {
        arrowStrokeRef.current.setAttribute('stroke', fillColor);
      }

      // On-demand Power Bar (strictly hidden unless actively charging or releasing)
      if (powerWrapRef.current && powerFillRef.current && powerLabelRef.current) {
        if (state.isCharging) {
          powerWrapRef.current.style.display = 'flex';
          const pPct = Math.round(Math.max(0, Math.min(1, state.chargePower)) * 100);
          powerFillRef.current.style.width = `${pPct}%`;
          powerFillRef.current.style.backgroundColor =
            pPct < 45 ? '#fbbf24' : pPct < 80 ? '#f97316' : '#ef4444';
          if (powerLabelRef.current.textContent !== state.chargeLabel) {
            powerLabelRef.current.textContent = state.chargeLabel;
          }
        } else {
          powerWrapRef.current.style.display = 'none';
        }
      }
    },
  }));

  return (
    <div
      ref={rootRef}
      style={{ opacity: 0, willChange: 'transform, opacity' }}
      className="pointer-events-none fixed top-0 left-0 z-10 flex flex-col items-center select-none"
    >
      {/* On-Demand Power Bar (ONLY visible when charging Shot/Pass/Through/Clear) */}
      <div
        ref={powerWrapRef}
        style={{ display: 'none' }}
        className="mb-1 flex items-center gap-1 rounded bg-[#071019]/85 px-1.5 py-0.5 shadow"
      >
        <span
          ref={powerLabelRef}
          className="font-mono-num text-[8px] font-extrabold tracking-wider text-amber-300"
        >
          SHOT
        </span>
        <div className="h-1.5 w-14 overflow-hidden rounded-full bg-slate-800">
          <div
            ref={powerFillRef}
            style={{ width: '0%' }}
            className="h-full rounded-full transition-none"
          />
        </div>
      </div>

      {/* Crisp Player Name */}
      <span
        ref={nameRef}
        style={{
          textShadow: '0 1px 3px rgba(0,0,0,0.95), 0 0 6px rgba(0,0,0,0.85)',
        }}
        className="font-display text-[11px] font-extrabold tracking-wider text-white uppercase"
      >
        PLAYER
      </span>

      {/* Small Stamina Arrow Tip directly under name */}
      <svg
        width="16"
        height="11"
        viewBox="0 0 16 11"
        className="-mt-0.5 drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]"
        aria-hidden="true"
      >
        <defs>
          <clipPath id="stamina-arrow-clip">
            <polygon points="1,1 15,1 8,10.5" />
          </clipPath>
        </defs>
        <polygon points="1,1 15,1 8,10.5" fill="rgba(7, 16, 25, 0.78)" />
        <rect
          ref={arrowFillRectRef}
          x="0"
          y="0"
          width="16"
          height="11"
          fill="#10b981"
          clipPath="url(#stamina-arrow-clip)"
        />
        <polygon
          ref={arrowStrokeRef}
          points="1,1 15,1 8,10.5"
          fill="none"
          stroke="#10b981"
          strokeWidth="1.2"
        />
      </svg>
    </div>
  );
});
