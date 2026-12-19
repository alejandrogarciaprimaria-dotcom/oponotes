// Temporizador para simular el examen (cuenta atrás) o cronómetro.

import { closePopovers, h, popover, toast } from '../dom';
import { icon } from '../icons';

export class Timer {
  el: HTMLElement;
  private end = 0; // cuenta atrás: hora de fin
  private startAt = 0; // cronómetro
  private pausedLeft = 0;
  private mode: 'off' | 'down' | 'up' = 'off';
  private paused = false;
  private tick = 0;

  constructor(private defaultMin: () => number, private saveDefault: (m: number) => void) {
    this.el = h('button', { class: 'timer-pill', hidden: true, title: 'Temporizador' });
    this.el.onclick = () => this.menu(this.el);
  }

  menu(anchor: HTMLElement) {
    const presets = [30, 60, 90, 120, 150];
    const list = h('div', { class: 'preset-list' });
    for (const m of presets) {
      const b = h('button', { class: `chip${m === this.defaultMin() ? ' on' : ''}` }, m < 60 ? `${m} min` : `${m / 60} h${m % 60 ? ` ${m % 60} min` : ''}`.replace('.5 h', ' h 30 min'));
      b.onclick = () => (closePopovers(), this.saveDefault(m), this.startDown(m));
      list.append(b);
    }
    const custom = h('input', { class: 'input', type: 'number', min: 1, max: 600, value: this.defaultMin(), 'aria-label': 'Minutos' }) as HTMLInputElement;
    const go = h('button', { class: 'btn small primary' }, 'Empezar');
    go.onclick = () => {
      const m = Math.max(1, Math.min(600, parseInt(custom.value, 10) || 60));
      closePopovers();
      this.saveDefault(m);
      this.startDown(m);
    };
    const body = h('div', { class: 'pop-body' },
      h('div', { class: 'pop-title' }, 'Cuenta atrás (simulacro de examen)'), list,
      h('div', { class: 'row' }, custom, h('span', { class: 'muted' }, 'minutos'), go),
      h('div', { class: 'pop-title' }, 'Otras opciones'),
      h('div', { class: 'row' },
        h('button', { class: 'btn small', onclick: () => (closePopovers(), this.startUp()), html: icon('timer', 16) + '<span>Cronómetro</span>' }),
        this.mode !== 'off' ? h('button', { class: 'btn small', onclick: () => (closePopovers(), this.togglePause()), html: icon(this.paused ? 'play' : 'pause', 16) + `<span>${this.paused ? 'Seguir' : 'Pausar'}</span>` }) : null,
        this.mode !== 'off' ? h('button', { class: 'btn small danger', onclick: () => (closePopovers(), this.stop()), html: icon('stop', 16) + '<span>Quitar</span>' }) : null));
    popover(anchor, body);
  }

  private startDown(min: number) {
    this.mode = 'down';
    this.paused = false;
    this.end = Date.now() + min * 60000;
    this.run();
  }
  private startUp() {
    this.mode = 'up';
    this.paused = false;
    this.startAt = Date.now();
    this.run();
  }
  private togglePause() {
    if (this.paused) {
      if (this.mode === 'down') this.end = Date.now() + this.pausedLeft;
      else this.startAt = Date.now() - this.pausedLeft;
      this.paused = false;
    } else {
      this.pausedLeft = this.mode === 'down' ? this.end - Date.now() : Date.now() - this.startAt;
      this.paused = true;
    }
    this.paint();
  }
  stop() {
    this.mode = 'off';
    clearInterval(this.tick);
    this.el.hidden = true;
  }
  private run() {
    clearInterval(this.tick);
    this.el.hidden = false;
    this.paint();
    this.tick = window.setInterval(() => this.paint(), 1000);
  }
  private paint() {
    let ms: number;
    if (this.paused) ms = this.pausedLeft;
    else ms = this.mode === 'down' ? this.end - Date.now() : Date.now() - this.startAt;
    if (this.mode === 'down' && ms <= 0 && !this.paused) {
      this.el.textContent = '¡Tiempo!';
      this.el.classList.add('alarm');
      clearInterval(this.tick);
      toast('Se ha acabado el tiempo', 6000);
      try {
        navigator.vibrate?.([300, 150, 300]);
        const ac = new AudioContext();
        const o = ac.createOscillator();
        o.frequency.value = 880;
        o.connect(ac.destination);
        o.start();
        o.stop(ac.currentTime + 0.6);
      } catch {
        /* sin sonido */
      }
      return;
    }
    this.el.classList.remove('alarm');
    const s = Math.max(0, Math.floor(ms / 1000));
    const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
    const t = `${hh ? hh + ':' : ''}${String(mm).padStart(hh ? 2 : 1, '0')}:${String(ss).padStart(2, '0')}`;
    this.el.innerHTML = icon(this.paused ? 'pause' : 'timer', 16) + `<span>${t}</span>`;
    this.el.classList.toggle('low', this.mode === 'down' && ms < 5 * 60000);
  }
  destroy() {
    clearInterval(this.tick);
  }
}
