// Operaciones de alto nivel sobre cuadernos, páginas y ajustes.
// La interfaz usa SOLO estas funciones, nunca IndexedDB directamente.

import * as db from './db';
import { migrateNotebook, migratePage, migrateSettings, needsMigration } from './migrations';
import {
  A4,
  DEFAULT_SETTINGS,
  SCHEMA_VERSION,
  uid,
  type AppSettings,
  type Notebook,
  type Page,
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

export function newPage(notebookId: string, template: TemplateId): Page {
  return {
    id: uid(),
    v: SCHEMA_VERSION,
    notebookId,
    kind: 'a4',
    widthMm: A4.width,
    heightMm: A4.height,
    template,
    strokes: [],
    updatedAt: Date.now(),
  };
}

export async function createNotebook(opts: {
  title: string;
  color: string;
  subtitle?: string;
  template?: TemplateId;
}): Promise<Notebook> {
  const now = Date.now();
  const id = uid();
  const template = opts.template ?? 'folio';
  const first = newPage(id, template);
  const nb: Notebook = {
    id,
    v: SCHEMA_VERSION,
    title: opts.title.trim() || 'Sin título',
    cover: { color: opts.color, subtitle: opts.subtitle ?? '' },
    createdAt: now,
    updatedAt: now,
    openedAt: now,
    deletedAt: null,
    pageIds: [first.id],
    defaultTemplate: template,
    autoAddPage: true,
    paper: null,
    folderId: null,
    tags: [],
    lastPageIndex: 0,
  };
  await db.write({ put: [['notebooks', nb], ['pages', first]] });
  return nb;
}

export async function saveNotebook(nb: Notebook, touch = true): Promise<void> {
  if (touch) nb.updatedAt = Date.now();
  await db.write({ put: [['notebooks', nb]] });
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
