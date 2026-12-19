// Pegatinas incluidas en Oponotes (dibujos propios en SVG, libres de uso).
// Se insertan como imágenes con asset = 'sticker:<id>'.

export interface Sticker {
  id: string;
  name: string;
  cat: 'Estudio' | 'Símbolos' | 'Escuela' | 'Ánimo';
  svg: string;
  ratio: number; // ancho / alto
}

const svg = (w: number, h: number, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w * 4}" height="${h * 4}">${body}</svg>`;

/** Etiqueta con texto (rectángulo redondeado). */
function badge(text: string, bg: string, fg = '#fff', icon = ''): string {
  const w = 18 + text.length * 7.2 + (icon ? 14 : 0);
  return svg(
    w,
    28,
    `<rect x="1" y="1" width="${w - 2}" height="26" rx="13" fill="${bg}" stroke="rgba(0,0,0,.18)"/>` +
      (icon ? `<text x="11" y="19" font-size="14" text-anchor="middle" fill="${fg}" font-family="sans-serif">${icon}</text>` : '') +
      `<text x="${(w + (icon ? 14 : 0)) / 2}" y="19" font-size="13" font-weight="700" text-anchor="middle" fill="${fg}" font-family="system-ui,sans-serif">${text}</text>`,
  );
}

const S: [string, string, Sticker['cat'], string][] = [
  ['importante', 'Importante', 'Estudio', badge('IMPORTANTE', '#C0262D', '#fff', '!')],
  ['repasar', 'Repasar', 'Estudio', badge('REPASAR', '#E0662B', '#fff', '↻')],
  ['ojo', 'Ojo', 'Estudio', badge('OJO', '#E8B10C', '#3a2a00', '◉')],
  ['examen', 'Cae en examen', 'Estudio', badge('CAE EN EXAMEN', '#6B3FA0')],
  ['clave', 'Idea clave', 'Estudio', badge('IDEA CLAVE', '#1F3A5F', '#fff', '★')],
  ['duda', 'Duda', 'Estudio', badge('DUDA', '#2F6FD6', '#fff', '?')],
  ['hecho', 'Hecho', 'Estudio', badge('HECHO', '#1E7B34', '#fff', '✓')],
  ['pendiente', 'Pendiente', 'Estudio', badge('PENDIENTE', '#7A7A7A')],
  ['ley', 'Normativa', 'Estudio', badge('NORMATIVA', '#8A5A44', '#fff', '§')],
  ['ejemplo', 'Ejemplo', 'Estudio', badge('EJEMPLO', '#28A99E')],
  ['autor', 'Autor/a', 'Estudio', badge('AUTOR/A', '#A63D5A')],
  ['cita', 'Cita', 'Estudio', badge('CITA', '#4A4A4A', '#fff', '“')],
  ['estrella', 'Estrella', 'Símbolos', svg(40, 40, '<path d="M20 2l5.3 11.6 12.7 1.3-9.5 8.6 2.7 12.5L20 29.6 8.8 36l2.7-12.5L2 14.9l12.7-1.3z" fill="#F2B632" stroke="#B9831A" stroke-width="1.5" stroke-linejoin="round"/>')],
  ['corazon', 'Corazón', 'Símbolos', svg(40, 36, '<path d="M20 34S2 22.5 2 11.5C2 5.7 6.5 2 11.3 2c3.6 0 6.6 2 8.7 5 2.1-3 5.1-5 8.7-5C33.5 2 38 5.7 38 11.5 38 22.5 20 34 20 34z" fill="#E35D6A" stroke="#A93441" stroke-width="1.5"/>')],
  ['bombilla', 'Bombilla', 'Símbolos', svg(32, 44, '<path d="M16 2C8.3 2 3 7.7 3 14.6c0 5 2.8 8 5.2 10.6 1.4 1.5 1.8 3 1.8 4.8h12c0-1.8.4-3.3 1.8-4.8C26.2 22.6 29 19.6 29 14.6 29 7.7 23.7 2 16 2z" fill="#FFE066" stroke="#B9831A" stroke-width="1.6"/><rect x="10" y="31" width="12" height="4" rx="1" fill="#9aa3ad"/><rect x="10.5" y="36" width="11" height="4" rx="1" fill="#7b848e"/><path d="M13 20l3 4 3-4" fill="none" stroke="#B9831A" stroke-width="1.4"/>')],
  ['check', 'Correcto', 'Símbolos', svg(40, 40, '<circle cx="20" cy="20" r="18" fill="#3FA66B"/><path d="M11 20.5l6 6 12-13" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>')],
  ['cruz', 'Incorrecto', 'Símbolos', svg(40, 40, '<circle cx="20" cy="20" r="18" fill="#C0262D"/><path d="M13 13l14 14M27 13L13 27" stroke="#fff" stroke-width="4" stroke-linecap="round"/>')],
  ['alerta', 'Atención', 'Símbolos', svg(44, 40, '<path d="M22 3L42 37H2z" fill="#F2B632" stroke="#B9831A" stroke-width="2" stroke-linejoin="round"/><rect x="20" y="14" width="4" height="12" rx="2" fill="#3a2a00"/><circle cx="22" cy="31" r="2.4" fill="#3a2a00"/>')],
  ['pregunta', 'Pregunta', 'Símbolos', svg(40, 40, '<circle cx="20" cy="20" r="18" fill="#2F6FD6"/><path d="M14.5 15a5.5 5.5 0 1 1 7.7 5c-1.5.7-2.2 1.7-2.2 3.4v1" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round"/><circle cx="20" cy="30" r="2.2" fill="#fff"/>')],
  ['flecha', 'Flecha', 'Símbolos', svg(52, 28, '<path d="M2 14h38M32 4l14 10-14 10" fill="none" stroke="#C4603F" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>')],
  ['flechacurva', 'Flecha curva', 'Símbolos', svg(48, 40, '<path d="M4 34C8 14 24 6 40 10" fill="none" stroke="#1F3A5F" stroke-width="4" stroke-linecap="round"/><path d="M32 3l9 7-8 8" fill="none" stroke="#1F3A5F" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>')],
  ['chincheta', 'Chincheta', 'Símbolos', svg(32, 44, '<circle cx="16" cy="13" r="11" fill="#E35D6A" stroke="#A93441" stroke-width="1.5"/><circle cx="12.5" cy="9.5" r="3" fill="#fff" opacity=".6"/><path d="M16 24v18" stroke="#6b6b6b" stroke-width="2.5" stroke-linecap="round"/>')],
  ['numero1', 'Número 1', 'Símbolos', svg(36, 36, '<circle cx="18" cy="18" r="16" fill="#1F3A5F"/><text x="18" y="25" font-size="20" font-weight="700" text-anchor="middle" fill="#fff" font-family="sans-serif">1</text>')],
  ['numero2', 'Número 2', 'Símbolos', svg(36, 36, '<circle cx="18" cy="18" r="16" fill="#1F3A5F"/><text x="18" y="25" font-size="20" font-weight="700" text-anchor="middle" fill="#fff" font-family="sans-serif">2</text>')],
  ['numero3', 'Número 3', 'Símbolos', svg(36, 36, '<circle cx="18" cy="18" r="16" fill="#1F3A5F"/><text x="18" y="25" font-size="20" font-weight="700" text-anchor="middle" fill="#fff" font-family="sans-serif">3</text>')],
  ['libro', 'Libro', 'Escuela', svg(48, 36, '<path d="M24 8C18 3 9 3 2 5v27c7-2 16-2 22 3 6-5 15-5 22-3V5c-7-2-16-2-22 3z" fill="#fff" stroke="#1F3A5F" stroke-width="2.2" stroke-linejoin="round"/><path d="M24 8v27" stroke="#1F3A5F" stroke-width="2.2"/><path d="M7 12h11M7 17h11M30 12h11M30 17h11" stroke="#9db0c8" stroke-width="1.6"/>')],
  ['lapiz', 'Lápiz', 'Escuela', svg(52, 16, '<path d="M8 2h34v12H8z" fill="#F2B632" stroke="#9a6d12" stroke-width="1.2"/><path d="M42 2h6v12h-6z" fill="#E35D6A"/><path d="M8 2L1 8l7 6z" fill="#E9C9A0" stroke="#9a6d12" stroke-width="1.2"/><path d="M1 8l2.5-2v4z" fill="#333"/>')],
  ['regla', 'Regla', 'Escuela', svg(56, 14, '<rect x="1" y="1" width="54" height="12" rx="2" fill="#7EC8E3" stroke="#2F7F8C" stroke-width="1.2"/>' + Array.from({ length: 11 }, (_, i) => `<path d="M${5 + i * 4.6} 1v${i % 2 ? 4 : 7}" stroke="#1d4f57" stroke-width="1"/>`).join(''))],
  ['manzana', 'Manzana', 'Escuela', svg(40, 42, '<path d="M20 12c-4-3-14-3-16 7-2 11 6 21 11 21 2 0 3-1 5-1s3 1 5 1c5 0 13-10 11-21-2-10-12-10-16-7z" fill="#E35D6A" stroke="#A93441" stroke-width="1.5"/><path d="M20 12c0-4 1-7 4-9" fill="none" stroke="#6b4a2b" stroke-width="2.2" stroke-linecap="round"/><path d="M22 8c4-4 9-3 11-1-3 3-8 4-11 1z" fill="#3FA66B"/>')],
  ['reloj', 'Reloj', 'Escuela', svg(40, 40, '<circle cx="20" cy="20" r="17" fill="#fff" stroke="#1F3A5F" stroke-width="3"/><path d="M20 10v10l7 4" fill="none" stroke="#C4603F" stroke-width="3" stroke-linecap="round"/>')],
  ['birrete', 'Birrete', 'Escuela', svg(52, 36, '<path d="M26 3L50 13 26 23 2 13z" fill="#1F3A5F"/><path d="M12 18v8c0 4 6 7 14 7s14-3 14-7v-8l-14 5z" fill="#2b4c75"/><path d="M44 15v12" stroke="#F2B632" stroke-width="2"/><circle cx="44" cy="28" r="2.5" fill="#F2B632"/>')],
  ['globo', 'Bola del mundo', 'Escuela', svg(40, 40, '<circle cx="20" cy="20" r="17" fill="#7EC8E3" stroke="#2F7F8C" stroke-width="2"/><path d="M10 12c4 2 6 0 9 3s-1 6 3 8 5 6 3 9M24 6c-1 3 2 4 5 4s5 3 6 6" fill="none" stroke="#3FA66B" stroke-width="4" stroke-linecap="round"/>')],
  ['diana', 'Objetivo', 'Ánimo', svg(40, 40, '<circle cx="20" cy="20" r="17" fill="#fff" stroke="#C0262D" stroke-width="4"/><circle cx="20" cy="20" r="10" fill="none" stroke="#C0262D" stroke-width="4"/><circle cx="20" cy="20" r="3.5" fill="#C0262D"/>')],
  ['trofeo', 'Trofeo', 'Ánimo', svg(40, 40, '<path d="M11 4h18v10a9 9 0 0 1-18 0z" fill="#F2B632" stroke="#B9831A" stroke-width="1.5"/><path d="M11 7H4c0 6 3 9 7 9M29 7h7c0 6-3 9-7 9" fill="none" stroke="#B9831A" stroke-width="2"/><path d="M17 23h6v7h-6z" fill="#B9831A"/><rect x="11" y="30" width="18" height="6" rx="1.5" fill="#8A5A44"/>')],
  ['cohete', 'Cohete', 'Ánimo', svg(36, 44, '<path d="M18 2c8 6 10 16 8 28H10C8 18 10 8 18 2z" fill="#eef3f8" stroke="#1F3A5F" stroke-width="2"/><circle cx="18" cy="15" r="4" fill="#7EC8E3" stroke="#1F3A5F" stroke-width="1.6"/><path d="M10 22l-6 8 6 1M26 22l6 8-6 1" fill="#C4603F"/><path d="M14 31c0 6 2 9 4 11 2-2 4-5 4-11z" fill="#F2B632"/>')],
  ['feliz', 'Cara feliz', 'Ánimo', svg(40, 40, '<circle cx="20" cy="20" r="18" fill="#FFE066" stroke="#B9831A" stroke-width="1.6"/><circle cx="14" cy="16" r="2.4" fill="#3a2a00"/><circle cx="26" cy="16" r="2.4" fill="#3a2a00"/><path d="M12 24c4 5 12 5 16 0" fill="none" stroke="#3a2a00" stroke-width="2.4" stroke-linecap="round"/>')],
  ['pensando', 'Pensando', 'Ánimo', svg(40, 40, '<circle cx="20" cy="20" r="18" fill="#FFE066" stroke="#B9831A" stroke-width="1.6"/><circle cx="14" cy="16" r="2.4" fill="#3a2a00"/><circle cx="26" cy="15" r="2.4" fill="#3a2a00"/><path d="M14 27h10" stroke="#3a2a00" stroke-width="2.4" stroke-linecap="round"/><path d="M28 9l4-3" stroke="#3a2a00" stroke-width="2" stroke-linecap="round"/>')],
  ['fuerza', '¡Tú puedes!', 'Ánimo', badge('¡TÚ PUEDES!', '#3FA66B')],
  ['plaza', 'Plaza', 'Ánimo', badge('PLAZA 2027', '#1F3A5F', '#F2B632', '★')],
];

export const STICKERS: Sticker[] = S.map(([id, name, cat, s]) => {
  const m = s.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/)!;
  return { id, name, cat, svg: s, ratio: parseFloat(m[1]) / parseFloat(m[2]) };
});

export const STICKER_CATS: Sticker['cat'][] = ['Estudio', 'Símbolos', 'Escuela', 'Ánimo'];

export function stickerById(id: string): Sticker | undefined {
  return STICKERS.find((s) => s.id === id);
}
