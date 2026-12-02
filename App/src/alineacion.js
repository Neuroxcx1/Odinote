// =====================================================
// Oddinote — guías de alinear y de espaciado al arrastrar un nodo.
//
//   window.OdiAlineacion.calcula({ x, y, w, h, otros, umbral })
//     → { x, y, guiasX, guiasY, espacios }
//
// Sin React, para poder probarlo (scripts/test-alineacion.js). Pedido el
// 2/12: antes solo salía UNA guía, no se podía centrar dentro de un marco (los
// marcos no daban centro) y el espaciado igual solo se veía con el nodo justo
// entre dos vecinos. Ahora, como en Figma:
//   · se pega a bordes y centros de cualquier nodo, marcos y columnas
//     incluidos, y se dibujan TODAS las guías que coinciden, no solo una;
//   · el espaciado igual compara la separación con el vecino con CUALQUIER
//     separación que ya haya entre dos nodos del lienzo (delante, detrás, en
//     otra fila…), en horizontal y en vertical, y marca todas las iguales;
//   · el umbral lo da quien llama en unidades del lienzo (8 px de pantalla
//     divididos por el zoom): con poco zoom antes casi no se pegaba y con
//     mucho se pegaba de más.
// =====================================================
(function () {
  const EPS = 0.75;        // dos valores «iguales» (redondeos de medio píxel)

  // Las separaciones horizontales entre nodos: para cada nodo, su vecino más
  // cercano a la derecha que comparte franja vertical con él. Se guardan con
  // la franja que ocupan para poder dibujarlas. Lo mismo en vertical.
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
  // Las separaciones no cambian mientras se arrastra (los otros nodos están
  // quietos): se calculan una vez por lista de nodos.
  let cacheOtros = null, cacheSep = null;
  function separacionesDe(otros) {
    if (otros !== cacheOtros) { cacheOtros = otros; cacheSep = separaciones(otros); }
    return cacheSep;
  }

  // El mejor pegado en un eje: entre los puntos del nodo (inicio, centro,
  // final) y las líneas de los demás. Devuelve el desplazamiento y TODAS las
  // líneas que quedan alineadas tras pegarlo.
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
    // Todas las líneas que coinciden con alguno de los tres puntos del nodo ya pegado.
    const guias = [];
    for (const o of otros) {
      const lineas = [o[P], o[P] + o[T] / 2, o[P] + o[T]];
      for (const l of lineas) if (finales.some(f => Math.abs(f - l) < EPS)) guias.push({ v: l, o });
    }
    return { pos: nuevo, d: mejor.d, guias };
  }

  // Espaciado igual en un eje. `fila` son los nodos que comparten franja con
  // el arrastrado en el otro eje; `refs` todas las separaciones del lienzo.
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

    // Alinear y espaciar compiten en cada eje: gana el que pide moverse menos.
    const ax = alineaEje(x, w, lista, 'x', u);
    const ay = alineaEje(y, h, lista, 'y', u);
    const filaX = lista.filter(o => Math.min(y + h, o.y + o.h) - Math.max(y, o.y) > 4);
    const filaY = lista.filter(o => Math.min(x + w, o.x + o.w) - Math.max(x, o.x) > 4);
    const ex = espaciaEje(x, w, filaX, sep.h, 'x', u);
    const ey = espaciaEje(y, h, filaY, sep.v, 'y', u);

    let nx = x, ny = y, usaEx = false, usaEy = false;
    if (ex && (!ax || Math.abs(ex.d) < Math.abs(ax.d) - 0.01)) nx = ex.pos; else if (ax) nx = ax.pos;
    if (ey && (!ay || Math.abs(ey.d) < Math.abs(ay.d) - 0.01)) ny = ey.pos; else if (ay) ny = ay.pos;
    // Las marcas de espaciado salen también si ganó alinear pero cae en el
    // mismo sitio (las dos cosas a la vez, como en Figma).
    usaEx = !!ex && Math.abs(ex.pos - nx) < EPS;
    usaEy = !!ey && Math.abs(ey.pos - ny) < EPS;

    // Las guías se recalculan con la posición final (el pegado del otro eje
    // pudo cambiar qué queda alineado).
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

    // Las marcas de espaciado: las separaciones del nodo con sus vecinos y
    // todas las del lienzo que miden lo mismo.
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
