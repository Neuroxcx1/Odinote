// =====================================================
// Oddinote — alignment and spacing guides when dragging a node.
//
//   window.OdiAlineacion.calcula({ x, y, w, h, otros, umbral })
//     → { x, y, guiasX, guiasY, espacios }
//
// No React, so it can be tested (scripts/test-alineacion.js). Requested on
// 2/12: before, only ONE guide showed up, you couldn't center inside a frame
// (frames gave no center) and equal spacing only showed when the node sat
// right between two neighbors. Now, as in Figma:
//   · it snaps to edges and centers of any node, frames and columns
//     included, and ALL matching guides are drawn, not just one;
//   · equal spacing compares the gap to the neighbor with ANY gap that
//     already exists between two nodes on the canvas (ahead, behind, in
//     another row…), horizontally and vertically, and marks every equal one;
//   · the threshold is given by the caller in canvas units (8 screen px
//     divided by the zoom): at low zoom it used to barely snap and at high
//     zoom it snapped too much.
// =====================================================
(function () {
  const EPS = 0.75;        // two "equal" values (half-pixel rounding)

  // The horizontal gaps between nodes: for each node, its nearest neighbor to
  // the right that shares a vertical band with it. They are stored with the
  // band they occupy so they can be drawn. Same thing vertically.
  function separaciones(cajas) {
    const h = [], v = [];
    for (let i = 0; i < cajas.length; i++) {
      const a = cajas[i];
      let derecha = null, abajo = null;
      for (let j = 0; j < cajas.length; j++) {
        if (i === j) continue;
        const b = cajas[j];
        const solapaY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 4;
        const solapaX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 4;
        if (solapaY && b.x >= a.x + a.w - EPS && (!derecha || b.x < derecha.x)) derecha = b;
        if (solapaX && b.y >= a.y + a.h - EPS && (!abajo || b.y < abajo.y)) abajo = b;
      }
      if (derecha) {
        const g = derecha.x - (a.x + a.w);
        if (g > 1) {
          const y0 = Math.max(a.y, derecha.y), y1 = Math.min(a.y + a.h, derecha.y + derecha.h);
          h.push({ g, x: a.x + a.w, y: (y0 + y1) / 2 });
        }
      }
      if (abajo) {
        const g = abajo.y - (a.y + a.h);
        if (g > 1) {
          const x0 = Math.max(a.x, abajo.x), x1 = Math.min(a.x + a.w, abajo.x + abajo.w);
          v.push({ g, y: a.y + a.h, x: (x0 + x1) / 2 });
        }
      }
    }
    return { h, v };
  }
  // The gaps don't change while dragging (the other nodes stay still): they
  // are computed once per list of nodes.
  let cacheOtros = null, cacheSep = null;
  function separacionesDe(otros) {
    if (otros !== cacheOtros) { cacheOtros = otros; cacheSep = separaciones(otros); }
    return cacheSep;
  }

  // The best snap on one axis: between the node's points (start, center,
  // end) and the other nodes' lines. Returns the offset and ALL the lines that
  // end up aligned after snapping.
  function alineaEje(pos, tam, otros, eje, umbral) {
    const P = eje === 'x' ? 'x' : 'y', T = eje === 'x' ? 'w' : 'h';
    const mios = [pos, pos + tam / 2, pos + tam];
    let mejor = null;
    for (const o of otros) {
      const lineas = [o[P], o[P] + o[T] / 2, o[P] + o[T]];
      for (const l of lineas) {
        for (let k = 0; k < 3; k++) {
          const d = l - mios[k];
          if (Math.abs(d) < umbral && (!mejor || Math.abs(d) < Math.abs(mejor.d) - 0.01)) mejor = { d };
        }
      }
    }
    if (!mejor) return null;
    const nuevo = pos + mejor.d;
    const finales = [nuevo, nuevo + tam / 2, nuevo + tam];
    // All the lines that match any of the three points of the already-snapped node.
    const guias = [];
    for (const o of otros) {
      const lineas = [o[P], o[P] + o[T] / 2, o[P] + o[T]];
      for (const l of lineas) if (finales.some(f => Math.abs(f - l) < EPS)) guias.push({ v: l, o });
    }
    return { pos: nuevo, d: mejor.d, guias };
  }

  // Equal spacing on one axis. `fila` are the nodes that share a band with the
  // dragged one on the other axis; `refs` all the gaps on the canvas.
  function espaciaEje(pos, tam, fila, refs, eje, umbral) {
    const P = eje === 'x' ? 'x' : 'y', T = eje === 'x' ? 'w' : 'h';
    let antes = null, despues = null;
    for (const o of fila) {
      if (o[P] + o[T] <= pos + umbral && (!antes || o[P] + o[T] > antes[P] + antes[T])) antes = o;
      if (o[P] >= pos + tam - umbral && (!despues || o[P] < despues[P])) despues = o;
    }
    const opciones = [];
    if (antes && despues) {
      const libre = despues[P] - (antes[P] + antes[T]) - tam;
      if (libre > 0) opciones.push({ pos: antes[P] + antes[T] + libre / 2, g: libre / 2, centro: true });
    }
    for (const r of refs) {
      if (antes) opciones.push({ pos: antes[P] + antes[T] + r.g, g: r.g });
      if (despues) opciones.push({ pos: despues[P] - r.g - tam, g: r.g });
    }
    let mejor = null;
    for (const op of opciones) {
      const d = op.pos - pos;
      if (Math.abs(d) < umbral && (!mejor || Math.abs(d) < Math.abs(mejor.d) - 0.01)) mejor = { ...op, d };
    }
    if (!mejor) return null;
    return { pos: mejor.pos, d: mejor.d, g: mejor.g, antes, despues };
  }

  function calcula({ x, y, w, h, otros, umbral }) {
    const lista = (otros || []).filter(o => o && o.w > 0 && o.h > 0);
    const u = umbral > 0 ? umbral : 8;
    const sep = separacionesDe(otros);

    // Aligning and spacing compete on each axis: whichever asks for the smaller
    // move wins.
    const ax = alineaEje(x, w, lista, 'x', u);
    const ay = alineaEje(y, h, lista, 'y', u);
    const filaX = lista.filter(o => Math.min(y + h, o.y + o.h) - Math.max(y, o.y) > 4);
    const filaY = lista.filter(o => Math.min(x + w, o.x + o.w) - Math.max(x, o.x) > 4);
    const ex = espaciaEje(x, w, filaX, sep.h, 'x', u);
    const ey = espaciaEje(y, h, filaY, sep.v, 'y', u);

    let nx = x, ny = y, usaEx = false, usaEy = false;
    if (ex && (!ax || Math.abs(ex.d) < Math.abs(ax.d) - 0.01)) nx = ex.pos; else if (ax) nx = ax.pos;
    if (ey && (!ay || Math.abs(ey.d) < Math.abs(ay.d) - 0.01)) ny = ey.pos; else if (ay) ny = ay.pos;
    // The spacing marks also show up if aligning won but lands in the same
    // place (both at once, as in Figma).
    usaEx = !!ex && Math.abs(ex.pos - nx) < EPS;
    usaEy = !!ey && Math.abs(ey.pos - ny) < EPS;

    // The guides are recomputed with the final position (the snap on the other
    // axis may have changed what ends up aligned).
    const guiasX = [], guiasY = [];
    const vistoX = new Set(), vistoY = new Set();
    for (const o of lista) {
      for (const l of [o.x, o.x + o.w / 2, o.x + o.w]) {
        if ([nx, nx + w / 2, nx + w].some(f => Math.abs(f - l) < EPS)) {
          const k = Math.round(l * 2);
          const y1 = Math.min(ny, o.y), y2 = Math.max(ny + h, o.y + o.h);
          const ya = guiasX.find(g => Math.round(g.x * 2) === k);
          if (ya) { ya.y1 = Math.min(ya.y1, y1); ya.y2 = Math.max(ya.y2, y2); }
          else if (!vistoX.has(k)) { vistoX.add(k); guiasX.push({ x: l, y1, y2 }); }
        }
      }
      for (const l of [o.y, o.y + o.h / 2, o.y + o.h]) {
        if ([ny, ny + h / 2, ny + h].some(f => Math.abs(f - l) < EPS)) {
          const k = Math.round(l * 2);
          const x1 = Math.min(nx, o.x), x2 = Math.max(nx + w, o.x + o.w);
          const ya = guiasY.find(g => Math.round(g.y * 2) === k);
          if (ya) { ya.x1 = Math.min(ya.x1, x1); ya.x2 = Math.max(ya.x2, x2); }
          else if (!vistoY.has(k)) { vistoY.add(k); guiasY.push({ y: l, x1, x2 }); }
        }
      }
    }

    // The spacing marks: the node's gaps with its neighbors and every gap on
    // the canvas that measures the same.
    const espacios = [];
    if (usaEx) {
      const gy = ny + h / 2;
      if (ex.antes) espacios.push({ x: ex.antes.x + ex.antes.w, y: gy, w: nx - (ex.antes.x + ex.antes.w), horizontal: true });
      if (ex.despues && Math.abs(ex.despues.x - (nx + w) - ex.g) < EPS) espacios.push({ x: nx + w, y: gy, w: ex.despues.x - (nx + w), horizontal: true });
      for (const r of sep.h) if (Math.abs(r.g - ex.g) < EPS) espacios.push({ x: r.x, y: r.y, w: r.g, horizontal: true });
    }
    if (usaEy) {
      const gx = nx + w / 2;
      if (ey.antes) espacios.push({ x: gx, y: ey.antes.y + ey.antes.h, h: ny - (ey.antes.y + ey.antes.h), horizontal: false });
      if (ey.despues && Math.abs(ey.despues.y - (ny + h) - ey.g) < EPS) espacios.push({ x: gx, y: ny + h, h: ey.despues.y - (ny + h), horizontal: false });
      for (const r of sep.v) if (Math.abs(r.g - ey.g) < EPS) espacios.push({ x: r.x, y: r.y, h: r.g, horizontal: false });
    }
    return { x: nx, y: ny, guiasX, guiasY, espacios };
  }

  const API = { calcula, separaciones };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  if (typeof window !== 'undefined') window.OdiAlineacion = API;
})();
