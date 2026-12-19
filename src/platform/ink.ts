// Reconocimiento de escritura a mano y Google Drive: solo en el APK (plugin nativo
// «OpoNative», escrito en Java y añadido al proyecto Android por el workflow).
// En la web no hay un reconocedor gratuito y sin conexión, así que se informa.

import { Capacitor, registerPlugin } from '@capacitor/core';
import type { Stroke } from '../data/types';

interface OpoNativePlugin {
  recognize(o: { lang: string; strokes: { x: number[]; y: number[]; t: number[] }[] }): Promise<{ text: string; candidates?: string[] }>;
  downloadModel(o: { lang: string }): Promise<{ ok: boolean }>;
  driveToken(o: { interactive: boolean }): Promise<{ token: string }>;
  driveSignOut(): Promise<void>;
}

export const OpoNative = registerPlugin<OpoNativePlugin>('OpoNative');

export const inkAvailable = () => Capacitor.isNativePlatform();

/** Convierte trazos en texto (devuelve '' si no se reconoce nada). */
export async function recognizeStrokes(strokes: Stroke[], lang = 'es'): Promise<string> {
  if (!inkAvailable()) throw new Error('La conversión a texto solo funciona en la app instalada (APK).');
  const sorted = [...strokes].sort((a, b) => a.t0 - b.t0);
  const data = sorted.map((s) => {
    const n = s.pts.length / 3;
    const x: number[] = [], y: number[] = [], t: number[] = [];
    const dt = n > 1 ? Math.max(1, (s.t1 - s.t0) / (n - 1)) : 1;
    for (let i = 0; i < n; i++) {
      // El reconocedor trabaja mejor con píxeles: 1 mm ≈ 10 unidades.
      x.push(s.pts[i * 3] * 10);
      y.push(s.pts[i * 3 + 1] * 10);
      t.push(Math.round(s.t0 + i * dt));
    }
    return { x, y, t };
  });
  try {
    const r = await OpoNative.recognize({ lang, strokes: data });
    return r.text ?? '';
  } catch (e) {
    const m = (e as Error).message || '';
    if (/model/i.test(m)) throw new Error('Falta descargar el idioma del reconocedor. Ve a Ajustes › Escritura a texto y pulsa «Descargar».');
    throw new Error('No se pudo reconocer: ' + m);
  }
}

/** Agrupa los trazos en renglones (por la altura) para reconocer cara por cara. */
export function linesOf(strokes: Stroke[], lineMm = 8): Stroke[][] {
  const rows = new Map<number, Stroke[]>();
  for (const s of strokes) {
    if (s.shape || s.tool === 'highlighter') continue;
    let sy = 0;
    const n = s.pts.length / 3;
    for (let i = 0; i < n; i++) sy += s.pts[i * 3 + 1];
    const r = Math.round(sy / n / lineMm);
    if (!rows.has(r)) rows.set(r, []);
    rows.get(r)!.push(s);
  }
  return [...rows.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
}
