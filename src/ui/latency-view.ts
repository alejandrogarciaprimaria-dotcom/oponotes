// Prueba de fluidez del lápiz. Mide, en tu propia tablet:
//  - cuántos puntos por segundo entrega el lápiz (frecuencia),
//  - cuánto tarda la app desde que el lápiz toca hasta que pinta el fotograma (retardo de software).
// El retardo de la pantalla en sí (hardware) no se puede medir desde una web y se suma aparte.

import { h, iconButton, toast } from './dom';
import { go, onLeave } from './router';

export function renderLatency(root: HTMLElement) {
  const canvas = h('canvas', { class: 'lat-canvas' });
  const out = h('div', { class: 'lat-out' }, 'Escribe con el lápiz en la zona blanca durante unos 10 segundos (frases, curvas, garabatos).');
  const header = h(
    'header',
    { class: 'topbar' },
    iconButton('back', 'Volver', () => go('#/ajustes')),
    h('h1', {}, 'Prueba del lápiz'),
    h('div', { class: 'spacer' }),
    h('button', { class: 'btn', onclick: () => reset() }, 'Empezar de nuevo'),
    h('button', { class: 'btn primary', onclick: () => copy() }, 'Copiar resultado'),
  );
  const btnLog = h('div', { class: 'lat-out btn-log' }, 'BOTÓN DEL LÁPIZ: acerca el lápiz a la pantalla SIN tocarla y pulsa su botón. Luego pulsa el botón mientras tocas la pantalla. Aquí aparecerá lo que recibe la app.');
  const btnEvents: string[] = [];
  const logPen = (msg: string) => {
    btnEvents.push(`${new Date().toLocaleTimeString()} ${msg}`);
    if (btnEvents.length > 12) btnEvents.shift();
    btnLog.textContent = 'BOTÓN DEL LÁPIZ (lo más reciente arriba):\n' + [...btnEvents].reverse().join('\n');
  };
  let lastButtons = -1;
  const penWatch = (e: PointerEvent) => {
    if (e.pointerType !== 'pen') return;
    if (e.buttons === lastButtons && e.type !== 'pointerdown' && e.type !== 'pointerup') return;
    lastButtons = e.buttons;
    logPen(`${e.type} · button=${e.button} · buttons=${e.buttons}`);
  };
  const keyWatch = (e: KeyboardEvent) => logPen(`tecla ${e.type} · key=${e.key} · code=${e.code} · keyCode=${e.keyCode}`);
  for (const t of ['pointerdown', 'pointerup', 'pointermove', 'pointerover', 'pointerenter'] as const) window.addEventListener(t, penWatch, true);
  window.addEventListener('keydown', keyWatch, true);
  window.addEventListener('keyup', keyWatch, true);
  root.replaceChildren(header, h('main', { class: 'lat' }, out, btnLog, canvas));

  const ctx = canvas.getContext('2d', { desynchronized: true, alpha: false }) as CanvasRenderingContext2D;
  const desync = !!(ctx.getContextAttributes?.() as any)?.desynchronized;
  const dpr = window.devicePixelRatio || 1;
  function size() {
    const r = canvas.getBoundingClientRect();
    canvas.width = r.width * dpr;
    canvas.height = r.height * dpr;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  requestAnimationFrame(size);

  let handlerDelays: number[] = [];
  let frameDelays: number[] = [];
  let samples = 0;
  let firstT = 0;
  let lastT = 0;
  let pending: number[] = [];
  let last: [number, number] | null = null;
  let types = new Set<string>();
  let pressures = new Set<number>();

  function reset() {
    handlerDelays = [];
    frameDelays = [];
    samples = 0;
    firstT = lastT = 0;
    types = new Set();
    pressures = new Set();
    size();
    out.textContent = 'Escribe con el lápiz en la zona blanca durante unos 10 segundos.';
  }

  canvas.style.touchAction = 'none';
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    last = null;
    types.add(e.pointerType);
  });
  canvas.addEventListener('pointerup', () => {
    last = null;
    report();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!e.buttons) return;
    const now = performance.now();
    handlerDelays.push(now - e.timeStamp);
    const list = e.getCoalescedEvents?.() ?? [e];
    const r = canvas.getBoundingClientRect();
    ctx.strokeStyle = '#1F3A5F';
    ctx.lineWidth = 2 * dpr;
    ctx.lineCap = 'round';
    for (const c of list.length ? list : [e]) {
      samples++;
      if (!firstT) firstT = c.timeStamp;
      lastT = c.timeStamp;
      pressures.add(Math.round(c.pressure * 100));
      const p: [number, number] = [(c.clientX - r.left) * dpr, (c.clientY - r.top) * dpr];
      if (last) {
        ctx.beginPath();
        ctx.moveTo(last[0], last[1]);
        ctx.lineTo(p[0], p[1]);
        ctx.stroke();
      }
      last = p;
    }
    pending.push(e.timeStamp);
    if (pending.length === 1) {
      requestAnimationFrame((ft) => {
        for (const t of pending) frameDelays.push(ft - t);
        pending = [];
      });
    }
  });

  const pct = (a: number[], q: number) => {
    if (!a.length) return 0;
    const s = [...a].sort((x, y) => x - y);
    return s[Math.min(s.length - 1, Math.floor(q * s.length))];
  };

  function result() {
    const hz = lastT > firstT ? (samples / ((lastT - firstT) / 1000)) : 0;
    const med = pct(frameDelays, 0.5);
    const p95 = pct(frameDelays, 0.95);
    let verdict = 'Aún no hay datos suficientes.';
    if (frameDelays.length > 100) {
      if (med <= 20 && p95 <= 35) verdict = 'MUY FLUIDO: la versión web es suficiente.';
      else if (med <= 32 && p95 <= 50) verdict = 'ACEPTABLE: se puede usar; el APK podría mejorarlo un poco.';
      else verdict = 'LENTO: conviene probar la versión APK o una versión nativa.';
    }
    return {
      text:
        `Resultado: ${verdict}\n` +
        `• Retardo hasta pintar (mediana): ${med.toFixed(1)} ms  (95 %: ${p95.toFixed(1)} ms)\n` +
        `• Retardo hasta recibir el punto (mediana): ${pct(handlerDelays, 0.5).toFixed(1)} ms\n` +
        `• Puntos por segundo del lápiz: ${hz.toFixed(0)}\n` +
        `• Modo de baja latencia del navegador: ${desync ? 'activado' : 'no disponible'}\n` +
        `• Niveles de presión distintos detectados: ${pressures.size}\n` +
        `• Tipo de entrada: ${[...types].join(', ') || '—'}\n` +
        `• Puntos al instante (pointerrawupdate): ${'onpointerrawupdate' in window ? 'sí' : 'no'} · Predicción: ${typeof PointerEvent !== 'undefined' && 'getPredictedEvents' in PointerEvent.prototype ? 'sí' : 'no'}\n` +
        `• Pantalla: ${screen.width}×${screen.height} a ${dpr}x · ${navigator.userAgent}\n` +
        `• Botón del lápiz:\n  ${btnEvents.slice(-8).join('\n  ') || 'sin datos'}`,
      verdict,
    };
  }

  function report() {
    out.textContent = result().text;
  }

  async function copy() {
    const t = result().text;
    try {
      await navigator.clipboard.writeText(t);
      toast('Resultado copiado. Pégamelo en el chat.');
    } catch {
      toast('No se pudo copiar; haz una captura de pantalla.');
    }
  }

  const onResize = () => size();
  window.addEventListener('resize', onResize);
  onLeave(() => {
    window.removeEventListener('resize', onResize);
    for (const t of ['pointerdown', 'pointerup', 'pointermove', 'pointerover', 'pointerenter'] as const) window.removeEventListener(t, penWatch, true);
    window.removeEventListener('keydown', keyWatch, true);
    window.removeEventListener('keyup', keyWatch, true);
  });
}
