// Guardar y abrir archivos. En la web se descarga el archivo;
// en el APK (Capacitor) se guarda y se abre el menú "Compartir" de Android
// (desde ahí puedes guardarlo en Archivos, Drive, imprimir, etc.).

import { Capacitor } from '@capacitor/core';

export const isNative = () => Capacitor.isNativePlatform();

/**
 * Nombre de archivo seguro: sin tildes ni símbolos (algunos navegadores descartan
 * el nombre si los lleva). «Tema 5 · Evaluación» -> «Tema 5 - Evaluacion».
 */
export function safeFileName(s: string, max = 80): string {
  return (
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z0-9 _-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^[-\s]+|[-\s]+$/g, '')
      .slice(0, max) || 'cuaderno'
  );
}

export async function saveFile(blob: Blob, filename: string): Promise<void> {
  if (isNative()) {
    const { Filesystem, Directory } = await import('@capacitor/filesystem');
    const { Share } = await import('@capacitor/share');
    const data = await blobToBase64(blob);
    const res = await Filesystem.writeFile({ path: filename, data, directory: Directory.Cache });
    await Share.share({ title: filename, files: [res.uri], dialogTitle: 'Guardar o compartir' });
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function pickFile(accept: string): Promise<File | null> {
  return (await pickFiles(accept, false))[0] ?? null;
}

export function pickFiles(accept: string, multiple = true): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.style.display = 'none';
    document.body.appendChild(input);
    let settled = false;
    input.onchange = () => {
      settled = true;
      resolve(Array.from(input.files ?? []));
      input.remove();
    };
    // Si el usuario cierra el selector sin elegir nada.
    window.addEventListener(
      'focus',
      () =>
        setTimeout(() => {
          if (!settled) {
            resolve([]);
            input.remove();
          }
        }, 1500),
      { once: true },
    );
    input.click();
  });
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

/** Pide al sistema que no borre nuestros datos aunque falte espacio. */
export async function requestPersistence(): Promise<boolean> {
  try {
    if (navigator.storage?.persisted && (await navigator.storage.persisted())) return true;
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}
