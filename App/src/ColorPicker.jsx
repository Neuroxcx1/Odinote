// =====================================================
// Odinote — a single color picker for the whole app
//
// Before there were five hand-written palettes, each in its own file and with its
// own number of colors: twelve for drawing, eight for arrows, fourteen
// for document text, eight for underlining. None let you pick a
// color that wasn't in the list, so whoever wanted their brand's blue
// just didn't have it.
//
// Now it's the other way around: a few good colors at hand and a swatch that opens the
// system picker. Four and not twelve on purpose — a row of twelve similar
// circles forces you to compare, and comparing costs more than choosing.
//
// The only exception is the canvas background, which keeps its themes: there
// color isn't the writer's decision, it's the program's skin.
//
// And since 17 October 2026, «the rest» is no longer the Windows color
// window: it's a panel of our own (PanelColorLibre, below), the same on
// desktop, web and phone. The system window covered this panel, took
// the text selection away, wouldn't let you type a code and didn't even work on Android.
// =====================================================

// The four stroke ones: ink, wine, olive and blue. They are the app's
// own, so a board painted with them still looks like Oddinote.
window.COLORES_ODINOTE = ['#1A1A1A', '#E6544F', '#90B968', '#3D5A80'];

// The four for highlighting. They go apart because a marker has to let you read
// what's underneath: the ones above cover the text and don't work here.
window.COLORES_ODINOTE_SUAVES = ['#FFF3A3', '#FFC7C2', '#CFEFD6', '#CDE9FF'];

// White goes first among the background ones. Without it there's no way to return a
// note to its normal look: the lightest would be a cream and the note would
// stay yellowish forever.
window.COLORES_ODINOTE_FONDO = ['#FFFFFF', '#F7DA84', '#FBDFDD', '#E8F0DA'];

// The ones for the cursor of whoever buys a coffee. Gold goes FIRST and it's not
// just ordering decoration: it's the one advertised in the window itself —"the
// golden cursor"— and until now it wasn't in any swatch, so whoever paid for
// it had to go looking for it on the system wheel and guess the shade by eye.
// After it, white for dark canvases and two house ones. The arrow's
// body is dark and the chosen color is its border, so shades that blend
// into that body don't work here.
window.COLORES_ODINOTE_CURSOR = ['#E0A82E', '#FFFFFF', '#E6544F', '#3D5A80'];

// And an arrow's: black and white, nothing more. On the light canvas black
// shows and on the dark one white does, and that solves almost everything; the rest
// is in the rainbow. Besides, its side bar is narrow and no more fit.
window.COLORES_ODINOTE_FLECHA = ['#1A1A1A', '#FFFFFF'];

// ── The last ones used ──
//
// Whoever steps outside the palette almost always does it for something of their own: their
// brand color, their game's. And they'll want it again two minutes later, on
// another node. Without this they'd have to look for it on the wheel every time, and
// hitting the same shade by eye isn't possible.
//
// They're stored on the machine and not in the project: they're a habit of whoever
// works, not part of the board.
const CLAVE_RECIENTES = 'odinote.colores.recientes';
const MAX_RECIENTES = 6;

function leeRecientes() {
  try {
    const crudo = localStorage.getItem(CLAVE_RECIENTES);
    const lista = crudo ? JSON.parse(crudo) : [];
    return Array.isArray(lista) ? lista.filter(c => typeof c === 'string').slice(0, MAX_RECIENTES) : [];
  } catch (e) {
    return [];
  }
}

function apuntaReciente(color) {
  if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) return leeRecientes();
  const c = color.toLowerCase();
  const lista = [c, ...leeRecientes().filter(x => x.toLowerCase() !== c)].slice(0, MAX_RECIENTES);
  try { localStorage.setItem(CLAVE_RECIENTES, JSON.stringify(lista)); } catch (e) {}
  return lista;
}
// For whoever uses the panel without going through SelectorColor (the document).
window.odiLeeRecientes = leeRecientes;
window.odiApuntaReciente = apuntaReciente;

// =====================================================
// The color panel of our own (proposal C, chosen on 17 October)
//
// It replaces the Windows color window, which covered the panel, took away
// the text selection, didn't accept codes and on the phone didn't even exist. Here:
// a hue wheel with the saturation and brightness square inside, the
// eyedropper, the recents, the three codes (HEX, RGB and HSL) with their copy
// button, and the named palettes. The math lives in color-logica.js
// (window.OdiColor), with no React, with its test.
//
// What moves on the wheel gets applied as it goes (it's the only way to hit a
// shade) and is accepted on closing: with «Listo», by clicking outside or by pressing
// the rainbow again. Escape and «Antes» return the color it was opened with.
// =====================================================

// ── The named palettes ──
// On the machine, like the recents: they're a habit of whoever works and
// serve them in any project. To leave one in view inside a board
// there's the palette node («Paleta» button in an image's bar).
const CLAVE_PALETAS = 'odinote.paletas';
const MAX_PALETAS = 40;
const MAX_COLORES_PALETA = 16;

function leePaletas() {
  try {
    const lista = JSON.parse(localStorage.getItem(CLAVE_PALETAS) || '[]');
    if (!Array.isArray(lista)) return [];
    return lista.filter(p => p && typeof p.id === 'string' && Array.isArray(p.colores))
      .map(p => ({ id: p.id, nombre: String(p.nombre || ''), colores: p.colores.filter(c => /^#[0-9a-f]{6}$/i.test(c)).slice(0, MAX_COLORES_PALETA) }));
  } catch (e) {
    return [];
  }
}

function guardaPaletas(lista) {
  try { localStorage.setItem(CLAVE_PALETAS, JSON.stringify(lista.slice(0, MAX_PALETAS))); } catch (e) {}
  // The open panels find out (there can be more than one: the bar's
  // and a calendar's, for example).
  try { window.dispatchEvent(new Event('odi-paletas')); } catch (e) {}
}

// A new palette, the first in the list. Used by the panel and the
// «Paleta» button of images.
window.odiGuardaPaleta = function (nombre, colores) {
  const p = {
    id: 'pal-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e5).toString(36),
    nombre: String(nombre || '').slice(0, 60),
    colores: (colores || []).map(c => String(c).toUpperCase()).filter(c => /^#[0-9A-F]{6}$/.test(c)).slice(0, MAX_COLORES_PALETA),
  };
  guardaPaletas([p, ...leePaletas()]);
  return p;
};

// The colors of an image, from an address the browser can paint
// (media/…, blob:, data:). It's shrunk to 64 px before looking at it: to know which
// colors weigh in, not all the pixels are needed, and a 4,000 px photo
// would take a whole second.
window.odiPaletaDeImagen = async function (src, cuantos) {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = src;
  await img.decode();
  const k = Math.min(1, 64 / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
  const w = Math.max(1, Math.round((img.naturalWidth || 1) * k));
  const h = Math.max(1, Math.round((img.naturalHeight || 1) * k));
  const lienzo = document.createElement('canvas');
  lienzo.width = w; lienzo.height = h;
  const cx = lienzo.getContext('2d', { willReadFrequently: true });
  cx.drawImage(img, 0, 0, w, h);
  return window.OdiColor.paletaDeImagen(cx.getImageData(0, 0, w, h).data, cuantos || 6);
};

// ── The eyedropper when the browser doesn't bring one ──
// Chromium (the app and Chrome) has window.EyeDropper, which picks a color
// from any point on the screen. Firefox, Safari and the phone don't: there
// you tap an image on the canvas and the pixel under the finger is read.
function cuentagotasDeLienzo() {
  return new Promise((resolve) => {
    document.body.classList.add('odi-cuentagotas');
    const acaba = (valor) => {
      document.removeEventListener('pointerdown', toca, true);
      document.removeEventListener('keydown', tecla, true);
      document.body.classList.remove('odi-cuentagotas');
      resolve(valor);
    };
    const tecla = (e) => { if (e.key === 'Escape') { e.stopPropagation(); acaba(null); } };
    const toca = (e) => {
      if (e.target.closest && e.target.closest('.panel-color')) return;
      e.preventDefault();
      e.stopPropagation();
      // The click following this tap isn't for the canvas either.
      const tragaClic = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
      document.addEventListener('click', tragaClic, { capture: true, once: true });
      setTimeout(() => document.removeEventListener('click', tragaClic, true), 600);
      let img = e.target.tagName === 'IMG' ? e.target : null;
      if (!img && e.target.closest) {
        const nodo = e.target.closest('.item, .col-child-wrap');
        img = nodo ? nodo.querySelector('img') : null;
      }
      if (!img || !img.naturalWidth) { acaba('nada'); return; }
      try {
        const r = img.getBoundingClientRect();
        const x = Math.min(img.naturalWidth - 1, Math.max(0, Math.floor((e.clientX - r.left) / r.width * img.naturalWidth)));
        const y = Math.min(img.naturalHeight - 1, Math.max(0, Math.floor((e.clientY - r.top) / r.height * img.naturalHeight)));
        const lienzo = document.createElement('canvas');
        lienzo.width = 1; lienzo.height = 1;
        const cx = lienzo.getContext('2d', { willReadFrequently: true });
        cx.drawImage(img, x, y, 1, 1, 0, 0, 1, 1);
        const d = cx.getImageData(0, 0, 1, 1).data;
        acaba(window.OdiColor.rgbAHex({ r: d[0], g: d[1], b: d[2] }));
      } catch (err) {
        // An image from another site without permission to read it "taints" the canvas.
        acaba('protegida');
      }
    };
    document.addEventListener('pointerdown', toca, true);
    document.addEventListener('keydown', tecla, true);
  });
}

const tostada = (es, en) => { if (window.showToast) window.showToast(window.t(es, en)); };

// embedded: inside the side panel (the one for «Color de fondo», the text one…)
// instead of in a separate window. Requested by users on seeing them together: two
// pickers side by side were redundant; only the big one is left, with its
// history and the usual colors as the first palette. There's no «outside»
// or Escape to close it there: the panel that contains it closes it. Each color
// accepted (releasing the wheel, Enter in a field, a swatch) goes
// to the history with onFin.
function PanelColorLibre({ valor, recientes, onVivo, onListo, onCancela, onFin, alTocar, ancla, enHoja, incrustado, paleta, incluirTransparente }) {
  const { useState, useRef, useEffect, useLayoutEffect } = React;
  const C = window.OdiColor;
  const deReserva = (paleta || []).find(c => C.hexARgb(c)) || '#1A1A1A';
  const deInicio = C.rgbAHex(C.hexARgb(C.hexARgb(valor || '') ? valor : deReserva));
  const esTransparente = valor === 'transparent' || valor === '';
  const antes = useRef(deInicio);
  // The color lives in HSV: it's what the wheel (hue) and the square
  // (saturation and brightness) draw. Storing it as HEX would lose the hue of grays:
  // lowering the brightness to zero would make the wheel jump to red.
  const [hsv, setHsv] = useState(() => C.rgbAHsv(C.hexARgb(deInicio)));
  const hex = C.rgbAHex(C.hsvARgb(hsv));
  const hexRef = useRef(hex);
  hexRef.current = hex;

  // What's dragged is sent once per frame, not on every mouse
  // movement: this way a stroll around the wheel doesn't flood the node with changes.
  const pendiente = useRef(null);
  const manda = (h) => {
    if (pendiente.current == null) {
      requestAnimationFrame(() => {
        const c = pendiente.current;
        pendiente.current = null;
        if (c) onVivo(c);
      });
    }
    pendiente.current = h;
  };
  // The last color set, immediately (hexRef waits for it to be painted).
  const ultimo = useRef(deInicio);
  const termina = (c) => { if (onFin && c) onFin(c); };
  const ponHsv = (n) => { setHsv(n); ultimo.current = C.rgbAHex(C.hsvARgb(n)); manda(ultimo.current); };
  // A color that arrives ready-made (field, recent, palette, eyedropper). If it's a
  // gray, the wheel's hue stays where it was.
  const ponHex = (h) => {
    const rgb = C.hexARgb(h);
    if (!rgb) return;
    const n = C.rgbAHsv(rgb);
    if (n.s < 0.5 || n.v < 0.5) n.h = hsv.h;
    setHsv(n);
    ultimo.current = C.rgbAHex(rgb);
    manda(ultimo.current);
  };

  // ── The fields ──
  // They're typed freely and applied with Enter or on leaving; Escape returns what
  // was there. While typing in one, the others follow the color.
  const [campos, setCampos] = useState(() => C.textos(deInicio));
  const escribiendo = useRef(null);
  useEffect(() => {
    const t = C.textos(hex);
    setCampos(prev => {
      if (!escribiendo.current) return t;
      const n = { hex: t.hex, rgb: t.rgb, hsl: t.hsl, copia: t.copia };
      n[escribiendo.current] = prev[escribiendo.current];
      return n;
    });
  }, [hex]);
  const aplicaCampo = (clave) => {
    const leido = C.lee(campos[clave], clave);
    escribiendo.current = null;
    if (leido) { ponHex(C.rgbAHex(leido)); termina(C.rgbAHex(leido)); }
    else setCampos(C.textos(hexRef.current));
  };
  const copia = async (clave) => {
    const texto = C.textos(hex).copia[clave];
    try {
      await navigator.clipboard.writeText(texto);
      tostada('Copiado: ' + texto, 'Copied: ' + texto);
    } catch (e) {
      tostada('No se pudo copiar: ' + texto, 'Could not copy: ' + texto);
    }
  };

  // ── The wheel and the square ──
  // A single element receives the pointer and decides on press what is dragged: the
  // ring (hue) or the square (saturation and brightness). Measured in panel px.
  const RUEDA = enHoja ? 220 : 180;
  const GROSOR = enHoja ? 22 : 18;
  const CUADRO = Math.round((RUEDA - 2 * GROSOR - 10) / Math.SQRT2);
  const ruedaRef = useRef(null);
  const arrastre = useRef(null);
  const desdePuntero = (e, que) => {
    const r = ruedaRef.current.getBoundingClientRect();
    const x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2;
    if (que === 'tono') {
      let h = Math.atan2(x, -y) * 180 / Math.PI;
      if (h < 0) h += 360;
      ponHsv({ h, s: hsvRef.current.s, v: hsvRef.current.v });
      return;
    }
    const lado = CUADRO * (r.width / RUEDA);
    const s = Math.min(100, Math.max(0, (x + lado / 2) / lado * 100));
    const v = Math.min(100, Math.max(0, 100 - (y + lado / 2) / lado * 100));
    ponHsv({ h: hsvRef.current.h, s, v });
  };
  // ponHsv reads hsv from the current render: during a drag the
  // latest must be read, or the hue and the square would overwrite each other.
  const hsvRef = useRef(hsv);
  hsvRef.current = hsv;
  const alPulsar = (e) => {
    e.preventDefault();
    const r = ruedaRef.current.getBoundingClientRect();
    const k = r.width / RUEDA;
    const x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2;
    const d = Math.hypot(x, y);
    const medio = CUADRO * k / 2;
    let que = null;
    if (Math.abs(x) <= medio + 4 && Math.abs(y) <= medio + 4) que = 'cuadro';
    else if (d >= (RUEDA / 2 - GROSOR - 6) * k && d <= (RUEDA / 2 + 4) * k) que = 'tono';
    if (!que) return;
    // Black, white and grays have no hue: moving the ring from there
    // changed nothing, and with the usual black text it looked broken. On grabbing
    // the ring from such a color it's given saturation and brightness so the hue
    // shows up right away.
    const actual = hsvRef.current;
    if (que === 'tono' && (actual.s < 8 || actual.v < 15)) {
      hsvRef.current = { h: actual.h, s: Math.max(actual.s, 80), v: Math.max(actual.v, 80) };
    }
    arrastre.current = que;
    try { ruedaRef.current.setPointerCapture(e.pointerId); } catch (err) {}
    desdePuntero(e, que);
  };
  const alMover = (e) => { if (arrastre.current) desdePuntero(e, arrastre.current); };
  const alSoltar = () => {
    if (!arrastre.current) return;
    arrastre.current = null;
    termina(ultimo.current);
  };
  // With the keyboard: arrows on the wheel (hue) and on the square (saturation and brightness).
  const teclaRueda = (e, que) => {
    const paso = e.shiftKey ? 10 : 1;
    const n = { h: hsv.h, s: hsv.s, v: hsv.v };
    if (que === 'tono') {
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') n.h = (n.h + paso) % 360;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') n.h = (n.h - paso + 360) % 360;
      else return;
    } else {
      if (e.key === 'ArrowRight') n.s = Math.min(100, n.s + paso);
      else if (e.key === 'ArrowLeft') n.s = Math.max(0, n.s - paso);
      else if (e.key === 'ArrowUp') n.v = Math.min(100, n.v + paso);
      else if (e.key === 'ArrowDown') n.v = Math.max(0, n.v - paso);
      else return;
    }
    e.preventDefault();
    ponHsv(n);
  };

  // ── The eyedropper ──
  const [conGotero, setConGotero] = useState(false);
  const cuentagotas = async () => {
    if (window.EyeDropper) {
      try {
        const r = await new window.EyeDropper().open();
        if (r && r.sRGBHex) {
          const h = r.sRGBHex.length === 7 ? r.sRGBHex : C.rgbAHex(C.lee(r.sRGBHex, 'rgb') || { r: 0, g: 0, b: 0 });
          ponHex(h);
          termina(C.rgbAHex(C.hexARgb(h)));
        }
      } catch (e) { /* Escape: nothing was picked */ }
      return;
    }
    setConGotero(true);
    tostada('Toca una imagen del lienzo para coger su color (Escape para dejarlo).', 'Tap an image on the canvas to pick its colour (Escape to stop).');
    const r = await cuentagotasDeLienzo();
    setConGotero(false);
    if (r === 'nada') tostada('Ahí no hay ninguna imagen.', 'There is no image there.');
    else if (r === 'protegida') tostada('Esa imagen no deja leer sus colores.', 'That image does not let its colours be read.');
    else if (r) { ponHex(r); termina(r); }
  };

  // ── The palettes ──
  const [paletas, setPaletas] = useState(leePaletas);
  const [renombrando, setRenombrando] = useState(null);
  const nombreRef = useRef(null);
  const [borrando, setBorrando] = useState(null);
  useEffect(() => {
    const al = () => setPaletas(leePaletas());
    window.addEventListener('odi-paletas', al);
    return () => window.removeEventListener('odi-paletas', al);
  }, []);
  const cambiaPaletas = (f) => { const n = f(leePaletas()); guardaPaletas(n); setPaletas(n); };
  const nuevaPaleta = () => {
    const p = window.odiGuardaPaleta(window.t('Paleta ', 'Palette ') + (paletas.length + 1), [hex]);
    setPaletas(leePaletas());
    setRenombrando(p.id);
  };
  const anadeA = (id) => cambiaPaletas(l => l.map(p => (p.id !== id || p.colores.includes(hex) || p.colores.length >= MAX_COLORES_PALETA) ? p : { id: p.id, nombre: p.nombre, colores: [...p.colores, hex] }));
  const quitaDe = (id, c) => cambiaPaletas(l => l.map(p => p.id !== id ? p : { id: p.id, nombre: p.nombre, colores: p.colores.filter(x => x !== c) }));
  const renombra = (id, nombre) => { cambiaPaletas(l => l.map(p => p.id !== id ? p : { id: p.id, nombre: nombre.slice(0, 60), colores: p.colores })); setRenombrando(null); };
  const borra = (id) => { cambiaPaletas(l => l.filter(p => p.id !== id)); setBorrando(null); };

  const archivoRef = useRef(null);
  const deImagen = async (archivo) => {
    if (!archivo) return;
    const url = URL.createObjectURL(archivo);
    try {
      const colores = await window.odiPaletaDeImagen(url, 6);
      if (!colores.length) { tostada('En esa imagen no hay colores que sacar.', 'There are no colours to take from that image.'); return; }
      const nombre = String(archivo.name || '').replace(/\.[^.]+$/, '') || window.t('imagen', 'image');
      window.odiGuardaPaleta(window.t('De ', 'From ') + nombre, colores);
      setPaletas(leePaletas());
      tostada('Paleta sacada de la imagen.', 'Palette taken from the image.');
    } catch (e) {
      tostada('No se pudo leer esa imagen.', 'Could not read that image.');
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  // ── Where it goes ──
  // On desktop, attached to the side of the panel where the rainbow is (the
  // node bar's, the text one's…), on the right if it fits and otherwise on the
  // left, and without leaving the window. On the phone it goes inside the
  // bottom sheet, which takes care of placing it.
  const panelRef = useRef(null);
  const [sitio, setSitio] = useState(null);
  useLayoutEffect(() => {
    if (enHoja || incrustado) return;
    const coloca = () => {
      const el = panelRef.current;
      if (!el || !ancla) return;
      const caja = (ancla.closest && ancla.closest('.ctx-popout, .ctx-sidebar, .text-sidebar, .tfs-panel, .cal-color-pop, .modal, [role="dialog"]')) || ancla;
      const rc = caja.getBoundingClientRect(), rb = ancla.getBoundingClientRect();
      const w = el.offsetWidth, h = el.offsetHeight;
      const W = window.innerWidth, H = window.innerHeight;
      let left = rc.right + 10;
      if (left + w > W - 8) left = rc.left - w - 10;
      if (left < 8) left = Math.max(8, Math.min(W - w - 8, rb.left));
      let top = rb.top - 60;
      top = Math.max(8, Math.min(top, H - h - 8));
      setSitio({ left, top });
    };
    coloca();
    window.addEventListener('resize', coloca);
    return () => window.removeEventListener('resize', coloca);
  }, [ancla, enHoja, incrustado]);

  // ── Cerrar ──
  const listoRef = useRef(onListo);
  listoRef.current = onListo;
  const cancelaRef = useRef(onCancela);
  cancelaRef.current = onCancela;
  useEffect(() => {
    const tecla = (e) => {
      if (e.key !== 'Escape' || conGotero) return;
      // In a field, Escape only undoes what was typed in it.
      if (e.target && e.target.closest && e.target.closest('.panel-color input')) return;
      e.stopPropagation();
      cancelaRef.current();
    };
    document.addEventListener('keydown', tecla, true);
    // On the phone's sheet and inside a side panel, Escape does (it returns
    // the color), but clicking outside closes nothing: whoever contains it closes it.
    if (enHoja || incrustado) return () => document.removeEventListener('keydown', tecla, true);
    const fuera = (e) => {
      if (conGotero) return;
      if (panelRef.current && panelRef.current.contains(e.target)) return;
      if (ancla && ancla.contains(e.target)) return;
      listoRef.current(hexRef.current);
    };
    document.addEventListener('pointerdown', fuera, true);
    return () => {
      document.removeEventListener('keydown', tecla, true);
      document.removeEventListener('pointerdown', fuera, true);
    };
  }, [ancla, enHoja, incrustado, conGotero]);

  // Nothing that happens in here should reach the canvas: the panel is painted in
  // the body, but React passes events through the component tree, and the
  // canvas would take a click here as a click on the empty space (and drop the node).
  // And a click on a swatch must not take focus away from the text being colored.
  const aislado = {
    onMouseDown: (e) => {
      e.stopPropagation();
      // Before a field takes focus: whoever colors text records their
      // selection here so it can be restored.
      if (alTocar) alTocar();
      if (!(e.target.closest && e.target.closest('input'))) e.preventDefault();
    },
    onPointerDown: (e) => e.stopPropagation(),
    onClick: (e) => e.stopPropagation(),
    onDoubleClick: (e) => e.stopPropagation(),
    onKeyDown: (e) => e.stopPropagation(),
    onWheel: (e) => e.stopPropagation(),
    onContextMenu: (e) => e.stopPropagation(),
  };

  const casilla = (c, extra) => (
    <button
      key={c + (extra && extra.clave ? extra.clave : '')}
      type="button"
      className={`panel-color-casilla ${c === hex ? 'activa' : ''}`}
      style={{ background: c }}
      title={(extra && extra.titulo) || c}
      aria-label={c}
      onClick={() => { ponHex(c); termina(c); }}
      onContextMenu={extra && extra.alQuitar ? (e) => { e.preventDefault(); extra.alQuitar(); } : undefined}
    />
  );

  const fila = (clave, etiqueta) => (
    <div className="panel-color-fila" key={clave}>
      <span className="panel-color-etiqueta">{etiqueta}</span>
      <input
        className="panel-color-campo"
        value={campos[clave]}
        spellCheck={false}
        aria-label={etiqueta}
        onFocus={(e) => { escribiendo.current = clave; e.target.select(); }}
        onChange={(e) => { const v = e.target.value; setCampos(prev => { const n = { hex: prev.hex, rgb: prev.rgb, hsl: prev.hsl, copia: prev.copia }; n[clave] = v; return n; }); }}
        onBlur={() => aplicaCampo(clave)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); }
          else if (e.key === 'Escape') { escribiendo.current = null; setCampos(C.textos(hexRef.current)); e.target.blur(); }
        }}
      />
      <button type="button" className="panel-color-icono" onClick={() => copia(clave)}
        title={window.t('Copiar ', 'Copy ') + C.textos(hex).copia[clave]} aria-label={window.t('Copiar ', 'Copy ') + etiqueta}>
        <span className="material-symbols-rounded">content_copy</span>
      </button>
    </div>
  );

  const tonoPuro = C.rgbAHex(C.hsvARgb({ h: hsv.h, s: 100, v: 100 }));
  const angulo = hsv.h * Math.PI / 180;
  const radioAro = RUEDA / 2 - GROSOR / 2;

  const cuerpo = (
    <div
      ref={panelRef}
      className={`panel-color ${enHoja ? 'en-hoja' : ''} ${incrustado ? 'incrustado' : ''}`}
      style={(enHoja || incrustado) ? undefined : { left: sitio ? sitio.left : -9999, top: sitio ? sitio.top : 0, visibility: sitio ? 'visible' : 'hidden' }}
      role="dialog"
      aria-label={window.t('Elegir un color', 'Pick a colour')}
      {...aislado}
    >
      <div className="panel-color-izq">
        <div
          ref={ruedaRef}
          className="panel-color-rueda"
          style={{ width: RUEDA, height: RUEDA }}
          onPointerDown={alPulsar}
          onPointerMove={alMover}
          onPointerUp={alSoltar}
          onPointerCancel={alSoltar}
        >
          <div className="panel-color-aro" style={{ WebkitMask: `radial-gradient(circle, transparent ${RUEDA / 2 - GROSOR - 1}px, #000 ${RUEDA / 2 - GROSOR}px)`, mask: `radial-gradient(circle, transparent ${RUEDA / 2 - GROSOR - 1}px, #000 ${RUEDA / 2 - GROSOR}px)` }} />
          <div className="panel-color-aro-borde" style={{ inset: GROSOR }} />
          <div
            className="panel-color-cuadro"
            tabIndex={0}
            role="slider"
            aria-label={window.t('Saturación y brillo', 'Saturation and brightness')}
            aria-valuetext={`${Math.round(hsv.s)}%, ${Math.round(hsv.v)}%`}
            onKeyDown={(e) => teclaRueda(e, 'cuadro')}
            style={{
              width: CUADRO, height: CUADRO,
              background: `linear-gradient(to top, #000, rgba(0,0,0,0)), linear-gradient(to right, #fff, ${tonoPuro})`,
            }}
          >
            <i className="panel-color-mira" style={{ left: hsv.s + '%', top: (100 - hsv.v) + '%', background: hex }} />
          </div>
          <i
            className="panel-color-mira aro"
            tabIndex={0}
            role="slider"
            aria-label={window.t('Tono', 'Hue')}
            aria-valuenow={Math.round(hsv.h)}
            onKeyDown={(e) => teclaRueda(e, 'tono')}
            style={{ left: RUEDA / 2 + Math.sin(angulo) * radioAro, top: RUEDA / 2 - Math.cos(angulo) * radioAro, background: tonoPuro }}
          />
        </div>
        <div className="panel-color-bajo-rueda">
          <button type="button" className={`panel-color-icono gotero ${conGotero ? 'activo' : ''}`} onClick={cuentagotas}
            title={window.t('Cuentagotas: coger un color de la pantalla', 'Eyedropper: pick a colour from the screen')}
            aria-label={window.t('Cuentagotas', 'Eyedropper')}>
            <span className="material-symbols-rounded">colorize</span>
          </button>
          <span className="panel-color-gotero-texto">{window.t('Cuentagotas', 'Eyedropper')}</span>
        </div>
      </div>

      <div className="panel-color-der">
        <div className="panel-color-arriba">
          <button type="button" className="panel-color-antes" style={{ background: antes.current }}
            onClick={() => ponHex(antes.current)}
            title={window.t('Antes: ', 'Before: ') + antes.current + window.t(' (pulsa para volver a él)', ' (click to go back to it)')}>
            <span style={{ color: C.luminancia(antes.current) > 0.45 ? '#1A1A1A' : '#FFFFFF' }}>{window.t('Antes', 'Before')}</span>
          </button>
          <span className="panel-color-ahora" style={{ background: hex }}>
            <span style={{ color: C.luminancia(hex) > 0.45 ? '#1A1A1A' : '#FFFFFF' }}>{window.t('Ahora', 'Now')}</span>
          </span>
          {/* Not on the phone's sheet: «Aceptar» is already at the bottom, full
              width, and two buttons doing the same made people hesitate. */}
          {!enHoja && (
            <button type="button" className="panel-color-listo" onClick={() => onListo && onListo(ultimo.current)}>
              {window.t('Listo', 'Done')}
            </button>
          )}
        </div>
        {fila('hex', 'HEX')}
        {fila('rgb', 'RGB')}
        {fila('hsl', 'HSL')}

        {/* The history: the last ones used, on any node. */}
        <div className="panel-color-tit">{window.t('Historial', 'History')}</div>
        <div className="panel-color-historial">
          {(recientes || []).length
            ? (recientes || []).slice(0, 10).map(c => casilla(c.toUpperCase(), { clave: '-r' }))
            : <span className="panel-color-vacio">{window.t('Aquí salen los últimos que uses.', 'The last ones you use show up here.')}</span>}
        </div>

        <div className="panel-color-tit">{window.t('Paletas', 'Palettes')}</div>
        <div className="panel-color-paletas">
          {/* The usual ones of this place (the background ones, the text ones…), and «no
              color» where it can be removed. They aren't deleted or renamed. */}
          {((paleta && paleta.length) || incluirTransparente) && (
            <div className="panel-color-paleta fija">
              <span className="panel-color-nombre" title={window.t('Los de siempre', 'The usual ones')}>{window.t('Básicos', 'Basics')}</span>
              <div className="panel-color-paleta-casillas">
                {incluirTransparente && (
                  <button
                    type="button"
                    className={`panel-color-casilla sin-color ${esTransparente ? 'activa' : ''}`}
                    title={window.t('Sin color', 'No colour')}
                    aria-label={window.t('Sin color', 'No colour')}
                    onClick={() => { onVivo('transparent'); termina('transparent'); }}
                  />
                )}
                {(paleta || []).filter(c => C.hexARgb(c)).map(c => casilla(C.rgbAHex(C.hexARgb(c)), { clave: '-b' }))}
              </div>
            </div>
          )}
          {paletas.length === 0 && !incrustado && (
            <div className="panel-color-vacio">
              {window.t('Aún no hay paletas. «Nueva» guarda el color de ahora; «De imagen» saca los de una foto.',
                'No palettes yet. "New" keeps the current colour; "From image" takes them from a photo.')}
            </div>
          )}
          {paletas.map(p => (
            <div className="panel-color-paleta" key={p.id}>
              {renombrando === p.id ? (
                <span className="panel-color-nombre-caja">
                  <input
                    ref={nombreRef}
                    className="panel-color-nombre-campo"
                    autoFocus
                    defaultValue={p.nombre}
                    onFocus={(e) => e.target.select()}
                    onBlur={(e) => renombra(p.id, e.target.value.trim() || p.nombre)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); }
                      else if (e.key === 'Escape') { e.preventDefault(); setRenombrando(null); }
                    }}
                  />
                  {/* Requested by users: with Enter or by clicking outside it
                      was already saved, but it wasn't clear how to finish. */}
                  <button
                    type="button"
                    className="panel-color-ok"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => renombra(p.id, ((nombreRef.current && nombreRef.current.value) || '').trim() || p.nombre)}
                  >
                    OK
                  </button>
                </span>
              ) : (
                <span className="panel-color-nombre" onDoubleClick={() => setRenombrando(p.id)}
                  title={window.t('Doble clic para cambiarle el nombre', 'Double-click to rename')}>{p.nombre}</span>
              )}
              <div className="panel-color-paleta-casillas">
                {p.colores.map(c => casilla(c, {
                  clave: '-' + p.id,
                  titulo: c + window.t(' · clic derecho para quitarlo', ' · right-click to remove it'),
                  alQuitar: () => quitaDe(p.id, c),
                }))}
                <button type="button" className="panel-color-mas" onClick={() => anadeA(p.id)}
                  title={window.t('Añadir el color de ahora', 'Add the current colour')} aria-label={window.t('Añadir el color de ahora', 'Add the current colour')}>
                  <span className="material-symbols-rounded">add</span>
                </button>
              </div>
              <button type="button" className={`panel-color-borra ${borrando === p.id ? 'seguro' : ''}`}
                onClick={() => (borrando === p.id ? borra(p.id) : setBorrando(p.id))}
                onMouseLeave={() => setBorrando(b => (b === p.id ? null : b))}
                title={borrando === p.id ? window.t('Pulsa otra vez para borrarla', 'Click again to delete it') : window.t('Borrar la paleta', 'Delete the palette')}
                aria-label={window.t('Borrar la paleta', 'Delete the palette')}>
                <span className="material-symbols-rounded">{borrando === p.id ? 'delete_forever' : 'delete'}</span>
              </button>
            </div>
          ))}
        </div>
        <div className="panel-color-botones">
          <button type="button" className="panel-color-boton verde" onClick={nuevaPaleta}>
            <span className="material-symbols-rounded">add</span>{window.t('Nueva', 'New')}
          </button>
          <button type="button" className="panel-color-boton" onClick={() => archivoRef.current && archivoRef.current.click()}>
            <span className="material-symbols-rounded">image</span>{window.t('De imagen', 'From image')}
          </button>
          <input ref={archivoRef} type="file" accept="image/*" style={{ display: 'none' }}
            onChange={(e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; deImagen(f); }} />
        </div>
      </div>
    </div>
  );

  if (enHoja || incrustado || !window.ReactDOM || !window.ReactDOM.createPortal) return cuerpo;
  return window.ReactDOM.createPortal(cuerpo, document.body);
}
window.PanelColorLibre = PanelColorLibre;

window.SelectorColor = function SelectorColor({
  valor,
  onCambio,
  colores,
  tam = 24,
  incluirTransparente = false,
  etiquetaLibre,
  // Everything in one row instead of three. Requested by whoever has width and no height.
  compacto = false,
  // The big panel inside the panel that contains it, without the usual
  // circles or the rainbow (see PanelColorLibre, «incrustado»). For the
  // side panels, where it fits; the narrow places (an arrow's bar,
  // the roulette's row) keep the rainbow.
  entero = false,
  // The accept button's color. Green across the app; the crown window
  // asks for gold, because there gold is what has been bought.
  acento,
  acentoTexto,
}) {
  const { useRef, useState } = React;
  // The rainbow: the panel is placed beside it and doesn't close when pressed.
  const libreRef = useRef(null);
  const paleta = colores || window.COLORES_ODINOTE;

  // With a finger the panel goes in a sheet at the bottom, full width (see below).
  const conDedo = typeof window !== 'undefined' && !!(window.odiIsMobile && window.odiIsMobile());
  const [ruedaAbierta, setRuedaAbierta] = useState(false);
  const [libreAbierto, setLibreAbierto] = useState(false);

  const [recientes, setRecientes] = useState(leeRecientes);
  // The color there was when the big panel was opened: Escape goes back to it.
  const alAbrirEntero = useRef(valor);

  // While the panel is moved the color is applied as it goes —it's the only way to
  // hit a shade— but it is NOT accepted until closing, and that's why we
  // have to remember where it came from.
  //
  // The wheel not accepting anything also fixes the history. Browsers
  // report the change on every mouse movement, so recording
  // it there filled the list with six nearly identical shades of the same
  // color: you picked a red and the whole history turned red. Now a whole stroll
  // around the wheel leaves a single entry, the one that's accepted.
  const [eligiendo, setEligiendo] = useState(null);

  // ── Not losing what's selected ──
  //
  // Two things sweep it away. Pressing a swatch takes focus from the
  // text, and that's avoided by canceling the mousedown. But typing a code in the
  // panel puts focus on its field and the selection goes with it, so it has to
  // be recorded beforehand and restored right before applying the color.
  //
  // Without this, picking a color and then typing came out as the previous color.
  const rango = useRef(null);

  const apuntaSeleccion = () => {
    try {
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount) return;
      const r = sel.getRangeAt(0);
      // One in a field of the panel itself isn't the colored text's.
      const n = r.commonAncestorContainer;
      const el = n && (n.nodeType === 1 ? n : n.parentElement);
      if (el && el.closest && el.closest('.panel-color')) return;
      rango.current = r.cloneRange();
    } catch (e) {}
  };
  // With the panel already open there's no click on the rainbow to record it: it's
  // recorded on appearing.
  React.useEffect(() => { if (entero) apuntaSeleccion(); }, []);

  const devuelveSeleccion = () => {
    try {
      if (!rango.current) return;
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(rango.current);
    } catch (e) {}
  };

  const sinRobarFoco = (e) => { e.preventDefault(); apuntaSeleccion(); };

  const norm = (c) => (typeof c === 'string' ? c.trim().toLowerCase() : '');
  const actual = norm(valor);
  const enPaleta = paleta.some(c => norm(c) === actual) ||
                   (incluirTransparente && (actual === 'transparent' || actual === ''));

  const marco = (activo) => (activo ? '2.5px solid var(--wine)' : '1.5px solid var(--line-soft)');
  const redondo = { width: tam + 'px', height: tam + 'px', borderRadius: '50%', cursor: 'pointer', padding: 0 };

  // Picking from the palette or the recents is immediate: there's nothing to
  // confirm, it was known which color it was before pressing.
  const elige = (c) => {
    setEligiendo(null);
    setRecientes(apuntaReciente(c));
    devuelveSeleccion();
    onCambio(c);
  };

  // In a wrapping row, not in a fixed-width grid. A connector's side bar
  // is 86 pixels wide: with fixed columns the content spilled out of the
  // panel and the swatches piled up any which way.
  const enFila = { display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' };

  const enCurso = (c) => setEligiendo(prev => (
    prev === null ? { previo: valor || '#1A1A1A', actual: c } : { ...prev, actual: c }
  ));

  // ── The swatches, each defined only once ──
  //
  // They're pulled out of the return because there are two ways to lay them out —in rows or all
  // in a line— and what can't happen is two copies of the same button: the
  // next time one is touched, it gets fixed in one and stays broken in the
  // other.

  // The recents are a bit smaller. It's not decoration: this way they're told apart from
  // the palette when they sit in the same row, with no need for a label.
  const casillaReciente = (c) => (
    <button
      key={'reciente-' + c}
      type="button"
      style={{
        width: (tam - 5) + 'px', height: (tam - 5) + 'px', borderRadius: '50%',
        padding: 0, cursor: 'pointer', background: c,
        border: norm(c) === actual ? '2px solid var(--wine)' : '1.5px solid var(--line-soft)',
      }}
      onMouseDown={sinRobarFoco}
      onClick={() => elige(c)}
      title={window.t('Usado hace poco: ', 'Used recently: ') + c}
      aria-label={c}
    />
  );

  const casillaNinguno = () => (
    <button
      key="ninguno"
      type="button"
      className="selector-color-ninguno"
      style={{ ...redondo, border: marco(actual === 'transparent' || actual === '') }}
      onMouseDown={sinRobarFoco}
      onClick={() => elige('transparent')}
      title={window.t('Sin color', 'No colour')}
      aria-label={window.t('Sin color', 'No colour')}
    />
  );

  const casillaPaleta = (c) => (
    <button
      key={c}
      type="button"
      style={{ ...redondo, background: c, border: marco(norm(c) === actual) }}
      onMouseDown={sinRobarFoco}
      onClick={() => elige(c)}
      title={c}
      aria-label={c}
    />
  );

  // What moves in the panel is applied immediately and is NOT accepted: that
  // is done by closing it (Listo, clicking outside or going back to the rainbow). This way a whole
  // stroll around the wheel leaves a single entry in the recents.
  const vivo = (c) => { enCurso(c); devuelveSeleccion(); onCambio(c); };
  const cierraLibre = (aceptando, c) => {
    setLibreAbierto(false);
    setRuedaAbierta(false);
    if (aceptando) {
      const final = c || (eligiendo && eligiendo.actual);
      if (final && (eligiendo || norm(final) !== actual)) elige(final);
      else setEligiendo(null);
      return;
    }
    // Without accepting (Escape, the sheet's X, tapping outside the sheet) it
    // gets undone: whoever closes like this doesn't want to keep what they were trying.
    if (eligiendo) {
      const previo = eligiendo.previo;
      setEligiendo(null);
      devuelveSeleccion();
      onCambio(previo);
    }
  };

  // The rainbow: always a rainbow, whether or not a free color is set. If it showed
  // the chosen color it'd be mistaken for one more swatch of the palette and would stop
  // reading as "there's more here". That it's chosen is seen by the ring, same as
  // on the others.
  const casillaLibre = () => (
    <button
      key="libre"
      ref={libreRef}
      type="button"
      className={`selector-color-libre ${(libreAbierto || ruedaAbierta) ? 'abierto' : ''}`}
      style={{
        ...redondo,
        position: 'relative',
        border: marco(!enPaleta || libreAbierto),
        background: 'conic-gradient(#E6544F, #DDAF2C, #90B968, #3CA59E, #3D5A80, #955BA5, #E6544F)',
      }}
      onMouseDown={sinRobarFoco}
      onClick={() => {
        if (conDedo) { setRuedaAbierta(true); return; }
        if (libreAbierto) cierraLibre(true);
        else setLibreAbierto(true);
      }}
      title={etiquetaLibre || window.t('Elegir otro color', 'Pick another colour')}
      aria-label={etiquetaLibre || window.t('Elegir otro color', 'Pick another colour')}
      aria-expanded={libreAbierto || ruedaAbierta}
    />
  );

  // ── On the phone: the panel in a sheet at the bottom, full width ──
  //
  // At first the finger's wheel lived inside the panel itself, and on a node's
  // panel it looked fine. But a ONE-LINE panel is eighty-odd pixels tall: nothing
  // fit there, the panel overflowed and there was no way even to close it. So
  // it goes separately, stuck to the bottom, which is where fingers reach well. Through a
  // portal to the body on purpose: inside the panel, any ancestor with a
  // transform would have trapped it again.
  //
  // And it closes in three ways —Aceptar, the X, or tapping outside—, because the
  // failure that bothered people most wasn't seeing it badly: it was not being able to remove it.
  const panelLibre = () => {
    if (!window.PanelColorLibre) return null;
    const Panel = window.PanelColorLibre;
    if (!conDedo) {
      if (!libreAbierto) return null;
      return (
        <Panel
          valor={valor}
          recientes={recientes}
          ancla={libreRef.current}
          onVivo={vivo}
          onListo={(c) => cierraLibre(true, c)}
          onCancela={() => cierraLibre(false)}
        />
      );
    }
    if (!ruedaAbierta || !window.ReactDOM || !window.ReactDOM.createPortal) return null;
    return window.ReactDOM.createPortal(
      <div
        className="odi-hoja-color-fondo"
        style={{ position: 'fixed', inset: 0, zIndex: 900, background: 'rgba(20,18,26,0.42)' }}
        onMouseDown={(e) => { if (e.target === e.currentTarget) { sinRobarFoco(e); cierraLibre(false); } }}
      >
        <div
          className="odi-hoja-color"
          style={{
            position: 'absolute', left: 0, right: 0, bottom: 0,
            background: 'var(--paper, #FAF9F5)',
            borderTop: '1.5px solid var(--line)',
            borderRadius: '16px 16px 0 0',
            padding: ' 14px 14px calc(14px + env(safe-area-inset-bottom)) 14px',
            display: 'flex', flexDirection: 'column', gap: '10px',
            maxHeight: '88vh',
            boxShadow: '0 -8px 30px rgba(0,0,0,0.18)',
          }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
            <span style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--ink, #1A1A1A)' }}>
              {window.t('Más colores', 'More colours')}
            </span>
            <button
              type="button"
              style={{
                width: '34px', height: '34px', borderRadius: '9px', padding: 0, lineHeight: 1,
                border: '1.5px solid var(--line-soft)', background: 'transparent',
                color: 'var(--ink-3, #595459)', fontSize: '18px', cursor: 'pointer',
              }}
              onMouseDown={sinRobarFoco}
              onClick={() => cierraLibre(false)}
              title={window.t('Cerrar', 'Close')}
              aria-label={window.t('Cerrar', 'Close')}
            >
              ×
            </button>
          </div>

          <div style={{ overflowY: 'auto', overscrollBehavior: 'contain', minHeight: 0 }}>
            <Panel
              enHoja
              valor={valor}
              recientes={recientes}
              onVivo={vivo}
              onListo={(c) => cierraLibre(true, c)}
              onCancela={() => cierraLibre(false)}
            />
          </div>

          <button
            type="button"
            style={{
              padding: '12px', borderRadius: '10px', border: 'none',
              background: acento || 'var(--olive, #6A8546)', color: acentoTexto || '#FFF',
              fontWeight: 700, fontSize: '13.5px', cursor: 'pointer',
            }}
            onMouseDown={sinRobarFoco}
            onClick={() => cierraLibre(true)}
          >
            {window.t('Aceptar', 'Accept')}
          </button>
        </div>
      </div>,
      document.body
    );
  };


  // ── Everything in a row, in a single line ──
  //
  // For whoever has plenty of width and no hurry about height: a window,
  // not an 86-pixel side bar. Spread over three rows —recents,
  // palette, rainbow— none reached half the width and the window
  // was left with a hole next to the colors.
  //
  // ── Why the history goes on the RIGHT and with a clock in front ──
  //
  // The first version of this row put the recents on the left and
  // separated them from the palette with a one-pixel line. It wasn't understood: the
  // line isn't visible on a dark background, and without the label it had in the
  // three-row version, eleven circles in a row look like one long palette. Whoever
  // used it assumed the history was the right-hand part —the fixed one—,
  // picked a new color, saw that part didn't change and concluded the
  // history was broken. It worked; it just wasn't visible.
  //
  // Now the usual ones go first, because they never change, and after a
  // real separation comes the history with a clock in front. The newly
  // picked color appears right after the clock, which is where one is
  // looking on releasing the wheel.
  if (entero && !conDedo && window.PanelColorLibre) {
    const Panel = window.PanelColorLibre;
    return (
      <div className="selector-color-caja entero">
        <Panel
          incrustado
          valor={valor}
          recientes={recientes}
          paleta={paleta}
          incluirTransparente={incluirTransparente}
          alTocar={apuntaSeleccion}
          onVivo={(c) => { devuelveSeleccion(); onCambio(c); }}
          onFin={(c) => setRecientes(apuntaReciente(c))}
          onListo={(c) => {
            if (c && norm(c) !== actual) { devuelveSeleccion(); onCambio(c); }
            if (c) setRecientes(apuntaReciente(c));
            // The panel that contains it closes (the bars listen for this).
            try { window.dispatchEvent(new CustomEvent('odi-color-listo')); } catch (e) {}
          }}
          onCancela={() => {
            // Escape: the color there was on opening is returned and it closes.
            const antes = alAbrirEntero.current;
            if (antes && norm(antes) !== actual) { devuelveSeleccion(); onCambio(antes); }
            try { window.dispatchEvent(new CustomEvent('odi-color-listo')); } catch (e) {}
          }}
        />
      </div>
    );
  }

  if (compacto) {
    return (
      <div className="selector-color-caja" style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
        <div className="selector-color" style={enFila}>
          {incluirTransparente && casillaNinguno()}
          {paleta.map(casillaPaleta)}
          {casillaLibre()}

          {recientes.length > 0 && (
            <span
              className="selector-color-raya"
              aria-hidden="true"
              style={{ height: (tam + 2) + 'px' }}
            />
          )}
          {recientes.length > 0 && (
            <span
              className="material-symbols-rounded selector-color-reloj"
              title={window.t('Los últimos que usaste', 'The last ones you used')}
              aria-label={window.t('Los últimos que usaste', 'The last ones you used')}
            >
              schedule
            </span>
          )}
          {recientes.map(casillaReciente)}
        </div>
        {panelLibre()}
      </div>
    );
  }

  return (
    <div className="selector-color-caja" style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>

      {/* ── 1. The last ones you used ── */}
      {recientes.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <div style={{ fontSize: '10px', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--ink-3, #8E8A8E)' }}>
            {window.t('Los últimos que usaste', 'The last ones you used')}
          </div>
          <div className="selector-color-recientes" style={{ ...enFila, gap: '5px' }}>
            {recientes.map(casillaReciente)}
          </div>
        </div>
      )}

      {/* ── 2. The usual ones ── */}
      <div className="selector-color" style={enFila}>
        {incluirTransparente && casillaNinguno()}
        {paleta.map(casillaPaleta)}
      </div>

      {/* ── 3. The rainbow ── */}
      <div style={enFila}>
        {casillaLibre()}
      </div>
      {panelLibre()}
    </div>
  );
};
