// Entrada del lápiz y del dedo.
// - El lápiz escribe; el dedo mueve la página (scroll nativo del navegador).
// - Rechazo de la palma: mientras el lápiz toca o está cerca de la pantalla,
//   los toques de dedo/palma se ignoran y no mueven la página.
// - Botón del lápiz: cambia la acción del trazo (por defecto, borrar).
// - Opción "dibujar con el dedo": un dedo escribe y dos dedos mueven la página.

import type { PenButtonAction } from '../data/types';

export type StrokeMode = 'draw' | 'erase' | 'erasePartial';

export interface InputPoint {
  clientX: number;
  clientY: number;
  pressure: number;
  time: number; // performance.now() del evento
}

export interface InputCallbacks {
  /** Devuelve false si el puntero no está sobre una página. */
  start(target: Element, p: InputPoint, mode: StrokeMode | null, pointerType: string): boolean;
  move(points: InputPoint[]): void;
  end(): void;
  cancel(): void;
  penButtonUndo(): void;
}

export interface InputOptions {
  fingerDraws: () => boolean;
  penButton: () => PenButtonAction;
}

const PALM_GUARD_MS = 600;

export class PointerRouter {
  private activeId: number | null = null;
  private activeType = '';
  private lastPenTime = -Infinity;
  private lastPointerType = '';
  private touchIds = new Set<number>();
  private twoFinger: { y: number; x: number } | null = null;
  private detach: () => void;

  constructor(private el: HTMLElement, private cb: InputCallbacks, private opts: InputOptions) {
    const on = <K extends keyof HTMLElementEventMap>(
      type: K,
      fn: (e: HTMLElementEventMap[K]) => void,
      o: AddEventListenerOptions = {},
    ) => {
      el.addEventListener(type, fn as EventListener, o);
      return () => el.removeEventListener(type, fn as EventListener, o);
    };
    const offs = [
      on('pointerdown', (e) => this.down(e)),
      on('pointermove', (e) => this.moveEv(e)),
      on('pointerup', (e) => this.up(e)),
      on('pointercancel', (e) => this.cancelEv(e)),
      on('pointerleave', (e) => {
        if (e.pointerType === 'pen' && e.pointerId !== this.activeId) this.lastPenTime = performance.now();
      }),
      on('touchstart', (e) => this.touchStart(e), { passive: false }),
      on('touchmove', (e) => this.touchMove(e), { passive: false }),
      on('touchend', (e) => this.touchEnd(e)),
      on('touchcancel', (e) => this.touchEnd(e)),
      on('contextmenu', (e) => e.preventDefault()),
    ];
    this.detach = () => offs.forEach((f) => f());
  }

  destroy() {
    this.detach();
  }

  private penNearby(): boolean {
    return (this.activeType === 'pen') || performance.now() - this.lastPenTime < PALM_GUARD_MS;
  }

  private down(e: PointerEvent) {
    this.lastPointerType = e.pointerType;
    if (e.pointerType === 'pen') this.lastPenTime = performance.now();
    if (e.pointerType === 'touch') {
      this.touchIds.add(e.pointerId);
      if (this.penNearby() || !this.opts.fingerDraws()) return;
      if (this.touchIds.size > 1) {
        // Segundo dedo: deja de dibujar y pasa a mover la página.
        if (this.activeType === 'touch') {
          this.cb.cancel();
          this.activeId = null;
          this.activeType = '';
        }
        return;
      }
    } else if (e.pointerType === 'mouse' && e.button !== 0) {
      return;
    }
    if (this.activeId !== null) {
      // Si escribía con el dedo y llega el lápiz, manda el lápiz.
      if (this.activeType === 'touch' && e.pointerType === 'pen') this.cb.cancel();
      else return;
    }

    let mode: StrokeMode | null = null;
    if (e.pointerType === 'pen' && ((e.buttons & 2) || (e.buttons & 32) || e.button === 5 || e.button === 2)) {
      const a = this.opts.penButton();
      if (a === 'undo') {
        this.cb.penButtonUndo();
        return;
      }
      if (a === 'eraser') mode = 'erase';
      else if (a === 'eraserPartial') mode = 'erasePartial';
    }
    const ok = this.cb.start(e.target as Element, pt(e), mode, e.pointerType);
    if (!ok) return;
    e.preventDefault();
    this.activeId = e.pointerId;
    this.activeType = e.pointerType;
    try {
      (e.target as Element).setPointerCapture(e.pointerId);
    } catch {
      /* no pasa nada */
    }
  }

  private moveEv(e: PointerEvent) {
    if (e.pointerType === 'pen') this.lastPenTime = performance.now();
    if (e.pointerId !== this.activeId) return;
    const list = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
    this.cb.move((list.length ? list : [e]).map(pt));
  }

  private up(e: PointerEvent) {
    if (e.pointerType === 'pen') this.lastPenTime = performance.now();
    if (e.pointerType === 'touch') this.touchIds.delete(e.pointerId);
    if (e.pointerId !== this.activeId) return;
    this.activeId = null;
    this.activeType = '';
    this.cb.end();
  }

  private cancelEv(e: PointerEvent) {
    if (e.pointerType === 'touch') this.touchIds.delete(e.pointerId);
    if (e.pointerId !== this.activeId) return;
    this.activeId = null;
    this.activeType = '';
    // Si el navegador cancela (p. ej. empezó un scroll), guardamos lo escrito igualmente.
    this.cb.end();
  }

  // --- Eventos táctiles: deciden si el navegador puede hacer scroll ---

  private isStylus(e: TouchEvent): boolean {
    for (const t of Array.from(e.changedTouches)) if ((t as any).touchType === 'stylus') return true;
    return this.lastPointerType === 'pen';
  }

  private touchStart(e: TouchEvent) {
    if (this.isStylus(e)) {
      e.preventDefault(); // el lápiz nunca hace scroll
      return;
    }
    if (this.penNearby()) {
      e.preventDefault(); // palma apoyada mientras se escribe
      return;
    }
    if (this.opts.fingerDraws()) {
      e.preventDefault();
      if (e.touches.length >= 2) this.twoFinger = mid(e.touches);
    }
  }

  private touchMove(e: TouchEvent) {
    if (this.isStylus(e) || this.penNearby()) {
      e.preventDefault();
      return;
    }
    if (this.opts.fingerDraws()) {
      e.preventDefault();
      if (e.touches.length >= 2) {
        const m = mid(e.touches);
        if (this.twoFinger) this.el.scrollBy(this.twoFinger.x - m.x, this.twoFinger.y - m.y);
        this.twoFinger = m;
      }
    }
  }

  private touchEnd(e: TouchEvent) {
    if (e.touches.length < 2) this.twoFinger = null;
  }
}

function pt(e: PointerEvent): InputPoint {
  return {
    clientX: e.clientX,
    clientY: e.clientY,
    pressure: e.pointerType === 'mouse' ? 0.5 : e.pressure || 0.5,
    time: e.timeStamp,
  };
}

function mid(t: TouchList) {
  return { x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2 };
}
