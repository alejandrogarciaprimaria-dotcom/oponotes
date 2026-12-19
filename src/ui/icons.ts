// Iconos propios de Oponotes (trazos simples, 24x24).

const P: Record<string, string> = {
  back: '<path d="M15 5l-7 7 7 7"/>',
  pen: '<path d="M4 20l1.5-5L16 4.5a2.1 2.1 0 013 3L8.5 18 4 20z"/><path d="M14 6.5l3 3"/>',
  eraser:
    '<path d="M9 19h11"/><path d="M5.5 15.5l9-9a2 2 0 012.8 0l1.7 1.7a2 2 0 010 2.8L12 18H8.5z"/><path d="M10 11l4.5 4.5"/>',
  undo: '<path d="M9 8H5V4"/><path d="M5.3 8A8 8 0 1112 20"/>',
  redo: '<path d="M15 8h4V4"/><path d="M18.7 8A8 8 0 1012 20"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  pages: '<rect x="4" y="3" width="11" height="15" rx="1.5"/><path d="M9 21h9.5a1.5 1.5 0 001.5-1.5V8"/>',
  more: '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',
  zoomIn: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M20 20l-4.8-4.8M10.5 7.5v6M7.5 10.5h6"/>',
  zoomOut: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M20 20l-4.8-4.8M7.5 10.5h6"/>',
  settings:
    '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
  trash: '<path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13"/>',
  download: '<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>',
  upload: '<path d="M12 16V5M7 9.5l5-5 5 5M5 20h14"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M20 20l-4.8-4.8"/>',
  restore: '<path d="M4 12a8 8 0 108-8 8.2 8.2 0 00-6 2.7"/><path d="M5 3v4.5h4.5"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="1.5"/><path d="M16 8V5.5A1.5 1.5 0 0014.5 4h-9A1.5 1.5 0 004 5.5v9A1.5 1.5 0 005.5 16H8"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  pdf: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 13h6M9 16.5h6"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  up: '<path d="M6 15l6-6 6 6"/>',
  down: '<path d="M6 9l6 6 6-6"/>',
  gauge: '<path d="M4 17a8 8 0 1116 0"/><path d="M12 17l4-6"/>',
  fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  folder: '<path d="M3.5 7.5A1.5 1.5 0 015 6h4.2l2 2H19a1.5 1.5 0 011.5 1.5v8A1.5 1.5 0 0119 19H5a1.5 1.5 0 01-1.5-1.5z"/>',
  folderPlus: '<path d="M3.5 7.5A1.5 1.5 0 015 6h4.2l2 2H19a1.5 1.5 0 011.5 1.5v8A1.5 1.5 0 0119 19H5a1.5 1.5 0 01-1.5-1.5z"/><path d="M12 11v5M9.5 13.5h5"/>',
  star: '<path d="M12 4l2.4 5 5.4.6-4 3.7 1.1 5.4L12 16l-4.9 2.7 1.1-5.4-4-3.7 5.4-.6z"/>',
  starFill: '<path fill="currentColor" d="M12 4l2.4 5 5.4.6-4 3.7 1.1 5.4L12 16l-4.9 2.7 1.1-5.4-4-3.7 5.4-.6z"/>',
  tag: '<path d="M4 12.5V5h7.5l8 8-7.5 7.5z"/><circle cx="8.5" cy="9" r="1.3"/>',
  clock: '<circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/>',
  books: '<rect x="4" y="4" width="5" height="16" rx="1"/><rect x="10" y="4" width="4.5" height="16" rx="1"/><path d="M16 5.2l3.3-.9 2.6 14.5-3.3.9z"/>',
  sidebar: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M9 4.5v15"/>',
  expand: '<path d="M4 9V4h5M20 15v5h-5M20 4l-6 6M4 20l6-6"/>',
  compress: '<path d="M9 4v5H4M15 20v-5h5M4 4l5 5M20 20l-5-5"/>',
  share: '<path d="M12 15V4M8 7.5l4-4 4 4"/><path d="M6 11H5v9h14v-9h-1"/>',
  hand: '<path d="M8 13V6.5a1.5 1.5 0 013 0V11m0-5.5a1.5 1.5 0 013 0V11m0-4a1.5 1.5 0 013 0v6.5a6.5 6.5 0 01-6.5 6.5h-.5a6 6 0 01-4.8-2.4L4.6 14a1.5 1.5 0 012.3-1.9L8 13"/>',
  palette: '<path d="M12 4a8 8 0 100 16c1.2 0 1.6-.8 1.3-1.6-.5-1.2.3-2.4 1.6-2.4H17a3.5 3.5 0 003.5-3.5C20.5 7.5 16.7 4 12 4z"/><circle cx="8" cy="11" r="1.1"/><circle cx="11" cy="7.8" r="1.1"/><circle cx="15.2" cy="8.6" r="1.1"/>',
  note: '<path d="M6 3.5h9l3.5 3.5v13.5H6z"/><path d="M9 11h6M9 14.5h6M9 18h3.5"/>',
  bolt: '<path d="M13 3.5L6 13h5l-1 7.5L18 11h-5z"/>',
  bug: '<rect x="8" y="7" width="8" height="12" rx="4"/><path d="M12 7V4.5M8 11H4.5M19.5 11H16M8 15.5H5M19 15.5h-3M9.5 5l1 2M14.5 5l-1 2"/>',
};

/** Icono de pluma dibujado según su tipo, con la punta del color de la pluma. */
export function penIcon(tool: string, color: string, size = 30): string {
  const tip: Record<string, string> = {
    ballpoint: '<path d="M10 17l2 5 2-5z" fill="§"/>',
    fountain: '<path d="M9 16l3 6.5 3-6.5-1.5-1h-3z" fill="§"/><path d="M12 18v2.5" stroke="#fff" stroke-width="0.8"/>',
    pencil: '<path d="M9.5 16.5L12 22.5l2.5-6z" fill="#E9C9A0" stroke="#8a6b48" stroke-width="0.6"/><path d="M11.1 20.4L12 22.5l.9-2.1z" fill="§"/>',
    marker: '<path d="M9 16h6v3.5l-1.5 3h-3L9 19.5z" fill="§"/>',
    highlighter: '<path d="M8.5 15.5h7v3l-2.5 4h-2l-2.5-2z" fill="§"/>',
  };
  const t = (tip[tool] ?? tip.ballpoint).replace(/§/g, color);
  return `<svg class="pen-ico" width="${size * 0.7}" height="${size}" viewBox="5 1 14 22" aria-hidden="true">
    <rect x="9" y="1.5" width="6" height="15" rx="1.6" fill="#fff" stroke="#c9c2b4" stroke-width="0.7"/>
    <rect x="9" y="1.5" width="6" height="4" rx="1.4" fill="${color}"/>${t}</svg>`;
}

export function icon(name: keyof typeof P | string, size = 22): string {
  return `<svg class="ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] ?? ''}</svg>`;
}
