// =====================================================
// Odinote — geometry of the drawing node (window.OdiDraw)
//
// A module with no React or DOM: it converts the points the pointer drops into
// storable strokes and into the `d` of a <path>. It can be exercised entirely
// from Node (scripts/test-draw.js), which is where what really matters here is
// checked: that a thousand-point stroke doesn't end up stored as-is inside the
// project.
//
// A stroke is:
//   { id, color, width, pts: [[x, y, f], ...] }
// where `f` is that point's thickness factor (1 = base thickness). From that come
// the two ways of painting: if all points have the same value a single line with
// `stroke-width` is enough; if they vary the outline has to be drawn, because a
// <path> can't thicken and thin along its way.
// =====================================================
(function () {
  'use strict';

  // ── Thickness by pressure / speed ──
  //
  // The pen gives real pressure (0..1). The mouse doesn't: it always sends 0.5,
  // so there the thickness comes from how fast the hand moves. Slow stroke =
  // thick line, fast stroke = thin line, which is how ink behaves.
  const MIN_F = 0.5;
  const MAX_F = 1.12;

  // ── Hand stabilizer ──
  //
  // The pointer arrives with all the tremor of the wrist, and a long line came
  // out wavy. Here the point that is drawn CHASES the pointer instead of
  // jumping to it: it stays slightly behind and catches up within a couple of
  // samples, which is what makes the line come out clean with no noticeable lag
  // while drawing. It is the same trick any drawing program uses.
  //
  // It is chased TWICE: an intermediate point chases the pointer and the drawn
  // one chases that. With a single pass the tremor barely dropped by a third;
  // chaining two cuts it for real without adding much lag.
  const CHASE = 0.42;
  function stabilize(prev, raw, k) {
    if (!prev) return { x: raw.x, y: raw.y, x1: raw.x, y1: raw.y };
    const w = k == null ? CHASE : k;
    const x1 = prev.x1 + (raw.x - prev.x1) * w;
    const y1 = prev.y1 + (raw.y - prev.y1) * w;
    return {
      x: prev.x + (x1 - prev.x) * w,
      y: prev.y + (y1 - prev.y) * w,
      x1, y1,
    };
  }

  // ── The strong stabilizer: the rope ──
  //
  // For those who draw with a mouse (requested by users): the hand shakes more
  // and chasing the pointer is not enough. Here the pen is tied to the pointer
  // with a rope of length `radio`: while the pointer moves INSIDE that radius,
  // the pen doesn't move; when it goes past, it drags the pen along. Small
  // tremor doesn't reach the line and curves come out round. It is the «lazy
  // brush» of Krita, SAI or Procreate.
  function cuerda(pluma, cursor, radio) {
    if (!pluma || !(radio > 0)) return { x: cursor.x, y: cursor.y };
    const dx = cursor.x - pluma.x, dy = cursor.y - pluma.y;
    const d = Math.hypot(dx, dy);
    if (d <= radio) return { x: pluma.x, y: pluma.y };
    const k = (d - radio) / d;
    return { x: pluma.x + dx * k, y: pluma.y + dy * k };
  }
  // The rope length of each level, in screen pixels (so it feels the same
  // with the canvas near or far).
  const CUERDA_PX = [0, 4, 10, 20];

  function clampFactor(f) {
    return Math.max(MIN_F, Math.min(MAX_F, f));
  }

  function factorFromPressure(pressure) {
    // Chromium sends 0 when the device doesn't report and 0.5 when it is a mouse.
    const p = (pressure === 0 || pressure == null) ? 0.5 : pressure;
    return clampFactor(0.3 + p * 1.1);
  }

  // speed in pixels per millisecond; ~0.5 px/ms is a calm stroke
  function factorFromSpeed(speed) {
    if (!isFinite(speed) || speed < 0) return 1;
    return clampFactor(MAX_F - speed * 0.26);
  }

  // Exponential smoothing plus a cap on how much the thickness can change from
  // one point to the next. Without the cap, between two distant points (the
  // simplification leaves few) the edge showed a visible step, and a thick
  // stroke looked assembled from straight pieces.
  const MAX_STEP = 0.07;
  function smoothFactor(prev, next, weight) {
    if (prev == null) return next;
    const w = weight == null ? 0.22 : weight;
    const target = prev + (next - prev) * w;
    if (target - prev > MAX_STEP) return prev + MAX_STEP;
    if (prev - target > MAX_STEP) return prev - MAX_STEP;
    return target;
  }

  // Returns the thickness factor for a new point, depending on the mode.
  //   mode: 'uniform' | 'pressure' | 'speed'
  //   sample: { x, y, t, pressure }
  //   prev:   the previous sample (or null)
  //   prevFactor: the already-smoothed factor of the previous point (or null)
  function factorFor(mode, sample, prev, prevFactor) {
    if (mode === 'uniform') return 1;
    let raw;
    if (mode === 'pressure') {
      raw = factorFromPressure(sample.pressure);
    } else {
      if (!prev) return smoothFactor(prevFactor, 1, 0.5);
      const dt = Math.max(1, (sample.t || 0) - (prev.t || 0));
      const dx = sample.x - prev.x;
      const dy = sample.y - prev.y;
      raw = factorFromSpeed(Math.sqrt(dx * dx + dy * dy) / dt);
    }
    return smoothFactor(prevFactor, raw, 0.35);
  }

  // ── Simplification (Ramer–Douglas–Peucker) ──
  //
  // The pointer fires up to 120 times per second: half a minute of drawing is
  // thousands of points that would end up in the project JSON, in every undo
  // snapshot and in every upload to Drive. When the stroke is released only the
  // points that change its shape are kept.
  function perpDistance(p, a, b) {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy;
    if (len2 === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
    let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
  }

  function simplify(pts, epsilon) {
    const eps = epsilon == null ? 0.6 : epsilon;
    if (!pts || pts.length <= 2) return (pts || []).slice();
    const keep = new Array(pts.length).fill(false);
    keep[0] = true;
    keep[pts.length - 1] = true;
    // Explicit stack: a long stroke would overflow recursion.
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const [first, last] = stack.pop();
      let maxDist = 0;
      let idx = -1;
      for (let i = first + 1; i < last; i++) {
        const d = perpDistance(pts[i], pts[first], pts[last]);
        if (d > maxDist) { maxDist = d; idx = i; }
      }
      if (idx !== -1 && maxDist > eps) {
        keep[idx] = true;
        stack.push([first, idx], [idx, last]);
      }
    }
    const out = [];
    for (let i = 0; i < pts.length; i++) if (keep[i]) out.push(pts[i]);
    return out;
  }

  function roundPts(pts, decimals) {
    const m = Math.pow(10, decimals == null ? 1 : decimals);
    return (pts || []).map(p => [
      Math.round(p[0] * m) / m,
      Math.round(p[1] * m) / m,
      Math.round((p[2] == null ? 1 : p[2]) * 100) / 100,
    ]);
  }

  // Finished stroke: it is simplified, rounded and those that are nothing more
  // than a hand tremor on click are discarded.
  function finishStroke(stroke, epsilon) {
    const pts = roundPts(simplify(stroke.pts || [], epsilon), 1);
    if (pts.length === 0) return null;
    if (pts.length === 1) {
      // A single point is valid: it is a dot of ink. It is stored duplicated
      // so the path has somewhere to go.
      pts.push([pts[0][0] + 0.01, pts[0][1], pts[0][2]]);
    }
    return { ...stroke, pts };
  }

  // ── Trazado ──
  function isUniform(stroke) {
    const pts = stroke.pts || [];
    for (let i = 0; i < pts.length; i++) {
      const f = pts[i][2] == null ? 1 : pts[i][2];
      if (Math.abs(f - 1) > 0.02) return false;
    }
    return true;
  }

  const n2 = (v) => Math.round(v * 100) / 100;

  // Midpoint of two points: the polyline is rounded by joining the midpoints
  // with quadratic curves, the age-old trick to keep a hand-drawn stroke
  // from having corners.
  function smoothPath(pts) {
    if (pts.length < 2) return '';
    let d = `M ${n2(pts[0][0])} ${n2(pts[0][1])}`;
    if (pts.length === 2) return d + ` L ${n2(pts[1][0])} ${n2(pts[1][1])}`;
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i][0] + pts[i + 1][0]) / 2;
      const my = (pts[i][1] + pts[i + 1][1]) / 2;
      d += ` Q ${n2(pts[i][0])} ${n2(pts[i][1])} ${n2(mx)} ${n2(my)}`;
    }
    const last = pts[pts.length - 1];
    return d + ` L ${n2(last[0])} ${n2(last[1])}`;
  }

  // Closed ring drawn with curves: each vertex becomes the control point of a
  // quadratic that passes through the midpoints. This is what removes the corners —
  // with straight segments the outline looks faceted, and in a thick stroke it
  // looks made of squares.
  function smoothRing(ring) {
    const n = ring.length;
    if (n < 3) return '';
    const midX = (a, b) => (a[0] + b[0]) / 2;
    const midY = (a, b) => (a[1] + b[1]) / 2;
    let d = `M ${n2(midX(ring[n - 1], ring[0]))} ${n2(midY(ring[n - 1], ring[0]))}`;
    for (let i = 0; i < n; i++) {
      const cur = ring[i];
      const nxt = ring[(i + 1) % n];
      d += ` Q ${n2(cur[0])} ${n2(cur[1])} ${n2(midX(cur, nxt))} ${n2(midY(cur, nxt))}`;
    }
    return d + ' Z';
  }

  // Half a circumference to finish a tip. It starts from the corresponding normal
  // vector and is turned half a turn: rotating the left normal by -90°
  // gives exactly the forward direction, so the arc goes in front of the
  // tip instead of biting into it.
  const CAP_STEPS = 10;
  function capPoints(center, normal, steps) {
    const out = [];
    for (let i = 1; i < steps; i++) {
      const a = -Math.PI * (i / steps);
      const cos = Math.cos(a), sin = Math.sin(a);
      out.push([
        center[0] + normal[0] * cos - normal[1] * sin,
        center[1] + normal[0] * sin + normal[1] * cos,
      ]);
    }
    return out;
  }

  // Outline of a variable-thickness stroke: go along one side, finish the
  // tip with a round cap, come back along the other, and finish the start the same way.
  function ribbonPath(pts, width) {
    const half = width / 2;
    const left = [];
    const right = [];
    const halves = [];
    for (let i = 0; i < pts.length; i++) {
      const prev = pts[i - 1] || pts[i];
      const next = pts[i + 1] || pts[i];
      let dx = next[0] - prev[0];
      let dy = next[1] - prev[1];
      const len = Math.hypot(dx, dy);
      if (len < 0.0001) { dx = 1; dy = 0; } else { dx /= len; dy /= len; }
      const h = half * (pts[i][2] == null ? 1 : pts[i][2]);
      halves.push(h);
      left.push([pts[i][0] - dy * h, pts[i][1] + dx * h]);
      right.push([pts[i][0] + dy * h, pts[i][1] - dx * h]);
    }
    const last = pts.length - 1;
    const endNormal = [left[last][0] - pts[last][0], left[last][1] - pts[last][1]];
    const startNormal = [right[0][0] - pts[0][0], right[0][1] - pts[0][1]];
    const ring = left
      .concat(capPoints([pts[last][0], pts[last][1]], endNormal, CAP_STEPS))
      .concat(right.slice().reverse())
      .concat(capPoints([pts[0][0], pts[0][1]], startNormal, CAP_STEPS));
    return smoothRing(ring);
  }

  // Devuelve { d, fill } (grosor variable) o { d, stroke } (grosor constante).
  function strokeGeometry(stroke) {
    const pts = stroke.pts || [];
    if (pts.length === 0) return null;
    const width = stroke.width || 4;
    if (isUniform(stroke)) return { d: smoothPath(pts), mode: 'line', width };
    return { d: ribbonPath(pts, width), mode: 'fill', width };
  }

  // ── Medidas ──
  function strokesBounds(strokes) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    (strokes || []).forEach(s => {
      const half = (s.width || 4) / 2 * MAX_F;
      (s.pts || []).forEach(p => {
        if (p[0] - half < minX) minX = p[0] - half;
        if (p[1] - half < minY) minY = p[1] - half;
        if (p[0] + half > maxX) maxX = p[0] + half;
        if (p[1] + half > maxY) maxY = p[1] + half;
      });
    });
    if (!isFinite(minX)) return null;
    return { x: minX, y: minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY) };
  }

  function translateStrokes(strokes, dx, dy) {
    return (strokes || []).map(s => ({
      ...s,
      pts: (s.pts || []).map(p => [n2(p[0] + dx), n2(p[1] + dy), p[2]]),
    }));
  }

  // Stretching the strokes (the node was resized). The thickness can't be
  // different horizontally and vertically, so it follows the average: it is only
  // noticeable if someone heavily distorted the box, and it is better than the line breaking.
  function scaleStrokes(strokes, sx, sy) {
    const wf = (Math.abs(sx) + Math.abs(sy)) / 2;
    return (strokes || []).map(s => ({
      ...s,
      width: Math.max(0.5, n2((s.width || 4) * wf)),
      pts: (s.pts || []).map(p => [n2(p[0] * sx), n2(p[1] * sy), p[2]]),
    }));
  }

  // Does (x, y) fall on this stroke? It is used for the eraser and for selecting
  // a stroke and moving it, which are the same question.
  function hitStroke(stroke, x, y, tolerance) {
    const pts = stroke.pts || [];
    const tol = (tolerance || 0) + (stroke.width || 4) / 2 + 2;
    for (let i = 0; i < pts.length - 1; i++) {
      if (perpDistance([x, y], pts[i], pts[i + 1]) <= tol) return true;
    }
    return pts.length === 1 ? Math.hypot(pts[0][0] - x, pts[0][1] - y) <= tol : false;
  }

  // The last stroke drawn is the one "on top": it is searched from the end to
  // the start so the eraser removes what is seen, not what is underneath.
  function hitTest(strokes, x, y, tolerance) {
    for (let i = (strokes || []).length - 1; i >= 0; i--) {
      if (hitStroke(strokes[i], x, y, tolerance)) return strokes[i].id;
    }
    return null;
  }

  function totalPoints(strokes) {
    return (strokes || []).reduce((n, s) => n + (s.pts || []).length, 0);
  }

  // ── The real eraser ──
  //
  // The eraser used to remove the ENTIRE stroke it touched; anyone who tried
  // drawing mode expected an eraser: one that erases only where it passes and
  // splits the stroke in two. Strokes are stored simplified (a straight line is
  // two points), so they are first filled with intermediate points, so the cut
  // falls where the eraser passes and not at the next stored point.
  function densify(pts, paso) {
    if (!pts || pts.length < 2) return (pts || []).slice();
    const out = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n = Math.max(1, Math.ceil(d / paso));
      for (let k = 1; k <= n; k++) {
        const t = k / n;
        const fa = a[2] == null ? 1 : a[2], fb = b[2] == null ? 1 : b[2];
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, fa + (fb - fa) * t]);
      }
    }
    return out;
  }

  // Erases the circle (x, y, r) from all strokes: what is inside goes away and
  // what is outside stays split into pieces, each one a stroke with its own id.
  // Returns the SAME list if nothing was touched, so as not to record an empty
  // undo for every mouse movement that passes through a gap.
  function eraseArea(strokes, x, y, r) {
    const lista = strokes || [];
    let cambio = false;
    const out = [];
    lista.forEach(s => {
      const pts = s.pts || [];
      const half = (s.width || 4) / 2;
      // What the eraser touches is the edge of the line, not just its center.
      const alcance = r + half;
      const dentro = (p) => Math.hypot(p[0] - x, p[1] - y) <= alcance;
      // Far away entirely: not even checked point by point.
      const toca = pts.length === 1 ? dentro(pts[0])
        : pts.some((p, i) => i < pts.length - 1 && perpDistance([x, y], p, pts[i + 1]) <= alcance);
      if (!toca) { out.push(s); return; }
      cambio = true;
      const finos = densify(pts, Math.max(0.5, r / 3));
      const trozos = [];
      let actual = [];
      finos.forEach(p => {
        if (dentro(p)) { if (actual.length) trozos.push(actual); actual = []; }
        else actual.push(p);
      });
      if (actual.length) trozos.push(actual);
      trozos.forEach((t, k) => {
        // A single point left at the edge is not a stroke: it is the speck the
        // eraser leaves behind, and it bothers more than it helps.
        if (t.length < 2) return;
        out.push({ ...s, id: `${s.id}-${k}-${Math.floor(Math.random() * 9999)}`, pts: roundPts(simplify(t, 0.6), 1) });
      });
    });
    return cambio ? out : lista;
  }

  const OdiDraw = {
    MIN_F, MAX_F,
    factorFromPressure, factorFromSpeed, factorFor, smoothFactor, stabilize, CHASE, cuerda, CUERDA_PX,
    simplify, finishStroke, roundPts,
    scaleStrokes,
    smoothPath, ribbonPath, strokeGeometry, isUniform,
    strokesBounds, translateStrokes,
    hitStroke, hitTest, totalPoints,
    densify, eraseArea,
  };
  if (typeof window !== 'undefined') window.OdiDraw = OdiDraw;
  if (typeof module !== 'undefined' && module.exports) module.exports = OdiDraw;
})();
