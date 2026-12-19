// Genera los iconos PNG a partir de public/icons/icon.svg (usa el navegador de Playwright).
import { createRequire } from 'node:module';
// Playwright viene preinstalado en el entorno de desarrollo (no es dependencia de la app).
const { chromium } = createRequire(import.meta.url)('playwright');
import { mkdirSync, readFileSync } from 'node:fs';

const svg = readFileSync(new URL('../public/icons/icon.svg', import.meta.url), 'utf8');
const browser = await chromium.launch();
const page = await browser.newPage();
async function shot(size, file, maskable = false, dir = '../public/icons/') {
  await page.setViewportSize({ width: size, height: size });
  const inner = maskable
    ? `<div style="width:${size}px;height:${size}px;background:#1F3A5F;display:grid;place-items:center"><div style="width:${size * 0.8}px;height:${size * 0.8}px">${svg}</div></div>`
    : `<div style="width:${size}px;height:${size}px">${svg}</div>`;
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{width:100%;height:100%;display:block}</style>${inner}`);
  await page.screenshot({ path: new URL(`${dir}${file}`, import.meta.url).pathname, omitBackground: true });
}
await shot(192, 'icon-192.png');
await shot(512, 'icon-512.png');
await shot(512, 'icon-maskable-512.png', true);
// Iconos del APK (Android): se copian a android/app/src/main/res/mipmap-*/ al compilar.
mkdirSync(new URL('../android-icons/', import.meta.url), { recursive: true });
for (const [d, s] of [['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]]) {
  await shot(s, `ic_launcher-${d}.png`, false, '../android-icons/');
}
await browser.close();
console.log('Iconos generados');
