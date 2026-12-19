// Fondo de las caras importadas de un PDF: se dibuja con pdf.js (se carga solo si hace falta).

import { getAsset } from '../data/repo';

type PdfJs = typeof import('pdfjs-dist');
let pdfjsP: Promise<PdfJs> | null = null;

export function loadPdfJs(): Promise<PdfJs> {
  if (!pdfjsP) {
    pdfjsP = (async () => {
      const lib = await import('pdfjs-dist');
      const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
      lib.GlobalWorkerOptions.workerSrc = worker;
      return lib;
    })();
  }
  return pdfjsP;
}

const docs = new Map<string, Promise<any>>();

export function openPdf(assetId: string): Promise<any> {
  let p = docs.get(assetId);
  if (!p) {
    p = (async () => {
      const a = await getAsset(assetId);
      if (!a) throw new Error('Falta el PDF');
      const lib = await loadPdfJs();
      const data = new Uint8Array(await a.blob.arrayBuffer());
      return lib.getDocument({ data }).promise;
    })();
    docs.set(assetId, p);
  }
  return p;
}

/** Abre un PDF desde sus bytes (al importarlo) y devuelve el tamaño de cada página en mm. */
export async function pdfPageSizes(bytes: Uint8Array): Promise<{ w: number; h: number }[]> {
  const lib = await loadPdfJs();
  const task = lib.getDocument({ data: bytes.slice() });
  const doc = await task.promise;
  const out: { w: number; h: number }[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const pg = await doc.getPage(i);
    const vp = pg.getViewport({ scale: 1 });
    out.push({ w: (vp.width * 25.4) / 72, h: (vp.height * 25.4) / 72 });
  }
  await task.destroy();
  return out;
}

// ---------- Imágenes de páginas ya dibujadas ----------

interface Rendered {
  canvas: HTMLCanvasElement | null;
  width: number; // ancho en píxeles con el que se dibujó
  pending: number; // ancho que se está dibujando ahora
}
const rendered = new Map<string, Rendered>();
const MAX_CACHE = 24;
const listeners = new Set<() => void>();

export function onPdfReady(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * Devuelve la imagen de la página si ya existe (aunque sea a otra resolución) y pide
 * una nueva si la que hay se queda corta. Cuando está lista, avisa a los oyentes.
 */
export function getPdfPage(assetId: string, index: number, widthPx: number): HTMLCanvasElement | null {
  const key = `${assetId}#${index}`;
  let r = rendered.get(key);
  const want = Math.min(4096, Math.ceil(widthPx / 256) * 256);
  if (!r) {
    r = { canvas: null, width: 0, pending: 0 };
    rendered.set(key, r);
    if (rendered.size > MAX_CACHE) {
      const oldest = rendered.keys().next().value!;
      const o = rendered.get(oldest)!;
      if (o.canvas) o.canvas.width = 0;
      rendered.delete(oldest);
    }
  }
  if (r.width < want * 0.8 && r.pending < want) {
    r.pending = want;
    const rr = r;
    void renderPdfPage(assetId, index, want).then((c) => {
      if (rr.pending !== want) return;
      if (rr.canvas) rr.canvas.width = 0;
      rr.canvas = c;
      rr.width = want;
      rr.pending = 0;
      listeners.forEach((fn) => fn());
    }).catch(() => (rr.pending = 0));
  }
  return r.canvas;
}

export async function renderPdfPage(assetId: string, index: number, widthPx: number): Promise<HTMLCanvasElement> {
  const doc = await openPdf(assetId);
  const pg = await doc.getPage(index + 1);
  const vp1 = pg.getViewport({ scale: 1 });
  const vp = pg.getViewport({ scale: widthPx / vp1.width });
  const c = document.createElement('canvas');
  c.width = Math.round(vp.width);
  c.height = Math.round(vp.height);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  await pg.render({ canvasContext: ctx, canvas: c, viewport: vp }).promise;
  return c;
}

/** Bytes del PDF original (para exportar con las anotaciones encima, en vectorial). */
export async function pdfBytes(assetId: string): Promise<Uint8Array | null> {
  const a = await getAsset(assetId);
  return a ? new Uint8Array(await a.blob.arrayBuffer()) : null;
}
