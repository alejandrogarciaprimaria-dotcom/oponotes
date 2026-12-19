// Reparto de un texto en líneas que caben en un ancho (sirve para pantalla y PDF).

export function wrapText(text: string, maxW: number, measure: (s: string) => number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    if (!para) {
      out.push('');
      continue;
    }
    let line = '';
    for (const word of para.split(/(\s+)/)) {
      if (!word) continue;
      const tryLine = line + word;
      if (measure(tryLine) <= maxW || !line.trim()) {
        // Palabra más larga que el ancho: se corta por letras.
        if (measure(tryLine) > maxW && !line.trim()) {
          let chunk = '';
          for (const ch of word) {
            if (measure(chunk + ch) > maxW && chunk) {
              out.push(chunk);
              chunk = ch;
            } else chunk += ch;
          }
          line = chunk;
        } else line = tryLine;
      } else {
        out.push(line.trimEnd());
        line = word.trimStart();
      }
    }
    out.push(line.trimEnd());
  }
  return out;
}

export const LINE_HEIGHT = 1.3;
