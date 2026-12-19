// Pequeñas utilidades para construir la interfaz y mostrar avisos y diálogos.

import { icon } from './icons';

type Attrs = Record<string, string | number | boolean | ((e: any) => void) | undefined>;

/** Crea un elemento: h('button', {class: 'x', onclick: fn}, 'texto') */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: (Node | string | null | undefined | false)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = String(v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

export function iconButton(name: string, label: string, onclick: (e: MouseEvent) => void, extra: Attrs = {}) {
  return h('button', { class: 'icon-btn', title: label, 'aria-label': label, html: icon(name), onclick, ...extra });
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

// ---------- Avisos breves ----------

export function toast(msg: string, ms = 2800) {
  let box = document.querySelector('.toasts');
  if (!box) {
    box = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' });
    document.body.append(box);
  }
  const t = h('div', { class: 'toast' }, msg);
  box.append(t);
  setTimeout(() => t.classList.add('out'), ms);
  setTimeout(() => t.remove(), ms + 400);
}

// ---------- Diálogos ----------

export function openDialog(
  title: string,
  body: Node,
  buttons: { label: string; kind?: 'primary' | 'danger' | 'plain'; value: string }[],
  extraClass = '',
): Promise<string | null> {
  return new Promise((resolve) => {
    const dlg = h('dialog', { class: `dlg ${extraClass}` });
    const footer = h('div', { class: 'dlg-actions' });
    const finish = (v: string | null) => {
      dlg.close();
      dlg.remove();
      resolve(v);
    };
    for (const b of buttons) {
      footer.append(h('button', { class: `btn ${b.kind ?? 'plain'}`, onclick: () => finish(b.value) }, b.label));
    }
    dlg.append(h('h2', {}, title), h('div', { class: 'dlg-body' }, body), footer);
    dlg.addEventListener('cancel', (e) => {
      e.preventDefault();
      finish(null);
    });
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg) finish(null);
    });
    document.body.append(dlg);
    dlg.showModal();
    const first = dlg.querySelector<HTMLInputElement>('input, select');
    first?.focus();
  });
}

export async function confirmDialog(title: string, text: string, okLabel = 'Aceptar', danger = false) {
  const r = await openDialog(title, h('p', {}, text), [
    { label: 'Cancelar', value: 'no' },
    { label: okLabel, kind: danger ? 'danger' : 'primary', value: 'ok' },
  ]);
  return r === 'ok';
}

export async function promptDialog(title: string, label: string, value = ''): Promise<string | null> {
  const input = h('input', { type: 'text', value, class: 'input' });
  const form = h('label', { class: 'field' }, h('span', {}, label), input);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') (input.closest('dialog')?.querySelector('.btn.primary') as HTMLElement)?.click();
  });
  const r = await openDialog(title, form, [
    { label: 'Cancelar', value: 'no' },
    { label: 'Aceptar', kind: 'primary', value: 'ok' },
  ]);
  return r === 'ok' ? input.value : null;
}

/** Menú emergente sencillo junto a un botón. */
export function popupMenu(anchor: HTMLElement, items: { label: string; icon?: string; danger?: boolean; action: () => void }[]) {
  closeMenus();
  const menu = h('div', { class: 'menu', role: 'menu' });
  for (const it of items) {
    menu.append(
      h(
        'button',
        {
          class: `menu-item${it.danger ? ' danger' : ''}`,
          role: 'menuitem',
          onclick: () => {
            closeMenus();
            it.action();
          },
          html: (it.icon ? icon(it.icon, 18) : '') + `<span>${escapeHtml(it.label)}</span>`,
        },
      ),
    );
  }
  document.body.append(menu);
  const r = anchor.getBoundingClientRect();
  const mw = menu.offsetWidth;
  const mh = menu.offsetHeight;
  let left = Math.min(window.innerWidth - mw - 8, Math.max(8, r.right - mw));
  let top = r.bottom + 4;
  if (top + mh > window.innerHeight - 8) top = Math.max(8, r.top - mh - 4);
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
  setTimeout(() => document.addEventListener('pointerdown', outside, true), 0);
  function outside(e: Event) {
    if (!menu.contains(e.target as Node)) closeMenus();
  }
  (menu as any)._off = () => document.removeEventListener('pointerdown', outside, true);
}

export function closeMenus() {
  document.querySelectorAll('.menu').forEach((m) => {
    (m as any)._off?.();
    m.remove();
  });
}

export function formatDate(t: number): string {
  return new Date(t).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
}
