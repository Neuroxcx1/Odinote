// =====================================================
// Oddinote — own PDF viewer (Mozilla's PDF.js, Apache 2.0, lib/pdfjs).
//
// Requested on GitHub (discussion 14): on the iPad a PDF embedded in the app won't
// let you turn the page. It is Safari: inside an <iframe> it only paints the first one. And
// on Android the WebView doesn't paint PDFs inside an <iframe> at all. There
// this viewer is used, which draws each page on a <canvas> and scrolls like
// any list. On desktop (Electron/Chrome) Chromium's viewer stays,
// which already works well and has search, print and zoom.
//
// PDF.js is loaded only when a PDF is opened for the first time (it is 1.7 MB).
// isEvalSupported: false on purpose: with eval, a maliciously made PDF could
// run code (a 2024 PDF.js security flaw).
// =====================================================

function odiPdfConVisorPropio() {
  const ua = navigator.userAgent || '';
  if (window.ODINOTE_PLATFORM === 'android') return true;
  if (/iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return true;
  if (/Android/i.test(ua)) return true;
  return navigator.pdfViewerEnabled === false;
}
window.odiPdfConVisorPropio = odiPdfConVisorPropio;

let promesaPdfjs = null;
function cargaPdfjs() {
  if (!promesaPdfjs) {
    const base = new URL('lib/pdfjs/', document.baseURI).href;
    promesaPdfjs = import(base + 'pdf.min.mjs').then((m) => {
      m.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs';
      return m;
    }).catch((e) => { promesaPdfjs = null; throw e; });
  }
  return promesaPdfjs;
}

// One page: it is drawn only when it is close to being seen, at the box's width.
function PaginaPdf({ doc, numero, ancho }) {
  const lienzoRef = React.useRef(null);
  const [alto, setAlto] = React.useState(Math.round(ancho * 1.3));
  const [vista, setVista] = React.useState(false);
  React.useEffect(() => {
    const el = lienzoRef.current;
    if (!el || !window.IntersectionObserver) { setVista(true); return; }
    const io = new IntersectionObserver((ent) => { if (ent.some(e => e.isIntersecting)) setVista(true); }, { rootMargin: '600px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  React.useEffect(() => {
    if (!vista || !doc || !ancho) return;
    let cancelado = false, tarea = null;
    doc.getPage(numero).then((pag) => {
      if (cancelado) return;
      const base = pag.getViewport({ scale: 1 });
      const ppp = Math.min(2, window.devicePixelRatio || 1);
      const escala = ancho / base.width;
      const vp = pag.getViewport({ scale: escala * ppp });
      const c = lienzoRef.current;
      if (!c) return;
      c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
      setAlto(Math.round(base.height * escala));
      tarea = pag.render({ canvasContext: c.getContext('2d'), viewport: vp });
      return tarea.promise;
    }).catch(() => {});
    return () => { cancelado = true; try { tarea && tarea.cancel(); } catch (e) {} };
  }, [vista, doc, numero, ancho]);
  return <canvas ref={lienzoRef} className="visor-pdf-pagina" style={{ width: ancho, height: alto }} />;
}

function VisorPdf({ src }) {
  const cajaRef = React.useRef(null);
  const [doc, setDoc] = React.useState(null);
  const [estado, setEstado] = React.useState('cargando');
  const [ancho, setAncho] = React.useState(0);

  React.useEffect(() => {
    const el = cajaRef.current;
    if (!el) return;
    const mide = () => setAncho(Math.max(80, el.clientWidth - 16));
    mide();
    if (!window.ResizeObserver) return;
    const ro = new ResizeObserver(mide);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  React.useEffect(() => {
    if (!src) return;
    let cancelado = false, tarea = null;
    setEstado('cargando'); setDoc(null);
    cargaPdfjs().then((pdfjs) => {
      if (cancelado) return;
      tarea = pdfjs.getDocument({ url: src, isEvalSupported: false });
      return tarea.promise.then((d) => { if (!cancelado) { setDoc(d); setEstado('listo'); } });
    }).catch((e) => {
      console.warn('[Odinote] el visor de PDF no pudo abrirlo:', e && e.message);
      if (!cancelado) setEstado('error');
    });
    return () => { cancelado = true; try { tarea && tarea.destroy(); } catch (e) {} };
  }, [src]);

  return (
    <div ref={cajaRef} className="visor-pdf">
      {estado === 'cargando' && <div className="visor-pdf-aviso">{window.t('Abriendo el PDF…', 'Opening the PDF…')}</div>}
      {estado === 'error' && <div className="visor-pdf-aviso">{window.t('No se pudo abrir este PDF.', 'This PDF could not be opened.')}</div>}
      {doc && ancho > 0 && Array.from({ length: doc.numPages }, (_, i) => (
        <PaginaPdf key={i} doc={doc} numero={i + 1} ancho={ancho} />
      ))}
    </div>
  );
}
window.VisorPdf = VisorPdf;
