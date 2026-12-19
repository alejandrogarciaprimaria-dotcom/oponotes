// Carga (y guarda en memoria) las imágenes y pegatinas que se dibujan en las caras.
// Cuando una imagen termina de cargarse, avisa para que la cara se vuelva a dibujar.

import { getAsset } from '../data/repo';
import { stickerById } from './stickers';

type Entry = { img: HTMLImageElement | ImageBitmap | null; promise: Promise<HTMLImageElement | ImageBitmap | null> };
const cache = new Map<string, Entry>();
const listeners = new Set<(id: string) => void>();

export function onAssetReady(fn: (id: string) => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('No se pudo cargar la imagen'));
    img.src = src;
  });
}

/** Devuelve la imagen si ya está lista; si no, empieza a cargarla y devuelve null. */
export function getImage(id: string): HTMLImageElement | ImageBitmap | null {
  return ensure(id).img;
}

/** Espera a que la imagen esté lista (para exportar). */
export function loadAssetImage(id: string): Promise<HTMLImageElement | ImageBitmap | null> {
  return ensure(id).promise;
}

function ensure(id: string): Entry {
  let e = cache.get(id);
  if (e) return e;
  const entry: Entry = { img: null, promise: Promise.resolve(null) };
  entry.promise = (async () => {
    try {
      let img: HTMLImageElement;
      if (id.startsWith('sticker:')) {
        const st = stickerById(id.slice(8));
        if (!st) return null;
        img = await loadImage('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(st.svg));
      } else {
        const a = await getAsset(id);
        if (!a) return null;
        const url = URL.createObjectURL(a.blob);
        img = await loadImage(url);
      }
      entry.img = img;
      listeners.forEach((fn) => fn(id));
      return img;
    } catch {
      return null;
    }
  })();
  cache.set(id, entry);
  return entry;
}

/** Datos PNG de una imagen o pegatina (para meterla en el PDF). */
export async function assetPngBytes(id: string, maxPx = 1600): Promise<{ bytes: Uint8Array; kind: 'png' | 'jpg' } | null> {
  if (!id.startsWith('sticker:')) {
    const a = await getAsset(id);
    if (!a) return null;
    if (a.mime === 'image/png' || a.mime === 'image/jpeg') {
      return { bytes: new Uint8Array(await a.blob.arrayBuffer()), kind: a.mime === 'image/png' ? 'png' : 'jpg' };
    }
  }
  const img = await loadAssetImage(id);
  if (!img) return null;
  const w0 = 'naturalWidth' in img ? img.naturalWidth : img.width;
  const h0 = 'naturalHeight' in img ? img.naturalHeight : img.height;
  const k = Math.min(1, maxPx / Math.max(w0, h0));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w0 * k));
  c.height = Math.max(1, Math.round(h0 * k));
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), 'image/png'));
  return { bytes: new Uint8Array(await blob.arrayBuffer()), kind: 'png' };
}
