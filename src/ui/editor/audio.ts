// Audio sincronizado: graba mientras escribes (hasta 120 minutos). Al reproducir,
// lo que aún no se había escrito en ese momento se ve tenue y va apareciendo.
// Tocar un trazo con el lápiz durante la reproducción salta a ese momento.

import * as repo from '../../data/repo';
import { uid, type Recording, type Stroke } from '../../data/types';
import { pickFile, safeFileName, saveFile } from '../../platform/files';
import { confirmDialog, formatDate, h, popover, promptDialog, toast } from '../dom';
import { icon } from '../icons';
import type { Ed } from './ctx';

const MAX_MS = 120 * 60 * 1000;

const fmt = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
  return `${hh ? hh + ':' : ''}${String(mm).padStart(hh ? 2 : 1, '0')}:${String(ss).padStart(2, '0')}`;
};

export class AudioTool {
  /** Botón de la barra (grabar / parar). */
  pill: HTMLElement;
  player: HTMLElement;
  private rec: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private recStart = 0;
  private recTimer = 0;
  private audio = new Audio();
  private current: Recording | null = null;
  private url = '';
  private raf = 0;
  private lastUntil = 0;

  constructor(private ed: Ed) {
    this.pill = h('button', { class: 'rec-pill', hidden: true, title: 'Parar la grabación' });
    this.pill.onclick = () => this.stop();
    this.player = h('div', { class: 'audio-player no-ink', hidden: true });
    this.audio.addEventListener('ended', () => this.paintPlayer());
    this.audio.addEventListener('pause', () => this.paintPlayer());
    this.audio.addEventListener('play', () => (this.paintPlayer(), this.loop()));
  }

  get recording() {
    return !!this.rec;
  }
  get active() {
    return !!this.current;
  }

  async start() {
    if (this.rec) return this.stop();
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') return toast('Este dispositivo no permite grabar audio aquí');
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      return toast('No hay permiso para usar el micrófono. Actívalo en los ajustes de Android para Oponotes.', 6000);
    }
    const mime = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm'].find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
    const rec = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 48000 } : undefined);
    this.chunks = [];
    rec.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      void this.save(rec.mimeType || mime || 'audio/webm');
    };
    rec.start(10000);
    this.rec = rec;
    this.recStart = Date.now();
    this.pill.hidden = false;
    const paint = () => {
      const ms = Date.now() - this.recStart;
      this.pill.innerHTML = `<span class="rec-dot"></span><span>${fmt(ms)}</span>` + icon('stop', 16);
      if (ms >= MAX_MS) {
        toast('Se ha llegado al máximo de 120 minutos de grabación');
        this.stop();
      }
    };
    paint();
    this.recTimer = window.setInterval(paint, 1000);
    this.ed.refreshToolbar();
    toast('Grabando. Lo que escribas quedará sincronizado con el audio.');
  }

  stop() {
    if (!this.rec) return;
    clearInterval(this.recTimer);
    this.rec.stop();
    this.rec = null;
    this.pill.hidden = true;
    this.ed.refreshToolbar();
  }

  private async save(mime: string) {
    const blob = new Blob(this.chunks, { type: mime });
    this.chunks = [];
    if (!blob.size) return;
    const ext = mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : 'webm';
    const name = `Grabación ${new Date(this.recStart).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`;
    const a = await repo.putAsset('audio', blob, `${name}.${ext}`);
    const r: Recording = { id: uid(), v: 3, notebookId: this.ed.nb.id, asset: a.id, name, startedAt: this.recStart, duration: Date.now() - this.recStart, createdAt: Date.now() };
    await repo.saveRecording(r);
    toast('Grabación guardada. Ábrela desde el botón del micrófono › Grabaciones.');
  }

  /** Menú del micrófono: grabar y lista de grabaciones del cuaderno. */
  async menu(anchor: HTMLElement) {
    const list = await repo.listRecordings(this.ed.nb.id);
    list.sort((a, b) => b.startedAt - a.startedAt);
    const body = h('div', { class: 'pop-body rec-pop' });
    const recBtn = h('button', { class: `btn ${this.rec ? 'danger' : 'primary'}`, html: icon(this.rec ? 'stop' : 'mic', 18) + `<span>${this.rec ? 'Parar la grabación' : 'Grabar ahora'}</span>` });
    recBtn.onclick = () => {
      document.querySelectorAll('.popover').forEach((p) => p.remove());
      void (this.rec ? this.stop() : this.start());
    };
    const imp = h('button', { class: 'btn small', html: icon('upload', 16) + '<span>Importar audio</span>' });
    imp.onclick = async () => {
      const f = await pickFile('audio/*');
      if (!f) return;
      const a = await repo.putAsset('audio', f, f.name);
      const dur = await new Promise<number>((res) => {
        const el = new Audio(URL.createObjectURL(f));
        el.onloadedmetadata = () => res(isFinite(el.duration) ? el.duration * 1000 : 0);
        el.onerror = () => res(0);
      });
      // Un audio importado no está sincronizado: se toma como si empezara ahora.
      await repo.saveRecording({ id: uid(), v: 3, notebookId: this.ed.nb.id, asset: a.id, name: f.name.replace(/\.[^.]+$/, ''), startedAt: 0, duration: dur, createdAt: Date.now() });
      toast('Audio importado');
      void this.menu(anchor);
    };
    const rows = list.map((r) => {
      const row = h('div', { class: 'rec-row' });
      const play = h('button', { class: 'icon-btn sm', title: 'Reproducir', 'aria-label': `Reproducir ${r.name}`, html: icon('play', 18) });
      play.onclick = () => {
        document.querySelectorAll('.popover').forEach((p) => p.remove());
        void this.open(r);
      };
      const more = h('div', { class: 'rec-actions' },
        h('button', { class: 'icon-btn sm', title: 'Cambiar nombre', html: icon('edit', 16), onclick: async () => {
          const v = await promptDialog('Nombre de la grabación', 'Nombre', r.name);
          if (v?.trim()) {
            r.name = v.trim();
            await repo.saveRecording(r);
          }
        } }),
        h('button', { class: 'icon-btn sm', title: 'Exportar el audio', html: icon('download', 16), onclick: async () => {
          const a = await repo.getAsset(r.asset);
          if (a) await saveFile(a.blob, `${safeFileName(r.name)}.${a.name.split('.').pop() || 'webm'}`);
        } }),
        h('button', { class: 'icon-btn sm danger', title: 'Borrar', html: icon('trash', 16), onclick: async () => {
          if (!(await confirmDialog('¿Borrar la grabación?', `«${r.name}» se borrará para siempre. Lo escrito no se toca.`, 'Borrar', true))) return;
          if (this.current?.id === r.id) this.close();
          await repo.deleteRecording(r);
          row.remove();
        } }),
      );
      row.append(play, h('div', { class: 'rec-info' }, h('strong', {}, r.name), h('small', { class: 'muted' }, `${fmt(r.duration)}${r.startedAt ? ' · ' + formatDate(r.startedAt) : ' · importado'}`)), more);
      return row;
    });
    body.append(
      h('div', { class: 'row' }, recBtn, imp),
      h('div', { class: 'pop-title' }, `Grabaciones de este cuaderno (${list.length})`),
      ...(rows.length ? rows : [h('p', { class: 'muted small' }, 'Aún no hay grabaciones. Pulsa «Grabar ahora» y escribe: luego podrás ver cómo se escribió cada cosa mientras escuchas.')]),
    );
    popover(anchor, body, 'wide-pop');
  }

  async open(r: Recording) {
    const a = await repo.getAsset(r.asset);
    if (!a) return toast('No se encuentra el archivo de audio');
    this.close();
    this.current = r;
    this.url = URL.createObjectURL(a.blob);
    this.audio.src = this.url;
    this.audio.playbackRate = 1;
    this.player.hidden = false;
    this.paintPlayer();
    void this.audio.play().catch(() => {});
  }

  close() {
    cancelAnimationFrame(this.raf);
    this.audio.pause();
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = '';
    this.current = null;
    this.player.hidden = true;
    this.setUntil(null);
  }

  private setUntil(t: number | null) {
    for (const v of this.ed.views.values()) {
      if (v.until === t) continue;
      v.until = t;
      v.redraw();
    }
  }

  private loop() {
    cancelAnimationFrame(this.raf);
    const step = () => {
      if (!this.current || this.audio.paused) return;
      const now = performance.now();
      if (now - this.lastUntil > 250) {
        this.lastUntil = now;
        if (this.current.startedAt) this.setUntil(this.current.startedAt + this.audio.currentTime * 1000);
        this.paintTime();
      }
      this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }

  private seekBar = h('input', { type: 'range', min: 0, max: 1000, value: 0, class: 'seek', 'aria-label': 'Posición' }) as HTMLInputElement;
  private timeEl = h('span', { class: 'time' });

  private paintTime() {
    const d = this.audio.duration && isFinite(this.audio.duration) ? this.audio.duration * 1000 : this.current?.duration ?? 0;
    const t = this.audio.currentTime * 1000;
    this.seekBar.value = String(d ? Math.round((t / d) * 1000) : 0);
    this.timeEl.textContent = `${fmt(t)} / ${fmt(d)}`;
  }

  private paintPlayer() {
    if (!this.current) return;
    const playing = !this.audio.paused;
    const pp = h('button', { class: 'icon-btn', title: playing ? 'Pausar' : 'Reproducir', html: icon(playing ? 'pause' : 'play', 22) });
    pp.onclick = () => void (this.audio.paused ? this.audio.play() : this.audio.pause());
    const back = h('button', { class: 'icon-btn', title: 'Atrás 10 s', html: icon('left', 20) });
    back.onclick = () => ((this.audio.currentTime = Math.max(0, this.audio.currentTime - 10)), this.tickNow());
    const fwd = h('button', { class: 'icon-btn', title: 'Adelante 10 s', html: icon('right', 20) });
    fwd.onclick = () => ((this.audio.currentTime += 10), this.tickNow());
    const speed = h('button', { class: 'chip' }, `${this.audio.playbackRate}×`);
    speed.onclick = () => {
      const rates = [0.75, 1, 1.25, 1.5, 2];
      this.audio.playbackRate = rates[(rates.indexOf(this.audio.playbackRate) + 1) % rates.length];
      speed.textContent = `${this.audio.playbackRate}×`;
    };
    this.seekBar.oninput = () => {
      const d = this.audio.duration && isFinite(this.audio.duration) ? this.audio.duration : (this.current?.duration ?? 0) / 1000;
      this.audio.currentTime = (parseInt(this.seekBar.value, 10) / 1000) * d;
      this.tickNow();
    };
    const close = h('button', { class: 'icon-btn', title: 'Cerrar el reproductor', html: icon('close', 20) });
    close.onclick = () => this.close();
    this.player.replaceChildren(
      h('div', { class: 'ap-name' }, icon('music', 16), h('span', {}, this.current.name)),
      back, pp, fwd, this.seekBar, this.timeEl, speed, close,
    );
    this.paintTime();
  }

  private tickNow() {
    if (this.current?.startedAt) this.setUntil(this.current.startedAt + this.audio.currentTime * 1000);
    this.paintTime();
  }

  /** Salta al momento en que se escribió un trazo (si es de esta grabación). */
  seekToStroke(s: Stroke): boolean {
    const r = this.current;
    if (!r || !r.startedAt) return false;
    const t = (s.t0 - r.startedAt) / 1000;
    if (t < 0 || t * 1000 > r.duration + 2000) {
      toast('Eso no se escribió durante esta grabación');
      return true;
    }
    this.audio.currentTime = Math.max(0, t - 1);
    void this.audio.play().catch(() => {});
    this.tickNow();
    return true;
  }

  destroy() {
    this.stop();
    this.close();
  }
}
