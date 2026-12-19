// =====================================================
// Oddinote — the route of straight arrows (window.FlechaRecta)
//
// An arrow in straight mode runs at right angles from one node to another. There
// are two ways to get its route:
//
//   · Automatic: the arrow nobody has touched. Its route is computed entirely
//     every time it is painted, from where the nodes are NOW: which side it
//     leaves each one by and where it goes. Nothing is stored, so when a node is
//     moved the arrow rebuilds cleanly, without dragging old elbows.
//   · Manual: as soon as someone drags a segment, its elbows are stored
//     (conn.ortho, with conn.orthoManual) and respected as they are on every
//     paint. Nothing "cleans" or repositions them when painting.
//
// Before, all arrows stored their elbow right after being painted, even if
// nobody had touched them; from then on that elbow stayed pinned where it was,
// and when the nodes moved the arrow made absurd hooks and switched sides on
// its own. On top of that, every paint "cleaned" the elbows with margins of
// 10-15 px and moved them. That is what users saw as "they settle on their own".
//
// The elbows are stored as always (the points of conn.ortho): the route leaves
// the first node along the axis of its side, alternates horizontal and vertical
// passing through each elbow, and enters the second along the axis of its own.
//
// No React or DOM: tested entirely from Node (scripts/test-flecha-recta.js).
// =====================================================
(function () {
  'use strict';

  const GAP = 16;     // gap between the arrow tip and the node's edge
  const TRAMO = 22;   // what goes straight out of a node before turning to go around it
  const CODO = 45;    // what a bend "costs" when choosing: the one with the fewest bends wins
  const CORTO = 14;   // a segment shorter than this looks like a stumble

  const LADOS = {
    izq: { dir: 'h', sgn: -1 },
    der: { dir: 'h', sgn: 1 },
    arr: { dir: 'v', sgn: -1 },
    aba: { dir: 'v', sgn: 1 },
  };

  function ladoDeFrac(frac) {
    if (!frac) return null;
    if (frac.x === 0) return 'izq';
    if (frac.x === 1) return 'der';
    if (frac.y === 0) return 'arr';
    if (frac.y === 1) return 'aba';
    return null;
  }

  // The edge point (e) and the tip point (p, GAP from the edge) of a side, at
  // height t (0..1 along that side; 0.5 is the middle). The gap can be smaller
  // than GAP when two nodes are so close that, with the full gap on each side,
  // the arrow wouldn't fit.
  function salida(rect, lado, t, hueco) {
    const L = LADOS[lado];
    let e;
    if (lado === 'izq') e = { x: rect.x, y: rect.y + t * rect.h };
    else if (lado === 'der') e = { x: rect.x + rect.w, y: rect.y + t * rect.h };
    else if (lado === 'arr') e = { x: rect.x + t * rect.w, y: rect.y };
    else e = { x: rect.x + t * rect.w, y: rect.y + rect.h };
    const g = hueco == null ? GAP : hueco;
    const p = L.dir === 'h' ? { x: e.x + L.sgn * g, y: e.y } : { x: e.x, y: e.y + L.sgn * g };
    return { e, p, dir: L.dir, sgn: L.sgn, lado };
  }

  // If the two sides face each other, the space between them; otherwise, null.
  function espacioEntre(rA, lA, rB, lB) {
    if (!rA || !rB) return null;
    if (lA === 'der' && lB === 'izq') return rB.x - (rA.x + rA.w);
    if (lA === 'izq' && lB === 'der') return rA.x - (rB.x + rB.w);
    if (lA === 'aba' && lB === 'arr') return rB.y - (rA.y + rA.h);
    if (lA === 'arr' && lB === 'aba') return rA.y - (rB.y + rB.h);
    return null;
  }
  // The gap that fits between two facing sides: the usual one if there is room;
  // otherwise, whatever leaves a visible segment in the middle.
  function huecoPara(espacio) {
    if (espacio == null) return GAP;
    return Math.max(3, Math.min(GAP, (espacio - CORTO) / 2));
  }

  // A loose end (no node): it leaves from the same point, in the given direction.
  function salidaLibre(punto, lado) {
    const L = LADOS[lado];
    return { e: { x: punto.x, y: punto.y }, p: { x: punto.x, y: punto.y }, dir: L.dir, sgn: L.sgn, lado };
  }

  // ── The route from the elbows ──
  //
  // Each segment knows which coordinate of which elbow moves it (wpIndex; -1 if
  // it is attached to an exit and dragging it requires inserting a new elbow).
  function construye(p1, dA, codos, p2, dB) {
    const verts = [p1];
    const segs = [];
    let prev = p1, dir = dA;
    const push = (to, axis, wpIndex, insertAfter) => {
      segs.push({ from: prev, to, axis, wpIndex, insertAfter });
      verts.push(to);
      prev = to;
    };
    (codos || []).forEach((wp, k) => {
      if (dir === 'h') {
        push({ x: wp.x, y: prev.y }, 'y', k - 1, k);
        push({ x: wp.x, y: wp.y }, 'x', k, k + 1);
      } else {
        push({ x: prev.x, y: wp.y }, 'x', k - 1, k);
        push({ x: wp.x, y: wp.y }, 'y', k, k + 1);
      }
      dir = dir === 'h' ? 'v' : 'h';
    });
    const n = (codos || []).length;
    if (dB === 'h') {
      push({ x: prev.x, y: p2.y }, 'x', n - 1, n);
      push({ x: p2.x, y: p2.y }, 'y', -1, n);
    } else {
      push({ x: p2.x, y: prev.y }, 'y', n - 1, n);
      push({ x: p2.x, y: p2.y }, 'x', -1, n);
    }
    return { verts, segs };
  }

  // Removes zero-length segments and merges those that follow the same line
  // (including back-and-forth runs on the same line).
  function limpia(verts, tol) {
    const t = tol == null ? 0.5 : tol;
    const out = [];
    for (const v of verts) {
      const u = out[out.length - 1];
      if (u && Math.abs(u.x - v.x) <= t && Math.abs(u.y - v.y) <= t) continue;
      out.push({ x: v.x, y: v.y });
      while (out.length >= 3) {
        const a = out[out.length - 3], b = out[out.length - 2], c = out[out.length - 1];
        const mismaX = Math.abs(a.x - b.x) <= t && Math.abs(b.x - c.x) <= t;
        const mismaY = Math.abs(a.y - b.y) <= t && Math.abs(b.y - c.y) <= t;
        if (mismaX || mismaY) out.splice(out.length - 2, 1);
        else break;
      }
    }
    return out;
  }

  const ejeDe = (a, b) => (Math.abs(a.x - b.x) >= Math.abs(a.y - b.y) ? 'h' : 'v');

  // The elbows that give exactly this route, or null if it can't be expressed
  // that way (it starts or ends on the wrong axis). Each corner is an elbow:
  // construye() reaches each one along the axis due at that moment, so passing
  // through all the corners yields the same route (with zero-length segments
  // that limpia() removes). The route has to alternate horizontal and vertical,
  // as it comes out of construye() or limpia().
  function codosDeVertices(v, dA, dB) {
    const n = v.length - 1;
    if (n < 1) return null;
    if (ejeDe(v[0], v[1]) !== dA || ejeDe(v[n - 1], v[n]) !== dB) return null;
    return v.slice(1, n).map(p => ({ x: p.x, y: p.y }));
  }

  // Does this segment (horizontal or vertical) pass through the inside of the node?
  function cruza(a, b, r) {
    if (!r) return false;
    const x1 = r.x + 1, x2 = r.x + r.w - 1, y1 = r.y + 1, y2 = r.y + r.h - 1;
    if (Math.abs(a.y - b.y) < 0.5) {
      const lo = Math.min(a.x, b.x), hi = Math.max(a.x, b.x);
      return a.y > y1 && a.y < y2 && hi > x1 && lo < x2;
    }
    const lo = Math.min(a.y, b.y), hi = Math.max(a.y, b.y);
    return a.x > x1 && a.x < x2 && hi > y1 && lo < y2;
  }

  // What a route "costs": length + bends + segments that stumble. If it doesn't
  // leave the node outward, doesn't enter the other head-on or crosses either
  // of the two, it isn't valid.
  function nota(verts, sA, sB, rA, rB) {
    const v = limpia(verts);
    if (v.length < 2) return Infinity;
    const d0 = ejeDe(v[0], v[1]);
    const s0 = d0 === 'h' ? Math.sign(v[1].x - v[0].x) : Math.sign(v[1].y - v[0].y);
    if (d0 !== sA.dir || s0 !== sA.sgn) return Infinity;
    const m = v.length - 1;
    const dn = ejeDe(v[m - 1], v[m]);
    const sn = dn === 'h' ? Math.sign(v[m].x - v[m - 1].x) : Math.sign(v[m].y - v[m - 1].y);
    if (dn !== sB.dir || sn !== -sB.sgn) return Infinity;
    let largo = 0, pena = 0;
    for (let i = 0; i < m; i++) {
      const L = Math.abs(v[i + 1].x - v[i].x) + Math.abs(v[i + 1].y - v[i].y);
      largo += L;
      if (L < CORTO) pena += 250;
      if (cruza(v[i], v[i + 1], rA) || cruza(v[i], v[i + 1], rB)) return Infinity;
    }
    return largo + CODO * (m - 1) + pena;
  }

  const redondea = (n) => Math.round(n * 2) / 2;

  // The coordinates through which it makes sense for an elbow to pass: those of
  // the tips, the midpoint between them, just enough to leave each node
  // straight, the gap between the two nodes and outside both.
  function coordenadas(sA, sB, rA, rB) {
    const xs = new Set(), ys = new Set();
    const p1 = sA.p, p2 = sB.p;
    [p1.x, p2.x, (p1.x + p2.x) / 2].forEach(v => xs.add(redondea(v)));
    [p1.y, p2.y, (p1.y + p2.y) / 2].forEach(v => ys.add(redondea(v)));
    if (sA.dir === 'h') xs.add(redondea(p1.x + sA.sgn * TRAMO)); else ys.add(redondea(p1.y + sA.sgn * TRAMO));
    if (sB.dir === 'h') xs.add(redondea(p2.x + sB.sgn * TRAMO)); else ys.add(redondea(p2.y + sB.sgn * TRAMO));
    const rs = [rA, rB].filter(Boolean);
    if (rs.length) {
      xs.add(redondea(Math.min(...rs.map(r => r.x)) - GAP - TRAMO));
      xs.add(redondea(Math.max(...rs.map(r => r.x + r.w)) + GAP + TRAMO));
      ys.add(redondea(Math.min(...rs.map(r => r.y)) - GAP - TRAMO));
      ys.add(redondea(Math.max(...rs.map(r => r.y + r.h)) + GAP + TRAMO));
    }
    if (rA && rB) {
      if (rA.x + rA.w < rB.x) xs.add(redondea((rA.x + rA.w + rB.x) / 2));
      if (rB.x + rB.w < rA.x) xs.add(redondea((rB.x + rB.w + rA.x) / 2));
      if (rA.y + rA.h < rB.y) ys.add(redondea((rA.y + rA.h + rB.y) / 2));
      if (rB.y + rB.h < rA.y) ys.add(redondea((rB.y + rB.h + rA.y) / 2));
    }
    return { xs: [...xs], ys: [...ys] };
  }

  // The best route between two already-decided exits.
  function mejorEntre(sA, sB, rA, rB) {
    const { xs, ys } = coordenadas(sA, sB, rA, rB);
    let mejor = { nota: Infinity, codos: null };
    const prueba = (codos) => {
      const { verts } = construye(sA.p, sA.dir, codos, sB.p, sB.dir);
      const n = nota(verts, sA, sB, rA, rB);
      if (n < mejor.nota) mejor = { nota: n, codos };
    };
    for (const x of xs) for (const y of ys) prueba([{ x, y }]);
    // With two elbows, joined by a segment on the axis opposite to the exit: the
    // "U" and "S" shapes that go around a node.
    if (sA.dir === 'h') {
      for (const x0 of xs) for (const x1 of xs) for (const y of ys) prueba([{ x: x0, y }, { x: x1, y }]);
    } else {
      for (const y0 of ys) for (const y1 of ys) for (const x of xs) prueba([{ x, y: y0 }, { x, y: y1 }]);
    }
    return mejor;
  }

  // Which sides an end with no stored attachment can leave from: the two that
  // face the other end (the horizontal and the vertical).
  function ladosQueMiran(desde, hacia) {
    const cx = desde.x + (desde.w || 0) / 2, cy = desde.y + (desde.h || 0) / 2;
    const ox = hacia.x + (hacia.w || 0) / 2, oy = hacia.y + (hacia.h || 0) / 2;
    return [ox >= cx ? 'der' : 'izq', oy >= cy ? 'aba' : 'arr'];
  }

  // ── The automatic route ──
  //
  // a and b: { rect } if the end is attached to a node (with its frac if it has
  // a stored attachment), or { punto } if it is loose. It tries the sides
  // facing the other end (or the attachment's, if there is one) and keeps the
  // best. If the two nodes face each other and overlap enough, it also tries a
  // straight line at the height of the overlap: it leaves with no bend at all.
  const cache = new Map();
  function automatica(a, b) {
    const clave = JSON.stringify([a.rect || a.punto, a.frac || null, b.rect || b.punto, b.frac || null]);
    const guardado = cache.get(clave);
    if (guardado) return guardado;

    const zona = (x) => x.rect || { x: x.punto.x, y: x.punto.y, w: 0, h: 0 };
    const zA = zona(a), zB = zona(b);
    const opciones = (x, yo, otro) => {
      const fijo = x.rect && ladoDeFrac(x.frac);
      if (fijo) return [{ lado: fijo, t: fijo === 'izq' || fijo === 'der' ? x.frac.y : x.frac.x, fijo: true }];
      return ladosQueMiran(yo, otro).map(lado => ({ lado, t: 0.5 }));
    };
    const salidaDe = (x, o, hueco) => (x.rect ? salida(x.rect, o.lado, o.t, hueco) : salidaLibre(x.punto, o.lado));

    // The main side: the one with the greater separation. The others pay a bit,
    // so the arrow doesn't jump from one side to another over a pixel.
    const gx = Math.max(zB.x - (zA.x + zA.w), zA.x - (zB.x + zB.w));
    const gy = Math.max(zB.y - (zA.y + zA.h), zA.y - (zB.y + zB.h));
    const principal = gx >= gy ? 'h' : 'v';

    let mejor = null;
    const evalua = (sA, sB, extra) => {
      const r = mejorEntre(sA, sB, a.rect, b.rect);
      const n = r.nota + (extra || 0);
      if (r.codos && Number.isFinite(n) && (!mejor || n < mejor.nota)) {
        const v = limpia(construye(sA.p, sA.dir, r.codos, sB.p, sB.dir).verts);
        mejor = { nota: n, sA, sB, codos: r.codos, dobleces: v.length - 2 };
      }
    };
    const prueba = (lA, lB, extraBase) => {
      for (const oA of lA) {
        for (const oB of lB) {
          const hueco = huecoPara(espacioEntre(a.rect, oA.lado, b.rect, oB.lado));
          const sA = salidaDe(a, oA, hueco), sB = salidaDe(b, oB, hueco);
          const extra = extraBase + (oA.fijo || sA.dir === principal ? 0 : 20) + (oB.fijo || sB.dir === principal ? 0 : 20);
          evalua(sA, sB, extra);
          // Facing each other and overlapping: the straight line at the height of the middle of the overlap.
          if (!oA.fijo && !oB.fijo && a.rect && b.rect && sA.dir === sB.dir && sA.sgn === -sB.sgn) {
            const h = sA.dir === 'h';
            const lo = Math.max(h ? a.rect.y : a.rect.x, h ? b.rect.y : b.rect.x);
            const hi = Math.min(h ? a.rect.y + a.rect.h : a.rect.x + a.rect.w, h ? b.rect.y + b.rect.h : b.rect.x + b.rect.w);
            if (hi - lo >= 24) {
              const c = (lo + hi) / 2;
              const tA = h ? (c - a.rect.y) / a.rect.h : (c - a.rect.x) / a.rect.w;
              const tB = h ? (c - b.rect.y) / b.rect.h : (c - b.rect.x) / b.rect.w;
              evalua(salida(a.rect, oA.lado, tA, hueco), salida(b.rect, oB.lado, tB, hueco), extra);
            }
          }
        }
      }
    };
    prueba(opciones(a, zA, zB), opciones(b, zB, zA), 0);
    // With the sides that face each other, a route with many bends comes out when
    // nodes are touching or tucked into each other's corner: then all four
    // sides of each are tried (a C is usually much better).
    if (!mejor || mejor.dobleces > 2) {
      const todos = (x, o) => (o.length === 1 && o[0].fijo ? o : Object.keys(LADOS).map(lado => ({ lado, t: 0.5 })));
      prueba(todos(a, opciones(a, zA, zB)), todos(b, opciones(b, zB, zA)), 30);
    }
    // If nothing is valid (nodes on top of each other), the usual one: leave by
    // the main side and cross through the middle.
    if (!mejor) {
      const oA = opciones(a, zA, zB)[principal === 'h' ? 0 : 1] || opciones(a, zA, zB)[0];
      const oB = opciones(b, zB, zA)[principal === 'h' ? 0 : 1] || opciones(b, zB, zA)[0];
      const sA = salidaDe(a, oA), sB = salidaDe(b, oB);
      mejor = { nota: Infinity, sA, sB, codos: [{ x: (sA.p.x + sB.p.x) / 2, y: (sA.p.y + sB.p.y) / 2 }] };
    }
    if (cache.size > 400) cache.clear();
    cache.set(clave, mejor);
    return mejor;
  }

  // Cleanup of a hand-made route, ONLY when releasing what was dragged: removes
  // segments under 2 px and merges those that follow the same line. If the
  // result can't be expressed with elbows, the previous ones are kept.
  function limpiaCodos(codos, sA, sB) {
    const { verts } = construye(sA.p, sA.dir, codos, sB.p, sB.dir);
    const v = limpia(verts, 2);
    const c = codosDeVertices(v, sA.dir, sB.dir);
    return c || codos;
  }

  // Does this arrow have a hand-made route? Current ones mark it (orthoManual).
  // Older ones always stored an elbow even if nobody touched them: with just
  // one they are taken as automatic (so ones that were already crooked fix
  // themselves); with more than one, someone worked on them.
  function esAMano(conn) {
    if (!conn || !Array.isArray(conn.ortho)) return false;
    if (conn.orthoManual === true) return true;
    return conn.ortho.length > 1;
  }

  // What has to change on an arrow for it to go back to the automatic route:
  // out go its elbows and, along the way, the attachments the application
  // itself fixed (marked with fijado) when the route was touched. Those set by
  // someone by hand, sliding the green dot, are respected.
  function patchAutomatica(conn) {
    const p = { ortho: undefined, orthoManual: undefined, bend: undefined };
    if (conn && conn.fromEnd && conn.fromEnd.fijado) p.fromEnd = { itemId: conn.fromEnd.itemId };
    if (conn && conn.toEnd && conn.toEnd.fijado) p.toEnd = { itemId: conn.toEnd.itemId };
    return p;
  }

  const FlechaRecta = {
    GAP, LADOS, ladoDeFrac, salida, salidaLibre, construye, limpia, codosDeVertices,
    cruza, nota, automatica, limpiaCodos, esAMano, patchAutomatica,
  };
  if (typeof window !== 'undefined') window.FlechaRecta = FlechaRecta;
  if (typeof module !== 'undefined' && module.exports) module.exports = FlechaRecta;
})();
