// =====================================================
// Odinote — connection graph (window.OdiGraph)
//
// Builds the project's network of nodes and lays it out on the plane. TWO kinds
// of relationship are drawn, which are different and should not be confused:
//
//   · nesting — board X contains node Y. It is the usual tree.
//   · link    — a text in X points to Y. It is what the tree CANNOT express,
//               because it crosses branches and even projects.
//
// The layout is a simple force simulation: nodes repel each other and the
// relationships pull them together. It doesn't aim to be exact, but for groups
// that are related to end up together, which is what makes a graph of this kind
// readable.
//
// No React or DOM, so it can be tested from Node.
// =====================================================
(function () {

  // Gathers the nodes and relationships of an entire project (root + nested boards).
  function buildGraph({ projects, canvases, projectId, lang }) {
    const search = (typeof window !== 'undefined' && window.OdiSearch) || safeRequire('./search.js');
    const links = (typeof window !== 'undefined' && window.OdiLinks) || safeRequire('./links.js');
    if (!search || !links) return { nodes: [], edges: [] };

    const project = (projects || []).find(p => p && p.id === projectId);
    if (!project) return { nodes: [], edges: [] };

    const rootLabel = labelOf(project.name, lang);
    const pages = search.walkProject(canvases, projectId, rootLabel, lang);

    const nodes = [];
    const byId = new Map();
    const edges = [];

    for (const page of pages) {
      const canvas = canvases[page.canvasId];
      const items = Array.isArray(canvas && canvas.items) ? canvas.items : [];

      const nuevoNodo = (item, extra) => {
        const label = (search.nodeText(item, lang, true) || '').slice(0, 42) || tipoLegible(item.type);
        const node = Object.assign({
          id: item.id,
          type: item.type || 'note',
          label,
          canvasId: page.canvasId,
          trailIds: page.trailIds,
          path: page.path,
          isBoard: !!item.canvasId,
          // Which node to jump to when it is pressed. For a card inside a
          // column it is the column: it is what exists on the canvas.
          navId: item.id,
          degree: 0,
        }, extra || {});
        nodes.push(node);
        byId.set(item.id, node);
        return node;
      };

      for (const item of items) {
        if (!item || !item.id) continue;
        nuevoNodo(item);

        // A BOARD contains the canvas it opens.
        if (item.canvasId) {
          const dentro = canvases[item.canvasId];
          const hijos = Array.isArray(dentro && dentro.items) ? dentro.items : [];
          hijos.forEach(h => { if (h && h.id) edges.push({ from: item.id, to: h.id, kind: 'nest' }); });
        }

        // A COLUMN contains its cards. They live inside the node itself, not loose on
        // the canvas, so without this they wouldn't even appear.
        if (Array.isArray(item.children)) {
          item.children.forEach(hijo => {
            if (!hijo || !hijo.id) return;
            nuevoNodo(hijo, { inColumn: true, navId: item.id });
            edges.push({ from: item.id, to: hijo.id, kind: 'nest' });
          });
        }
      }

      // A FRAME contains by geometry, not by data: whatever falls inside it.
      // The SAME rule as the canvas uses when dragging it is used here, so
      // the graph says the same as what the application does.
      const marcos = items.filter(it => it && it.type === 'frame');
      for (const marco of marcos) {
        const fw = marco.w || 400, fh = marco.h || 400;
        for (const it of items) {
          if (!it || !it.id || it.id === marco.id || it.type === 'line') continue;
          const w = it.w !== undefined ? it.w : 200;
          const h = it.h !== undefined ? it.h : 120;
          let dentro;
          if (it.type === 'frame') {
            // A frame only hangs from another if it fits ENTIRELY and is smaller: this way
            // the relationship goes one way only and no loops form.
            dentro = it.x >= marco.x && it.y >= marco.y &&
                     it.x + w <= marco.x + fw && it.y + h <= marco.y + fh &&
                     (w * h) < (fw * fh);
          } else {
            const cx = it.x + w / 2, cy = it.y + h / 2;
            dentro = cx >= marco.x && cx <= marco.x + fw &&
                     cy >= marco.y && cy <= marco.y + fh;
          }
          if (dentro) edges.push({ from: marco.id, to: it.id, kind: 'nest' });
        }
      }
    }

    // Links written inside the texts
    for (const page of pages) {
      const canvas = canvases[page.canvasId];
      const items = Array.isArray(canvas && canvas.items) ? canvas.items : [];
      for (const item of items) {
        if (!item || !item.id) continue;
        links.linksOf(item).forEach(l => {
          if (byId.has(l.itemId)) edges.push({ from: item.id, to: l.itemId, kind: 'link' });
        });
      }
    }

    // Only relationships between nodes that really exist count
    const vivos = edges.filter(e => byId.has(e.from) && byId.has(e.to));
    vivos.forEach(e => { byId.get(e.from).degree++; byId.get(e.to).degree++; });

    marcaProfundidad(nodes, byId, vivos);

    return { nodes, edges: vivos };
  }

  // Which nesting LAYER each node lives in: 0 is what isn't inside anything, 1
  // what is inside that, and so on.
  //
  // It is computed over the nesting relationships, not by reading the board
  // tree. This way the same computation works for a board (which opens another
  // canvas), for a column and for a frame inside another frame, without writing
  // three different rules that later contradict each other.
  //
  // The LONGEST path to each node is taken, not the shortest. A small frame
  // inside a large one generates two relationships toward what is inside —one
  // from each frame—, and keeping the shortest would put those nodes in the
  // outer frame's layer. A node belongs to the innermost container that
  // encloses it, which is the one seen when looking at the canvas.
  const MAX_CAPAS = 64;
  function marcaProfundidad(nodes, byId, edges) {
    const nest = edges.filter(e => e.kind === 'nest');
    nodes.forEach(n => { n.depth = 0; });

    // Repeated relaxation: each pass pushes down the children that were still too
    // high, and it stops as soon as nothing changes. The cap cuts off the pathological
    // case of circular nesting, which would otherwise grow endlessly.
    for (let i = 0; i < MAX_CAPAS; i++) {
      let cambio = false;
      for (const e of nest) {
        const padre = byId.get(e.from), hijo = byId.get(e.to);
        if (!padre || !hijo) continue;
        if (hijo.depth < padre.depth + 1) {
          hijo.depth = Math.min(MAX_CAPAS, padre.depth + 1);
          cambio = true;
        }
      }
      if (!cambio) break;
    }
  }

  function tipoLegible(t) {
    const map = { note: 'Nota', todo: 'To-do', doc: 'Documento', bigtitle: 'Título', image: 'Imagen',
      audio: 'Audio', link: 'Enlace', color: 'Color', board: 'Tablero', column: 'Columna',
      table: 'Tabla', frame: 'Marco', calendar: 'Calendario', comment: 'Comentario', file: 'Archivo', map: 'Mapa' };
    return map[t] || 'Nodo';
  }

  function labelOf(name, lang) {
    if (typeof name === 'string') return name;
    if (name && typeof name === 'object') return name[lang] || name.es || name.en || Object.values(name)[0] || '';
    return '';
  }

  function safeRequire(p) {
    try { return require(p); } catch (e) { return null; }
  }

  // Lays out the nodes: repulsion between all, attraction for each
  // relationship, and a gentle pull toward the center so nothing escapes the
  // canvas. Deterministic on purpose (initial position on a circle, no
  // randomness): opening the view twice with the same data must give the same
  // drawing.
  //
  // ONE iteration of the simulation over existing positions. It is split out so
  // it can be animated from the view: drawing each step is what lets one see
  // the groups separate, instead of the tangle appearing already set.
  // `progress` goes from 0 to 1 and cools the motion so it ends at rest.
  function step({ nodes, edges, pos, width, height, progress, pointer, energy }) {
    const n = pos.length;
    if (!n) return pos;
    const W = width || 900, H = height || 620;
    const cx = W / 2, cy = H / 2;
    const index = new Map(pos.map((p, i) => [p.id, i]));
    // Energy of the step. At rest it is left VERY low: with a high floor the
    // network never stopped drifting and aiming at a ball was like catching
    // flies. The view raises it when there is interaction (dragging), which is
    // when neighbors do need to react quickly.
    const enfriado = (energy != null) ? energy : Math.max(0.05, 1 - (progress || 0));
    const repulsion = 6400;
    const largoIdeal = 92;

    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let dx = pos[i].x - pos[j].x;
        let dy = pos[i].y - pos[j].y;
        let d2 = dx * dx + dy * dy;
        if (d2 < 0.01) { dx = (i - j) * 0.1 + 0.1; dy = 0.1; d2 = dx * dx + dy * dy; }
        const d = Math.sqrt(d2);
        const f = repulsion / d2;
        pos[i].vx += (dx / d) * f; pos[i].vy += (dy / d) * f;
        pos[j].vx -= (dx / d) * f; pos[j].vy -= (dy / d) * f;
      }
    }
    for (const e of edges) {
      const a = index.get(e.from), b = index.get(e.to);
      if (a === undefined || b === undefined) continue;
      const dx = pos[b].x - pos[a].x, dy = pos[b].y - pos[a].y;
      const d = Math.sqrt(dx * dx + dy * dy) || 0.01;
      const fuerza = (d - largoIdeal) * (e.kind === 'link' ? 0.05 : 0.028);
      pos[a].vx += (dx / d) * fuerza; pos[a].vy += (dy / d) * fuerza;
      pos[b].vx -= (dx / d) * fuerza; pos[b].vy -= (dy / d) * fuerza;
    }
    // The cursor pushes away what is near it, but VERY little: it is a gesture,
    // not an escape. With the high force it had before, the balls fled the
    // mouse and pressing them became impossible.
    //
    // Three rules to keep aiming easy: · dead zone — what is right next to the
    // cursor is what you are aiming at, so it is not touched. · the pointed-at
    // node never moves away, whatever happens. · the push is applied only if
    // the node gets closer, never accumulating.
    if (pointer) {
      const radio = pointer.radius || 120;
      const zonaMuerta = pointer.deadZone || 46;
      const r2 = radio * radio, z2 = zonaMuerta * zonaMuerta;
      for (const p of pos) {
        if (pointer.exclude && p.id === pointer.exclude) continue;
        if (p.fx != null) continue;
        const dx = p.x - pointer.x, dy = p.y - pointer.y;
        const d2 = dx * dx + dy * dy;
        if (d2 > r2 || d2 < z2) continue;
        const d = Math.sqrt(d2);
        // It fades toward the edges of the radius: no jumps on entering and leaving
        const caida = (d - zonaMuerta) / (radio - zonaMuerta);
        const f = (pointer.strength || 260) * (1 - caida) / Math.max(d, 40);
        p.vx += (dx / d) * f;
        p.vy += (dy / d) * f;
      }
    }

    for (const p of pos) {
      // Node grabbed with the mouse: the hand rules, not physics. Its neighbors keep
      // being computed, so the network stretches behind it.
      if (p.fx != null && p.fy != null) {
        p.x = p.fx; p.y = p.fy; p.vx = 0; p.vy = 0;
        continue;
      }
      p.vx += (cx - p.x) * 0.004;
      p.vy += (cy - p.y) * 0.004;
      p.x += Math.max(-24, Math.min(24, p.vx)) * enfriado;
      p.y += Math.max(-24, Math.min(24, p.vy)) * enfriado;
      p.vx *= 0.55; p.vy *= 0.55;
    }
    return pos;
  }

  function layout({ nodes, edges, width, height, iterations }) {
    const n = nodes.length;
    if (!n) return [];
    const W = width || 900, H = height || 620;
    const cx = W / 2, cy = H / 2;
    const pos = nodes.map((node, i) => {
      const a = (i / n) * Math.PI * 2;
      const r = Math.min(W, H) * 0.34;
      return { id: node.id, x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, vx: 0, vy: 0 };
    });
    const index = new Map(pos.map((p, i) => [p.id, i]));

    const pasos = iterations || 220;
    const repulsion = 5200;
    const largoIdeal = 74;

    for (let paso = 0; paso < pasos; paso++) {
      const enfriado = 1 - paso / pasos; // it gradually calms down, so it doesn't vibrate at the end

      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          let dx = pos[i].x - pos[j].x;
          let dy = pos[i].y - pos[j].y;
          let d2 = dx * dx + dy * dy;
          if (d2 < 0.01) { dx = (i - j) * 0.1 + 0.1; dy = 0.1; d2 = dx * dx + dy * dy; }
          const f = repulsion / d2;
          const d = Math.sqrt(d2);
          pos[i].vx += (dx / d) * f; pos[i].vy += (dy / d) * f;
          pos[j].vx -= (dx / d) * f; pos[j].vy -= (dy / d) * f;
        }
      }

      for (const e of edges) {
        const a = index.get(e.from), b = index.get(e.to);
        if (a === undefined || b === undefined) continue;
        const dx = pos[b].x - pos[a].x, dy = pos[b].y - pos[a].y;
        const d = Math.sqrt(dx * dx + dy * dy) || 0.01;
        // Written links pull harder than nesting: it is worth seeing the nodes
        // that talk to each other together.
        const fuerza = (d - largoIdeal) * (e.kind === 'link' ? 0.05 : 0.03);
        pos[a].vx += (dx / d) * fuerza; pos[a].vy += (dy / d) * fuerza;
        pos[b].vx -= (dx / d) * fuerza; pos[b].vy -= (dy / d) * fuerza;
      }

      for (const p of pos) {
        p.vx += (cx - p.x) * 0.006;
        p.vy += (cy - p.y) * 0.006;
        p.x += Math.max(-18, Math.min(18, p.vx)) * enfriado;
        p.y += Math.max(-18, Math.min(18, p.vy)) * enfriado;
        p.vx *= 0.55; p.vy *= 0.55;
        p.x = Math.max(30, Math.min(W - 30, p.x));
        p.y = Math.max(30, Math.min(H - 30, p.y));
      }
    }
    return pos;
  }

  // ── Laying out nodes while keeping where each one was ──
  //
  // It lives here, outside the view, because it is the piece that fixes the bug
  // of the graph that reset itself: as long as the nodes are the same, their
  // positions are NOT touched, even if the application has delivered a new data
  // object because it saved or synced. And if a new node really appears, it is
  // born tucked in the center without moving the others from their place.
  //
  // Outside React on purpose: this way it can be verified with Node, which is
  // how the bug was caught.
  function acomoda({ nodes, pos, width, height }) {
    const W = width || 1200, H = height || 800;
    const viejos = new Map((pos || []).map(p => [p.id, p]));
    const n = Math.max(1, (nodes || []).length);
    return (nodes || []).map((nodo, i) => {
      const ya = viejos.get(nodo.id);
      if (ya) return ya;
      const a = (i / n) * Math.PI * 2;
      const r = Math.min(W, H) * 0.06;
      return { id: nodo.id, x: W / 2 + Math.cos(a) * r, y: H / 2 + Math.sin(a) * r, vx: 0, vy: 0 };
    });
  }

  const OdiGraph = { buildGraph, layout, step, acomoda };
  if (typeof window !== 'undefined') window.OdiGraph = OdiGraph;
  if (typeof module !== 'undefined' && module.exports) module.exports = OdiGraph;
})();
