// =====================================================
// Oddinote — exportar un tablero entero como imagen (PNG) o PDF.
//
//   OdiExporta.tablero({ wrap, items, titulo, formato: 'png' | 'pdf' })
//
// Pedido en GitHub (discusión 15) y en la lista de mejoras: poder enseñar un
// tablero a alguien que no tiene Oddinote. Va el tablero ENTERO, no solo lo
// que se ve en pantalla (eso ya lo hace la «foto del lienzo» del escritorio).
//
// Cómo: se copia el contenido del lienzo a una caja fuera de la pantalla, sin
// zoom ni desplazamiento y sin lo que es de editar (tiradores, selección,
// guías), y html2pdf (html2canvas + jsPDF, que ya viaja con la app y se carga
// solo ahora, window.odiLib) la pinta. Lo que no se puede copiar así: el
// contenido de los <iframe> (vídeos de YouTube, PDF incrustados) sale en blanco.
// =====================================================
(function () {
  const MAX_LADO = 14000;     // por encima, Chromium no crea el lienzo de dibujo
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

  // La copia limpia, montada fuera de la pantalla con las mismas clases que
  // el lienzo (para que valgan las mismas reglas de estilo).
  function montaCopia(wrap, caja) {
    const contenido = wrap.querySelector('.canvas-content');
    if (!contenido) throw new Error('sin contenido');
    const fondo = getComputedStyle(wrap).backgroundColor || '#ffffff';
    const fuera = document.createElement('div');
    fuera.className = wrap.className.replace(/\b(panel-activo|entering)\b/g, '');
    // En 0,0 y DEBAJO de la aplicación (z-index negativo): html2canvas no pinta
    // lo que está fuera de la pantalla, y aquí detrás nadie lo ve.
    fuera.style.cssText = `position:fixed;left:0;top:0;z-index:-1000;pointer-events:none;width:${caja.w}px;height:${caja.h}px;overflow:hidden;background-color:${fondo};background-image:none;`;
    const sup = document.createElement('div');
    sup.className = 'canvas-surface';
    sup.style.cssText = `position:absolute;left:0;top:0;transform:translate(${-caja.x}px,${-caja.y}px);transform-origin:0 0;`;
    const copia = contenido.cloneNode(true);
    // Lo que es de editar no sale en la imagen.
    copia.querySelectorAll('.handles, .anchors, .item-drag-shield, .alignment-guides, .odi-cursor, .nodo-candado, .connectors-top').forEach(n => n.remove());
    copia.querySelectorAll('.selected').forEach(n => n.classList.remove('selected'));
    // Las etiquetas de las flechas son HTML dentro del <svg> (foreignObject),
    // y html2canvas las pintaba sin texto. Se sacan del svg y se ponen como
    // cajas normales en el mismo sitio (el svg mide lo mismo que el lienzo).
    copia.querySelectorAll('svg foreignObject').forEach(fo => {
      const x = parseFloat(fo.getAttribute('x')) || 0, y = parseFloat(fo.getAttribute('y')) || 0;
      const w = parseFloat(fo.getAttribute('width')) || 0, h = parseFloat(fo.getAttribute('height')) || 0;
      const caja = document.createElement('div');
      caja.style.cssText = `position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${h}px;z-index:3;pointer-events:none;`;
      caja.innerHTML = fo.innerHTML;
      copia.appendChild(caja);
      fo.remove();
    });
    // Un <canvas> se copia vacío: se le pasa el dibujo del original.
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

  // html2canvas (la versión que va dentro de html2pdf) no entiende los colores
  // modernos que Chromium da al calcular un color-mix(): «color(srgb …)»,
  // oklab(), lab()… y se cae entero («unsupported color function»). En la
  // copia que pinta se cambian por rgb(), dejando que un <canvas> haga la cuenta.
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
  // Un <svg> (las flechas) html2canvas lo pinta como una imagen aparte, y en
  // una imagen no valen las variables de CSS (var(--ink)…) ni las clases de
  // la página: las flechas salían invisibles. Se le escribe a cada trazo lo
  // que de verdad tiene.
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
    // El PDF va por el mismo camino que el de varios tableros: si lo hacía
    // html2pdf, un tablero muy grande podía salir partido en dos páginas.
    if (formato === 'pdf') {
      await varios({ paginas: [{ titulo, prepara: async () => ({ wrap, items }) }], titulo });
      return { ancho: caja.w, alto: caja.h };
    }
    if (window.odiLib) await window.odiLib('html2pdf');
    if (!window.html2pdf) throw new Error('sin-libreria');
    // Las imágenes pequeñas se ven nítidas al doble; las grandes, lo que quepa.
    const escala = Math.max(0.25, Math.min(2, MAX_LADO / Math.max(caja.w, caja.h)));
    const { fuera, fondo } = montaCopia(wrap, caja);
    try {
      // Que las imágenes de la copia terminen de cargar (vienen de la caché).
      await Promise.all([...fuera.querySelectorAll('img')].map(img => img.complete ? null : new Promise(ok => { img.onload = img.onerror = ok; setTimeout(ok, 4000); })));
      const opciones = {
        margin: 0,
        filename: nombreDe(titulo, formato),
        // En el PDF, JPEG: con PNG un tablero normal pesaba 38 MB (medido).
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

  // Un tablero ya montado → su dibujo (<canvas>), para juntarlo con otros.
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

  // Un PDF de una página del tamaño dado, con un dibujo diminuto: html2pdf no
  // deja jsPDF a la vista, y si se le daba el tablero entero lo partía en dos
  // páginas cuando era muy grande (medido: 5 páginas para 4 tableros). El
  // tablero se pone luego encima, a página completa.
  async function pdfVacio(w, h, orientacion) {
    // Con la MISMA forma que la página: con un dibujo de 1x1, html2pdf calculaba
    // las páginas dividiendo por cero y se quedaba colgado para siempre.
    const c = document.createElement('canvas'); c.width = 1000; c.height = Math.max(1, Math.floor(1000 * h / w));
    return window.html2pdf().set({ margin: 0, image: { type: 'jpeg', quality: 0.5 }, jsPDF: { unit: 'px', format: [w, h], orientation: orientacion, hotfixes: ['px_scaling'] } }).from(c, 'canvas').toPdf().get('pdf');
  }

  // Varios tableros en UN PDF, una página por tablero (cada página del tamaño
  // de su tablero). Pedido el 2/12: «exportar una por una a una persona» era
  // poco práctico. `paginas`: [{ titulo, prepara: async () => ({ wrap, items, quita }) }]:
  // quien llama monta cada tablero (los que no están abiertos no existen en la
  // página) y lo quita al terminar. Los vacíos se saltan.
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
