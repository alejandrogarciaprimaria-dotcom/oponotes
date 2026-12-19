// Figuras geométricas y enderezado automático de trazos hechos a mano.
// Las figuras se guardan como trazos (Stroke) con `shape` y presión constante:
// así el borrador, el lazo, deshacer y el PDF funcionan igual que con la escritura.

import type { ShapeKind } from '../data/types';

type Pt = [number, number];

/** Puntos (x, y) de una figura dentro de la caja (x0,y0)-(x1,y1). Las cerradas repiten el primer punto. */
export function shapePoints(kind: ShapeKind, x0: number, y0: number, x1: number, y1: number): Pt[] {
  const l = Math.min(x0, x1), r = Math.max(x0, x1), t = Math.min(y0, y1), b = Math.max(y0, y1);
  const w = r - l, h = b - t, cx = (l + r) / 2, cy = (t + b) / 2;
  const close = (p: Pt[]) => [...p, p[0]];
  const ellipse = (rx: number, ry: number): Pt[] => {
    const n = 72;
    return close(Array.from({ length: n }, (_, i) => [cx + rx * Math.cos((i / n) * 2 * Math.PI), cy + ry * Math.sin((i / n) * 2 * Math.PI)] as Pt));
  };
  const regular = (n: number, rot = -Math.PI / 2): Pt[] =>
    close(Array.from({ length: n }, (_, i) => [cx + (w / 2) * Math.cos(rot + (i / n) * 2 * Math.PI), cy + (h / 2) * Math.sin(rot + (i / n) * 2 * Math.PI)] as Pt));
  const head = (ax: number, ay: number, bx: number, by: number): Pt[] => {
    const ang = Math.atan2(by - ay, bx - ax);
    const len = Math.min(8, Math.max(3, Math.hypot(bx - ax, by - ay) * 0.25));
    return [
      [bx - len * Math.cos(ang - 0.45), by - len * Math.sin(ang - 0.45)],
      [bx, by],
      [bx - len * Math.cos(ang + 0.45), by - len * Math.sin(ang + 0.45)],
    ];
  };
  switch (kind) {
    case 'line':
      return [[x0, y0], [x1, y1]];
    case 'arrow':
      return [[x0, y0], [x1, y1], ...head(x0, y0, x1, y1).slice(0, 1), [x1, y1], head(x0, y0, x1, y1)[2]];
    case 'arrow2': {
      const h1 = head(x1, y1, x0, y0), h2 = head(x0, y0, x1, y1);
      return [h1[0], [x0, y0], h1[2], [x0, y0], [x1, y1], h2[0], [x1, y1], h2[2]];
    }
    case 'rect':
      return close([[l, t], [r, t], [r, b], [l, b]]);
    case 'roundrect': {
      const rad = Math.min(w, h) * 0.18;
      const pts: Pt[] = [];
      const corner = (ccx: number, ccy: number, a0: number) => {
        for (let i = 0; i <= 8; i++) {
          const a = a0 + (i / 8) * (Math.PI / 2);
          pts.push([ccx + rad * Math.cos(a), ccy + rad * Math.sin(a)]);
        }
      };
      corner(r - rad, t + rad, -Math.PI / 2);
      corner(r - rad, b - rad, 0);
      corner(l + rad, b - rad, Math.PI / 2);
      corner(l + rad, t + rad, Math.PI);
      return close(pts);
    }
    case 'circle': {
      const rr = Math.min(w, h) / 2;
      return ellipse(rr, rr);
    }
    case 'ellipse':
      return ellipse(w / 2, h / 2);
    case 'triangle':
      return close([[cx, t], [r, b], [l, b]]);
    case 'rtriangle':
      return close([[l, t], [l, b], [r, b]]);
    case 'diamond':
      return close([[cx, t], [r, cy], [cx, b], [l, cy]]);
    case 'pentagon':
      return regular(5);
    case 'hexagon':
      return regular(6, 0);
    case 'star': {
      const pts: Pt[] = [];
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const k = i % 2 ? 0.42 : 1;
        pts.push([cx + (w / 2) * k * Math.cos(a), cy + (h / 2) * k * Math.sin(a)]);
      }
      return close(pts);
    }
    default:
      return [[x0, y0], [x1, y1]];
  }
}

export const CLOSED_SHAPES = new Set<ShapeKind>(['rect', 'roundrect', 'circle', 'ellipse', 'triangle', 'rtriangle', 'diamond', 'pentagon', 'hexagon', 'star', 'poly']);

/** Convierte puntos (x, y) en el formato de los trazos: [x, y, presión, ...]. */
export function toStrokePts(p: Pt[]): number[] {
  const out: number[] = [];
  for (const [x, y] of p) out.push(Math.round(x * 100) / 100, Math.round(y * 100) / 100, 1);
  return out;
}

// ---------- Enderezado: reconoce línea, flecha, rectángulo, triángulo, polígono y elipse ----------

function rdp(points: Pt[], eps: number): Pt[] {
  if (points.length < 3) return points;
  const [a, b] = [points[0], points[points.length - 1]];
  let maxD = 0, idx = 0;
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  for (let i = 1; i < points.length - 1; i++) {
    // Si el tramo es cerrado (empieza y acaba en el mismo punto), se mide la distancia al punto.
    const d = len < 1e-6
      ? Math.hypot(points[i][0] - a[0], points[i][1] - a[1])
      : Math.abs(dy * points[i][0] - dx * points[i][1] + b[0] * a[1] - b[1] * a[0]) / len;
    if (d > maxD) {
      maxD = d;
      idx = i;
    }
  }
  if (maxD <= eps) return [a, b];
  return [...rdp(points.slice(0, idx + 1), eps).slice(0, -1), ...rdp(points.slice(idx), eps)];
}

export interface Recognized {
  kind: ShapeKind;
  points: Pt[];
}

/** Intenta reconocer una figura dibujada a mano. Devuelve null si no se parece a ninguna. */
export function recognizeShape(flat: number[]): Recognized | null {
  const pts: Pt[] = [];
  for (let i = 0; i < flat.length; i += 3) pts.push([flat[i], flat[i + 1]]);
  if (pts.length < 4) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, length = 0;
  pts.forEach(([x, y], i) => {
    minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
    if (i) length += Math.hypot(x - pts[i - 1][0], y - pts[i - 1][1]);
  });
  const diag = Math.hypot(maxX - minX, maxY - minY);
  if (diag < 4) return null;
  const first = pts[0], last = pts[pts.length - 1];
  const gap = Math.hypot(last[0] - first[0], last[1] - first[1]);
  const closed = gap < Math.max(4, diag * 0.22);

  if (!closed) {
    const straight = gap / length;
    if (straight > 0.93) return { kind: 'line', points: snapLine(first, last) };
    // Flecha hecha de un trazo: línea + punta (vuelve atrás al final).
    const simp = rdp(pts, diag * 0.06);
    if (simp.length >= 4 && simp.length <= 5) {
      const tip = simp[1];
      const start = simp[0];
      const shaft = Math.hypot(tip[0] - start[0], tip[1] - start[1]);
      if (shaft > diag * 0.6) {
        const s = shapePoints('arrow', start[0], start[1], tip[0], tip[1]);
        return { kind: 'arrow', points: s };
      }
    }
    return null;
  }

  // Cerrada: ¿elipse o polígono?
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2, rx = (maxX - minX) / 2, ry = (maxY - minY) / 2;
  let err = 0;
  for (const [x, y] of pts) err += Math.abs(Math.hypot((x - cx) / (rx || 1), (y - cy) / (ry || 1)) - 1);
  err /= pts.length;
  const simp = rdp(pts.concat([first]), diag * 0.09);
  const corners = simp.length - 1; // la última repite la primera
  if (err < 0.09 && corners > 4) {
    const circleish = Math.abs(rx - ry) / Math.max(rx, ry) < 0.18;
    if (circleish) {
      const rr = (rx + ry) / 2;
      return { kind: 'circle', points: shapePoints('circle', cx - rr, cy - rr, cx + rr, cy + rr) };
    }
    return { kind: 'ellipse', points: shapePoints('ellipse', minX, minY, maxX, maxY) };
  }
  const poly = simp.slice(0, -1);
  if (poly.length === 3) return { kind: 'triangle', points: [...poly, poly[0]] };
  if (poly.length === 4) {
    // ¿Rectángulo alineado con la página?
    const axis = poly.every((p, i) => {
      const q = poly[(i + 1) % 4];
      const a = Math.abs(Math.atan2(q[1] - p[1], q[0] - p[0])) % (Math.PI / 2);
      return a < 0.2 || a > Math.PI / 2 - 0.2;
    });
    if (axis) return { kind: 'rect', points: shapePoints('rect', minX, minY, maxX, maxY) };
    return { kind: 'poly', points: [...poly, poly[0]] };
  }
  if (poly.length >= 5 && poly.length <= 8) return { kind: 'poly', points: [...poly, poly[0]] };
  if (err < 0.16) return { kind: 'ellipse', points: shapePoints('ellipse', minX, minY, maxX, maxY) };
  return null;
}

/** Endereza una línea casi horizontal, vertical o a 45°. */
function snapLine(a: Pt, b: Pt): Pt[] {
  const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const step = Math.PI / 4;
  const snapped = Math.round(ang / step) * step;
  if (Math.abs(snapped - ang) < 0.08) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [a, [a[0] + len * Math.cos(snapped), a[1] + len * Math.sin(snapped)]];
  }
  return [a, b];
}

/** ¿Es un garabato para tachar? (muchas idas y vueltas rápidas en poco espacio) */
export function isScribble(flat: number[]): boolean {
  const n = flat.length / 3;
  if (n < 12) return false;
  let length = 0, minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  let reversals = 0, lastDir = 0;
  for (let i = 0; i < n; i++) {
    const x = flat[i * 3], y = flat[i * 3 + 1];
    minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
    if (i) length += Math.hypot(x - flat[i * 3 - 3], y - flat[i * 3 - 2]);
  }
  const w = maxX - minX, h = maxY - minY;
  const horizontal = w >= h;
  for (let i = 1; i < n; i++) {
    const d = horizontal ? flat[i * 3] - flat[i * 3 - 3] : flat[i * 3 + 1] - flat[i * 3 - 2];
    if (Math.abs(d) < 0.3) continue;
    const dir = Math.sign(d);
    if (lastDir && dir !== lastDir) reversals++;
    lastDir = dir;
  }
  const span = Math.max(w, h);
  return reversals >= 4 && length > span * 3.2 && span > 3;
}
