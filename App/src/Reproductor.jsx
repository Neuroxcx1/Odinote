// =====================================================
// Oddinote — reproductor de vídeo del nodo de archivo.
//
// Pedido el 16/12: el de antes (los controles de Chromium con una capa
// encima para poder arrastrar el nodo) era «re incómodo»: casi cualquier clic
// acababa moviendo el nodo, y la barra no dejaba volver atrás (eso era el
// servidor: no daba el vídeo por trozos; arreglado en main.js).
//
// Ahora:
//   · Clic en el vídeo = reproducir / pausar. Arrastrar desde el vídeo mueve
//     el nodo (un clic sin moverse NO lo arrastra). Doble clic = verlo grande.
//   · Una barra propia abajo, que no deja pasar NINGÚN clic al lienzo:
//     play, −10 s, +10 s, la línea de tiempo (se arrastra), el tiempo,
//     velocidad, volumen y pantalla grande.
//   · La barra se ve en pausa o con el ratón encima, y se esconde sola al
//     reproducir.
// =====================================================

const VELOCIDADES = [1, 1.25, 1.5, 2, 0.75];

function formatoTiempo(s) {
  if (!isFinite(s) || s < 0) s = 0;
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = Math.floor(s % 60);
  const dos = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${dos(m)}:${dos(ss)}` : `${m}:${dos(ss)}`;
}

// Que nada de la barra llegue al lienzo (ni a arrastrar el nodo ni a elegirlo).
const corta = (e) => { e.stopPropagation(); };

function ReproductorVideo({ src, onError, onAbrirGrande }) {
  const videoRef = React.useRef(null);
  const lineaRef = React.useRef(null);
  const pulsadoRef = React.useRef(null);
  const [sonando, setSonando] = React.useState(false);
  const [actual, setActual] = React.useState(0);
  const [duracion, setDuracion] = React.useState(0);
  const [cargado, setCargado] = React.useState(0);
  const [mudo, setMudo] = React.useState(false);
  const [volumen, setVolumen] = React.useState(1);
  const [vel, setVel] = React.useState(1);
  const [arrastrando, setArrastrando] = React.useState(false);

  const v = () => videoRef.current;
  const alterna = () => {
    const el = v();
    if (!el) return;
    if (el.paused) { const p = el.play(); if (p && p.catch) p.catch(() => {}); } else el.pause();
  };
  const salta = (seg) => {
    const el = v();
    if (!el) return;
    el.currentTime = Math.max(0, Math.min((el.duration || 0), el.currentTime + seg));
    setActual(el.currentTime);
  };
  const aPunto = (clientX) => {
    const el = v(), l = lineaRef.current;
    if (!el || !l || !isFinite(el.duration)) return;
    const r = l.getBoundingClientRect();
    const f = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
    el.currentTime = f * el.duration;
    setActual(el.currentTime);
  };

  // Clic en el vídeo: play/pausa solo si el ratón no se movió (si se movió,
  // era arrastrar el nodo, y eso lo hace el lienzo: el mousedown le llega).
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
    <div className={'reproductor' + (sonando ? ' sonando' : '') + (arrastrando ? ' arrastrando' : '')}>
      <video
        ref={videoRef}
        className="reproductor-video"
        src={src}
        preload="metadata"
        playsInline
        onMouseDown={abajo}
        onClick={clic}
        onDoubleClick={(e) => { e.stopPropagation(); if (v() && !v().paused) v().pause(); onAbrirGrande && onAbrirGrande(); }}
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
          <button type="button" className="reproductor-vel" onClick={() => { const i = VELOCIDADES.indexOf(vel); const n = VELOCIDADES[(i + 1) % VELOCIDADES.length]; setVel(n); if (v()) v().playbackRate = n; }}
            title={window.t('Velocidad', 'Speed')}>
            {vel}×
          </button>
          <button type="button" onClick={() => { if (v()) v().muted = !v().muted; }} title={mudo ? window.t('Con sonido', 'Unmute') : window.t('Silenciar', 'Mute')}>
            <span className="material-symbols-rounded">{mudo || volumen === 0 ? 'volume_off' : 'volume_up'}</span>
          </button>
          <input className="reproductor-volumen" type="range" min="0" max="1" step="0.05" value={mudo ? 0 : volumen}
            onChange={(e) => { const el = v(); if (!el) return; el.volume = Number(e.target.value); el.muted = el.volume === 0; }}
            title={window.t('Volumen', 'Volume')}/>
          {onAbrirGrande && (
            <button type="button" onClick={() => { if (v() && !v().paused) v().pause(); onAbrirGrande(); }} title={window.t('Ver en grande', 'Open large')}>
              <span className="material-symbols-rounded">open_in_full</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
window.ReproductorVideo = ReproductorVideo;
