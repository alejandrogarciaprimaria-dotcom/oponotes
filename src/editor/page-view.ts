// Una cara en pantalla, dibujada en MOSAICOS (cuadrados de 512 px CSS).
// Solo existen los mosaicos que se ven (o están cerca): así una cara A4 con
// mucho zoom o un lienzo infinito enorme se ven nítidos sin gastar memoria.
// Cada mosaico es un canvas opaco en modo "baja latencia" (desynchronized).

import type { Page, PaperSettings } from '../data/types';
import { drawPage, type Clip } from './render';

const TILE = 512; // px CSS

interface Tile {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  tx: number;
  ty: number;
}

export class PageView {
  el: HTMLDivElement;
  /** píxeles de canvas por mm */
  scale = 1;
  /** píxeles CSS por mm */
  cssScale = 1;
  dpr = Math.min(2.5, window.devicePixelRatio || 1);
  /** ids que no se dibujan (lo seleccionado mientras se arrastra). */
  hidden: Set<string> | null = null;
  /** reproducción de audio: lo escrito después de este instante se ve tenue. */
  until: number | null = null;
  private tiles = new Map<string, Tile>();
  private numEl: HTMLDivElement;

  constructor(public page: Page, private paper: () => PaperSettings, showNumber = true) {
    this.el = document.createElement('div');
    this.el.className = 'page-slot';
    this.el.dataset.id = page.id;
    this.numEl = document.createElement('div');
    this.numEl.className = 'page-num';
    this.numEl.hidden = !showNumber;
    this.el.append(this.numEl);
  }

  setNumber(n: number) {
    this.numEl.textContent = String(n);
    this.el.setAttribute('aria-label', `Cara ${n}`);
  }

  layout(cssWidth: number) {
    this.cssScale = cssWidth / this.page.widthMm;
    this.scale = this.cssScale * this.dpr;
    this.el.style.width = `${cssWidth}px`;
    this.el.style.height = `${this.page.heightMm * this.cssScale}px`;
    const p = this.paper();
    this.numEl.style.right = `${p.marginRight * this.cssScale}px`;
    this.numEl.style.bottom = `${Math.max(2, (p.marginBottom / 2 - 2) * this.cssScale)}px`;
    this.numEl.style.fontSize = `${Math.max(9, 3.2 * this.cssScale)}px`;
    // Al cambiar el tamaño, los mosaicos se rehacen.
    this.unmount();
  }

  get cssW() {
    return this.page.widthMm * this.cssScale;
  }
  get cssH() {
    return this.page.heightMm * this.cssScale;
  }

  get mounted() {
    return this.tiles.size > 0;
  }

  /**
   * Crea los mosaicos que tocan la zona visible (px CSS relativos a la cara)
   * y borra los que quedan lejos. null = la cara no se ve.
   */
  setVisible(r: { left: number; top: number; right: number; bottom: number } | null) {
    if (!r) return this.unmount();
    const nx = Math.ceil(this.cssW / TILE), ny = Math.ceil(this.cssH / TILE);
    const x0 = Math.max(0, Math.floor(r.left / TILE)), x1 = Math.min(nx - 1, Math.floor(r.right / TILE));
    const y0 = Math.max(0, Math.floor(r.top / TILE)), y1 = Math.min(ny - 1, Math.floor(r.bottom / TILE));
    const want = new Set<string>();
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) want.add(`${tx},${ty}`);
    for (const [k, t] of this.tiles) if (!want.has(k)) this.dropTile(k, t);
    for (const k of want) if (!this.tiles.has(k)) this.addTile(k);
  }

  private addTile(k: string) {
    const [tx, ty] = k.split(',').map(Number);
    const c = document.createElement('canvas');
    c.className = 'page-canvas';
    const wCss = Math.min(TILE, this.cssW - tx * TILE);
    const hCss = Math.min(TILE, this.cssH - ty * TILE);
    c.width = Math.max(1, Math.round(wCss * this.dpr));
    c.height = Math.max(1, Math.round(hCss * this.dpr));
    c.style.left = `${tx * TILE}px`;
    c.style.top = `${ty * TILE}px`;
    c.style.width = `${wCss}px`;
    c.style.height = `${hCss}px`;
    const ctx = c.getContext('2d', { desynchronized: true, alpha: false }) as CanvasRenderingContext2D;
    const t: Tile = { canvas: c, ctx, tx, ty };
    this.tiles.set(k, t);
    this.el.prepend(c);
    this.drawTile(t, null);
  }

  private dropTile(k: string, t: Tile) {
    t.canvas.width = 0;
    t.canvas.height = 0;
    t.canvas.remove();
    this.tiles.delete(k);
  }

  unmount() {
    for (const [k, t] of this.tiles) this.dropTile(k, t);
  }

  /** Zona de la cara (mm) que cubre un mosaico. */
  private tileMm(t: Tile): [number, number, number, number] {
    const k = TILE / this.cssScale;
    return [t.tx * k, t.ty * k, Math.min(this.page.widthMm, (t.tx + 1) * k), Math.min(this.page.heightMm, (t.ty + 1) * k)];
  }

  private drawTile(t: Tile, clip: Clip) {
    const area = this.tileMm(t);
    let c = area;
    if (clip) {
      c = [Math.max(area[0], clip[0]), Math.max(area[1], clip[1]), Math.min(area[2], clip[2]), Math.min(area[3], clip[3])];
      if (c[0] >= c[2] || c[1] >= c[3]) return;
    }
    const ctx = t.ctx;
    const s = this.scale;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, -t.tx * TILE * this.dpr, -t.ty * TILE * this.dpr);
    if (clip) {
      ctx.beginPath();
      ctx.rect(c[0] * s, c[1] * s, (c[2] - c[0]) * s, (c[3] - c[1]) * s);
      ctx.clip();
    }
    drawPage(ctx, this.page, this.paper(), s, { clip: c, hidden: this.hidden, until: this.until });
    ctx.restore();
  }

  /** Vuelve a dibujar la cara (o solo una zona, en mm). */
  redraw(clip: Clip = null) {
    for (const t of this.tiles.values()) this.drawTile(t, clip);
  }

  /** Igual que redraw con zona: se usa para borrar la "predicción" del trazo. */
  restore(clip: Clip) {
    if (clip) this.redraw(clip);
  }

  /**
   * Dibuja directamente encima de la cara (trazo en vivo). `fn` recibe un ctx cuyo
   * origen es la esquina de la cara, en píxeles de canvas (multiplica los mm por `scale`).
   */
  live(box: [number, number, number, number], fn: (ctx: CanvasRenderingContext2D) => void) {
    for (const t of this.tiles.values()) {
      const a = this.tileMm(t);
      if (box[2] < a[0] || box[0] > a[2] || box[3] < a[1] || box[1] > a[3]) continue;
      t.ctx.save();
      t.ctx.setTransform(1, 0, 0, 1, -t.tx * TILE * this.dpr, -t.ty * TILE * this.dpr);
      fn(t.ctx);
      t.ctx.restore();
    }
  }

  private rect: DOMRect | null = null;
  /** Guarda la posición de la cara al empezar un trazo (evita recalcularla en cada punto). */
  freezeRect() {
    this.rect = this.el.getBoundingClientRect();
  }
  unfreezeRect() {
    this.rect = null;
  }

  /** Convierte una posición de pantalla a mm dentro de la cara. */
  toMm(clientX: number, clientY: number): [number, number] {
    const r = this.rect ?? this.el.getBoundingClientRect();
    return [(clientX - r.left) / this.cssScale, (clientY - r.top) / this.cssScale];
  }

  /** Posición en pantalla de un punto en mm. */
  toClient(x: number, y: number): [number, number] {
    const r = this.rect ?? this.el.getBoundingClientRect();
    return [r.left + x * this.cssScale, r.top + y * this.cssScale];
  }
}

/**
 * Capa de dibujo en vivo, del tamaño de la zona visible y encima de todo:
 * trazos con transparencia (resaltador), figuras mientras se dibujan, lazo,
 * puntero láser y lo seleccionado mientras se arrastra.
 */
export class LiveLayer {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  dpr = Math.min(2.5, window.devicePixelRatio || 1);
  constructor(private host: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'live-layer';
    this.ctx = this.canvas.getContext('2d')!;
    host.append(this.canvas);
  }
  /** Ajusta el tamaño y deja el lienzo limpio. */
  reset(opacity = 1, multiply = false) {
    const w = Math.round(this.host.clientWidth * this.dpr), h = Math.round(this.host.clientHeight * this.dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    } else this.ctx.clearRect(0, 0, w, h);
    this.canvas.style.opacity = String(opacity);
    this.canvas.style.mixBlendMode = multiply ? 'multiply' : 'normal';
    this.canvas.style.transform = '';
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
  }
  clear() {
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.canvas.style.transform = '';
    this.canvas.style.opacity = '1';
    this.canvas.style.mixBlendMode = 'normal';
  }
  /** Prepara el ctx para dibujar en mm de una cara: devuelve la escala (px por mm). */
  focus(view: PageView): number {
    const hr = this.host.getBoundingClientRect();
    const r = view.el.getBoundingClientRect();
    this.ctx.setTransform(1, 0, 0, 1, (r.left - hr.left) * this.dpr, (r.top - hr.top) * this.dpr);
    return view.cssScale * this.dpr;
  }
  /** Prepara el ctx para dibujar en px de pantalla. */
  screen() {
    const hr = this.host.getBoundingClientRect();
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, -hr.left * this.dpr, -hr.top * this.dpr);
  }
}
