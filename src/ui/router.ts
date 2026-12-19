// Navegación por "#/ruta" (funciona sin servidor y sin conexión).

type Handler = (root: HTMLElement, params: string[]) => Promise<void> | void;
type Leave = () => Promise<void> | void;

const routes: [RegExp, Handler][] = [];
let leaveHook: Leave | null = null;

export function route(pattern: RegExp, handler: Handler) {
  routes.push([pattern, handler]);
}

/** La vista actual puede registrar algo que hacer al salir (p. ej. guardar). */
export function onLeave(fn: Leave | null) {
  leaveHook = fn;
}

export function go(hash: string, reload = false) {
  if (location.hash === hash || (hash === '#/' && location.hash === '')) {
    if (reload) void render();
  } else {
    location.hash = hash;
  }
}

let rendering = Promise.resolve();

export function render(): Promise<void> {
  rendering = rendering.then(async () => {
    const root = document.getElementById('app')!;
    if (leaveHook) {
      const f = leaveHook;
      leaveHook = null;
      await f();
    }
    const path = location.hash.replace(/^#/, '') || '/';
    for (const [re, handler] of routes) {
      const m = path.match(re);
      if (m) {
        await handler(root, m.slice(1).map(decodeURIComponent));
        return;
      }
    }
    location.hash = '#/';
  }).catch((e) => {
    console.error(e);
    document.getElementById('app')!.innerHTML = `<div class="error"><h2>Algo ha fallado</h2><p>${String(e?.message ?? e).replace(/[<>&]/g, '')}</p><p><a href="#/">Volver a la biblioteca</a></p></div>`;
  });
  return rendering;
}

export function startRouter() {
  window.addEventListener('hashchange', () => void render());
  void render();
}
