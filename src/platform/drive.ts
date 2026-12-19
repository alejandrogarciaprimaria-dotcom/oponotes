// Copia en Google Drive y sincronización entre dispositivos.
// Se guarda un único archivo «Oponotes-biblioteca.oponotes» en la carpeta «Oponotes» de tu Drive.
// Sincronizar = bajar la copia de Drive, mezclarla con lo que hay en la tablet (de cada
// cuaderno se queda la versión más reciente) y volver a subirla.
// Permiso pedido: drive.file (Oponotes solo ve los archivos que crea él mismo).

import { Capacitor } from '@capacitor/core';
import { buildBackupBlob, importBackup, type ImportResult } from '../data/backup';
import * as repo from '../data/repo';
import { OpoNative } from './ink';

const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const FILE_NAME = 'Oponotes-biblioteca.oponotes';
const FOLDER = 'Oponotes';

let webToken: { token: string; exp: number } | null = null;

/** Versión web: Google Identity Services, con el «ID de cliente web» que pone el usuario. */
async function webTokenFor(clientId: string, interactive: boolean): Promise<string> {
  if (webToken && webToken.exp > Date.now() + 60_000) return webToken.token;
  if (!interactive) throw new Error('needs-consent');
  await new Promise<void>((res, rej) => {
    if ((window as any).google?.accounts?.oauth2) return res();
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.onload = () => res();
    s.onerror = () => rej(new Error('No se pudo cargar el inicio de sesión de Google (¿sin internet?)'));
    document.head.append(s);
  });
  return new Promise((res, rej) => {
    const client = (window as any).google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: 'https://www.googleapis.com/auth/drive.file',
      callback: (r: any) => {
        if (r.error || !r.access_token) return rej(new Error(r.error_description || r.error || 'Permiso denegado'));
        webToken = { token: r.access_token, exp: Date.now() + (r.expires_in ?? 3600) * 1000 };
        res(r.access_token);
      },
      error_callback: (e: any) => rej(new Error(e?.message || 'Inicio de sesión cancelado')),
    });
    client.requestAccessToken();
  });
}

export async function driveToken(interactive: boolean): Promise<string> {
  if (Capacitor.isNativePlatform()) {
    try {
      return (await OpoNative.driveToken({ interactive })).token;
    } catch (e) {
      const m = (e as Error).message || '';
      if (/needs-consent/.test(m)) throw new Error('needs-consent');
      if (/cancel/i.test(m)) throw new Error('Has cancelado el permiso de Google Drive');
      throw new Error('Google no ha dado permiso (' + m + '). Revisa la configuración de Drive en el README.');
    }
  }
  const s = await repo.getSettings();
  if (!s.drive.clientId) throw new Error('Para usar Drive en la versión web hace falta un «ID de cliente». En el APK no hace falta.');
  return webTokenFor(s.drive.clientId, interactive);
}

async function api(token: string, url: string, init: RequestInit = {}): Promise<Response> {
  const r = await fetch(url, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(`Drive respondió ${r.status}: ${(await r.text()).slice(0, 160)}`);
  return r;
}

async function findOne(token: string, q: string): Promise<{ id: string; modifiedTime: string } | null> {
  const r = await api(token, `${API}/files?spaces=drive&fields=files(id,modifiedTime)&q=${encodeURIComponent(q + ' and trashed=false')}`);
  const j = await r.json();
  return j.files?.[0] ?? null;
}

async function ensureFolder(token: string): Promise<string> {
  const f = await findOne(token, `name='${FOLDER}' and mimeType='application/vnd.google-apps.folder'`);
  if (f) return f.id;
  const r = await api(token, `${API}/files?fields=id`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: FOLDER, mimeType: 'application/vnd.google-apps.folder' }),
  });
  return (await r.json()).id;
}

async function upload(token: string, blob: Blob, folderId: string, fileId: string | null): Promise<string> {
  const meta = fileId ? {} : { name: FILE_NAME, parents: [folderId] };
  const start = await api(token, `${UPLOAD}/files${fileId ? '/' + fileId : ''}?uploadType=resumable&fields=id`, {
    method: fileId ? 'PATCH' : 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': 'application/zip' },
    body: JSON.stringify(meta),
  });
  const loc = start.headers.get('Location');
  if (!loc) throw new Error('Drive no aceptó la subida');
  const r = await fetch(loc, { method: 'PUT', headers: { 'Content-Type': 'application/zip' }, body: blob });
  if (!r.ok) throw new Error(`La subida falló (${r.status})`);
  return (await r.json()).id;
}

export interface SyncResult {
  imported: ImportResult | null;
  uploadedBytes: number;
}

/** Sincroniza con Drive. interactive=false: no muestra ventanas (sincronización automática). */
export async function syncDrive(interactive = true): Promise<SyncResult> {
  const token = await driveToken(interactive);
  const folderId = await ensureFolder(token);
  const existing = await findOne(token, `name='${FILE_NAME}' and '${folderId}' in parents`);
  let imported: ImportResult | null = null;
  if (existing) {
    const r = await api(token, `${API}/files/${existing.id}?alt=media`);
    imported = await importBackup(await r.blob(), { mode: 'merge', restoreSettings: false });
  }
  const { blob } = await buildBackupBlob();
  const id = await upload(token, blob, folderId, existing?.id ?? null);
  const s = await repo.getSettings();
  s.drive = { ...s.drive, enabled: true, lastSyncAt: Date.now(), fileId: id, folderId };
  s.lastBackupAt = Date.now();
  await repo.saveSettings(s);
  return { imported, uploadedBytes: blob.size };
}

let autoRunning = false;
/** Sincronización automática y silenciosa (si está activada y hace más de 20 minutos). */
export async function autoSync(onDone?: (r: SyncResult) => void) {
  const s = await repo.getSettings();
  if (!s.drive.enabled || autoRunning || !navigator.onLine) return;
  if (Date.now() - s.drive.lastSyncAt < 20 * 60_000) return;
  autoRunning = true;
  try {
    onDone?.(await syncDrive(false));
  } catch {
    /* sin conexión o sin permiso: se intentará más tarde */
  } finally {
    autoRunning = false;
  }
}
