// =====================================================
// Oddinote — the gallery thumbnails (window.GaleriaMinis)
//
// A gallery with 111 photos ran in jerks: each photo was painted with the full
// image (up to 1600 px), even though in the node it took up a tiny square. That
// was hundreds of megabytes of image that the graphics card had to upload and
// discard on every frame when moving the canvas (measured: half-second stutters
// when moving it, and 18 frames per second when zooming in grid view).
//
// So each photo is painted with a small copy, of the size it really takes on
// screen. The copies are made a few at a time and decoding off the page's thread
// (createImageBitmap), and are stored in IndexedDB: when the project is reopened
// they come out already made. They are NOT stored in the project: they belong to
// this machine and rebuild themselves, and this way the five places a gallery's
// photos travel through don't need touching.
//
// What decides which size is needed doesn't touch the browser and has its
// tests: scripts/test-galeria-miniaturas.js.
// =====================================================
(function () {
  // The long sides that are produced. Few on purpose: when zooming they aren't
  // remade at every step, only when the existing one falls short.
  const LADOS = [160, 320, 640, 1280];
  const A_LA_VEZ = 3;          // copies being made at the same time
  const TOPE_GUARDADAS = 6000; // past this, the store is emptied and they are remade

  // Which long side is needed for a photo to cover its box (they use
  // object-fit: cover) without looking blurry. The box is in canvas pixels, and
  // escala is the canvas zoom times the screen pixels. Returns 0 when the usual
  // photo will do: it is already small, or more is needed than the largest
  // copy.
  function ladoPara(foto, cajaW, cajaH, escala) {
    const fw = foto && foto.w, fh = foto && foto.h;
    const s = escala > 0 ? escala : 1;
    let necesita;
    if (fw > 0 && fh > 0) {
      necesita = Math.max(fw, fh) * Math.max(cajaW / fw, cajaH / fh) * s;
    } else {
      // No dimensions (a photo brought from an address): it isn't known how much the
      // box crops it, so plenty extra is requested.
      necesita = Math.max(cajaW, cajaH) * s * 1.5;
    }
    const lado = LADOS.find(l => l >= necesita);
    if (!lado) return 0;
    if (fw > 0 && fh > 0 && Math.max(fw, fh) <= lado) return 0;
    return lado;
  }

  // The zoom times the screen pixels, rounded up to quarter-octaves (steps of
  // 19 %): this way the gallery isn't repainted at every step of the wheel,
  // only when what needs to be requested really changes.
  function escalaRedonda(x) {
    const v = x > 0 ? x : 1;
    const r = Math.pow(2, Math.ceil(Math.log2(v) * 4 - 1e-9) / 4);
    return Math.min(8, Math.max(0.125, r));
  }

  // What each photo is stored under: its id, which doesn't change when the
  // just-added photo (a data: URL) becomes a vault file or is uploaded to
  // Drive; with the src, the hundred thumbnails were remade after the first
  // save. A photo with no id uses its src; a whole data: URL is hundreds of
  // thousands of characters, so it is summarized with its length and the
  // fingerprint of three chunks.
  function claveDe(foto) {
    if (foto && foto.id) return 'f:' + foto.id;
    return clave(foto && foto.src);
  }
  function clave(src) {
    const s = String(src || '');
    if (s.length <= 300) return s;
    let h = 2166136261;
    const trozo = (a, b) => { for (let i = a; i < b; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } };
    const n = s.length, mitad = n >> 1;
    trozo(0, Math.min(n, 2000));
    trozo(Math.max(0, mitad - 1000), Math.min(n, mitad + 1000));
    trozo(Math.max(0, n - 2000), n);
    return 'd' + n + '-' + (h >>> 0).toString(36);
  }

  // Among the copies that already exist of a photo, which one to paint for a
  // side: the smallest that is enough, or otherwise the largest available while
  // the good one is made (it looks a bit blurry for a moment, but not blank).
  function eligeHecha(hechas, lado) {
    let basta = 0, mayor = 0;
    hechas.forEach((url, l) => {
      if (l >= lado && (!basta || l < basta)) basta = l;
      if (l > mayor) mayor = l;
    });
    if (basta) return { lado: basta, basta: true };
    if (mayor) return { lado: mayor, basta: false };
    return null;
  }

  // ── What the browser needs ──
  const enNavegador = typeof window !== 'undefined' && typeof document !== 'undefined';

  // Per photo: { lados: Map(side → url), original: bool }. "original" means
  // there is no copy that will do (a GIF, which would stop moving; or something
  // that couldn't be read) and the usual photo is painted.
  const memoria = new Map();
  const enCurso = new Map();
  const cola = [];
  let activos = 0;

  const deFoto = (k) => {
    let m = memoria.get(k);
    if (!m) { m = { lados: new Map(), original: false }; memoria.set(k, m); }
    return m;
  };

  // What is already in memory to paint right now, without waiting:
  //   { url, basta }   url '' = nothing yet; url null = the usual photo.
  function hecha(foto, lado) {
    if (!lado) return { url: null, basta: true };
    const m = memoria.get(claveDe(foto));
    if (!m) return { url: '', basta: false };
    if (m.original) return { url: null, basta: true };
    const e = eligeHecha(m.lados, lado);
    return e ? { url: m.lados.get(e.lado), basta: e.basta } : { url: '', basta: false };
  }

  // ── The store (IndexedDB) ──
  let dbP = null;
  function db() {
    if (dbP) return dbP;
    dbP = new Promise((res) => {
      try {
        const r = indexedDB.open('odinote-miniaturas', 1);
        r.onupgradeneeded = () => { try { r.result.createObjectStore('mini'); } catch (e) {} };
        r.onsuccess = () => {
          const d = r.result;
          // Without a limit it would grow forever with photos that are no longer in any
          // project; emptying it now and then only costs remaking the ones that
          // are seen, nothing more.
          try {
            const q = d.transaction('mini').objectStore('mini').count();
            q.onsuccess = () => {
              if (q.result > TOPE_GUARDADAS) { try { d.transaction('mini', 'readwrite').objectStore('mini').clear(); } catch (e) {} }
            };
          } catch (e) {}
          res(d);
        };
        r.onerror = () => res(null);
        r.onblocked = () => res(null);
      } catch (e) { res(null); }
    });
    return dbP;
  }
  async function leeGuardada(k) {
    const d = await db();
    if (!d) return null;
    return new Promise((res) => {
      try {
        const q = d.transaction('mini').objectStore('mini').get(k);
        q.onsuccess = () => res(q.result || null);
        q.onerror = () => res(null);
      } catch (e) { res(null); }
    });
  }
  async function guarda(k, blob) {
    const d = await db();
    if (!d) return;
    try { d.transaction('mini', 'readwrite').objectStore('mini').put(blob, k); } catch (e) {}
  }

  // ── Making a copy ──
  const fuentes = (foto) => {
    const a = window.displayMediaSrc ? window.displayMediaSrc(foto) : foto.src;
    const b = window.resolveMediaSrc ? window.resolveMediaSrc(foto.src) : foto.src;
    return a === b ? [a] : [a, b];
  };
  async function leeFoto(foto) {
    let ultimo = null;
    for (const url of fuentes(foto)) {
      try {
        const r = await fetch(url);
        if (r.ok) return await r.blob();
        ultimo = new Error('HTTP ' + r.status);
      } catch (e) { ultimo = e; }
    }
    throw ultimo || new Error('sin foto');
  }
  async function fabrica(foto, lado) {
    const blob = await leeFoto(foto);
    if (/gif|svg/i.test(blob.type || '')) return null;
    const fw = foto.w, fh = foto.h;
    let bmp;
    if (fw > 0 && fh > 0) {
      const f = lado / Math.max(fw, fh);
      bmp = await createImageBitmap(blob, {
        resizeWidth: Math.max(1, Math.round(fw * f)),
        resizeHeight: Math.max(1, Math.round(fh * f)),
        resizeQuality: 'high',
      });
    } else {
      const entera = await createImageBitmap(blob);
      const f = lado / Math.max(entera.width, entera.height);
      if (f >= 1) { entera.close(); return null; }
      bmp = await createImageBitmap(entera, {
        resizeWidth: Math.max(1, Math.round(entera.width * f)),
        resizeHeight: Math.max(1, Math.round(entera.height * f)),
        resizeQuality: 'high',
      });
      entera.close();
    }
    try {
      const lienzo = new OffscreenCanvas(bmp.width, bmp.height);
      lienzo.getContext('2d').drawImage(bmp, 0, 0);
      let sale = await lienzo.convertToBlob({ type: 'image/webp', quality: 0.82 });
      if (!/webp/.test(sale.type)) sale = await lienzo.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
      return sale;
    } finally {
      bmp.close();
    }
  }

  function siguiente() {
    while (activos < A_LA_VEZ && cola.length) {
      const tarea = cola.shift();
      activos++;
      tarea().finally(() => { activos--; siguiente(); });
    }
  }

  // Requests the copy of a photo for a side. Returns the url (blob:), or null
  // if the usual photo has to be painted. It never fails: if something goes wrong, null.
  function pide(foto, lado) {
    if (!lado || !foto || !foto.src) return Promise.resolve(null);
    const k = claveDe(foto);
    const ya = hecha(foto, lado);
    if (ya.basta) return Promise.resolve(ya.url);
    const id = lado + '|' + k;
    if (enCurso.has(id)) return enCurso.get(id);
    const m = deFoto(k);
    const p = (async () => {
      // First the store, which doesn't queue: when reopening a project
      // they all come out almost at once.
      const guardada = await leeGuardada(id);
      if (guardada) {
        const url = URL.createObjectURL(guardada);
        m.lados.set(lado, url);
        return url;
      }
      return new Promise((res) => {
        cola.push(async () => {
          try {
            const blob = await fabrica(foto, lado);
            if (!blob) { m.original = true; res(null); return; }
            const url = URL.createObjectURL(blob);
            m.lados.set(lado, url);
            guarda(id, blob);
            res(url);
          } catch (e) {
            m.original = true;
            res(null);
          }
        });
        siguiente();
      });
    })().finally(() => enCurso.delete(id));
    enCurso.set(id, p);
    return p;
  }

  // A single observer for everything that wants to know whether it is close to being
  // seen (a gallery on the canvas, a thumbnail in the viewer or the panel): with
  // hundreds of photos, one per photo would be another pile of work.
  let vigia = null;
  const avisos = new Map();
  function observa(el, cb) {
    if (!el) return () => {};
    if (typeof IntersectionObserver === 'undefined') { cb(true); return () => {}; }
    if (!vigia) {
      vigia = new IntersectionObserver((entradas) => {
        entradas.forEach(e => { const f = avisos.get(e.target); if (f) f(e.isIntersecting); });
      }, { rootMargin: '300px' });
    }
    avisos.set(el, cb);
    vigia.observe(el);
    return () => { avisos.delete(el); if (vigia) vigia.unobserve(el); };
  }

  const GaleriaMinis = { LADOS, ladoPara, escalaRedonda, clave, claveDe, eligeHecha };
  if (enNavegador) Object.assign(GaleriaMinis, { hecha, pide, observa });
  if (typeof window !== 'undefined') window.GaleriaMinis = GaleriaMinis;
  if (typeof module !== 'undefined' && module.exports) module.exports = GaleriaMinis;
})();
