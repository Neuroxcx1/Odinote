// =====================================================
// Odinote — what changed on the canvas (window.OdiSync)
//
// When two people work at the same time you can't send the whole project
// on every change: it's megabytes, and on top of that whoever sends last
// would wipe the other's work. Here the previous state is compared with the
// new one and the minimal list of operations comes out — "this note moved to
// x=340", "this node is gone" — which is what travels over the network.
//
// It's also what keeps two simultaneous edits from fighting: if you move a
// note and I change the color of ANOTHER one, they are different operations
// on different fields and both survive. Sending the whole project, one of
// the two was always lost.
//
// No React or DOM: it is tested entirely from Node (scripts/test-sync.js).
// =====================================================
(function () {
  'use strict';

  // Fields that do NOT travel: they belong to the moment and to each machine.
  // Sending `_dragging` would make the node flicker on the other's screen, and
  // `_new` would trigger the just-created animation at the wrong time.
  const CAMPOS_LOCALES = ['_dragging', '_new', '_editing', '_startDrawing',
                          '_triggerImagePick', '_triggerFilePick', 'srcLocal'];

  function esLocal(campo) {
    return campo.charAt(0) === '_' || CAMPOS_LOCALES.indexOf(campo) !== -1;
  }

  function igual(a, b) {
    if (a === b) return true;
    if (a == null || b == null) return a === b;
    if (typeof a !== 'object' || typeof b !== 'object') return false;
    return JSON.stringify(a) === JSON.stringify(b);
  }

  // Strips a node's local fields before sending it.
  function limpia(nodo) {
    const out = {};
    Object.keys(nodo).forEach(k => { if (!esLocal(k)) out[k] = nodo[k]; });
    return out;
  }

  // ── Differences between two versions of the same node ──
  function camposCambiados(antes, ahora) {
    const cambios = {};
    let hay = false;
    Object.keys(ahora).forEach(k => {
      if (esLocal(k)) return;
      if (!igual(antes[k], ahora[k])) { cambios[k] = ahora[k]; hay = true; }
    });
    // A field that disappears is also a change: it is sent as null so the
    // other side deletes it instead of keeping the old value.
    Object.keys(antes).forEach(k => {
      if (esLocal(k)) return;
      if (!(k in ahora)) { cambios[k] = null; hay = true; }
    });
    return hay ? cambios : null;
  }

  function porId(lista) {
    const m = new Map();
    (lista || []).forEach(x => m.set(x.id, x));
    return m;
  }

  // ── The full diff ──
  //
  // Returns a list of operations. Each says which canvas it acts on, because
  // a project is many (the nested boards).
  function diff(antes, ahora) {
    const ops = [];
    const idsAntes = Object.keys(antes || {});
    const idsAhora = Object.keys(ahora || {});

    // New canvases (someone created a board)
    idsAhora.forEach(cid => {
      if (antes && antes[cid]) return;
      ops.push({ o: 'lienzo+', c: cid, lienzo: limpiaLienzo(ahora[cid]) });
    });

    // Canvases that no longer exist
    idsAntes.forEach(cid => {
      if (ahora && ahora[cid]) return;
      ops.push({ o: 'lienzo-', c: cid });
    });

    // And within the ones that remain, what changed
    idsAhora.forEach(cid => {
      const a = antes && antes[cid];
      const b = ahora[cid];
      if (!a || a === b) return;   // unchanged (same reference)

      if (!igual(a.title, b.title)) ops.push({ o: 'titulo', c: cid, title: b.title });
      if (!igual(a.bgColor, b.bgColor)) ops.push({ o: 'fondo', c: cid, bgColor: b.bgColor });

      const nA = porId(a.items);
      const nB = porId(b.items);

      nB.forEach((nodo, id) => {
        const viejo = nA.get(id);
        if (!viejo) { ops.push({ o: 'nodo+', c: cid, nodo: limpia(nodo) }); return; }
        if (viejo === nodo) return;
        const cambios = camposCambiados(viejo, nodo);
        if (cambios) ops.push({ o: 'nodo~', c: cid, id, campos: cambios });
      });

      nA.forEach((_, id) => {
        if (!nB.has(id)) ops.push({ o: 'nodo-', c: cid, id });
      });

      const cA = porId(a.connectors);
      const cB = porId(b.connectors);
      cB.forEach((con, id) => {
        const viejo = cA.get(id);
        if (!viejo) { ops.push({ o: 'flecha+', c: cid, flecha: limpia(con) }); return; }
        if (viejo === con) return;
        const cambios = camposCambiados(viejo, con);
        if (cambios) ops.push({ o: 'flecha~', c: cid, id, campos: cambios });
      });
      cA.forEach((_, id) => {
        if (!cB.has(id)) ops.push({ o: 'flecha-', c: cid, id });
      });
    });

    return ops;
  }

  function limpiaLienzo(l) {
    return {
      title: l.title,
      parent: l.parent,
      parentLabel: l.parentLabel,
      bgColor: l.bgColor,
      items: (l.items || []).map(limpia),
      connectors: (l.connectors || []).map(limpia),
    };
  }

  // ── Applying what arrives from the other side ──
  //
  // ALWAYS returns new objects for what changes and reuses the ones that
  // don't, which is how React knows what to repaint. Copying everything
  // would make the whole canvas flicker on every movement of the other.
  function aplicaCampos(nodo, campos) {
    const out = { ...nodo };
    Object.keys(campos).forEach(k => {
      if (campos[k] === null) delete out[k];
      else out[k] = campos[k];
    });
    return out;
  }

  function aplica(canvases, ops) {
    if (!ops || !ops.length) return canvases;
    const siguiente = { ...canvases };
    // Grouped by canvas so the same one isn't copied ten times in a row.
    const tocados = new Set();

    ops.forEach(op => {
      if (op.o === 'lienzo+') {
        if (!siguiente[op.c]) siguiente[op.c] = { items: [], connectors: [], ...op.lienzo };
        return;
      }
      if (op.o === 'lienzo-') { delete siguiente[op.c]; return; }

      const l = siguiente[op.c];
      if (!l) return;   // something arrives from a canvas that doesn't exist here: ignored
      if (!tocados.has(op.c)) {
        siguiente[op.c] = { ...l, items: [...(l.items || [])], connectors: [...(l.connectors || [])] };
        tocados.add(op.c);
      }
      const dest = siguiente[op.c];

      switch (op.o) {
        case 'titulo': dest.title = op.title; break;
        case 'fondo':  dest.bgColor = op.bgColor; break;
        case 'nodo+': {
          if (!dest.items.some(i => i.id === op.nodo.id)) dest.items.push(op.nodo);
          break;
        }
        case 'nodo-': dest.items = dest.items.filter(i => i.id !== op.id); break;
        case 'nodo~': {
          const idx = dest.items.findIndex(i => i.id === op.id);
          if (idx !== -1) dest.items[idx] = aplicaCampos(dest.items[idx], op.campos);
          break;
        }
        case 'flecha+': {
          if (!dest.connectors.some(c => c.id === op.flecha.id)) dest.connectors.push(op.flecha);
          break;
        }
        case 'flecha-': dest.connectors = dest.connectors.filter(c => c.id !== op.id); break;
        case 'flecha~': {
          const idx = dest.connectors.findIndex(c => c.id === op.id);
          if (idx !== -1) dest.connectors[idx] = aplicaCampos(dest.connectors[idx], op.campos);
          break;
        }
      }
    });

    return siguiente;
  }

  // ── Size ──
  // A node movement is ~80 bytes. Useful to avoid trying to push through the
  // channel something that doesn't fit at once.
  function pesa(ops) {
    return JSON.stringify(ops).length;
  }

  const OdiSync = { diff, aplica, limpia, limpiaLienzo, camposCambiados, pesa, esLocal, CAMPOS_LOCALES };
  if (typeof window !== 'undefined') window.OdiSync = OdiSync;
  if (typeof module !== 'undefined' && module.exports) module.exports = OdiSync;
})();
