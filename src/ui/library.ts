// Biblioteca: lista de cuadernos, crear, renombrar, duplicar, papelera y copias.

import { backupFileName, buildBackup, importBackup } from '../data/backup';
import * as repo from '../data/repo';
import { COVER_COLORS, type Notebook, type TemplateId } from '../data/types';
import { TEMPLATE_NAMES, TEMPLATE_ORDER } from '../editor/templates';
import { pickFile, saveFile } from '../platform/files';
import {
  confirmDialog,
  formatDate,
  h,
  iconButton,
  openDialog,
  popupMenu,
  promptDialog,
  toast,
} from './dom';
import { icon } from './icons';
import { go } from './router';

let sortBy: 'recent' | 'name' = 'recent';
let query = '';

export async function renderLibrary(root: HTMLElement) {
  const settings = await repo.getSettings();
  const all = (await repo.listNotebooks()).filter((n) => n.deletedAt === null);
  const trashCount = (await repo.listNotebooks()).length - all.length;

  const grid = h('div', { class: 'grid' });
  const search = h('input', {
    class: 'input search',
    type: 'search',
    placeholder: 'Buscar cuaderno…',
    value: query,
    'aria-label': 'Buscar cuaderno',
  });
  search.addEventListener('input', () => {
    query = search.value;
    fill();
  });
  const sortSel = h(
    'select',
    { class: 'input small', 'aria-label': 'Ordenar' },
    h('option', { value: 'recent', selected: sortBy === 'recent' }, 'Recientes'),
    h('option', { value: 'name', selected: sortBy === 'name' }, 'Nombre'),
  );
  sortSel.addEventListener('change', () => {
    sortBy = sortSel.value as typeof sortBy;
    fill();
  });

  function fill() {
    grid.replaceChildren();
    grid.append(
      h(
        'button',
        { class: 'card new-card', onclick: () => newNotebookDialog() },
        h('div', { class: 'cover new', html: icon('plus', 40) }),
        h('div', { class: 'card-title' }, 'Nuevo cuaderno'),
      ),
    );
    const q = query.trim().toLocaleLowerCase('es');
    const list = all
      .filter((n) => !q || n.title.toLocaleLowerCase('es').includes(q) || n.cover.subtitle.toLocaleLowerCase('es').includes(q))
      .sort((a, b) => (sortBy === 'name' ? a.title.localeCompare(b.title, 'es') : b.updatedAt - a.updatedAt));
    for (const nb of list) grid.append(card(nb));
    if (!list.length && q) grid.append(h('p', { class: 'muted' }, 'No hay cuadernos con ese nombre.'));
  }

  const header = h(
    'header',
    { class: 'topbar lib-top' },
    h('div', { class: 'brand', html: `<img src="icons/icon.svg" alt="" width="30" height="30"><span>Oponotes</span>` }),
    h('div', { class: 'spacer' }),
    search,
    sortSel,
    iconButton('upload', 'Importar copia', () => doImport()),
    iconButton('download', 'Hacer copia de seguridad', () => doBackup()),
    h(
      'button',
      { class: 'icon-btn badge-wrap', title: 'Papelera', 'aria-label': 'Papelera', onclick: () => go('#/papelera'), html: icon('trash') },
      trashCount ? h('span', { class: 'badge' }, String(trashCount)) : null,
    ),
    iconButton('settings', 'Ajustes', () => go('#/ajustes')),
  );

  const main = h('main', { class: 'lib' });
  const days = settings.backupReminderDays;
  if (days > 0 && all.length && Date.now() - settings.lastBackupAt > days * 86400_000) {
    const last = settings.lastBackupAt ? `La última fue el ${formatDate(settings.lastBackupAt)}.` : 'Aún no has hecho ninguna.';
    main.append(
      h(
        'div',
        { class: 'banner' },
        h('span', {}, `Toca hacer una copia de seguridad. ${last}`),
        h('button', { class: 'btn primary', onclick: () => doBackup() }, 'Hacer copia ahora'),
      ),
    );
  }
  main.append(grid);
  root.replaceChildren(header, main);
  fill();
}

function card(nb: Notebook) {
  const caras = nb.pageIds.length;
  const more = iconButton('more', 'Opciones del cuaderno', (e) => {
    e.stopPropagation();
    popupMenu(more, [
      { label: 'Renombrar', icon: 'edit', action: () => rename(nb) },
      { label: 'Duplicar', icon: 'copy', action: () => duplicate(nb) },
      { label: 'Exportar copia de este cuaderno', icon: 'download', action: () => backupOne(nb) },
      { label: 'Mover a la papelera', icon: 'trash', danger: true, action: () => trash(nb) },
    ]);
  });
  return h(
    'div',
    { class: 'card', role: 'button', tabindex: 0, onclick: () => go(`#/cuaderno/${nb.id}`) },
    coverEl(nb),
    h(
      'div',
      { class: 'card-info' },
      h('div', {}, h('div', { class: 'card-title' }, nb.title), h('div', { class: 'card-meta' }, `${caras} ${caras === 1 ? 'cara' : 'caras'} · ${formatDate(nb.updatedAt)}`)),
      more,
    ),
  );
}

export function coverEl(nb: Pick<Notebook, 'title' | 'cover'>) {
  const c = h('div', { class: 'cover' });
  c.style.setProperty('--cover', nb.cover.color);
  c.append(h('div', { class: 'cover-label' }, h('strong', {}, nb.title), nb.cover.subtitle ? h('span', {}, nb.cover.subtitle) : null));
  return c;
}

async function rename(nb: Notebook) {
  const t = await promptDialog('Renombrar cuaderno', 'Nombre', nb.title);
  if (t === null) return;
  await repo.renameNotebook(nb.id, t);
  go('#/', true);
}

async function duplicate(nb: Notebook) {
  await repo.duplicateNotebook(nb.id);
  toast('Cuaderno duplicado');
  go('#/', true);
}

async function trash(nb: Notebook) {
  const ok = await confirmDialog('¿Mover a la papelera?', `«${nb.title}» irá a la papelera. Podrás recuperarlo desde allí.`, 'Mover a la papelera', true);
  if (!ok) return;
  await repo.trashNotebook(nb.id);
  toast('Movido a la papelera');
  go('#/', true);
}

export async function doBackup() {
  const data = await buildBackup();
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  await saveFile(blob, backupFileName('library'));
  const s = await repo.getSettings();
  s.lastBackupAt = Date.now();
  await repo.saveSettings(s);
  toast(`Copia creada: ${data.notebooks.length} ${data.notebooks.length === 1 ? "cuaderno" : "cuadernos"}`);
  if (location.hash === '' || location.hash === '#/') go('#/', true);
}

async function backupOne(nb: Notebook) {
  const data = await buildBackup(nb.id);
  await saveFile(new Blob([JSON.stringify(data)], { type: 'application/json' }), backupFileName('notebook', nb.title));
  toast('Copia del cuaderno creada');
}

async function doImport() {
  const file = await pickFile('.oponotes,.json,application/json');
  if (!file) return;
  try {
    const text = await file.text();
    let restoreSettings = false;
    if (text.includes('"kind":"library"')) {
      restoreSettings = await confirmDialog(
        'Importar copia',
        'Se añadirán los cuadernos de la copia (no se borra nada). ¿Quieres recuperar también los ajustes guardados en la copia?',
        'Sí, también los ajustes',
      );
    }
    const r = await importBackup(text, { restoreSettings });
    toast(`Importado${r.notebooks === 1 ? "" : "s"} ${r.notebooks} ${r.notebooks === 1 ? "cuaderno" : "cuadernos"} (${r.pages} caras)${r.copies ? `; ${r.copies} ya existían y se añadieron como copia` : ''}`, 4500);
    go('#/', true);
  } catch (e) {
    toast((e as Error).message, 5000);
  }
}

export async function newNotebookDialog() {
  let color = COVER_COLORS[0];
  const title = h('input', { class: 'input', type: 'text', placeholder: 'Ej.: Tema 5 · La evaluación' });
  const subtitle = h('input', { class: 'input', type: 'text', placeholder: 'Opcional' });
  const tpl = h('select', { class: 'input' }, ...TEMPLATE_ORDER.map((t) => h('option', { value: t }, TEMPLATE_NAMES[t])));
  const preview = coverEl({ title: 'Nuevo cuaderno', cover: { color, subtitle: '' } });
  preview.classList.add('preview');
  const refresh = () => {
    const n = coverEl({ title: title.value || 'Nuevo cuaderno', cover: { color, subtitle: subtitle.value } });
    n.classList.add('preview');
    body.querySelector('.cover')!.replaceWith(n);
  };
  title.addEventListener('input', refresh);
  subtitle.addEventListener('input', refresh);
  const swatches = h('div', { class: 'swatches' });
  for (const c of COVER_COLORS) {
    const b = h('button', { class: `swatch${c === color ? ' on' : ''}`, 'aria-label': `Color ${c}`, type: 'button' });
    b.style.background = c;
    b.onclick = () => {
      color = c;
      swatches.querySelectorAll('.swatch').forEach((s) => s.classList.remove('on'));
      b.classList.add('on');
      refresh();
    };
    swatches.append(b);
  }
  const body = h(
    'div',
    { class: 'new-nb' },
    preview,
    h(
      'div',
      { class: 'fields' },
      h('label', { class: 'field' }, h('span', {}, 'Título'), title),
      h('label', { class: 'field' }, h('span', {}, 'Subtítulo de la portada'), subtitle),
      h('div', { class: 'field' }, h('span', {}, 'Color de la portada'), swatches),
      h('label', { class: 'field' }, h('span', {}, 'Papel de las caras nuevas'), tpl),
    ),
  );
  const r = await openDialog('Nuevo cuaderno', body, [
    { label: 'Cancelar', value: 'no' },
    { label: 'Crear', kind: 'primary', value: 'ok' },
  ]);
  if (r !== 'ok') return;
  const nb = await repo.createNotebook({ title: title.value, subtitle: subtitle.value, color, template: tpl.value as TemplateId });
  go(`#/cuaderno/${nb.id}`);
}

// ---------- Papelera ----------

export async function renderTrash(root: HTMLElement) {
  const list = (await repo.listNotebooks()).filter((n) => n.deletedAt !== null).sort((a, b) => b.deletedAt! - a.deletedAt!);
  const main = h('main', { class: 'lib' });
  const header = h(
    'header',
    { class: 'topbar' },
    iconButton('back', 'Volver a la biblioteca', () => go('#/')),
    h('h1', {}, 'Papelera'),
    h('div', { class: 'spacer' }),
    list.length
      ? h('button', { class: 'btn danger', onclick: () => emptyTrash(list) }, 'Vaciar papelera')
      : null,
  );
  if (!list.length) main.append(h('p', { class: 'muted center' }, 'La papelera está vacía.'));
  const ul = h('div', { class: 'trash-list' });
  for (const nb of list) {
    ul.append(
      h(
        'div',
        { class: 'trash-item' },
        coverEl(nb),
        h('div', { class: 'grow' }, h('div', { class: 'card-title' }, nb.title), h('div', { class: 'card-meta' }, `${nb.pageIds.length} caras · borrado el ${formatDate(nb.deletedAt!)}`)),
        h('button', {
          class: 'btn',
          onclick: async () => {
            await repo.restoreNotebook(nb.id);
            toast('Cuaderno recuperado');
            go('#/papelera', true);
          },
          html: icon('restore', 18) + '<span>Recuperar</span>',
        }),
        h('button', {
          class: 'btn danger',
          onclick: async () => {
            if (!(await confirmDialog('¿Borrar para siempre?', `«${nb.title}» se borrará definitivamente. No se puede deshacer.`, 'Borrar para siempre', true))) return;
            await repo.deleteNotebookForever(nb.id);
            go('#/papelera', true);
          },
          html: icon('trash', 18) + '<span>Borrar</span>',
        }),
      ),
    );
  }
  main.append(ul);
  root.replaceChildren(header, main);
}

async function emptyTrash(list: Notebook[]) {
  if (!(await confirmDialog('¿Vaciar la papelera?', `Se borrarán para siempre ${list.length} cuadernos. No se puede deshacer.`, 'Vaciar', true))) return;
  for (const nb of list) await repo.deleteNotebookForever(nb.id);
  go('#/papelera', true);
}
