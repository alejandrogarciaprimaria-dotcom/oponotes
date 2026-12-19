// Deshacer / rehacer sin límite. Cada acción guarda qué trazos se quitaron
// y cuáles se añadieron en una página; deshacer hace lo contrario.

import type { Page, Stroke } from '../data/types';

export interface Change {
  pageId: string;
  removed: Stroke[];
  added: Stroke[];
}

export class History {
  private undoStack: Change[] = [];
  private redoStack: Change[] = [];
  onChange: () => void = () => {};

  push(c: Change) {
    if (!c.removed.length && !c.added.length) return;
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
    apply(pages.get(c.pageId), c.added, c.removed);
    this.redoStack.push(c);
    this.onChange();
    return c.pageId;
  }

  redo(pages: Map<string, Page>): string | null {
    const c = this.redoStack.pop();
    if (!c) return null;
    apply(pages.get(c.pageId), c.removed, c.added);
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

function apply(page: Page | undefined, remove: Stroke[], add: Stroke[]) {
  if (!page) return;
  const ids = new Set(remove.map((s) => s.id));
  page.strokes = page.strokes.filter((s) => !ids.has(s.id));
  page.strokes.push(...add);
}
