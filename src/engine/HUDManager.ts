import {
  CENTER_CIRCLE_RADIUS,
  PENALTY_BOX_DEPTH,
  PENALTY_BOX_HALF_W,
  REGULATION_PITCH,
  SIX_YARD_DEPTH,
  SIX_YARD_HALF_W,
} from './Pitch';
import type { RadarSnapshot } from './types';

/**
 * Translucent 60 FPS 2D Canvas Tactical Radar renderer (148 x 88 px).
 * Styled to match the console broadcast pitch minimap:
 * - Semi-transparent dark turf with subtle white pitch markings
 * - Home players as crisp circles, Away players as crisp triangles, active user highlighted
 * - Aligned left-to-right with the broadcast TV camera (South +Z on left, North -Z on right)
 */
export class HUDManager {
  public renderRadar(
    canvas: HTMLCanvasElement,
    snapshot: RadarSnapshot,
    homeHex = '#f8fafc',
    awayHex = '#1e3a8a'
  ): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const pad = 4;
    const pitchW = w - pad * 2;
    const pitchH = h - pad * 2;

    const halfL = REGULATION_PITCH.length * 0.5;
    const halfW = REGULATION_PITCH.width * 0.5;

    const toX = (worldZ: number) => pad + ((halfL - worldZ) / REGULATION_PITCH.length) * pitchW;
    const toY = (worldX: number) => pad + ((worldX + halfW) / REGULATION_PITCH.width) * pitchH;

    ctx.clearRect(0, 0, w, h);

    // Translucent dark-emerald pitch surface
    ctx.fillStyle = 'rgba(16, 46, 30, 0.52)';
    ctx.fillRect(0, 0, w, h);

    // Subtle alternating grass bands
    const stripeCount = 6;
    const stripeW = pitchW / stripeCount;
    for (let i = 0; i < stripeCount; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 255, 255, 0.04)' : 'rgba(0, 0, 0, 0.05)';
      ctx.fillRect(pad + i * stripeW, pad, stripeW, pitchH);
    }

    // Crisp white pitch outline & markings
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.lineWidth = 1;
    ctx.strokeRect(pad, pad, pitchW, pitchH);

    const midX = pad + pitchW * 0.5;
    const midY = pad + pitchH * 0.5;
    ctx.beginPath();
    ctx.moveTo(midX, pad);
    ctx.lineTo(midX, pad + pitchH);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(midX, midY, (CENTER_CIRCLE_RADIUS / REGULATION_PITCH.width) * pitchH, 0, Math.PI * 2);
    ctx.stroke();

    const penBoxW = (PENALTY_BOX_DEPTH / REGULATION_PITCH.length) * pitchW;
    const penBoxH = ((PENALTY_BOX_HALF_W * 2) / REGULATION_PITCH.width) * pitchH;
    const penBoxY = midY - penBoxH * 0.5;
    ctx.strokeRect(pad, penBoxY, penBoxW, penBoxH);
    ctx.strokeRect(pad + pitchW - penBoxW, penBoxY, penBoxW, penBoxH);

    const sixW = (SIX_YARD_DEPTH / REGULATION_PITCH.length) * pitchW;
    const sixH = ((SIX_YARD_HALF_W * 2) / REGULATION_PITCH.width) * pitchH;
    const sixY = midY - sixH * 0.5;
    ctx.strokeRect(pad, sixY, sixW, sixH);
    ctx.strokeRect(pad + pitchW - sixW, sixY, sixW, sixH);

    // Players: Home = circles, Away = triangles
    for (const p of snapshot.players) {
      const px = toX(p.z);
      const py = toY(p.x);

      if (p.isControlled) {
        ctx.beginPath();
        ctx.arc(px, py, 5.2, 0, Math.PI * 2);
        ctx.strokeStyle = '#34d399';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }

      if (p.team === 'home') {
        const radius = p.isControlled ? 3.1 : 2.5;
        ctx.beginPath();
        ctx.arc(px, py, radius, 0, Math.PI * 2);
        ctx.fillStyle = p.isGK ? '#a3e635' : homeHex;
        ctx.fill();
        ctx.strokeStyle = 'rgba(7, 16, 25, 0.85)';
        ctx.lineWidth = 0.85;
        ctx.stroke();
      } else {
        const r = 3.2;
        ctx.beginPath();
        ctx.moveTo(px, py - r);
        ctx.lineTo(px + r * 0.92, py + r * 0.78);
        ctx.lineTo(px - r * 0.92, py + r * 0.78);
        ctx.closePath();
        ctx.fillStyle = p.isGK ? '#fbbf24' : awayHex;
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
        ctx.lineWidth = 0.75;
        ctx.stroke();
      }
    }

    // Ball
    const bx = toX(snapshot.ballZ);
    const by = toY(snapshot.ballX);

    ctx.beginPath();
    ctx.arc(bx, by, 4.2, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(bx, by, 2.2, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 0.7;
    ctx.stroke();
  }
}
