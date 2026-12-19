// Lupa de escritura: un recuadro sobre la cara y, abajo, la misma zona ampliada.
// Se puede escribir dentro de la ampliación (letra pequeña con trazo cómodo).
// Al escribir cerca del borde derecho, el recuadro avanza solo, como en un renglón.

import type { Page, PaperSettings } from '../../data/types';
import { PageView } from '../../editor/page-view';
import { h } from '../dom';
import { icon } from '../icons';

export class Magnifier {
  panel: HTMLElement;
  private stage: HTMLElement;
  private frame: HTMLElement;
  view: PageView | null = null;
  private host: PageView | null = null;
  fx = 20;
  fy = 30;
  fw = 60; // ancho del recuadro en mm
  private ratio = 0.28; // alto / ancho

  constructor(private paper: () => PaperSettings, private onChange: () => void) {
    this.stage = h('div', { class: 'mag-stage' });
    const btn = (ic: string, label: string, fn: () => void) => {
      const b = h('button', { class: 'icon-btn sm', title: label, 'aria-label': label, html: icon(ic, 18) });
      b.onclick = fn;
      return b;
    };
    this.panel = h('div', { class: 'mag-panel', hidden: true },
      h('div', { class: 'mag-tools no-ink' },
        btn('left', 'Mover el recuadro a la izquierda', () => this.step(-1)),
        btn('right', 'Mover el recuadro a la derecha', () => this.step(1)),
        btn('down', 'Siguiente renglón', () => this.nextLine()),
        btn('zoomIn', 'Más aumento', () => this.resize(0.8)),
        btn('zoomOut', 'Menos aumento', () => this.resize(1.25)),
        btn('close', 'Cerrar la lupa', () => this.close())),
      this.stage);
    this.frame = h('div', { class: 'mag-frame' }, h('div', { class: 'mag-handle no-ink', title: 'Arrastra para mover' }));
    const handle = this.frame.firstElementChild as HTMLElement;
    handle.addEventListener('pointerdown', (e) => this.dragFrame(e));
    handle.addEventListener('touchstart', (e) => (e.stopPropagation(), e.preventDefault()), { passive: false });
  }

  get open() {
    return !this.panel.hidden && !!this.view;
  }

  show(host: PageView) {
    this.panel.hidden = false;
    this.attach(host);
  }

  /** Pasa a otra cara (al cambiar de cara mientras está abierta). */
  attach(host: PageView) {
    if (this.host === host && this.view) return this.layout();
    this.host = host;
    this.view?.unmount();
    this.view?.el.remove();
    this.view = new PageView(host.page, this.paper, false);
    this.view.el.classList.add('mag-page');
    this.stage.replaceChildren(this.view.el);
    host.el.append(this.frame);
    const p = this.paper();
    if (this.fx > host.page.widthMm - 10) this.fx = p.marginLeft;
    if (this.fy > host.page.heightMm - 10) this.fy = p.marginTop;
    this.layout();
  }

  close() {
    this.panel.hidden = true;
    this.frame.remove();
    this.view?.unmount();
    this.view?.el.remove();
    this.view = null;
    this.host = null;
    this.onChange();
  }

  get page(): Page | null {
    return this.view?.page ?? null;
  }

  layout() {
    if (!this.view || !this.host) return;
    const w = this.stage.clientWidth || 600;
    const fh = this.fw * this.ratio;
    // El alto del panel sigue la proporción del recuadro.
    this.stage.style.height = `${Math.round(w * this.ratio)}px`;
    const k = w / this.fw;
    this.view.layout(this.view.page.widthMm * k);
    this.view.el.style.transform = `translate(${-this.fx * k}px, ${-this.fy * k}px)`;
    this.view.setVisible({ left: this.fx * k, top: this.fy * k, right: (this.fx + this.fw) * k, bottom: (this.fy + fh) * k });
    const hk = this.host.cssScale;
    Object.assign(this.frame.style, { left: `${this.fx * hk}px`, top: `${this.fy * hk}px`, width: `${this.fw * hk}px`, height: `${fh * hk}px` });
  }

  redraw(clip: [number, number, number, number] | null) {
    this.view?.redraw(clip);
  }

  private clamp() {
    const pg = this.view!.page;
    this.fx = Math.max(0, Math.min(pg.widthMm - this.fw, this.fx));
    this.fy = Math.max(0, Math.min(pg.heightMm - this.fw * this.ratio, this.fy));
  }

  step(d: 1 | -1) {
    this.fx += d * this.fw * 0.7;
    this.clamp();
    this.layout();
  }

  nextLine() {
    const p = this.paper();
    this.fx = p.marginLeft - 2;
    this.fy += p.lineSpacing;
    this.clamp();
    this.layout();
  }

  /** Tras escribir: si el trazo llega cerca del borde derecho, avanza. */
  afterInk(box: [number, number, number, number]) {
    if (!this.view) return;
    if (box[2] > this.fx + this.fw * 0.82) {
      const p = this.paper();
      if (this.fx + this.fw >= this.view.page.widthMm - p.marginRight - 1) this.nextLine();
      else {
        this.fx = Math.min(this.view.page.widthMm - this.fw, box[2] - this.fw * 0.25);
        this.layout();
      }
    }
  }

  private resize(f: number) {
    const cx = this.fx + this.fw / 2, cy = this.fy + (this.fw * this.ratio) / 2;
    this.fw = Math.max(25, Math.min(150, this.fw * f));
    this.fx = cx - this.fw / 2;
    this.fy = cy - (this.fw * this.ratio) / 2;
    this.clamp();
    this.layout();
  }

  private dragFrame(e: PointerEvent) {
    e.stopPropagation();
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const sx = e.clientX, sy = e.clientY, fx = this.fx, fy = this.fy;
    const k = this.host!.cssScale;
    const move = (ev: PointerEvent) => {
      this.fx = fx + (ev.clientX - sx) / k;
      this.fy = fy + (ev.clientY - sy) / k;
      this.clamp();
      this.layout();
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  }

  /** ¿El punto de pantalla cae en la ampliación? */
  contains(x: number, y: number) {
    if (!this.open) return false;
    const r = this.stage.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  }
}
