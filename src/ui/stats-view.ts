// Estadísticas: caras y folios por cuaderno, por carpeta y totales; caras escritas
// cada día (por la hora del primer trazo de cada cara); objetivo diario y racha.

import * as repo from '../data/repo';
import type { Page } from '../data/types';
import { h, iconButton } from './dom';
import { go } from './router';

const dayKey = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Cara «escrita»: tiene al menos un trazo o texto. Su día es el de su primer trazo. */
export function writtenDay(p: Page): number | null {
  let t = Infinity;
  for (const s of p.strokes) t = Math.min(t, s.t0);
  for (const o of p.objects) if (o.type === 'text' || o.type === 'table') t = Math.min(t, o.t0);
  return isFinite(t) ? t : null;
}

export function computeStats(pages: Page[], goal: number, now = Date.now()) {
  const perDay = new Map<string, number>();
  for (const p of pages) {
    const t = writtenDay(p);
    if (t !== null) perDay.set(dayKey(t), (perDay.get(dayKey(t)) ?? 0) + 1);
  }
  // Racha: días seguidos (hasta hoy, o hasta ayer si hoy aún no se ha cumplido) con el objetivo cumplido.
  let streak = 0;
  if (goal > 0) {
    const d = new Date(now);
    if ((perDay.get(dayKey(d.getTime())) ?? 0) < goal) d.setDate(d.getDate() - 1);
    while ((perDay.get(dayKey(d.getTime())) ?? 0) >= goal) {
      streak++;
      d.setDate(d.getDate() - 1);
    }
  }
  let best = 0, run = 0;
  const days = [...perDay.keys()].sort();
  if (goal > 0 && days.length) {
    const d = new Date(days[0] + 'T12:00:00');
    const end = new Date(now);
    end.setHours(23, 59, 59);
    while (d <= end) {
      run = (perDay.get(dayKey(d.getTime())) ?? 0) >= goal ? run + 1 : 0;
      best = Math.max(best, run);
      d.setDate(d.getDate() + 1);
    }
  }
  return { perDay, streak, best, today: perDay.get(dayKey(now)) ?? 0 };
}

export async function renderStats(root: HTMLElement) {
  const settings = await repo.getSettings();
  const nbs = (await repo.listNotebooks()).filter((n) => n.deletedAt === null);
  const folders = await repo.listFolders();
  const pages = (await repo.listAllPages()).filter((p) => nbs.some((n) => n.id === p.notebookId));
  const paperNbs = nbs.filter((n) => n.kind !== 'infinite');
  const faces = (ids: Set<string>) => paperNbs.filter((n) => ids.has(n.id)).reduce((a, n) => a + n.pageIds.length, 0);
  const written = pages.filter((p) => writtenDay(p) !== null && p.kind !== 'infinite');
  const st = computeStats(written, settings.dailyGoal);
  const totalFaces = paperNbs.reduce((a, n) => a + n.pageIds.length, 0);

  const tile = (n: string, label: string, sub = '') => h('div', { class: 'stat-tile' }, h('strong', {}, n), h('span', {}, label), sub ? h('small', { class: 'muted' }, sub) : null);

  // Últimos 30 días.
  const W = 720, H = 200, n = 30, bw = W / n;
  const now = new Date();
  const vals: { k: string; v: number; d: Date }[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    vals.push({ k: dayKey(d.getTime()), v: st.perDay.get(dayKey(d.getTime())) ?? 0, d });
  }
  const max = Math.max(settings.dailyGoal, ...vals.map((x) => x.v), 1);
  const gy = H - 24 - ((H - 40) * settings.dailyGoal) / max;
  const bars = vals.map((x, i) => {
    const bh = ((H - 40) * x.v) / max;
    const ok = settings.dailyGoal > 0 && x.v >= settings.dailyGoal;
    const label = i % 5 === 4 || i === n - 1 ? `<text x="${i * bw + bw / 2}" y="${H - 6}" text-anchor="middle" class="ax">${x.d.getDate()}/${x.d.getMonth() + 1}</text>` : '';
    return `<rect x="${i * bw + 3}" y="${H - 24 - bh}" width="${bw - 6}" height="${bh}" rx="3" class="${ok ? 'bar ok' : 'bar'}"><title>${x.d.toLocaleDateString('es-ES')}: ${x.v} caras</title></rect>${x.v ? `<text x="${i * bw + bw / 2}" y="${H - 28 - bh}" text-anchor="middle" class="val">${x.v}</text>` : ''}${label}`;
  }).join('');
  const chart = h('div', { class: 'chart', html: `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Caras escritas cada día, últimos 30 días">${bars}${settings.dailyGoal ? `<line x1="0" x2="${W}" y1="${gy}" y2="${gy}" class="goal"/><text x="${W - 4}" y="${gy - 4}" text-anchor="end" class="ax">objetivo ${settings.dailyGoal}</text>` : ''}<line x1="0" x2="${W}" y1="${H - 24}" y2="${H - 24}" class="base"/></svg>` });

  const goalInput = h('input', { class: 'input num', type: 'number', min: 0, max: 50, value: settings.dailyGoal, 'aria-label': 'Objetivo diario de caras' }) as HTMLInputElement;
  goalInput.onchange = async () => {
    settings.dailyGoal = Math.max(0, Math.min(50, parseInt(goalInput.value, 10) || 0));
    await repo.saveSettings(settings);
    void renderStats(root);
  };

  const table = (rows: [string, number][]) => h('table', { class: 'stat-table' },
    h('thead', {}, h('tr', {}, h('th', {}, 'Nombre'), h('th', {}, 'Caras'), h('th', {}, 'Folios'))),
    h('tbody', {}, ...rows.sort((a, b) => b[1] - a[1]).map(([name, c]) => h('tr', {}, h('td', {}, name), h('td', {}, String(c)), h('td', {}, String(Math.ceil(c / 2)))))));

  const goal = settings.dailyGoal;
  const progress = goal ? Math.min(1, st.today / goal) : 0;
  root.replaceChildren(
    h('header', { class: 'topbar' }, iconButton('back', 'Volver', () => go('#/')), h('h1', {}, 'Estadísticas')),
    h('main', { class: 'settings stats' },
      h('section', { class: 'set-section' },
        h('div', { class: 'stat-tiles' },
          tile(String(totalFaces), 'caras en total', `${Math.ceil(totalFaces / 2)} folios`),
          tile(`${st.today}${goal ? ` / ${goal}` : ''}`, 'caras escritas hoy', goal ? (st.today >= goal ? '¡Objetivo cumplido!' : `Te faltan ${goal - st.today}`) : 'Sin objetivo'),
          tile(String(st.streak), st.streak === 1 ? 'día de racha' : 'días de racha', `Mejor racha: ${st.best}`),
          tile(String(written.length), 'caras escritas', `en ${paperNbs.length} cuadernos`)),
        goal ? h('div', { class: 'goal-bar' }, h('div', { style: `width:${progress * 100}%` })) : null,
        h('label', { class: 'field row' }, h('span', {}, 'Objetivo diario (caras)'), goalInput)),
      h('section', { class: 'set-section' }, h('h2', {}, 'Caras escritas cada día (últimos 30 días)'), chart,
        h('p', { class: 'muted small' }, 'Una cara cuenta el día en que escribiste en ella por primera vez.')),
      h('section', { class: 'set-section' }, h('h2', {}, 'Por carpeta'),
        table([...folders.map((f) => [f.name, faces(new Set(paperNbs.filter((n) => n.folderId === f.id).map((n) => n.id)))] as [string, number]),
          ['Sin carpeta', faces(new Set(paperNbs.filter((n) => !n.folderId).map((n) => n.id)))]])),
      h('section', { class: 'set-section' }, h('h2', {}, 'Por cuaderno'), table(paperNbs.map((n) => [n.title, n.pageIds.length] as [string, number]))),
    ));
}
