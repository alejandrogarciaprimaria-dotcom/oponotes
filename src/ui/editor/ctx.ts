// Lo que comparten las piezas del editor (herramientas, paneles, selección...).
// editor-view.ts crea un objeto `Ed` y se lo pasa a cada módulo.

import type { AppSettings, Layer, Notebook, Obj, Page, PaperSettings, PenPreset, Stroke } from '../../data/types';
import type { Change, History } from '../../editor/history';
import type { LiveLayer, PageView } from '../../editor/page-view';
import type { Clip } from '../../editor/render';

export type Tool = 'pen' | 'eraser' | 'lasso' | 'shape' | 'text' | 'tape' | 'laser';

export interface Ed {
  nb: Notebook;
  pages: Page[];
  pageMap: Map<string, Page>;
  views: Map<string, PageView>;
  settings: AppSettings;
  history: History;
  live: LiveLayer;
  /** Zona de las caras (contiene el scroller y las capas flotantes). */
  wrap: HTMLElement;
  scroller: HTMLElement;
  paper(): PaperSettings;
  saveSettings(): void;
  markDirty(pageId: string): void;
  /** Guarda en el historial, marca para guardar y vuelve a dibujar. */
  commit(c: Change, clip?: Clip): void;
  redraw(pageId: string, clip?: Clip): void;
  currentIndex(): number;
  currentPage(): Page;
  currentView(): PageView | undefined;
  /** Cara bajo un punto de la pantalla. */
  viewAt(clientX: number, clientY: number): PageView | undefined;
  tool(): Tool;
  setTool(t: Tool): void;
  activePen(): PenPreset;
  penColor(): string;
  penWidth(): number;
  flush(): Promise<void>;
  /** Centro de lo que se ve de la cara actual (mm). */
  visibleCenter(view: PageView): [number, number];
  refreshToolbar(): void;
  /** Tras escribir: añade cara al final o amplía el lienzo infinito si hace falta. */
  afterInk(view: PageView, box: [number, number, number, number]): void;
}

/** Capa activa de la cara (si no existe, la primera que no esté borrada). */
export function activeLayer(page: Page): Layer {
  const live = page.layers.filter((l) => l.deletedAt === null);
  return live.find((l) => l.id === page.activeLayer) ?? live[live.length - 1] ?? page.layers[0];
}

/** Capas en las que se puede actuar (visibles, sin bloquear, sin borrar). */
export function editableLayers(page: Page): Set<string> {
  return new Set(page.layers.filter((l) => l.deletedAt === null && l.visible && !l.locked).map((l) => l.id));
}

export function itemsOf(page: Page, ids: Set<string>): { strokes: Stroke[]; objects: Obj[] } {
  return { strokes: page.strokes.filter((s) => ids.has(s.id)), objects: page.objects.filter((o) => ids.has(o.id)) };
}

export const round2 = (n: number) => Math.round(n * 100) / 100;
export const round3 = (n: number) => Math.round(n * 1000) / 1000;
