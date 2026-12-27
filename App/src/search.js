// =====================================================
// Odinote — global search (window.OdiSearch)
//
// The canvas search only looks at the nodes of the canvas in front of you:
// a note tucked into a board nested four levels deep was, in practice,
// unrecoverable. This walks ALL the projects and ALL their nested boards,
// and also returns the path of each result so you can go to it.
//
// No React dependencies on purpose, so it can be tested from Node.
// =====================================================
(function () {

  // Searchable text of a node. JSON.stringify won't do: it pulls in ids,
  // colors and coordinates, and then searching "note" or "fff" returns half
  // the app.
  // forDisplay=false → all languages, to SEARCH: the user may have written
  //   in Spanish and have the interface in English.
  // forDisplay=true  → a single language, to DISPLAY: otherwise the path came
  //   out as "Nuevo tablero New board" and the excerpt repeated the phrase twice.
  function nodeText(item, lang, forDisplay) {
    if (!item) return '';
    const pick = (v) => {
      if (v == null) return '';
      if (typeof v === 'string') return v;
      if (typeof v === 'object') {
        const vals = Object.values(v).filter(x => typeof x === 'string' && x);
        if (forDisplay) return v[lang] || v.es || v.en || vals[0] || '';
        // No duplicates: many notes store the same text in every language
        return Array.from(new Set(vals)).join(' ');
      }
      return '';
    };
    const parts = [
      pick(item.content), pick(item.title), pick(item.text), pick(item.body),
      pick(item.label), pick(item.caption), pick(item.name), pick(item.url),
    ];
    // Everything that follows is checked with Array.isArray on purpose: these
    // fields are NOT always lists. In a table, `rows` is the NUMBER of rows,
    // and assuming it was an array blew up the whole search when opening it.
    if (Array.isArray(item.items)) {
      item.items.forEach(row => parts.push(pick(row && row.text)));
    }
    // Cells of a table: object { "fila,columna": { value } }
    if (item.cells && typeof item.cells === 'object') {
      Object.values(item.cells).forEach(cell => {
        if (cell && typeof cell === 'object') parts.push(pick(cell.value));
        else parts.push(pick(cell));
      });
    }
    // Events of a calendar: { "año-mes-día": [{ text, lugar, notas }] }. They
    // weren't searched, and an event could only be found with the canvas
    // search. Its `text` can be a string or { es, en } (the example project
    // brings them that way): `pick` already knows both forms, so it can't
    // break here.
    if (item.events && typeof item.events === 'object') {
      Object.values(item.events).forEach(lista => {
        if (!Array.isArray(lista)) return;
        lista.forEach(ev => {
          if (ev && typeof ev === 'object') parts.push(pick(ev.text), pick(ev.lugar), pick(ev.notas));
        });
      });
    }
    // Cards inside a column
    if (Array.isArray(item.children)) {
      item.children.forEach(ch => parts.push(nodeText(ch, lang, forDisplay)));
    }

    // Rich text is stored as HTML: the tags are stripped so that searching
    // "hambre" finds "<b>hambre</b>" and doesn't fail because of the markup.
    return parts.join(' ').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  }

  // Readable title of a canvas, to build the path.
  function canvasTitle(canvas, lang) {
    if (!canvas) return '';
    const t = canvas.title;
    if (typeof t === 'string') return t;
    if (t && typeof t === 'object') return t[lang] || t.es || t.en || Object.values(t)[0] || '';
    return '';
  }

  // Walks a whole project: its root canvas and, following the canvasId of each
  // "board" node, all the nested boards. Returns the path of each canvas.
  // The Set cuts cycles, which a badly linked board could cause.
  function walkProject(canvases, rootId, rootLabel, lang) {
    const pages = [];
    const seen = new Set();
    // trail  = names, to show the path to the user
    // trailIds = the chain of canvasId, which is what is needed to be able to
    //            land on that board (the canvas's navigation stack)
    const visit = (id, trail, trailIds) => {
      if (!id || seen.has(id)) return;
      const canvas = canvases[id];
      if (!canvas) return;
      seen.add(id);
      pages.push({ canvasId: id, path: trail, trailIds: trailIds });
      const nodos = [];
      (Array.isArray(canvas.items) ? canvas.items : []).forEach(it => {
        if (it) nodos.push(it, ...(Array.isArray(it.children) ? it.children : []));   // boards inside a column
      });
      nodos.forEach(it => {
        if (!it || !it.canvasId) return;
        const label = nodeText(it, lang, true).slice(0, 40) || canvasTitle(canvases[it.canvasId], lang) || '…';
        visit(it.canvasId, trail.concat(label), trailIds.concat(it.canvasId));
      });
    };
    visit(rootId, [rootLabel], [rootId]);
    return pages;
  }

  // Searches for `query` in all the projects.
  //   projects : [{ id, name, deleted }]
  //   canvases : flat map of canvases
  // Returns [{ projectId, canvasId, itemId, type, path, snippet }]
  function searchAll({ projects, canvases, query, lang, limit }) {
    const q = (query || '').trim().toLowerCase();
    if (q.length < 2) return [];
    const max = limit || 50;
    const out = [];

    for (const project of (projects || [])) {
      if (!project || project.deleted) continue;
      const rootLabel = (typeof project.name === 'object'
        ? (project.name[lang] || project.name.es || project.name.en || Object.values(project.name)[0])
        : project.name) || '';

      for (const page of walkProject(canvases, project.id, rootLabel, lang)) {
        const canvas = canvases[page.canvasId];
        const items = Array.isArray(canvas && canvas.items) ? canvas.items : [];
        for (const item of items) {
          if (!item) continue;
          const text = nodeText(item, lang, false);
          const hit = text.toLowerCase().indexOf(q);
          if (hit === -1) continue;
          // The excerpt is taken from the text in a single language; if the match
          // was in another, the beginning is shown instead of an odd piece.
          const shown = nodeText(item, lang, true) || text;
          const at = shown.toLowerCase().indexOf(q);
          out.push({
            projectId: project.id,
            canvasId: page.canvasId,
            trailIds: page.trailIds,
            itemId: item.id,
            type: item.type || 'note',
            path: page.path,
            snippet: makeSnippet(shown, at === -1 ? 0 : at, q.length),
            // Clean name of the node, from the beginning: it is what goes in as the
            // link text, where the excerpt with context looked bad.
            label: shown.slice(0, 60).trim(),
          });
          if (out.length >= max) return out;
        }
      }
    }
    return out;
  }

  // A piece of text around the match, so it is seen in context.
  function makeSnippet(text, at, len) {
    const before = Math.max(0, at - 30);
    const after = Math.min(text.length, at + len + 40);
    return (before > 0 ? '…' : '') + text.slice(before, after) + (after < text.length ? '…' : '');
  }

  // Locates a node by its id and returns how to get to it: the project and
  // the chain of boards. Links use it, since they only store the destination's
  // id — so they keep working even if the node moves to another board.
  function locate({ projects, canvases, itemId, canvasId, lang }) {
    if (!itemId) return null;
    for (const project of (projects || [])) {
      if (!project || project.deleted) continue;
      const rootLabel = (typeof project.name === 'object'
        ? (project.name[lang] || project.name.es || project.name.en || Object.values(project.name)[0])
        : project.name) || '';
      for (const page of walkProject(canvases, project.id, rootLabel, lang)) {
        // If the link remembered the canvas, that one is checked first
        if (canvasId && page.canvasId !== canvasId) {
          const canvas = canvases[page.canvasId];
          const items = Array.isArray(canvas && canvas.items) ? canvas.items : [];
          if (!items.some(i => i && i.id === itemId)) continue;
        }
        const canvas = canvases[page.canvasId];
        const items = Array.isArray(canvas && canvas.items) ? canvas.items : [];
        const item = items.find(i => i && i.id === itemId);
        if (!item) continue;
        return {
          projectId: project.id,
          canvasId: page.canvasId,
          trailIds: page.trailIds,
          itemId: item.id,
          type: item.type || 'note',
          path: page.path,
          snippet: nodeText(item, lang, true).slice(0, 80),
          label: nodeText(item, lang, true).slice(0, 60).trim(),
        };
      }
    }
    return null;
  }

  const OdiSearch = { nodeText, canvasTitle, walkProject, searchAll, locate };
  if (typeof window !== 'undefined') window.OdiSearch = OdiSearch;
  if (typeof module !== 'undefined' && module.exports) module.exports = OdiSearch;
})();
