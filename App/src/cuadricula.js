// =====================================================
// Oddinote — the canvas grid (window.OdiCuadricula)
//
// Requested in GitHub discussion 12: that nodes snap to the grid and that its
// size can be changed. The settings and the math live here, with no React or DOM,
// so they can be tested from Node (scripts/test-cuadricula.js); Canvas.jsx uses
// them when moving and resizing.
//
// The settings belong to THIS machine (localStorage), like the drawing
// stabilizer: they don't travel in the project. That way there is nothing new to
// sync, and a teammate with a different grid size doesn't change anyone else's.
//
// The background dots fall on multiples of the step (Canvas shifts the background
// half a step for that): the corner of a snapped node lands ON TOP of a dot,
// which is what is expected when looking at the grid.
// =====================================================
(function () {
  const CLAVE = 'odinote.cuadricula';
  // 22 is what the original grid measured: anyone who touches nothing sees it unchanged.
  const PASO_NORMAL = 22;
  const PASO_MIN = 8;
  const PASO_MAX = 80;
  const PASOS_RAPIDOS = [11, 22, 44];
  const EVENTO = 'odi-cuadricula';

  // Whatever comes from localStorage can be anything (another version, a hand in
  // the developer tools): it is always left as something valid.
  function limpia(c) {
    const o = c && typeof c === 'object' ? c : {};
    let paso = Math.round(Number(o.paso));
    if (!isFinite(paso) || paso <= 0) paso = PASO_NORMAL;
    paso = Math.max(PASO_MIN, Math.min(PASO_MAX, paso));
    return { iman: o.iman === true, paso };
  }

  function almacen() {
    try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch (e) { return null; }
  }

  function lee(guardado) {
    const ls = guardado || almacen();
    try { return limpia(ls ? JSON.parse(ls.getItem(CLAVE) || 'null') : null); } catch (e) { return limpia(null); }
  }

  // Saves and notifies: the canvas, the magnet button and the Settings section
  // listen to the same event, so a change in one shows in the others.
  function guarda(cambio, guardado) {
    const ls = guardado || almacen();
    const nuevo = limpia({ ...lee(ls), ...(cambio || {}) });
    try { ls && ls.setItem(CLAVE, JSON.stringify(nuevo)); } catch (e) {}
    try {
      if (typeof window !== 'undefined' && window.dispatchEvent && typeof CustomEvent !== 'undefined') {
        window.dispatchEvent(new CustomEvent(EVENTO, { detail: nuevo }));
      }
    } catch (e) {}
    return nuevo;
  }

  // Does this gesture snap? Alt releases it while held, to place something
  // finely without going to turn the magnet off.
  function activa(c, ev) {
    return !!(c && c.iman) && !(ev && ev.altKey);
  }

  const pega = (v, paso) => Math.round(v / paso) * paso;

  // Resizing with the magnet: the edge being moved lands on the grid and the
  // opposite one stays where it was. If the grid would leave the node smaller
  // than its minimum, it stays at the minimum (rather than flipping it). `lado`
  // is 'r' | 'l' | 'b' | 't'; ini is the starting position and size on that
  // axis ({ p, t }) and `d` is how far the mouse has moved on the canvas.
  function estiraLado(lado, ini, d, paso, minimo) {
    if (lado === 'r' || lado === 'b') {
      let fin = pega(ini.p + ini.t + d, paso);
      if (fin - ini.p < minimo) fin = ini.p + minimo;
      return { p: ini.p, t: fin - ini.p };
    }
    const fin = ini.p + ini.t;
    let p = pega(ini.p + d, paso);
    if (fin - p < minimo) p = fin - minimo;
    return { p, t: fin - p };
  }

  // The background drawing for a step: the same little triangle as always (it
  // doesn't grow with the grid: at 80 it would be a blur), in the center of the
  // tile. One for the light theme and one for the dark, as in styles.css.
  function fondo(paso, oscuro) {
    const m = paso / 2;
    const n = (v) => Math.round(v * 10) / 10;
    const color = oscuro ? '%23F0EEF0' : '%231A1A1A';
    const opacidad = oscuro ? '0.18' : '0.13';
    return "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='" + paso + "' height='" + paso + "'%3E" +
      "%3Cpath d='M" + n(m) + ' ' + n(m - 1.5) + 'L' + n(m + 1.6) + ' ' + n(m + 1.3) + 'H' + n(m - 1.6) + "Z' fill='" + color + "' fill-opacity='" + opacidad + "'/%3E%3C/svg%3E\")";
  }

  const api = { CLAVE, EVENTO, PASO_NORMAL, PASO_MIN, PASO_MAX, PASOS_RAPIDOS, limpia, lee, guarda, activa, pega, estiraLado, fondo };
  if (typeof window !== 'undefined') window.OdiCuadricula = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
