// Operaciones de alto nivel sobre cuadernos, páginas y ajustes.
// La interfaz usa SOLO estas funciones, nunca IndexedDB directamente.

import * as db from './db';
import { migrateFolder, migrateNotebook, migratePage, migrateSettings, needsMigration } from './migrations';
import {
  DEFAULT_SETTINGS,
  PAPER_SIZES,
  SCHEMA_VERSION,
  uid,
  type AppSettings,
  type Folder,
  type Notebook,
  type Orientation,
  type Page,
  type PaperSizeId,
  type TemplateId,
} from './types';

// ---------- Ajustes ----------

let settingsCache: AppSettings | null = null;

export async function getSettings(): Promise<AppSettings> {
  if (settingsCache) return settingsCache;
  const raw = await db.get<any>('settings', 'app');
  if (!raw) {
    settingsCache = structuredClone(DEFAULT_SETTINGS);
  } else {
    settingsCache = migrateSettings(raw);
    if (needsMigration(raw)) await db.write({ put: [['settings', settingsCache]] });
  }
  return settingsCache;
}

export async function saveSettings(s: AppSettings): Promise<void> {
  settingsCache = s;
  await db.write({ put: [['settings', s]] });
}

export function _resetCacheForTests() {
  settingsCache = null;
}

// ---------- Cuadernos ----------

async function loadNotebook(raw: any): Promise<Notebook> {
  const nb = migrateNotebook(raw);
  if (needsMigration(raw)) await db.write({ put: [['notebooks', nb]] });
  return nb;
}

export async function listNotebooks(): Promise<Notebook[]> {
  const raws = await db.getAll<any>('notebooks');
  return Promise.all(raws.map(loadNotebook));
}

export async function getNotebook(id: string): Promise<Notebook | undefined> {
  const raw = await db.get<any>('notebooks', id);
  return raw ? loadNotebook(raw) : undefined;
}

/** Cara nueva con el tamaño y el color de papel del cuaderno. */
export function newPage(
  nb: Pick<Notebook, 'id' | 'widthMm' | 'heightMm' | 'paperColor'>,
  template: TemplateId,
): Page {
  return {
    id: uid(),
    v: SCHEMA_VERSION,
    notebookId: nb.id,
    kind: 'a4',
    widthMm: nb.widthMm,
    heightMm: nb.heightMm,
    template,
    paperColor: nb.paperColor,
    strokes: [],
    updatedAt: Date.now(),
  };
}

export function sizeFor(size: PaperSizeId, orientation: Orientation, custom?: { w: number; h: number }) {
  const base = size === 'custom' ? custom ?? { w: 210, h: 297 } : PAPER_SIZES[size];
  const [a, b] = [Math.min(base.w, base.h), Math.max(base.w, base.h)];
  return orientation === 'portrait' ? { w: a, h: b } : { w: b, h: a };
}

export interface NewNotebookOptions {
  title: string;
  color: string;
  subtitle?: string;
  template?: TemplateId;
  paperSize?: PaperSizeId;
  orientation?: Orientation;
  custom?: { w: number; h: number };
  paperColor?: string;
  folderId?: string | null;
  autoAddPage?: boolean;
}

export async function createNotebook(opts: NewNotebookOptions): Promise<Notebook> {
  const now = Date.now();
  const id = uid();
  const template = opts.template ?? 'folio';
  const paperSize = opts.paperSize ?? 'A4';
  const orientation = opts.orientation ?? 'portrait';
  const { w, h } = sizeFor(paperSize, orientation, opts.custom);
  const nb: Notebook = {
    id,
    v: SCHEMA_VERSION,
    title: opts.title.trim() || 'Sin título',
    cover: { color: opts.color, subtitle: opts.subtitle ?? '' },
    createdAt: now,
    updatedAt: now,
    openedAt: now,
    deletedAt: null,
    pageIds: [],
    defaultTemplate: template,
    autoAddPage: opts.autoAddPage ?? true,
    paper: null,
    folderId: opts.folderId ?? null,
    tags: [],
    lastPageIndex: 0,
    favorite: false,
    paperSize,
    orientation,
    widthMm: w,
    heightMm: h,
    paperColor: opts.paperColor ?? '#FFFFFF',
  };
  const first = newPage(nb, template);
  nb.pageIds = [first.id];
  await db.write({ put: [['notebooks', nb], ['pages', first]] });
  return nb;
}

export async function saveNotebook(nb: Notebook, touch = true): Promise<void> {
  if (touch) nb.updatedAt = Date.now();
  await db.write({ put: [['notebooks', nb]] });
}

/** Cambia algunos campos de un cuaderno y lo guarda. */
export async function updateNotebook(id: string, patch: Partial<Notebook>, touch = true): Promise<void> {
  const nb = await getNotebook(id);
  if (!nb) return;
  Object.assign(nb, patch);
  await saveNotebook(nb, touch);
}

export async function renameNotebook(id: string, title: string): Promise<void> {
  const nb = await getNotebook(id);
  if (!nb) return;
  nb.title = title.trim() || 'Sin título';
  await saveNotebook(nb);
}

export async function duplicateNotebook(id: string): Promise<Notebook | undefined> {
  const nb = await getNotebook(id);
  if (!nb) return;
  const pages = await getPages(nb);
  const now = Date.now();
  const copy: Notebook = {
    ...structuredClone(nb),
    id: uid(),
    title: nb.title + ' (copia)',
    createdAt: now,
    updatedAt: now,
    openedAt: now,
    deletedAt: null,
  };
  const newPages = pages.map((p) => ({ ...structuredClone(p), id: uid(), notebookId: copy.id }));
  copy.pageIds = newPages.map((p) => p.id);
  await db.write({ put: [['notebooks', copy], ...newPages.map((p) => ['pages', p] as [db.StoreName, Page])] });
  return copy;
}

/** Envía a la papelera (se puede recuperar). */
export async function trashNotebook(id: string): Promise<void> {
  const nb = await getNotebook(id);
  if (!nb) return;
  nb.deletedAt = Date.now();
  await saveNotebook(nb, false);
}

export async function restoreNotebook(id: string): Promise<void> {
  const nb = await getNotebook(id);
  if (!nb) return;
  nb.deletedAt = null;
  await saveNotebook(nb, false);
}

/** Borrado definitivo (desde la papelera). */
export async function deleteNotebookForever(id: string): Promise<void> {
  const pages = await db.getAllByIndex<Page>('pages', 'notebookId', id);
  await db.write({ del: [['notebooks', id], ...pages.map((p) => ['pages', p.id] as [db.StoreName, string])] });
}

// ---------- Páginas (caras) ----------

export async function getPages(nb: Notebook): Promise<Page[]> {
  const raws = await db.getAllByIndex<any>('pages', 'notebookId', nb.id);
  const byId = new Map<string, Page>();
  const toFix: Page[] = [];
  for (const raw of raws) {
    const p = migratePage(raw);
    if (needsMigration(raw)) toFix.push(p);
    byId.set(p.id, p);
  }
  if (toFix.length) await db.write({ put: toFix.map((p) => ['pages', p] as [db.StoreName, Page]) });
  // Respeta el orden del cuaderno; recupera páginas huérfanas al final por seguridad.
  const ordered = nb.pageIds.map((id) => byId.get(id)).filter((p): p is Page => !!p);
  for (const p of byId.values()) if (!nb.pageIds.includes(p.id)) ordered.push(p);
  return ordered;
}

export async function savePage(p: Page): Promise<void> {
  p.updatedAt = Date.now();
  await db.write({ put: [['pages', p]] });
}

export async function savePagesAndNotebook(nb: Notebook, pages: Page[], deleted: string[] = []): Promise<void> {
  nb.updatedAt = Date.now();
  await db.write({
    put: [['notebooks', nb], ...pages.map((p) => ['pages', p] as [db.StoreName, Page])],
    del: deleted.map((id) => ['pages', id] as [db.StoreName, string]),
  });
}

// ---------- Carpetas ----------

export async function listFolders(): Promise<Folder[]> {
  const raws = await db.getAll<any>('folders');
  return raws.map(migrateFolder).sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

export async function createFolder(name: string, color = '#1F3A5F'): Promise<Folder> {
  const now = Date.now();
  const f: Folder = { id: uid(), v: SCHEMA_VERSION, name: name.trim() || 'Carpeta', color, createdAt: now, updatedAt: now };
  await db.write({ put: [['folders', f]] });
  return f;
}

export async function saveFolder(f: Folder): Promise<void> {
  f.updatedAt = Date.now();
  await db.write({ put: [['folders', f]] });
}

/** Borra la carpeta; sus cuadernos NO se borran: pasan a "sin carpeta". */
export async function deleteFolder(id: string): Promise<void> {
  const nbs = (await listNotebooks()).filter((n) => n.folderId === id);
  nbs.forEach((n) => (n.folderId = null));
  await db.write({ put: nbs.map((n) => ['notebooks', n] as [db.StoreName, Notebook]), del: [['folders', id]] });
}

// ---------- Etiquetas ----------

/** Todas las etiquetas usadas, con cuántos cuadernos las llevan. */
export async function listTags(): Promise<{ name: string; count: number }[]> {
  const counts = new Map<string, number>();
  for (const n of await listNotebooks()) {
    if (n.deletedAt !== null) continue;
    for (const t of n.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
  }
  return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name, 'es'));
}
