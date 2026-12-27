// =====================================================
// Oddinote — the view-only link (window.OdiVista)
//
// Requested by someone who commissions texts and shares reference boards: a
// link that opens in the browser, with no account and without typing any code,
// to look at the project —move around, enter the boards— without being able
// to change anything. And that works even if the owner has the app closed: the
// live session needs the host present, and whoever receives an assignment
// looks at it when they can.
//
// That's why it is a COPY of the project in Firestore (collection `vistas`,
// see firestore.rules), which anyone with the link can read and nobody can
// list: the link's identifier is the key, and it's long so it can't be
// guessed. Images and audio don't go inside: their Google Drive addresses go
// instead, which are already public (it's what sharing requires).
//
// What must NOT leave this machine is removed before uploading: the
// moment fields (`_…`) and `srcLocal`, the path of each file's copy on the
// sharer's disk.
//
// No React or DOM: it is tested entirely from Node (scripts/test-vista.js).
// =====================================================
(function () {
  'use strict';

  // A Firestore document can't exceed 1 MiB: it is cut off earlier, as in
  // nube.js, because going over gives an error that brings down the whole upload.
  const TOPE = 900 * 1024;

  // Where the web app lives (GitHub Pages, the main branch).
  const BASE_WEB = 'https://neuroxcx1.github.io/Odinote/App/index.html';

  const LETRAS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const FORMA_ID = /^[A-Za-z0-9]{16,40}$/;

  // A random byte. With crypto if available (always, in a browser or in
  // Electron); `azar` is for tests.
  function unByte(azar) {
    if (azar) return Math.floor(azar() * 256);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) return crypto.getRandomValues(new Uint8Array(1))[0];
    return Math.floor(Math.random() * 256);
  }

  // 22 letters out of 62: about 131 bits, impossible to guess. 256 is not a
  // multiple of 62, so the bytes at the end of the range are discarded:
  // otherwise the first letters would come up more often than the others.
  function idNuevo(azar) {
    let s = '';
    while (s.length < 22) {
      const b = unByte(azar);
      if (b < 248) s += LETRAS[b % 62];
    }
    return s;
  }

  function enlace(id, base) {
    return (base || BASE_WEB) + '#ver=' + id;
  }

  // A link's id, however it comes: '#ver=…' (the one that gets copied) or
  // '?ver=…' (in case someone rewrites it by hand). null if there is none or it
  // doesn't have the shape of ours.
  function leeEnlace(href) {
    if (typeof href !== 'string') return null;
    const m = href.match(/[#?&]ver=([^&#]+)/);
    if (!m) return null;
    let id = m[1];
    try { id = decodeURIComponent(id); } catch (e) {}
    return FORMA_ID.test(id) ? id : null;
  }

  // A node (or column child, or gallery photo) without what belongs to this machine.
  function limpiaNodo(n) {
    if (!n || typeof n !== 'object' || Array.isArray(n)) return n;
    const out = {};
    Object.keys(n).forEach(k => {
      if (k.charAt(0) === '_' || k === 'srcLocal' || k === 'rutaOrigen') return;
      const v = n[k];
      if ((k === 'children' || k === 'fotos') && Array.isArray(v)) out[k] = v.map(limpiaNodo);
      else out[k] = v;
    });
    return out;
  }

  // Is this media only on the sharer's disk? In the link that comes out empty:
  // it is counted to warn before creating it.
  function soloEnEsteEquipo(src) {
    return typeof src === 'string' && !!src.trim() && !/^(https?:|data:)/i.test(src);
  }

  // The project's canvases (its own and the boards hanging from it, as in
  // nube.js) ready to upload.
  function prepara(canvases, raiz) {
    const lienzos = {};
    let sinSubir = 0;
    const cuenta = (n) => {
      if (!n || typeof n !== 'object') return;
      if (soloEnEsteEquipo(n.src)) sinSubir++;
      (Array.isArray(n.children) ? n.children : []).forEach(cuenta);
      (Array.isArray(n.fotos) ? n.fotos : []).forEach(cuenta);
    };
    const visita = (id) => {
      const c = canvases && canvases[id];
      if (!c || lienzos[id]) return;
      const items = Array.isArray(c.items) ? c.items : [];
      items.forEach(cuenta);
      lienzos[id] = {
        title: c.title,
        parent: c.parent,
        parentLabel: c.parentLabel,
        bgColor: c.bgColor,
        pan: c.pan,
        scale: c.scale,
        items: items.map(limpiaNodo),
        connectors: (Array.isArray(c.connectors) ? c.connectors : []).map(limpiaNodo),
      };
      // Without the undefineds: Firestore doesn't accept them and the write would fail.
      Object.keys(lienzos[id]).forEach(k => { if (lienzos[id][k] === undefined) delete lienzos[id][k]; });
      items.forEach(it => {
        if (!it) return;
        if (it.canvasId) visita(it.canvasId);
        // Boards inside a column too: without them the visitor opened an
        // empty board and was told they were trying to edit.
        (Array.isArray(it.children) ? it.children : []).forEach(h => { if (h && h.canvasId) visita(h.canvasId); });
      });
    };
    if (raiz) visita(raiz);
    const pesa = JSON.stringify(lienzos).length;
    return { lienzos, sinSubir, pesa, cabe: pesa <= TOPE };
  }

  // Firestore doesn't accept undefined INSIDE the nodes either (a field that
  // was left without a value). They are removed throughout the tree, leaving the rest alone.
  function sinIndefinidos(v) {
    if (Array.isArray(v)) return v.map(x => (x === undefined ? null : sinIndefinidos(x)));
    if (v && typeof v === 'object') {
      const out = {};
      Object.keys(v).forEach(k => { if (v[k] !== undefined) out[k] = sinIndefinidos(v[k]); });
      return out;
    }
    return v;
  }

  // Firestore doesn't accept a list INSIDE another list either (a freehand
  // drawing's points, an arrow's bends…): set() throws «Nested arrays are
  // not supported». Every list that is inside another is saved wrapped in
  // { __lista: [...] } and paraPintar unwraps it on arrival.
  function sinListasAnidadas(v, enLista) {
    if (Array.isArray(v)) {
      const lista = v.map(x => sinListasAnidadas(x, true));
      return enLista ? { __lista: lista } : lista;
    }
    if (v && typeof v === 'object') {
      const out = {};
      Object.keys(v).forEach(k => { out[k] = sinListasAnidadas(v[k], false); });
      return out;
    }
    return v;
  }
  function conListasAnidadas(v) {
    if (Array.isArray(v)) return v.map(conListasAnidadas);
    if (v && typeof v === 'object') {
      const claves = Object.keys(v);
      if (claves.length === 1 && claves[0] === '__lista' && Array.isArray(v.__lista)) return v.__lista.map(conListasAnidadas);
      const out = {};
      claves.forEach(k => { out[k] = conListasAnidadas(v[k]); });
      return out;
    }
    return v;
  }

  // What gets uploaded: the whole `vistas/{id}` document. `cuando` is set by
  // the caller (the server timestamp in the app, a date in tests).
  function documento({ uid, proyecto, lienzos, raiz, cuando }) {
    const nombre = proyecto && proyecto.name;
    const doc = sinIndefinidos({
      dueno: uid,
      raiz,
      nombre: nombre && typeof nombre === 'object' ? nombre : String(nombre || ''),
      emoji: (proyecto && proyecto.emoji) || '',
      lienzos: sinListasAnidadas(lienzos, false),
      version: 1,
    });
    // Outside sinIndefinidos on purpose: in the app it is the server's
    // timestamp, an object Firestore recognizes and which stops being one when copied.
    doc.actualizadoEn = cuando === undefined ? null : cuando;
    return doc;
  }

  // ── The server ──
  // Here and not in the app so tests can swap them for fake ones
  // (window.OdiVista.escucha = …) without touching Firestore.
  function db() {
    const fb = typeof window !== 'undefined' && window.firebase;
    return fb && fb.firestore ? fb.firestore() : null;
  }

  // Follows a view: calls alLlegar with each version the owner publishes, or
  // alFallar('no-existe' | 'sin-conexion' | 'sin-servidor'). Returns how to
  // stop following it. Without signing in: the rules allow reading it.
  function escucha(id, alLlegar, alFallar) {
    const d = db();
    if (!d) { alFallar('sin-servidor'); return function () {}; }
    return d.collection('vistas').doc(id).onSnapshot(
      (doc) => { if (doc.exists) alLlegar(doc.data()); else alFallar('no-existe'); },
      // A deleted view, or an id that never existed, can also arrive as
      // «no permission» depending on how the rules are: for whoever opens the
      // link it's the same, that link no longer leads anywhere.
      (err) => alFallar(err && err.code === 'permission-denied' ? 'no-existe' : 'sin-conexion')
    );
  }

  function publica(id, doc) {
    const d = db();
    if (!d) return Promise.reject(new Error('sin-servidor'));
    const fb = window.firebase;
    // set() THROWS if the data isn't valid for it (it doesn't reject): it is
    // turned into a rejected promise so the caller picks it up with .catch and
    // it never brings down the app.
    try {
      const conSello = Object.assign({}, doc, { actualizadoEn: fb.firestore.FieldValue.serverTimestamp() });
      return d.collection('vistas').doc(id).set(conSello);
    } catch (e) {
      return Promise.reject(e);
    }
  }

  function quita(id) {
    const d = db();
    if (!d) return Promise.reject(new Error('sin-servidor'));
    return d.collection('vistas').doc(id).delete();
  }

  // Is it necessary to upload again? Only if what is seen changed.
  function cambio(lienzos, anterior) {
    if (!anterior) return true;
    return JSON.stringify(lienzos) !== JSON.stringify(anterior);
  }

  // What is needed to PAINT an incoming view: the project with the minimum the
  // canvas asks for, and the canvases as they are.
  function paraPintar(doc) {
    if (!doc || !doc.raiz || !doc.lienzos || !doc.lienzos[doc.raiz]) return null;
    return {
      proyecto: { id: doc.raiz, name: doc.nombre || '', emoji: doc.emoji || '', vistaPublica: true },
      lienzos: conListasAnidadas(doc.lienzos),
      raiz: doc.raiz,
    };
  }

  const OdiVista = { TOPE, BASE_WEB, idNuevo, enlace, leeEnlace, limpiaNodo, prepara, documento, cambio, paraPintar, sinIndefinidos, sinListasAnidadas, conListasAnidadas, escucha, publica, quita };
  if (typeof window !== 'undefined') window.OdiVista = OdiVista;
  if (typeof module !== 'undefined' && module.exports) module.exports = OdiVista;
})();
