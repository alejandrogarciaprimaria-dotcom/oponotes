// Geometría de trazos (todo en mm). El mismo contorno se usa en pantalla y en el PDF,
// así lo impreso es idéntico a lo que ves.

import type { Stroke, ToolKind } from '../data/types';

const NIB = (40 * Math.PI) / 180; // ángulo del plumín de la estilográfica

/**
 * Grosor real en un punto según la pluma, la presión y (en la estilográfica) la dirección.
 * sens = sensibilidad a la presión (0 = grosor fijo, 1 = máxima).
 */
export function widthAt(base: number, pressure: number, tool: ToolKind = 'ballpoint', sens = 0.75, angle = NIB + Math.PI / 2): number {
  if (tool === 'marker' || tool === 'highlighter') sens = 0;
  const p = Math.min(1, Math.max(0, pressure || 0.5));
  let w = base * (1 - sens + sens * (0.3 + 1.0 * p));
  if (tool === 'fountain') w *= 0.3 + 0.7 * Math.abs(Math.sin(angle - NIB));
  return w;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Contorno relleno de un trazo como "path" SVG (en mm).
 * Lado izquierdo hacia delante + remate redondo + lado derecho hacia atrás + remate.
 */
export function strokeOutline(pts: number[], base: number, tool: ToolKind = 'ballpoint', sens = 0.75): string {
  const n = pts.length / 3;
  if (n === 0) return '';
  const xs: number[] = [];
  const ys: number[] = [];
  const ps: number[] = [];
  for (let i = 0; i < n; i++) {
    const x = pts[i * 3];
    const y = pts[i * 3 + 1];
    const k = xs.length;
    if (k && Math.hypot(x - xs[k - 1], y - ys[k - 1]) < 0.04) {
      ps[k - 1] = Math.max(ps[k - 1], pts[i * 3 + 2]);
      continue;
    }
    xs.push(x);
    ys.push(y);
    ps.push(pts[i * 3 + 2]);
  }
  const m = xs.length;
  if (m === 1) return circlePath(xs[0], ys[0], widthAt(base, ps[0], tool, sens) / 2);
  const ws: number[] = [];
  for (let i = 0; i < m; i++) {
    const a = Math.max(0, i - 1), b = Math.min(m - 1, i + 1);
    ws.push(widthAt(base, ps[i], tool, sens, Math.atan2(ys[b] - ys[a], xs[b] - xs[a])) / 2);
  }

  const left: number[] = [];
  const right: number[] = [];
  const nx: number[] = [];
  const ny: number[] = [];
  for (let i = 0; i < m; i++) {
    const a = Math.max(0, i - 1);
    const b = Math.min(m - 1, i + 1);
    let dx = xs[b] - xs[a];
    let dy = ys[b] - ys[a];
    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;
    nx.push(-dy);
    ny.push(dx);
    left.push(xs[i] - dy * ws[i], ys[i] + dx * ws[i]);
    right.push(xs[i] + dy * ws[i], ys[i] - dx * ws[i]);
  }

  const out: string[] = [`M${r2(left[0])} ${r2(left[1])}`];
  for (let i = 1; i < m; i++) out.push(`L${r2(left[i * 2])} ${r2(left[i * 2 + 1])}`);
  cap(out, xs[m - 1], ys[m - 1], ws[m - 1], Math.atan2(ny[m - 1], nx[m - 1]));
  for (let i = m - 1; i >= 0; i--) out.push(`L${r2(right[i * 2])} ${r2(right[i * 2 + 1])}`);
  cap(out, xs[0], ys[0], ws[0], Math.atan2(-ny[0], -nx[0]));
  out.push('Z');
  return out.join('');
}

function cap(out: string[], cx: number, cy: number, r: number, from: number) {
  const steps = 6;
  for (let k = 1; k < steps; k++) {
    const t = from - (Math.PI * k) / steps;
    out.push(`L${r2(cx + Math.cos(t) * r)} ${r2(cy + Math.sin(t) * r)}`);
  }
}

function circlePath(cx: number, cy: number, r: number): string {
  const out: string[] = [];
  const steps = 10;
  for (let k = 0; k < steps; k++) {
    const t = -(Math.PI * 2 * k) / steps;
    out.push(`${k ? 'L' : 'M'}${r2(cx + Math.cos(t) * r)} ${r2(cy + Math.sin(t) * r)}`);
  }
  out.push('Z');
  return out.join('');
}

/** Caja que envuelve un trazo (mm). */
export function bbox(s: Stroke): [number, number, number, number] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < s.pts.length; i += 3) {
    const x = s.pts[i], y = s.pts[i + 1];
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }
  const m = s.width;
  return [x0 - m, y0 - m, x1 + m, y1 + m];
}

function distToSeg(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** ¿El círculo (x, y, radio) toca el trazo? */
export function hitsStroke(s: Stroke, x: number, y: number, radius: number): boolean {
  const [x0, y0, x1, y1] = bbox(s);
  if (x < x0 - radius || x > x1 + radius || y < y0 - radius || y > y1 + radius) return false;
  const p = s.pts;
  const reach = radius + s.width / 2;
  if (p.length === 3) return Math.hypot(p[0] - x, p[1] - y) <= reach;
  for (let i = 0; i + 5 < p.length; i += 3) {
    if (distToSeg(x, y, p[i], p[i + 1], p[i + 3], p[i + 4]) <= reach) return true;
  }
  return false;
}

/** Rellena huecos para que no haya dos puntos a más de `step` mm. */
export function resample(pts: number[], step: number): number[] {
  if (pts.length <= 3) return pts.slice();
  const out = [pts[0], pts[1], pts[2]];
  for (let i = 3; i < pts.length; i += 3) {
    const ax = pts[i - 3], ay = pts[i - 2], ap = pts[i - 1];
    const bx = pts[i], by = pts[i + 1], bp = pts[i + 2];
    const d = Math.hypot(bx - ax, by - ay);
    const k = Math.ceil(d / step);
    for (let j = 1; j <= k; j++) {
      const t = j / k;
      out.push(ax + (bx - ax) * t, ay + (by - ay) * t, ap + (bp - ap) * t);
    }
  }
  return out;
}

/**
 * Borrado parcial: quita los puntos dentro del círculo y devuelve los trozos que quedan.
 * Devuelve null si el trazo no se toca.
 */
export function eraseFromStroke(
  s: Stroke,
  x: number,
  y: number,
  radius: number,
  newId: () => string,
): Stroke[] | null {
  if (!hitsStroke(s, x, y, radius)) return null;
  const pts = resample(s.pts, 0.3);
  // (el resto del trazo conserva pluma, color y grosor)
  const reach = radius + s.width / 2;
  const pieces: number[][] = [];
  let cur: number[] = [];
  for (let i = 0; i < pts.length; i += 3) {
    if (Math.hypot(pts[i] - x, pts[i + 1] - y) <= reach) {
      if (cur.length) pieces.push(cur);
      cur = [];
    } else {
      cur.push(r2(pts[i]), r2(pts[i + 1]), Math.round(pts[i + 2] * 1000) / 1000);
    }
  }
  if (cur.length) pieces.push(cur);
  return pieces
    .filter((p) => p.length >= 6)
    .map((p) => ({ ...s, id: newId(), pts: p }));
}
