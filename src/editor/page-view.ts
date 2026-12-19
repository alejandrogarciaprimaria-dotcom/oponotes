// Una cara en pantalla. Solo las caras cercanas a la vista tienen canvas
// (ahorra memoria en cuadernos largos). Un único canvas opaco por cara,
// en modo "baja latencia" (desynchronized).

import type { Page, PaperSettings } from '../data/types';
import { drawStrokes, drawTemplate, type Clip } from './render';

const MAX_CANVAS_PIXELS = 8_000_000;

export class PageView {
  el: HTMLDivElement;
  canvas: HTMLCanvasElement | null = null;
  ctx: CanvasRenderingContext2D | null = null;
  /** píxeles de canvas por mm */
  scale = 1;
  /** píxeles CSS por mm */
  cssScale = 1;
  private numEl: HTMLDivElement;

  constructor(public page: Page, private paper: () => PaperSettings) {
    this.el = document.createElement('div');
    this.el.className = 'page-slot';
    this.el.dataset.id = page.id;
    this.numEl = document.createElement('div');
    this.numEl.className = 'page-num';
    this.el.append(this.numEl);
  }

  setNumber(n: number) {
    this.numEl.textContent = String(n);
    this.el.setAttribute('aria-label', `Cara ${n}`);
  }

  layout(cssWidth: number) {
    this.cssScale = cssWidth / this.page.widthMm;
    this.el.style.width = `${cssWidth}px`;
    this.el.style.height = `${this.page.heightMm * this.cssScale}px`;
    const p = this.paper();
    this.numEl.style.right = `${p.marginRight * this.cssScale}px`;
    this.numEl.style.bottom = `${Math.max(2, (p.marginBottom / 2 - 2) * this.cssScale)}px`;
    this.numEl.style.fontSize = `${Math.max(9, 3.2 * this.cssScale)}px`;
    if (this.canvas) this.sizeCanvas();
  }

  get mounted() {
    return !!this.canvas;
  }

  mount() {
    if (this.canvas) return;
    const c = document.createElement('canvas');
    c.className = 'page-canvas';
    this.canvas = c;
    this.ctx = c.getContext('2d', { desynchronized: true, alpha: false }) as CanvasRenderingContext2D;
    this.el.prepend(c);
    this.sizeCanvas();
  }

  unmount() {
    if (!this.canvas) return;
    // Liberar memoria del canvas en Android.
    this.canvas.width = 0;
    this.canvas.height = 0;
    this.canvas.remove();
    this.canvas = null;
    this.ctx = null;
    this.overlay?.remove();
    this.overlay = null;
    this.overlayCtx = null;
  }

  private sizeCanvas() {
    const c = this.canvas!;
    const cssW = this.page.widthMm * this.cssScale;
    const cssH = this.page.heightMm * this.cssScale;
    let dpr = window.devicePixelRatio || 1;
    dpr = Math.min(dpr, Math.sqrt(MAX_CANVAS_PIXELS / (cssW * cssH)));
    c.width = Math.round(cssW * dpr);
    c.height = Math.round(cssH * dpr);
    c.style.width = `${cssW}px`;
    c.style.height = `${cssH}px`;
    this.scale = c.width / this.page.widthMm;
    this.redraw();
  }

  redraw() {
    if (!this.ctx) return;
    drawTemplate(this.ctx, this.page, this.paper(), this.scale);
    drawStrokes(this.ctx, this.page.strokes, this.scale, false);
  }

  /** Redibuja solo una zona (mm). Se usa para borrar la "predicción" del trazo. */
  restore(clip: Clip) {
    if (!this.ctx || !clip) return;
    const c = this.ctx;
    const k = this.scale;
    c.save();
    c.beginPath();
    c.rect(clip[0] * k, clip[1] * k, (clip[2] - clip[0]) * k, (clip[3] - clip[1]) * k);
    c.clip();
    drawTemplate(c, this.page, this.paper(), k, { clip });
    drawStrokes(c, this.page.strokes, k, false, clip);
    c.restore();
  }

  /**
   * Capa transparente encima de la cara para el trazo en curso de plumas con
   * transparencia (resaltador, lápiz...). Se le aplica la opacidad de golpe.
   */
  overlay: HTMLCanvasElement | null = null;
  overlayCtx: CanvasRenderingContext2D | null = null;
  showOverlay(opacity: number, multiply: boolean) {
    if (!this.canvas) return null;
    if (!this.overlay) {
      this.overlay = document.createElement('canvas');
      this.overlay.className = 'page-canvas overlay';
      this.el.append(this.overlay);
    }
    const o = this.overlay;
    o.width = this.canvas.width;
    o.height = this.canvas.height;
    o.style.width = this.canvas.style.width;
    o.style.height = this.canvas.style.height;
    o.style.opacity = String(opacity);
    o.style.mixBlendMode = multiply ? 'multiply' : 'normal';
    o.hidden = false;
    this.overlayCtx = o.getContext('2d');
    return this.overlayCtx;
  }
  hideOverlay() {
    if (!this.overlay) return;
    this.overlay.width = 0;
    this.overlay.height = 0;
    this.overlay.hidden = true;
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
}
