// Deshacer / rehacer sin límite. Cada acción guarda qué trazos y objetos se
// quitaron y cuáles se añadieron en una cara (y, si cambió, sus capas o su tamaño).
// Deshacer hace lo contrario. Si un elemento cambia sin cambiar de id
// (mover, recolorear), se sustituye en su sitio para conservar el orden.

import type { Layer, Obj, Page, Stroke } from '../data/types';

export interface PageMeta {
  layers: Layer[];
  activeLayer: string;
  widthMm: number;
  heightMm: number;
}

export interface Change {
  pageId: string;
  removed: Stroke[];
  added: Stroke[];
  objRemoved?: Obj[];
  objAdded?: Obj[];
  meta?: { before: PageMeta; after: PageMeta };
}

export function pageMeta(p: Page): PageMeta {
  return { layers: structuredClone(p.layers), activeLayer: p.activeLayer, widthMm: p.widthMm, heightMm: p.heightMm };
}

export class History {
  private undoStack: Change[] = [];
  private redoStack: Change[] = [];
  onChange: () => void = () => {};

  push(c: Change) {
    if (!c.removed.length && !c.added.length && !c.objRemoved?.length && !c.objAdded?.length && !c.meta) return;
    this.undoStack.push(c);
    this.redoStack = [];
    this.onChange();
  }

  get canUndo() {
    return this.undoStack.length > 0;
  }
  get canRedo() {
    return this.redoStack.length > 0;
  }

  /** Devuelve el id de la página modificada (o null). */
  undo(pages: Map<string, Page>): string | null {
    const c = this.undoStack.pop();
    if (!c) return null;
    const p = pages.get(c.pageId);
    if (p) {
      p.strokes = applyList(p.strokes, c.added, c.removed);
      p.objects = applyList(p.objects, c.objAdded ?? [], c.objRemoved ?? []);
      if (c.meta) Object.assign(p, structuredClone(c.meta.before));
    }
    this.redoStack.push(c);
    this.onChange();
    return c.pageId;
  }

  redo(pages: Map<string, Page>): string | null {
    const c = this.redoStack.pop();
    if (!c) return null;
    const p = pages.get(c.pageId);
    if (p) {
      p.strokes = applyList(p.strokes, c.removed, c.added);
      p.objects = applyList(p.objects, c.objRemoved ?? [], c.objAdded ?? []);
      if (c.meta) Object.assign(p, structuredClone(c.meta.after));
    }
    this.undoStack.push(c);
    this.onChange();
    return c.pageId;
  }

  /** Olvida acciones de una página que ya no existe. */
  dropPage(pageId: string) {
    this.undoStack = this.undoStack.filter((c) => c.pageId !== pageId);
    this.redoStack = this.redoStack.filter((c) => c.pageId !== pageId);
    this.onChange();
  }
}

/** Quita `remove` y pone `add`; si un elemento añadido tiene el id de uno quitado, ocupa su sitio. */
export function applyList<T extends { id: string }>(list: T[], remove: T[], add: T[]): T[] {
  const addById = new Map(add.map((a) => [a.id, a]));
  const removeIds = new Set(remove.map((r) => r.id));
  const out: T[] = [];
  for (const it of list) {
    if (addById.has(it.id)) {
      out.push(addById.get(it.id)!);
      addById.delete(it.id);
    } else if (!removeIds.has(it.id)) out.push(it);
  }
  for (const a of addById.values()) out.push(a);
  return out;
}
