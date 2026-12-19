// Biblioteca: barra lateral (Todos, Recientes, Favoritos, Papelera, Carpetas, Etiquetas),
// cuadrícula de cuadernos, botón ＋ flotante, copias de seguridad.

import { backupFileName, buildBackupBlob, importBackup, readBackup } from '../data/backup';
import * as repo from '../data/repo';
import { COVER_COLORS, TAG_COLORS, type Folder, type Notebook, type Page } from '../data/types';
import { autoSync } from '../platform/drive';
import { pickFile, saveFile } from '../platform/files';
import { confirmDialog, formatDate, h, iconButton, openDialog, popupMenu, promptDialog, toast } from './dom';
import { icon } from './icons';
import { importImages, importPdf, webPageHelp } from './importers';
import { newNotebookDialog } from './new-notebook';
import { go } from './router';

export type LibView =
  | { kind: 'all' }
  | { kind: 'recent' }
  | { kind: 'favorites' }
  | { kind: 'trash' }
  | { kind: 'folder'; id: string }
  | { kind: 'tag'; name: string };

let sortBy: 'updated' | 'name' | 'created' = 'updated';
let query = '';
let kindFilter: 'all' | Notebook['kind'] = 'all';
let searchContent = true;
let sideOpen = window.innerWidth > 900;

export const renderLibrary = (root: HTMLElement) => renderLib(root, { kind: 'all' });
export const renderRecent = (root: HTMLElement) => renderLib(root, { kind: 'recent' });
export const renderFavorites = (root: HTMLElement) => renderLib(root, { kind: 'favorites' });
export const renderTrash = (root: HTMLElement) => renderLib(root, { kind: 'trash' });
export const renderFolder = (root: HTMLElement, [id]: string[]) => renderLib(root, { kind: 'folder', id });
export const renderTag = (root: HTMLElement, [name]: string[]) => renderLib(root, { kind: 'tag', name });

function hashOf(v: LibView) {
  switch (v.kind) {
    case 'all': return '#/';
    case 'recent': return '#/recientes';
    case 'favorites': return '#/favoritos';
    case 'trash': return '#/papelera';
    case 'folder': return `#/carpeta/${v.id}`;
    case 'tag': return `#/etiqueta/${encodeURIComponent(v.name)}`;
  }
}

const reload = () => go(location.hash || '#/', true);

async function renderLib(root: HTMLElement, view: LibView) {
  const settings = await repo.getSettings();
  const everything = await repo.listNotebooks();
  const live = everything.filter((n) => n.deletedAt === null);
  const trashed = everything.filter((n) => n.deletedAt !== null);
  const folders = await repo.listFolders();
  const tags = await repo.listTags();
  const folderById = new Map(folders.map((f) => [f.id, f]));

  // ---------- Barra lateral ----------
  const navItem = (v: LibView, label: string, ico: string, count?: number, color?: string) => {
    const on = hashOf(v) === hashOf(view);
    const b = h(
      'button',
      { class: `nav-item${on ? ' on' : ''}`, onclick: () => (window.innerWidth <= 900 && (sideOpen = false), go(hashOf(v))) },
      h('span', { class: 'nav-ico', html: icon(ico, 20) }),
      h('span', { class: 'nav-label' }, label),
      count !== undefined ? h('span', { class: 'nav-count' }, String(count)) : null,
    );
    if (color) (b.querySelector('.nav-ico') as HTMLElement).style.color = color;
    return b;
  };

  const folderItems = folders.map((f) => {
    const item = navItem({ kind: 'folder', id: f.id }, f.name, 'folder', live.filter((n) => n.folderId === f.id).length, f.color);
    const more = iconButton('more', `Opciones de la carpeta ${f.name}`, (e) => {
      e.stopPropagation();
      popupMenu(more, [
        { label: 'Renombrar', icon: 'edit', action: () => renameFolder(f) },
        { label: 'Cambiar color', icon: 'palette', action: () => recolorFolder(f) },
        { label: 'Borrar carpeta', icon: 'trash', danger: true, action: () => deleteFolder(f, view) },
      ]);
    });
    more.classList.add('nav-more');
    item.append(more);
    return item;
  });

  const side = h(
    'aside',
    { class: `side${sideOpen ? ' open' : ''}` },
    h('div', { class: 'brand', html: `<img src="icons/icon.svg" alt="" width="30" height="30"><span>Oponotes</span>` }),
    h(
      'nav',
      { class: 'nav' },
      navItem({ kind: 'all' }, 'Todos los cuadernos', 'books', live.length),
      navItem({ kind: 'recent' }, 'Recientes', 'clock'),
      navItem({ kind: 'favorites' }, 'Favoritos', 'star', live.filter((n) => n.favorite).length),
      navItem({ kind: 'trash' }, 'Papelera', 'trash', trashed.length),
      h('button', { class: 'nav-item', onclick: () => go('#/estadisticas'), html: `<span class="nav-ico">${icon('chart', 20)}</span><span class="nav-label">Estadísticas</span>` }),
    ),
    h('div', { class: 'nav-head' }, h('span', {}, 'Carpetas'), iconButton('plus', 'Nueva carpeta', () => newFolder())),
    h('nav', { class: 'nav' }, ...folderItems, folders.length ? null : h('p', { class: 'muted small pad' }, 'Aún no hay carpetas.')),
    h('div', { class: 'nav-head' }, h('span', {}, 'Etiquetas')),
    h(
      'nav',
      { class: 'nav' },
      ...tags.map((t) => navItem({ kind: 'tag', name: t.name }, t.name, 'tag', t.count, settings.tagColors[t.name] ?? TAG_COLORS[0])),
      tags.length ? null : h('p', { class: 'muted small pad' }, 'Añade etiquetas desde el menú ⋯ de cada cuaderno.'),
    ),
    h('div', { class: 'spacer' }),
    h(
      'div',
      { class: 'side-foot' },
      h('button', { class: 'nav-item', onclick: () => doImport(), html: icon('upload', 20) + '<span class="nav-label">Importar copia</span>' }),
      h('button', { class: 'nav-item', onclick: () => doBackup(), html: icon('download', 20) + '<span class="nav-label">Hacer copia de seguridad</span>' }),
      h('button', { class: 'nav-item', onclick: () => go('#/ajustes'), html: icon('settings', 20) + '<span class="nav-label">Ajustes</span>' }),
    ),
  );

  // ---------- Contenido ----------
  let title = 'Todos los cuadernos';
  let list = live;
  if (view.kind === 'recent') {
    title = 'Recientes';
    list = [...live].sort((a, b) => b.openedAt - a.openedAt).slice(0, 24);
  } else if (view.kind === 'favorites') {
    title = 'Favoritos';
    list = live.filter((n) => n.favorite);
  } else if (view.kind === 'trash') {
    title = 'Papelera';
    list = trashed;
  } else if (view.kind === 'folder') {
    const f = folderById.get(view.id);
    if (!f) return go('#/');
    title = f.name;
    list = live.filter((n) => n.folderId === f.id);
  } else if (view.kind === 'tag') {
    title = `Etiqueta: ${view.name}`;
    list = live.filter((n) => n.tags.includes(view.name));
  }

  const grid = h('div', { class: 'grid' });
  const search = h('input', { class: 'input search', type: 'search', placeholder: 'Buscar en títulos, etiquetas, textos y escritura reconocida…', value: query, 'aria-label': 'Buscar' });
  search.addEventListener('input', () => {
    query = search.value;
    fill();
  });
  const sortSel = h(
    'select',
    { class: 'input small', 'aria-label': 'Ordenar' },
    h('option', { value: 'updated', selected: sortBy === 'updated' }, 'Modificados'),
    h('option', { value: 'name', selected: sortBy === 'name' }, 'Nombre'),
    h('option', { value: 'created', selected: sortBy === 'created' }, 'Creación'),
  );
  const kindSel = h(
    'select',
    { class: 'input small', 'aria-label': 'Tipo de cuaderno' },
    ...([['all', 'Todos los tipos'], ['paper', 'Cuadernos de caras'], ['infinite', 'Lienzos infinitos'], ['pdf', 'PDF importados']] as const).map(([v, l]) =>
      h('option', { value: v, selected: kindFilter === v }, l)),
  ) as HTMLSelectElement;
  kindSel.addEventListener('change', () => {
    kindFilter = kindSel.value as typeof kindFilter;
    fill();
  });
  const contentChk = h('input', { type: 'checkbox', checked: searchContent }) as HTMLInputElement;
  contentChk.onchange = () => ((searchContent = contentChk.checked), fill());
  const contentBox = h('div', { class: 'content-results' });
  let allPages: Page[] | null = null;
  let searchSeq = 0;
  async function searchInside(q: string, nbs: Notebook[]) {
    const seq = ++searchSeq;
    contentBox.replaceChildren();
    if (!q || !searchContent || view.kind === 'trash') return;
    allPages ??= await repo.listAllPages();
    if (seq !== searchSeq) return;
    const byNb = new Map(nbs.map((n) => [n.id, n]));
    const hits: { nb: Notebook; index: number; snippet: string }[] = [];
    for (const p of allPages) {
      const nb = byNb.get(p.notebookId);
      if (!nb) continue;
      const texts = [
        ...p.objects.map((o) => (o.type === 'text' ? o.text : o.type === 'table' ? o.cells.flat().join(' · ') : '')),
        p.ocr?.text ?? '',
      ];
      for (const t of texts) {
        const i = t.toLocaleLowerCase('es').indexOf(q);
        if (i < 0) continue;
        const a = Math.max(0, i - 40);
        hits.push({ nb, index: nb.pageIds.indexOf(p.id), snippet: (a ? '…' : '') + t.slice(a, i + q.length + 60).replace(/\s+/g, ' ') + '…' });
        break;
      }
      if (hits.length >= 60) break;
    }
    if (!hits.length) return;
    contentBox.append(h('h2', { class: 'section-title' }, `Dentro de los cuadernos (${hits.length})`));
    for (const hit of hits) {
      const row = h('button', { class: 'hit', onclick: async () => {
        await repo.updateNotebook(hit.nb.id, { lastPageIndex: Math.max(0, hit.index) }, false);
        go(`#/cuaderno/${hit.nb.id}`);
      } }, h('strong', {}, `${hit.nb.title} · cara ${hit.index + 1}`), h('span', { class: 'muted small' }, hit.snippet));
      contentBox.append(row);
    }
  }
  sortSel.addEventListener('change', () => {
    sortBy = sortSel.value as typeof sortBy;
    fill();
  });

  function fill() {
    grid.replaceChildren();
    const q = query.trim().toLocaleLowerCase('es');
    const match = (n: Notebook) =>
      !q ||
      [n.title, n.cover.subtitle, ...n.tags, folderById.get(n.folderId ?? '')?.name ?? ''].some((s) => s.toLocaleLowerCase('es').includes(q));
    let items = list.filter((n) => kindFilter === 'all' || (n.kind ?? 'paper') === kindFilter).filter(match);
    void searchInside(q, list.filter((n) => kindFilter === 'all' || (n.kind ?? 'paper') === kindFilter));
    if (view.kind !== 'recent') {
      items = items.sort((a, b) =>
        sortBy === 'name' ? a.title.localeCompare(b.title, 'es') : sortBy === 'created' ? b.createdAt - a.createdAt : b.updatedAt - a.updatedAt,
      );
    }
    if (view.kind === 'all' && !q) {
      for (const f of folders) grid.append(folderCard(f, live.filter((n) => n.folderId === f.id).length));
    }
    for (const nb of items) grid.append(view.kind === 'trash' ? trashCard(nb) : card(nb, folderById, settings.tagColors));
    if (!grid.children.length) {
      grid.append(
        h(
          'div',
          { class: 'empty' },
          h('div', { html: icon(view.kind === 'trash' ? 'trash' : 'books', 46) }),
          h('p', {}, q ? 'No hay nada que coincida con la búsqueda.' : view.kind === 'trash' ? 'La papelera está vacía.' : 'Aquí aún no hay cuadernos. Pulsa ＋ para crear uno.'),
        ),
      );
    }
  }

  const head = h(
    'header',
    { class: 'lib-head' },
    iconButton('sidebar', 'Mostrar u ocultar la barra lateral', () => {
      sideOpen = !sideOpen;
      side.classList.toggle('open', sideOpen);
      scrim.hidden = !(sideOpen && window.innerWidth <= 900);
    }),
    h('h1', {}, title),
    h('div', { class: 'spacer' }),
    search,
    h('label', { class: 'check inline', title: 'Buscar también dentro de las caras' }, contentChk, h('span', {}, 'Contenido')),
    kindSel,
    sortSel,
    view.kind === 'trash' && list.length ? h('button', { class: 'btn danger', onclick: () => emptyTrash(list) }, 'Vaciar papelera') : null,
  );

  const main = h('main', { class: 'lib-main' }, head);
  const days = settings.backupReminderDays;
  if (days > 0 && live.length && Date.now() - settings.lastBackupAt > days * 86400_000) {
    const last = settings.lastBackupAt ? `La última fue el ${formatDate(settings.lastBackupAt)}.` : 'Aún no has hecho ninguna.';
    main.append(
      h('div', { class: 'banner' }, h('span', {}, `Toca hacer una copia de seguridad. ${last}`), h('button', { class: 'btn primary', onclick: () => doBackup() }, 'Hacer copia ahora')),
    );
  }
  main.append(h('div', { class: 'lib-scroll' }, grid, contentBox));

  const fab = h('button', { class: 'fab', 'aria-label': 'Crear', title: 'Crear', html: icon('plus', 28) });
  fab.onclick = () =>
    popupMenu(fab, [
      { label: 'Nuevo cuaderno…', icon: 'books', action: () => createNotebook(view) },
      { label: 'Nota rápida (folio A4)', icon: 'bolt', action: () => quickNote(view) },
      { label: 'Lienzo infinito', icon: 'infinite', action: () => infiniteNote(view) },
      { label: 'Importar PDF para anotar', icon: 'pdf', action: () => importPdf(view.kind === 'folder' ? view.id : null).then((nb) => nb && go(`#/cuaderno/${nb.id}`)) },
      { label: 'Importar imágenes para anotar', icon: 'image', action: () => importImages(view.kind === 'folder' ? view.id : null).then((nb) => nb && go(`#/cuaderno/${nb.id}`)) },
      { label: 'Anotar una página web…', icon: 'book', action: () => webPageHelp() },
      { label: 'Nueva carpeta', icon: 'folderPlus', action: () => newFolder() },
      { label: 'Importar copia de seguridad', icon: 'upload', action: () => doImport() },
    ]);

  const scrim = h('div', { class: 'scrim', hidden: !(sideOpen && window.innerWidth <= 900), onclick: () => ((sideOpen = false), side.classList.remove('open'), (scrim.hidden = true)) });
  root.replaceChildren(h('div', { class: 'lib-layout' }, side, scrim, main, view.kind === 'trash' ? null : fab));
  fill();
  void autoSync((r) => {
    if (r.imported && (r.imported.notebooks || r.imported.updated)) {
      toast('Sincronizado con Google Drive: hay cambios de otro dispositivo');
      if (!location.hash.startsWith('#/cuaderno')) reload();
    }
  });
}

// ---------- Tarjetas ----------

export function coverEl(nb: Pick<Notebook, 'title' | 'cover'>) {
  const c = h('div', { class: 'cover' });
  c.style.setProperty('--cover', nb.cover.color);
  c.append(h('div', { class: 'cover-label' }, h('strong', {}, nb.title), nb.cover.subtitle ? h('span', {}, nb.cover.subtitle) : null));
  return c;
}

function card(nb: Notebook, folders: Map<string, Folder>, tagColors: Record<string, string>) {
  const caras = nb.pageIds.length;
  const more = iconButton('more', 'Opciones del cuaderno', (e) => {
    e.stopPropagation();
    popupMenu(more, [
      { label: nb.favorite ? 'Quitar de favoritos' : 'Añadir a favoritos', icon: 'star', action: () => toggleFav(nb) },
      { label: 'Renombrar', icon: 'edit', action: () => rename(nb) },
      { label: 'Mover a carpeta…', icon: 'folder', action: () => moveDialog(nb) },
      { label: 'Etiquetas…', icon: 'tag', action: () => tagsDialog(nb) },
      { label: 'Duplicar', icon: 'copy', action: () => duplicate(nb) },
      { label: 'Exportar copia de este cuaderno', icon: 'download', action: () => backupOne(nb) },
      { label: 'Mover a la papelera', icon: 'trash', danger: true, action: () => trash(nb) },
    ]);
  });
  const fav = h('button', {
    class: `fav${nb.favorite ? ' on' : ''}`,
    'aria-label': nb.favorite ? 'Quitar de favoritos' : 'Añadir a favoritos',
    html: icon(nb.favorite ? 'starFill' : 'star', 20),
    onclick: (e: Event) => {
      e.stopPropagation();
      void toggleFav(nb);
    },
  });
  const cover = coverEl(nb);
  cover.append(fav);
  const folder = nb.folderId ? folders.get(nb.folderId) : undefined;
  return h(
    'div',
    { class: 'card', role: 'button', tabindex: 0, onclick: () => go(`#/cuaderno/${nb.id}`) },
    cover,
    h(
      'div',
      { class: 'card-info' },
      h(
        'div',
        { class: 'grow' },
        h('div', { class: 'card-title' }, nb.title),
        h('div', { class: 'card-meta' }, `${nb.kind === 'infinite' ? 'Lienzo infinito' : `${caras} ${caras === 1 ? 'cara' : 'caras'}${nb.kind === 'pdf' ? ' · PDF' : ''}`} · ${formatDate(nb.updatedAt)}`),
        folder || nb.tags.length
          ? h(
              'div',
              { class: 'tags' },
              folder ? h('span', { class: 'tag folder', html: icon('folder', 12) + `<span>${escape(folder.name)}</span>` }) : null,
              ...nb.tags.map((t) => {
                const el = h('span', { class: 'tag' }, t);
                el.style.setProperty('--t', tagColors[t] ?? TAG_COLORS[0]);
                return el;
              }),
            )
          : null,
      ),
      more,
    ),
  );
}

function folderCard(f: Folder, count: number) {
  const c = h(
    'div',
    { class: 'card folder-card', role: 'button', tabindex: 0, onclick: () => go(`#/carpeta/${f.id}`) },
    h('div', { class: 'folder-cover', html: icon('folder', 64) }),
    h('div', { class: 'card-info' }, h('div', {}, h('div', { class: 'card-title' }, f.name), h('div', { class: 'card-meta' }, `${count} ${count === 1 ? 'cuaderno' : 'cuadernos'}`))),
  );
  (c.querySelector('.folder-cover') as HTMLElement).style.setProperty('--c', f.color);
  return c;
}

function trashCard(nb: Notebook) {
  return h(
    'div',
    { class: 'card trashed' },
    coverEl(nb),
    h('div', { class: 'card-info' }, h('div', {}, h('div', { class: 'card-title' }, nb.title), h('div', { class: 'card-meta' }, `${nb.pageIds.length} caras · borrado el ${formatDate(nb.deletedAt!)}`))),
    h(
      'div',
      { class: 'row-btns' },
      h('button', {
        class: 'btn small',
        onclick: async () => {
          await repo.restoreNotebook(nb.id);
          toast('Cuaderno recuperado');
          reload();
        },
        html: icon('restore', 16) + '<span>Recuperar</span>',
      }),
      h('button', {
        class: 'btn small danger',
        onclick: async () => {
          if (!(await confirmDialog('¿Borrar para siempre?', `«${nb.title}» se borrará definitivamente. No se puede deshacer.`, 'Borrar para siempre', true))) return;
          await repo.deleteNotebookForever(nb.id);
          reload();
        },
        html: icon('trash', 16) + '<span>Borrar</span>',
      }),
    ),
  );
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// ---------- Acciones ----------

async function createNotebook(view: LibView) {
  const nb = await newNotebookDialog({ folderId: view.kind === 'folder' ? view.id : null });
  if (nb) {
    if (view.kind === 'tag') await repo.updateNotebook(nb.id, { tags: [view.name] });
    go(`#/cuaderno/${nb.id}`);
  }
}

async function quickNote(view: LibView) {
  const d = new Date();
  const nb = await repo.createNotebook({
    title: `Nota rápida ${d.toLocaleDateString('es-ES')} ${d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}`,
    color: COVER_COLORS[1],
    template: 'folio',
    folderId: view.kind === 'folder' ? view.id : null,
  });
  go(`#/cuaderno/${nb.id}`);
}

async function infiniteNote(view: LibView) {
  const nb = await repo.createNotebook({
    title: `Lienzo ${new Date().toLocaleDateString('es-ES')}`,
    color: COVER_COLORS[3],
    template: 'blank',
    kind: 'infinite',
    folderId: view.kind === 'folder' ? view.id : null,
  });
  go(`#/cuaderno/${nb.id}`);
}

async function toggleFav(nb: Notebook) {
  await repo.updateNotebook(nb.id, { favorite: !nb.favorite }, false);
  reload();
}

async function rename(nb: Notebook) {
  const t = await promptDialog('Renombrar cuaderno', 'Nombre', nb.title);
  if (t === null) return;
  await repo.renameNotebook(nb.id, t);
  reload();
}

async function duplicate(nb: Notebook) {
  await repo.duplicateNotebook(nb.id);
  toast('Cuaderno duplicado');
  reload();
}

async function trash(nb: Notebook) {
  const ok = await confirmDialog('¿Mover a la papelera?', `«${nb.title}» irá a la papelera. Podrás recuperarlo desde allí.`, 'Mover a la papelera', true);
  if (!ok) return;
  await repo.trashNotebook(nb.id);
  toast('Movido a la papelera');
  reload();
}

async function emptyTrash(list: Notebook[]) {
  if (!(await confirmDialog('¿Vaciar la papelera?', `Se borrarán para siempre ${list.length} cuadernos. No se puede deshacer.`, 'Vaciar', true))) return;
  for (const nb of list) await repo.deleteNotebookForever(nb.id);
  reload();
}

async function newFolder(): Promise<Folder | null> {
  const name = await promptDialog('Nueva carpeta', 'Nombre de la carpeta');
  if (name === null) return null;
  const f = await repo.createFolder(name, COVER_COLORS[(await repo.listFolders()).length % COVER_COLORS.length]);
  toast(`Carpeta «${f.name}» creada`);
  reload();
  return f;
}

async function renameFolder(f: Folder) {
  const name = await promptDialog('Renombrar carpeta', 'Nombre', f.name);
  if (name === null) return;
  f.name = name.trim() || f.name;
  await repo.saveFolder(f);
  reload();
}

async function recolorFolder(f: Folder) {
  let color = f.color;
  const box = h('div', { class: 'swatches' });
  for (const c of COVER_COLORS) {
    const b = h('button', { type: 'button', class: `swatch${c === color ? ' on' : ''}`, 'aria-label': `Color ${c}` });
    b.style.background = c;
    b.onclick = () => {
      color = c;
      box.querySelectorAll('.swatch').forEach((s) => s.classList.remove('on'));
      b.classList.add('on');
    };
    box.append(b);
  }
  if ((await openDialog('Color de la carpeta', box, [{ label: 'Cancelar', value: 'no' }, { label: 'Guardar', kind: 'primary', value: 'ok' }])) !== 'ok') return;
  f.color = color;
  await repo.saveFolder(f);
  reload();
}

async function deleteFolder(f: Folder, view: LibView) {
  const ok = await confirmDialog('¿Borrar la carpeta?', `Se borrará la carpeta «${f.name}». Sus cuadernos NO se borran: quedarán sin carpeta.`, 'Borrar carpeta', true);
  if (!ok) return;
  await repo.deleteFolder(f.id);
  if (view.kind === 'folder' && view.id === f.id) go('#/');
  else reload();
}

async function moveDialog(nb: Notebook) {
  const folders = await repo.listFolders();
  const sel = h(
    'select',
    { class: 'input' },
    h('option', { value: '' }, 'Sin carpeta'),
    ...folders.map((f) => h('option', { value: f.id, selected: nb.folderId === f.id }, f.name)),
    h('option', { value: '__new' }, '＋ Nueva carpeta…'),
  );
  const r = await openDialog(`Mover «${nb.title}»`, h('label', { class: 'field' }, h('span', {}, 'Carpeta'), sel), [
    { label: 'Cancelar', value: 'no' },
    { label: 'Mover', kind: 'primary', value: 'ok' },
  ]);
  if (r !== 'ok') return;
  let target: string | null = sel.value || null;
  if (target === '__new') {
    const f = await newFolder();
    if (!f) return;
    target = f.id;
  }
  await repo.updateNotebook(nb.id, { folderId: target }, false);
  toast('Cuaderno movido');
  reload();
}

async function tagsDialog(nb: Notebook) {
  const settings = await repo.getSettings();
  const all = (await repo.listTags()).map((t) => t.name);
  const chosen = new Set(nb.tags);
  const list = h('div', { class: 'tag-pick' });
  const input = h('input', { class: 'input', type: 'text', placeholder: 'Nueva etiqueta (p. ej. «Repasar», «Bloque 2»)' });
  const draw = () => {
    list.replaceChildren();
    for (const t of [...new Set([...all, ...chosen])].sort((a, b) => a.localeCompare(b, 'es'))) {
      const b = h('button', { type: 'button', class: `tag big${chosen.has(t) ? ' on' : ''}` }, t);
      b.style.setProperty('--t', settings.tagColors[t] ?? TAG_COLORS[0]);
      b.onclick = () => {
        if (chosen.has(t)) chosen.delete(t);
        else chosen.add(t);
        draw();
      };
      list.append(b);
    }
    if (!list.children.length) list.append(h('p', { class: 'muted small' }, 'Aún no hay etiquetas. Escribe una abajo.'));
  };
  const add = () => {
    const t = input.value.trim();
    if (!t) return;
    chosen.add(t);
    if (!settings.tagColors[t]) settings.tagColors[t] = TAG_COLORS[Object.keys(settings.tagColors).length % TAG_COLORS.length];
    input.value = '';
    draw();
  };
  input.addEventListener('keydown', (e) => e.key === 'Enter' && (e.preventDefault(), add()));
  draw();
  const r = await openDialog(
    'Etiquetas',
    h('div', {}, h('p', { class: 'muted small' }, 'Toca una etiqueta para ponerla o quitarla.'), list, h('div', { class: 'row' }, input, h('button', { class: 'btn', type: 'button', onclick: add }, 'Añadir'))),
    [{ label: 'Cancelar', value: 'no' }, { label: 'Guardar', kind: 'primary', value: 'ok' }],
  );
  if (r !== 'ok') return;
  add();
  await repo.saveSettings(settings);
  await repo.updateNotebook(nb.id, { tags: [...chosen] }, false);
  reload();
}

export async function doBackup() {
  const { blob, data } = await buildBackupBlob();
  await saveFile(blob, backupFileName('library'));
  const s = await repo.getSettings();
  s.lastBackupAt = Date.now();
  await repo.saveSettings(s);
  toast(`Copia creada: ${data.notebooks.length} ${data.notebooks.length === 1 ? 'cuaderno' : 'cuadernos'}`);
  if (!location.hash.startsWith('#/cuaderno') && !location.hash.startsWith('#/ajustes')) reload();
}

async function backupOne(nb: Notebook) {
  const { blob } = await buildBackupBlob(nb.id);
  await saveFile(blob, backupFileName('notebook', nb.title));
  toast('Copia del cuaderno creada');
}

async function doImport() {
  const file = await pickFile('.oponotes,.json,.zip,application/json,application/zip,application/octet-stream');
  if (!file) return;
  try {
    const { data } = await readBackup(file);
    let restoreSettings = false;
    if (data?.kind === 'library') {
      restoreSettings = await confirmDialog(
        'Importar copia',
        'Se añadirán los cuadernos de la copia (no se borra nada). ¿Quieres recuperar también los ajustes guardados en la copia?',
        'Sí, también los ajustes',
      );
    }
    const r = await importBackup(file, { restoreSettings });
    toast(
      `Importado${r.notebooks === 1 ? '' : 's'} ${r.notebooks} ${r.notebooks === 1 ? 'cuaderno' : 'cuadernos'} (${r.pages} caras)${r.copies ? `; ${r.copies} ya existían y se añadieron como copia` : ''}`,
      4500,
    );
    reload();
  } catch (e) {
    toast((e as Error).message, 5000);
  }
}
