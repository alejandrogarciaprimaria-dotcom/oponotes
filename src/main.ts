// Punto de entrada: estilos, rutas y modo sin conexión.

import './styles/app.css';
import { registerSW } from 'virtual:pwa-register';
import { requestPersistence, isNative } from './platform/files';
import { renderEditor } from './ui/editor-view';
import { renderLatency } from './ui/latency-view';
import { renderFavorites, renderFolder, renderLibrary, renderRecent, renderTag, renderTrash } from './ui/library';
import { route, startRouter } from './ui/router';
import { renderSettings } from './ui/settings-view';
import { renderStats } from './ui/stats-view';
import { getSettings } from './data/repo';
import { toast } from './ui/dom';

route(/^\/$/, renderLibrary);
route(/^\/papelera$/, renderTrash);
route(/^\/recientes$/, renderRecent);
route(/^\/favoritos$/, renderFavorites);
route(/^\/carpeta\/([^/]+)$/, renderFolder);
route(/^\/etiqueta\/([^/]+)$/, renderTag);
route(/^\/ajustes$/, renderSettings);
route(/^\/latencia$/, renderLatency);
route(/^\/cuaderno\/([^/]+)$/, renderEditor);
route(/^\/estadisticas$/, renderStats);

// Tema claro u oscuro guardado en los ajustes.
void getSettings().then((s) => (document.documentElement.dataset.theme = s.theme));

startRouter();
void requestPersistence();

if (!isNative() && 'serviceWorker' in navigator) {
  registerSW({
    immediate: true,
    onOfflineReady() {
      toast('Oponotes ya funciona sin conexión');
    },
  });
}
