// =====================================================
// Oddinote — the window: "always on top" without borders
//
// Requested: a button that keeps the program above all other windows and,
// at the same time, without Windows' typical borders, like PureRef.
// It is the pin: far top right, on the search bar's line (in
// the home header and floating on the canvas); it was first on the
// left, next to the avatar, and wasn't liked. Both say the same because they read
// the window's state, not their own.
//
// When pinned, the window has no title bar (see main.js: the bar is a separate
// page and the application, when pinning, covers it), so it is moved by
// dragging the empty areas of the application's top bar: those
// marked with data-mueve-ventana. It is resized by the edges, as
// always, and can be made small.
//
// Desktop app only: on the web and on the phone there is no
// window to pin and the pin doesn't show.
// =====================================================

function useVentana() {
  const api = window.electronAPI && window.electronAPI.ventana;
  const [est, setEst] = React.useState({ fijada: false });
  React.useEffect(() => {
    if (!api) return;
    let vivo = true;
    api.estado().then(e => { if (vivo && e) setEst(e); });
    const quita = api.alCambiar(e => setEst(e || {}));
    return () => { vivo = false; quita && quita(); };
  }, []);
  return [est, api];
}

// The chosen transparency is remembered for the next time it is pinned. From 10
// to 100 %: below that, a window on top of everything and almost invisible would be
// impossible to find.
const OPACIDAD_CLAVE = 'odinote.opacidad_fijada';
const leeOpacidad = () => {
  try {
    const v = parseFloat(localStorage.getItem(OPACIDAD_CLAVE));
    return v >= 0.1 && v <= 1 ? v : 1;
  } catch (e) { return 1; }
};

function BotonFijar({ className }) {
  const [est, api] = useVentana();
  const [opacidad, setOpacidad] = React.useState(leeOpacidad);
  const [abierta, setAbierta] = React.useState(false);
  const cierre = React.useRef(null);
  if (!api) return null;
  const fijada = !!est.fijada;
  const cambiaOpacidad = (v) => {
    setOpacidad(v);
    try { localStorage.setItem(OPACIDAD_CLAVE, String(v)); } catch (e) {}
    api.opacidad && api.opacidad(v);
  };
  // With some slack on leaving: between the pin and the little bar there is a gap, and
  // without it it closed when moving the mouse down toward it.
  const entra = () => { clearTimeout(cierre.current); if (fijada) setAbierta(true); };
  const sale = () => { clearTimeout(cierre.current); cierre.current = setTimeout(() => setAbierta(false), 260); };
  return (
    <span className="fijar-caja" onMouseEnter={entra} onMouseLeave={sale}>
    <button
      className={`boton-fijar ${fijada ? 'fijada' : ''} ${className || ''}`}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={async (e) => {
        e.stopPropagation();
        const r = await api.fija(!fijada);
        window.playAudioTone && window.playAudioTone('click');
        // The transparency from last time, as soon as it is pinned (on release
        // the window goes back to being fully visible on its own: see main.js).
        if (r && r.fijada && api.opacidad) api.opacidad(opacidad);
        setAbierta(false);
        // The first time, how it is moved now that it has no title bar.
        if (r && r.fijada && !window.__odiAvisoFijada) {
          window.__odiAvisoFijada = true;
          window.showToast && window.showToast(window.t(
            'Siempre encima y sin bordes. Muévela arrastrando la barra de arriba; la chincheta la suelta.',
            'Always on top and borderless. Move it by dragging the top bar; the pin releases it.'));
        }
      }}
      title={fijada
        ? window.t('Soltar: volver a la ventana normal', 'Unpin: back to a normal window')
        : window.t('Fijar: siempre encima y sin bordes', 'Pin: always on top, borderless')}
      aria-pressed={fijada}
    >
      <span className="material-symbols-rounded">push_pin</span>
    </button>
    {/* Only with the window pinned: to see what is underneath through it. */}
    {fijada && abierta && (
      <div className="fijar-opacidad" onMouseDown={(e) => e.stopPropagation()}>
        <div className="fijar-opacidad-panel">
          <div className="fijar-opacidad-fila">
            <span>{window.t('Opacidad', 'Opacity')}</span>
            <span>{Math.round(opacidad * 100)} %</span>
          </div>
          <input
            type="range"
            min="10" max="100" step="5"
            value={Math.round(opacidad * 100)}
            onChange={(e) => cambiaOpacidad(Number(e.target.value) / 100)}
            aria-label={window.t('Opacidad de la ventana', 'Window opacity')}
          />
        </div>
      </div>
    )}
    </span>
  );
}

// The mark on <html> (for the drag areas' cursor) and the pinned
// window's drag. Only once, on load.
(function () {
  const api = window.electronAPI && window.electronAPI.ventana;
  if (!api) return;
  const marca = (e) => document.documentElement.toggleAttribute('data-ventana-fijada', !!(e && e.fijada));
  api.estado().then(marca);
  api.alCambiar(marca);
  // Only if pressed RIGHT on the empty area (not on a button inside): the
  // top bar is full of things that have to keep working.
  document.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || !document.documentElement.hasAttribute('data-ventana-fijada')) return;
    const t = e.target;
    if (!t || !t.hasAttribute || !t.hasAttribute('data-mueve-ventana')) return;
    e.preventDefault();
    e.stopPropagation();
    api.arrastra('inicio');
    const suelta = () => {
      api.arrastra('fin');
      window.removeEventListener('mouseup', suelta, true);
      window.removeEventListener('blur', suelta);
    };
    window.addEventListener('mouseup', suelta, true);
    window.addEventListener('blur', suelta);
  }, true);
})();

// ── The size of the whole application (Settings) ──
//
// Requested like this: on a 4K screen the buttons at the top come out tiny, and on
// a 720 one you'd want to see more things at once. A bar from 50 % to 200 %,
// and the application behind changes while dragging, to see what is
// being done. The Settings window doesn't change with it (whoever
// paints it compensates, with onCambia): if it grew under the mouse, the bar would escape
// from the pointer on every step.
//
// At the top end, the cap is what fits: below 860 px of width the
// application switches to the phone layout (touch.js), so a
// 1366 px screen can't go beyond 150 %.
//
// It is Chromium's zoom (main.js, ventana:escala). On the web there is no way to
// touch it from the page: there the browser's own is explained.
const ESCALA_ANCHO_MINIMO = 900;
const ESCALAS_RAPIDAS = [0.75, 1, 1.25, 1.5];

function AjusteEscala({ onCambia, onArrastra }) {
  const { useState, useEffect, useRef } = React;
  const api = window.electronAPI && window.electronAPI.ventana && window.electronAPI.ventana.escala ? window.electronAPI.ventana : null;
  const [escala, setEscala] = useState(1);
  const pendiente = useRef(null);
  const barraRef = useRef(null);

  // The cap comes from the WINDOW's width in real pixels (what it measures in
  // CSS times the scale it already has), not from the screen's: with the window at
  // 1280 on a 1920 monitor, 200 % left it at 640 and the application
  // went into phone mode. It is measured once on open: while dragging,
  // the CSS width changes with the scale and the cap would dance.
  const [anchoReal, setAnchoReal] = useState(window.innerWidth);
  const maximo = Math.max(1, Math.min(2, Math.floor(anchoReal / ESCALA_ANCHO_MINIMO * 20) / 20));

  useEffect(() => {
    if (!api || !api.leeEscala) return;
    api.leeEscala().then(f => {
      if (!f) return;
      setEscala(f);
      setAnchoReal(window.innerWidth * f);
      onCambia && onCambia(f);
    }).catch(() => {});
  }, []);

  // Releasing the bar: the real «change». React's onChange fires on
  // every movement, like onInput, and would save config.json on every step.
  const ponRef = useRef(null);
  useEffect(() => {
    const b = barraRef.current;
    if (!b) return;
    const alSoltar = () => { ponRef.current && ponRef.current(Number(b.value) / 100, true); onArrastra && onArrastra(false); };
    b.addEventListener('change', alSoltar);
    return () => b.removeEventListener('change', alSoltar);
  }, [api]);

  if (!api) {
    return (
      <p className="ajuste-escala-nota">
        {window.t(
          'En el navegador, el tamaño lo pone el propio navegador: Ctrl + y Ctrl − (o ⌘ + y ⌘ − en Mac), y Ctrl 0 para volver.',
          'In the browser, size is set by the browser itself: Ctrl + and Ctrl − (or ⌘ + and ⌘ − on Mac), and Ctrl 0 to reset.')}
      </p>
    );
  }

  // While dragging it is sent once per frame and without saving; on release
  // it is saved. That way config.json isn't written forty times per second.
  const pon = (f, guardar) => {
    const v = Math.max(0.5, Math.min(maximo, Math.round(f * 100) / 100));
    setEscala(v);
    onCambia && onCambia(v);
    if (guardar) { pendiente.current = null; api.escala(v, true); return; }
    if (pendiente.current == null) {
      requestAnimationFrame(() => {
        const x = pendiente.current;
        pendiente.current = null;
        if (x != null) api.escala(x, false);
      });
    }
    pendiente.current = v;
  };

  ponRef.current = pon;
  const pct = Math.round(escala * 100);
  return (
    <div className="ajuste-escala">
      <div className="ajuste-escala-fila">
        <span className="material-symbols-rounded ajuste-escala-icono pequena" aria-hidden="true">text_fields</span>
        <input
          ref={barraRef}
          type="range"
          className="ajuste-escala-barra"
          min={50}
          max={Math.round(maximo * 100)}
          step={5}
          value={pct}
          aria-label={window.t('Tamaño de la interfaz', 'Interface size')}
          onPointerDown={() => onArrastra && onArrastra(true)}
          onPointerUp={() => onArrastra && onArrastra(false)}
          onChange={(e) => pon(Number(e.target.value) / 100, false)}
        />
        <span className="material-symbols-rounded ajuste-escala-icono grande" aria-hidden="true">text_fields</span>
        <span className="ajuste-escala-valor">{pct} %</span>
      </div>
      <div className="ajuste-escala-rapidos">
        {ESCALAS_RAPIDAS.filter(f => f <= maximo + 0.001).map(f => (
          <button
            key={f}
            type="button"
            className={`ajuste-escala-rapido ${Math.abs(f - escala) < 0.001 ? 'activo' : ''}`}
            onClick={() => pon(f, true)}
          >
            {Math.round(f * 100)} %{f === 1 ? window.t(' (normal)', ' (normal)') : ''}
          </button>
        ))}
      </div>
      {maximo < 2 && (
        <p className="ajuste-escala-nota">
          {window.t(
            `En esta pantalla llega hasta el ${Math.round(maximo * 100)} %: más grande, la aplicación ya no cabría y se pondría como en el teléfono.`,
            `On this screen it goes up to ${Math.round(maximo * 100)} %: any bigger and the app would no longer fit and would switch to the phone layout.`)}
        </p>
      )}
    </div>
  );
}

// ── The canvas grid (GitHub discussion 12) ──
// Only in Settings (it wasn't wanted next to the zoom). Reads and writes through
// window.OdiCuadricula (src/cuadricula.js), which notifies with an event: the canvas
// changes the background at once, which is where the size is noticed.
function PanelCuadricula() {
  const { useState, useEffect } = React;
  const C = window.OdiCuadricula;
  const [c, setC] = useState(() => (C ? C.lee() : null));
  useEffect(() => {
    if (!C) return;
    const al = (e) => setC((e && e.detail) || C.lee());
    window.addEventListener(C.EVENTO, al);
    return () => window.removeEventListener(C.EVENTO, al);
  }, []);
  if (!C || !c) return null;
  const nombres = { 11: window.t('Fina', 'Fine'), 22: window.t('Normal', 'Normal'), 44: window.t('Ancha', 'Wide') };
  return (
    <div className="ajuste-cuadricula">
      <button
        type="button"
        role="switch"
        aria-checked={c.iman}
        className={'cuadricula-interruptor' + (c.iman ? ' on' : '')}
        onClick={() => { C.guarda({ iman: !c.iman }); window.playAudioTone && window.playAudioTone('click'); }}
      >
        <span className="cuadricula-carril" aria-hidden="true"><i /></span>
        <span>{window.t('Pegar los nodos a la cuadrícula', 'Snap nodes to the grid')}</span>
      </button>
      <div className="ajuste-escala-fila">
        <span className="material-symbols-rounded cuadricula-paso-icono" aria-hidden="true">grid_4x4</span>
        <input
          type="range"
          className="ajuste-escala-barra"
          min={C.PASO_MIN}
          max={C.PASO_MAX}
          step={1}
          value={c.paso}
          aria-label={window.t('Tamaño de la cuadrícula', 'Grid size')}
          onChange={(e) => C.guarda({ paso: Number(e.target.value) })}
        />
        <span className="ajuste-escala-valor">{c.paso} px</span>
      </div>
      <div className="ajuste-escala-rapidos">
        {C.PASOS_RAPIDOS.map(p => (
          <button
            key={p}
            type="button"
            className={'ajuste-escala-rapido' + (p === c.paso ? ' activo' : '')}
            onClick={() => C.guarda({ paso: p })}
          >
            {nombres[p] || (p + ' px')}
          </button>
        ))}
      </div>
      <p className="ajuste-escala-nota">
        {window.t("Mantén Alt mientras mueves para colocar un nodo libre. Atajo: Ctrl+'", "Hold Alt while moving to place a node freely. Shortcut: Ctrl+'")}
      </p>
    </div>
  );
}

window.PanelCuadricula = PanelCuadricula;

// ── Usage statistics: disclosing them ──
// The app sends statistics to Google Analytics (src/analytics.js) and that has
// to be disclosed. No switch to turn them off is wanted (it would empty the
// figures) nor a big notice: only that Settings say it happens. It goes ONLY in
// English, on purpose: no window.t, so it doesn't enter the
// phrase catalog. If analytics.js starts sending something else, change it
// here and in PRIVACY.md.
//
// «Pseudonymous» and not «anonymous»: there is a per-device identifier and the
// city comes from the IP, and under the GDPR that is pseudonymous data; calling it
// anonymous would be misleading. In the EU/EEA, the United Kingdom and Switzerland that
// identifier is not stored (Consent Mode in index.html). The link to the policy is
// opened with window.open, like the other external links: on desktop it is
// picked up by main.js's setWindowOpenHandler and goes to the browser.
const URL_PRIVACIDAD = 'https://oddinote-web.vercel.app/privacy.html';
function TextoEstadisticas() {
  const abrePolitica = (e) => {
    e.preventDefault();
    window.open(URL_PRIVACIDAD, '_blank', 'noopener,noreferrer');
  };
  return (
    <p>
      Oddinote sends pseudonymous usage statistics to Google Analytics: when it is opened and for how long it is used, which kinds of node are created, whether live rooms and Drive work, and the approximate country and city of the connection. In the EU/EEA, the UK and Switzerland no statistics identifier is stored on your device. Your name, your email and your notes are never sent.{' '}
      <a href={URL_PRIVACIDAD} target="_blank" rel="noopener noreferrer" onClick={abrePolitica}>Privacy policy</a>
    </p>
  );
}

window.TextoEstadisticas = TextoEstadisticas;

// ── Automatic updates (Settings) ──
// localStorage `odinote.actualiza_sola`, on by default. On Windows:
// download and install on their own on close (app.jsx, checkUpdates). On Android
// it can't be installed without Google Play: there it only decides whether to notify on open.
function AjusteActualizaSola() {
  const { useState } = React;
  const [si, setSi] = useState(() => { try { return localStorage.getItem('odinote.actualiza_sola') !== '0'; } catch (e) { return true; } });
  const [buscando, setBuscando] = useState(false);
  const android = window.ODINOTE_PLATFORM === 'android';
  const cambia = () => {
    const v = !si;
    setSi(v);
    try { localStorage.setItem('odinote.actualiza_sola', v ? '1' : '0'); } catch (e) {}
    window.playAudioTone && window.playAudioTone('click');
  };
  return (
    <div className="ajuste-cuadricula">
      <button type="button" role="switch" aria-checked={si} className={'cuadricula-interruptor' + (si ? ' on' : '')} onClick={cambia}>
        <span className="cuadricula-carril" aria-hidden="true"><i /></span>
        <span>{android ? window.t('Avisarme de las versiones nuevas', 'Tell me about new versions') : window.t('Actualizar automáticamente', 'Update automatically')}</span>
      </button>
      <p className="ajuste-escala-nota">
        {android
          ? window.t('Al abrir Oddinote mira si hay una versión nueva y te ofrece descargarla.', 'When Oddinote opens it checks for a new version and offers to download it.')
          : window.t('Las versiones nuevas se descargan solas y se instalan al cerrar Oddinote. Tus notas no se tocan.', 'New versions download by themselves and install when you close Oddinote. Your notes are not touched.')}
      </p>
      {/* Dedicated button: the white of the size buttons clashed in dark mode. */}
      <button
        type="button"
        className={'boton-buscar' + (buscando ? ' buscando' : '')}
        disabled={buscando}
        onClick={async () => { setBuscando(true); try { await (window.odiBuscaActualizacion && window.odiBuscaActualizacion()); } finally { setBuscando(false); } }}
      >
        <span className="material-symbols-rounded" aria-hidden="true">sync</span>
        <span>{buscando ? window.t('Buscando…', 'Checking…') : window.t('Buscar ahora', 'Check now')}</span>
      </button>
    </div>
  );
}

window.AjusteActualizaSola = AjusteActualizaSola;

// ── The spell checker (Settings) ──
// Two switches, on by default: automatically correct obvious
// words and mark grammar in blue (src/escritura.js reads them from
// localStorage on every use, so nobody needs to be notified).
function AjusteCorrector() {
  const { useState } = React;
  const lee = (k) => { try { return localStorage.getItem(k) !== '0'; } catch (e) { return true; } };
  const [auto, setAuto] = useState(() => lee('odinote.autocorrige'));
  const [azul, setAzul] = useState(() => lee('odinote.gramatica_azul'));
  const pon = (k, v, set) => {
    set(v);
    try { localStorage.setItem(k, v ? '1' : '0'); } catch (e) {}
    window.playAudioTone && window.playAudioTone('click');
  };
  return (
    <div className="ajuste-cuadricula">
      <button type="button" role="switch" aria-checked={auto} className={'cuadricula-interruptor' + (auto ? ' on' : '')} onClick={() => pon('odinote.autocorrige', !auto, setAuto)}>
        <span className="cuadricula-carril" aria-hidden="true"><i /></span>
        <span>{window.t('Corregir solas las palabras obvias', 'Fix obvious words automatically')}</span>
      </button>
      <button type="button" role="switch" aria-checked={azul} className={'cuadricula-interruptor' + (azul ? ' on' : '')} onClick={() => pon('odinote.gramatica_azul', !azul, setAzul)}>
        <span className="cuadricula-carril" aria-hidden="true"><i /></span>
        <span>{window.t('Marcar la gramática en azul', 'Underline grammar in blue')}</span>
      </button>
      <p className="ajuste-escala-nota">
        {window.t('Solo con la aplicación en español. Si corrige algo que no querías, pulsa Retroceso justo después y vuelve lo que escribiste. Todo se hace en tu ordenador: el texto no sale de él.',
          'Only with the app in Spanish. If it fixes something you did not want, press Backspace right after and what you typed comes back. Everything happens on your computer: the text never leaves it.')}
      </p>
    </div>
  );
}
window.AjusteCorrector = AjusteCorrector;
window.BotonFijar = BotonFijar;
window.useVentana = useVentana;
window.AjusteEscala = AjusteEscala;
