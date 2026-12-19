// Lazo: seleccionar, mover, redimensionar, copiar, cortar, pegar, duplicar,
// borrar, cambiar color, pasar a otra capa, enderezar, bloquear y convertir en texto.

import { uid, type Obj, type Page, type Stroke, type TableObj } from '../../data/types';
import { applyList } from '../../editor/history';
import type { PageView } from '../../editor/page-view';
import { drawContent, itemBox, textHeight } from '../../editor/render';
import { recognizeShape, toStrokePts } from '../../editor/shapes';
import { inkAvailable, recognizeStrokes } from '../../platform/ink';
import { closePopovers, h, popover, toast } from '../dom';
import { icon } from '../icons';
import { activeLayer, editableLayers, type Ed } from './ctx';

type Pt = [number, number];

let clipboard: { strokes: Stroke[]; objects: Obj[] } | null = null;
export const hasClipboard = () => !!clipboard && (clipboard.strokes.length + clipboard.objects.length > 0);

export function pointInPoly(x: number, y: number, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi) inside = !inside;
  }
  return inside;
}

/** Aplica a un trazo u objeto el cambio de posición y tamaño (mantiene el id). */
function transformItem<T extends Stroke | Obj>(it: T, ox: number, oy: number, k: number, dx: number, dy: number): T {
  const fx = (x: number) => Math.round((ox + (x - ox) * k + dx) * 100) / 100;
  const fy = (y: number) => Math.round((oy + (y - oy) * k + dy) * 100) / 100;
  if ('pts' in it) {
    const pts = it.pts.slice();
    for (let i = 0; i < pts.length; i += 3) {
      pts[i] = fx(pts[i]);
      pts[i + 1] = fy(pts[i + 1]);
    }
    return { ...it, pts, width: Math.round(it.width * k * 1000) / 1000 };
  }
  const o: any = { ...it, x: fx(it.x), y: fy(it.y), w: it.w * k, h: it.h * k };
  if (o.type === 'text' || o.type === 'table') o.size = Math.max(1.5, o.size * k);
  return o;
}

export class Selection {
  view: PageView | null = null;
  ids = new Set<string>();
  private box: HTMLElement;
  private bar: HTMLElement;

  constructor(private ed: Ed) {
    this.box = h('div', { class: 'sel-box no-ink', hidden: true });
    const handle = h('div', { class: 'sel-handle', 'aria-label': 'Cambiar tamaño' });
    this.box.append(handle);
    this.bar = h('div', { class: 'sel-bar no-ink', hidden: true });
    ed.wrap.append(this.bar);
    this.box.addEventListener('pointerdown', (e) => this.dragStart(e, e.target === handle ? 'resize' : 'move'));
    // Que el navegador no mueva la página al arrastrar la selección con el dedo.
    this.box.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
  }

  get active() {
    return !!this.view && this.ids.size > 0;
  }

  page(): Page | null {
    return this.view?.page ?? null;
  }

  items() {
    const p = this.page();
    if (!p) return { strokes: [] as Stroke[], objects: [] as Obj[] };
    return { strokes: p.strokes.filter((s) => this.ids.has(s.id)), objects: p.objects.filter((o) => this.ids.has(o.id)) };
  }

  bounds(): [number, number, number, number] {
    const { strokes, objects } = this.items();
    let b: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const it of [...strokes, ...objects]) {
      const q = itemBox(it);
      b = [Math.min(b[0], q[0]), Math.min(b[1], q[1]), Math.max(b[2], q[2]), Math.max(b[3], q[3])];
    }
    return b;
  }

  /** Selecciona lo que queda dentro del lazo (polígono en mm). */
  selectPolygon(view: PageView, poly: Pt[]) {
    const page = view.page;
    const editable = editableLayers(page);
    const ids = new Set<string>();
    const locked = new Set<string>();
    for (const s of page.strokes) {
      if (!editable.has(s.layer)) continue;
      let inside = 0, n = 0;
      for (let i = 0; i < s.pts.length; i += 3) {
        n++;
        if (pointInPoly(s.pts[i], s.pts[i + 1], poly)) inside++;
      }
      if (n && inside / n >= 0.5) ids.add(s.id);
    }
    for (const o of page.objects) {
      if (!editable.has(o.layer)) continue;
      if (pointInPoly(o.x + o.w / 2, o.y + o.h / 2, poly)) (o.locked ? locked : ids).add(o.id);
    }
    this.set(view, ids.size ? ids : locked);
    if (!ids.size && !locked.size) toast('No hay nada dentro del lazo');
  }

  set(view: PageView, ids: Set<string>) {
    this.clear();
    if (!ids.size) return;
    this.view = view;
    this.ids = ids;
    view.el.append(this.box);
    this.render();
  }

  clear() {
    this.view = null;
    this.ids = new Set();
    this.box.hidden = true;
    this.bar.hidden = true;
    this.box.remove();
  }

  /** Coloca el recuadro y la barra de acciones. */
  render() {
    if (!this.active) return this.clear();
    const v = this.view!;
    const [x0, y0, x1, y1] = this.bounds();
    const pad = 1.5;
    const k = v.cssScale;
    Object.assign(this.box.style, {
      left: `${(x0 - pad) * k}px`,
      top: `${(y0 - pad) * k}px`,
      width: `${(x1 - x0 + pad * 2) * k}px`,
      height: `${(y1 - y0 + pad * 2) * k}px`,
    });
    this.box.hidden = false;
    this.box.classList.toggle('locked', this.items().objects.some((o) => o.locked));
    this.renderBar();
    this.placeBar();
  }

  placeBar() {
    if (!this.active) return;
    const wr = this.ed.wrap.getBoundingClientRect();
    const br = this.box.getBoundingClientRect();
    this.bar.hidden = false;
    const bw = this.bar.offsetWidth, bh = this.bar.offsetHeight;
    let top = br.top - wr.top - bh - 10;
    if (top < 8) top = Math.min(wr.height - bh - 8, br.bottom - wr.top + 10);
    const left = Math.max(8, Math.min(wr.width - bw - 8, br.left - wr.left + br.width / 2 - bw / 2));
    this.bar.style.left = `${left}px`;
    this.bar.style.top = `${Math.max(8, top)}px`;
  }

  private renderBar() {
    const { strokes, objects } = this.items();
    const lockedSel = objects.some((o) => o.locked);
    const btn = (ic: string, label: string, fn: (b: HTMLElement) => void, cls = '') => {
      const b = h('button', { class: `sel-btn ${cls}`, title: label, 'aria-label': label, html: icon(ic, 20) + `<span>${label}</span>` });
      b.onclick = (e) => {
        e.stopPropagation();
        fn(b);
      };
      return b;
    };
    const list: HTMLElement[] = [];
    if (lockedSel) {
      list.push(btn('unlock', 'Desbloquear', () => this.setLocked(false)));
      list.push(btn('copy', 'Copiar', () => this.copy()));
    } else {
      list.push(btn('copy', 'Copiar', () => this.copy()));
      list.push(btn('cut', 'Cortar', () => this.cut()));
      list.push(btn('plus', 'Duplicar', () => this.duplicate()));
      list.push(btn('palette', 'Color', (b) => this.colorMenu(b)));
      list.push(btn('layers', 'Capa', (b) => this.layerMenu(b)));
      if (strokes.length && !objects.length) list.push(btn('wand', 'Enderezar', () => this.straighten()));
      if (strokes.length && inkAvailable()) list.push(btn('textscan', 'A texto', () => void this.toText()));
      if (objects.length === 1 && objects[0].type === 'table') list.push(btn('table', 'Tabla', (b) => this.tableMenu(b)));
      if (objects.some((o) => o.type === 'text' || o.type === 'table' || o.type === 'image')) list.push(btn('lock', 'Bloquear', () => this.setLocked(true)));
      list.push(btn('up', 'Delante', () => this.reorder(true)));
      list.push(btn('trash', 'Borrar', () => this.remove(), 'danger'));
    }
    list.push(btn('close', 'Listo', () => this.clear()));
    this.bar.replaceChildren(...list);
  }

  // ---------- Arrastrar ----------

  private dragStart(e: PointerEvent, mode: 'move' | 'resize') {
    if (!this.active) return;
    e.stopPropagation();
    e.preventDefault();
    const v = this.view!;
    const { objects } = this.items();
    if (objects.some((o) => o.locked)) {
      toast('Está bloqueado. Toca «Desbloquear» para moverlo.');
      return;
    }
    closePopovers();
    this.box.setPointerCapture(e.pointerId);
    const [x0, y0, x1, y1] = this.bounds();
    const sx = e.clientX, sy = e.clientY;
    const live = this.ed.live;
    live.reset();
    const scale = live.focus(v);
    const { strokes } = this.items();
    const page = v.page;
    drawContent(live.ctx, { ...page, strokes, objects: this.items().objects }, scale);
    v.hidden = new Set(this.ids);
    v.redraw([x0 - 3, y0 - 3, x1 + 3, y1 + 3]);
    const hr = this.ed.wrap.getBoundingClientRect();
    const [ox, oy] = v.toClient(x0, y0);
    live.canvas.style.transformOrigin = `${ox - hr.left}px ${oy - hr.top}px`;
    const w = (x1 - x0) * v.cssScale, hgt = (y1 - y0) * v.cssScale;
    let dx = 0, dy = 0, k = 1;
    const boxStart = { left: this.box.offsetLeft, top: this.box.offsetTop, width: this.box.offsetWidth, height: this.box.offsetHeight };
    this.bar.hidden = true;
    const move = (ev: PointerEvent) => {
      if (mode === 'move') {
        dx = ev.clientX - sx;
        dy = ev.clientY - sy;
        this.box.style.left = `${boxStart.left + dx}px`;
        this.box.style.top = `${boxStart.top + dy}px`;
      } else {
        const nw = Math.max(10, w + (ev.clientX - sx));
        const nh = Math.max(10, hgt + (ev.clientY - sy));
        k = Math.max(0.1, Math.min(nw / Math.max(1, w), nh / Math.max(1, hgt)));
        this.box.style.width = `${boxStart.width * k}px`;
        this.box.style.height = `${boxStart.height * k}px`;
      }
      live.canvas.style.transform = `translate(${dx}px, ${dy}px) scale(${k})`;
    };
    const up = () => {
      this.box.removeEventListener('pointermove', move);
      this.box.removeEventListener('pointerup', up);
      this.box.removeEventListener('pointercancel', up);
      live.clear();
      v.hidden = null;
      const dmx = dx / v.cssScale, dmy = dy / v.cssScale;
      if (Math.abs(dmx) < 0.05 && Math.abs(dmy) < 0.05 && Math.abs(k - 1) < 0.005) {
        v.redraw([x0 - 3, y0 - 3, x1 + 3, y1 + 3]);
        this.render();
        return;
      }
      this.transform(x0, y0, k, dmx, dmy);
    };
    this.box.addEventListener('pointermove', move);
    this.box.addEventListener('pointerup', up);
    this.box.addEventListener('pointercancel', up);
  }

  private transform(ox: number, oy: number, k: number, dx: number, dy: number) {
    const page = this.page()!;
    const { strokes, objects } = this.items();
    const ns = strokes.map((s) => transformItem(s, ox, oy, k, dx, dy));
    const no = objects.map((o) => transformItem(o, ox, oy, k, dx, dy));
    const before = this.bounds();
    page.strokes = applyList(page.strokes, strokes, ns);
    page.objects = applyList(page.objects, objects, no);
    const after = this.bounds();
    this.ed.commit(
      { pageId: page.id, removed: strokes, added: ns, objRemoved: objects, objAdded: no },
      [Math.min(before[0], after[0]) - 3, Math.min(before[1], after[1]) - 3, Math.max(before[2], after[2]) + 3, Math.max(before[3], after[3]) + 3],
    );
    this.render();
  }

  // ---------- Acciones ----------

  copy() {
    const { strokes, objects } = this.items();
    clipboard = structuredClone({ strokes, objects });
    toast('Copiado');
  }

  cut() {
    this.copy();
    this.remove();
  }

  remove() {
    const page = this.page();
    if (!page) return;
    const { strokes, objects } = this.items();
    const b = this.bounds();
    page.strokes = page.strokes.filter((s) => !this.ids.has(s.id));
    page.objects = page.objects.filter((o) => !this.ids.has(o.id));
    this.ed.commit({ pageId: page.id, removed: strokes, added: [], objRemoved: objects, objAdded: [] }, [b[0] - 3, b[1] - 3, b[2] + 3, b[3] + 3]);
    this.clear();
  }

  duplicate() {
    const v = this.view;
    if (!v) return;
    const { strokes, objects } = this.items();
    paste(this.ed, v, structuredClone({ strokes, objects }), 6, this);
  }

  private setLocked(locked: boolean) {
    const page = this.page()!;
    const { objects } = this.items();
    const no = objects.map((o) => (o.type === 'tape' ? o : { ...o, locked }));
    page.objects = applyList(page.objects, objects, no);
    this.ed.commit({ pageId: page.id, removed: [], added: [], objRemoved: objects, objAdded: no });
    toast(locked ? 'Bloqueado: no se moverá ni se editará por error' : 'Desbloqueado');
    this.render();
  }

  private reorder(front: boolean) {
    const page = this.page()!;
    const { strokes, objects } = this.items();
    const rest = page.strokes.filter((s) => !this.ids.has(s.id));
    const restO = page.objects.filter((o) => !this.ids.has(o.id));
    page.strokes = front ? [...rest, ...strokes] : [...strokes, ...rest];
    page.objects = front ? [...restO, ...objects] : [...objects, ...restO];
    // Para deshacer: quitar y volver a poner con el mismo orden.
    this.ed.commit({ pageId: page.id, removed: strokes, added: strokes, objRemoved: objects, objAdded: objects });
  }

  private colorMenu(anchor: HTMLElement) {
    const box = h('div', { class: 'swatches pop-swatches' });
    for (const c of this.ed.settings.palette) {
      const b = h('button', { class: 'swatch', 'aria-label': `Color ${c}` });
      b.style.background = c;
      b.onclick = () => {
        closePopovers();
        const page = this.page()!;
        const { strokes, objects } = this.items();
        const ns = strokes.map((s) => ({ ...s, color: s.tool === 'highlighter' ? c : c }));
        const no = objects.map((o) => (o.type === 'text' ? { ...o, color: c } : o.type === 'tape' ? { ...o, color: c } : o));
        page.strokes = applyList(page.strokes, strokes, ns);
        page.objects = applyList(page.objects, objects, no);
        this.ed.commit({ pageId: page.id, removed: strokes, added: ns, objRemoved: objects, objAdded: no });
      };
      box.append(b);
    }
    popover(anchor, h('div', { class: 'pop-body' }, h('div', { class: 'pop-title' }, 'Cambiar el color'), box));
  }

  private layerMenu(anchor: HTMLElement) {
    const page = this.page()!;
    const list = h('div', { class: 'pop-list' });
    for (const l of [...page.layers].reverse()) {
      if (l.deletedAt !== null) continue;
      list.append(
        h('button', {
          class: 'menu-item',
          onclick: () => {
            closePopovers();
            if (l.locked) return toast('Esa capa está bloqueada');
            const { strokes, objects } = this.items();
            const ns = strokes.map((s) => ({ ...s, layer: l.id }));
            const no = objects.map((o) => ({ ...o, layer: l.id }));
            page.strokes = applyList(page.strokes, strokes, ns);
            page.objects = applyList(page.objects, objects, no);
            this.ed.commit({ pageId: page.id, removed: strokes, added: ns, objRemoved: objects, objAdded: no });
            toast(`Pasado a «${l.name}»`);
          },
          html: icon('layers', 18) + `<span>${l.name}${l.id === page.activeLayer ? ' (activa)' : ''}</span>`,
        }),
      );
    }
    popover(anchor, h('div', { class: 'pop-body' }, h('div', { class: 'pop-title' }, 'Mover a la capa'), list));
  }

  /** Convierte cada trazo seleccionado que parezca una figura en una figura limpia. */
  private straighten() {
    const page = this.page()!;
    const { strokes } = this.items();
    const removed: Stroke[] = [];
    const added: Stroke[] = [];
    for (const s of strokes) {
      const r = recognizeShape(s.pts);
      if (!r) continue;
      removed.push(s);
      added.push({ ...s, shape: r.kind, pts: toStrokePts(r.points), width: Math.max(0.3, s.width * 0.9), tool: s.tool === 'highlighter' ? s.tool : 'ballpoint' });
    }
    if (!removed.length) return toast('No he reconocido ninguna forma');
    page.strokes = applyList(page.strokes, removed, added);
    this.ed.commit({ pageId: page.id, removed, added });
    toast(`${added.length} ${added.length === 1 ? 'forma enderezada' : 'formas enderezadas'}`);
    this.render();
  }

  private async toText() {
    const page = this.page()!;
    const v = this.view!;
    const { strokes } = this.items();
    toast('Reconociendo la escritura…');
    try {
      const text = await recognizeStrokes(strokes, this.ed.settings.recognitionLang);
      if (!text.trim()) return toast('No he podido leer la escritura');
      const [x0, y0, x1] = this.bounds();
      const layer = activeLayer(page);
      const size = Math.max(3, Math.min(8, this.ed.settings.textSize));
      const t: Obj = { type: 'text', id: uid(), layer: layer.id, x: x0, y: y0, w: Math.max(40, x1 - x0), h: 10, t0: Date.now(), text, size, color: this.ed.penColor(), bold: false, italic: false, align: 'left', bg: null };
      t.h = textHeight(t);
      page.strokes = page.strokes.filter((s) => !this.ids.has(s.id));
      page.objects.push(t);
      this.ed.commit({ pageId: page.id, removed: strokes, added: [], objRemoved: [], objAdded: [t] });
      this.set(v, new Set([t.id]));
      toast('Convertido en texto. Puedes deshacerlo.');
    } catch (e) {
      toast((e as Error).message, 5000);
    }
  }

  private tableMenu(anchor: HTMLElement) {
    const page = this.page()!;
    const first = this.items().objects[0];
    if (first.type !== 'table') return;
    const t: TableObj = first;
    const edit = (fn: (n: TableObj) => void) => {
      closePopovers();
      const n = structuredClone(t);
      fn(n);
      page.objects = applyList(page.objects, [t], [n]);
      this.ed.commit({ pageId: page.id, removed: [], added: [], objRemoved: [t], objAdded: [n] });
      this.render();
    };
    const rh = t.h / t.rows;
    const items: [string, string, () => void][] = [
      ['plus', 'Añadir fila', () => edit((n) => { n.rows++; n.h += rh; n.cells.push(Array(n.cols).fill('')); })],
      ['plus', 'Añadir columna', () => edit((n) => { n.cols++; n.colW = [...n.colW.map((f) => (f * (n.cols - 1)) / n.cols), 1 / n.cols]; n.w *= 1; n.cells.forEach((r) => r.push('')); })],
      ['minus', 'Quitar la última fila', () => edit((n) => { if (n.rows > 1) { n.rows--; n.h -= rh; n.cells.pop(); } })],
      ['minus', 'Quitar la última columna', () => edit((n) => { if (n.cols > 1) { n.cols--; const last = n.colW.pop()!; n.colW = n.colW.map((f) => f / (1 - last)); n.cells.forEach((r) => r.pop()); } })],
      ['table', n2('Fila de títulos', t.header), () => edit((n) => (n.header = !n.header))],
    ];
    const list = h('div', { class: 'pop-list' });
    for (const [ic, label, fn] of items) list.append(h('button', { class: 'menu-item', onclick: fn, html: icon(ic, 18) + `<span>${label}</span>` }));
    popover(anchor, h('div', { class: 'pop-body' }, h('div', { class: 'pop-title' }, 'Tabla'), list));
  }
}

const n2 = (label: string, on: boolean) => `${label}: ${on ? 'sí' : 'no'}`;

/** Pega lo copiado en la cara (en la capa activa). */
export function paste(ed: Ed, view: PageView, data = clipboard, offset = 0, sel?: Selection) {
  if (!data) return;
  const page = view.page;
  const layer = activeLayer(page);
  if (layer.locked) return toast('La capa activa está bloqueada');
  const strokes: Stroke[] = data.strokes.map((s) => ({ ...structuredClone(s), id: uid(), layer: layer.id }));
  const objects: Obj[] = data.objects.map((o) => ({ ...structuredClone(o), id: uid(), layer: layer.id, locked: false }));
  // Si se pega desde otra cara o tamaño, que quede dentro de la cara.
  let b: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const it of [...strokes, ...objects]) {
    const q = itemBox(it);
    b = [Math.min(b[0], q[0]), Math.min(b[1], q[1]), Math.max(b[2], q[2]), Math.max(b[3], q[3])];
  }
  let dx = offset, dy = offset;
  if (b[2] + dx > page.widthMm || b[3] + dy > page.heightMm || offset === 0) {
    const [cx, cy] = ed.visibleCenter(view);
    dx = cx - (b[0] + b[2]) / 2;
    dy = cy - (b[1] + b[3]) / 2;
  }
  const ns = strokes.map((s) => transformItem(s, 0, 0, 1, dx, dy));
  const no = objects.map((o) => transformItem(o, 0, 0, 1, dx, dy));
  page.strokes.push(...ns);
  page.objects.push(...no);
  ed.commit({ pageId: page.id, removed: [], added: ns, objRemoved: [], objAdded: no });
  sel?.set(view, new Set([...ns, ...no].map((x) => x.id)));
}

export function pasteClipboard(ed: Ed, view: PageView, sel: Selection) {
  if (!hasClipboard()) return toast('No hay nada copiado');
  paste(ed, view, clipboard, 0, sel);
}
