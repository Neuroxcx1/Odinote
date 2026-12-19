// =====================================================
// Oddinote — split screen: up to four boards at once.
//
// Requested on 28/11. Only ONE panel is the real canvas (the one that is edited, with
// its shortcuts, its bar and its undo); the others are this view: live
// (they show the same data, so what you change in the active one shows up in
// them instantly), with their own camera to move and zoom, and with a
// double click to enter a board. A click on a panel makes it the active one.
//
// Why not four real canvases: the canvas listens to the keyboard, paste
// and drop across the whole window (58 places) and stores its camera inside
// each board. Four at once would step on each other: one Ctrl+Z would undo in all and two
// panels on the same board would fight over the camera.
//
// This view writes NOTHING to the data: the camera is its own and is lost when
// the panel closes, on purpose.
// =====================================================

// The layouts, with the grid area name for each panel.
// The order of the areas is the order of the panels (a, b, c, d).
const DISPOSICIONES_DIVISION = {
  '1': { paneles: 1, zonas: '"a"', columnas: '1fr', filas: '1fr' },
  '2v': { paneles: 2, zonas: '"a b"', columnas: '1fr 1fr', filas: '1fr' },
  '2h': { paneles: 2, zonas: '"a" "b"', columnas: '1fr', filas: '1fr 1fr' },
  '3': { paneles: 3, zonas: '"a b" "a c"', columnas: '1fr 1fr', filas: '1fr 1fr' },
  '4': { paneles: 4, zonas: '"a b" "c d"', columnas: '1fr 1fr', filas: '1fr 1fr' },
};
const ZONAS_DIVISION = ['a', 'b', 'c', 'd'];
// The layout that fits a number of panels, respecting the chosen one
// if it still works (two panels can go side by side or one above the other).
function disposicionPara(n, actual) {
  if (n <= 1) return '1';
  if (n === 2) return actual === '2h' ? '2h' : '2v';
  if (n === 3) return '3';
  return '4';
}
window.DISPOSICIONES_DIVISION = DISPOSICIONES_DIVISION;
window.ZONAS_DIVISION = ZONAS_DIVISION;
window.disposicionPara = disposicionPara;

// The drawing of each layout for the menu: little squares, as in Windows.
function MiniDisposicion({ disp }) {
  const d = DISPOSICIONES_DIVISION[disp];
  return (
    <span className="division-mini" style={{ gridTemplateAreas: d.zonas, gridTemplateColumns: d.columnas, gridTemplateRows: d.filas }}>
      {ZONAS_DIVISION.slice(0, d.paneles).map(z => <i key={z} style={{ gridArea: z }}/>)}
    </span>
  );
}
window.MiniDisposicion = MiniDisposicion;

// A board that is shown but not edited here.
// camaraInicial: what was visible in this spot when it was the active panel, in
// coordinates of the whole PANEL ({ cid, x, y, s }). That way, when it stops being edited,
// it keeps looking the same and doesn't jump.
function PanelVista({ canvases, trail, lang, theme, numero, onActivar, onTrail, onCerrar, camaraInicial }) {
  const cuerpoRef = React.useRef(null);
  const [tam, setTam] = React.useState({ w: 0, h: 0 });
  // This panel's camera, per board: when you enter and come back it is recovered.
  const camarasRef = React.useRef({});
  const [cam, setCam] = React.useState(null);
  const gestoRef = React.useRef(null);
  // The click that activates the panel waits a little: if the second click of a
  // double click arrives, it is canceled (the double click enters the board).
  const esperaClicRef = React.useRef(null);
  React.useEffect(() => () => clearTimeout(esperaClicRef.current), []);

  // The path is only valid while each board still exists inside the previous
  // one (someone may have deleted one from the active panel).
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

  // Size and camera BEFORE painting: otherwise the panel came out empty for one frame
  // when it stopped being edited and then appeared all at once (a jump).
  React.useLayoutEffect(() => {
    const el = cuerpoRef.current;
    if (!el || !window.ResizeObserver) return;
    const ro = new ResizeObserver(() => setTam({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setTam({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  // When switching boards (or opening the panel): its previous camera or, if there
  // is none, all the content in view.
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

  // The wheel zooms in and out toward the pointer, as on the canvas. With
  // passive:false so the page doesn't scroll.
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

  // The node under a point on the screen (for the double click), without relying
  // on the DOM: the nodes' content receives no events here.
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
      // A board wins over whatever surrounds it (a frame around it).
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
      // A click without dragging makes this panel the active one, unless it is the
      // first of a double click (onDoubleClick decides that, and it comes later).
      gestoRef.current = null;
      if (g && !g.movido) {
        clearTimeout(esperaClicRef.current);
        esperaClicRef.current = setTimeout(activa, 260);
      }
    };
    window.addEventListener('pointermove', mueve);
    window.addEventListener('pointerup', suelta);
  };
  // What is visible now, so the real canvas shows it the same.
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
  // Stable: if it changed with every edit, all the nodes in the panel would be
  // repainted on every key pressed in the active panel.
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
                // The same font scale the canvas sets (Canvas.jsx).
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
