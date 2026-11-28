// =====================================================
// Oddinote — pantalla dividida: hasta cuatro tableros a la vez.
//
// Pedido el 28/11. Solo UN panel es el lienzo de verdad (el que se edita, con
// sus atajos, su barra y su deshacer); los demás son esta vista: en vivo
// (enseñan los mismos datos, así que lo que cambias en el activo se ve en
// ellos al momento), con su propia cámara para moverse y hacer zoom, y con
// doble clic para entrar en un tablero. Un clic en un panel lo hace el activo.
//
// Por qué no cuatro lienzos de verdad: el lienzo escucha el teclado, el pegar
// y el soltar en toda la ventana (58 sitios) y apunta su cámara dentro de
// cada tablero. Cuatro a la vez se pisarían: un Ctrl+Z desharía en todos y dos
// paneles en el mismo tablero se pelearían por la cámara.
//
// Esta vista no escribe NADA en los datos: la cámara es suya y se pierde al
// cerrar el panel, a propósito.
// =====================================================

// Las disposiciones, con el nombre de la zona de la rejilla de cada panel.
// El orden de las zonas es el orden de los paneles (a, b, c, d).
const DISPOSICIONES_DIVISION = {
  '1': { paneles: 1, zonas: '"a"', columnas: '1fr', filas: '1fr' },
  '2v': { paneles: 2, zonas: '"a b"', columnas: '1fr 1fr', filas: '1fr' },
  '2h': { paneles: 2, zonas: '"a" "b"', columnas: '1fr', filas: '1fr 1fr' },
  '3': { paneles: 3, zonas: '"a b" "a c"', columnas: '1fr 1fr', filas: '1fr 1fr' },
  '4': { paneles: 4, zonas: '"a b" "c d"', columnas: '1fr 1fr', filas: '1fr 1fr' },
};
const ZONAS_DIVISION = ['a', 'b', 'c', 'd'];
// La disposición que toca a un número de paneles, respetando la que se eligió
// si todavía vale (dos paneles pueden ir lado a lado o uno encima del otro).
function disposicionPara(n, actual) {
  if (n <= 1) return '1';
  if (n === 2) return actual === '2h' ? '2h' : '2v';
  if (n === 3) return '3';
  return '4';
}
window.DISPOSICIONES_DIVISION = DISPOSICIONES_DIVISION;
window.ZONAS_DIVISION = ZONAS_DIVISION;
window.disposicionPara = disposicionPara;

// El dibujo de cada disposición para el menú: cuadraditos, como en Windows.
function MiniDisposicion({ disp }) {
  const d = DISPOSICIONES_DIVISION[disp];
  return (
    <span className="division-mini" style={{ gridTemplateAreas: d.zonas, gridTemplateColumns: d.columnas, gridTemplateRows: d.filas }}>
      {ZONAS_DIVISION.slice(0, d.paneles).map(z => <i key={z} style={{ gridArea: z }}/>)}
    </span>
  );
}
window.MiniDisposicion = MiniDisposicion;

// Un tablero que se ve pero no se edita aquí.
// camaraInicial: lo que se veía en este sitio cuando era el panel activo, en
// coordenadas del PANEL entero ({ cid, x, y, s }). Así, al dejar de editarlo,
// se sigue viendo lo mismo y no salta.
function PanelVista({ canvases, trail, lang, theme, numero, onActivar, onTrail, onCerrar, camaraInicial }) {
  const cuerpoRef = React.useRef(null);
  const [tam, setTam] = React.useState({ w: 0, h: 0 });
  // La cámara de este panel, por tablero: al entrar y volver se recupera.
  const camarasRef = React.useRef({});
  const [cam, setCam] = React.useState(null);
  const gestoRef = React.useRef(null);
  // El clic que activa el panel espera un poco: si llega el segundo clic de un
  // doble clic, se cancela (el doble clic entra en el tablero).
  const esperaClicRef = React.useRef(null);
  React.useEffect(() => () => clearTimeout(esperaClicRef.current), []);

  // El camino solo vale mientras cada tablero siga existiendo dentro del de
  // antes (alguien pudo borrar uno desde el panel activo).
  const camino = React.useMemo(() => {
    const out = [];
    for (let i = 0; i < (trail || []).length; i++) {
      const cid = trail[i];
      if (!canvases[cid]) break;
      if (i > 0 && !(canvases[out[i - 1]].items || []).some(it => it.canvasId === cid || (it.children || []).some(h => h && h.canvasId === cid))) break;
      out.push(cid);
    }
    return out;
  }, [trail, canvases]);
  const cid = camino[camino.length - 1];
  const lienzo = cid ? canvases[cid] : null;
  const items = (lienzo && lienzo.items) || [];

  // Medida y cámara ANTES de pintar: si no, el panel salía vacío un fotograma
  // al dejar de editarlo y luego aparecía de golpe (un brinco).
  React.useLayoutEffect(() => {
    const el = cuerpoRef.current;
    if (!el || !window.ResizeObserver) return;
    const ro = new ResizeObserver(() => setTam({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setTam({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  // Al cambiar de tablero (o al abrir el panel): su cámara de antes o, si no
  // hay, todo el contenido a la vista.
  React.useLayoutEffect(() => {
    if (!cid || !tam.w || !tam.h) return;
    const guardada = camarasRef.current[cid];
    if (guardada) { setCam(guardada); return; }
    if (camaraInicial && camaraInicial.cid === cid && cuerpoRef.current) {
      setCam({ x: camaraInicial.x, y: camaraInicial.y - cuerpoRef.current.offsetTop, s: camaraInicial.s });
      return;
    }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    items.forEach(it => {
      const def = window.defaultDims ? window.defaultDims(it.type) : { w: 200, h: 120 };
      const w = it.w !== undefined ? it.w : def.w, h = it.h !== undefined ? it.h : def.h;
      x0 = Math.min(x0, it.x || 0); y0 = Math.min(y0, it.y || 0);
      x1 = Math.max(x1, (it.x || 0) + w); y1 = Math.max(y1, (it.y || 0) + h);
    });
    if (!isFinite(x0)) { setCam({ x: 0, y: 0, s: 1 }); return; }
    const margen = 40;
    const s = Math.min(1, (tam.w - margen * 2) / Math.max(1, x1 - x0), (tam.h - margen * 2) / Math.max(1, y1 - y0));
    const sc = Math.max(0.05, s);
    setCam({ x: (tam.w - (x1 - x0) * sc) / 2 - x0 * sc, y: (tam.h - (y1 - y0) * sc) / 2 - y0 * sc, s: sc });
  }, [cid, tam.w > 0 && tam.h > 0]);
  React.useEffect(() => { if (cid && cam) camarasRef.current[cid] = cam; }, [cid, cam]);

  // La rueda acerca y aleja hacia el puntero, como en el lienzo. Con
  // passive:false para que la página no se desplace.
  React.useEffect(() => {
    const el = cuerpoRef.current;
    if (!el) return;
    const rueda = (e) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const mx = e.clientX - r.left, my = e.clientY - r.top;
      setCam(c => {
        if (!c) return c;
        if (!e.ctrlKey && Math.abs(e.deltaX) > Math.abs(e.deltaY) * 0.6) return { ...c, x: c.x - e.deltaX, y: c.y - e.deltaY };
        const s = Math.min(4, Math.max(0.05, c.s * Math.exp(-e.deltaY * 0.0015)));
        return { s, x: mx - (mx - c.x) * (s / c.s), y: my - (my - c.y) * (s / c.s) };
      });
    };
    el.addEventListener('wheel', rueda, { passive: false });
    return () => el.removeEventListener('wheel', rueda);
  }, []);

  // El nodo bajo un punto de la pantalla (para el doble clic), sin depender
  // del DOM: el contenido de los nodos no recibe eventos aquí.
  const nodoEn = (clientX, clientY) => {
    if (!cam || !cuerpoRef.current) return null;
    const r = cuerpoRef.current.getBoundingClientRect();
    const x = (clientX - r.left - cam.x) / cam.s, y = (clientY - r.top - cam.y) / cam.s;
    let mejor = null;
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      const def = window.defaultDims ? window.defaultDims(it.type) : { w: 200, h: 120 };
      const w = it.w !== undefined ? it.w : def.w, h = it.h !== undefined ? it.h : def.h;
      if (!(x >= it.x && x <= it.x + w && y >= it.y && y <= it.y + h)) continue;
      // Un tablero gana a lo que tenga alrededor (un marco que lo rodea).
      if (it.type === 'board') return it;
      if (!mejor) mejor = it;
    }
    return mejor;
  };

  const abajo = (e) => {
    if (e.button !== 0 && e.button !== 1) return;
    gestoRef.current = { x: e.clientX, y: e.clientY, movido: false, cam };
    const mueve = (ev) => {
      const g = gestoRef.current;
      if (!g || !g.cam) return;
      const dx = ev.clientX - g.x, dy = ev.clientY - g.y;
      if (!g.movido && Math.hypot(dx, dy) < 4) return;
      g.movido = true;
      setCam({ ...g.cam, x: g.cam.x + dx, y: g.cam.y + dy });
    };
    const suelta = () => {
      window.removeEventListener('pointermove', mueve);
      window.removeEventListener('pointerup', suelta);
      const g = gestoRef.current;
      // Un clic sin arrastrar hace este panel el activo, salvo que sea el
      // primero de un doble clic (lo decide onDoubleClick, que va después).
      gestoRef.current = null;
      if (g && !g.movido) {
        clearTimeout(esperaClicRef.current);
        esperaClicRef.current = setTimeout(activa, 260);
      }
    };
    window.addEventListener('pointermove', mueve);
    window.addEventListener('pointerup', suelta);
  };
  // Lo que se ve ahora, para que el lienzo de verdad lo enseñe igual.
  const activa = () => onActivar(camino, cam && cuerpoRef.current
    ? { cid, x: cam.x, y: cam.y + cuerpoRef.current.offsetTop, s: cam.s } : null);
  const dobleClic = (e) => {
    clearTimeout(esperaClicRef.current);
    const it = nodoEn(e.clientX, e.clientY);
    if (it && it.type === 'board' && it.canvasId && canvases[it.canvasId]) {
      window.playAudioTone && window.playAudioTone('board_open');
      onTrail([...camino, it.canvasId]);
    } else {
      activa();
    }
  };

  const titulo = (cidT) => {
    if (!cidT || !canvases[cidT]) return '';
    if (cidT === camino[0]) {
      const p = (window.SAMPLE_PROJECTS || []).find(x => x.id === cidT);
      if (p) return window.pickLang(p.name, lang);
    }
    return window.pickLang(canvases[cidT].title, lang) || window.t('Tablero', 'Board');
  };
  // Estable: si cambiara con cada edición, todos los nodos del panel se
  // volverían a pintar en cada tecla que se pulsa en el panel activo.
  const canvasesRef = React.useRef(canvases);
  canvasesRef.current = canvases;
  const callbacks = React.useMemo(() => ({
    getNestedItems: (c) => (canvasesRef.current[c] && canvasesRef.current[c].items) || [],
  }), []);

  return (
    <div className="panel-vista" style={{ gridArea: ZONAS_DIVISION[numero] }}>
      <div className="panel-vista-cabeza">
        {camino.length > 1 && (
          <button className="panel-vista-btn" onClick={() => onTrail(camino.slice(0, -1))} title={window.t('Volver al nivel anterior', 'Back one level')}>
            <span className="material-symbols-rounded">arrow_back</span>
          </button>
        )}
        <span className="panel-vista-titulo" title={camino.map(titulo).join('  ›  ')}>{titulo(cid)}</span>
        <button className="panel-vista-editar" onClick={activa} title={window.t('Editar este tablero', 'Edit this board')}>
          <span className="material-symbols-rounded">edit</span>
          <span>{window.t('Editar aquí', 'Edit here')}</span>
        </button>
        <button className="panel-vista-btn" onClick={onCerrar} title={window.t('Cerrar este panel', 'Close this pane')}>
          <span className="material-symbols-rounded">close</span>
        </button>
      </div>
      <div ref={cuerpoRef} className="canvas-wrap panel-vista-cuerpo" onPointerDown={abajo} onDoubleClick={dobleClic}
        style={cam ? {
          backgroundSize: `${22 * cam.s}px ${22 * cam.s}px`,
          backgroundPosition: `${cam.x - 11 * cam.s}px ${cam.y - 11 * cam.s}px`,
        } : undefined}>
        {lienzo && cam && (
          <div className="canvas-surface" style={{ left: 0, top: 0, transform: `translate(${cam.x}px, ${cam.y}px) scale(${cam.s})`, transformOrigin: '0 0' }}>
            <div className="canvas-content">
              <svg className="connectors" width="10" height="10" style={{ overflow: 'visible' }}>
                <g>
                  {(lienzo.connectors || []).map(conn => (
                    <window.Connector key={conn.id} layer="lines" conn={conn} items={items}
                      selected={false} selectedIds={[]} onSelect={() => {}} onUpdate={() => {}}
                      onDragNodes={() => {}} onDragNodesEnd={() => {}} panZoom={{ scale: cam.s }}
                      screenToCanvas={() => ({ x: 0, y: 0 })} theme={theme}/>
                  ))}
                </g>
              </svg>
              {items.map(item => {
                const def = window.defaultDims ? window.defaultDims(item.type) : { w: 200, h: 120 };
                // La misma escala de letra que pone el lienzo (Canvas.jsx).
                const crudo = Math.min((item.w || def.w) / def.w, (item.h || def.h) / def.h);
                const nodeScale = item.type === 'column' ? 1 : 1 + (Math.min(2.25, Math.max(1, crudo)) - 1) * 0.5;
                return (
                  <div key={item.id} data-panel-item={item.id} className={`item ${item.type === 'frame' ? 'item-frame' : ''}`}
                    style={{
                      left: item.x, top: item.y,
                      width: item.w !== undefined ? item.w : def.w,
                      height: item.h !== undefined ? item.h : def.h,
                      transform: item.rot ? `rotate(${item.rot}deg)` : undefined,
                      '--node-scale': nodeScale,
                      '--text-scale': item.textScale || 1,
                      zIndex: item.type === 'frame' ? 1 : 2,
                    }}>
                    <window.NodeErrorBoundary>
                      <window.ItemRenderer item={item} lang={lang} editing={false} callbacks={callbacks} tema={theme}
                        lienzos={item.type === 'board' ? canvases[item.canvasId] : (item.type === 'progreso' ? canvases : undefined)}/>
                    </window.NodeErrorBoundary>
                  </div>
                );
              })}
            </div>
          </div>
        )}
        {!lienzo && <div className="panel-vista-vacio">{window.t('Este tablero ya no existe.', 'This board no longer exists.')}</div>}
      </div>
    </div>
  );
}
window.PanelVista = PanelVista;
