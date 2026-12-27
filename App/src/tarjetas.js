// =====================================================
// Oddinote — the same card in several places, and parent/child cards
// (window.OdiTarjetas). Asked for in GitHub discussion 17.
//
// THE SAME CARD. Each appearance is a normal node with its own position and
// size; the ones that are the same card share a mark, `espejo: 'e-…'`. There
// is no "original": deleting one leaves the others alone. Every local change
// goes through iguala(), which copies what changed to the other appearances.
// Being normal nodes, saving, Drive, live sessions and undo need nothing new.
//
// PARENT AND CHILD. The child says who its parent is (`padre: <node id>`), so
// a card has one parent at most and the cards stay independent. A parent that
// no longer exists is simply ignored (undo brings it back).
//
// No React or DOM: tested from Node (scripts/test-tarjetas.js).
// =====================================================
(function () {
  'use strict';

  // What belongs to each appearance and not to the card. The crop goes with
  // the box: copying it alone would distort the image in the other box.
  const PROPIOS = new Set(['id', 'x', 'y', 'w', 'h', 'rot', 'manualH', 'crop', 'grupo', 'bloqueado', 'padre', 'espejo']);
  // Cards that cannot be repeated: a board owns a canvas (deleting one of two
  // would take the content of the other), a column owns its cards, and the
  // frame and the drawing ARE their box.
  const NO_SE_REPITEN = new Set(['board', 'column', 'frame', 'draw']);

  const esPropio = (k) => k.charAt(0) === '_' || PROPIOS.has(k);
  const puedeRepetirse = (it) => !!it && !NO_SE_REPITEN.has(it.type);

  function igual(a, b) {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
    return JSON.stringify(a) === JSON.stringify(b);
  }

  function recorre(canvas, fn) {
    ((canvas && canvas.items) || []).forEach(it => {
      if (!it) return;
      fn(it, null);
      (it.children || []).forEach(h => { if (h) fn(h, it.id); });
    });
  }

  // Copies to the other appearances what `next` changed in one of them.
  // Returns `next` untouched if there is nothing to do, which is almost always.
  function iguala(prev, next) {
    if (!prev || !next || prev === next) return next;
    let parches = null;   // espejo → { field: value | undefined }
    Object.keys(next).forEach(cid => {
      const a = prev[cid], b = next[cid];
      if (!a || !b || a === b || a.items === b.items) return;
      let antes = null;
      recorre(b, it => {
        if (!it.espejo) return;
        if (!antes) { antes = new Map(); recorre(a, x => { if (x.espejo) antes.set(x.id, x); }); }
        const v = antes.get(it.id);
        if (!v || v === it || v.espejo !== it.espejo) return;
        const p = {};
        let hay = false;
        Object.keys(it).forEach(k => { if (!esPropio(k) && !igual(v[k], it[k])) { p[k] = it[k]; hay = true; } });
        Object.keys(v).forEach(k => { if (!esPropio(k) && !(k in it)) { p[k] = undefined; hay = true; } });
        if (!hay) return;
        if (!parches) parches = new Map();
        parches.set(it.espejo, Object.assign(parches.get(it.espejo) || {}, p));
      });
    });
    if (!parches) return next;

    const pon = (it) => {
      const p = it && it.espejo && parches.get(it.espejo);
      if (!p || Object.keys(p).every(k => p[k] === undefined ? !(k in it) : it[k] === p[k])) return it;
      const n = Object.assign({}, it, p);
      Object.keys(p).forEach(k => { if (p[k] === undefined) delete n[k]; });
      return n;
    };
    const out = Object.assign({}, next);
    Object.keys(next).forEach(cid => {
      const c = next[cid];
      if (!c || !Array.isArray(c.items)) return;
      let tocado = false;
      const items = c.items.map(it => {
        let n = pon(it);
        if (n && n.children) {
          let suyo = false;
          const hijos = n.children.map(h => { const m = pon(h); if (m !== h) suyo = true; return m; });
          if (suyo) n = Object.assign({}, n, { children: hijos });
        }
        if (n !== it) tocado = true;
        return n;
      });
      if (tocado) out[cid] = Object.assign({}, c, { items });
    });
    return out;
  }

  // Every appearance of a card, in all the canvases.
  function apariciones(canvases, espejo) {
    const out = [];
    if (!espejo) return out;
    Object.keys(canvases || {}).forEach(cid => recorre(canvases[cid], (it, colId) => {
      if (it.espejo === espejo) out.push({ canvasId: cid, itemId: it.id, colId });
    }));
    return out;
  }

  // Another appearance of `it`, ready to be placed at (x, y).
  function otraAparicion(it, id, x, y) {
    const c = JSON.parse(JSON.stringify(it));
    ['grupo', 'bloqueado', 'padre'].forEach(k => { delete c[k]; });
    Object.keys(c).forEach(k => { if (k.charAt(0) === '_') delete c[k]; });
    return Object.assign(c, { id, x, y, _new: true });
  }

  // ── Family ──
  const porId = (items) => new Map((items || []).map(i => [i.id, i]));
  const hijasDe = (items, id) => (items || []).filter(i => i.padre === id && i.id !== id);
  function padreDe(items, id) {
    const m = porId(items), it = m.get(id);
    return (it && it.padre && it.padre !== id && m.get(it.padre)) || null;
  }
  // [{ de, a }] of everything below a card. The Set cuts cycles.
  function descendencia(items, id) {
    const out = [], vistos = new Set([id]), cola = [id];
    while (cola.length) {
      const p = cola.shift();
      hijasDe(items, p).forEach(h => {
        if (vistos.has(h.id)) return;
        vistos.add(h.id); out.push({ de: p, a: h.id }); cola.push(h.id);
      });
    }
    return out;
  }
  // Not itself and not one of its ancestors: that would be a loop.
  function puedeSerHija(items, padreId, hijaId) {
    if (padreId === hijaId) return false;
    return !descendencia(items, hijaId).some(r => r.a === padreId);
  }

  // Copies of several nodes at once (a pasted selection, a duplicated board):
  // the ones that were related stay related among THEMSELVES, and they don't
  // stay tied to the originals. `ids` maps old id → new id.
  function sueltaCopias(copias, ids, espejos) {
    const nuevos = espejos || {};
    const cuantas = {};
    const cada = (fn) => copias.forEach(c => { fn(c); (c.children || []).forEach(fn); });
    cada(c => { if (c.espejo) cuantas[c.espejo] = (cuantas[c.espejo] || 0) + 1; });
    cada(c => {
      if (c.espejo) {
        if (espejos || cuantas[c.espejo] > 1) c.espejo = nuevos[c.espejo] || (nuevos[c.espejo] = 'e-' + Date.now() + '-' + Math.floor(Math.random() * 99999));
        else delete c.espejo;
      }
      if (c.padre && ids[c.padre]) c.padre = ids[c.padre];
    });
    return copias;
  }

  // The line between two boxes, from edge to edge. null if they overlap.
  function linea(a, b) {
    const ca = { x: a.x + a.w / 2, y: a.y + a.h / 2 }, cb = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    const dx = cb.x - ca.x, dy = cb.y - ca.y;
    if (!dx && !dy) return null;
    const corte = (r) => Math.min(dx ? (r.w / 2) / Math.abs(dx) : Infinity, dy ? (r.h / 2) / Math.abs(dy) : Infinity);
    const ta = corte(a), tb = corte(b);
    if (ta + tb >= 1) return null;
    return { x1: ca.x + dx * ta, y1: ca.y + dy * ta, x2: cb.x - dx * tb, y2: cb.y - dy * tb };
  }

  // The nearest free place for a new card, trying to the right and downwards
  // from where it would go: never on top of another one.
  function hueco(cajas, n, aire) {
    const m = aire === undefined ? 20 : aire;
    const choca = (x, y) => cajas.find(o => x < o.x + o.w + m && x + n.w + m > o.x && y < o.y + o.h + m && y + n.h + m > o.y);
    const busca = (dx, dy) => {
      let x = n.x, y = n.y;
      for (let i = 0; i < 200; i++) {
        const o = choca(x, y);
        if (!o) return { x, y };
        if (dx) x = o.x + o.w + m; else y = o.y + o.h + m;
      }
      return { x, y };
    };
    const a = busca(1, 0), b = busca(0, 1);
    return (a.x - n.x) <= (b.y - n.y) ? a : b;
  }

  const OdiTarjetas = { hueco, iguala, apariciones, otraAparicion, puedeRepetirse, hijasDe, padreDe, descendencia, puedeSerHija, sueltaCopias, linea };
  if (typeof window !== 'undefined') window.OdiTarjetas = OdiTarjetas;
  if (typeof module !== 'undefined' && module.exports) module.exports = OdiTarjetas;
})();
