// Panel de capas de la cara actual: hasta 20 capas, con visibilidad, bloqueo,
// opacidad, nombre, orden y recuperación de capas borradas.

import { MAX_LAYERS, newLayer, type Page } from '../../data/types';
import { pageMeta } from '../../editor/history';
import { closePopovers, h, popover, promptDialog, toast } from '../dom';
import { icon } from '../icons';
import type { Ed } from './ctx';

export function layersPanel(ed: Ed, anchor: HTMLElement) {
  const page = ed.currentPage();
  const body = h('div', { class: 'pop-body layers-pop' });
  const change = (fn: (p: Page) => void, redraw = true) => {
    const before = pageMeta(page);
    fn(page);
    const after = pageMeta(page);
    ed.commit({ pageId: page.id, removed: [], added: [], meta: { before, after } }, redraw ? null : undefined);
    paint();
  };
  const paint = () => {
    const live = page.layers.filter((l) => l.deletedAt === null);
    const gone = page.layers.filter((l) => l.deletedAt !== null);
    const list = h('div', { class: 'layer-list' });
    // De arriba (la que se ve encima) a abajo.
    for (const l of [...live].reverse()) {
      const i = page.layers.indexOf(l);
      const isActive = l.id === page.activeLayer;
      const n = page.strokes.filter((s) => s.layer === l.id).length + page.objects.filter((o) => o.layer === l.id).length;
      const row = h('div', { class: `layer-row${isActive ? ' on' : ''}` });
      const name = h('button', { class: 'layer-name', title: 'Escribir en esta capa' }, h('strong', {}, l.name), h('small', {}, `${n} ${n === 1 ? 'elemento' : 'elementos'}${isActive ? ' · activa' : ''}`));
      name.onclick = () => {
        page.activeLayer = l.id;
        ed.markDirty(page.id);
        paint();
      };
      const btn = (ic: string, label: string, fn: () => void, on = false) => {
        const b = h('button', { class: `icon-btn sm${on ? ' on' : ''}`, title: label, 'aria-label': label, html: icon(ic, 18) });
        b.onclick = fn;
        return b;
      };
      const op = h('input', { type: 'range', min: 0.1, max: 1, step: 0.05, value: l.opacity, 'aria-label': `Opacidad de ${l.name}` }) as HTMLInputElement;
      op.addEventListener('change', () => change((p) => (p.layers.find((x) => x.id === l.id)!.opacity = parseFloat(op.value))));
      row.append(
        btn(l.visible ? 'eye' : 'eyeOff', l.visible ? 'Ocultar capa' : 'Mostrar capa', () => change((p) => (p.layers[i].visible = !l.visible))),
        btn(l.locked ? 'lock' : 'unlock', l.locked ? 'Desbloquear capa' : 'Bloquear capa', () => change((p) => (p.layers[i].locked = !l.locked), false), l.locked),
        name,
        h('label', { class: 'layer-op', title: 'Opacidad' }, h('small', {}, `${Math.round(l.opacity * 100)} %`), op),
        btn('up', 'Subir capa', () => moveLayer(i, 1)),
        btn('down', 'Bajar capa', () => moveLayer(i, -1)),
        btn('edit', 'Cambiar nombre', async () => {
          closePopovers();
          const v = await promptDialog('Nombre de la capa', 'Nombre', l.name);
          if (v?.trim()) change((p) => (p.layers[i].name = v.trim()), false);
          layersPanel(ed, anchor);
        }),
        btn('trash', 'Borrar capa', () => {
          if (live.length <= 1) return toast('La cara necesita al menos una capa');
          change((p) => {
            p.layers[i].deletedAt = Date.now();
            if (p.activeLayer === l.id) p.activeLayer = live.filter((x) => x.id !== l.id).pop()!.id;
          });
          toast('Capa borrada. Puedes recuperarla abajo, en «Capas borradas».');
        }),
      );
      list.append(row);
    }
    const add = h('button', { class: 'btn small', html: icon('plus', 16) + '<span>Nueva capa</span>' });
    add.onclick = () => {
      if (live.length >= MAX_LAYERS) return toast(`Máximo ${MAX_LAYERS} capas por cara`);
      change((p) => {
        const nl = newLayer(`Capa ${p.layers.length + 1}`);
        // Se pone encima de la activa.
        const ai = p.layers.findIndex((x) => x.id === p.activeLayer);
        p.layers.splice(ai + 1, 0, nl);
        p.activeLayer = nl.id;
      }, false);
    };
    const restore = gone.length
      ? h('details', { class: 'layer-gone' }, h('summary', {}, `Capas borradas (${gone.length})`),
          ...gone.map((l) => {
            const b = h('button', { class: 'menu-item', html: icon('undo', 16) + `<span>Recuperar «${l.name}»</span>` });
            b.onclick = () => {
              if (live.length >= MAX_LAYERS) return toast(`Máximo ${MAX_LAYERS} capas por cara`);
              change((p) => (p.layers.find((x) => x.id === l.id)!.deletedAt = null));
            };
            return b;
          }))
      : null;
    body.replaceChildren(
      h('div', { class: 'pop-title' }, h('strong', {}, 'Capas de esta cara'), h('small', { class: 'muted' }, ` ${live.length} de ${MAX_LAYERS}`)),
      list,
      h('div', { class: 'row' }, add),
      ...(restore ? [restore] : []),
      h('p', { class: 'muted small' }, 'Lo nuevo se escribe en la capa activa. Las capas bloqueadas no se pueden borrar ni mover.'),
    );
  };
  const moveLayer = (i: number, d: 1 | -1) => {
    const j = i + d;
    if (j < 0 || j >= page.layers.length) return;
    change((p) => ([p.layers[i], p.layers[j]] = [p.layers[j], p.layers[i]]));
  };
  paint();
  popover(anchor, body, 'wide-pop');
}
