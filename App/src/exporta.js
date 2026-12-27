// =====================================================
// Oddinote — export an entire board as an image (PNG) or PDF.
//
//   OdiExporta.tablero({ wrap, items, titulo, formato: 'png' | 'pdf' })
//
// Requested on GitHub (discussion 15) and in the improvements list: being able to
// show a board to someone who doesn't have Oddinote. The ENTIRE board goes, not
// just what is visible on screen (the desktop's «foto del lienzo» already does that).
//
// How: the canvas content is copied into an off-screen box, without zoom or
// scroll and without the editing parts (handles, selection, guides), and html2pdf
// (html2canvas + jsPDF, which already ships with the app and is only loaded now,
// window.odiLib) paints it. What can't be copied this way: the content of
// <iframe>s (YouTube videos, embedded PDFs) comes out blank.
// =====================================================
(function () {
  const MAX_LADO = 14000;     // above that, Chromium doesn't create the drawing canvas
  const MARGEN = 48;

  function cajaDe(items) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const it of items || []) {
      if (!it || it.type === 'line') continue;
      const d = window.defaultDims ? window.defaultDims(it.type) : { w: 200, h: 120 };
      const w = it.w !== undefined ? it.w : d.w, h = it.h !== undefined ? it.h : d.h;
      x0 = Math.min(x0, it.x || 0); y0 = Math.min(y0, it.y || 0);
      x1 = Math.max(x1, (it.x || 0) + w); y1 = Math.max(y1, (it.y || 0) + h);
    }
    if (!isFinite(x0)) return null;
    return { x: x0 - MARGEN, y: y0 - MARGEN, w: x1 - x0 + MARGEN * 2, h: y1 - y0 + MARGEN * 2 };
  }

  // The clean copy, mounted off-screen with the same classes as the canvas
  // (so the same style rules apply).
  function montaCopia(wrap, caja) {
    const contenido = wrap.querySelector('.canvas-content');
    if (!contenido) throw new Error('sin contenido');
    const fondo = getComputedStyle(wrap).backgroundColor || '#ffffff';
    const fuera = document.createElement('div');
    fuera.className = wrap.className.replace(/\b(panel-activo|entering)\b/g, '');
    // At 0,0 and BELOW the application (negative z-index): html2canvas doesn't
    // paint what is off-screen, and back here nobody sees it.
    fuera.style.cssText = `position:fixed;left:0;top:0;z-index:-1000;pointer-events:none;width:${caja.w}px;height:${caja.h}px;overflow:hidden;background-color:${fondo};background-image:none;`;
    const sup = document.createElement('div');
    sup.className = 'canvas-surface';
    sup.style.cssText = `position:absolute;left:0;top:0;transform:translate(${-caja.x}px,${-caja.y}px);transform-origin:0 0;`;
    const copia = contenido.cloneNode(true);
    // The editing parts don't appear in the image.
    copia.querySelectorAll('.handles, .anchors, .item-drag-shield, .alignment-guides, .odi-cursor, .nodo-candado, .nodo-relacionado, .relaciones, .relacion-marco, .connectors-top').forEach(n => n.remove());
    copia.querySelectorAll('.selected').forEach(n => n.classList.remove('selected'));
    // Arrow labels are HTML inside the <svg> (foreignObject), and html2canvas
    // painted them without text. They are taken out of the svg and placed as
    // normal boxes in the same spot (the svg is the same size as the canvas).
    copia.querySelectorAll('svg foreignObject').forEach(fo => {
      const x = parseFloat(fo.getAttribute('x')) || 0, y = parseFloat(fo.getAttribute('y')) || 0;
      const w = parseFloat(fo.getAttribute('width')) || 0, h = parseFloat(fo.getAttribute('height')) || 0;
      const caja = document.createElement('div');
      caja.style.cssText = `position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${h}px;z-index:3;pointer-events:none;`;
      caja.innerHTML = fo.innerHTML;
      copia.appendChild(caja);
      fo.remove();
    });
    // A <canvas> is copied empty: the original's drawing is passed to it.
    const origen = contenido.querySelectorAll('canvas'), destino = copia.querySelectorAll('canvas');
    origen.forEach((c, i) => {
      const d = destino[i];
      if (!d) return;
      try { d.width = c.width; d.height = c.height; d.getContext('2d').drawImage(c, 0, 0); } catch (e) {}
    });
    sup.appendChild(copia);
    fuera.appendChild(sup);
    document.body.appendChild(fuera);
    return { fuera, fondo };
  }

  // html2canvas (the version inside html2pdf) doesn't understand the modern colors
  // that Chromium returns when computing a color-mix(): «color(srgb …)»,
  // oklab(), lab()… and it crashes entirely («unsupported color function»). In the
  // copy it paints they are replaced by rgb(), letting a <canvas> do the math.
  const COLOR_MODERNO = /(?:color|oklab|oklch|lab|lch)\([^()]*\)/g;
  const PROPS_COLOR = ['color', 'background-color', 'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color',
    'outline-color', 'text-decoration-color', 'fill', 'stroke', 'box-shadow', 'background-image', 'caret-color', 'column-rule-color'];
  let pincel = null;
  function aRgb(token) {
    if (!pincel) { const c = document.createElement('canvas'); c.width = c.height = 1; pincel = c.getContext('2d', { willReadFrequently: true }); }
    pincel.clearRect(0, 0, 1, 1);
    pincel.fillStyle = '#000';
    pincel.fillStyle = token;
    pincel.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = pincel.getImageData(0, 0, 1, 1).data;
    return `rgba(${r}, ${g}, ${b}, ${Math.round((a / 255) * 1000) / 1000})`;
  }
  // html2canvas paints an <svg> (the arrows) as a separate image, and in an image
  // CSS variables (var(--ink)…) and the page's classes don't apply: the arrows
  // came out invisible. Each stroke gets written what it really has.
  const PROPS_SVG = ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'opacity', 'fill-opacity',
    'stroke-opacity', 'font-family', 'font-size', 'font-weight', 'color', 'display', 'visibility'];
  function coloresClasicos(doc) {
    const vista = doc.defaultView || window;
    doc.querySelectorAll('svg *').forEach(el => {
      let cs;
      try { cs = vista.getComputedStyle(el); } catch (e) { return; }
      for (const p of PROPS_SVG) {
        const v = cs.getPropertyValue(p);
        if (v) el.setAttribute(p, COLOR_MODERNO.test(v) ? v.replace(COLOR_MODERNO, aRgb) : v);
        COLOR_MODERNO.lastIndex = 0;
      }
    });
    doc.querySelectorAll('*').forEach(el => {
      let cs;
      try { cs = vista.getComputedStyle(el); } catch (e) { return; }
      for (const p of PROPS_COLOR) {
        const v = cs.getPropertyValue(p);
        if (v && COLOR_MODERNO.test(v)) {
          COLOR_MODERNO.lastIndex = 0;
          el.style.setProperty(p, v.replace(COLOR_MODERNO, aRgb), 'important');
        }
        COLOR_MODERNO.lastIndex = 0;
      }
    });
  }

  function nombreDe(titulo, ext) {
    const limpio = String(titulo || 'tablero').replace(/<[^>]*>/g, '').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) || 'tablero';
    return `${limpio}.${ext}`;
  }
  function descarga(blob, nombre) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = nombre;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  async function tablero({ wrap, items, titulo, formato }) {
    const caja = cajaDe(items);
    if (!caja) throw new Error('vacio');
    // The PDF goes through the same path as the multi-board one: if html2pdf did
    // it, a very large board could come out split across two pages.
    if (formato === 'pdf') {
      await varios({ paginas: [{ titulo, prepara: async () => ({ wrap, items }) }], titulo });
      return { ancho: caja.w, alto: caja.h };
    }
    if (window.odiLib) await window.odiLib('html2pdf');
    if (!window.html2pdf) throw new Error('sin-libreria');
    // Small images look sharp at double size; large ones, whatever fits.
    const escala = Math.max(0.25, Math.min(2, MAX_LADO / Math.max(caja.w, caja.h)));
    const { fuera, fondo } = montaCopia(wrap, caja);
    try {
      // Let the copy's images finish loading (they come from the cache).
      await Promise.all([...fuera.querySelectorAll('img')].map(img => img.complete ? null : new Promise(ok => { img.onload = img.onerror = ok; setTimeout(ok, 4000); })));
      const opciones = {
        margin: 0,
        filename: nombreDe(titulo, formato),
        // In the PDF, JPEG: with PNG a normal board weighed 38 MB (measured).
        image: formato === 'pdf' ? { type: 'jpeg', quality: 0.92 } : { type: 'png' },
        html2canvas: { scale: escala, backgroundColor: fondo, useCORS: true, logging: false, width: caja.w, height: caja.h, windowWidth: caja.w, windowHeight: caja.h, x: 0, y: 0, scrollX: 0, scrollY: 0, onclone: coloresClasicos },
        jsPDF: { unit: 'px', format: [caja.w, caja.h], orientation: caja.w >= caja.h ? 'landscape' : 'portrait', hotfixes: ['px_scaling'] },
        pagebreak: { mode: [] },
      };
      if (formato === 'pdf') {
        const pdf = await window.html2pdf().set(opciones).from(fuera).outputPdf('blob');
        if (!pdf || !pdf.size) throw new Error('sin-pdf');
        descarga(pdf, opciones.filename);
      } else {
        const lienzo = await window.html2pdf().set(opciones).from(fuera).toCanvas().get('canvas');
        const blob = await new Promise(ok => lienzo.toBlob(ok, 'image/png'));
        if (!blob) throw new Error('sin-imagen');
        descarga(blob, opciones.filename);
      }
      return { ancho: Math.round(caja.w * escala), alto: Math.round(caja.h * escala) };
    } finally {
      fuera.remove();
    }
  }

  // An already-mounted board → its drawing (<canvas>), to combine with others.
  async function dibujo(wrap, items) {
    const caja = cajaDe(items);
    if (!caja) return null;
    const escala = Math.max(0.25, Math.min(2, MAX_LADO / Math.max(caja.w, caja.h)));
    const { fuera, fondo } = montaCopia(wrap, caja);
    try {
      await Promise.all([...fuera.querySelectorAll('img')].map(img => img.complete ? null : new Promise(ok => { img.onload = img.onerror = ok; setTimeout(ok, 4000); })));
      const canvas = await window.html2pdf().set({
        margin: 0,
        html2canvas: { scale: escala, backgroundColor: fondo, useCORS: true, logging: false, width: caja.w, height: caja.h, windowWidth: caja.w, windowHeight: caja.h, x: 0, y: 0, scrollX: 0, scrollY: 0, onclone: coloresClasicos },
      }).from(fuera).toCanvas().get('canvas');
      return { canvas, caja };
    } finally {
      fuera.remove();
    }
  }

  // A one-page PDF of the given size, with a tiny drawing: html2pdf doesn't
  // expose jsPDF, and if given the entire board it split it into two pages when
  // it was very large (measured: 5 pages for 4 boards). The board is then
  // placed on top, full page.
  async function pdfVacio(w, h, orientacion) {
    // With the SAME shape as the page: with a 1x1 drawing, html2pdf computed the
    // pages by dividing by zero and hung forever.
    const c = document.createElement('canvas'); c.width = 1000; c.height = Math.max(1, Math.floor(1000 * h / w));
    return window.html2pdf().set({ margin: 0, image: { type: 'jpeg', quality: 0.5 }, jsPDF: { unit: 'px', format: [w, h], orientation: orientacion, hotfixes: ['px_scaling'] } }).from(c, 'canvas').toPdf().get('pdf');
  }

  // Several boards in ONE PDF, one page per board (each page the size of its
  // board). Requested on 2/12: «exportar una por una a una persona» was
  // impractical. `paginas`: [{ titulo, prepara: async () => ({ wrap, items,
  // quita }) }]: the caller mounts each board (those that aren't open don't
  // exist in the page) and removes it when done. Empty ones are skipped.
  async function varios({ paginas, titulo, alAvanzar }) {
    if (window.odiLib) await window.odiLib('html2pdf');
    if (!window.html2pdf) throw new Error('sin-libreria');
    let pdf = null, hechas = 0;
    for (let i = 0; i < paginas.length; i++) {
      alAvanzar && alAvanzar(i, paginas.length, paginas[i].titulo);
      const montado = await paginas[i].prepara();
      let d = null;
      try { d = montado ? await dibujo(montado.wrap, montado.items) : null; }
      finally { try { montado && montado.quita && montado.quita(); } catch (e) {} }
      if (!d) continue;
      const { canvas, caja } = d;
      const orientacion = caja.w >= caja.h ? 'landscape' : 'portrait';
      const jpg = canvas.toDataURL('image/jpeg', 0.92);
      if (!pdf) {
        pdf = await pdfVacio(caja.w, caja.h, orientacion);
      } else {
        pdf.addPage([caja.w, caja.h], orientacion);
      }
      pdf.addImage(jpg, 'JPEG', 0, 0, caja.w, caja.h);
      hechas++;
    }
    if (!pdf) throw new Error('vacio');
    const blob = pdf.output('blob');
    descarga(blob, nombreDe(titulo, 'pdf'));
    return { paginas: hechas };
  }

  window.OdiExporta = { tablero, varios, cajaDe };
})();
