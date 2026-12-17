// =====================================================
// Oddinote — reproductor de vídeo del nodo de archivo (y de su vista grande).
//
// Pedido el 16/12: el de antes (los controles de Chromium con una capa
// encima para poder arrastrar el nodo) era «re incómodo»: casi cualquier clic
// acababa moviendo el nodo, y la barra no dejaba volver atrás (eso era el
// servidor: no daba el vídeo por trozos; arreglado en main.js).
//
//   · Clic en el vídeo = reproducir / pausar. Arrastrar desde el vídeo mueve
//     el nodo (un clic sin moverse NO lo arrastra). Doble clic = pantalla
//     completa (y otra vez, salir).
//   · Una barra propia abajo, que no deja pasar NINGÚN clic al lienzo, solo
//     con lo de siempre: play, −10 s, +10 s, la línea de tiempo (se
//     arrastra), el tiempo, el volumen y la pantalla completa.
//   · Lo propio de Oddinote (marcas y velocidad) va en la barra del nodo, a
//     la izquierda (ContextSidebar), como lo de los demás nodos: lo pidió así.
//     Esa barra habla con el reproductor con el evento 'odi-video'
//     { id, accion: 'marcar' | 'ir', t }; la velocidad se guarda en el nodo.
//
// MARCAS (pedido el 16/12: «que en un segundo en específico se le pueda
// poner una flecha»): «Poner una flecha» (barra del nodo) pausa el vídeo y el siguiente clic encima
// pone una flecha en ese punto y en ese segundo, con una nota si se quiere.
// Al reproducir, la flecha y su nota salen 3 s a partir de su segundo. En
// la línea de tiempo cada marca es un puntito: clic = ir allí. Se guardan en
// el nodo (`item.marcas`: { id, t, x, y, texto }, x/y de 0 a 1 sobre la
// imagen del vídeo, no sobre la caja: así no se mueven al cambiar su tamaño).
// =====================================================

const DURA_MARCA = 3;      // segundos que se ve cada marca al reproducir

function formatoTiempo(s) {
  if (!isFinite(s) || s < 0) s = 0;
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = Math.floor(s % 60);
  const dos = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${dos(m)}:${dos(ss)}` : `${m}:${dos(ss)}`;
}

// Que nada de la barra llegue al lienzo (ni a arrastrar el nodo ni a elegirlo).
const corta = (e) => { e.stopPropagation(); };

function ReproductorVideo({ id, src, onError, marcas, onMarcas, autoPlay, velocidad }) {
  const videoRef = React.useRef(null);
  const cajaRef = React.useRef(null);
  const lineaRef = React.useRef(null);
  const pulsadoRef = React.useRef(null);
  const [sonando, setSonando] = React.useState(false);
  const [actual, setActual] = React.useState(0);
  const [duracion, setDuracion] = React.useState(0);
  const [cargado, setCargado] = React.useState(0);
  const [mudo, setMudo] = React.useState(false);
  const [volumen, setVolumen] = React.useState(1);
  const [completa, setCompleta] = React.useState(false);
  const [arrastrando, setArrastrando] = React.useState(false);
  const [marcando, setMarcando] = React.useState(false);     // esperando el clic que pone la flecha
  const [editandoId, setEditandoId] = React.useState(null);  // la marca cuya nota se escribe
  const [cajaVideo, setCajaVideo] = React.useState(null);    // dónde cae la imagen dentro de la caja
  const lista = Array.isArray(marcas) ? marcas : [];

  // La velocidad la elige la barra del nodo y se guarda en él.
  React.useEffect(() => { const el = videoRef.current; if (el) el.playbackRate = Number(velocidad) || 1; }, [velocidad, src]);

  // Pantalla completa de verdad (la de Chromium, sobre la caja entera: así se
  // ven las flechas y la barra propia también ahí).
  React.useEffect(() => {
    const cambia = () => { setCompleta(document.fullscreenElement === cajaRef.current); setTimeout(mideImagen, 60); };
    document.addEventListener('fullscreenchange', cambia);
    // En Electron Esc no saca de la pantalla completa por sí solo (en Chrome
    // sí, lo hace el navegador): se hace aquí.
    const esc = (e) => {
      if (e.key === 'Escape' && document.fullscreenElement && document.fullscreenElement === cajaRef.current) {
        e.preventDefault(); e.stopPropagation();
        document.exitFullscreen().catch(() => {});
      }
    };
    window.addEventListener('keydown', esc, true);
    return () => { document.removeEventListener('fullscreenchange', cambia); window.removeEventListener('keydown', esc, true); };
  }, []);
  const alternaCompleta = () => {
    const c = cajaRef.current;
    if (!c) return;
    if (document.fullscreenElement) { document.exitFullscreen().catch(() => {}); return; }
    if (c.requestFullscreen) c.requestFullscreen().catch(() => {});
  };

  // Las órdenes de la barra del nodo: poner una flecha, ir a una marca.
  React.useEffect(() => {
    const oye = (e) => {
      const d = e.detail || {};
      if (!id || d.id !== id) return;
      const el = videoRef.current;
      if (d.accion === 'marcar') { if (el) el.pause(); setEditandoId(null); mideImagen(); setMarcando(true); }
      else if (d.accion === 'cancelar') setMarcando(false);
      else if (d.accion === 'ir' && el) { el.pause(); el.currentTime = Math.max(0, d.t || 0); setActual(el.currentTime); }
    };
    window.addEventListener('odi-video', oye);
    return () => window.removeEventListener('odi-video', oye);
  }, [id]);

  const v = () => videoRef.current;
  const alterna = () => {
    const el = v();
    if (!el) return;
    if (el.paused) { const p = el.play(); if (p && p.catch) p.catch(() => {}); } else el.pause();
  };
  const ve = (t) => { const el = v(); if (!el) return; el.currentTime = Math.max(0, Math.min(el.duration || 0, t)); setActual(el.currentTime); };
  const salta = (seg) => { const el = v(); if (el) ve(el.currentTime + seg); };
  const aPunto = (clientX) => {
    const el = v(), l = lineaRef.current;
    if (!el || !l || !isFinite(el.duration)) return;
    const r = l.getBoundingClientRect();
    ve(Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * el.duration);
  };

  // La imagen del vídeo dentro de su caja (object-fit: contain deja franjas):
  // las flechas se colocan sobre la imagen, no sobre la caja.
  const mideImagen = () => {
    const el = v(), c = cajaRef.current;
    if (!el || !c || !el.videoWidth) return;
    const W = c.clientWidth, H = c.clientHeight, r = el.videoWidth / el.videoHeight;
    let w = W, h = W / r;
    if (h > H) { h = H; w = H * r; }
    setCajaVideo({ x: (W - w) / 2, y: (H - h) / 2, w, h });
  };
  React.useEffect(() => {
    const c = cajaRef.current;
    if (!c || !window.ResizeObserver) return;
    const ro = new ResizeObserver(mideImagen);
    ro.observe(c);
    return () => ro.disconnect();
  }, []);

  // Clic en el vídeo: play/pausa solo si el ratón no se movió (si se movió,
  // era arrastrar el nodo, y eso lo hace el lienzo: el mousedown le llega).
  // Marcando, el clic pone la flecha.
  const abajo = (e) => {
    if (marcando) { e.stopPropagation(); return; }
    pulsadoRef.current = { x: e.clientX, y: e.clientY };
  };
  const clic = (e) => {
    if (marcando) {
      e.stopPropagation();
      const c = cajaRef.current, b = cajaVideo;
      if (!c || !b) { setMarcando(false); return; }
      const r = c.getBoundingClientRect();
      // getBoundingClientRect da tamaño de pantalla (con el zoom del lienzo);
      // la imagen se midió en tamaño de la caja: se pasa a la misma escala.
      const k = c.clientWidth ? r.width / c.clientWidth : 1;
      const x = ((e.clientX - r.left) / k - b.x) / b.w, y = ((e.clientY - r.top) / k - b.y) / b.h;
      setMarcando(false);
      if (x < 0 || x > 1 || y < 0 || y > 1) return;
      const nueva = { id: 'm' + Date.now().toString(36), t: Math.round((v() ? v().currentTime : 0) * 10) / 10, x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000, texto: '' };
      onMarcas && onMarcas([...lista, nueva].sort((a, b2) => a.t - b2.t));
      setEditandoId(nueva.id);
      window.playAudioTone && window.playAudioTone('create');
      return;
    }
    const p = pulsadoRef.current;
    pulsadoRef.current = null;
    if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 4) return;
    alterna();
  };

  const lineaAbajo = (e) => {
    e.stopPropagation(); e.preventDefault();
    setArrastrando(true);
    aPunto(e.clientX);
    const mueve = (ev) => aPunto(ev.clientX);
    const suelta = () => { setArrastrando(false); window.removeEventListener('pointermove', mueve); window.removeEventListener('pointerup', suelta); };
    window.addEventListener('pointermove', mueve);
    window.addEventListener('pointerup', suelta);
  };

  const cambiaMarca = (id, patch) => onMarcas && onMarcas(lista.map(m => m.id === id ? { ...m, ...patch } : m));
  const quitaMarca = (id) => { onMarcas && onMarcas(lista.filter(m => m.id !== id)); setEditandoId(null); };

  // Las marcas que tocan ahora: las de los próximos 3 s desde su segundo, o
  // la que se está escribiendo.
  const visibles = lista.filter(m => m.id === editandoId || (actual >= m.t - 0.05 && actual < m.t + DURA_MARCA));

  const pct = duracion ? (actual / duracion) * 100 : 0;
  const pctCargado = duracion ? (cargado / duracion) * 100 : 0;
  return (
    <div ref={cajaRef} className={'reproductor' + (sonando ? ' sonando' : '') + (arrastrando ? ' arrastrando' : '') + (marcando ? ' marcando' : '') + (completa ? ' completa' : '')}>
      <video
        ref={videoRef}
        className="reproductor-video"
        src={src}
        preload="metadata"
        playsInline
        autoPlay={!!autoPlay}
        onMouseDown={abajo}
        onClick={clic}
        onDoubleClick={(e) => { e.stopPropagation(); if (marcando) return; alternaCompleta(); }}
        onPlay={() => { setSonando(true); setEditandoId(null); }}
        onPause={() => setSonando(false)}
        onEnded={() => setSonando(false)}
        onTimeUpdate={(e) => { if (!arrastrando) setActual(e.currentTarget.currentTime); }}
        onLoadedMetadata={(e) => { setDuracion(e.currentTarget.duration); mideImagen(); }}
        onDurationChange={(e) => setDuracion(e.currentTarget.duration)}
        onProgress={(e) => { const b = e.currentTarget.buffered; if (b && b.length) setCargado(b.end(b.length - 1)); }}
        onVolumeChange={(e) => { setMudo(e.currentTarget.muted); setVolumen(e.currentTarget.volume); }}
        onError={onError}
      />
      {/* Las flechas de las marcas, sobre la imagen del vídeo. */}
      {cajaVideo && visibles.map(m => {
        const px = cajaVideo.x + m.x * cajaVideo.w, py = cajaVideo.y + m.y * cajaVideo.h;
        // La flecha llega desde el lado con más sitio, para que no se salga.
        const izq = m.x > 0.5, arriba = m.y > 0.45;
        const editando = m.id === editandoId;
        return (
          <div key={m.id} className={'reproductor-marca' + (izq ? ' izq' : '') + (arriba ? ' arriba' : '')} style={{ left: px, top: py }}
            onMouseDown={corta} onClick={corta} onDoubleClick={corta}>
            <svg className="reproductor-flecha" width="64" height="64" viewBox="0 0 64 64">
              <path d="M58 58 L12 12" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round"/>
              <path d="M8 30 L8 8 L30 8" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
            {(editando || m.texto) && (
              <div className="reproductor-nota">
                {editando ? (
                  <>
                    <input autoFocus value={m.texto || ''} placeholder={window.t('Nota (opcional)', 'Note (optional)')}
                      onChange={(e) => cambiaMarca(m.id, { texto: e.target.value })}
                      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') setEditandoId(null); }}/>
                    <button type="button" onClick={() => setEditandoId(null)} title={window.t('Listo', 'Done')}>
                      <span className="material-symbols-rounded">check</span>
                    </button>
                    <button type="button" onClick={() => quitaMarca(m.id)} title={window.t('Quitar la marca', 'Remove the marker')}>
                      <span className="material-symbols-rounded">delete</span>
                    </button>
                  </>
                ) : (
                  <span onDoubleClick={(e) => { e.stopPropagation(); if (onMarcas) { v() && v().pause(); setEditandoId(m.id); } }}>{m.texto}</span>
                )}
              </div>
            )}
          </div>
        );
      })}
      {marcando && (
        <div className="reproductor-aviso" onMouseDown={corta}>
          {window.t('Haz clic en el vídeo donde va la flecha', 'Click on the video where the arrow goes')}
          <button type="button" onClick={(e) => { e.stopPropagation(); setMarcando(false); }}>{window.t('Cancelar', 'Cancel')}</button>
        </div>
      )}
      {!sonando && !marcando && !editandoId && (
        <button type="button" className="reproductor-grande" onMouseDown={corta} onClick={(e) => { e.stopPropagation(); alterna(); }}
          title={window.t('Reproducir', 'Play')}>
          <span className="material-symbols-rounded" style={{ fontVariationSettings: "'FILL' 1" }}>play_arrow</span>
        </button>
      )}
      <div className="reproductor-barra" onMouseDown={corta} onPointerDown={corta} onClick={corta} onDoubleClick={corta}>
        <div ref={lineaRef} className="reproductor-linea" onPointerDown={lineaAbajo}>
          <div className="reproductor-cargado" style={{ width: pctCargado + '%' }}/>
          <div className="reproductor-hecho" style={{ width: pct + '%' }}/>
          {duracion > 0 && lista.map(m => (
            <button key={m.id} type="button" className="reproductor-punto" style={{ left: (m.t / duracion) * 100 + '%' }}
              title={formatoTiempo(m.t) + (m.texto ? ' · ' + m.texto : '')}
              onPointerDown={(e) => { e.stopPropagation(); e.preventDefault(); ve(m.t); }}/>
          ))}
          <div className="reproductor-bola" style={{ left: pct + '%' }}/>
        </div>
        <div className="reproductor-botones">
          <button type="button" onClick={alterna} title={sonando ? window.t('Pausa', 'Pause') : window.t('Reproducir', 'Play')}>
            <span className="material-symbols-rounded" style={{ fontVariationSettings: "'FILL' 1" }}>{sonando ? 'pause' : 'play_arrow'}</span>
          </button>
          <button type="button" onClick={() => salta(-10)} title={window.t('Atrás 10 segundos', 'Back 10 seconds')}>
            <span className="material-symbols-rounded">undo</span>
          </button>
          <button type="button" onClick={() => salta(10)} title={window.t('Adelante 10 segundos', 'Forward 10 seconds')}>
            <span className="material-symbols-rounded">redo</span>
          </button>
          <span className="reproductor-tiempo">{formatoTiempo(actual)} / {formatoTiempo(duracion)}</span>
          <span className="reproductor-hueco"/>
          <button type="button" onClick={() => { if (v()) v().muted = !v().muted; }} title={mudo ? window.t('Con sonido', 'Unmute') : window.t('Silenciar', 'Mute')}>
            <span className="material-symbols-rounded">{mudo || volumen === 0 ? 'volume_off' : 'volume_up'}</span>
          </button>
          <input className="reproductor-volumen" type="range" min="0" max="1" step="0.05" value={mudo ? 0 : volumen}
            onChange={(e) => { const el = v(); if (!el) return; el.volume = Number(e.target.value); el.muted = el.volume === 0; }}
            title={window.t('Volumen', 'Volume')}/>
          <button type="button" onClick={alternaCompleta} title={completa ? window.t('Salir de pantalla completa', 'Exit full screen') : window.t('Pantalla completa (o doble clic en el vídeo)', 'Full screen (or double-click the video)')}>
            <span className="material-symbols-rounded">{completa ? 'fullscreen_exit' : 'fullscreen'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
window.ReproductorVideo = ReproductorVideo;
