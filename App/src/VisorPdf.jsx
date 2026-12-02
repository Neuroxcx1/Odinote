// =====================================================
// Oddinote — visor de PDF propio (PDF.js de Mozilla, Apache 2.0, lib/pdfjs).
//
// Pedido en GitHub (discusión 14): en el iPad un PDF metido en la app no deja
// pasar de página. Es Safari: dentro de un <iframe> solo pinta la primera. Y
// en Android el WebView no pinta PDF dentro de un <iframe> en absoluto. Ahí
// se usa este visor, que dibuja cada página en un <canvas> y se desplaza como
// cualquier lista. En el escritorio (Electron/Chrome) se queda el visor de
// Chromium, que ya va bien y tiene buscar, imprimir y zoom.
//
// PDF.js se carga solo al abrir un PDF por primera vez (son 1,7 MB).
// isEvalSupported: false a propósito: con eval, un PDF hecho a mala fe podía
// ejecutar código (fallo de seguridad de PDF.js de 2024).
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

// Una página: se dibuja solo cuando está cerca de verse, al ancho de la caja.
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
