// =====================================================
// Oddinote — video player for the file node (and its large view).
//
// Requested on 16/12: the previous one (Chromium's controls with a layer on
// top so the node could be dragged) was "very awkward": almost any click
// ended up moving the node, and the bar wouldn't let you go back (that was the
// server: it didn't serve the video in chunks; fixed in main.js).
//
//   · Click on the video = play / pause. Dragging from the video moves
//     the node (a click without moving does NOT drag it). Double click = full
//     screen (and again, or Esc, to exit).
//   · A custom bar at the bottom, which lets NO click through to the canvas, with only
//     the usual: play, −10 s, +10 s, the timeline (it is
//     dragged), the time, the volume and full screen.
//   · What is specific to Oddinote (frames and speed) goes in the node's bar,
//     on the left (ContextSidebar), like the other nodes' things: requested
//     that way. That bar talks to the player with the 'odi-video' event
//     { id, accion: 'fotograma' | 'ir', t }; the speed is stored in the node.
//
// FRAMES (17/12). First, arrows drawn INSIDE the video were made;
// they were rejected ("it looks ugly and I can't change it"): what was wanted was a
// frame analyzer with the canvas's normal arrows. So
// «Fotograma» grabs the image at the second the video is at and announces it with
// 'odi-fotograma-listo' { id, src, w, h, t, etiqueta }; the canvas (Canvas.jsx)
// places it as an image node beside it, joined to the video with an arrow that
// carries the second. That image knows which second it is from (`fotograma`) and its
// bar has «Ir al vídeo».
// =====================================================

function formatoTiempo(s) {
  if (!isFinite(s) || s < 0) s = 0;
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = Math.floor(s % 60);
  const dos = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${dos(m)}:${dos(ss)}` : `${m}:${dos(ss)}`;
}
window.odiFormatoTiempo = formatoTiempo;

// Nothing from the bar reaches the canvas (neither dragging the node nor selecting it).
const corta = (e) => { e.stopPropagation(); };

function ReproductorVideo({ id, src, onError, autoPlay, velocidad }) {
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
  const [destello, setDestello] = React.useState(false);

  // The speed is chosen by the node's bar and stored in it.
  React.useEffect(() => { const el = videoRef.current; if (el) el.playbackRate = Number(velocidad) || 1; }, [velocidad, src]);

  // Real full screen (Chromium's, on the whole box: that way the custom
  // bar shows there too).
  React.useEffect(() => {
    const cambia = () => setCompleta(document.fullscreenElement === cajaRef.current);
    document.addEventListener('fullscreenchange', cambia);
    // In Electron Esc doesn't exit full screen by itself (in Chrome it
    // does, the browser handles it): it is done here.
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

  // Grab the frame currently shown, at its real size (up to 1600 px).
  const sacaFotograma = () => {
    const el = videoRef.current;
    if (!el || !el.videoWidth) {
      window.showToast && window.showToast(window.t('El vídeo aún no ha cargado.', 'The video has not loaded yet.'));
      return;
    }
    el.pause();
    const k = Math.min(1, 1600 / Math.max(el.videoWidth, el.videoHeight));
    const w = Math.round(el.videoWidth * k), h = Math.round(el.videoHeight * k);
    try {
      const lienzo = document.createElement('canvas');
      lienzo.width = w; lienzo.height = h;
      lienzo.getContext('2d').drawImage(el, 0, 0, w, h);
      const datos = lienzo.toDataURL('image/png');
      const t = Math.round(el.currentTime * 10) / 10;
      setDestello(true); setTimeout(() => setDestello(false), 260);
      window.dispatchEvent(new CustomEvent('odi-fotograma-listo', { detail: { id, src: datos, w, h, t, etiqueta: formatoTiempo(t) } }));
    } catch (e) {
      // A video from elsewhere (Drive without a local copy) doesn't allow reading its pixels.
      window.showToast && window.showToast(window.t('No se puede sacar el fotograma de este vídeo (viene de fuera y no deja leerlo).', 'Cannot take the frame of this video (it comes from elsewhere and does not allow it).'));
    }
  };

  // The node bar's commands: grab a frame, go to a second.
  React.useEffect(() => {
    const oye = (e) => {
      const d = e.detail || {};
      if (!id || d.id !== id) return;
      const el = videoRef.current;
      if (d.accion === 'fotograma') sacaFotograma();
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

  // Click on the video: play/pause only if the mouse didn't move (if it moved,
  // it was dragging the node, and the canvas does that: the mousedown reaches it).
  const abajo = (e) => { pulsadoRef.current = { x: e.clientX, y: e.clientY }; };
  const clic = (e) => {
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

  const pct = duracion ? (actual / duracion) * 100 : 0;
  const pctCargado = duracion ? (cargado / duracion) * 100 : 0;
  return (
    <div ref={cajaRef} className={'reproductor' + (sonando ? ' sonando' : '') + (arrastrando ? ' arrastrando' : '') + (completa ? ' completa' : '')}>
      <video
        ref={videoRef}
        className="reproductor-video"
        src={src}
        preload="metadata"
        playsInline
        autoPlay={!!autoPlay}
        onMouseDown={abajo}
        onClick={clic}
        onDoubleClick={(e) => { e.stopPropagation(); alternaCompleta(); }}
        onPlay={() => setSonando(true)}
        onPause={() => setSonando(false)}
        onEnded={() => setSonando(false)}
        onTimeUpdate={(e) => { if (!arrastrando) setActual(e.currentTarget.currentTime); }}
        onLoadedMetadata={(e) => setDuracion(e.currentTarget.duration)}
        onDurationChange={(e) => setDuracion(e.currentTarget.duration)}
        onProgress={(e) => { const b = e.currentTarget.buffered; if (b && b.length) setCargado(b.end(b.length - 1)); }}
        onVolumeChange={(e) => { setMudo(e.currentTarget.muted); setVolumen(e.currentTarget.volume); }}
        onError={onError}
      />
      {/* The camera "flash" when grabbing a frame. */}
      {destello && <div className="reproductor-destello"/>}
      {!sonando && (
        <button type="button" className="reproductor-grande" onMouseDown={corta} onClick={(e) => { e.stopPropagation(); alterna(); }}
          title={window.t('Reproducir', 'Play')}>
          <span className="material-symbols-rounded" style={{ fontVariationSettings: "'FILL' 1" }}>play_arrow</span>
        </button>
      )}
      <div className="reproductor-barra" onMouseDown={corta} onPointerDown={corta} onClick={corta} onDoubleClick={corta}>
        <div ref={lineaRef} className="reproductor-linea" onPointerDown={lineaAbajo}>
          <div className="reproductor-cargado" style={{ width: pctCargado + '%' }}/>
          <div className="reproductor-hecho" style={{ width: pct + '%' }}/>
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
