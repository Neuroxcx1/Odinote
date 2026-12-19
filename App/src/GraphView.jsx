// =====================================================
// Odinote — connections view
//
// It draws the project's network at full screen: each node is a body with
// a halo and each relation a line. Size and glow grow with the number
// of connections, so the nodes everything hangs from are visible at a glance.
//
// The simulation runs LIVE (it isn't computed once and done): the network opens shrunk
// and unfolds on its own, which is what makes a graph readable — you see how
// the groups separate. You can zoom with the wheel and drag to move around.
//
// It isn't just decorative: pressing a body goes to that node.
//
// What connects to what lives in src/graph.js, tested separately with Node.
// =====================================================

// One color per nesting layer, from the most superficial to the most buried.
//
// The order is not the rainbow's on purpose. Laid out on a scale, the amber and the
// yellow of layers 1 and 2 ended up almost the same on the dark background and you
// couldn't tell one from the other. What matters here isn't that the scale is pretty
// but that two CONSECUTIVE layers don't look alike, so purple moves up to
// position 2 and yellow drops to the end. From the seventh they repeat: at that
// depth nobody is counting anymore.
const CAPAS = ['#FF6B5E', '#F5A65B', '#B49BEA', '#8FD17A', '#4FC7C0', '#6FA8F5', '#EFD05C'];
const NOMBRES_CAPA = (d) => (d === 0 ? window.t('raíz', 'root') : window.t('capa ' + d, 'layer ' + d));

function GraphView({ open, onClose, projects, canvases, projectId, lang, onGoTo }) {
  const [hover, setHover] = React.useState(null);
  const [, forceRedraw] = React.useState(0);
  const [cam, setCam] = React.useState({ x: 0, y: 0, k: 1 });

  const boxRef = React.useRef(null);
  const posRef = React.useRef([]);
  const rafRef = React.useRef(null);
  const dragRef = React.useRef(null);      // canvas drag (panning)
  const nodeDragRef = React.useRef(null);  // drag of a specific node
  const pointerRef = React.useRef(null);   // where the mouse is, in graph coords
  const hoverRef = React.useRef(null);     // highlighted node (read by the loop without a re-render)
  const camRef = React.useRef({ x: 0, y: 0, k: 1 });
  const sizeRef = React.useRef({ w: 1200, h: 800 });

  camRef.current = cam;
  hoverRef.current = hover;

  // Screen → graph coordinates (undoing the zoom and the offset)
  const aGrafo = (clientX, clientY) => {
    const box = boxRef.current;
    if (!box) return { x: 0, y: 0 };
    const r = box.getBoundingClientRect();
    const c = camRef.current;
    return { x: (clientX - r.left - c.x) / c.k, y: (clientY - r.top - c.y) / c.k };
  };

  const grafo = React.useMemo(() => {
    if (!open || !window.OdiGraph) return { nodes: [], edges: [] };
    return window.OdiGraph.buildGraph({ projects, canvases, projectId, lang });
  }, [open, projects, canvases, projectId, lang]);

  // ── Why the graph is read from a ref and not from the variable ──
  //
  // This is where the bug was that left the view unusable in a large project.
  //
  // `grafo` is recomputed every time `projects` or `canvases` are a NEW
  // object, even if they hold exactly the same inside. And that happens all the time without
  // the user touching anything: on save, on sync, when recounting each project's
  // nodes. Since the simulation depended on that object, React
  // turned it off and mounted it again: the balls went back to the little pile in the center
  // and the unfolding started again from zero. With the application saving
  // on its own every few seconds, that is a loop: the network explodes, has no time to
  // settle, and explodes again. You can't even look at it, let alone click anything.
  //
  // Now the loop reads the graph from a ref, so it always works with
  // the latest one without having to restart, and the unfolding is launched only
  // when the view opens. Verified with the test in test-grafo.js.
  const grafoRef = React.useRef(grafo);
  grafoRef.current = grafo;

  // The signature says WHICH nodes exist, not which object they come in. As long as it doesn't change,
  // there is nothing to reposition: a save doesn't move a single ball.
  const firma = React.useMemo(() => grafo.nodes.map(n => n.id).join('|'), [grafo]);
  const firmaRef = React.useRef(firma);
  firmaRef.current = firma;
  const firmaPuestaRef = React.useRef(null);

  // Animated simulation. It starts on open and is left to run for a few seconds: the
  // user sees the network unfold instead of appearing already settled.
  React.useEffect(() => {
    if (!open) return;
    const box = boxRef.current;
    const W = (box && box.clientWidth) || 1200;
    const H = (box && box.clientHeight) || 800;
    sizeRef.current = { w: W, h: H };
    setCam({ x: 0, y: 0, k: 1 });

    // Places those that are missing and removes those that are gone, KEEPING where
    // each of the remaining ones is. If you add a node with the graph open, it
    // appears on its own and the rest stay where you left them.
    const acomoda = () => {
      posRef.current = window.OdiGraph.acomoda({
        nodes: grafoRef.current.nodes, pos: posRef.current, width: W, height: H,
      });
      firmaPuestaRef.current = firmaRef.current;
    };

    posRef.current = [];
    acomoda();

    let paso = 0;
    const DESPLIEGUE = 420;
    // The loop does NOT stop while the view is open: this way the graph
    // responds to the mouse and to drags at all times. After the initial
    // unfolding it stays at low energy, still but alive.
    const tick = () => {
      // Have the nodes really changed? Whatever is needed is adjusted, without
      // throwing away what was already placed.
      if (firmaPuestaRef.current !== firmaRef.current) acomoda();

      const g = grafoRef.current;
      const pos = posRef.current;
      for (const p of pos) { p._x0 = p.x; p._y0 = p.y; }

      const veces = paso < DESPLIEGUE ? 3 : 1;
      for (let k = 0; k < veces; k++) {
        window.OdiGraph.step({
          nodes: g.nodes, edges: g.edges, pos,
          width: W, height: H,
          progress: Math.min(1, paso / DESPLIEGUE),
          // Once unfolded, the network stays nearly still so it can be aimed at;
          // it is only revived while dragging a node, which is when its
          // neighbors have to rearrange in view.
          energy: paso < DESPLIEGUE ? undefined : (nodeDragRef.current ? 0.45 : 0.05),
          // The highlighted node is excluded from the push: it is the one you are
          // aiming at, and if it moves away there is no way to click it. And while
          // dragging one, the cursor pushes nobody.
          pointer: nodeDragRef.current ? null : (pointerRef.current
            ? { ...pointerRef.current, exclude: hoverRef.current }
            : null),
        });
        if (paso < DESPLIEGUE) paso++;
      }

      // ── Repaint only if something visible has moved ──
      //
      // Once the network has settled it keeps trembling below a tenth
      // of a pixel, and still the hundreds of balls were repainted sixty times per
      // second, forever: the laptop's fan bore witness. With this, a network
      // at rest costs nothing and the rest of the application can breathe.
      //
      // Highlighting a node or moving the camera repaint on their own (they are state
      // changes), so no reaction to the mouse is lost.
      let meneo = 0;
      for (const p of pos) {
        const d = Math.abs(p.x - p._x0) + Math.abs(p.y - p._y0);
        if (d > meneo) meneo = d;
      }
      if (meneo > 0.15 || nodeDragRef.current || dragRef.current) forceRedraw(v => v + 1);

      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => { if (rafRef.current) cancelAnimationFrame(rafRef.current); };
  }, [open]);

  React.useEffect(() => {
    if (!open) return;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  // ── Everything that is a hook goes ABOVE the return below ──
  //
  // React requires the same hooks to be called, in the same order, on every
  // render. If one slips in after the "return null" further down, it is not called
  // while the view is closed, and when it opens React finds more hooks than it
  // had before: it blows up with error 310 and takes the whole application down,
  // not just the graph. This really happened when the neighbor computation was
  // added here. A check in scripts/test-graph.js guards against it.
  // ── Neighbors, computed once and not once per ball ──
  //
  // This is what made the view stall RIGHT when hovering the mouse over it.
  // Before, with a node highlighted, each ball walked the whole list of
  // connections to find out whether it had to dim: with 500 nodes and 500
  // connections that is a quarter of a million comparisons per frame, sixty
  // times per second.
  //
  // Measured on a 500-node graph: 1.77 ms per frame before, 0.03 ms now.
  const vecinosDelSenalado = React.useMemo(() => {
    if (!hover) return null;
    const s = new Set();
    for (const e of grafo.edges) {
      if (e.from === hover) s.add(e.to);
      else if (e.to === hover) s.add(e.from);
    }
    return s;
  }, [hover, grafo]);

  const conectado = (id) => !hover || hover === id || vecinosDelSenalado.has(id);

  if (!open) return null;

  const pos = posRef.current;
  const porId = new Map(pos.map(p => [p.id, p]));
  const nodoPorId = new Map(grafo.nodes.map(n => [n.id, n]));
  const radio = (n) => 4.5 + Math.min(13, Math.sqrt(n.degree) * 3.4) + (n.isBoard ? 2 : 0);

  // One color per nesting layer. The scale goes from warm to cool as you go
  // down: what is on top has weight and catches the eye, what is buried recedes.
  // Before, everything was lavender except boards in red, and you couldn't tell
  // which level each ball belonged to.
  const color = (n) => CAPAS[(n.depth || 0) % CAPAS.length];
  // Which layers actually exist in this project, so we don't draw a legend with
  // seven colors when only two are used.
  const capasUsadas = Array.from(new Set(grafo.nodes.map(n => n.depth || 0))).sort((a, b) => a - b);


  // ── Why the glow changes technique in large graphs ──
  //
  // The glow is an SVG blur filter, and the browser paints it on a separate
  // canvas FOR EACH ball on EVERY frame. With twenty nodes you don't even notice;
  // with five hundred it is the only thing left to explain why the view stutters,
  // because everything else is measured and turns out cheap (physics, 2.2 ms; and
  // rebuilding the 500 nodes in React, 2.8 ms).
  //
  // Past that size the filter is swapped for a large, faint circle behind each
  // ball: it looks very similar —at that size the difference isn't noticeable—
  // and it costs the browser the same as painting one more ball.
  const BRILLO_HASTA = 150;
  const brilloDeVerdad = grafo.nodes.length <= BRILLO_HASTA;
  const conexionesDe = (id) => grafo.edges.filter(e => e.from === id || e.to === id).length;

  // ── Zoom with the wheel, keeping the point being looked at under the cursor ──
  const onWheel = (e) => {
    e.preventDefault();
    const box = boxRef.current.getBoundingClientRect();
    const mx = e.clientX - box.left, my = e.clientY - box.top;
    setCam(c => {
      const k = Math.min(4, Math.max(0.25, c.k * (1 - e.deltaY * 0.0016)));
      return { k, x: mx - (mx - c.x) * (k / c.k), y: my - (my - c.y) * (k / c.k) };
    });
  };

  const onDown = (e) => {
    const gnode = e.target.closest && e.target.closest('.odi-gnode');
    if (gnode) {
      // Grab a node: it is anchored to the cursor and the network stretches behind it.
      const id = gnode.getAttribute('data-node-id');
      const p = posRef.current.find(q => q.id === id);
      if (p) {
        nodeDragRef.current = { id, movido: false, x0: e.clientX, y0: e.clientY };
        const g = aGrafo(e.clientX, e.clientY);
        p.fx = g.x; p.fy = g.y;
      }
      return;
    }
    dragRef.current = { x: e.clientX, y: e.clientY, cam: { ...camRef.current } };
  };

  const onMove = (e) => {
    pointerRef.current = aGrafo(e.clientX, e.clientY);

    const nd = nodeDragRef.current;
    if (nd) {
      if (Math.abs(e.clientX - nd.x0) > 3 || Math.abs(e.clientY - nd.y0) > 3) nd.movido = true;
      const p = posRef.current.find(q => q.id === nd.id);
      if (p) { const g = aGrafo(e.clientX, e.clientY); p.fx = g.x; p.fy = g.y; }
      return;
    }
    if (!dragRef.current) return;
    const d = dragRef.current;
    setCam({ k: d.cam.k, x: d.cam.x + (e.clientX - d.x), y: d.cam.y + (e.clientY - d.y) });
  };

  const onUp = () => {
    const nd = nodeDragRef.current;
    if (nd) {
      // The anchor is released: the node obeys the physics again and its neighbors
      // rearrange it, instead of staying pinned where you left it.
      const p = posRef.current.find(q => q.id === nd.id);
      if (p) { p.fx = null; p.fy = null; }
      nodeDragRef.current = null;
      // If it was dragged, it wasn't a click: it must not navigate.
      if (nd.movido) { dragRef.current = null; return; }
      const nodo = grafo.nodes.find(n => n.id === nd.id);
      // navId: a card inside a column doesn't exist on its own in the
      // canvas, so we jump to the column that contains it.
      if (nodo) { onGoTo(Object.assign({}, nodo, { id: nodo.navId || nodo.id })); onClose(); return; }
    }
    dragRef.current = null;
  };

  const onLeave = () => { pointerRef.current = null; onUp(); };

  const info = hover && nodoPorId.get(hover);

  return (
    <div className="odi-graph-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="odi-graph" onMouseDown={(e) => e.stopPropagation()}>
        <div className="odi-graph-head">
          <span className="material-symbols-rounded">hub</span>
          <strong>{window.t('Conexiones', 'Connections')}</strong>
          <span className="odi-graph-count">
            {grafo.nodes.length} {window.t('nodos', 'nodes')} · {grafo.edges.length} {window.t('relaciones', 'links')}
          </span>
          <span className="odi-graph-legend">
            <i className="odi-legend-nest"/> {window.t('anidamiento', 'nesting')}
            <i className="odi-legend-link"/> {window.t('enlace', 'link')}
            {capasUsadas.length > 1 && (
              <span className="odi-legend-capas" title={window.t('Color por capa de anidamiento', 'Colour by nesting layer')}>
                {capasUsadas.map(d => (
                  <span key={d} className="odi-legend-capa">
                    <b style={{ background: CAPAS[d % CAPAS.length] }}/>
                    {NOMBRES_CAPA(d)}
                  </span>
                ))}
              </span>
            )}
            <span className="odi-legend-capa" title={window.t('Un tablero: contiene un lienzo entero', 'A board: it holds a whole canvas')}>
              <b className="odi-legend-board"/> {window.t('tablero', 'board')}
            </span>
          </span>
          <button className="odi-graph-zoom" onClick={() => setCam({ x: 0, y: 0, k: 1 })} title={window.t('Centrar', 'Reset view')}>
            <span className="material-symbols-rounded">recenter</span>
          </button>
          <button className="odi-graph-close" onClick={onClose} title={window.t('Cerrar', 'Close')}>
            <span className="material-symbols-rounded">close</span>
          </button>
        </div>

        <div
          className="odi-graph-canvas"
          ref={boxRef}
          onWheel={onWheel}
          onMouseDown={onDown}
          onMouseMove={onMove}
          onMouseUp={onUp}
          onMouseLeave={onLeave}
        >
          {grafo.nodes.length === 0 ? (
            <div className="odi-graph-empty">
              {window.t('Este proyecto todavía no tiene nodos que mostrar.', 'This project has no nodes to show yet.')}
            </div>
          ) : (
            <svg width="100%" height="100%">
              <defs>
                {/* The halo: the shape itself, blurred and overlaid */}
                <filter id="odi-glow" x="-120%" y="-120%" width="340%" height="340%">
                  <feGaussianBlur stdDeviation="7" result="b"/>
                  <feMerge>
                    <feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/>
                  </feMerge>
                </filter>
                <radialGradient id="odi-bg-glow">
                  <stop offset="0%" stopColor="#2A2740" stopOpacity="0.85"/>
                  <stop offset="100%" stopColor="#14121F" stopOpacity="0"/>
                </radialGradient>
              </defs>

              <rect width="100%" height="100%" fill="url(#odi-bg-glow)"/>

              <g transform={`translate(${cam.x},${cam.y}) scale(${cam.k})`}>
                <g>
                  {grafo.edges.map((e, i) => {
                    const a = porId.get(e.from), b = porId.get(e.to);
                    if (!a || !b) return null;
                    const vivo = !hover || e.from === hover || e.to === hover;
                    return (
                      <line
                        key={i}
                        x1={a.x} y1={a.y} x2={b.x} y2={b.y}
                        className={`odi-edge ${e.kind === 'link' ? 'is-link' : 'is-nest'}`}
                        opacity={vivo ? (e.kind === 'link' ? 0.85 : 0.4) : 0.05}
                      />
                    );
                  })}
                </g>
                <g>
                  {grafo.nodes.map(n => {
                    const p = porId.get(n.id);
                    if (!p) return null;
                    const vivo = conectado(n.id);
                    const r = radio(n);
                    return (
                      <g
                        key={n.id}
                        className="odi-gnode"
                        data-node-id={n.id}
                        opacity={vivo ? 1 : 0.12}
                        onMouseOver={() => setHover(n.id)}
                        onMouseOut={() => setHover(null)}
                      >
                        {/* Generous, invisible grab area: hitting a
                            5px circle with the mouse is awkward. */}
                        <circle cx={p.x} cy={p.y} r={r + 9} fill="transparent"/>
                        {/* The glow for large graphs: a faint circle instead
                            of the blur filter (see brilloDeVerdad). */}
                        {!brilloDeVerdad && (
                          <circle
                            cx={p.x} cy={p.y} r={r * 2.1}
                            className="odi-ghalo"
                            style={{ fill: color(n) }}
                          />
                        )}
                        <circle
                          cx={p.x} cy={p.y} r={hover === n.id ? r * 1.35 : r}
                          className={`odi-gcircle ${n.isBoard ? 'is-board' : ''} ${hover === n.id ? 'is-hover' : ''}`}
                          /* Inline style, NOT the fill attribute: any
                             stylesheet rule beats a presentation
                             attribute, so the layer color was being eaten
                             by the `fill` of .odi-gcircle and everything came out purple. */
                          style={{ fill: color(n) }}
                          filter={brilloDeVerdad ? 'url(#odi-glow)' : undefined}
                        />
                        {/* A board opens a whole other canvas, so it still
                            has to stand out from a note in the same
                            layer: it is marked with a ring, not with another
                            color, so it doesn't clash with the layer color. */}
                        {n.isBoard && (
                          <circle
                            cx={p.x} cy={p.y} r={(hover === n.id ? r * 1.35 : r) + 3.5}
                            className="odi-gring"
                          />
                        )}
                        {(hover === n.id || n.degree >= 4 || n.isBoard) && (
                          <text
                            x={p.x} y={p.y - r - 7}
                            className="odi-glabel"
                            textAnchor="middle"
                            style={{ fontSize: `${Math.max(8, 11 / cam.k)}px` }}
                          >
                            {n.label.slice(0, 26)}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </g>
              </g>
            </svg>
          )}
        </div>

        <div className="odi-graph-foot">
          {info ? (
            <>
              <strong>{info.label}</strong>
              <span className="odi-legend-capa">
                <b style={{ background: color(info) }}/> {NOMBRES_CAPA(info.depth || 0)}
              </span>
              <span className="odi-graph-path">{info.path.join(' / ')}</span>
              <span className="odi-graph-deg">
                {conexionesDe(hover)} {window.t('conexiones', 'connections')}
              </span>
            </>
          ) : (
            <span className="odi-graph-hint">
              {window.t(
                'Rueda para acercar · arrastra el fondo para moverte · arrastra un nodo para colocarlo · púlsalo para ir hasta él',
                'Wheel to zoom · drag the background to move · drag a node to reposition it · click to jump to it'
              )}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

window.GraphView = GraphView;
