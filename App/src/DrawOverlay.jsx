// =====================================================
// Odinote — freehand drawing layer
//
// It turns on when a drawing node enters edit mode: it covers the canvas
// with a light veil and captures the pointer. While drawing NONE of this goes
// through React state: the stroke in progress is painted on a normal <canvas> and
// only when the finger lifts does it become a saved stroke. A pointermove
// fires up to 120 times per second, and every canvas state change
// dumps the whole project to JSON for the history — putting every point in there
// would make the application unusable.
//
// The geometry (thickness by pressure or speed, simplification, tracing and
// eraser hit-testing) lives in src/draw.js, which is tested from Node.
// =====================================================

function DrawOverlay({
  strokes, tool, color, width, pressureMode, estabilizador,
  scale, pan, bounds, theme,
  selectedStrokeId,
  onCommitStroke, onEraseStroke, onEraseArea, onMoveStroke, onSelectStroke,
}) {
  const D = window.OdiDraw;
  const layerRef = React.useRef(null);
  const liveRef = React.useRef(null);
  // Stroke in progress and drag in progress: in refs, not in state, so that moving
  // the pointer doesn't repaint the React tree.
  const drawingRef = React.useRef(null);
  const dragRef = React.useRef(null);
  const pointersRef = React.useRef(new Set());
  // With a stylus (Apple Pencil, Samsung's or Wacom's) fingers no longer
  // draw: a palm resting on the iPad arrived as a second finger, the layer
  // took it for a pinch and threw the stroke away (GitHub discussion 14, "drawing
  // doesn't register Apple Pencil"). Not tested on a real iPad.
  const lapizVistoRef = React.useRef(false);

  // The pen that is down right now (its pointerId) and the last one that ended,
  // with when: a stray event of a finished stroke must not open another one.
  const lapizRef = React.useRef(null);
  const lapizFinRef = React.useRef({ id: null, t: 0 });
  // A press that began outside the layer (on the bar) doesn't draw on entering.
  const fueraRef = React.useRef(null);
  // Where a Pencil touch landed with no pointer event for it.
  const inicioToqueRef = React.useRef(null);
  // The current handlers, for the native listeners below (added only once).
  const manejaRef = React.useRef({});

  // ── The Apple Pencil on iPad (discussion 14) ──
  // touch-action: none is not enough there: unless the page cancels the touch
  // events the Pencil also produces, Safari may keep the stroke for its own
  // gestures (Scribble handwriting, the magnifier, double tap). Native
  // listeners because React registers touch ones as passive.
  // And a Pencil touch must not reach the canvas: with the palm resting it
  // counted as a two-finger pinch and zoomed the board in the middle of the
  // stroke. Two real fingers (no stylus among them) still zoom.
  //
  // The touch events are also the spare wheel: Safari sometimes cancels the
  // Pencil's pointer, or never sends its pointerdown, while the touches keep
  // coming. If no pen pointer is alive, the stroke is drawn from them.
  React.useEffect(() => {
    const el = layerRef.current;
    if (!el) return;
    const esLapiz = (t) => t.touchType === 'stylus';
    const busca = (l) => Array.prototype.find.call(l || [], esLapiz);
    const comoPuntero = (e, t) => ({
      pointerId: 'touch-' + t.identifier, pointerType: 'pen', button: 0, buttons: 1, isPrimary: true,
      clientX: t.clientX, clientY: t.clientY, pressure: t.force, timeStamp: e.timeStamp,
      type: e.type, preventDefault() {}, nativeEvent: {},
    });
    const toque = (e) => {
      const t = busca(e.changedTouches);
      const hay = t || busca(e.touches);
      const acaba = e.type === 'touchend' || e.type === 'touchcancel';
      // A finger's touchend goes on as always; the Pencil's is cancelled so
      // two quick strokes are not a double tap.
      if (e.cancelable && (hay || !acaba)) e.preventDefault();
      if (hay) e.stopPropagation();
      if (!t) return;
      if (window.odiDiagLapiz) window.odiDiagLapiz(e.type);
      const p = comoPuntero(e, t);
      const m = manejaRef.current;
      if (e.type === 'touchstart') {
        inicioToqueRef.current = lapizRef.current == null ? p : null;
      } else if (acaba) {
        const solo = inicioToqueRef.current;
        inicioToqueRef.current = null;
        // Landed and lifted without moving, and no pointer event: a dot.
        if (solo && e.type === 'touchend' && lapizRef.current == null) m.empieza(solo);
        if (lapizRef.current === p.pointerId) m.termina(p);
      } else if (lapizRef.current === p.pointerId) {
        m.mueve(p);
      } else if (e.type === 'touchmove' && lapizRef.current == null && m.puedeReanudar(null)) {
        const desde = inicioToqueRef.current;
        m.empieza(desde || p);
        if (desde) m.mueve(p);
      }
    };
    const TIPOS = ['touchstart', 'touchmove', 'touchend', 'touchcancel'];
    TIPOS.forEach(n => el.addEventListener(n, toque, { passive: false }));
    const abajo = (e) => { fueraRef.current = el.contains(e.target) ? null : e.pointerId; };
    window.addEventListener('pointerdown', abajo, true);
    return () => {
      TIPOS.forEach(n => el.removeEventListener(n, toque));
      window.removeEventListener('pointerdown', abajo, true);
    };
  }, []);

  const strokesRef = React.useRef(strokes);
  strokesRef.current = strokes;
  const viewRef = React.useRef({ scale, pan });
  viewRef.current = { scale, pan };
  const toolRef = React.useRef({ tool, color, width, pressureMode, estabilizador });
  toolRef.current = { tool, color, width, pressureMode, estabilizador };
  // The rope length in canvas coordinates (see cuerda in draw.js).
  const radioCuerda = () => ((D.CUERDA_PX || [0])[toolRef.current.estabilizador || 0] || 0) / viewRef.current.scale;

  // ── Coordinates ──
  // Everything is saved in canvas coordinates; the screen is just the view.
  const toCanvas = (e) => {
    const rect = layerRef.current.getBoundingClientRect();
    const { scale: s, pan: p } = viewRef.current;
    return {
      x: (e.clientX - rect.left - p.x) / s,
      y: (e.clientY - rect.top - p.y) / s,
    };
  };

  // ── Canvas for the stroke in progress ──
  const sizeLive = () => {
    const cv = liveRef.current;
    const layer = layerRef.current;
    if (!cv || !layer) return;
    const dpr = window.devicePixelRatio || 1;
    const w = layer.clientWidth;
    const h = layer.clientHeight;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      cv.style.width = w + 'px';
      cv.style.height = h + 'px';
    }
  };

  React.useEffect(() => {
    sizeLive();
    const onResize = () => sizeLive();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const clearLive = () => {
    const cv = liveRef.current;
    if (!cv) return;
    const ctx = cv.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
  };

  // Repaints the whole stroke in progress. It is a few hundred segments: more than
  // fast enough, and it avoids having to track what has already been painted.
  const paintLive = () => {
    const cur = drawingRef.current;
    const cv = liveRef.current;
    if (!cv) return;
    const ctx = cv.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cv.width / dpr, cv.height / dpr);
    if (!cur || cur.pts.length === 0) return;

    const { scale: s, pan: p } = viewRef.current;
    const sx = (pt) => pt[0] * s + p.x;
    const sy = (pt) => pt[1] * s + p.y;

    // With the stabilizer on, the rope is visible: the ring is how far
    // the mouse can move without the line moving, and the line, what it pulls on.
    const rc = radioCuerda();
    if (rc > 0 && cur.cursor && cur.pluma) {
      ctx.save();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(26,26,26,0.45)';
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.arc(cur.cursor.x * s + p.x, cur.cursor.y * s + p.y, rc * s, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(cur.pluma.x * s + p.x, cur.pluma.y * s + p.y);
      ctx.lineTo(cur.cursor.x * s + p.x, cur.cursor.y * s + p.y);
      ctx.stroke();
      ctx.restore();
      ctx.strokeStyle = cur.color;
      ctx.fillStyle = cur.color;
    }

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = cur.color;
    ctx.fillStyle = cur.color;

    if (cur.pts.length === 1) {
      const r = (cur.width * (cur.pts[0][2] || 1) * s) / 2;
      ctx.beginPath();
      ctx.arc(sx(cur.pts[0]), sy(cur.pts[0]), Math.max(0.5, r), 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    // Segment by segment, so the thickness can change along the way.
    for (let i = 0; i < cur.pts.length - 1; i++) {
      const a = cur.pts[i];
      const b = cur.pts[i + 1];
      ctx.beginPath();
      ctx.lineWidth = Math.max(0.5, cur.width * ((a[2] + b[2]) / 2) * s);
      ctx.moveTo(sx(a), sy(a));
      ctx.lineTo(sx(b), sy(b));
      ctx.stroke();
    }
  };

  // ── The eraser ──
  // Its size comes from the chosen thickness (so it changes with the same button), with
  // a minimum on screen so that zooming out doesn't leave it as a dot.
  const radioGoma = () => Math.max(8 / viewRef.current.scale, (toolRef.current.width || 4) * 2.5);

  // The eraser's circle follows the pointer: without seeing it you can't tell what is about to be
  // erased. It is painted on the same canvas as the stroke in progress.
  const paintRing = (e) => {
    const cv = liveRef.current;
    const layer = layerRef.current;
    if (!cv || !layer) return;
    sizeLive();
    const ctx = cv.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cv.width / dpr, cv.height / dpr);
    if (!e) return;
    const rect = layer.getBoundingClientRect();
    const r = radioGoma() * viewRef.current.scale;
    ctx.beginPath();
    ctx.arc(e.clientX - rect.left, e.clientY - rect.top, r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(26,26,26,0.75)';
    ctx.stroke();
  };

  // Between two mouse movements the hand may have traveled far: what lies in between
  // is erased too, every half radius, or islands would be left
  // unerased on a fast pass.
  const pasoDeGoma = (a, b, r) => {
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    const n = Math.max(1, Math.ceil(d / (r / 2)));
    const out = [];
    for (let k = 1; k <= n; k++) out.push({ x: a.x + (b.x - a.x) * k / n, y: a.y + (b.y - a.y) * k / n });
    return out;
  };

  // ── Puntero ──
  const addSample = (e, isLast) => {
    const cur = drawingRef.current;
    if (!cur) return;
    const raw = toCanvas(e);
    const sample = { x: raw.x, y: raw.y, t: e.timeStamp, pressure: e.pressure };
    // Thickness is measured on the real pointer (the hand's true
    // speed), but the line is drawn on the stabilized point.
    const f = D.factorFor(cur.mode, sample, cur.lastSample, cur.lastFactor);
    // With the stabilizer, first the rope (the tremor inside the radius
    // doesn't get through) and then the usual smoothing.
    const rc = radioCuerda();
    cur.cursor = raw;
    cur.pluma = rc > 0 ? D.cuerda(cur.pluma, raw, rc) : raw;
    cur.smooth = D.stabilize(cur.smooth, cur.pluma);
    // When the finger lifts the stroke ends where the real pointer is: the
    // stabilizer lags a bit behind and otherwise the line would end short.
    // With the rope on, it ends at the tied tip: jumping to the pointer
    // would draw a straight stretch as long as the rope.
    const p = isLast ? (rc > 0 ? cur.pluma : raw) : cur.smooth;
    // Points too close together add no shape, only bytes.
    const last = cur.pts[cur.pts.length - 1];
    if (!isLast && last && Math.hypot(p.x - last[0], p.y - last[1]) * viewRef.current.scale < 1) {
      cur.lastSample = sample;
      return;
    }
    cur.pts.push([p.x, p.y, f]);
    cur.lastSample = sample;
    cur.lastFactor = f;
  };

  // Can a stroke be opened from a move, with no "down" seen? Not in the first
  // moment after one ended: Safari may send a last stray move.
  const puedeReanudar = (id) => {
    const f = lapizFinRef.current;
    return performance.now() - f.t > 60 || (id != null && f.id !== id);
  };

  // Closes the gesture in progress keeping what was done: the stroke is saved
  // and a moved or erased stretch gets its undo entry.
  const cierraGesto = (e) => {
    const drag = dragRef.current;
    const cur = drawingRef.current;
    dragRef.current = null;
    drawingRef.current = null;
    if (drag) {
      // The movement has been applied live; here it is only closed off so that
      // there is ONE undo entry, not one per pixel.
      if (drag.kind === 'move' && drag.moved) onMoveStroke(drag.id, 0, 0, true);
      if (drag.kind === 'erase' && onEraseArea) onEraseArea(null, 0, 'fin');
      return;
    }
    if (cur && cur.pts.length && e) {
      drawingRef.current = cur;
      addSample(e, true);
      drawingRef.current = null;
    } else if (cur && cur.pts.length && cur.cursor && !(radioCuerda() > 0)) {
      // No final event: it ends at the last known position, or the smoothing
      // lag would leave the line short.
      cur.pts.push([cur.cursor.x, cur.cursor.y, cur.lastFactor]);
    }
    clearLive();
    if (!cur) return;
    const finished = D.finishStroke({ id: cur.id, color: cur.color, width: cur.width, pts: cur.pts });
    if (finished) {
      if (window.odiDiagLapiz) window.odiDiagLapiz('saved');
      onCommitStroke(finished);
    }
  };

  const sueltaLapiz = (id) => {
    if (lapizRef.current !== id) return;
    lapizRef.current = null;
    lapizFinRef.current = { id, t: performance.now() };
  };

  const onPointerDown = (e) => {
    // On a move `button` is -1: a stroke resumed halfway comes with one.
    if (e.type !== 'pointermove' && e.button != null && e.button !== 0) return;
    if (e.pointerType === 'pen') {
      inicioToqueRef.current = null;
      // The previous stroke never got its "up" (Safari loses some when
      // writing fast): it is saved, not overwritten by this one.
      if (lapizRef.current != null) cierraGesto(null);
      lapizVistoRef.current = true;
      lapizRef.current = e.pointerId;
      // A palm that arrived before the stylus doesn't count.
      pointersRef.current.clear();
      drawingRef.current = null;
      dragRef.current = null;
    } else if (e.pointerType === 'touch' && lapizVistoRef.current) {
      return;
    } else if (e.isPrimary) {
      // The first finger down: any other one still noted lost its "up", and
      // would turn every stroke from here on into a pinch.
      pointersRef.current.clear();
    }
    pointersRef.current.add(e.pointerId);
    // While painting, the drawing bar moves aside (styles.css, .pintando;
    // phone only, where it covers half the screen).
    document.documentElement.classList.add('pintando');
    // Two fingers = pinch to zoom, which Canvas handles. Whatever
    // had started to be drawn is discarded.
    if (pointersRef.current.size > 1) {
      drawingRef.current = null;
      dragRef.current = null;
      clearLive();
      return;
    }
    // Capturing the pointer keeps the stroke alive even if the hand leaves the
    // window. If the browser can't, drawing continues anyway.
    try { layerRef.current.setPointerCapture(e.pointerId); } catch (err) {}
    e.preventDefault();

    const t = toolRef.current;
    const p = toCanvas(e);
    const tol = 6 / viewRef.current.scale;

    if (t.tool === 'eraser') {
      if (onEraseArea) {
        onEraseArea([p], radioGoma(), 'inicio');
      } else {
        const id = D.hitTest(strokesRef.current, p.x, p.y, tol);
        if (id) onEraseStroke(id);
      }
      dragRef.current = { kind: 'erase', last: p };
      paintRing(e);
      return;
    }

    if (t.tool === 'move') {
      const id = D.hitTest(strokesRef.current, p.x, p.y, tol);
      onSelectStroke(id);
      dragRef.current = id ? { kind: 'move', id, lastX: p.x, lastY: p.y, moved: false } : null;
      return;
    }

    // Stylus
    const mode = t.pressureMode === 'auto'
      ? (e.pointerType === 'pen' ? 'pressure' : 'speed')
      : t.pressureMode;
    drawingRef.current = {
      id: `st-${Date.now()}-${Math.floor(Math.random() * 9999)}`,
      color: t.color,
      width: t.width,
      mode,
      pts: [],
      lastSample: null,
      lastFactor: null,
      smooth: null,      // stabilized position, the one that is really drawn
      pluma: null,       // the tip tied to the rope (stabilizer)
      cursor: null,
    };
    sizeLive();
    addSample(e);
    paintLive();
  };

  const onPointerMove = (e) => {
    // A finger that doesn't count (the palm, with a stylus) moves nothing.
    if (e.pointerType === 'touch' && lapizVistoRef.current && !pointersRef.current.has(e.pointerId)) return;
    // The tip is pressing and no stroke is open: its "down" got lost, or Safari
    // cut the stroke halfway. It goes on from here.
    if (e.pointerType === 'pen' && lapizRef.current == null && (e.buttons & 1) &&
        fueraRef.current !== e.pointerId && puedeReanudar(e.pointerId)) {
      onPointerDown(e);
      return;
    }
    const drag = dragRef.current;
    if (toolRef.current.tool === 'eraser' && !drawingRef.current) paintRing(e);
    if (drag) {
      const p = toCanvas(e);
      if (drag.kind === 'erase') {
        if (onEraseArea) {
          const r = radioGoma();
          onEraseArea(pasoDeGoma(drag.last || p, p, r), r);
          drag.last = p;
        } else {
          const id = D.hitTest(strokesRef.current, p.x, p.y, 6 / viewRef.current.scale);
          if (id) onEraseStroke(id);
        }
      } else if (drag.kind === 'move') {
        const dx = p.x - drag.lastX;
        const dy = p.y - drag.lastY;
        if (dx || dy) {
          drag.lastX = p.x;
          drag.lastY = p.y;
          drag.moved = true;
          onMoveStroke(drag.id, dx, dy, false);
        }
      }
      return;
    }
    if (!drawingRef.current) return;
    e.preventDefault();
    // Chromium accumulates the samples it didn't get to deliver: recovering them is
    // what separates a smooth curve from a jerky line.
    const events = e.nativeEvent.getCoalescedEvents ? e.nativeEvent.getCoalescedEvents() : null;
    if (events && events.length) events.forEach(ev => addSample(ev));
    else addSample(e);
    paintLive();
  };

  const endPointer = (e) => {
    // Lifting the palm doesn't end the stylus stroke. Neither does its
    // "leave", which the iPad sends when it discards the palm: it used to cut
    // the Pencil's stroke right there. With no gesture open, leaving only
    // takes away the eraser's circle.
    if (!pointersRef.current.has(e.pointerId)) {
      if (e.type === 'pointerleave' && !pointersRef.current.size) paintRing(null);
      return;
    }
    pointersRef.current.delete(e.pointerId);
    sueltaLapiz(e.pointerId);
    if (!pointersRef.current.size) document.documentElement.classList.remove('pintando');
    // When leaving the layer the eraser's circle has nowhere to be.
    if (e.type === 'pointerleave') paintRing(null);
    cierraGesto(e);
  };

  const onPointerCancel = (e) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.delete(e.pointerId);
    if (!pointersRef.current.size) document.documentElement.classList.remove('pintando');
    // A cancelled finger was a palm or a system gesture: thrown away. A
    // cancelled pen is Safari taking the stroke (Scribble): what was drawn was
    // really drawn, so it is kept. The event itself has no valid position.
    if (e.pointerType === 'pen') {
      sueltaLapiz(e.pointerId);
      cierraGesto(null);
      return;
    }
    drawingRef.current = null;
    dragRef.current = null;
    clearLive();
  };

  manejaRef.current = { empieza: onPointerDown, mueve: onPointerMove, termina: endPointer, puedeReanudar };
  // What arrives from the pen, for the on-screen diagnostics (touch.js).
  const apunta = (fn) => (e) => {
    if (e.pointerType === 'pen' && window.odiDiagLapiz) window.odiDiagLapiz(e.type);
    fn(e);
  };

  // ── Painting the strokes already released ──
  const renderStroke = (s) => {
    const g = D.strokeGeometry(s);
    if (!g) return null;
    const isSel = selectedStrokeId === s.id;
    return (
      <g key={s.id}>
        {g.mode === 'fill' ? (
          <path d={g.d} fill={s.color} stroke="none" fillRule="nonzero"/>
        ) : (
          <path d={g.d} fill="none" stroke={s.color} strokeWidth={g.width}
                strokeLinecap="round" strokeLinejoin="round"/>
        )}
        {isSel && (
          <path
            d={g.mode === 'fill' ? g.d : g.d}
            fill="none"
            stroke="var(--wine, #E6544F)"
            strokeWidth={(g.width || 4) + 6 / scale}
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity="0.35"
            style={{ pointerEvents: 'none' }}
          />
        )}
      </g>
    );
  };

  // With the eraser the cursor is its circle (paintRing): the arrow on top gets in the way.
  const cursor = tool === 'eraser' ? 'none' : tool === 'move' ? 'default' : 'crosshair';

  // When switching tools, the eraser's circle isn't left painted.
  React.useEffect(() => { if (tool !== 'eraser') clearLive(); }, [tool]);
  // When leaving drawing mode with the finger still down, the bar must not stay moved aside.
  React.useEffect(() => () => document.documentElement.classList.remove('pintando'), []);

  return (
    <div
      ref={layerRef}
      className={`draw-layer tool-${tool}`}
      style={{ cursor }}
      onPointerDown={apunta(onPointerDown)}
      onPointerMove={apunta(onPointerMove)}
      onPointerUp={apunta(endPointer)}
      onPointerLeave={apunta(endPointer)}
      onPointerCancel={apunta(onPointerCancel)}
      onMouseDown={(e)=>e.stopPropagation()}
      onDoubleClick={(e)=>e.stopPropagation()}
      onContextMenu={(e)=>e.preventDefault()}
    >
      <div className="draw-dim"/>
      <div
        className="draw-strokes"
        style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${scale})`, transformOrigin: '0 0' }}
      >
        <svg
          width={bounds.w}
          height={bounds.h}
          viewBox={`0 0 ${bounds.w} ${bounds.h}`}
          style={{ overflow: 'visible', display: 'block' }}
        >
          {(strokes || []).map(renderStroke)}
        </svg>
      </div>
      <canvas ref={liveRef} className="draw-live"/>
    </div>
  );
}

window.DrawOverlay = DrawOverlay;
