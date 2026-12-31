// =====================================================
// Odinote — Canvas v3
// • drag-to-create for ALL tools
// • hover anchors → drag to create connectors
// • Line tool: drag between items
// • image picker, link input, doc modal, calendar
// • theme prop, no zoom-out, subtle enter animation
// =====================================================
const {
  useState: useStateCanvas,
  useRef: useRefCanvas,
  useEffect: useEffectCanvas,
  useCallback: useCallbackCanvas,
  useMemo: useMemoCanvas,
} = React;

// Column auto-resize helpers
function colChildHeight(c) {
  if (c.type === 'board') {
    return c.showPreview === false ? 58 : (c.h || 200);
  }
  if (c.h !== undefined && c.h !== null) return c.h;
  return c.type === 'note' ? 90 :
         c.type === 'todo' ? 140 :
         c.type === 'link' ? 180 :
         c.type === 'image' ? 140 :
         c.type === 'doc' ? 90 :
         c.type === 'comment' ? 80 :
         c.type === 'calendar' ? 220 : 90;
}
function colNeededHeight(col, isEmpty) {
  // The strip at the top carries the title AND the «3 nodos» line: measured in
  // the app, 58 px with the borders. With the previous 40, every column was
  // 17 px short and the scrollbar showed up cutting the last card. If the
  // title wraps to two lines, the column measures it and records it
  // (altoCabecera, in ColumnItem).
  const headerH = col.altoCabecera || 58;
  const padding = 20; // top 10px + bottom 10px
  const gap = 7;
  if (isEmpty) return 160;
  const childrenH = (col.children || []).reduce((s, c) => s + colChildHeight(c), 0);
  const gaps = ((col.children || []).length - 1) * gap;
  return headerH + padding + childrenH + gaps;
}
window.colNeededHeight = colNeededHeight;
function withResizedColumn(items, colId) {
  return items.map(it => {
    if (it.id !== colId) return it;
    const empty = !(it.children || []).length;
    const h = colNeededHeight(it, empty);
    return { ...it, h };
  });
}

// ───── default templates per tool ─────
function defaultDims(type) {
  switch (type) {
    case 'note':     return { w: 300, h: 120 };
    case 'todo':     return { w: 300, h: 230 };
    case 'doc':      return { w: 300, h: 210 };
    case 'image':    return { w: 300, h: 220 };
    case 'link':     return { w: 400, h: 104 };
    case 'board':    return { w: 300, h: 240 };
    case 'column':   return { w: 320, h: 380 };
    case 'comment':  return { w: 280, h: 150 };
    case 'calendar': return { w: 520, h: 420 };
    case 'table':    return { w: 380, h: 220 };
    case 'audio':    return { w: 320, h: 140 };
    case 'color':    return { w: 220, h: 240 };
    case 'file':     return { w: 230, h: 150 };
    case 'frame':    return { w: 400, h: 400 };
    case 'shape':    return { w: 200, h: 160 };
    case 'separator': return { w: 640, h: 48 };
    case 'carpeta':  return { w: 230, h: 240 };
    case 'ruleta':   return { w: 340, h: 340 };
    case 'galeria':  return { w: 420, h: 320 };
    case 'progreso': return { w: 360, h: 136 };
    case 'code':     return { w: 420, h: 260 };
    case 'timer':    return { w: 260, h: 252 };
    case 'bigtitle': return { w: 300, h: 80 };
    case 'map':      return { w: 340, h: 280 };
    case 'draw':     return { w: 420, h: 300 };
    default:         return { w: 260, h: 160 };
  }
}
window.defaultDims = defaultDims;

function ToolGhost({ x, y, tool, lang }) {
  const t = window.TRANSLATIONS[lang];
  const conf = (window.TOOLS || []).find(t => t.id === tool);
  return (
    <div style={{
      position: 'fixed', left: x, top: y,
      transform: 'translate(8px, 8px)',
      pointerEvents: 'none',
      zIndex: 9999,
      background: 'var(--paper)',
      border: '1.5px solid var(--line)',
      borderRadius: 8,
      boxShadow: 'var(--pop)',
      padding: '6px 10px',
      display: 'flex', alignItems: 'center', gap: 7,
      fontSize: 12, fontWeight: 600,
    }}>
      <div style={{
        width: 22, height: 22, borderRadius: 6,
        background: conf?.bg || 'var(--paper)',
        color: conf?.fg || 'var(--ink)',
        border: '1.5px solid var(--line)',
        display: 'grid', placeItems: 'center',
      }}>
        <span className="material-symbols-rounded" style={{fontSize:14}}>{conf?.icon || 'add'}</span>
      </div>
      <span>{t[conf?.label] || tool}</span>
    </div>
  );
}

// Pleasant random color (HSL → hex) for new color nodes
function randomHex() {
  const h = Math.random() * 360;
  const s = 0.55 + Math.random() * 0.2;   // 55–75% saturation
  const l = 0.52 + Math.random() * 0.14;  // 52–66% lightness
  const a = s * Math.min(l, 1 - l);
  const f = (n) => {
    const k = (n + h / 30) % 12;
    const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(255 * c).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`.toUpperCase();
}

function makeNewItem(type, x, y, w, h, lang) {
  // Every node creation goes through here, whether from the bar, the right
  // click menu or pasting: it is the only place to count it once without
  // repeating.
  window.odiTrack && window.odiTrack('nodo_creado', { tipo: type });
  const id = `it-${Date.now()}-${Math.floor(Math.random()*9999)}`;
  const base = { id, x, y, _new: true };
  const defaultSize = (defW, defH) => ({ w: Math.max(80, w || defW), h: Math.max(40, h || defH) });
  switch (type) {
    case 'note':
      // No color on purpose: it follows the theme (nodeBg in items.jsx).
      return { ...base, type: 'note', ...defaultSize(300, 120), content: { es: '', en: '' } };
    case 'todo':
      return { ...base, type: 'todo', ...defaultSize(300, 230),
        title: { es: 'Pendientes', en: 'To-do' },
        items: [{ id: `t-${Date.now()}-1`, text: { es: '', en: '' }, done: false, indent: 0 }] };
    case 'doc':
      return { ...base, type: 'doc', ...defaultSize(300, 210),
        title: { es: 'Sin título', en: 'Untitled' },
        body:  { es: '', en: '' } };
    case 'image':
      return { ...base, type: 'image', ...defaultSize(300, 220) };
    case 'link':
      return { ...base, type: 'link', ...defaultSize(400, 104), url: '', showPreview: true };
    case 'board': {
      const cid = `b-${Date.now()}-${Math.floor(Math.random()*9999)}`;
      return { ...base, type: 'board', ...defaultSize(300, 240), color: 'white',
        canvasId: cid, icon: 'dashboard',
        content: { es: 'Nuevo tablero', en: 'New board' } };
    }
    case 'column':
      return { ...base, type: 'column', ...defaultSize(320, 380), color: 'white', icon: 'view_column',
        content: { es: 'Nueva columna', en: 'New column' }, children: [] };
    case 'comment':
      return { ...base, type: 'comment', ...defaultSize(280, 150),
        avatar: 'A', avatarColor: 'sage',
        name: window.t('Tú', 'You'),
        text: { es: '', en: '' } };
    case 'calendar':
      return { ...base, type: 'calendar', ...defaultSize(520, 420), events: {} };
    case 'table':
      return { ...base, type: 'table', ...defaultSize(380, 220),
        rows: 4, cols: 3,
        cells: {}, // keyed by "r,c" → { value, bold, italic, underline, strike, color, align, type }
        title: { es: '', en: '' },
        caption: { es: '', en: '' } };
    case 'audio':
      return { ...base, type: 'audio', ...defaultSize(320, 140), name: '', src: '', size: 0, loop: false, autoplay: false, showCaption: false };
    case 'color':
      return { ...base, type: 'color', ...defaultSize(220, 240), hex: randomHex(), showHex: true };
    case 'file':
      // showPreview set to true: a file node shows the file. The square with a
      // logo in the middle is still one click away, in "Vista previa" of the
      // node's bar, for those who prefer the compact list.
      return { ...base, type: 'file', ...defaultSize(230, 150), name: '', src: '', size: 0, fileType: '', showPreview: true, showInfo: false, _triggerFilePick: true };
    case 'frame':
      return { ...base, type: 'frame', ...defaultSize(400, 400),
        color: 'transparent',
        title: { es: 'Nuevo marco', en: 'New frame' },
        titleColor: 'inherit',
        titleAlign: 'left',
        children: [] };
    case 'shape':
      // It is born as a circle, the shape that means nothing by itself: a
      // diamond already says "decision" and a hexagon "process", and whoever
      // places the first shape doesn't yet know what they will write inside.
      return { ...base, type: 'shape', ...defaultSize(200, 160),
        figura: 'circulo',
        // White, the same white as a note. It used to be born light green and that
        // "bone" was not the white of any other node, so a freshly placed shape
        // didn't look like anything already on the canvas.
        color: 'white',
        content: { es: '', en: '' } };
    case 'separator':
      // Born wide and short, which is what a line is, with the title on the
      // left like a section's, and starts editing: the title is the first thing
      // one wants to put.
      return { ...base, type: 'separator', ...defaultSize(640, 48),
        content: { es: 'Nueva sección', en: 'New section' },
        align: 'left', estiloLinea: 'continua', grosor: 2 };
    case 'carpeta':
      // Born with its "Elegir carpeta" button instead of opening the Windows
      // dialog on its own: that way you see what it is before choosing anything,
      // and the dialog only shows up when someone asks for it.
      return { ...base, type: 'carpeta', ...defaultSize(230, 240), ruta: '', nombre: '' };
    case 'ruleta':
      // Born empty: the blank circle explains that two elements are needed
      // and brings the button to add them.
      return { ...base, type: 'ruleta', ...defaultSize(340, 340), elementos: [], giro: 0 };
    case 'galeria':
      // Born empty and in grid layout: the gap explains that photos are dropped
      // onto it and brings the button to pick them.
      return { ...base, type: 'galeria', ...defaultSize(420, 320), fotos: [], vista: 'rejilla' };
    case 'progreso':
      // Born counting the whole project; in its bar it is switched to "este
      // tablero". It doesn't store the number: it computes it when painted
      // (Progreso.jsx).
      return { ...base, type: 'progreso', ...defaultSize(360, 136), alcance: 'proyecto' };
    case 'timer':
      // Born as a five-minute countdown, which is what people grab it for
      // without thinking. The pomodoro and the stopwatch are one click away in
      // its menu.
      return { ...base, type: 'timer', ...defaultSize(260, 252),
        modoTiempo: 'cuentaAtras', minutos: 5, segundos: 0,
        minutosTrabajo: 25, segundosTrabajo: 0,
        minutosDescanso: 5, segundosDescanso: 0,
        acumulado: 0, arrancadoEn: null, faseDescanso: false, rondas: 0,
        // It chains on its own, which is what a classic pomodoro does.
        // The node's switch turns it off for those who prefer to decide
        // when the break starts.
        autoCambio: true,
        timerTitle: '', color: 'white' };
    case 'code':
      // Born as JavaScript because it is what is pasted most from outside, and
      // with an empty name: the name is set once you know what is inside.
      return { ...base, type: 'code', ...defaultSize(420, 260),
        code: '', codeLang: 'auto', codeTitle: '' };
    case 'bigtitle':
      // ajustaCaja: born already in the new system, where the box decides the
      // font size. Without the mark, opening the project another day would
      // take it for an old title and fit the box to the previous 32 px.
      return { ...base, type: 'bigtitle', ...defaultSize(300, 80),
        color: 'transparent',
        align: 'center',
        ajustaCaja: true,
        content: { es: 'Título Grande', en: 'Large Title' } };
    case 'draw': {
      const size = defaultSize(420, 300);
      // Born empty and opens drawing mode by itself: nobody places a blank
      // canvas just to look at it.
      return { ...base, type: 'draw', ...size, strokes: [], vw: size.w, vh: size.h, _startDrawing: true };
    }
    case 'map':
      return { ...base, type: 'map', ...defaultSize(340, 280),
        title: { es: 'Mapa de Google', en: 'Google Map' },
        url: '',
        caption: { es: '', en: '' } };
    default:
      return null;
  }
}

// Rotates a point around a center. Used for everything that has to follow
// a rotated node: its anchors and its resizing.
function giraPunto(x, y, cx, cy, grados) {
  if (!grados) return { x, y };
  const r = grados * Math.PI / 180;
  const dx = x - cx, dy = y - cy;
  return {
    x: cx + dx * Math.cos(r) - dy * Math.sin(r),
    y: cy + dx * Math.sin(r) + dy * Math.cos(r),
  };
}

// ───── anchor helper (must match Connector.jsx) ─────
function anchorPos(item, anchor) {
  const cx = item.x + item.w / 2;
  const cy = item.y + item.h / 2;
  let p;
  switch (anchor) {
    case 'top':    p = { x: cx, y: item.y }; break;
    case 'bottom': p = { x: cx, y: item.y + item.h }; break;
    case 'left':   p = { x: item.x, y: cy }; break;
    case 'right':  p = { x: item.x + item.w, y: cy }; break;
    default:       return { x: cx, y: cy };   // the center doesn't move when rotating
  }
  // A rotated node has its sides rotated with it. Without this, an arrow
  // attached to its right edge would keep pointing to where that edge WAS
  // before rotating the node, and would look detached.
  return giraPunto(p.x, p.y, cx, cy, item.rot || 0);
}
function closestAnchor(item, x, y) {
  const opts = ['top','right','bottom','left'].map(a => ({ a, p: anchorPos(item, a) }));
  opts.sort((u, v) => {
    const du = (u.p.x - x) ** 2 + (u.p.y - y) ** 2;
    const dv = (v.p.x - x) ** 2 + (v.p.y - y) ** 2;
    return du - dv;
  });
  return opts[0].a;
}


// The copy of a column carries copies of its cards: with their own ids and, if
// one is a board, with its own canvas. Sharing it, deleting the board in the
// copy emptied the original's.
function renuevaHijos(copia, ids, tableros) {
  if (!Array.isArray(copia.children)) return;
  copia.children = copia.children.map(h => {
    const n = { ...h, id: `it-${Date.now()}-${Math.floor(Math.random()*99999)}-${Math.floor(Math.random()*99999)}` };
    ids[h.id] = n.id;
    if (n.type === 'board' && n.canvasId) {
      const cid = `b-${Date.now()}-${Math.floor(Math.random()*99999)}`;
      tableros.push({ orig: n.canvasId, next: cid });
      n.canvasId = cid;
    }
    return n;
  });
}

function duplicateCanvasState(state, origId, newId, espejos) {
  // Cards that were the same one are still the same among the copies.
  espejos = espejos || {};
  if (!state[origId]) return;
  const origCanvas = state[origId];
  const canvasIdMap = {};
  const innerCanvasDuplications = [];
  const duplicatedItems = origCanvas.items.map(it => {
    const itemNewId = `it-${Date.now()}-${Math.floor(Math.random()*99999)}-${Math.floor(Math.random()*99999)}`;
    canvasIdMap[it.id] = itemNewId;
    const copy = { ...it, id: itemNewId };
    if (copy.type === 'board' && copy.canvasId) {
      const innerNewCid = `b-${Date.now()}-${Math.floor(Math.random()*99999)}`;
      copy.canvasId = innerNewCid;
      innerCanvasDuplications.push({ orig: it.canvasId, next: innerNewCid });
    }
    renuevaHijos(copy, canvasIdMap, innerCanvasDuplications);
    return copy;
  });
  window.OdiTarjetas.sueltaCopias(duplicatedItems, canvasIdMap, espejos);

  const duplicatedConnectors = (origCanvas.connectors || []).map(co => {
    const connNewId = `co-${Date.now()}-${Math.floor(Math.random()*99999)}`;
    const copy = { ...co, id: connNewId };
    if (copy.fromEnd && canvasIdMap[copy.fromEnd.itemId]) {
      copy.fromEnd = { ...copy.fromEnd, itemId: canvasIdMap[copy.fromEnd.itemId] };
    }
    if (copy.toEnd && canvasIdMap[copy.toEnd.itemId]) {
      copy.toEnd = { ...copy.toEnd, itemId: canvasIdMap[copy.toEnd.itemId] };
    }
    return copy;
  });

  state[newId] = {
    ...origCanvas,
    items: duplicatedItems,
    connectors: duplicatedConnectors
  };

  innerCanvasDuplications.forEach(({ orig, next }) => {
    duplicateCanvasState(state, orig, next, espejos);
    if (state[next]) state[next] = { ...state[next], parent: newId };
  });
}

// Zoom a canvas opens with when it has no saved camera yet.
const defaultScale = () => (window.odiIsMobile && window.odiIsMobile()) ? 0.7 : 1;

// The nodes that paint handles INSIDE their content: the column (the
// connection points of its cards), the image (the crop) and the code (the ▶,
// which on the phone is the same size at any zoom). Only these carry the
// handle variables on their box (see varsTiradoresRef).
const TIPOS_CON_TIRADORES = new Set(['column', 'image', 'code']);

// ── What lies under the drag shield (see .item-drag-shield) ──
//
// On a touch device, the selected node carries an invisible shield on top so
// it can be dragged from any point. But the shield swallowed ALL taps: with
// the node selected there was no way to reach what was inside. Someone
// reported it in GitHub issue 13: on the phone you couldn't upload an image or
// an audio (the "tap to upload" area and the change button were underneath),
// you couldn't write the caption, and a board wouldn't open with two taps (the
// second tap landed on the shield and the double click never reached the board
// inside). Not even with a Bluetooth mouse: the shield appears depending on
// what the device SUPPORTS, not on what is used to touch. On the PC it didn't
// happen because there is no shield there.
//
// Now a tap without a drag is passed to whatever lies underneath, as a mouse
// click would have done. It happens in the same gesture (inside the real
// touchend or click), so the browser still allows opening the file picker,
// which doesn't open without a user gesture.

// What is tapped even if the node is one of those that start editing on a
// tap (note, tasks, comment…): buttons, checkboxes, links and the caption. A
// task's checkbox and "Nueva tarea" are divs with their onClick: without
// naming them here, tapping them with the list selected started editing (with
// the keyboard on the title) instead of ticking the task or adding one.
const ESCUDO_CONTROLES = 'input, textarea, select, button, a[href], label, [role="button"], [role="checkbox"], .node-caption, .todo-check, .todo-add';
const ESCUDO_EDITABLES = '[contenteditable="true"], [contenteditable=""]';

// The node element under the point, looking THROUGH the shield and the
// handles. The handles don't count (they already have their gesture:
// stretching, connecting), but they must not cover either: on touch they are
// big, and the bottom connection point lands right on top of the caption.
function bajoElEscudo(escudo, x, y) {
  const nodo = escudo.parentElement;
  if (!nodo) return null;
  for (const el of document.elementsFromPoint(x, y)) {
    if (el === nodo) return null;
    if (el === escudo || !nodo.contains(el)) continue;
    if (el.closest('.handles, .anchors, .nodo-candado')) continue;
    return el;
  }
  return null;
}

// The control being tapped, if any. In nodes that start editing on a tap, a
// loose editable text does NOT count: tapping it is still "start editing", as
// until now.
function controlBajoEscudo(debajo, editaAlTocar) {
  if (!debajo) return null;
  return debajo.closest(ESCUDO_CONTROLES) || (!editaAlTocar && debajo.closest(ESCUDO_EDITABLES)) || null;
}

function esCampoDeTexto(el) {
  return el.isContentEditable || el.tagName === 'TEXTAREA' ||
    (el.tagName === 'INPUT' && !/^(button|submit|reset|checkbox|radio|file|range|color|image)$/i.test(el.type));
}

// Focuses a field with the cursor where the finger landed. focus() inside
// the gesture is what brings up the phone keyboard.
// If a handle sits on top and the exact point can't be known, the cursor goes
// to the end, which is where one keeps writing.
function enfocaBajoEscudo(escudo, campo, x, y) {
  campo.focus({ preventScroll: true });
  if (!campo.isContentEditable) return;
  const antes = escudo.style.pointerEvents;
  escudo.style.pointerEvents = 'none';
  let r = document.caretRangeFromPoint ? document.caretRangeFromPoint(x, y) : null;
  escudo.style.pointerEvents = antes;
  if (!r || !campo.contains(r.startContainer)) {
    r = document.createRange();
    r.selectNodeContents(campo);
    r.collapse(false);
  }
  const s = window.getSelection();
  s.removeAllRanges();
  s.addRange(r);
}

// The nodes where a clean tap on the already selected node starts editing.
const TIPOS_EDITAN_AL_TOCAR = ['calendar', 'table', 'todo', 'column', 'map', 'note', 'document', 'title', 'comment'];

function Canvas({ projectId, lang, setLang, theme, setTheme, onHome, canvasesIn, setCanvases: setExtCanvases, updateAvailable, onUpdateClick, volume, onChangeVolume, onSettingsClick, vaultPath, userProfile, esPatrocinador, onAbrirCorona, onUserClick, projects, setProjects, onSharingClick, onManualSync, isSyncingDrive, needsDriveAuth, driveReachable, jumpTarget, onSearchClick, onGoToNode, onGraphClick, initialTrail, onTrailChange, soloVer }) {
  const currentProject = projects ? projects.find(p => p.id === projectId) : null;
  const [canvases, _setCanvases] = useStateCanvas(() => canvasesIn || JSON.parse(JSON.stringify(window.INITIAL_CANVASES)));
  // Stable ref to App's setter — avoids the infinite loop caused by it being a dep on every render
  const setExtCanvasesRef = useRefCanvas(setExtCanvases);
  setExtCanvasesRef.current = setExtCanvases;

  // Track canvases we sent to App to avoid circular updates and old echoes overwriting local state
  const sentCanvasesRef = useRefCanvas(new Set());
  // The last gesture on the drag shield: if the finger moved, the click that
  // arrives afterward is not passed to what lies underneath (it was a drag).
  const escudoGestoRef = useRefCanvas({ movido: false });

  // Sync canvas state up to the App (for persistence). Skipped during an active drag/resize
  // (body.odi-busy) so we don't trigger a full App+Canvas re-render on every mouse-move frame.
  // The final committed change (odi-busy removed on mouseup) syncs normally, so nothing is lost.
  useEffectCanvas(() => {
    if (document.body.classList.contains('odi-busy')) return;
    if (setExtCanvasesRef.current) {
      // Keep track of the reference we are sending to the parent
      sentCanvasesRef.current.add(canvases);
      // Bounded set size to prevent memory leaks
      if (sentCanvasesRef.current.size > 50) {
        const first = sentCanvasesRef.current.values().next().value;
        sentCanvasesRef.current.delete(first);
      }
      setExtCanvasesRef.current(canvases);
    }
  }, [canvases]);

  // Sync external changes (e.g. from media saving or vault loading) into local canvas state
  // Skip while dragging/resizing (odi-busy) to prevent the debounced App save from resetting
  // node positions mid-drag and causing the "convulsion" jitter bug.
  useEffectCanvas(() => {
    if (document.body.classList.contains('odi-busy')) return;
    if (canvasesIn) {
      // Avoid circular update loops and old echoes overwriting newer local state
      if (sentCanvasesRef.current.has(canvasesIn)) return;
      _setCanvases(canvasesIn);
    }
  }, [canvasesIn]);

  const setCanvases = (updater) => {
    _setCanvases(prev => {
      if (typeof updater !== 'function') return updater;
      // If the canvas you are in no longer exists (removed by an undo, or a
      // change that arrived from another machine), the changes that read it
      // would fail INSIDE React and the whole app would go blank. They are
      // ignored: the effect below trims the stack down to a canvas that still
      // exists.
      if (prev && !prev[currentId]) return prev;
      // What changes in a card changes in its other appearances.
      return window.OdiTarjetas.iguala(prev, updater(prev));
    });
  };

  // It returns to the board you were on, not to the root canvas. The saved
  // trail is validated before use: if you deleted one of those boards between
  // sessions, it goes in as far as the last one that still exists instead of
  // failing.
  const [stack, setStack] = useStateCanvas(() => {
    const guardado = Array.isArray(initialTrail) ? initialTrail : null;
    if (!guardado || guardado[0] !== projectId) return [projectId];
    const base = canvasesIn || {};
    const valido = [projectId];
    for (let i = 1; i < guardado.length; i++) {
      const cid = guardado[i];
      const padre = base[valido[valido.length - 1]];
      const existe = base[cid] && padre && (padre.items || []).some(it => it.canvasId === cid || (it.children || []).some(h => h && h.canvasId === cid));
      if (!existe) break;
      valido.push(cid);
    }
    return valido;
  });

  // It is reported upward so the trail is saved with the rest of the state.
  // Undoing the creation of a board removes its canvas, and the stack still
  // pointed at it: the test bot left the app blank that way (Ctrl+Z inside a
  // freshly created board and then a click on a tool). It returns to the last
  // canvas of the stack that still exists.
  useEffectCanvas(() => {
    const i = stack.findIndex(id => !canvases[id]);
    if (i > 0) setStack(stack.slice(0, i));
  }, [canvases, stack]);

  const onTrailChangeRef = useRefCanvas(onTrailChange);
  onTrailChangeRef.current = onTrailChange;
  useEffectCanvas(() => {
    if (onTrailChangeRef.current) onTrailChangeRef.current(stack);
  }, [stack]);
  const [transition, setTransition] = useStateCanvas(null);

  const currentId = stack[stack.length - 1];
  const current = canvases[currentId] || {
    title: { es: 'Sin titulo', en: 'Untitled' },
    items: [],
    connectors: [],
  };

  // ───── View only (the view-only link, src/vista.js) ─────
  //
  // Whoever opens a view-only link can move around, zoom in and enter the
  // boards, but not change anything. That nothing reaches the owner is already
  // guaranteed by the server (only the owner can write) and that nothing is
  // saved, by the app (this copy lives in its browser's memory and nothing
  // saves it). What is here is so that they don't SEE it change either: what
  // edits is cut at the entrance (typing, pasting, dropping files, dragging,
  // the right-click menu, the node bars) and, if something slips through, it
  // is undone right away.
  //
  // Only what arrives right after one of their gestures is undone. What the
  // app adjusts on its own (the height of a note that is measured when painted)
  // is left alone, or the canvas would fight itself; and if something is undone
  // more than five times in a second it is exactly that, a measurement coming
  // back, and it is left be.
  const baseVistaRef = useRefCanvas(soloVer ? canvasesIn : null);
  const entradaVistaRef = useRefCanvas(0);
  const deshechosVistaRef = useRefCanvas([]);
  const avisoVistaRef = useRefCanvas(0);
  useEffectCanvas(() => {
    if (soloVer && canvasesIn) baseVistaRef.current = canvasesIn;   // the owner published another version
  }, [soloVer, canvasesIn]);
  // Entering a board is a click too, and what is measured when it is painted
  // (the height of its notes) was taken for an edit and scolded the visitor.
  useEffectCanvas(() => { entradaVistaRef.current = 0; }, [currentId]);
  useEffectCanvas(() => {
    if (!soloVer) return;
    const base = baseVistaRef.current;
    if (!base || canvases === base) return;
    const ahora = Date.now();
    deshechosVistaRef.current = deshechosVistaRef.current.filter(t => ahora - t < 1000);
    if (ahora - entradaVistaRef.current > 2000 || deshechosVistaRef.current.length >= 5) {
      baseVistaRef.current = canvases;
      return;
    }
    // Each canvas's camera does: the canvas records it when switching boards.
    const fijo = {};
    Object.keys(base).forEach(cid => {
      const a = canvases[cid];
      fijo[cid] = (a && (a.pan !== base[cid].pan || a.scale !== base[cid].scale))
        ? { ...base[cid], pan: a.pan, scale: a.scale } : base[cid];
    });
    const soloCamara = Object.keys(canvases).every(cid => base[cid]) && Object.keys(base).every(cid => {
      const a = canvases[cid], b = base[cid];
      return a && a.items === b.items && a.connectors === b.connectors && a.title === b.title && a.bgColor === b.bgColor;
    });
    baseVistaRef.current = fijo;
    if (soloCamara) return;
    deshechosVistaRef.current.push(ahora);
    _setCanvases(fijo);
    if (ahora - avisoVistaRef.current > 4000) {
      avisoVistaRef.current = ahora;
      window.showToast && window.showToast(window.t(
        'Este enlace es solo para ver: aquí no se puede cambiar nada.',
        'This link is view only: nothing can be changed here.'
      ), 'error');
    }
  }, [soloVer, canvases]);
  useEffectCanvas(() => {
    if (!soloVer) return;
    const marca = () => { entradaVistaRef.current = Date.now(); };
    // What is typed into a node (or into the document editor) doesn't even get
    // painted. Fields outside the nodes (the canvas search) do.
    const enUnNodo = (t) => !!(t && t.closest && t.closest('.canvas-wrap [data-item-id], .doc-modal, .ctx-side, .ctx-popout'));
    const corta = (e) => {
      const t = e.target;
      const escribible = t && (t.isContentEditable || t.tagName === 'TEXTAREA' || t.tagName === 'INPUT');
      if (escribible && (t.isContentEditable || enUnNodo(t))) { e.preventDefault(); e.stopPropagation(); }
    };
    // Pasting or dropping files would create nodes.
    const nada = (e) => { e.preventDefault(); e.stopPropagation(); };
    const sinArchivos = (e) => { if (e.dataTransfer) { e.preventDefault(); e.stopPropagation(); } };
    // The shortcuts that change something (delete, paste, duplicate, undo,
    // group, the lock...). The arrows, Escape, the space for moving and the
    // search stay.
    const atajos = (e) => {
      marca();
      const t = e.target;
      if (t && (t.tagName === 'INPUT' && !enUnNodo(t))) return;
      const k = e.key;
      if (k === 'Delete' || k === 'Backspace' || ((e.ctrlKey || e.metaKey) && /^[vxdzygl]$/i.test(k))) {
        e.preventDefault(); e.stopImmediatePropagation();
      }
    };
    window.addEventListener('pointerdown', marca, true);
    window.addEventListener('beforeinput', corta, true);
    window.addEventListener('paste', nada, true);
    window.addEventListener('cut', nada, true);
    window.addEventListener('drop', sinArchivos, true);
    window.addEventListener('dragover', sinArchivos, true);
    window.addEventListener('keydown', atajos, true);
    return () => {
      window.removeEventListener('pointerdown', marca, true);
      window.removeEventListener('beforeinput', corta, true);
      window.removeEventListener('paste', nada, true);
      window.removeEventListener('cut', nada, true);
      window.removeEventListener('drop', sinArchivos, true);
      window.removeEventListener('dragover', sinArchivos, true);
      window.removeEventListener('keydown', atajos, true);
    };
  }, [soloVer]);

  // ───── Live session ─────
  //
  // All the canvas work goes through the state above, so this is the only
  // place to look to know what to send: it is compared with what was last sent
  // and only the difference travels. What arrives from the other side enters
  // through _setCanvases, without going through the history and marked so it
  // doesn't bounce back.
  const sesionRef = useRefCanvas(null);
  const ultimoEnviadoRef = useRefCanvas(null);
  const aplicandoRemotoRef = useRefCanvas(false);
  const [cursoresAjenos, setCursoresAjenos] = useStateCanvas({});   // uid -> {x, y, lienzo, color, nombre}
  const [participantes, setParticipantes] = useStateCanvas([]);
  // What I can do in the room I'm in: 'editor' or 'lector'. Whoever opened it
  // decides, and can change it at any time.
  const [miRol, setMiRol] = useStateCanvas('editor');
  const miRolRef = useRefCanvas('editor');
  miRolRef.current = miRol;
  const avisoLecturaRef = useRefCanvas(0);
  // Where I am: null (in my own stuff), 'anfitrion' (I opened the room) or
  // 'invitado' (I'm in someone else's). It is state and not a read of
  // sesionRef because how the share button is painted depends on this, and a
  // ref repaints nothing.
  const [enSala, setEnSala] = useStateCanvas(null);
  // Which canvases belong to someone else. When the session ends they are
  // given back: they are not saved to the disk of the visitor nor do they stay
  // in their menu.
  const prestadosRef = useRefCanvas(null);   // { raiz, ids:Set }
  const avisoCorteRef = useRefCanvas(0);
  // 'reconectando' while trying to come back, null the rest of the time. It is
  // painted at the top: during an outage you need to know that what you type
  // isn't reaching anyone, or you type it anyway and it is lost.
  const [corte, setCorte] = useStateCanvas(null);

  const aplicaRemoto = useCallbackCanvas((ops) => {
    if (!ops || !ops.length) return;
    // A board the host creates while you're inside is also theirs: it is
    // recorded the same way as those of the initial dump, or on leaving it
    // would stay here.
    if (prestadosRef.current) {
      ops.forEach(op => { if (op.o === 'lienzo+' && op.c) prestadosRef.current.ids.add(op.c); });
    }
    aplicandoRemotoRef.current = true;
    skipHistory.current = true;
    _setCanvases(prev => {
      const next = window.OdiSync.aplica(prev, ops);
      // What arrives from the other side must not go back out toward them.
      ultimoEnviadoRef.current = next;
      return next;
    });
  }, []);

  // Sending: each local change is compared with what was last sent.
  useEffectCanvas(() => {
    const s = sesionRef.current;
    if (!s) { ultimoEnviadoRef.current = canvases; return; }
    if (aplicandoRemotoRef.current) { aplicandoRemotoRef.current = false; return; }
    if (ultimoEnviadoRef.current === canvases) return;

    // Read-only: the change is undone on the spot.
    //
    // The host already discards whatever arrives from a reader, so letting them
    // edit on their screen would be worse than preventing it: they would see
    // their work for hours and it wouldn't exist for anyone else. Here it goes
    // back instantly, with a notice that explains why.
    if (miRolRef.current === 'lector') {
      const previo = ultimoEnviadoRef.current;
      if (previo && previo !== canvases) {
        aplicandoRemotoRef.current = true;
        skipHistory.current = true;
        _setCanvases(previo);
        const ahora = Date.now();
        if (ahora - avisoLecturaRef.current > 4000) {
          avisoLecturaRef.current = ahora;
          showToastCanvas(window.t(
            'Estás en esta sesión como lector: puedes verlo todo, pero no cambiarlo.',
            'You are in this session as a reader: you can see everything, but not change it.'
          ), 'error');
        }
      }
      return;
    }

    // During a drag, changes are let through anyway: they are 50 bytes per
    // frame and it is exactly what makes the other person see the node move.
    const ops = window.OdiSync.diff(ultimoEnviadoRef.current || {}, canvases);
    if (!ops.length) { ultimoEnviadoRef.current = canvases; return; }

    // What reached nobody is NOT counted as sent.
    //
    // Before, it was marked as sent no matter what, so a change made in the
    // half second when the channel isn't open yet —or right while it recovers—
    // disappeared forever: it stayed on the screen of whoever made it and on no
    // other, and nothing ever mentioned it again. By leaving the mark where it
    // is, the next change carries it along.
    const llegaron = s.envia({ t: 'ops', ops }, null);
    if (llegaron > 0 || s.cuantos() === 0) ultimoEnviadoRef.current = canvases;
  }, [canvases]);

  // The pointer is sent separately and sparingly: 20 times per second is
  // enough for it to look smooth, and that way it doesn't get mixed with the
  // real changes.
  const ultimoCursorRef = useRefCanvas(0);
  const mandaCursor = useCallbackCanvas((clientX, clientY) => {
    const s = sesionRef.current;
    if (!s) return;
    const ahora = Date.now();
    if (ahora - ultimoCursorRef.current < 50) return;
    ultimoCursorRef.current = ahora;
    const p = screenToCanvas(clientX, clientY);
    s.envia({ t: 'cursor', x: Math.round(p.x), y: Math.round(p.y), lienzo: currentId }, null);
  }, [currentId]);

  const colorDe = (uid) => {
    const p = participantes.find(x => x.uid === uid);
    return (p && p.color) || '#595459';
  };
  const nombreDe = (uid) => {
    const p = participantes.find(x => x.uid === uid);
    return (p && p.nombre) || 'Invitado';
  };

  const recibeMensaje = useCallbackCanvas((m, de) => {
    if (m.t === 'ops') { aplicaRemoto(m.ops); return; }

    if (m.t === 'cursor') {
      setCursoresAjenos(prev => ({ ...prev, [de]: { x: m.x, y: m.y, lienzo: m.lienzo, visto: Date.now() } }));
      return;
    }

    if (m.t === 'quienes') {
      const lista = m.lista || [];
      setParticipantes(lista);
      // And while at it, my own role: if the host has just switched me to reader
      // (or the other way around), I need to find out right away, not when
      // trying to move something and seeing it doesn't move.
      const s = sesionRef.current;
      const yo = s ? lista.find(p => p.uid === s.miUid) : null;
      if (yo && yo.rol && yo.rol !== miRolRef.current) {
        miRolRef.current = yo.rol;
        setMiRol(yo.rol);
        showToastCanvas(yo.rol === 'lector'
          ? window.t('El anfitrión te ha puesto como lector: puedes ver el lienzo, pero no cambiarlo.', 'The host made you a reader: you can see the canvas, but not change it.')
          : window.t('El anfitrión te ha dado permiso para editar.', 'The host gave you permission to edit.'));
      }
      return;
    }

    if (m.t === 'expulsado') {
      // The notice goes out BEFORE cutting, so it doesn't look like the network went down.
      showToastCanvas(window.t('El anfitrión te ha sacado de la sesión.', 'The host removed you from the session.'), 'error');
      desconectaSesion();
      return;
    }

    if (m.t === 'proyecto') {
      // Whoever just joined receives the whole project once and from then on
      // only the changes.
      //
      // It is MERGED, not replaced: the canvases the host brings are added to
      // those this person already had. Replacing the whole state would delete
      // their own projects from the disk, because this same state is what gets
      // saved.
      aplicandoRemotoRef.current = true;
      skipHistory.current = true;
      // WHAT is borrowed is recorded, so it can all be given back at the end.
      // Without this list there was no way to tell their canvases from mine,
      // and that is why they stayed here forever.
      const prestados = prestadosRef.current || { raiz: null, ids: new Set() };
      prestados.raiz = m.raiz || prestados.raiz;
      Object.keys(m.canvases || {}).forEach(id => prestados.ids.add(id));
      prestadosRef.current = prestados;
      _setCanvases(prev => {
        const mezcla = { ...prev, ...(m.canvases || {}) };
        ultimoEnviadoRef.current = mezcla;
        return mezcla;
      });
      // The host's project enters the list of whoever joins, marked as
      // borrowed. Without this, their canvases were left loose in memory: on
      // reload there was no way back to them and the person landed in their own
      // empty project without understanding what had happened.
      if (m.raiz && setProjects) {
        setProjects(prev => {
          if (prev.some(p => p.id === m.raiz)) {
            return prev.map(p => p.id === m.raiz ? { ...p, invitado: true, deleted: false } : p);
          }
          const meta = m.proyecto || {};
          return [{
            id: m.raiz,
            name: meta.name || { es: 'Proyecto compartido', en: 'Shared project' },
            emoji: meta.emoji || '🤝',
            cover: meta.cover || 'linear-gradient(135deg, #F7DA84 0%, #F0C24B 100%)',
            starred: false,
            invitado: true,
          }, ...prev];
        });
      }
      // And you have to go to THEIR board: the guest kept looking at their own,
      // which doesn't exist in the host's project, so they saw an empty canvas.
      if (m.raiz) setStack([m.raiz]);
      showToastCanvas(window.t('Proyecto recibido del anfitrión.', 'Project received from the host.'));
      return;
    }

    if (m.t === 'adios') {
      setCursoresAjenos(prev => { const n = { ...prev }; delete n[de]; return n; });
    }
  }, [aplicaRemoto]);

  const showToastCanvas = (msg, tipo) => { window.showToast && window.showToast(msg, tipo); };

  // ── Markdown: take the canvas away and bring notes in (src/markdown.js) ──
  // For Obsidian, Notion and any editor that reads .md. Export downloads a
  // file (like the backup: in the program, Windows asks where to save it).
  // Import converts each .md into a Document node.
  const importaMdRef = useRefCanvas(null);
  // The window to export several boards into a PDF (src/ExportaProyecto.jsx).
  const [exportaVarios, setExportaVarios] = useStateCanvas(false);
  // Tags (src/Etiquetas.jsx): the one that filters the canvas and the filter
  // menu. Each node's own are set in its panel in the left bar.
  // Several at once, as checkboxes (requested on 17/12): a node is shown if it
  // carries ANY of the chosen ones.
  const [filtroEtiquetas, setFiltroEtiquetas] = useStateCanvas([]);
  const alternaFiltro = (t) => setFiltroEtiquetas(l => l.includes(t) ? l.filter(x => x !== t) : [...l, t]);
  // Video frame (Reproductor.jsx extracts it and reports): an image node
  // next to the video, joined to it with a normal arrow that carries the
  // second. Those of the same video stack downward, like a strip for analysis.
  useEffectCanvas(() => {
    const llega = (e) => {
      const d = e.detail || {};
      const sello = Date.now();
      setCanvases(prev => {
        const cv = prev[currentId];
        const video = cv && cv.items.find(x => x.id === d.id);
        if (!video) return prev;
        const hermanos = cv.items.filter(x => x.fotograma && x.fotograma.video === d.id);
        const w = 300, h = Math.max(60, Math.round(w * (d.h || 9) / (d.w || 16)));
        const abajo = hermanos.reduce((m, x) => Math.max(m, (x.y || 0) + (x.h || h) + 24), video.y || 0);
        const id = 'it-' + sello + '-' + Math.floor(Math.random() * 99999);
        const nodo = {
          ...makeNewItem('image', Math.round((video.x || 0) + (video.w || 300) + 90), Math.round(hermanos.length ? abajo : (video.y || 0)), w, h, lang),
          id, src: d.src, name: 'fotograma-' + d.etiqueta.replace(':', 'm') + 's.png', fileType: 'png', naturalRatio: (d.w || 16) / (d.h || 9),
          showCaption: true,
          caption: { es: 'Fotograma ' + d.etiqueta, en: 'Frame ' + d.etiqueta },
          fotograma: { video: d.id, t: d.t },
        };
        const flecha = {
          id: 'cn-' + sello + '-' + Math.floor(Math.random() * 9999),
          fromEnd: { itemId: d.id }, toEnd: { itemId: id },
          bend: { x: 0, y: 0 }, isColorExplicit: false, label: d.etiqueta,
        };
        return { ...prev, [currentId]: { ...cv, items: [...cv.items, nodo], connectors: [...(cv.connectors || []), flecha] } };
      });
      window.playAudioTone && window.playAudioTone('create');
      window.showToast && window.showToast(window.t(`Fotograma de ${d.etiqueta} al lado del vídeo.`, `Frame at ${d.etiqueta} next to the video.`));
    };
    window.addEventListener('odi-fotograma-listo', llega);
    return () => window.removeEventListener('odi-fotograma-listo', llega);
  }, [currentId, lang]);
  const [menuEtiquetas, setMenuEtiquetas] = useStateCanvas(false);
  // Right click → Etiquetas… and Ctrl+Shift+E: choose the node and open its panel.
  const abreEtiquetas = (id) => {
    if (!id) return;
    setSelected(id);
    setTimeout(() => window.dispatchEvent(new CustomEvent('odi-panel-nodo', { detail: { id, pane: 'etiquetas' } })), 80);
  };
  const importaMdEnRef = useRefCanvas({ x: 0, y: 0 });
  const tituloDelLienzo = () => {
    const pick = (v) => (v && typeof v === 'object') ? (v[lang] || v.es || v.en || '') : (v || '');
    const proy = projects ? projects.find(p => p.id === projectId) : null;
    return pick(current.title) || pick(proy && proy.name) || 'Oddinote';
  };
  // The whole board as an image or PDF (src/exporta.js).
  const exportaTablero = async (formato) => {
    if (!window.OdiExporta || !surfaceRef.current) return;
    const titulo = window.pickLang(current.title, lang) || window.t('Tablero', 'Board');
    window.showToast && window.showToast(window.t('Preparando la exportación…', 'Preparing the export…'));
    try {
      await window.OdiExporta.tablero({ wrap: surfaceRef.current, items: current.items || [], titulo, formato });
      window.playAudioTone && window.playAudioTone('create');
    } catch (e) {
      console.warn('[Odinote] no se pudo exportar el tablero:', e);
      window.showToast && window.showToast(e && e.message === 'vacio'
        ? window.t('Este tablero está vacío: no hay nada que exportar.', 'This board is empty: there is nothing to export.')
        : window.t('No se pudo exportar el tablero.', 'The board could not be exported.'), 'error');
    }
  };

  const exportaMarkdown = () => {
    const M = window.OdiMarkdown;
    if (!M) return;
    const titulo = tituloDelLienzo();
    const md = M.lienzoAMd(canvases, currentId, titulo, lang);
    const url = URL.createObjectURL(new Blob([md], { type: 'text/markdown;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = M.nombreArchivo(titulo);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };
  const importaMarkdown = async (archivos) => {
    const M = window.OdiMarkdown;
    const lista = Array.from(archivos || []).filter(f => /\.(md|markdown|txt)$/i.test(f.name));
    if (!M || !lista.length) return;
    const p = importaMdEnRef.current;
    const nuevos = [];
    for (let i = 0; i < lista.length; i++) {
      const d = M.mdADoc(await lista[i].text(), lista[i].name);
      const it = makeNewItem('doc', p.x + i * 30, p.y + i * 30, undefined, undefined, lang);
      it.title = { es: d.titulo, en: d.titulo };
      it.body = { es: d.html, en: d.html };
      nuevos.push(it);
    }
    setCanvases(prev => {
      const c = prev[currentId];
      return { ...prev, [currentId]: { ...c, items: [...c.items, ...nuevos] } };
    });
    showToastCanvas(window.t(`Importados ${nuevos.length} documentos de Markdown`, `Imported ${nuevos.length} Markdown documents`));
  };

  // ── Giving back what was borrowed ──
  //
  // When the session ends, the other person's project leaves here: from the
  // screen, from the menu and from the disk. Before, everything stayed —their
  // notes, their images— and on top of that you were still INSIDE it, looking
  // at a canvas that no longer updated and that had no way to reconnect. It
  // looked like yours and it wasn't; the next day it was still in the menu,
  // dead.
  //
  // You are taken out to the menu, which is the honest thing: the visit is over.
  const sueltaPrestado = useCallbackCanvas((motivo) => {
    const prestado = prestadosRef.current;
    prestadosRef.current = null;
    if (!prestado || !prestado.ids.size) return;

    skipHistory.current = true;
    aplicandoRemotoRef.current = true;
    _setCanvases(prev => {
      const limpio = {};
      Object.keys(prev).forEach(id => { if (!prestado.ids.has(id)) limpio[id] = prev[id]; });
      ultimoEnviadoRef.current = limpio;
      return limpio;
    });
    if (prestado.raiz && setProjects) {
      setProjects(prev => prev.filter(p => p.id !== prestado.raiz));
    }
    showToastCanvas(motivo || window.t(
      'La sesión ha terminado. El proyecto era de la otra persona, así que no se queda aquí.',
      'The session ended. The project belonged to the other person, so it does not stay here.'
    ), 'error');
    // To the menu: the canvas you were viewing has just ceased to exist.
    setTimeout(() => { onHome && onHome(); }, 60);
  }, [onHome, setProjects]);

  const desconectaSesion = useCallbackCanvas(async () => {
    const s = sesionRef.current;
    sesionRef.current = null;
    setParticipantes([]);
    setCursoresAjenos({});
    // Outside the room, control returns to your own stuff: staying as "lector"
    // would leave your own canvas locked after hanging up.
    miRolRef.current = 'editor';
    setMiRol('editor');
    setEnSala(null);
    setCorte(null);
    // Leaving through the door also gives back what was borrowed. Otherwise
    // pressing "Salir de la sesión" was enough to keep someone else's project.
    sueltaPrestado();
    if (s) await s.cierra();
  }, [sueltaPrestado]);

  const conectaSesion = useCallbackCanvas(async ({ modo, codigo, nombre, rol, onProgreso }) => {
    if (sesionRef.current) await desconectaSesion();
    const callbacks = {
      onMensaje: recibeMensaje,
      onProgreso,
      onParticipantes: (lista) => setParticipantes(lista),
      onEstado: (estado, uid) => {
        if (estado === 'conectado') {
          // "Someone has joined" is only said by whoever holds the room. The guest
          // got it when HE came in, announcing his own arrival to himself.
          setCorte(null);
          if (modo === 'abrir') showToastCanvas(window.t('Alguien se ha unido a la sesión.', 'Someone joined the session.'));
          return;
        }

        if (estado === 'reconectando') {
          // A notice goes out, but without shouting every two seconds: it is so
          // it doesn't look like the program has hung, not to punish.
          setCorte('reconectando');
          const ahora = Date.now();
          if (ahora - avisoCorteRef.current > 8000) {
            avisoCorteRef.current = ahora;
            showToastCanvas(window.t('Se cortó la conexión. Reintentando…', 'Connection dropped. Retrying…'), 'error');
          }
          return;
        }

        // End of the road: either the host ended the session, or after several
        // attempts it couldn't come back. In both cases the visit is over.
        if (estado === 'terminada' || estado === 'perdida') {
          setCorte(null);
          const razon = estado === 'terminada'
            ? window.t('El anfitrión ha terminado la sesión.', 'The host ended the session.')
            : window.t('No se pudo recuperar la conexión con el anfitrión.', 'Could not get the connection back to the host.');
          // First what was borrowed is given back (with the real reason) and then
          // we hang up: the other way around, hanging up already gives it back
          // and the notice would show the generic text, without saying what
          // happened.
          sueltaPrestado(razon);
          desconectaSesion();
          return;
        }

        if (estado === 'desconectado' || estado === 'failed') {
          setCursoresAjenos(prev => { const n = { ...prev }; delete n[uid]; return n; });
        }
      },
      onError: (err) => {
        console.error('[SALA]', err);
        showToastCanvas(window.t('Error en la sesión en vivo: ' + err.message, 'Live session error: ' + err.message), 'error');
      },
      // What is sent to whoever joins: ONLY the shared project.
      //
      // Before, the whole state was sent, which includes all the other
      // projects of the person inviting. Sharing a board cannot mean handing
      // the rest of your things to whoever has the code.
      pideProyecto: () => {
        const todo = canvasesLiveRef.current;
        const solo = {};
        const visita = (id) => {
          const c = todo[id];
          if (!c || solo[id]) return;
          solo[id] = c;
          (c.items || []).forEach(it => {
            if (it.canvasId) visita(it.canvasId);
            (it.children || []).forEach(h => { if (h && h.canvasId) visita(h.canvasId); });
          });
        };
        visita(projectId);
        const proy = projects ? projects.find(p => p.id === projectId) : null;
        // This dump is the starting point: from here on only the differences
        // against IT travel.
        //
        // Without this line, the "last sent" mark was still the one from
        // before anyone joined, and the first change the host made —moving a
        // note— went out accompanied by the whole project again, images
        // included. Megabytes for each mouse nudge.
        ultimoEnviadoRef.current = todo;
        return {
          canvases: solo,
          raiz: projectId,
          proyecto: proy ? { id: proy.id, name: proy.name, emoji: proy.emoji, cover: proy.cover } : null,
        };
      },
    };
    const s = modo === 'abrir'
      ? await window.OdiRealtime.abreSala({ nombre, rol, callbacks })
      : await window.OdiRealtime.entraSala({ codigo, nombre, callbacks });
    sesionRef.current = s;
    // Whoever opens the room rules it; whoever joins starts able to edit and
    // the host will soon say if they actually come as a reader.
    miRolRef.current = 'editor';
    setMiRol('editor');
    setEnSala(s.esAnfitrion ? 'anfitrion' : 'invitado');
    setParticipantes(s.lista());
    ultimoEnviadoRef.current = canvasesLiveRef.current;
    return { codigo: s.codigo };
  }, [recibeMensaje, desconectaSesion, projectId]);

  // The share modal lives in app.jsx; control of it is left here, as is
  // already done with other pieces that need to talk across files.
  useEffectCanvas(() => {
    window.__odiVivo = {
      conecta: conectaSesion,
      desconecta: desconectaSesion,
      activa: () => !!sesionRef.current,
      codigo: () => sesionRef.current && sesionRef.current.codigo,
      participantes: () => participantes,
      diagnostico: () => sesionRef.current && sesionRef.current.diagnostico(),
      // The room's control. All of this only does anything if this is the machine
      // that opened it; on the guest's it returns `false` and nothing else happens.
      soyAnfitrion: () => !!(sesionRef.current && sesionRef.current.esAnfitrion),
      miUid: () => sesionRef.current && sesionRef.current.miUid,
      miRol: () => miRolRef.current,
      ponRol: (uid, r) => sesionRef.current && sesionRef.current.ponRol(uid, r),
      expulsa: (uid) => sesionRef.current && sesionRef.current.expulsa(uid),
      // Role the NEXT person to join will get. It is decided before handing out
      // the code, which is the moment when you know who you are giving it to.
      rolNuevos: () => (sesionRef.current ? sesionRef.current.rolNuevos() : 'editor'),
      ponRolNuevos: (r) => sesionRef.current && sesionRef.current.ponRolNuevos(r),
    };
    return () => { delete window.__odiVivo; };
  }, [conectaSesion, desconectaSesion, participantes]);

  // When the canvas is closed, we hang up.
  //
  // Before, not so: going back to the menu unmounted this screen but left the
  // session alive and ownerless, listening on Firebase and answering offers.
  // Whoever tried to join with that code connected to a ghost that would never
  // send them the project — and saw it as "I joined but nothing happens".
  //
  // A separate effect with an empty dependency list on purpose: the one above
  // is redone every time the participant list changes, and hanging up there
  // would cut the session every time someone joins.
  useEffectCanvas(() => () => {
    const s = sesionRef.current;
    sesionRef.current = null;
    if (s) { try { s.cierra(); } catch (e) {} }
  }, []);

  // A cursor that hasn't moved for ten seconds is someone who left without
  // notice (closed the laptop, the wifi dropped): it removes itself.
  useEffectCanvas(() => {
    if (!Object.keys(cursoresAjenos).length) return;
    const t = setInterval(() => {
      const corte = Date.now() - 10000;
      setCursoresAjenos(prev => {
        let cambio = false;
        const n = {};
        Object.keys(prev).forEach(k => {
          if (prev[k].visto > corte) n[k] = prev[k]; else cambio = true;
        });
        return cambio ? n : prev;
      });
    }, 4000);
    return () => clearInterval(t);
  }, [cursoresAjenos]);


  useEffectCanvas(() => {
    if (canvases[currentId]) return;
    setCanvases(prev => ({
      ...prev,
      [currentId]: {
        title: { es: 'Sin titulo', en: 'Untitled' },
        items: [],
        connectors: [],
      },
    }));
  // eslint-disable-next-line
  }, [currentId]);

  const [pan, setPan] = useStateCanvas({ x: 40, y: 20 });
  // Space bar: while it is pressed, dragging moves the canvas, like the middle
  // button. In a ref as well as in state because those who query it are mouse
  // handlers, which are not recreated on every render.
  const espacioRef = useRefCanvas(false);
  const [espacio, setEspacio] = useStateCanvas(false);
  const [paneando, setPaneando] = useStateCanvas(false);
  // On a phone, at 100% an ordinary note (300px) takes up 80% of the width and
  // you can't see anything around it. Canvases without a saved camera open
  // zoomed out to give context; zooming in is a pinch.
  const [scale, setScale] = useStateCanvas(defaultScale);
  const [showBgSelector, setShowBgSelector] = useStateCanvas(false);
  // Node the arrow being dragged right now would land on.
  const [linkTargetId, setLinkTargetId] = useStateCanvas(null);
  // When creating a note, the desktop opens the editor right away. On the
  // phone that chained three things at once (new node + zoom jump + keyboard)
  // and it was exactly what felt out of control: now it is created selected
  // and you start writing with a double tap, whenever you want.
  const skipAutoEdit = () => !!(window.odiIsMobile && window.odiIsMobile());
  const [windowSize, setWindowSize] = useStateCanvas({ w: window.innerWidth, h: window.innerHeight });
  useEffectCanvas(() => {
    const handleResize = () => {
      setWindowSize({ w: window.innerWidth, h: window.innerHeight });
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Refs to always have the latest pan, scale, and currentId in cleanup effects
  const panRef = useRefCanvas(pan);
  panRef.current = pan;
  const scaleRef = useRefCanvas(scale);
  scaleRef.current = scale;
  const currentIdRef = useRefCanvas(currentId);
  currentIdRef.current = currentId;

  const camaraForzadaRef = useRefCanvas(null);
  // Load saved camera when currentId changes
  // Before painting (useLayoutEffect): with useEffect, ONE frame was painted
  // with the new board using the previous camera and then it jumped. It was
  // especially noticeable when switching panels in split screen ("it jumps").
  React.useLayoutEffect(() => {
    setCroppingId(null);
    const saved = canvases[currentId];
    // When switching to edit a split-screen panel, what that panel was
    // showing (activaPanel).
    const forzada = camaraForzadaRef.current;
    camaraForzadaRef.current = null;
    if (forzada && forzada.cid === currentId) {
      setPan(forzada.pan);
      setScale(forzada.scale);
    } else if (saved && saved.pan && saved.scale !== undefined) {
      // If the canvas already has a saved camera it is respected as is, also on
      // mobile: it is the zoom the user left set.
      setPan(saved.pan);
      setScale(saved.scale);
    } else {
      setPan({ x: 40, y: 20 });
      setScale(defaultScale());
    }
  // eslint-disable-next-line
  }, [currentId]);

  // Clear selection and editing states on canvas level change to prevent crashes/inconsistencies
  useEffectCanvas(() => {
    setSelected(null);
    setSelectedIds([]);
    setSelectedConn(null);
    setEditing(null);
    setEditingChildState(null);
    setContextMenu(null);
    setShowBgSelector(false);
  }, [currentId]);

  // Save the camera when navigating away from currentId or when unmounting Canvas
  useEffectCanvas(() => {
    const cid = currentId;
    return () => {
      const p = panRef.current;
      const s = scaleRef.current;
      if (cid) {
        // Save to local copy
        _setCanvases(prev => {
          const existing = prev[cid];
          if (!existing) return prev;
          return {
            ...prev,
            [cid]: {
              ...existing,
              pan: p,
              scale: s
            }
          };
        });
        // Save to parent copy directly so it's not lost on unmount!
        if (setExtCanvasesRef.current) {
          setExtCanvasesRef.current(prev => {
            const existing = prev[cid];
            if (!existing) return prev;
            return {
              ...prev,
              [cid]: {
                ...existing,
                pan: p,
                scale: s
              }
            };
          });
        }
      }
    };
  }, [currentId]);

  const [selected, setSelected] = useStateCanvas(null);
  const [selectedIds, setSelectedIds] = useStateCanvas([]); // multi-select (rect drag)
  const [marquee, setMarquee] = useStateCanvas(null); // {x, y, w, h} in canvas coords while drag-selecting
  const [selectedConn, setSelectedConn] = useStateCanvas(null);
  const [connLabelOpen, setConnLabelOpen] = useStateCanvas(false); // connector label input open
  const [editing, setEditing] = useStateCanvas(null);
  // Which node is open for typing, queryable from a keyboard handler (which
  // is not recreated on every render).
  const editingRef = useRefCanvas(null);
  editingRef.current = editing;
  const [captionFocusId, setCaptionFocusId] = useStateCanvas(null); // node whose rich caption ("leyenda") is focused
  const [zOrder, setZOrder] = useStateCanvas([]); // node ids in the order they were last touched (last = top layer)
  const [search, setSearch] = useStateCanvas('');

  // ── The canvas search, folded on mobile ──
  //
  // On a phone the bar took up the whole top width at all times, for something
  // used once in a while. Folded it is just a magnifier; you tap it and it
  // opens, you tap outside (or the magnifier again) and it closes, as in Windows.
  //
  // On desktop nothing changes: there is plenty of room and having it always
  // in view is what gets it used.
  const [buscadorAbierto, setBuscadorAbierto] = useStateCanvas(false);
  const buscadorRef = useRefCanvas(null);
  const buscadorInputRef = useRefCanvas(null);

  useEffectCanvas(() => {
    if (!buscadorAbierto) return;
    if (buscadorInputRef.current) buscadorInputRef.current.focus();
    // Tapping outside closes it. In capture, to find out even if whoever
    // receives the tap stops it (the canvas stops propagating almost everything).
    const fuera = (e) => {
      if (buscadorRef.current && !buscadorRef.current.contains(e.target)) setBuscadorAbierto(false);
    };
    document.addEventListener('pointerdown', fuera, true);
    return () => document.removeEventListener('pointerdown', fuera, true);
  }, [buscadorAbierto]);
  const [activeTool, setActiveTool] = useStateCanvas(null);
  const [contextMenu, setContextMenu] = useStateCanvas(null);
  const [docOpen, setDocOpen] = useStateCanvas(null); // { id, colId? }
  const [fileOpen, setFileOpen] = useStateCanvas(null); // { id } — file viewer modal

  // connector being drawn (preview)
  const [pendingConn, setPendingConn] = useStateCanvas(null); // {fromId, fromAnchor, mx, my} or {fromX,fromY,...}
  // drop target column for current item drag
  const [dropTargetCol, setDropTargetCol] = useStateCanvas(null);
  const [dropTargetTodo, setDropTargetTodo] = useStateCanvas(null);

  // drag-to-create preview
  const [dragCreate, setDragCreate] = useStateCanvas(null); // { x,y,w,h, sx,sy }
  // tool ghost (drag-from-toolbar)
  const [toolGhost, setToolGhost] = useStateCanvas(null);

  // undo stack
  const [history, setHistory] = useStateCanvas([]);
  const [historyIdx, setHistoryIdx] = useStateCanvas(-1);
  // The real state; to change it, use setCroppingId (further down, after
  // updateItem), which also opens and fits the image's box.
  const [croppingId, setCroppingIdEstado] = useStateCanvas(null);
  const croppingIdRef = useRefCanvas(null);
  croppingIdRef.current = croppingId;

  // ── Drawing mode ──
  //
  // It works like cropping an image: a node enters its own mode, the left bar
  // switches to its tools and the rest of the canvas steps aside. The
  // difference is that here you work on a COPY (the session): so "Descartar"
  // is free and everything drawn enters the general history as a single step
  // on saving.
  const [drawingId, setDrawingId] = useStateCanvas(null);
  const [fogonazo, setFogonazo] = useStateCanvas(false);
  const [drawSession, setDrawSession] = useStateCanvas(null); // { strokes, past, future }
  const [drawTool, setDrawTool] = useStateCanvas('pen');      // pen | move | eraser
  const [drawColor, setDrawColor] = useStateCanvas('#E6544F');
  const [drawWidth, setDrawWidth] = useStateCanvas(4);
  const [drawPressureMode, setDrawPressureMode] = useStateCanvas('auto');
  // The stabilizer (0 off … 3 strong): the "rope" of draw.js. It is a habit of
  // whoever draws (with mouse or pen), so it is remembered on the machine and
  // doesn't go in the project.
  const [drawEstabilizador, setDrawEstabilizadorEstado] = useStateCanvas(() => {
    try { const n = parseInt(localStorage.getItem('odinote.dibujo_estabilizador') || '0', 10); return n >= 0 && n <= 3 ? n : 0; } catch (e) { return 0; }
  });
  const setDrawEstabilizador = (n) => {
    setDrawEstabilizadorEstado(n);
    try { localStorage.setItem('odinote.dibujo_estabilizador', String(n)); } catch (e) {}
  };
  const [selectedStrokeId, setSelectedStrokeId] = useStateCanvas(null);

  // The grid: the snap and its step (src/cuadricula.js, GitHub discussion 12).
  // The state repaints the background and the button; the ref is read by the
  // gestures, which live in closures made on press and would see a stale value
  // if it were changed in the middle of a drag (Ctrl+').
  const [cuadricula, setCuadricula] = useStateCanvas(() => window.OdiCuadricula ? window.OdiCuadricula.lee() : { iman: false, paso: 22 });
  const cuadriculaRef = useRefCanvas(cuadricula);
  cuadriculaRef.current = cuadricula;
  useEffectCanvas(() => {
    const C = window.OdiCuadricula;
    if (!C) return;
    const al = (e) => setCuadricula((e && e.detail) || C.lee());
    window.addEventListener(C.EVENTO, al);
    return () => window.removeEventListener(C.EVENTO, al);
  }, []);
  // Does this gesture snap? With the snap on and Alt not pressed; never in the
  // view-only link (nothing moves there, but just in case).
  const imanActivo = (ev) => !soloVer && !!window.OdiCuadricula && window.OdiCuadricula.activa(cuadriculaRef.current, ev);
  const pasoCuadricula = () => (cuadriculaRef.current && cuadriculaRef.current.paso) || 22;
  const alternaIman = () => {
    const C = window.OdiCuadricula;
    if (!C) return;
    const n = C.guarda({ iman: !(cuadriculaRef.current && cuadriculaRef.current.iman) });
    window.playAudioTone && window.playAudioTone('click');
    window.showToast && window.showToast(n.iman
      ? window.t('Imán de la cuadrícula encendido. Mantén Alt para colocar libre.', 'Snap to grid on. Hold Alt to place freely.')
      : window.t('Imán de la cuadrícula apagado.', 'Snap to grid off.'));
  };

  // alignment guides and dragged task ghost
  const [guides, setGuides] = useStateCanvas(null);
  const [draggedTask, setDraggedTask] = useStateCanvas(null);
  const skipHistory = useRefCanvas(false);

  const surfaceRef = useRefCanvas(null);
  // What measures the same on screen at any zoom (the handles, the
  // connection points, the lock, the crop, the ▶ of the code) reads
  // --handle-scale (grows up to triple when zooming out) and --handle-libre
  // (the same calculation without a cap, for the rotate handle and the crop
  // ones; zoom doesn't go below 20 %, so it never exceeds 5). They go INLINE on
  // the containers of those handles and not on the surface: there they were
  // inherited by every element of every node, and each zoom step recalculated
  // the style of the entire page (with 500 nodes, 38,000 elements). The nodes
  // that carry handles INSIDE their content (column, image, code) carry them
  // on their box: see TIPOS_CON_TIRADORES.
  const varsTiradoresRef = useRefCanvas({});
  const ctxMenuRef = useRefCanvas(null); // right-click menu element (for edge-flip positioning)
  const pasteIntRef = useRefCanvas(null);
  // Last known mouse position (screen coords) — used to paste copied nodes where the cursor is
  const lastMouseRef = useRefCanvas({ x: 0, y: 0 });

  // Track interaction order: the node touched last goes to the end (top layer) and the
  // previously-touched nodes keep their relative stacking. Untouched nodes stay at the bottom.
  useEffectCanvas(() => {
    if (selected) setZOrder(prev => [...prev.filter(id => id !== selected), selected]);
  }, [selected]);

  // Rich captions ("leyendas") report focus/blur via these globals so the caption
  // format sidebar can appear next to them without threading props into every node.
  useEffectCanvas(() => {
    window.__odiCaptionFocus = (id) => setCaptionFocusId(id);
    window.__odiCaptionBlur  = () => setCaptionFocusId(null);
    return () => { delete window.__odiCaptionFocus; delete window.__odiCaptionBlur; };
  }, []);

  // ───── History ─────
  // Last recorded snapshot: avoids saving identical states (automatic
  // micro-adjustments, such as recalculating a note's height, produced
  // invisible entries and made Ctrl+Z "do nothing" visibly).
  const lastSnapRef = useRefCanvas(null);
  const historyTimerRef = useRefCanvas(null);

  // Mirrors in refs to be able to read/update the history synchronously
  const historyRef = useRefCanvas([]);
  const historyIdxRef = useRefCanvas(-1);
  historyRef.current = history;
  historyIdxRef.current = historyIdx;
  // Live canvas state (avoids reading stale data from an old closure)
  const canvasesLiveRef = useRefCanvas(canvases);
  canvasesLiveRef.current = canvases;

  // ── Undo ──
  //
  // Someone who tried 1.2.0 said it clearly: Ctrl+Z undid "the tiniest thing",
  // and sometimes seemed to do nothing. Two causes:
  //
  //  · Invisible steps. The snapshot carried the transient fields (_new,
  //    _dragging…) and the automatic adjustments (the height a note sets for
  //    itself while typing) entered as steps of their own: the first Ctrl+Z
  //    undid that, which can't be seen, and it seemed not to work. Now the
  //    snapshot goes without the transient fields (sinMomento), and whatever
  //    touches the same nodes goes into the same step (below).
  //  · Tiny steps. Every half-second pause was a step: one sentence was six
  //    Ctrl+Z. Now changes to THE SAME NODES without a pause longer than 1.5 s
  //    are merged into one step: what you type in one go is undone at once.
  //    Touching another node always starts a new step.
  const sinMomento = (k, v) => (k && k.charCodeAt(0) === 95 /* _ */ ? undefined : v);
  const instantanea = (obj) => JSON.stringify(obj, sinMomento);
  // Each step saves only the canvases of THIS project (its root and whatever
  // is reachable from it, also the boards inside a column). Before, it saved
  // all of those of all projects: with a normal vault, 1.3 MB and 17 ms per
  // step, and a Ctrl+Z could restore to its earlier state another project that
  // had changed in the meantime (Drive, a live room).
  const lienzosDelProyecto = (todos) => {
    const out = {};
    const visita = (id) => {
      const c = todos && todos[id];
      if (!c || out[id]) return;
      out[id] = c;
      (c.items || []).forEach(it => {
        if (it.canvasId) visita(it.canvasId);
        (it.children || []).forEach(h => { if (h && h.canvasId) visita(h.canvasId); });
      });
    };
    visita(projectId);
    return out;
  };
  // Which nodes (or arrows, or canvases) changed between two states. Nodes
  // that aren't touched keep their object, so comparing references is enough.
  // Additions and removals (nodes appearing or disappearing) are marked
  // separately: a step that creates or deletes never merges with another
  // (creating a note and typing in it are two Ctrl+Z, not one that takes the
  // whole note away).
  const queCambio = (antes, ahora) => {
    const ids = new Set();
    ids.altas = false;
    if (!antes || !ahora) return ids;
    for (const cid of new Set([...Object.keys(antes), ...Object.keys(ahora)])) {
      const a = antes[cid], b = ahora[cid];
      if (a === b) continue;
      if (!a || !b) { ids.add('lienzo:' + cid); ids.altas = true; continue; }
      if (a.connectors !== b.connectors) ids.add('flechas:' + cid);
      const previos = new Map((a.items || []).map(i => [i.id, i]));
      for (const it of (b.items || [])) {
        if (!previos.has(it.id)) ids.altas = true;
        if (previos.get(it.id) !== it) ids.add(it.id);
        previos.delete(it.id);
      }
      for (const id of previos.keys()) { ids.add(id); ids.altas = true; }
    }
    return ids;
  };
  const JUNTAR_MS = 1500;
  // The state of the last saved step (to know what changed since) and what it
  // was about and when it last changed (to know whether to merge).
  const ultimoObjRef = useRefCanvas(null);
  const ultimoPasoRef = useRefCanvas(null);   // { ids, ultimoCambio } o null
  const primerCambioRef = useRefCanvas(0);
  const ultimoCambioRef = useRefCanvas(0);
  const pendienteRef = useRefCanvas(null);    // what is waiting for its pause: { snap, obj }
  // The adjustments the app makes on its own right after undo, redo, opening
  // the canvas or CREATING nodes (a note that measures its height on appearing)
  // are NOT steps: before they entered as a new one and also wiped out redo, so
  // Ctrl+Y didn't bring back what was undone and the next Ctrl+Z only undid
  // that height. With a template it was crystal clear: the first Ctrl+Z did
  // nothing visible. If there has been neither a key nor a click since then,
  // they are put into the current step.
  const restauradoEnRef = useRefCanvas(Date.now());
  const ultimaEntradaRef = useRefCanvas(0);
  useEffectCanvas(() => {
    const apunta = () => { ultimaEntradaRef.current = Date.now(); };
    // beforeinput too: dictation, the on-screen keyboard or pasting from the
    // menu write without keydown, and what was typed slipped into the step
    // that created the note (Ctrl+Z left the note with the first thing typed).
    const EVENTOS = ['pointerdown', 'keydown', 'beforeinput'];
    EVENTOS.forEach(ev => document.addEventListener(ev, apunta, true));
    return () => EVENTOS.forEach(ev => document.removeEventListener(ev, apunta, true));
  }, []);

  const pushHistory = useCallbackCanvas((snap, obj) => {
    if (lastSnapRef.current === snap) return; // no real changes
    // Not a step equal to the one already in the history: two Ctrl+Z in a row
    // that did nothing (seen by the bot after creating a to-do and after the lock).
    if (historyRef.current[historyIdxRef.current] === snap) { lastSnapRef.current = snap; if (obj) ultimoObjRef.current = obj; return; }
    const cambio = obj ? queCambio(ultimoObjRef.current, obj) : new Set();
    const ids = [...cambio].sort().join('|');
    const soloModifica = !cambio.altas;
    const paso = ultimoPasoRef.current;
    const juntar = !!(paso && ids && paso.ids === ids && paso.soloModifica && soloModifica &&
      primerCambioRef.current - paso.ultimoCambio < JUNTAR_MS &&
      historyIdxRef.current >= 1 && historyIdxRef.current === historyRef.current.length - 1);
    lastSnapRef.current = snap;
    if (obj) ultimoObjRef.current = obj;
    let cut;
    if (juntar) {
      // The same step, with the latest: Ctrl+Z goes back to how it was before
      // starting, not to half-typed.
      cut = historyRef.current.slice();
      cut[cut.length - 1] = snap;
    } else {
      cut = historyRef.current.slice(0, historyIdxRef.current + 1);
      cut.push(snap);
      if (cut.length > 50) cut.shift();
    }
    // The first state (the starting one) never merges with anything.
    ultimoPasoRef.current = cut.length > 1 ? { ids, soloModifica, ultimoCambio: ultimoCambioRef.current || Date.now() } : null;
    primerCambioRef.current = 0;
    historyRef.current = cut;
    historyIdxRef.current = cut.length - 1;
    setHistory(cut);
    setHistoryIdx(cut.length - 1);
  }, []);

  // Changes are recorded after a half-second pause (and then, if they touch
  // the same thing as the previous step without a long pause, they merge with it).
  useEffectCanvas(() => {
    if (skipHistory.current) { skipHistory.current = false; return; }
    // While dragging, stretching or rotating, every frame changes the state,
    // and the snapshot is a JSON of ALL the canvases (the bot measured 1.3 MB
    // and 17 ms each): dragging several nodes stuttered just because of this.
    // On release, the drag makes its final change and that one is recorded.
    if (document.body.classList.contains('odi-busy')) return;
    const obj = lienzosDelProyecto(canvases);
    const snap = instantanea(obj);
    // The first snapshot is saved immediately (the canvas's base state)
    if (lastSnapRef.current === null) { pushHistory(snap, obj); return; }
    if (snap === lastSnapRef.current) {
      // It has gone back to how it was in the last step (a height that grows
      // when choosing a node and returns when releasing it): what was waiting
      // for its pause no longer exists, and recording it left a phantom step.
      if (historyTimerRef.current) { clearTimeout(historyTimerRef.current); historyTimerRef.current = null; pendienteRef.current = null; }
      return;
    }
    const ahora = Date.now();
    // An adjustment made only by the app after undo/redo/open: into the current step.
    if (ahora - restauradoEnRef.current < 1500 && ultimaEntradaRef.current < restauradoEnRef.current &&
        historyIdxRef.current >= 0 && !historyTimerRef.current) {
      const cut = historyRef.current.slice();
      cut[historyIdxRef.current] = snap;
      historyRef.current = cut;
      lastSnapRef.current = snap;
      ultimoObjRef.current = obj;
      setHistory(cut);
      return;
    }
    // Creating or deleting nodes is recorded RIGHT AWAY, as a step of its own:
    // with the pause, a freshly placed note and the first thing typed in it
    // ended up in the same step, and Ctrl+Z took the whole note away.
    if (queCambio(ultimoObjRef.current, obj).altas) {
      if (historyTimerRef.current) { clearTimeout(historyTimerRef.current); historyTimerRef.current = null; }
      // What was waiting for its pause goes first, in its own step.
      const pend = pendienteRef.current;
      pendienteRef.current = null;
      if (pend && pend.snap !== lastSnapRef.current) pushHistory(pend.snap, pend.obj);
      if (!primerCambioRef.current) primerCambioRef.current = ahora;
      ultimoCambioRef.current = ahora;
      pushHistory(snap, obj);
      // What is measured only in the next second and a half, into the same step.
      restauradoEnRef.current = ahora;
      return;
    }
    if (!primerCambioRef.current) primerCambioRef.current = ahora;
    ultimoCambioRef.current = ahora;
    if (historyTimerRef.current) clearTimeout(historyTimerRef.current);
    pendienteRef.current = { snap, obj };
    historyTimerRef.current = setTimeout(() => {
      historyTimerRef.current = null;
      pendienteRef.current = null;
      pushHistory(snap, obj);
    }, 450);
  // eslint-disable-next-line
  }, [canvases]);

  const applySnapshot = (idx) => {
    const snapStr = historyRef.current[idx];
    if (snapStr == null) return;
    skipHistory.current = true;
    lastSnapRef.current = snapStr;
    historyIdxRef.current = idx;
    setHistoryIdx(idx);
    const obj = JSON.parse(snapStr);
    // After undo or redo nothing merges with that step: whatever is done next
    // is a new step.
    ultimoObjRef.current = obj;
    ultimoPasoRef.current = null;
    primerCambioRef.current = 0;
    restauradoEnRef.current = Date.now();
    // Where something changes. If it is not in the canvas being viewed, we go
    // there: the bot saw that, inside a board, Ctrl+Z undid things in the outer
    // canvas with nothing visible, and it seemed to do nothing (or to delete
    // something at random).
    const antes = lienzosDelProyecto(canvasesLiveRef.current);
    const cambiados = Object.keys(Object.assign({}, antes, obj)).filter(id =>
      !antes[id] || !obj[id] || instantanea(antes[id]) !== instantanea(obj[id]));
    _setCanvases(prev => {
      const next = { ...prev };
      const delProyecto = lienzosDelProyecto(prev);
      Object.keys(delProyecto).forEach(id => { if (!obj[id]) delete next[id]; });
      return Object.assign(next, obj);
    });
    if (cambiados.length && !cambiados.includes(currentId)) {
      const destino = cambiados.find(id => obj[id]);
      const camino = destino ? caminoHasta(obj, destino) : null;
      if (camino) setStack(camino);
    }
  };
  // The path of boards from the project's root down to a canvas.
  const caminoHasta = (lienzos, destino) => {
    const busca = (id, camino) => {
      if (id === destino) return camino;
      const c = lienzos[id];
      if (!c) return null;
      for (const it of (c.items || [])) {
        const hijos = [it, ...(it.children || [])];
        for (const h of hijos) {
          if (h && h.canvasId && !camino.includes(h.canvasId)) {
            const r = busca(h.canvasId, [...camino, h.canvasId]);
            if (r) return r;
          }
        }
      }
      return null;
    };
    return busca(projectId, [projectId]);
  };

  const undo = () => {
    if (historyTimerRef.current) { clearTimeout(historyTimerRef.current); historyTimerRef.current = null; }
    pendienteRef.current = null;
    // Flush changes not yet recorded (e.g. what was just typed) so this Ctrl+Z
    // can undo them instead of losing them. Also those that arrived silently (an
    // automatic height): without this, Ctrl+Z spent its keypress undoing them,
    // which can't be seen.
    const vivo = lienzosDelProyecto(canvasesLiveRef.current);
    const live = instantanea(vivo);
    if (live !== lastSnapRef.current) {
      if (!primerCambioRef.current) primerCambioRef.current = Date.now();
      ultimoCambioRef.current = Date.now();
      pushHistory(live, vivo);
    }
    if (historyIdxRef.current <= 0) return;
    applySnapshot(historyIdxRef.current - 1);
  };
  const redo = () => {
    if (historyTimerRef.current) { clearTimeout(historyTimerRef.current); historyTimerRef.current = null; }
    pendienteRef.current = null;
    if (historyIdxRef.current >= historyRef.current.length - 1) return;
    applySnapshot(historyIdxRef.current + 1);
  };

  // ───── On the phone: two fingers undo, three redo ─────
  // A short tap with two fingers that don't move is "undo"; with three,
  // "redo", as in Procreate and the iPad's drawing apps. If the fingers move
  // it is a pinch or a drag and doesn't count. Undo stays at the top for those
  // who don't know the gesture.
  const gestosRef = useRefCanvas({});
  gestosRef.current = { undo, redo };
  useEffectCanvas(() => {
    const el = surfaceRef.current;
    if (!el) return;
    let toque = null;
    const empieza = (e) => {
      if (e.touches.length < 2) { toque = null; return; }
      const pts = [...e.touches].map(t => ({ id: t.identifier, x: t.clientX, y: t.clientY }));
      if (!toque) toque = { t0: Date.now(), dedos: e.touches.length, pts, movido: false };
      else { toque.dedos = Math.max(toque.dedos, e.touches.length); toque.pts = toque.pts.concat(pts.filter(p => !toque.pts.some(q => q.id === p.id))); }
    };
    const mueve = (e) => {
      if (!toque) return;
      for (const t of e.touches) {
        const p = toque.pts.find(q => q.id === t.identifier);
        if (p && Math.hypot(p.x - t.clientX, p.y - t.clientY) > 14) toque.movido = true;
      }
    };
    const acaba = (e) => {
      if (!toque || e.touches.length > 0) return;
      const corto = Date.now() - toque.t0 < 320;
      if (corto && !toque.movido) {
        if (toque.dedos === 2) gestosRef.current.undo();
        else if (toque.dedos >= 3) gestosRef.current.redo();
        if (navigator.vibrate) { try { navigator.vibrate(8); } catch (err) {} }
      }
      toque = null;
    };
    el.addEventListener('touchstart', empieza, { passive: true });
    el.addEventListener('touchmove', mueve, { passive: true });
    el.addEventListener('touchend', acaba, { passive: true });
    el.addEventListener('touchcancel', acaba, { passive: true });
    return () => {
      el.removeEventListener('touchstart', empieza);
      el.removeEventListener('touchmove', mueve);
      el.removeEventListener('touchend', acaba);
      el.removeEventListener('touchcancel', acaba);
    };
  }, []);

  // ───── Reset state on canvas change ─────
  useEffectCanvas(() => {
    setSelected(null);
    setSelectedIds([]);
    setSelectedConn(null);
    setConnLabelOpen(false);
    setEditing(null);
    setContextMenu(null);
    setPendingConn(null);
    setDropTargetCol(null);
  }, [currentId]);

  // ───── Auto-clear _new flags so dragging doesn't replay animation ─────
  useEffectCanvas(() => {
    const hasNew = current?.items?.some(i => i._new);
    if (!hasNew) return;
    const t = setTimeout(() => {
      skipHistory.current = true;
      _setCanvases(prev => {
        const c = prev[currentId];
        if (!c) return prev;
        return { ...prev, [currentId]: { ...c, items: c.items.map(it => it._new ? { ...it, _new: false } : it) } };
      });
    }, 300);
    return () => clearTimeout(t);
  }, [current?.items, currentId]);

  // The nodes are memoized and are not painted again on every zoom step:
  // whoever needs to know (the gallery, to request its thumbnails at screen
  // size) listens to this notice.
  useEffectCanvas(() => {
    window.odiZoomActual = scale;
    window.dispatchEvent(new CustomEvent('odi-zoom', { detail: scale }));
  }, [scale]);

  // ───── Wheel pan/zoom ─────
  useEffectCanvas(() => {
    const el = surfaceRef.current;
    if (!el) return;
    let zoomCrudo = null;
    const onWheel = (e) => {
      const target = e.target;
      const isScrollable = (element) => {
        if (!element || element === el) return false;
        if (element.tagName === 'IFRAME') return true;
        const style = window.getComputedStyle(element);
        const overflowY = style.overflowY || '';
        const overflowX = style.overflowX || '';
        const isScrollableY = (overflowY === 'auto' || overflowY === 'scroll') && element.scrollHeight > element.clientHeight;
        const isScrollableX = (overflowX === 'auto' || overflowX === 'scroll') && element.scrollWidth > element.clientWidth;
        if (isScrollableY || isScrollableX) return true;
        return isScrollable(element.parentElement);
      };
      if (isScrollable(target)) {
        return; // Allow native scroll / pan / zoom behavior inside the iframe/scrollable area
      }

      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const rect = el.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        const delta = -e.deltaY * 0.0015;
        setScale(s => {
          // The zoom is rounded to steps of 0.05, but what the wheel asks for is
          // accumulated without rounding: a trackpad's pinch sends such tiny
          // steps (deltaY of 4 or 10) that, rounded each on its own, at 100 %
          // it always stayed at 100 % (seen by the bot).
          const base = (zoomCrudo != null && Math.abs(Math.round(zoomCrudo * 20) / 20 - s) < 1e-6) ? zoomCrudo : s;
          const raw = Math.min(2.5, Math.max(0.2, base * (1 + delta)));
          zoomCrudo = raw;
          const ns = Math.round(raw * 20) / 20;
          if (ns === s) return s;
          setPan(p => ({ x: mx - (mx - p.x) * (ns / s), y: my - (my - p.y) * (ns / s) }));
          return ns;
        });
      } else {
        e.preventDefault();
        setPan(p => ({ x: p.x - e.deltaX, y: p.y - e.deltaY }));
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });

    // Safety net: if something (keyboard focus, scrollIntoView, etc.) scrolls
    // the canvas or its ancestors, we reset it to 0 so nothing "moves" the
    // interface up or throws off the zoom/pan coordinates.
    const resetScroll = () => {
      let node = el;
      while (node) {
        if (node.scrollTop || node.scrollLeft) { node.scrollTop = 0; node.scrollLeft = 0; }
        node = node.parentElement;
      }
    };
    const scrollTargets = [];
    let n = el;
    while (n) { scrollTargets.push(n); n = n.parentElement; }
    scrollTargets.forEach(t => t.addEventListener('scroll', resetScroll, { passive: true }));

    return () => {
      el.removeEventListener('wheel', onWheel);
      scrollTargets.forEach(t => t.removeEventListener('scroll', resetScroll));
    };
  }, []);

  // Who links to the selected node. It is only recalculated when the
  // selection or the content changes, not on every render: it walks all the
  // projects.
  const backlinksForSelected = useMemoCanvas(() => {
    if (!selected || !window.OdiLinks) return [];
    try {
      return window.OdiLinks.backlinksFor({
        projects: projects || [], canvases, targetItemId: selected, lang,
      });
    } catch (e) { return []; }
  }, [selected, canvases, projects, lang]);

  // ───── Jump from the global search ─────
  // Descends the chain of boards down to the result's canvas, centers the node
  // and highlights it for a moment. Without this, finding something buried four
  // levels deep would be useless: you'd know where it is but not how to get there.
  const [jumpHighlight, setJumpHighlight] = useStateCanvas(null);
  useEffectCanvas(() => {
    if (!jumpTarget || jumpTarget.projectId !== projectId) return;
    const trail = (jumpTarget.trailIds && jumpTarget.trailIds.length)
      ? jumpTarget.trailIds
      : [projectId];
    // If the jump came from a link inside a document, it has to be closed:
    // otherwise the view travels behind and the document keeps covering it, so
    // it looks like nothing happened.
    setDocOpen(null);
    setFileOpen(null);
    setStack(trail);

    // A breather so the destination canvas is already mounted and measured
    // before calculating where the node is.
    const t = setTimeout(() => {
      const canvas = canvases[jumpTarget.canvasId];
      const item = canvas && (canvas.items || []).find(i => i.id === jumpTarget.itemId);
      const el = surfaceRef.current;
      if (item && el) {
        const rect = el.getBoundingClientRect();
        const def = defaultDims(item.type);
        const w = item.w !== undefined ? item.w : def.w;
        const h = item.h !== undefined ? item.h : def.h;
        const s = scaleRef.current || 1;
        setPan({
          x: rect.width / 2 - (item.x + w / 2) * s,
          y: rect.height / 2 - (item.y + h / 2) * s,
        });
        setSelected(item.id);
      }
      setJumpHighlight(jumpTarget.itemId);

      // After moving the camera abruptly, the browser reuses the image it had
      // already rasterized of the transformed layer and it looks blurry until
      // something forces a repaint (that's why it got fixed by moving the canvas
      // by hand). This one-thousandth nudge forces it to redraw sharply.
      if (el) {
        el.style.willChange = 'transform';
        requestAnimationFrame(() => {
          requestAnimationFrame(() => { if (el) el.style.willChange = ''; });
        });
      }
    }, 60);

    const clear = setTimeout(() => setJumpHighlight(null), 3400);
    return () => { clearTimeout(t); clearTimeout(clear); };
  }, [jumpTarget && jumpTarget.nonce]);

  // ───── Touch gestures on the canvas ─────
  // touch.js translates a finger into mouse events for everything else
  // (dragging nodes, handles, connectors…), but it steps aside on the empty
  // canvas: here a finger means PAN. Drawing a marquee with a finger would be
  // useless and would leave the canvas immobile, which is exactly what makes
  // it hard to use on mobile today. Two fingers = pinch zoom, as in any map.
  useEffectCanvas(() => {
    const el = surfaceRef.current;
    if (!el) return;

    let mode = null;      // 'pan' | 'pinch' | 'recuadro' | null
    let start = null;
    let moved = false;
    let longPress = null;
    let ultimo = null;    // where the finger is while the box is drawn

    // The selection box is driven by the same code as the mouse one
    // (onSurfaceMouseDown and its mousemove/mouseup on window): here it is just
    // sent those same events with the finger's position.
    const raton = (tipo, x, y, destino) => (destino || window).dispatchEvent(new MouseEvent(tipo, {
      bubbles: true, cancelable: true, view: window, clientX: x, clientY: y,
      button: 0, buttons: tipo === 'mouseup' ? 0 : 1, detail: 1,
    }));
    const sueltaRecuadro = () => {
      if (mode !== 'recuadro') return;
      if (ultimo) raton('mouseup', ultimo.x, ultimo.y);
      mode = null;
      ultimo = null;
    };

    const clearLong = () => { if (longPress) { clearTimeout(longPress); longPress = null; } };
    const gap = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);

    const isBareSurface = (target) => {
      if (!target) return false;
      if (el.classList.contains('placing') || el.classList.contains('linking')) return false;
      if (target === el) return true;
      const cl = target.classList;
      return !!cl && (cl.contains('canvas-surface') || cl.contains('canvas-content') ||
                      cl.contains('connectors') || cl.contains('board-cover-grid'));
    };

    const beginPinch = (e) => {
      clearLong();
      const rect = el.getBoundingClientRect();
      const a = e.touches[0], b = e.touches[1];
      mode = 'pinch';
      moved = true;
      start = {
        gap: gap(a, b) || 1,
        mx: (a.clientX + b.clientX) / 2 - rect.left,
        my: (a.clientY + b.clientY) / 2 - rect.top,
        scale: scaleRef.current,
        pan: { ...panRef.current },
      };
    };

    const onTouchStart = (e) => {
      if (e.touches.length >= 2) {
        sueltaRecuadro();
        beginPinch(e);
        if (e.cancelable) e.preventDefault();
        return;
      }
      const t = e.touches[0];
      if (!t) return;
      const target = document.elementFromPoint(t.clientX, t.clientY) || e.target;
      if (!isBareSurface(target)) { mode = null; return; }

      mode = 'pan';
      moved = false;
      start = { x: t.clientX, y: t.clientY, pan: { ...panRef.current }, target };
      if (e.cancelable) e.preventDefault();

      // Long-pressing on the empty canvas starts a selection box: the finger is
      // dragged and the nodes inside get chosen, like dragging with the mouse
      // on desktop. Before, it opened the create-node menu (the desktop right
      // click), and users wanted it for choosing several: creating is already
      // in the bottom bar.
      const px = t.clientX, py = t.clientY;
      clearLong();
      longPress = setTimeout(() => {
        longPress = null;
        if (mode !== 'pan' || moved) return;
        mode = 'recuadro';
        ultimo = { x: px, y: py };
        raton('mousedown', px, py, target);
        if (navigator.vibrate) { try { navigator.vibrate(12); } catch (err) {} }
      }, 520);
    };

    const onTouchMove = (e) => {
      if (mode === 'recuadro') {
        const t = e.touches[0];
        if (!t) return;
        if (e.cancelable) e.preventDefault();
        ultimo = { x: t.clientX, y: t.clientY };
        raton('mousemove', t.clientX, t.clientY);
        return;
      }
      if (mode === 'pinch') {
        if (e.touches.length < 2) return;
        if (e.cancelable) e.preventDefault();
        const a = e.touches[0], b = e.touches[1];
        const rect = el.getBoundingClientRect();
        const factor = (gap(a, b) || 1) / start.gap;
        const ns = Math.min(2.5, Math.max(0.2, start.scale * factor));
        // The canvas point under the pinch's center must stay still, and the
        // center can also shift: that pans while zooming.
        const mx = (a.clientX + b.clientX) / 2 - rect.left;
        const my = (a.clientY + b.clientY) / 2 - rect.top;
        setScale(ns);
        setPan({
          x: mx - (start.mx - start.pan.x) * (ns / start.scale),
          y: my - (start.my - start.pan.y) * (ns / start.scale),
        });
        return;
      }
      if (mode !== 'pan') return;
      const t = e.touches[0];
      if (!t) return;
      const dx = t.clientX - start.x;
      const dy = t.clientY - start.y;
      if (!moved && (Math.abs(dx) > 4 || Math.abs(dy) > 4)) { moved = true; clearLong(); }
      if (!moved) return;
      if (e.cancelable) e.preventDefault();
      setPan({ x: start.pan.x + dx, y: start.pan.y + dy });
    };

    const onTouchEnd = (e) => {
      clearLong();
      if (mode === 'recuadro') {
        const t = e.changedTouches && e.changedTouches[0];
        if (t) ultimo = { x: t.clientX, y: t.clientY };
        sueltaRecuadro();
        return;
      }
      if (mode === 'pinch') {
        // When one finger is lifted, the zoom ends; the remaining one must not jump.
        if (e.touches.length === 1) {
          mode = 'pan';
          moved = true;
          start = { x: e.touches[0].clientX, y: e.touches[0].clientY, pan: { ...panRef.current } };
        } else {
          mode = null;
          setScale(s => Math.round(s * 20) / 20);
        }
        return;
      }
      if (e.touches.length === 0) {
        // Clean tap on the empty canvas: on desktop this is a click that
        // deselects and closes the open editor. Since here we block the
        // compatibility events in order to pan, we emit it by hand.
        if (mode === 'pan' && !moved && start && start.target) {
          const t = e.changedTouches[0];
          const init = {
            bubbles: true, cancelable: true, view: window,
            clientX: t ? t.clientX : start.x,
            clientY: t ? t.clientY : start.y,
            button: 0,
          };
          start.target.dispatchEvent(new MouseEvent('mousedown', { ...init, buttons: 1, detail: 1 }));
          start.target.dispatchEvent(new MouseEvent('mouseup', { ...init, buttons: 0 }));
        }
        mode = null;
      }
    };

    el.addEventListener('touchstart', onTouchStart, { passive: false });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: false });
    el.addEventListener('touchcancel', onTouchEnd, { passive: false });
    return () => {
      clearLong();
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
    };
  }, []);

  // ───── Editing text on mobile without the browser hijacking the zoom ─────
  // When focusing on tiny text (the canvas is usually at 50%, i.e. ~6px font),
  // the mobile browser does ITS OWN zoom so the cursor is visible. That zoom
  // belongs to the browser, not the canvas: the − / + buttons don't undo it and
  // the user is left trapped. By getting ahead of it and zooming in ourselves
  // to 100%, the text is already readable and the browser doesn't intervene;
  // and if it did anyway, you can get out with a pinch (that's why the
  // viewport no longer carries user-scalable=no).
  useEffectCanvas(() => {
    if (!editing) return;
    if (!(window.odiIsMobile && window.odiIsMobile())) return;
    const el = surfaceRef.current;
    const item = current.items.find(i => i.id === editing);
    if (!el || !item) return;
    const rect = el.getBoundingClientRect();
    const def = defaultDims(item.type);
    const w = item.w !== undefined ? item.w : def.w;
    const h = item.h !== undefined ? item.h : def.h;
    // The tool rail floats over the right edge, so the really visible width is
    // smaller: if we don't discount it, the node you are typing in slips under
    // the rail.
    const RAIL = 76;
    const visibleW = rect.width - RAIL;
    // We zoom in just enough for the node to fit in that width, never more
    // than 100%: always jumping to 100% left a small note eating the whole
    // screen. And we never zoom out, so as not to undo a manual zoom.
    const fit = Math.min(1, (visibleW - 16) / w);
    const ns = Math.max(scaleRef.current, fit);
    if (ns <= scaleRef.current + 0.01) return; // it already reads well: don't touch the view
    setScale(ns);
    // A third of the height instead of half: the keyboard eats the bottom
    // part, so the node being edited ends up above it.
    setPan({
      x: visibleW / 2 - (item.x + w / 2) * ns,
      y: rect.height * 0.32 - (item.y + h / 2) * ns,
    });
  }, [editing]);

  // ───── Keyboard ─────
  useEffectCanvas(() => {
    const onKey = (e) => {
      const matchShortcut = (s) => {
        if (!s || !window.shortcuts) return false;
        const eKey = e.key.toLowerCase();
        const configKey = s.key.toLowerCase();
        const hasCtrl = e.ctrlKey || e.metaKey;
        return eKey === configKey &&
               hasCtrl === !!s.ctrl &&
               e.shiftKey === !!s.shift &&
               e.altKey === !!s.alt;
      };
      // With the file viewer or the document editor open, the canvas runs NONE of
      // its shortcuts: each one has its own and its own Esc. Before, only the
      // viewer was checked, and that is why pressing Delete in the document
      // while the focus wasn't inside the text —for example after using a bar
      // button— deleted the whole node from the canvas.
      if (fileOpen || docOpen) return;
      // While drawing, the canvas yields the keyboard to drawing mode: here
      // Ctrl+Z undoes strokes and Delete removes the chosen stroke, not the node.
      if (drawingId) {
        if (e.key === 'Escape') { e.preventDefault(); saveDrawing(); return; }
        if (matchShortcut(window.shortcuts.undo)) { e.preventDefault(); drawUndo(); return; }
        if (matchShortcut(window.shortcuts.redo)) { e.preventDefault(); drawRedo(); return; }
        if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); deleteSelectedStroke(); return; }
        return;
      }
      const tag = (e.target.tagName || '').toLowerCase();
      const isPasteInt = e.target === pasteIntRef.current;
      const inField = !isPasteInt && (tag === 'input' || tag === 'textarea' || e.target.isContentEditable);
      if (inField) {
        if (e.key === 'Escape') e.target.blur();
        // Undo/Redo ALSO while typing inside a node: before, it bailed out here and
        // Ctrl+Z only reached the browser's native undo, so it seemed not to work
        // in notes. It is blurred first so the editor's content syncs with the
        // restored state.
        if (matchShortcut(window.shortcuts.undo) || matchShortcut(window.shortcuts.redo)) {
          e.preventDefault();
          const isUndo = matchShortcut(window.shortcuts.undo);
          try { e.target.blur(); } catch (err) {}
          setEditing(null);
          // Two frames and not a setTimeout(0): on blur, the node saves what was
          // left and React paints it afterward; undoing before that didn't see
          // the last thing typed.
          requestAnimationFrame(() => requestAnimationFrame(() => { isUndo ? undo() : redo(); }));
        }
        return;
      }
      // Tab outside a field moved focus to a distant editable node and the
      // browser scrolled the canvas to reveal it (even if overflow is hidden,
      // focus does scroll). That moved the interface up and threw off the zoom
      // to the cursor. We cancel it.
      if (e.key === 'Tab') { e.preventDefault(); return; }
      if (e.key === 'Escape' && eligiendo) { e.preventDefault(); setEligiendo(null); return; }
      if (e.key === 'Escape') {
        setActiveTool(null); setSelected(null); setSelectedIds([]); setSelectedConn(null);
        setEditing(null); setPendingConn(null); setContextMenu(null); setDropTargetCol(null);
      }
      // Table cell Excel-style keyboard. (Only reached when the cell input is NOT focused,
      // since the inField check above returns early when typing inside the input.)
      {
        const ftc = window._focusedTableCell;
        if (ftc && ftc.itemId === selected) {
          const editingNow = ftc.isEditingCell?.();
          if (!editingNow) {
            if (e.key === 'ArrowUp')    { e.preventDefault(); ftc.moveSelection?.(-1, 0); return; }
            if (e.key === 'ArrowDown')  { e.preventDefault(); ftc.moveSelection?.(1, 0); return; }
            if (e.key === 'ArrowLeft')  { e.preventDefault(); ftc.moveSelection?.(0, -1); return; }
            if (e.key === 'ArrowRight') { e.preventDefault(); ftc.moveSelection?.(0, 1); return; }
            if (e.key === 'Tab')        { e.preventDefault(); ftc.moveSelection?.(0, e.shiftKey ? -1 : 1); return; }
            if (e.key === 'F2' || e.key === 'Enter') { e.preventDefault(); ftc.editCell?.(); return; }
          }
          // Printable key: type-to-edit. typeChar appends if already editing (handles the autofocus race).
          if (!e.metaKey && !e.ctrlKey && !e.altKey && e.key.length === 1) {
            e.preventDefault(); ftc.typeChar?.(e.key); return;
          }
        }
      }
      if ((e.key === 'Backspace' || e.key === 'Delete') && (selected || selectedIds.length)) {
        // If a table cell is focused, clear its content instead of deleting the whole node
        const ftc = window._focusedTableCell;
        if (ftc && ftc.itemId === selected && !ftc.isEditingCell?.()) {
          e.preventDefault();
          ftc.clearContent && ftc.clearContent();
          return;
        }
        e.preventDefault();
        if (selectedIds.length > 1) {
          // Delete all multi-selected items in a single state update.
          // Locked ones stay (and their arrows with them).
          const fuera = current.items.filter(it => selectedIds.includes(it.id) && !it.bloqueado).map(it => it.id);
          if (fuera.length < selectedIds.length) avisaBloqueado();
          if (!fuera.length) return;
          window.playAudioTone && window.playAudioTone('delete');
          setCanvases(prev => {
            const c = prev[currentId];
            return { ...prev, [currentId]: {
              ...c,
              items: c.items.filter(it => !fuera.includes(it.id)),
              connectors: (c.connectors || []).filter(co => !fuera.includes(co.id) && !fuera.includes(co.fromEnd?.itemId) && !fuera.includes(co.toEnd?.itemId)),
            }};
          });
          setSelectedIds([]); setSelected(null);
        } else if (selected) {
          const el = current.items.find(it => it.id === selected);
          if (el && el.bloqueado) { avisaBloqueado(); return; }
          deleteItem(selected);
        }
      }
      if ((e.key === 'Backspace' || e.key === 'Delete') && selectedConn) {
        e.preventDefault();
        const co = (current.connectors || []).find(x => x.id === selectedConn);
        if (flechaBloqueada(co)) { avisaFlechaBloqueada(); return; }
        deleteConnector(selectedConn);
      }
      if (matchShortcut(window.shortcuts.duplicate) && selected) {
        e.preventDefault(); duplicateItem(selected);
      }
      if (matchShortcut(window.shortcuts.selectAll)) {
        e.preventDefault(); selectAllItems();
      }
      if (matchShortcut(window.shortcuts.undo)) { e.preventDefault(); undo(); }
      if (matchShortcut(window.shortcuts.redo)) { e.preventDefault(); redo(); }
      // Group and ungroup (Ctrl+G, Ctrl+Shift+G) and the lock
      // (Ctrl+Shift+L), as in other editors.
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'g' || e.key === 'G')) {
        e.preventDefault();
        if (e.shiftKey) desagrupaSeleccion(); else agrupaSeleccion();
      }
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && (e.key === 'l' || e.key === 'L')) {
        e.preventDefault();
        if (selectedConn && !selected && !selectedIds.length) alternaBloqueoFlecha(selectedConn);
        else alternaBloqueo();
      }
      // Paste as the same card (Ctrl+Shift+V).
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && (e.key === 'v' || e.key === 'V') && !soloVer) {
        e.preventDefault();
        pegaComoLaMisma();
      }
      // Tags of the chosen node (Ctrl+Shift+E).
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && (e.key === 'e' || e.key === 'E') && selected && !soloVer) {
        e.preventDefault();
        abreEtiquetas(selected);
      }
      // The grid snap (Ctrl+'), as in Excalidraw and tldraw. On the Spanish
      // keyboard the ' is next to the 0; both the letter and the position of
      // the ' on the English keyboard are checked.
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === "'" || e.code === 'Quote')) {
        e.preventDefault();
        alternaIman();
      }
      // Cut/Copy nodes from the keyboard. The native 'cut'/'copy' events only
      // fire when focus is on an editable element (the hidden interceptor);
      // if a node steals focus (buttons, cells, etc.) they never arrive, so
      // Ctrl+X only worked with some nodes. preventDefault() cancels the native
      // clipboard event, so this path never runs twice.
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey &&
          (e.key === 'x' || e.key === 'X' || e.key === 'c' || e.key === 'C') && !docOpen) {
        const isCutKey = e.key === 'x' || e.key === 'X';
        const selectedItems = current.items.filter(it => selectedIds.includes(it.id) || (selectedIds.length === 0 && it.id === selected));
        if (selectedItems.length > 0) {
          e.preventDefault();
          const selectedItemIds = selectedItems.map(it => it.id);
          const selectedConnectors = (current.connectors || []).filter(co =>
            selectedIds.includes(co.id) ||
            (selectedItemIds.includes(co.fromEnd?.itemId) && selectedItemIds.includes(co.toEnd?.itemId))
          );
          const copiedData = {
            odinote: true,
            items: JSON.parse(JSON.stringify(selectedItems)),
            connectors: JSON.parse(JSON.stringify(selectedConnectors)),
          };
          window._odiCopiedData = copiedData;
          window._odiCopiedItem = copiedData.items[0];
          const jsonStr = JSON.stringify(copiedData);
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(jsonStr).catch(() => {});
          }
          if (isCutKey) {
            window.playAudioTone && window.playAudioTone('delete');
            setCanvases(prev => {
              const c = prev[currentId];
              return { ...prev, [currentId]: {
                ...c,
                // Cut also copies the locked ones, but doesn't take them away.
                items: c.items.filter(it => !selectedItemIds.includes(it.id) || it.bloqueado),
                connectors: (c.connectors || []).filter(co => !selectedItemIds.includes(co.id) && !selectedItemIds.includes(co.fromEnd?.itemId) && !selectedItemIds.includes(co.toEnd?.itemId)),
              }};
            });
            setSelectedIds([]); setSelected(null);
          }
          return;
        }
      }
      if (matchShortcut(window.shortcuts.search) && !contextMenu) {
        e.preventDefault();
        document.querySelector('.mini-search input')?.focus();
      }
    };
    // The middle button ONLY moves the view, wherever it is pressed inside the
    // canvas: before, on top of a node it dragged the node (requested that way
    // by users). It is intercepted in capture, before anyone else, and the
    // pointerdown (which the gallery, the handles and the arrows rely on) and
    // the auxclick (which would open links in another window) are also stopped.
    // Outside the canvas (Settings, the open document…) the button does what it
    // always did.
    // Also with drawing mode open: its layer goes outside the canvas, on top.
    const enElLienzo = (e) => !!(e.target && ((surfaceRef.current && surfaceRef.current.contains(e.target)) || (e.target.closest && e.target.closest('.draw-layer'))) &&
      !(e.target.closest && e.target.closest('.modal, .doc-modal-overlay, .doc-modal-backdrop, .panel-color')));
    const onMouseDownCapture = (e) => {
      if (e.button !== 1 || !enElLienzo(e)) return;
      e.preventDefault();
      e.stopPropagation();
      const startX = e.clientX, startY = e.clientY, startPan = { ...panRef.current };
      setPaneando(true);
      const onMove = (ev) => {
        setPan({ x: startPan.x + ev.clientX - startX, y: startPan.y + ev.clientY - startY });
      };
      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        setPaneando(false);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    };
    // The default action of pointerdown is NOT canceled: if it were, Chromium
    // no longer sends the mousedown, which is where the view drag starts.
    const paraBotonCentral = (e) => {
      if (e.button !== 1 || !enElLienzo(e)) return;
      e.stopPropagation();
      if (e.type === 'auxclick') e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onMouseDownCapture, { capture: true });
    window.addEventListener('pointerdown', paraBotonCentral, { capture: true });
    window.addEventListener('auxclick', paraBotonCentral, { capture: true });
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onMouseDownCapture, { capture: true });
      window.removeEventListener('pointerdown', paraBotonCentral, { capture: true });
      window.removeEventListener('auxclick', paraBotonCentral, { capture: true });
    };
  });

  // ───── Focus the paste interceptor whenever any node or connector is selected ─────
  useEffectCanvas(() => {
    if (!selected && selectedIds.length === 0 && !selectedConn) return;
    
    // Check if user is actively editing a text field or contentEditable
    const activeEl = document.activeElement;
    const isEditing = activeEl && (
      activeEl.tagName === 'INPUT' || 
      activeEl.tagName === 'TEXTAREA' || 
      activeEl.isContentEditable
    );
    if (isEditing) return;

    const t = setTimeout(() => {
      // Re-verify after timeout to avoid race conditions
      const currActive = document.activeElement;
      const currEditing = currActive && (
        currActive.tagName === 'INPUT' || 
        currActive.tagName === 'TEXTAREA' || 
        currActive.isContentEditable
      );
      // Not with a finger. This invisible div exists only so Ctrl+V pastes an
      // image into the selected node; on a phone there is no Ctrl+V, and
      // focusing a contentEditable OPENS THE KEYBOARD. Since this runs after
      // EVERY selection change, the keyboard popped up when tapping a node,
      // pressing a bar button or deleting, and on top of that the focus change
      // and the keyboard shifting the screen swallowed the drag.
      if (!currEditing && !window.odiLastInputWasTouch) {
        pasteIntRef.current?.focus();
      }
    }, 50);
    return () => clearTimeout(t);
  }, [selected, selectedIds, selectedConn]);

  // ───── Reset the connector label input when the selected connector changes ─────
  useEffectCanvas(() => { setConnLabelOpen(false); }, [selectedConn]);

  // ───── Track the mouse position so Ctrl+V pastes a copied node where the cursor is ─────
  useEffectCanvas(() => {
    const onMove = (e) => { lastMouseRef.current = { x: e.clientX, y: e.clientY }; };
    window.addEventListener('mousemove', onMove);
    return () => window.removeEventListener('mousemove', onMove);
  }, []);

  // ───── Keep the right-click menu on-screen: flip above/left when it would overflow the edges ─────
  React.useLayoutEffect(() => {
    if (!contextMenu || !ctxMenuRef.current || !surfaceRef.current) return;
    const menu = ctxMenuRef.current;
    const ww = surfaceRef.current.clientWidth;
    const wh = surfaceRef.current.clientHeight;
    const mw = menu.offsetWidth, mh = menu.offsetHeight;
    let left = contextMenu.x, top = contextMenu.y;
    if (left + mw > ww - 6) left = contextMenu.x - mw; // flip to the left of the cursor
    if (top + mh > wh - 6)  top = contextMenu.y - mh;  // flip above the cursor
    left = Math.max(6, Math.min(left, ww - mw - 6));
    top = Math.max(6, Math.min(top, wh - mh - 6));
    menu.style.left = left + 'px';
    menu.style.top = top + 'px';
  }, [contextMenu]);

  // ───── Close the right-click context menu on any outside click (incl. nodes that stopPropagation) ─────
  useEffectCanvas(() => {
    if (!contextMenu) return;
    const onDown = (e) => {
      if (e.target.closest && e.target.closest('.context-menu')) return; // clicking the menu itself
      setContextMenu(null);
    };
    // Capture phase so it fires even when children call stopPropagation
    document.addEventListener('mousedown', onDown, true);
    return () => document.removeEventListener('mousedown', onDown, true);
  }, [contextMenu]);

  // ───── Document-level drag-drop: replace image/audio OR create a new image/audio node ─────
  useEffectCanvas(() => {
    const onDragOver = (e) => {
      if (e.dataTransfer) {
        const types = Array.from(e.dataTransfer.types || []);
        if (types.some(t => t === 'Files' || t === 'files' || t === 'text/uri-list' || t === 'text/html' || t === 'text/plain')) {
          e.preventDefault();
        }
      }
    };
    const onDrop = (e) => {
      // Don't intercept drops while a fullscreen modal (doc editor / file viewer) is open
      if (docOpen || fileOpen) return;
      let file = e.dataTransfer?.files?.[0];
      if (!file) {
        const urlList = e.dataTransfer?.getData('text/uri-list');
        const html = e.dataTransfer?.getData('text/html');
        let imgUrl = urlList ? urlList.split('\n')[0].trim() : '';
        if (!imgUrl && html) {
          const match = html.match(/<img[^>]+src=["']([^"']+)["']/i);
          if (match && match[1]) imgUrl = match[1];
        }
        if (imgUrl && (imgUrl.startsWith('http://') || imgUrl.startsWith('https://') || imgUrl.startsWith('data:'))) {
          e.preventDefault();
          const targetEl = e.target?.closest?.('[data-item-id]');
          const targetId = targetEl?.dataset?.itemId;
          const targetItem = targetId ? current.items.find(i => i.id === targetId) : null;
          const pt = screenToCanvas(e.clientX, e.clientY);
          const applyDroppedImageSrc = (rawSrc) => {
            const src = rawSrc;
            const defW = 300;
            const defH = 220;

            const insertDroppedNode = (wVal, hVal) => {
              if (targetItem && targetItem.type === 'image') {
                updateItem(targetId, { src, name: 'image.png', w: wVal, h: hVal });
              } else {
                const newItem = makeNewItem('image', pt.x - wVal / 2, pt.y - hVal / 2, wVal, hVal, lang);
                newItem.src = src;
                newItem.name = 'image.png';
                newItem.w = wVal;
                newItem.h = hVal;
                setCanvases(prev => {
                  const c = prev[currentId];
                  return { ...prev, [currentId]: { ...c, items: [...c.items, newItem] } };
                });
                setSelected(newItem.id);
              }
            };

            if (src.startsWith('file:///')) {
              insertDroppedNode(defW, defH);
              return;
            }

            const img = new Image();
            img.onload = () => {
              const ratio = img.naturalWidth / img.naturalHeight;
              if (targetItem && targetItem.type === 'image') {
                const w = targetItem.w || 260;
                insertDroppedNode(w, Math.max(60, Math.round(w / ratio)));
              } else {
                insertDroppedNode(defW, Math.max(60, Math.round(defW / ratio)));
              }
            };
            img.onerror = () => {
              insertDroppedNode(defW, defH);
            };
            img.src = src;
          };
          if (imgUrl.startsWith('data:')) {
            applyDroppedImageSrc(imgUrl);
          } else {
            if (window.electronAPI && window.electronAPI.downloadMediaToVault && vaultPath) {
              let tentativeName = 'web_image.png';
              try {
                const parsedUrl = new URL(imgUrl);
                const base = parsedUrl.pathname.split('/').pop();
                if (base && base.includes('.')) tentativeName = base;
              } catch(e) {}
              // Into the project's folder, and saved relative to it like the rest
              // (before: into the shared 'media', with the full path).
              const carpeta = window.odiCarpetaProyecto || null;
              window.electronAPI.downloadMediaToVault(vaultPath, imgUrl, tentativeName, carpeta)
                .then(relativePath => {
                  const normalizedRelative = relativePath.replace(/\\/g, '/');
                  const absolutePath = `file:///${vaultPath.replace(/\\/g, '/')}/${normalizedRelative}`;
                  applyDroppedImageSrc(carpeta ? normalizedRelative : absolutePath);
                })
                .catch(err => {
                  console.warn('Failed to download dropped image via IPC, falling back to base64 fetch:', err);
                  if (window.electronAPI.fetchImageBase64) {
                    window.electronAPI.fetchImageBase64(imgUrl)
                      .then(applyDroppedImageSrc)
                      .catch(() => applyDroppedImageSrc(imgUrl));
                  } else {
                    applyDroppedImageSrc(imgUrl);
                  }
                });
            } else if (window.electronAPI && window.electronAPI.fetchImageBase64) {
              window.electronAPI.fetchImageBase64(imgUrl)
                .then(applyDroppedImageSrc)
                .catch(err => {
                  console.warn('Failed to fetch dropped image via IPC:', err);
                  applyDroppedImageSrc(imgUrl);
                });
            } else {
              fetch(imgUrl)
                .then(r => r.blob())
                .then(blob => {
                  const fr = new FileReader();
                  fr.onload = () => applyDroppedImageSrc(fr.result);
                  fr.readAsDataURL(blob);
                })
                .catch(err => {
                  console.warn('Failed to fetch dropped image, fallback to URL:', err);
                  applyDroppedImageSrc(imgUrl);
                });
            }
          }
          return;
        }
        return;
      }

      const isImg = file.type.startsWith('image/');
      const isAud = file.type.startsWith('audio/');

      e.preventDefault();

      const targetEl = e.target?.closest?.('[data-item-id]');
      const targetId = targetEl?.dataset?.itemId;
      const targetItem = targetId ? current.items.find(i => i.id === targetId) : null;

      // Read drop coordinates in canvas space for creating a new node
      const pt = screenToCanvas(e.clientX, e.clientY);

      // Where it came from, so its folder can be opened later. See
      // window.rutaDeArchivo in items.jsx: in the browser this is null.
      const rutaOrigen = window.rutaDeArchivo ? window.rutaDeArchivo(file) : null;

      if (isImg) {
        const fr = new FileReader();
        fr.onload = () => {
          const src = fr.result;
          const img = new Image();
          img.onload = () => {
            const ratio = img.naturalWidth / img.naturalHeight;
            // Dropping an image onto a FILE node turns it into an image node,
            // just like choosing it from the node itself: an image is looked
            // at, it doesn't stay as a card with its name.
            if (targetItem && (targetItem.type === 'image' || targetItem.type === 'file')) {
              // Replace existing image
              const w = targetItem.w || 260;
              const ext = (file.name.split('.').pop() || '').toLowerCase();
              updateItem(targetId, { type: 'image', src, name: file.name, size: file.size, fileType: ext,
                                     naturalRatio: ratio, w, h: Math.max(60, Math.round(w / ratio)), rutaOrigen });
            } else {
              // Create a new image node at drop location
              const w = 300;
              const h = Math.max(60, Math.round(w / ratio));
              const newItem = makeNewItem('image', pt.x - w / 2, pt.y - h / 2, w, h, lang);
              newItem.src = src;
              newItem.name = file.name;
              newItem.w = w;
              newItem.h = h;
              newItem.rutaOrigen = rutaOrigen;
              setCanvases(prev => {
                const c = prev[currentId];
                return { ...prev, [currentId]: { ...c, items: [...c.items, newItem] } };
              });
              setSelected(newItem.id);
            }
          };
          img.onerror = () => {
            if (targetItem && targetItem.type === 'image') updateItem(targetId, { src, name: file.name, rutaOrigen });
          };
          img.src = src;
        };
        fr.readAsDataURL(file);
      } else if (isAud) {
        const fr = new FileReader();
        fr.onload = () => {
          const src = fr.result;
          // Same as with images: an audio dropped onto a file node turns it
          // into an audio node, which is where it gets listened to.
          if (targetItem && (targetItem.type === 'audio' || targetItem.type === 'file')) {
            // Replace existing audio
            const ext = (file.name.split('.').pop() || '').toLowerCase();
            updateItem(targetId, { type: 'audio', src, name: file.name, size: file.size, fileType: ext,
                                   h: targetItem.type === 'file' ? 140 : targetItem.h, rutaOrigen });
          } else {
            // Create a new audio node at drop location
            const w = 320;
            const h = 140;
            const newItem = makeNewItem('audio', pt.x - w / 2, pt.y - h / 2, w, h, lang);
            newItem.src = src;
            newItem.name = file.name;
            newItem.size = file.size;
            newItem.rutaOrigen = rutaOrigen;
            setCanvases(prev => {
              const c = prev[currentId];
              return { ...prev, [currentId]: { ...c, items: [...c.items, newItem] } };
            });
            setSelected(newItem.id);
          }
        };
        fr.readAsDataURL(file);
      } else {
        // Any other file type → create (or replace) a File node
        const fr = new FileReader();
        fr.onload = () => {
          const src = fr.result;
          const ext = (file.name.split('.').pop() || '').toLowerCase();
          if (targetItem && targetItem.type === 'file') {
            updateItem(targetId, { src, name: file.name, size: file.size, fileType: ext, rutaOrigen });
          } else {
            // The node is born with the shape of what was dropped: a landscape
            // video, a portrait PDF page. See formaDeArchivo in items.jsx.
            const forma = (window.formaDeArchivo && window.formaDeArchivo(ext)) || { w: 200, h: 190 };
            const w = forma.w, h = forma.h;
            const newItem = makeNewItem('file', pt.x - w / 2, pt.y - h / 2, w, h, lang);
            newItem.src = src; newItem.name = file.name; newItem.size = file.size; newItem.fileType = ext;
            newItem.rutaOrigen = rutaOrigen;
            newItem._triggerFilePick = false;
            setCanvases(prev => {
              const c = prev[currentId];
              return { ...prev, [currentId]: { ...c, items: [...c.items, newItem] } };
            });
            setSelected(newItem.id);
          }
        };
        fr.readAsDataURL(file);
      }
    };
    document.addEventListener('dragover', onDragOver);
    document.addEventListener('drop', onDrop);
    return () => {
      document.removeEventListener('dragover', onDragOver);
      document.removeEventListener('drop', onDrop);
    };
  });

  // ───── Document-level paste: replace selected image OR create a new image node ─────
  useEffectCanvas(() => {
    const onDocPaste = (e) => {
      // Don't intercept paste while a fullscreen modal (doc editor / file viewer) is open
      if (docOpen || fileOpen) return;
      // If user is typing into a real input/textarea (not our hidden interceptor), ignore
      const af = document.activeElement;
      if (af && af !== pasteIntRef.current &&
          ((af.tagName || '').toLowerCase() === 'input' ||
           (af.tagName || '').toLowerCase() === 'textarea' ||
           (af.isContentEditable && af !== pasteIntRef.current))) {
        return;
      }
      const cdata = e.clipboardData;
      const items = cdata?.items;
      const types = cdata ? Array.from(cdata.types || []) : [];

      // Pasting while drawing (a reference image to trace, mostly): what is
      // pasted enters the canvas but is NOT selected. Before, it was selected,
      // the side bar switched to the image's and drawing mode stayed open
      // without its buttons, with no way to save. And by not touching it, it
      // stays below the drawing (stacking order follows the last selected),
      // which is where it has to be to paint on top.
      const enDibujo = !!drawingId;
      const seleccionaPegado = (id) => { if (!enDibujo) setSelected(id); };

      // Paste structured items and connectors
      const pasteData = (data) => {
        if (!data || !data.items || !data.items.length) return;
        
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        data.items.forEach(it => {
          const w = it.w || 200;
          const h = it.h || 120;
          if (it.x < minX) minX = it.x;
          if (it.y < minY) minY = it.y;
          if (it.x + w > maxX) maxX = it.x + w;
          if (it.y + h > maxY) maxY = it.y + h;
        });

        const centerX = (minX + maxX) / 2;
        const centerY = (minY + maxY) / 2;
        const m = lastMouseRef.current || { x: window.innerWidth / 2, y: window.innerHeight / 2 };
        const pt = screenToCanvas(m.x, m.y);
        const dx = pt.x - centerX;
        const dy = pt.y - centerY;

        const idMap = {};
        const canvasDuplications = [];
        // What is pasted forms its own group (if what was copied was one), it is
        // not merged into the original's. And it arrives without a lock: a
        // pasted lock would stay where it lands with no way to move it.
        const gruposNuevos = {};
        const pastedItems = data.items.map(it => {
          const newId = `it-${Date.now()}-${Math.floor(Math.random()*99999)}-${Math.floor(Math.random()*99999)}`;
          idMap[it.id] = newId;
          const copy = {
            ...it,
            id: newId,
            x: Math.round(it.x + dx),
            y: Math.round(it.y + dy),
            _new: true,
          };
          if (copy.grupo) copy.grupo = gruposNuevos[copy.grupo] || (gruposNuevos[copy.grupo] = `g-${Date.now()}-${Math.floor(Math.random() * 99999)}`);
          delete copy.bloqueado;
          if (copy.type === 'board' && copy.canvasId) {
            const origCanvasId = copy.canvasId;
            const newCid = `b-${Date.now()}-${Math.floor(Math.random()*99999)}`;
            copy.canvasId = newCid;
            canvasDuplications.push({ orig: origCanvasId, next: newCid });
          }
          renuevaHijos(copy, idMap, canvasDuplications);
          return copy;
        });
        // What was CUT is still the same card in its new place; a copy isn't.
        const vivos = new Set();
        Object.keys(canvases).forEach(cid => ((canvases[cid] || {}).items || []).forEach(i => vivos.add(i.id)));
        window.OdiTarjetas.sueltaCopias(pastedItems.filter((c, i) => vivos.has(data.items[i].id)), idMap);
        pastedItems.forEach((c, i) => { if (!vivos.has(data.items[i].id) && idMap[c.padre]) c.padre = idMap[c.padre]; });

        const pastedConnectors = (data.connectors || []).map(co => {
          const newConnId = `co-${Date.now()}-${Math.floor(Math.random()*99999)}`;
          const copy = {
            ...co,
            id: newConnId,
          };
          delete copy.bloqueado;
          if (copy.fromEnd && idMap[copy.fromEnd.itemId]) {
            copy.fromEnd = { ...copy.fromEnd, itemId: idMap[copy.fromEnd.itemId] };
          }
          if (copy.toEnd && idMap[copy.toEnd.itemId]) {
            copy.toEnd = { ...copy.toEnd, itemId: idMap[copy.toEnd.itemId] };
          }
          return copy;
        });

        setCanvases(prev => {
          const c = prev[currentId];
          const next = {
            ...prev,
            [currentId]: {
              ...c,
              items: [...c.items, ...pastedItems],
              connectors: [...(c.connectors || []), ...pastedConnectors],
            }
          };
          canvasDuplications.forEach(({ orig, next: nextCid }) => {
            duplicateCanvasState(next, orig, nextCid);
          });
          return next;
        });

        if (enDibujo) {
          // See seleccionaPegado: while drawing, the selection belongs to the drawing.
        } else if (pastedItems.length === 1) {
          setSelected(pastedItems[0].id);
          setSelectedIds([]);
        } else if (pastedItems.length > 1) {
          setSelected(null);
          setSelectedIds(pastedItems.map(it => it.id));
        }
      };

      // Resolve to a usable image source (data URL from blob, or http URL string)
      const applyImageSrc = (rawSrc) => {
        const src = rawSrc;
        e.preventDefault();
        const selItem = selected ? current.items.find(i => i.id === selected) : null;
        
        const insertImageNode = (wVal, hVal) => {
          if (selItem && selItem.type === 'image') {
            updateItem(selected, { src, w: wVal, h: hVal });
          } else {
            const w = wVal;
            const h = hVal;
            const m = lastMouseRef.current || { x: 0, y: 0 };
            const pt = screenToCanvas(m.x, m.y);
            const newItem = makeNewItem('image', pt.x - w / 2, pt.y - h / 2, w, h, lang);
            newItem.src = src; newItem.w = w; newItem.h = h;
            setCanvases(prev => {
              const c = prev[currentId];
              return { ...prev, [currentId]: { ...c, items: [...c.items, newItem] } };
            });
            seleccionaPegado(newItem.id);
          }
        };

        const defW = 300;
        const defH = 220;

        if (src.startsWith('file:///')) {
          insertImageNode(defW, defH);
          return;
        }

        const img = new Image();
        img.onload = () => {
          const ratio = img.naturalWidth / img.naturalHeight;
          if (selItem && selItem.type === 'image') {
            const w = selItem.w || 260;
            insertImageNode(w, Math.max(60, Math.round(w / ratio)));
          } else {
            insertImageNode(defW, Math.max(60, Math.round(defW / ratio)));
          }
        };
        img.onerror = () => {
          insertImageNode(defW, defH);
        };
        img.src = src;
      };

      const fetchAndApplyImage = (url) => {
        if (url.startsWith('data:')) {
          applyImageSrc(url);
          return;
        }
        e.preventDefault();
        if (window.electronAPI && window.electronAPI.downloadMediaToVault && vaultPath) {
          let tentativeName = 'web_image.png';
          try {
            const parsedUrl = new URL(url);
            const base = parsedUrl.pathname.split('/').pop();
            if (base && base.includes('.')) tentativeName = base;
          } catch(e) {}
          const carpeta = window.odiCarpetaProyecto || null;
          window.electronAPI.downloadMediaToVault(vaultPath, url, tentativeName, carpeta)
            .then(relativePath => {
              const normalizedRelative = relativePath.replace(/\\/g, '/');
              const absolutePath = `file:///${vaultPath.replace(/\\/g, '/')}/${normalizedRelative}`;
              applyImageSrc(carpeta ? normalizedRelative : absolutePath);
            })
            .catch(err => {
              console.warn('Failed to download image to vault directly via IPC, falling back to base64 fetch:', err);
              if (window.electronAPI.fetchImageBase64) {
                window.electronAPI.fetchImageBase64(url)
                  .then(applyImageSrc)
                  .catch(err2 => {
                    console.warn('Failed base64 fetch too, fallback to URL:', err2);
                    applyImageSrc(url);
                  });
              } else {
                applyImageSrc(url);
              }
            });
        } else if (window.electronAPI && window.electronAPI.fetchImageBase64) {
          window.electronAPI.fetchImageBase64(url)
            .then(base64 => {
              applyImageSrc(base64);
            })
            .catch(err => {
              console.warn('Failed to fetch image via IPC, falling back to URL string:', err);
              applyImageSrc(url);
            });
        } else {
          fetch(url)
            .then(res => res.blob())
            .then(blob => {
              const fr = new FileReader();
              fr.onload = () => applyImageSrc(fr.result);
              fr.readAsDataURL(blob);
            })
            .catch(err => {
              console.warn('Failed to fetch image, falling back to URL string:', err);
              applyImageSrc(url);
            });
        }
      };

      // 1) Try to read Odinote's structured JSON synchronously from the clipboard
      let parsedOdiData = null;
      try {
        const text = cdata?.getData('text/plain');
        if (text) {
          const parsed = JSON.parse(text);
          if (parsed && parsed.odinote && parsed.items) {
            parsedOdiData = parsed;
          }
        }
      } catch (err) {}

      // NOTE: window._odiCopiedData is NOT used here as a fallback. It used to
      // be, and when copying something from outside (text or image), the last
      // node copied inside the app was pasted instead of the external content.
      // The internal fallback is only used at the end, if the clipboard brings
      // nothing usable.
      if (parsedOdiData) {
        e.preventDefault();
        pasteData(parsedOdiData);
        return;
      }

      // 2) Real image blob (screenshots, "copy image") — highest priority
      if (items) {
        for (const it of Array.from(items)) {
          if (it.type.startsWith('image/')) {
            const file = it.getAsFile();
            if (file) {
              const fr = new FileReader();
              fr.onload = () => applyImageSrc(fr.result);
              fr.readAsDataURL(file);
              return;
            }
          }
        }
      }
      // 3) HTML with <img src="..."> (copying an image from a web page)
      if (types.includes('text/html')) {
        const html = cdata.getData('text/html');
        const match = html && html.match(/<img[^>]+src=["']([^"']+)["']/i);
        if (match && match[1]) { fetchAndApplyImage(match[1]); return; }
      }
      // 4) A plain URL pointing to an image
      const urlText = (cdata.getData('text/uri-list') || cdata.getData('text/plain') || '').split('\n')[0].trim();
      if (urlText && /^https?:\/\//i.test(urlText) && /\.(png|jpe?g|gif|webp|svg|bmp)(\?|$)/i.test(urlText)) {
        fetchAndApplyImage(urlText);
        return;
      }

      // 5) External plain text → create a note (or a link if it is a URL)
      const plainText = (cdata.getData('text/plain') || '').trim();
      if (plainText) {
        e.preventDefault();
        const m = lastMouseRef.current || { x: 0, y: 0 };
        const pt = screenToCanvas(m.x, m.y);
        const isUrl = /^https?:\/\/\S+$/i.test(plainText);
        const type = isUrl ? 'link' : 'note';
        // A pasted link is born with the height of its preview (the same one the
        // node takes when its address is typed, LinkItem): with that of an empty
        // link (74) the image and title came out squashed.
        // One from YouTube, Spotify, SoundCloud or CodePen, with its card's.
        const svPegado = isUrl && window.OdiIncrusta ? window.OdiIncrusta.servicio(plainText) : null;
        const def = svPegado ? svPegado.tamano : (isUrl ? { w: 400, h: 290 } : defaultDims(type));
        const newItem = makeNewItem(type, pt.x - def.w / 2, pt.y - def.h / 2, def.w, def.h, lang);
        if (isUrl) {
          newItem.url = plainText;
          newItem._grewForUrl = true;
        } else {
          // Respect the line breaks of the copied text
          const html = plainText
            .split(/\r?\n/)
            .map(line => `<p>${line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') || '<br>'}</p>`)
            .join('');
          newItem.content = { es: html, en: html };
        }
        setCanvases(prev => {
          const c = prev[currentId];
          return { ...prev, [currentId]: { ...c, items: [...c.items, newItem] } };
        });
        seleccionaPegado(newItem.id);
        window.playAudioTone && window.playAudioTone('drop');
        return;
      }

      // 6) The clipboard brings nothing usable → repeat the last internal copy
      if (window._odiCopiedData) {
        e.preventDefault();
        pasteData(window._odiCopiedData);
      }
    };
    const onDocCopy = (e) => {
      console.log('[CLIPBOARD DEBUG] onDocCopy event fired');
      if (docOpen || fileOpen) {
        console.log('[CLIPBOARD DEBUG] Ignored: docOpen or fileOpen is true');
        return;
      }
      const af = document.activeElement;
      if (af &&
          ((af.tagName || '').toLowerCase() === 'input' ||
           (af.tagName || '').toLowerCase() === 'textarea' ||
           (af.isContentEditable && af !== pasteIntRef.current))) {
        console.log('[CLIPBOARD DEBUG] Ignored: Focus is on editable element:', af);
        return; // Let native copy handle it
      }

      const selectedItems = current.items.filter(it => selectedIds.includes(it.id) || (selectedIds.length === 0 && it.id === selected));
      console.log('[CLIPBOARD DEBUG] Selected items for copy:', selectedItems);
      if (selectedItems.length > 0) {
        e.preventDefault();
        const selectedItemIds = selectedItems.map(it => it.id);
        const selectedConnectors = (current.connectors || []).filter(co =>
          selectedIds.includes(co.id) ||
          (selectedItemIds.includes(co.fromEnd?.itemId) && selectedItemIds.includes(co.toEnd?.itemId))
        );
        
        const copiedData = {
          odinote: true,
          items: JSON.parse(JSON.stringify(selectedItems)),
          connectors: JSON.parse(JSON.stringify(selectedConnectors)),
        };
        window._odiCopiedData = copiedData;
        window._odiCopiedItem = copiedData.items[0];
        
        const jsonStr = JSON.stringify(copiedData);
        console.log('[CLIPBOARD DEBUG] Serialized JSON string size:', jsonStr.length);
        
        if (e.clipboardData) {
          e.clipboardData.setData('text/plain', jsonStr);
          console.log('[CLIPBOARD DEBUG] Synchronous e.clipboardData.setData executed');
        } else {
          console.warn('[CLIPBOARD DEBUG] e.clipboardData is not available');
        }

        // Async fallback write
        setTimeout(() => {
          navigator.clipboard.writeText(jsonStr)
            .then(() => console.log('[CLIPBOARD DEBUG] Copy Async navigator.clipboard.writeText successful'))
            .catch(err => console.error('[CLIPBOARD DEBUG] Copy Async navigator.clipboard.writeText failed:', err));
        }, 0);
      }
    };

    const onDocCut = (e) => {
      console.log('[CLIPBOARD DEBUG] onDocCut event fired');
      if (docOpen || fileOpen) {
        console.log('[CLIPBOARD DEBUG] Ignored: docOpen or fileOpen is true');
        return;
      }
      const af = document.activeElement;
      if (af &&
          ((af.tagName || '').toLowerCase() === 'input' ||
           (af.tagName || '').toLowerCase() === 'textarea' ||
           (af.isContentEditable && af !== pasteIntRef.current))) {
        console.log('[CLIPBOARD DEBUG] Ignored: Focus is on editable element:', af);
        return; // Let native cut handle it
      }

      const selectedItems = current.items.filter(it => selectedIds.includes(it.id) || (selectedIds.length === 0 && it.id === selected));
      console.log('[CLIPBOARD DEBUG] Selected items for cut:', selectedItems);
      if (selectedItems.length > 0) {
        e.preventDefault();
        const selectedItemIds = selectedItems.map(it => it.id);
        const selectedConnectors = (current.connectors || []).filter(co =>
          selectedIds.includes(co.id) ||
          (selectedItemIds.includes(co.fromEnd?.itemId) && selectedItemIds.includes(co.toEnd?.itemId))
        );
        
        const copiedData = {
          odinote: true,
          items: JSON.parse(JSON.stringify(selectedItems)),
          connectors: JSON.parse(JSON.stringify(selectedConnectors)),
        };
        window._odiCopiedData = copiedData;
        window._odiCopiedItem = copiedData.items[0];
        
        const jsonStr = JSON.stringify(copiedData);
        console.log('[CLIPBOARD DEBUG] Serialized JSON string size:', jsonStr.length);
        
        if (e.clipboardData) {
          e.clipboardData.setData('text/plain', jsonStr);
          console.log('[CLIPBOARD DEBUG] Synchronous e.clipboardData.setData executed');
        } else {
          console.warn('[CLIPBOARD DEBUG] e.clipboardData is not available');
        }

        // Async fallback write
        setTimeout(() => {
          navigator.clipboard.writeText(jsonStr)
            .then(() => console.log('[CLIPBOARD DEBUG] Cut Async navigator.clipboard.writeText successful'))
            .catch(err => console.error('[CLIPBOARD DEBUG] Cut Async navigator.clipboard.writeText failed:', err));
        }, 0);

        // Delete the cut items
        setCanvases(prev => {
          const c = prev[currentId];
          return { ...prev, [currentId]: {
            ...c,
            items: c.items.filter(it => !selectedItemIds.includes(it.id)),
            connectors: (c.connectors || []).filter(co => !selectedItemIds.includes(co.id) && !selectedItemIds.includes(co.fromEnd?.itemId) && !selectedItemIds.includes(co.toEnd?.itemId)),
          }};
        });
        setSelectedIds([]); setSelected(null);
      }
    };

    document.addEventListener('paste', onDocPaste);
    document.addEventListener('copy', onDocCopy);
    document.addEventListener('cut', onDocCut);
    return () => {
      document.removeEventListener('paste', onDocPaste);
      document.removeEventListener('copy', onDocCopy);
      document.removeEventListener('cut', onDocCut);
    };
  });

  // ───── Coordinates ─────
  const screenToCanvas = (clientX, clientY) => {
    const rect = surfaceRef.current.getBoundingClientRect();
    const p = panRef.current || pan;
    const s = scaleRef.current || scale;
    return {
      x: (clientX - rect.left - p.x) / s,
      y: (clientY - rect.top - p.y) / s,
    };
  };

  // ───── Item updates ─────
  const updateItem = useCallbackCanvas((itemId, patch) => {
    setCanvases(prev => {
      const c = prev[currentId];
      const it = c.items.find(x => x.id === itemId);
      let nextCanvases = { ...prev };
      if (it && it.type === 'board' && patch.content && it.canvasId) {
        if (nextCanvases[it.canvasId]) {
          nextCanvases[it.canvasId] = {
            ...nextCanvases[it.canvasId],
            title: { ...(nextCanvases[it.canvasId].title || {}), ...patch.content }
          };
        }
      }
      nextCanvases[currentId] = {
        ...c,
        items: c.items.map(item => item.id === itemId ? { ...item, ...patch } : item)
      };
      return nextCanvases;
    });
  // eslint-disable-next-line
  }, [currentId]);

  const updateItemSilent = (itemId, patch) => {
    skipHistory.current = true;
    _setCanvases(prev => {
      const c = prev[currentId];
      const next = { ...prev, [currentId]: { ...c, items: c.items.map(it => it.id === itemId ? { ...it, ...patch } : it) } };
      return next;
    });
  };

  // ── Entering and leaving the crop (src/recorte-logica.js) ──
  // On entering, the box opens to the whole photo with its real shape; on
  // leaving, it fits to the chosen part. That way the image doesn't stay
  // distorted (noticed by users). Entering is silent (it isn't a change yet)
  // and leaving is a normal undo step. It looks for the node in all the
  // canvases: if the board is switched midway, the earlier image is also fitted.
  // A rotated node stays as before: moving its box without accounting for the
  // rotation would misplace it.
  const cambiaCajaDe = (id, calcula, silencioso) => {
    const aplica = (prev) => {
      for (const cid of Object.keys(prev)) {
        const c = prev[cid];
        const it = c && (c.items || []).find(x => x.id === id);
        if (!it) continue;
        const caja = it.rot ? null : calcula(it);
        if (!caja) return prev;
        return { ...prev, [cid]: { ...c, items: c.items.map(x => x.id === id ? { ...x, ...caja } : x) } };
      }
      return prev;
    };
    if (silencioso) { skipHistory.current = true; _setCanvases(aplica); } else setCanvases(aplica);
  };
  const setCroppingId = (id) => {
    const R = window.OdiRecorte;
    const antes = croppingIdRef.current;
    if (antes === id) return;
    if (R && antes) cambiaCajaDe(antes, (it) => it.type === 'image' ? R.redondea(R.cierra(it, R.recorteDe(it))) : null, false);
    if (R && id) cambiaCajaDe(id, (it) => it.type === 'image' ? R.abre(it) : null, true);
    croppingIdRef.current = id;
    setCroppingIdEstado(id);
  };
  // Choosing another node (or none) while cropping closes the crop: otherwise
  // the image stayed open at full size with its handles beneath whatever was
  // chosen afterward.
  useEffectCanvas(() => {
    if (croppingIdRef.current && selected !== croppingIdRef.current) setCroppingId(null);
  // eslint-disable-next-line
  }, [selected]);

  // Move several items together (used when dragging a connector to translate its attached nodes)
  const dragItemsSilent = (updates) => {
    document.body.classList.add('odi-busy');
    skipHistory.current = true;
    _setCanvases(prev => {
      const c = prev[currentId];
      return { ...prev, [currentId]: { ...c, items: c.items.map(it => {
        const u = updates.find(x => x.id === it.id);
        return u ? { ...it, x: u.x, y: u.y, _dragging: true } : it;
      }) } };
    });
  };
  const commitItemsDrag = (ids) => {
    document.body.classList.remove('odi-busy');
    setCanvases(prev => {
      const c = prev[currentId];
      return { ...prev, [currentId]: {
        ...c,
        // The bends of straight arrows already moved with the nodes; on release they
        // are not "cleaned": that repositioned them on their own.
        items: c.items.map(it => ids.includes(it.id) ? { ...it, _dragging: false } : it),
      }};
    });
  };

  // ───── Drawing mode ─────
  //
  // Inside the mode you work in CANVAS coordinates, not the node's: that way
  // you can keep drawing outside the current box and the box adjusts itself on
  // saving. The node stores the strokes in its own space (vw × vh) so it can
  // be stretched without distorting the data.
  const drawMovingRef = useRefCanvas(false);

  const strokesToCanvasSpace = (item) => {
    const D = window.OdiDraw;
    const vw = item.vw || item.w || 1;
    const vh = item.vh || item.h || 1;
    const scaled = D.scaleStrokes(item.strokes || [], (item.w || vw) / vw, (item.h || vh) / vh);
    return D.translateStrokes(scaled, item.x, item.y);
  };

  const enterDrawMode = (itemId) => {
    const it = (canvasesLiveRef.current[currentId].items || []).find(i => i.id === itemId);
    if (!it || it.type !== 'draw') return;
    // The "open me on birth" mark is consumed HERE, not on saving. It is saved
    // to disk with the rest of the node, so if the session ended by a restart
    // instead of by Save, the mark survived and that node went on to steal
    // drawing mode from the next one created.
    if (it._startDrawing) updateItemSilent(itemId, { _startDrawing: false });
    setSelected(itemId);
    setEditing(null);
    setSelectedStrokeId(null);
    setDrawTool('pen');
    setDrawSession({ strokes: strokesToCanvasSpace(it), past: [], future: [] });
    setDrawingId(itemId);
  };

  // Each change of the session saves the previous state for the mode's OWN
  // undo (the bar's buttons), which doesn't touch the canvas history.
  const applyDrawChange = (fn) => {
    setDrawSession(s => {
      if (!s) return s;
      const next = fn(s.strokes);
      if (next === s.strokes) return s;
      const past = [...s.past, s.strokes].slice(-60);
      return { strokes: next, past, future: [] };
    });
  };

  const commitStroke = (stroke) => applyDrawChange(list => [...list, stroke]);

  const eraseStroke = (id) => applyDrawChange(list => {
    if (!list.some(s => s.id === id)) return list;
    return list.filter(s => s.id !== id);
  });

  // The eraser: removes a circle of the strokes at every point it passes over
  // (see OdiDraw.eraseArea). A whole pass, from press to release, is ONE undo
  // step; otherwise every mouse movement would be one.
  const drawErasingRef = useRefCanvas(false);
  const eraseArea = (puntos, r, fase) => {
    if (fase === 'fin') { drawErasingRef.current = false; return; }
    if (fase === 'inicio') drawErasingRef.current = false;
    const D = window.OdiDraw;
    const corta = (lista) => puntos.reduce((l, p) => D.eraseArea(l, p.x, p.y, r), lista);
    setDrawSession(s => {
      if (!s) return s;
      const next = corta(s.strokes);
      if (next === s.strokes) return s;
      if (drawErasingRef.current) return { ...s, strokes: next };
      drawErasingRef.current = true;
      return { strokes: next, past: [...s.past, s.strokes].slice(-60), future: [] };
    });
  };

  const moveStroke = (id, dx, dy, isEnd) => {
    if (isEnd) { drawMovingRef.current = false; return; }
    const D = window.OdiDraw;
    // A whole drag is ONE undo step, not one per pixel traveled.
    if (!drawMovingRef.current) {
      drawMovingRef.current = true;
      applyDrawChange(list => list.map(s => s.id === id ? { ...s, pts: D.translateStrokes([s], dx, dy)[0].pts } : s));
      return;
    }
    setDrawSession(s => s && ({
      ...s,
      strokes: s.strokes.map(st => st.id === id ? { ...st, pts: D.translateStrokes([st], dx, dy)[0].pts } : st),
    }));
  };

  const recolorStroke = (hex) => {
    setDrawColor(hex);
    // Choosing a color means wanting to paint with it: if you were on Move or
    // on the eraser, it goes back to the pencil. Otherwise the next stroke
    // didn't come out and it seemed the color hadn't changed ("I hit change
    // color and nothing happened"). Not with a stroke chosen: there the color
    // is for that stroke.
    if (!selectedStrokeId) {
      if (drawTool !== 'pen') setDrawTool('pen');
      return;
    }
    applyDrawChange(list => list.map(s => s.id === selectedStrokeId ? { ...s, color: hex } : s));
  };

  const deleteSelectedStroke = () => {
    if (!selectedStrokeId) return;
    eraseStroke(selectedStrokeId);
    setSelectedStrokeId(null);
  };

  const drawUndo = () => setDrawSession(s => {
    if (!s || !s.past.length) return s;
    const prev = s.past[s.past.length - 1];
    return { strokes: prev, past: s.past.slice(0, -1), future: [s.strokes, ...s.future].slice(0, 60) };
  });

  const drawRedo = () => setDrawSession(s => {
    if (!s || !s.future.length) return s;
    return { strokes: s.future[0], past: [...s.past, s.strokes], future: s.future.slice(1) };
  });

  const exitDrawMode = () => {
    setDrawingId(null);
    setDrawSession(null);
    setSelectedStrokeId(null);
    drawMovingRef.current = false;
  };

  // Save: the node's box fits what is drawn (otherwise it would be a huge
  // half-empty rectangle) and the strokes move to the node's space.
  const saveDrawing = () => {
    const D = window.OdiDraw;
    const id = drawingId;
    const session = drawSession;
    if (!id || !session) { exitDrawMode(); return; }
    const strokes = session.strokes;
    if (!strokes.length) {
      // Everything was erased: the empty node paints nothing on the canvas.
      deleteItem(id);
      exitDrawMode();
      return;
    }
    const b = D.strokesBounds(strokes);
    const pad = 6;
    const x = Math.round(b.x - pad);
    const y = Math.round(b.y - pad);
    const w = Math.round(b.w + pad * 2);
    const h = Math.round(b.h + pad * 2);
    window.odiTrack && window.odiTrack('dibujo_guardado', { trazos: strokes.length });
    updateItem(id, {
      strokes: D.translateStrokes(strokes, -x, -y),
      x, y, w, h, vw: w, vh: h,
      _startDrawing: false,
    });
    exitDrawMode();
    window.playAudioTone && window.playAudioTone('click');
  };

  const discardDrawing = () => {
    const id = drawingId;
    const it = id ? (canvasesLiveRef.current[currentId].items || []).find(i => i.id === id) : null;
    // A freshly created node that is discarded without a single stroke must not
    // stay as an invisible box in the middle of the canvas.
    if (it && it.type === 'draw' && !(it.strokes || []).length) deleteItem(id);
    exitDrawMode();
  };

  // A freshly dropped drawing node opens the mode by itself.
  //
  // `_new` is also required, which the canvas turns off 300 ms after creating
  // a node and so is only valid inside this session. Without it, a node left
  // half-done (the page was reloaded before saving) kept the mark on disk and
  // stole drawing mode from the next node created.
  useEffectCanvas(() => {
    if (drawingId) return;
    const pend = (current.items || []).find(i => i.type === 'draw' && i._startDrawing && i._new);
    if (pend) enterDrawMode(pend.id);
    // eslint-disable-next-line
  }, [current.items, drawingId]);

  // If the node being drawn disappears (undo, deletion from somewhere
  // else), the mode closes by itself instead of staying there painting in the air.
  useEffectCanvas(() => {
    if (!drawingId) return;
    if (!(current.items || []).some(i => i.id === drawingId)) exitDrawMode();
    // eslint-disable-next-line
  }, [current.items, drawingId]);

  const updateConnector = useCallbackCanvas((connId, patch) => {
    skipHistory.current = true;
    setCanvases(prev => {
      const c = prev[currentId];
      return { ...prev, [currentId]: { ...c, connectors: (c.connectors || []).map(co => co.id === connId ? { ...co, ...patch } : co) } };
    });
  // eslint-disable-next-line
  }, [currentId]);

  const addConnector = (fromEnd, toEnd) => {
    window.playAudioTone && window.playAudioTone('connect');
    setCanvases(prev => {
      const c = prev[currentId];
      const conns = c.connectors || [];
      const newConn = {
        id: `cn-${Date.now()}-${Math.floor(Math.random()*9999)}`,
        fromEnd, toEnd,
        bend: { x: 0, y: 0 },
        isColorExplicit: false,
      };
      return { ...prev, [currentId]: { ...c, connectors: [...conns, newConn] } };
    });
  };

  // An arrow's lock. If it is locked by its nodes, removing its own doesn't
  // release it: this is explained instead of doing nothing.
  const alternaBloqueoFlecha = (connId) => {
    const co = (current.connectors || []).find(x => x.id === connId);
    if (!co) return;
    if (!co.bloqueado && flechaPorNodos(co)) {
      window.showToast && window.showToast(window.t('Está bloqueada porque uno de sus nodos tiene el candado.', 'It is locked because one of its nodes is locked.'));
      return;
    }
    setCanvases(prev => {
      const c = prev[currentId];
      if (!c) return prev;
      return { ...prev, [currentId]: { ...c, connectors: (c.connectors || []).map(x => x.id === connId ? { ...x, bloqueado: !co.bloqueado } : x) } };
    });
    window.playAudioTone && window.playAudioTone('click');
  };

  const deleteConnector = (connId) => {
    window.playAudioTone && window.playAudioTone('delete');
    setCanvases(prev => {
      const c = prev[currentId];
      return { ...prev, [currentId]: { ...c, connectors: (c.connectors || []).filter(co => co.id !== connId) } };
    });
    setSelectedConn(null);
  };

  // ───── Surface mousedown ─────
  // ───── The space bar moves the canvas ─────
  //
  // It is the gesture learned by those coming from Photoshop, Figma or
  // Blender, and it helps out mice without a middle button.
  //
  // The delicate part is not stealing the space from whoever is typing: inside
  // a note, a title or any field, a space is a space, period. That's why the
  // focus is checked first. It is also released when the window is lost, or on
  // returning the space would have stayed "pressed".
  useEffectCanvas(() => {
    // Is someone REALLY typing?
    //
    // Checking whether focus is on something editable is not enough. When a
    // node is selected, focus stays inside it —in its text div— even if
    // nothing is being typed, so with the naive check the space bar stopped
    // working as soon as you touched a node: it was the normal case, not the
    // rare one.
    //
    // A form field (the search, a title) always wins: there a space is a space.
    // And so is any editable text, EXCEPT the invisible image-paste field,
    // which is the one that keeps focus when choosing a node. Before, a text
    // only counted if a node was OPEN for editing, and the document editor and
    // the image captions (which are typed without opening the node) were left
    // without spaces: someone using 1.2.0 reported it.
    const escribiendo = () => {
      const ae = document.activeElement;
      if (!ae) return false;
      if (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA') return true;
      if (ae.isContentEditable) {
        if (ae === pasteIntRef.current || (ae.closest && ae.closest('[data-paste-interceptor]'))) return false;
        return true;
      }
      return false;
    };
    const bajar = (e) => {
      if (e.code !== 'Space' || e.repeat || escribiendo()) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      espacioRef.current = true;
      setEspacio(true);
      // Without this the page scrolls and, if a button has focus, the space
      // presses it.
      e.preventDefault();
    };
    const soltar = () => { espacioRef.current = false; setEspacio(false); };
    const subir = (e) => { if (e.code === 'Space') soltar(); };
    window.addEventListener('keydown', bajar);
    window.addEventListener('keyup', subir);
    window.addEventListener('blur', soltar);
    return () => {
      window.removeEventListener('keydown', bajar);
      window.removeEventListener('keyup', subir);
      window.removeEventListener('blur', soltar);
    };
  }, []);

  // Dragging the canvas. The middle button, Alt and the space bar share it,
  // so it lives here and not inside a single handler.
  const empiezaPan = (e) => {
    e.preventDefault();
    const startX = e.clientX, startY = e.clientY, startPan = { ...panRef.current };
    setPaneando(true);
    const onMove = (ev) => setPan({ x: startPan.x + ev.clientX - startX, y: startPan.y + ev.clientY - startY });
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setPaneando(false);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // With the space pressed, EVERYTHING drags the canvas: it doesn't matter
  // whether the mouse is over a node, a handle or an arrow. That's why this
  // check is called first in every gesture and cuts off the rest.
  const panearSiEspacio = (e) => {
    if (!espacioRef.current || e.button !== 0) return false;
    e.stopPropagation();
    empiezaPan(e);
    return true;
  };

  const onSurfaceMouseDown = (e) => {
    if (panearSiEspacio(e)) return;
    // Only on an empty place: a press on a board is how one goes into it. And
    // with a finger the surface is for moving around: there it's the button.
    if (eligiendo && eligiendo.modo === 'llevar' && e.button === 0 && !e.altKey && !window.odiLastInputWasTouch
        && !e.target.closest('[data-item-id]')) {
      e.preventDefault(); e.stopPropagation();
      ponLaQueLlevo(screenToCanvas(e.clientX, e.clientY));
      return;
    }
    if (e.button === 2) return; // right-click is handled by the create menu, not the marquee
    if (!surfaceRef.current.contains(e.target)) return;
    const isSurface =
      e.target === surfaceRef.current ||
      e.target.classList.contains('canvas-surface') ||
      e.target.classList.contains('canvas-content') ||
      e.target.classList.contains('connectors') ||
      e.target.classList.contains('board-cover-grid');
    // With a tool chosen, a click ON TOP of a node also places the new node
    // (as in Miro or FigJam). Before, nothing happened: the tool stayed chosen
    // and whatever was typed afterward was lost. Text fields stay out: there
    // the click is for typing.
    const sobreNodo = activeTool && activeTool !== 'line' && !!e.target.closest('[data-item-id]') &&
      !e.target.closest('input, textarea, select, [contenteditable="true"]');

    if (!isSurface && !sobreNodo) return;

    // Commit any open inline editor (cell/event/etc.) — the marquee preventDefault below would
    // otherwise keep the focused input from blurring, leaving it stuck in edit mode.
    const ae = document.activeElement;
    if (ae && ae !== pasteIntRef.current && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.isContentEditable)) {
      ae.blur();
    }

    setContextMenu(null);
    setShowBgSelector(false);

    // panning
    if (e.button === 1 || e.altKey) {
      empiezaPan(e);
      return;
    }

    // line tool from empty canvas → start a free arrow
    if (activeTool === 'line') {
      e.preventDefault();
      startLineDrag(e, null);
      return;
    }

    // tool placement (drag-to-create)
    if (activeTool && activeTool !== 'line') {
      e.preventDefault();
      const startPt = screenToCanvas(e.clientX, e.clientY);
      setDragCreate({ sx: startPt.x, sy: startPt.y, x: startPt.x, y: startPt.y, w: 0, h: 0 });

      const onMove = (ev) => {
        const p = screenToCanvas(ev.clientX, ev.clientY);
        setDragCreate(d => d && ({
          sx: d.sx, sy: d.sy,
          x: Math.min(d.sx, p.x),
          y: Math.min(d.sy, p.y),
          w: Math.abs(p.x - d.sx),
          h: Math.abs(p.y - d.sy),
        }));
      };
      const onUp = (ev) => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        const p = screenToCanvas(ev.clientX, ev.clientY);
        const sx = startPt.x, sy = startPt.y;
        const dx = Math.abs(p.x - sx);
        const dy = Math.abs(p.y - sy);
        const small = dx < 14 && dy < 14;
        const w = small ? 0 : dx;
        const h = small ? 0 : dy;
        const def = defaultDims(activeTool);
        const x = small ? sx - def.w / 2 : Math.min(sx, p.x);
        const y = small ? sy - def.h / 2 : Math.min(sy, p.y);
        const item = makeNewItem(activeTool, x, y, w, h, lang);
        if (item) {
          window.playAudioTone && window.playAudioTone('create');
          setCanvases(prev => {
            const c = prev[currentId];
            const next = { ...prev, [currentId]: { ...c, items: [...c.items, item] } };
            if (item.type === 'board') {
              next[item.canvasId] = {
                title: item.content,
                parent: currentId,
                parentLabel: c.title,
                items: [], connectors: [],
              };
            }
            return next;
          });
          setSelected(item.id);
          // auto-enter edit mode for text types
          if (['note','comment','bigtitle','shape','separator'].includes(item.type) && !skipAutoEdit()) {
            setTimeout(() => setEditing(item.id), 40);
          }
          if (item.type === 'doc') {
            setTimeout(() => setDocOpen({ id: item.id }), 40);
          }
          if (['link','todo','board','column','map','frame'].includes(item.type)) {
            // for these, edit mode just allows inline rename / URL input
            setTimeout(() => setEditing(item.id), 40);
          }
        }
        setDragCreate(null);
        setActiveTool(null);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
      return;
    }

    // Drag-rectangle selection (marquee) — empty canvas, no tool
    e.preventDefault();
    const startPt = screenToCanvas(e.clientX, e.clientY);
    let didDrag = false;
    setMarquee({ sx: startPt.x, sy: startPt.y, x: startPt.x, y: startPt.y, w: 0, h: 0 });

    const onMove = (ev) => {
      const p = screenToCanvas(ev.clientX, ev.clientY);
      const dx = ev.clientX - e.clientX;
      const dy = ev.clientY - e.clientY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) didDrag = true;
      setMarquee({
        sx: startPt.x, sy: startPt.y,
        x: Math.min(startPt.x, p.x),
        y: Math.min(startPt.y, p.y),
        w: Math.abs(p.x - startPt.x),
        h: Math.abs(p.y - startPt.y),
      });
    };
    const onUp = (ev) => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      const p = screenToCanvas(ev.clientX, ev.clientY);
      setMarquee(null);

      if (!didDrag) {
        if (e.shiftKey || ev.shiftKey) {
          // If Shift+Click on the empty canvas, we don't deselect anything
          return;
        }
        // Click on empty canvas → just deselect
        if (croppingId) setCroppingId(null);
        setSelected(null);
        setSelectedIds([]);
        setSelectedConn(null);
        setEditing(null);
        setEditingChildState(null);
        return;
      }

      // Compute selection rect in canvas coords
      const rx = Math.min(startPt.x, p.x);
      const ry = Math.min(startPt.y, p.y);
      const rw = Math.abs(p.x - startPt.x);
      const rh = Math.abs(p.y - startPt.y);
      // Touching a node of a group with the box takes the whole group.
      const hits = conGrupos(current.items.filter(it => {
        const { x: ix, y: iy, w: iw, h: ih } = cajaVisible(it);
        // intersection test (any overlap counts)
        return !(ix + iw < rx || ix > rx + rw || iy + ih < ry || iy > ry + rh);
      }).map(it => it.id));

      if (e.shiftKey || ev.shiftKey) {
        // Additive selection with Shift
        let baseSelected = [...selectedIds];
        if (selected && !baseSelected.includes(selected)) {
          baseSelected.push(selected);
        }
        const union = Array.from(new Set([...baseSelected, ...hits]));
        setSelectedIds(union);
        setSelected(union.length === 1 ? union[0] : null);
      } else {
        setSelectedIds(hits);
        setSelected(hits.length === 1 ? hits[0] : null);
      }
      setSelectedConn(null);
      setEditing(null);
      setEditingChildState(null);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Double-click on empty canvas → drop a note where the cursor is
  const onSurfaceDoubleClick = (e) => {
    if (activeTool || soloVer) return;
    if (!surfaceRef.current || !surfaceRef.current.contains(e.target)) return;
    const isEmpty =
      e.target === surfaceRef.current ||
      e.target.classList.contains('canvas-surface') ||
      e.target.classList.contains('canvas-content') ||
      e.target.classList.contains('connectors');
    if (!isEmpty) return;
    const p = screenToCanvas(e.clientX, e.clientY);
    const def = defaultDims('note');
    const item = makeNewItem('note', p.x - def.w / 2, p.y - def.h / 2, 0, 0, lang);
    if (!item) return;
    window.playAudioTone && window.playAudioTone('create');
    setCanvases(prev => {
      const c = prev[currentId];
      return { ...prev, [currentId]: { ...c, items: [...c.items, item] } };
    });
    setSelected(item.id);
    setSelectedIds([]);
    setTimeout(() => setEditing(item.id), 40);
  };

  // Create a node centered at the given canvas coords (used by the right-click menu)
  const createNodeAt = (type, cx, cy) => {
    if (type === 'line') { setActiveTool('line'); return; }
    const def = defaultDims(type);
    const item = makeNewItem(type, cx - def.w / 2, cy - def.h / 2, 0, 0, lang);
    if (!item) return;
    window.playAudioTone && window.playAudioTone('create');
    setCanvases(prev => {
      const c = prev[currentId];
      const next = { ...prev, [currentId]: { ...c, items: [...c.items, item] } };
      if (item.type === 'board') {
        next[item.canvasId] = { title: item.content, parent: currentId, parentLabel: c.title, items: [], connectors: [] };
      }
      return next;
    });
    setSelected(item.id);
    setSelectedIds([]);
    if (item.type === 'doc') setTimeout(() => setDocOpen({ id: item.id }), 40);
    else if (['note','comment','link','todo','board','column','shape','separator'].includes(item.type)) setTimeout(() => setEditing(item.id), 40);
  };

  const selectAllItems = () => {
    const itemIds = current.items.map(i => i.id);
    const connIds = (current.connectors || []).map(c => c.id);
    setSelectedIds([...itemIds, ...connIds]);
    setSelected(null);
    setSelectedConn(null);
  };

  // Right-click on empty canvas → quick-create menu
  const onSurfaceContextMenu = (e) => {
    if (activeTool) return;
    if (e.target.closest('.item') || e.target.closest('.connector-hit')) return;
    e.preventDefault();
    const rect = surfaceRef.current.getBoundingClientRect();
    const cpt = screenToCanvas(e.clientX, e.clientY);
    setContextMenu({ x: e.clientX - rect.left, y: e.clientY - rect.top, canvas: true, cx: cpt.x, cy: cpt.y });
  };

  // ───── Item drag (with column drop detection) ─────
  // ── Groups and locks ──
  //
  // A group is a mark on each node (grupo: 'g-…'), not a separate object: that
  // way it travels, is copied and is undone with the node without touching
  // anything else. Pressing any one takes the whole group (see startDragItem).
  // A locked node (bloqueado: true) can be chosen —to unlock it— but doesn't
  // move, stretch, rotate or get deleted: the lock requested by whoever tried it.
  // The box a node takes up on screen, counting its rotation: the selection box
  // measured the unrotated box, and a tilted node wasn't picked up by the
  // corner that sticks out.
  const cajaVisible = (it) => {
    const w = it.w !== undefined ? it.w : defaultDims(it.type).w;
    const h = it.type === 'frame' ? 36 : (it.h !== undefined ? it.h : defaultDims(it.type).h);
    if (!it.rot) return { x: it.x, y: it.y, w, h };
    const a = it.rot * Math.PI / 180, cs = Math.abs(Math.cos(a)), sn = Math.abs(Math.sin(a));
    const W = w * cs + h * sn, H = w * sn + h * cs;
    const cx = it.x + w / 2, cy = it.y + h / 2;
    return { x: cx - W / 2, y: cy - H / 2, w: W, h: H };
  };
  const conGrupos = (ids) => {
    const items = current.items || [];
    const grupos = new Set(items.filter(it => ids.includes(it.id) && it.grupo).map(it => it.grupo));
    if (!grupos.size) return ids;
    return Array.from(new Set([...ids, ...items.filter(it => it.grupo && grupos.has(it.grupo)).map(it => it.id)]));
  };
  const idsElegidos = () => (selectedIds.length ? selectedIds : (selected ? [selected] : []));
  const agrupaSeleccion = () => {
    const ids = conGrupos(selectedIds);
    if (ids.length < 2) return;
    const g = `g-${Date.now()}-${Math.floor(Math.random() * 99999)}`;
    setCanvases(prev => {
      const c = prev[currentId];
      return { ...prev, [currentId]: { ...c, items: c.items.map(it => ids.includes(it.id) ? { ...it, grupo: g } : it) } };
    });
    setSelected(null); setSelectedIds(ids);
    window.playAudioTone && window.playAudioTone('create');
  };
  const desagrupaSeleccion = () => {
    const ids = idsElegidos();
    const grupos = new Set(current.items.filter(it => ids.includes(it.id) && it.grupo).map(it => it.grupo));
    if (!grupos.size) return;
    setCanvases(prev => {
      const c = prev[currentId];
      return { ...prev, [currentId]: { ...c, items: c.items.map(it => (it.grupo && grupos.has(it.grupo)) ? { ...it, grupo: null } : it) } };
    });
    window.playAudioTone && window.playAudioTone('click');
  };
  const alternaBloqueo = () => {
    const ids = idsElegidos();
    if (!ids.length) return;
    const bloquear = current.items.some(it => ids.includes(it.id) && !it.bloqueado);
    setCanvases(prev => {
      const c = prev[currentId];
      return { ...prev, [currentId]: { ...c, items: c.items.map(it => ids.includes(it.id) ? { ...it, bloqueado: bloquear } : it) } };
    });
    window.playAudioTone && window.playAudioTone('click');
  };
  const avisaBloqueado = () => window.showToast && window.showToast(window.t(
    'Está bloqueado: quítale el candado para moverlo o borrarlo.',
    'It is locked: unlock it to move or delete it.'));
  // An arrow is locked if it has its own lock or if it is attached to a node
  // that has one (Connector.jsx does the same calculation so as not to let it
  // move). With the same box the arrow paints (window.getNodeRect): so a card
  // inside a locked column counts too.
  const nodoDeExtremo = (end) => (end && end.itemId && window.getNodeRect) ? window.getNodeRect(end.itemId, current.items || []) : null;
  const flechaPorNodos = (conn) => {
    const a = nodoDeExtremo(conn.fromEnd || (conn.from ? { itemId: conn.from } : null));
    const b = nodoDeExtremo(conn.toEnd || (conn.to ? { itemId: conn.to } : null));
    return !!((a && a.bloqueado) || (b && b.bloqueado));
  };
  const flechaBloqueada = (conn) => !!(conn && (conn.bloqueado || flechaPorNodos(conn)));
  const avisaFlechaBloqueada = () => window.showToast && window.showToast(window.t(
    'Está bloqueada: quítale el candado (a ella o a sus nodos) para moverla o borrarla.',
    'It is locked: unlock it (or its nodes) to move or delete it.'));

  // ── Templates (window.OdiPlantillas) ──
  // They are placed at the center of what is being viewed, all at once (a
  // single undo step) and stay chosen, so they can be moved together elsewhere.
  const [plantillasAbiertas, setPlantillasAbiertas] = useStateCanvas(false);
  // Like any menu: Escape or a click outside close it. Without this it stayed
  // open covering the canvas until the button was pressed again.
  useEffectCanvas(() => {
    if (!plantillasAbiertas) return;
    const tecla = (e) => { if (e.key === 'Escape') { e.stopPropagation(); setPlantillasAbiertas(false); } };
    const fuera = (e) => { if (!e.target.closest || !e.target.closest('.plantillas-esquina')) setPlantillasAbiertas(false); };
    document.addEventListener('keydown', tecla, true);
    document.addEventListener('pointerdown', fuera, true);
    return () => {
      document.removeEventListener('keydown', tecla, true);
      document.removeEventListener('pointerdown', fuera, true);
    };
  }, [plantillasAbiertas]);
  const ponPlantilla = (id) => {
    const P = window.OdiPlantillas;
    const pl = P && P.PLANTILLAS.find(x => x.id === id);
    if (!pl) return;
    const { w, h } = P.caja(pl);
    const rect = surfaceRef.current ? surfaceRef.current.getBoundingClientRect() : { width: window.innerWidth, height: window.innerHeight };
    let ox = Math.round((rect.width / 2 - pan.x) / scale - w / 2);
    const oy = Math.round((rect.height / 2 - pan.y) / scale - h / 2);
    // It must not land on top of what is already there: if its box overlaps any
    // node, it is shifted to the right of what it overlaps (up to twenty times)
    // and the view goes along with it. Before, it was placed in the center even
    // with a full board underneath.
    const existentes = (current && current.items) || [];
    const margen = 40;
    const pisa = (x0) => existentes.filter(it => it.x < x0 + w + margen && it.x + (it.w || 0) > x0 - margen
      && it.y < oy + h + margen && it.y + (it.h || 0) > oy - margen);
    let corrida = false;
    for (let i = 0; i < 20; i++) {
      const p = pisa(ox);
      if (!p.length) break;
      ox = Math.round(Math.max(...p.map(it => it.x + (it.w || 0))) + 60);
      corrida = true;
    }
    if (corrida) setPan({ x: Math.round(rect.width / 2 - (ox + w / 2) * scale), y: pan.y });
    const sello = Date.now();
    const porRef = {};
    // Without «const { a, ...resto } = n»: the browser's Babel turns it into
    // a global variable _excluded, and another file already has its own; when
    // loaded together the page went blank.
    const sinCampos = (o, fuera) => { const r = {}; Object.keys(o).forEach(k => { if (fuera.indexOf(k) === -1) r[k] = o[k]; }); return r; };
    // In the other nine languages, each { es, en } text of the template is
    // translated when placed (and saved in its language inside the text
    // itself, which is the first thing pickLang looks at). The notes are
    // "title + help" in HTML: each piece is translated. What isn't in the
    // catalog stays in English, as before.
    const traduceTextos = (o) => {
      if (lang === 'es' || lang === 'en' || !window.odiTraduce || !window.odiTraduce.fija) return o;
      const fija = (es, en) => window.odiTraduce.fija(lang, es, en);
      const visita = (v) => {
        if (Array.isArray(v)) { v.forEach(visita); return; }
        if (!v || typeof v !== 'object') return;
        if (typeof v.es === 'string' && typeof v.en === 'string' && !v[lang]) {
          let t = fija(v.es, v.en);
          if (!t) {
            const re = /^<p><b>([\s\S]*?)<\/b><\/p><p>([\s\S]*?)<\/p>$/;
            const me = v.es.match(re), mn = v.en.match(re);
            if (me && mn) {
              const ti = fija(me[1], mn[1]), ay = fija(me[2], mn[2]);
              if (ti || ay) t = '<p><b>' + (ti || mn[1]) + '</b></p><p>' + (ay || mn[2]) + '</p>';
            }
          }
          if (t) v[lang] = t;
        }
        Object.keys(v).forEach(k => visita(v[k]));
      };
      visita(o);
      return o;
    };
    const nuevos = pl.nodos.map((n, k) => {
      const { ref, tipo, x, y, w: nw, h: nh, hijos } = n;
      const resto = sinCampos(n, ['ref', 'tipo', 'x', 'y', 'w', 'h', 'hijos']);
      const it = makeNewItem(tipo, ox + x, oy + y, nw, nh, lang);
      // makeNewItem sets the id from the time in milliseconds: twelve nodes in
      // the same millisecond could repeat it.
      it.id = `it-${sello}-pl${k}-${Math.floor(Math.random() * 99999)}`;
      Object.assign(it, traduceTextos(JSON.parse(JSON.stringify(resto))));
      if (hijos) {
        it.children = hijos.map((hj, j) => {
          const tipoHijo = hj.tipo;
          const restoHijo = sinCampos(hj, ['tipo']);
          const hijo = makeNewItem(tipoHijo, 0, 0, undefined, hj.h, lang);
          return { ...hijo, ...traduceTextos(JSON.parse(JSON.stringify(restoHijo))), id: `${it.id}-h${j}` };
        });
      }
      porRef[ref] = it.id;
      return it;
    });
    const flechas = (pl.flechas || []).map(([a, b], k) => ({
      id: `cn-${sello}-pl${k}-${Math.floor(Math.random() * 9999)}`,
      fromEnd: { itemId: porRef[a] }, toEnd: { itemId: porRef[b] },
      bend: { x: 0, y: 0 }, isColorExplicit: false,
    }));
    setCanvases(prev => {
      const c = prev[currentId];
      return { ...prev, [currentId]: { ...c, items: [...c.items, ...nuevos], connectors: [...(c.connectors || []), ...flechas] } };
    });
    setSelected(null);
    setSelectedIds(nuevos.map(n => n.id));
    window.playAudioTone && window.playAudioTone('create');
    window.showToast && window.showToast(window.t(
      `Plantilla puesta: ${pl.nombre.es}. Está elegida entera: arrástrala para moverla.`,
      `Template added: ${pl.nombre.en}. It is all selected: drag it to move it.`));
  };

  const startDragItem = (e, itemId) => {
    if (panearSiEspacio(e)) return;
    if (e.target.closest('input, textarea, button, .todo-check, .swatch-btn, .anchor, .todo-add, .cal-mb-input, .cal-mb-cell, .cal-mb-nav')) return;

    if (e.shiftKey) {
      e.stopPropagation();
      e.preventDefault();
      // Start the selection marquee from this position
      const startPt = screenToCanvas(e.clientX, e.clientY);
      let didDrag = false;
      setMarquee({ sx: startPt.x, sy: startPt.y, x: startPt.x, y: startPt.y, w: 0, h: 0 });

      const onMove = (ev) => {
        const p = screenToCanvas(ev.clientX, ev.clientY);
        const dx = ev.clientX - e.clientX;
        const dy = ev.clientY - e.clientY;
        if (Math.abs(dx) > 3 || Math.abs(dy) > 3) didDrag = true;
        setMarquee({
          sx: startPt.x, sy: startPt.y,
          x: Math.min(startPt.x, p.x),
          y: Math.min(startPt.y, p.y),
          w: Math.abs(p.x - startPt.x),
          h: Math.abs(p.y - startPt.y),
        });
      };

      const onUp = (ev) => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        setMarquee(null);

        if (!didDrag) {
          // It was an individual Shift+Click -> Toggle the item in the selection
          let nextSelectedIds = [...selectedIds];
          if (selected && !nextSelectedIds.includes(selected)) {
            nextSelectedIds.push(selected);
          }
          if (nextSelectedIds.includes(itemId)) {
            nextSelectedIds = nextSelectedIds.filter(id => id !== itemId);
          } else {
            nextSelectedIds.push(itemId);
          }
          
          if (nextSelectedIds.length === 1) {
            setSelected(nextSelectedIds[0]);
            setSelectedIds([]);
          } else if (nextSelectedIds.length > 1) {
            setSelected(null);
            setSelectedIds(nextSelectedIds);
          } else {
            setSelected(null);
            setSelectedIds([]);
          }
          setSelectedConn(null);
          setEditing(null);
          setEditingChildState(null);
          return;
        }

        // It was a Shift+Drag -> select the elements inside the box
        // and add/merge them with the existing selection
        const p = screenToCanvas(ev.clientX, ev.clientY);
        const rx = Math.min(startPt.x, p.x);
        const ry = Math.min(startPt.y, p.y);
        const rw = Math.abs(p.x - startPt.x);
        const rh = Math.abs(p.y - startPt.y);
        const hits = conGrupos(current.items.filter(it => {
          const { x: ix, y: iy, w: iw, h: ih } = cajaVisible(it);
          return !(ix + iw < rx || ix > rx + rw || iy + ih < ry || iy > ry + rh);
        }).map(it => it.id));

        // Add the newly selected elements to the ones already selected
        let baseSelected = [...selectedIds];
        if (selected && !baseSelected.includes(selected)) {
          baseSelected.push(selected);
        }
        
        // Merge both lists without duplicates
        const union = Array.from(new Set([...baseSelected, ...hits]));
        if (union.length === 1) {
          setSelected(union[0]);
          setSelectedIds([]);
        } else if (union.length > 1) {
          setSelected(null);
          setSelectedIds(union);
        } else {
          setSelected(null);
          setSelectedIds([]);
        }
        setSelectedConn(null);
        setEditing(null);
        setEditingChildState(null);
      };

      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
      return;
    }
    // A column may only be grabbed by its top strip — clicking the gray body just selects it
    // (so its children stay interactive and the body isn't a drag handle).
    {
      const draggedItem = current.items.find(i => i.id === itemId);
      if (draggedItem && draggedItem.type === 'column' && e.target.closest('.column-body')) {
        // With a tool picked, the click carries on to the canvas, which puts
        // the new node there.
        if (!e.target.closest('.col-child-wrap') && !(activeTool && activeTool !== 'line')) {
          e.stopPropagation();
          setSelected(itemId); setSelectedIds([]); setSelectedConn(null); setContextMenu(null);
          setEditingChildState(null);
        }
      return;
    }
    }
    {
      const draggedItem = current.items.find(i => i.id === itemId);
      if (draggedItem && draggedItem.type === 'frame' && !e.target.closest('.frame-header')) {
        return;
      }
    }
    if (editing === itemId) return;
    if (editing && editing !== itemId) {
      setEditing(null);
      setEditingChildState(null);
    }
    if (activeTool === 'line') return; // handled by startLineDrag
    if (activeTool) return;
    e.stopPropagation();
    // Multi-drag: if the clicked item is part of multi-selection, move all together.
    // And a group is grabbed whole: pressing any of its nodes grabs all of
    // them. If the group was already grabbed, pressing one without moving it
    // selects just that one (to type in it or change its color), as in any
    // editor.
    const pulsado = current.items.find(i => i.id === itemId);
    const delGrupo = pulsado && pulsado.grupo ? current.items.filter(it => it.grupo === pulsado.grupo).map(it => it.id) : [];
    const grupoYaCogido = delGrupo.length > 1 && delGrupo.every(id => selectedIds.includes(id));
    const enSeleccion = selectedIds.length > 1 && selectedIds.includes(itemId);
    const multiIds = enSeleccion ? conGrupos(selectedIds) : (delGrupo.length > 1 ? delGrupo : null);
    const isMultiDrag = !!multiIds;
    if (!isMultiDrag) setSelectedIds([]); else setSelectedIds(multiIds);
    setSelected(isMultiDrag ? null : itemId);
    // Locked: it gets selected (so it can be unlocked) but it doesn't move.
    if (pulsado && pulsado.bloqueado && !isMultiDrag) {
      setEditingChildState(null); setSelectedConn(null); setContextMenu(null);
      return;
    }
    setEditingChildState(null);
    setSelectedConn(null);
    setContextMenu(null);
    document.body.classList.add('odi-busy');
    const startX = e.clientX, startY = e.clientY;
    const item = current.items.find(i => i.id === itemId);
    if (!item) { document.body.classList.remove('odi-busy'); return; }
    const startItemX = item.x, startItemY = item.y;
    // Snapshot original positions for multi-drag
    // Locked nodes in the selection stay still.
    const multiStart = isMultiDrag
      ? current.items.filter(it => multiIds.includes(it.id) && !it.bloqueado).map(it => ({ id: it.id, x: it.x, y: it.y }))
      : null;
    
    // Frame drag: snapshot geometrically-contained items, including NESTED FRAMES
    // and their content (recursively).
    let frameChildrenStart = null;
    if (item.type === 'frame' && !isMultiDrag) {
      const sizeOf = (it) => ({
        w: it.w !== undefined ? it.w : (defaultDims ? defaultDims(it.type).w : 200),
        h: it.h !== undefined ? it.h : (defaultDims ? defaultDims(it.type).h : 120),
      });

      // Direct children of a frame.
      //  · Normal nodes: it's enough for their CENTER to fall inside (tolerant rule).
      //  · Frames: must be FULLY CONTAINED and have a smaller area. This
      //    makes the relation one-way by geometry — a big frame
      //    never fits entirely inside a small one, so a child never
      //    drags its parent.
      const directChildren = (frame) => {
        const fw = frame.w || 400, fh = frame.h || 400;
        return current.items.filter(it => {
          if (it.id === frame.id || it.type === 'line') return false;
          const { w, h } = sizeOf(it);
          if (it.type === 'frame') {
            return it.x >= frame.x && it.y >= frame.y &&
                   it.x + w <= frame.x + fw && it.y + h <= frame.y + fh &&
                   (w * h) < (fw * fh);
          }
          const cx = it.x + w / 2, cy = it.y + h / 2;
          return cx >= frame.x && cx <= frame.x + fw &&
                 cy >= frame.y && cy <= frame.y + fh;
        });
      };

      // Depth-first traversal: moving a frame takes along its child frames and
      // everything inside them. The Set prevents duplicates and loops.
      const collected = new Map();
      const walk = (frame) => {
        directChildren(frame).forEach(child => {
          if (collected.has(child.id) || child.id === itemId) return;
          collected.set(child.id, child);
          if (child.type === 'frame') walk(child);
        });
      };
      walk(item);

      frameChildrenStart = Array.from(collected.values()).map(it => ({ id: it.id, x: it.x, y: it.y }));
    }

    const startConnectors = (current.connectors || []).map(co => ({
      id: co.id,
      ortho: (co.ortho || []).map(p => ({ x: p.x, y: p.y }))
    }));
    // The nodes to align against: all but the ones being moved (the
    // dragged one, the selection and whatever is inside a frame). Computed
    // once: they stay still during the drag, so alineacion.js keeps their
    // spacings without recomputing them on every move.
    const semueven = new Set([itemId, ...(multiStart || []).map(m => m.id), ...(frameChildrenStart || []).map(m => m.id)]);
    const otrosParaGuias = (current.items || []).filter(o => !semueven.has(o.id) && o.type !== 'line').map(o => {
      const d = defaultDims(o.type);
      return { id: o.id, type: o.type, x: o.x, y: o.y, w: o.w !== undefined ? o.w : d.w, h: o.h !== undefined ? o.h : d.h };
    });
    let moved = false;
    let wasSnappedX = false;
    let wasSnappedY = false;
    let currentDropCol = null;
    let currentDropTodo = null;

    const onMove = (ev) => {
      // If the mouseup got lost (released over the title bar, which is
      // another page, or outside the window), the node kept following the mouse
      // with no button pressed until the next click. A move with no buttons ends it.
      if (ev.buttons === 0) { onUp(); return; }
      const dx = (ev.clientX - startX) / scale;
      const dy = (ev.clientY - startY) / scale;
      if (!moved && (Math.abs(dx) > 2 || Math.abs(dy) > 2)) {
        moved = true;
        window.playAudioTone && window.playAudioTone('drag_start');
      }
      if (!moved) return;

      let targetX = startItemX + dx;
      let targetY = startItemY + dy;

      if (ev.shiftKey) {
        // Lock to horizontal or vertical axis based on major movement delta
        if (Math.abs(dx) > Math.abs(dy)) {
          targetY = startItemY;
        } else {
          targetX = startItemX;
        }
        // Shift snaps to the visible grid step (it used to be 20, with the
        // dots at 22: it never landed on them).
        targetX = Math.round(targetX / pasoCuadricula()) * pasoCuadricula();
        targetY = Math.round(targetY / pasoCuadricula()) * pasoCuadricula();
      }
      // With magnet on, the node's corner lands on a grid point and
      // the alignment guides with other nodes go quiet: if both were in
      // charge, the node would jump between one and the other.
      const iman = imanActivo(ev);
      if (iman) {
        targetX = window.OdiCuadricula.pega(targetX, pasoCuadricula());
        targetY = window.OdiCuadricula.pega(targetY, pasoCuadricula());
      }

      // Alignment and spacing guides (src/alineacion.js). With magnet on they
      // go quiet: if both were in charge, the node would jump between one and the other.
      // The threshold is 8 SCREEN px: with little zoom it snaps just as easily.
      const w = item.w !== undefined ? item.w : defaultDims(item.type).w;
      const h = item.h !== undefined ? item.h : defaultDims(item.type).h;
      let activeGuidesX = [];
      let activeGuidesY = [];
      let spacing = [];
      if (!iman && window.OdiAlineacion) {
        const al = window.OdiAlineacion.calcula({ x: targetX, y: targetY, w, h, otros: otrosParaGuias, umbral: 8 / scale });
        targetX = al.x; targetY = al.y;
        activeGuidesX = al.guiasX; activeGuidesY = al.guiasY; spacing = al.espacios;
      }
      setGuides({ x: activeGuidesX, y: activeGuidesY, spacing });

      if (isMultiDrag && multiStart) {
        // Move all selected items by the same delta
        let finalDx = dx;
        let finalDy = dy;
        if (ev.shiftKey) {
          if (Math.abs(dx) > Math.abs(dy)) {
            finalDy = 0;
          } else {
            finalDx = 0;
          }
        } else if (iman) {
          // The pressed node lands on the grid and the others move by the
          // same amount: this way what was already arranged among themselves isn't thrown off.
          finalDx = targetX - startItemX;
          finalDy = targetY - startItemY;
        }
        _setCanvases(prev => {
          const c = prev[currentId];
          return { ...prev, [currentId]: {
            ...c,
            items: c.items.map(it => {
              const ms = multiStart.find(m => m.id === it.id);
              if (ms) {
                let nx = ms.x + finalDx;
                let ny = ms.y + finalDy;
                if (ev.shiftKey) {
                  nx = Math.round(nx / pasoCuadricula()) * pasoCuadricula();
                  ny = Math.round(ny / pasoCuadricula()) * pasoCuadricula();
                }
                return { ...it, x: nx, y: ny, _dragging: true };
              }
              return it;
            }),
            connectors: (c.connectors || []).map(co => {
              const sc = startConnectors.find(x => x.id === co.id);
              if (sc && sc.ortho.length && co.shape === 'orthogonal' && co.fromEnd && multiIds.includes(co.fromEnd.itemId) && co.toEnd && multiIds.includes(co.toEnd.itemId)) {
                return {
                  ...co,
                  ortho: sc.ortho.map(p => ({ x: p.x + finalDx, y: p.y + finalDy }))
                };
              }
              return co;
            })
          }};
        });
        return;
      }

      if (frameChildrenStart && frameChildrenStart.length > 0) {
        const finalDx = targetX - startItemX;
        const finalDy = targetY - startItemY;
        _setCanvases(prev => {
          const c = prev[currentId];
          return {
            ...prev,
            [currentId]: {
              ...c,
              items: c.items.map(it => {
                if (it.id === itemId) {
                  return { ...it, x: targetX, y: targetY, _dragging: true };
                }
                const fc = frameChildrenStart.find(x => x.id === it.id);
                if (fc) {
                  return { ...it, x: fc.x + finalDx, y: fc.y + finalDy, _dragging: true };
                }
                return it;
              })
            }
          };
        });
        return;
      }

      updateItemSilent(itemId, { x: targetX, y: targetY, _dragging: true });

      // detect column drop target (item being dragged is NOT itself a column)
      if (item.type !== 'column') {
        const cx = targetX + item.w / 2;
        const cy = targetY + item.h / 2;
        const overCol = current.items.find(it =>
          it.id !== itemId && it.type === 'column' &&
          cx >= it.x && cx <= it.x + it.w &&
          cy >= it.y && cy <= it.y + it.h
        );
        const newDropId = overCol?.id || null;
        if (newDropId !== currentDropCol) {
          currentDropCol = newDropId;
          setDropTargetCol(newDropId);
        }
      }

      // Detect To-do card drop target (only if item being dragged is a To-do card itself)
      if (item.type === 'todo') {
        const cx = targetX + item.w / 2;
        const cy = targetY + item.h / 2;
        const overTodo = current.items.find(it =>
          it.id !== itemId && it.type === 'todo' && !(item.espejo && it.espejo === item.espejo) &&
          cx >= it.x && cx <= it.x + it.w &&
          cy >= it.y && cy <= it.y + it.h
        );
        const newDropTodoId = overTodo?.id || null;
        if (newDropTodoId !== currentDropTodo) {
          currentDropTodo = newDropTodoId;
          setDropTargetTodo(newDropTodoId);
        }
      }

      // Snap sound feedback
      const currentlySnappedX = activeGuidesX.length > 0 || spacing.some(sp => sp.horizontal);
      const currentlySnappedY = activeGuidesY.length > 0 || spacing.some(sp => !sp.horizontal);
      if ((currentlySnappedX && !wasSnappedX) || (currentlySnappedY && !wasSnappedY)) {
        window.playAudioTone && window.playAudioTone('snap');
      }
      wasSnappedX = currentlySnappedX;
      wasSnappedY = currentlySnappedY;
    };
    // Escape mid-drag undoes it: everything goes back to where it was and no
    // step is left in the history. Before, it only cleared the selection and the
    // node stayed stuck to the mouse.
    const onKey = (ev) => {
      if (ev.key !== 'Escape') return;
      ev.preventDefault(); ev.stopPropagation();
      quitaEscuchas();
      if (!moved) return;
      const origen = new Map();
      origen.set(itemId, { x: startItemX, y: startItemY });
      (multiStart || []).forEach(m => origen.set(m.id, m));
      (frameChildrenStart || []).forEach(m => origen.set(m.id, m));
      skipHistory.current = true;
      _setCanvases(prev => {
        const c = prev[currentId];
        if (!c) return prev;
        return { ...prev, [currentId]: { ...c,
          items: c.items.map(it => { const o = origen.get(it.id); return o ? { ...it, x: o.x, y: o.y, _dragging: false } : it; }),
          connectors: (c.connectors || []).map(co => { const sc = startConnectors.find(x => x.id === co.id); return (sc && sc.ortho.length) ? { ...co, ortho: sc.ortho } : co; }),
        } };
      });
    };
    const quitaEscuchas = () => {
      document.body.classList.remove('odi-busy');
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('keydown', onKey, true);
      setDropTargetCol(null);
      setDropTargetTodo(null);
      setGuides(null);
    };
    const onUp = () => {
      quitaEscuchas();

      if (moved) {
        window.playAudioTone && window.playAudioTone('drag_end');
      }

      if (isMultiDrag) {
        // A click without moving on a group that was already grabbed: just that node.
        if (!moved && grupoYaCogido) {
          setSelectedIds([]); setSelected(itemId);
          return;
        }
        // Commit a non-silent update so history snapshots the new positions, and clear _dragging
        setCanvases(prev => {
          const c = prev[currentId];
          return { ...prev, [currentId]: {
            ...c,
            items: c.items.map(it => multiIds.includes(it.id) ? { ...it, _dragging: false } : it),
          }};
        });
        return;
      }

      if (frameChildrenStart && frameChildrenStart.length > 0) {
        setCanvases(prev => {
          const c = prev[currentId];
          return {
            ...prev,
            [currentId]: {
              ...c,
              items: c.items.map(it => (it.id === itemId || frameChildrenStart.some(x => x.id === it.id)) ? { ...it, _dragging: false } : it)
            }
          };
        });
        return;
      }

      if (currentDropCol) {
        // ABSORB item into column
        setCanvases(prev => {
          const c = prev[currentId];
          const movedItem = c.items.find(i => i.id === itemId);
          if (!movedItem) return prev;
          const childCopy = { ...movedItem };
          delete childCopy._dragging;
          delete childCopy._new;
          return {
            ...prev,
            [currentId]: {
              ...c,
              items: withResizedColumn(
                c.items
                  .filter(i => i.id !== itemId)
                  .map(i => i.id === currentDropCol
                    ? { ...i, children: [...(i.children || []), childCopy] }
                    : i),
                currentDropCol
              ),
              connectors: c.connectors || [],
            },
          };
        });
        setSelected(null);
      } else if (currentDropTodo && item.type === 'todo') {
        // ABSORB all tasks into another todo card
        setCanvases(prev => {
          const c = prev[currentId];
          const draggedTodo = c.items.find(i => i.id === itemId);
          const destTodo = c.items.find(i => i.id === currentDropTodo);
          if (!draggedTodo || !destTodo) return prev;

          const mergedTasks = [...(destTodo.items || []), ...(draggedTodo.items || [])];

          return {
            ...prev,
            [currentId]: {
              ...c,
              items: c.items
                .filter(i => i.id !== itemId)
                .map(i => i.id === currentDropTodo ? { ...i, items: mergedTasks } : i)
            }
          };
        });
        setSelected(null);
      } else {
        if (moved) updateItem(itemId, { _dragging: false });
        else updateItemSilent(itemId, { _dragging: false });
      }
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    window.addEventListener('keydown', onKey, true);
  };

  // ───── Drag a child OUT of a column (extract on movement) ─────
  const startColChildDrag = (e, columnId, childId) => {
    if (e.target.closest('input, textarea, button, .todo-check, .swatch-btn, .anchor, .todo-add, .cal-mb-input, .cal-mb-cell, .cal-mb-nav, [contenteditable="true"]')) return;
    if (activeTool) return;
    e.stopPropagation();
    document.body.classList.add('odi-busy');
    const startX = e.clientX, startY = e.clientY;
    let extracted = false;
    let wasSnappedX = false;
    let wasSnappedY = false;
    let extractedId = null;
    let extractedW = 200, extractedH = 100;
    let currentDropCol = null;
    let startItemX = 0, startItemY = 0;
    let extractStartX = 0, extractStartY = 0;

    const onMove = (ev) => {
      if (!extracted) {
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
        // EXTRACT child from column
        const col = current.items.find(i => i.id === columnId);
        if (!col) return;
        const child = (col.children || []).find(c => c.id === childId);
        if (!child) return;
        extracted = true;
        window.playAudioTone && window.playAudioTone('drag_start');
        extractedW = child.w || 200;
        extractedH = child.h || 100;
        const screenPt = screenToCanvas(ev.clientX, ev.clientY);
        const newItem = {
          ...child,
          x: screenPt.x - extractedW / 2,
          y: screenPt.y - extractedH / 2,
          _dragging: true,
        };
        extractedId = newItem.id;
        extractStartX = ev.clientX;
        extractStartY = ev.clientY;
        startItemX = newItem.x;
        startItemY = newItem.y;
        setCanvases(prev => {
          const c = prev[currentId];
          return {
            ...prev,
            [currentId]: {
              ...c,
              items: withResizedColumn(
                c.items
                  .map(it => it.id === columnId
                    ? { ...it, children: (it.children || []).filter(ch => ch.id !== childId) }
                    : it)
                  .concat([newItem]),
                columnId
              ),
            },
          };
        });
        setSelected(extractedId);
        return;
      }
      // continue drag
      const screenPt = screenToCanvas(ev.clientX, ev.clientY);
      let nx = screenPt.x - extractedW / 2;
      let ny = screenPt.y - extractedH / 2;

      // Snapping/constraining
      if (ev.shiftKey) {
        const dx = (ev.clientX - extractStartX) / scale;
        const dy = (ev.clientY - extractStartY) / scale;
        if (Math.abs(dx) > Math.abs(dy)) {
          ny = startItemY;
        } else {
          nx = startItemX;
        }
        nx = Math.round(nx / pasoCuadricula()) * pasoCuadricula();
        ny = Math.round(ny / pasoCuadricula()) * pasoCuadricula();
      }
      const iman = imanActivo(ev);
      if (iman) {
        nx = window.OdiCuadricula.pega(nx, pasoCuadricula());
        ny = window.OdiCuadricula.pega(ny, pasoCuadricula());
      }

      let activeGuidesX = [];
      let activeGuidesY = [];
      const snapThreshold = 12;
      const w = extractedW;
      const h = extractedH;
      let bestDiffX = snapThreshold;
      let bestDiffY = snapThreshold;

      const currentItems = iman ? [] : (current.items || []);
      const MAX_ALIGN_DIST = 99999;

      for (const other of currentItems) {
        if (other.id === extractedId || other.type === 'line') continue;
        const ow = other.w || 200;
        const oh = other.h || 120;

        // Only align on X (vertical guides) if the vertical distance between centers is less than the threshold
        const centerY = ny + h / 2;
        const otherCenterY = other.y + oh / 2;
        const isNearY = Math.abs(centerY - otherCenterY) < MAX_ALIGN_DIST;

        if (isNearY) {
          // X alignments
          const xOpts = [
            { dragVal: nx,       otherVal: other.x,        guideVal: other.x,        offset: 0 },
            { dragVal: nx + w/2, otherVal: other.x + ow/2, guideVal: other.x + ow/2, offset: -w/2 },
            { dragVal: nx + w,   otherVal: other.x + ow,   guideVal: other.x + ow,   offset: -w },
            { dragVal: nx,       otherVal: other.x + ow,   guideVal: other.x + ow,   offset: 0 },
            { dragVal: nx + w,   otherVal: other.x,        guideVal: other.x,        offset: -w }
          ];
          for (const opt of xOpts) {
            const diff = Math.abs(opt.dragVal - opt.otherVal);
            if (diff < bestDiffX) {
              bestDiffX = diff;
              nx = opt.otherVal + opt.offset;
              activeGuidesX = [{
                x: opt.guideVal,
                y1: Math.min(ny, other.y),
                y2: Math.max(ny + h, other.y + oh)
              }];
            }
          }
        }

        // Only align on Y (horizontal guides) if the horizontal distance between centers is less than the threshold
        const centerX = nx + w / 2;
        const otherCenterX = other.x + ow / 2;
        const isNearX = Math.abs(centerX - otherCenterX) < MAX_ALIGN_DIST;

        if (isNearX) {
          // Y alignments
          const yOpts = [
            { dragVal: ny,       otherVal: other.y,        guideVal: other.y,        offset: 0 },
            { dragVal: ny + h/2, otherVal: other.y + oh/2, guideVal: other.y + oh/2, offset: -h/2 },
            { dragVal: ny + h,   otherVal: other.y + oh,   guideVal: other.y + oh,   offset: -h },
            { dragVal: ny,       otherVal: other.y + oh,   guideVal: other.y + oh,   offset: 0 },
            { dragVal: ny + h,   otherVal: other.y,        guideVal: other.y,        offset: -h }
          ];
          for (const opt of yOpts) {
            const diff = Math.abs(opt.dragVal - opt.otherVal);
            if (diff < bestDiffY) {
              bestDiffY = diff;
              ny = opt.otherVal + opt.offset;
              activeGuidesY = [{
                y: opt.guideVal,
                x1: Math.min(nx, other.x),
                x2: Math.max(nx + w, other.x + ow)
              }];
            }
          }
        }
      }

      setGuides({ x: activeGuidesX, y: activeGuidesY });
      updateItemSilent(extractedId, { x: nx, y: ny, _dragging: true });

      const cx = nx + extractedW / 2;
      const cy = ny + extractedH / 2;
      const overCol = current.items.find(it =>
        it.id !== extractedId && it.type === 'column' &&
        cx >= it.x && cx <= it.x + it.w &&
        cy >= it.y && cy <= it.y + it.h
      );
      const newDropId = overCol?.id || null;
      if (newDropId !== currentDropCol) {
        currentDropCol = newDropId;
        setDropTargetCol(newDropId);
      }

      // Snap sound feedback
      const currentlySnappedX = (bestDiffX < snapThreshold);
      const currentlySnappedY = (bestDiffY < snapThreshold);
      if ((currentlySnappedX && !wasSnappedX) || (currentlySnappedY && !wasSnappedY)) {
        window.playAudioTone && window.playAudioTone('snap');
      }
      wasSnappedX = currentlySnappedX;
      wasSnappedY = currentlySnappedY;
    };
    const onUp = () => {
      document.body.classList.remove('odi-busy');
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setDropTargetCol(null);
      setGuides(null);

      if (extracted) {
        window.playAudioTone && window.playAudioTone('drag_end');
      }

      if (extracted && extractedId) {
        if (currentDropCol) {
          setCanvases(prev => {
            const c = prev[currentId];
            const movedItem = c.items.find(i => i.id === extractedId);
            if (!movedItem) return prev;
            const childCopy = { ...movedItem };
            delete childCopy._dragging;
            return {
              ...prev,
              [currentId]: {
                ...c,
                items: withResizedColumn(
                  c.items
                    .filter(i => i.id !== extractedId)
                    .map(i => i.id === currentDropCol
                      ? { ...i, children: [...(i.children || []), childCopy] }
                      : i),
                  currentDropCol
                ),
              },
            };
          });
          setSelected(null);
        } else {
          updateItem(extractedId, { _dragging: false });
        }
      } else {
        setSelected(childId);
        setSelectedIds([]);
        setSelectedConn(null);
        setEditingChildState({ colId: columnId, childId });
      }
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // ───── Drag a task row OUT of a todo card (create/absorb task on drop) ─────
  // Remove a to-do node entirely if it is a titleless (pulled-out) card that has just become
  // empty — so dragging its only task into another to-do doesn't leave a dangling empty box.
  const pruneEmptyTitlelessTodos = (items, srcTodoId, newSrcItems) => {
    if (newSrcItems && newSrcItems.length > 0) return items; // still has tasks → keep
    const src = items.find(i => i.id === srcTodoId);
    if (src) {
      if (src.type === 'todo' && src.showTitle === false) {
        return items.filter(i => i.id !== srcTodoId);
      }
      return items;
    }
    // Source might be a column child
    return items.map(it => {
      if (it.type === 'column' && it.children) {
        const ch = it.children.find(c => c.id === srcTodoId);
        if (ch && ch.type === 'todo' && ch.showTitle === false) {
          return { ...it, children: it.children.filter(c => c.id !== srcTodoId) };
        }
      }
      return it;
    });
  };

  const startDragTaskRow = (e, todoId, rowIdx) => {
    e.preventDefault();
    e.stopPropagation();

    // Helper to find a todo item in canvas or columns
    const findTodo = (items, itemId) => {
      const top = items.find(it => it.id === itemId);
      if (top) return { item: top, colId: null };
      for (const it of items) {
        if (it.type === 'column' && it.children) {
          const ch = it.children.find(c => c.id === itemId);
          if (ch) return { item: ch, colId: it.id };
        }
      }
      return { item: null, colId: null };
    };

    const { item: todoItem } = findTodo(current.items, todoId);
    if (!todoItem || !todoItem.items) return;
    const task = todoItem.items[rowIdx];
    if (!task) return;

    document.body.classList.add('odi-busy', 'dragging-task');
    setDraggedTask({
      todoId,
      rowIdx,
      x: e.clientX,
      y: e.clientY,
      text: window.pickLang(task.text, lang)
    });

    let currentDropTodoId = null;

    // Position where the task would land. The same calculation used to be done only
    // on drop, so during the drag there was no way to know whether the task
    // would end up above or below the neighboring one.
    const insertIndexAt = (destId, clientY) => {
      const destEl = destId && document.querySelector(`[data-item-id="${destId}"]`);
      if (!destEl) return 0;
      const rows = Array.from(destEl.querySelectorAll('.todo-row'));
      for (let i = 0; i < rows.length; i++) {
        const rect = rows[i].getBoundingClientRect();
        if (clientY < rect.top + rect.height / 2) return i;
      }
      return rows.length;
    };

    // The line is drawn by touching the DOM instead of with React state: during
    // a drag this runs on every finger movement, and re-rendering
    // the whole node each time would make it slow.
    const paintDropLine = (destId, clientY) => {
      document.querySelectorAll('.todo-row.drop-before, .todo-row.drop-after')
        .forEach(r => r.classList.remove('drop-before', 'drop-after'));
      if (!destId) return;
      const destEl = document.querySelector(`[data-item-id="${destId}"]`);
      if (!destEl) return;
      const rows = Array.from(destEl.querySelectorAll('.todo-row'));
      if (!rows.length) return;
      const idx = insertIndexAt(destId, clientY);
      if (idx >= rows.length) rows[rows.length - 1].classList.add('drop-after');
      else rows[idx].classList.add('drop-before');
    };

    const onMove = (ev) => {
      setDraggedTask(prev => prev ? { ...prev, x: ev.clientX, y: ev.clientY } : null);

      const el = document.elementFromPoint(ev.clientX, ev.clientY);
      const todoCardEl = el?.closest('.todo-card');
      const itemEl = todoCardEl?.closest('[data-item-id]');
      const newDropId = itemEl?.getAttribute('data-item-id') || null;

      if (newDropId !== currentDropTodoId) {
        currentDropTodoId = newDropId;
        setDropTargetTodo(newDropId);
      }
      paintDropLine(newDropId, ev.clientY);
    };

    const onUp = (ev) => {
      document.body.classList.remove('odi-busy', 'dragging-task');
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setDraggedTask(null);
      setDropTargetTodo(null);
      paintDropLine(null);

      const canvasPt = screenToCanvas(ev.clientX, ev.clientY);

      // Helper to apply todo changes to items array (handling both canvas & columns)
      const updateTodo = (items, targetId, fields) => {
        return items.map(it => {
          if (it.id === targetId) {
            return { ...it, ...fields };
          }
          if (it.type === 'column' && it.children) {
            return {
              ...it,
              children: it.children.map(ch => ch.id === targetId ? { ...ch, ...fields } : ch)
            };
          }
          return it;
        });
      };

      if (currentDropTodoId) {
        // Drop inside a To-do (can be the source todoId or a destTodoId!)
        setCanvases(prev => {
          const c = prev[currentId];
          const { item: srcTodo, colId: srcColId } = findTodo(c.items, todoId);
          const { item: destTodo, colId: destColId } = findTodo(c.items, currentDropTodoId);
          if (!srcTodo || !destTodo) return prev;
          // The same list in another place: the task is already in it.
          if (srcTodo.id !== destTodo.id && srcTodo.espejo && srcTodo.espejo === destTodo.espejo) return prev;

          const taskToMove = srcTodo.items[rowIdx];
          if (!taskToMove) return prev;

          let newSrcItems = [...srcTodo.items];
          let insertIdx = (destTodo.items || []).length; // default to end

          // Same calculation that draws the guide line, so it lands exactly
          // where the user saw it was going to land.
          if (document.querySelector(`[data-item-id="${currentDropTodoId}"]`)) {
            insertIdx = insertIndexAt(currentDropTodoId, ev.clientY);
          }

          let updatedItems = c.items;

          if (todoId === currentDropTodoId) {
            // Reordering within the same todo card!
            newSrcItems.splice(rowIdx, 1);
            let adjustedInsertIdx = insertIdx;
            if (adjustedInsertIdx > rowIdx) {
              adjustedInsertIdx--;
            }
            newSrcItems.splice(adjustedInsertIdx, 0, taskToMove);

            updatedItems = updateTodo(updatedItems, todoId, { items: newSrcItems });
          } else {
            // Moving to a different todo card!
            newSrcItems.splice(rowIdx, 1);
            const newDestItems = [...(destTodo.items || [])];
            newDestItems.splice(insertIdx, 0, { ...taskToMove, indent: 0 });

            updatedItems = updateTodo(updatedItems, todoId, { items: newSrcItems });
            updatedItems = updateTodo(updatedItems, currentDropTodoId, { items: newDestItems });
            // If the SOURCE was a titleless (pulled-out) to-do and is now empty, remove it
            updatedItems = pruneEmptyTitlelessTodos(updatedItems, todoId, newSrcItems);
          }

          // If source or destination was in a column, trigger column resize
          if (srcColId) {
            updatedItems = withResizedColumn(updatedItems, srcColId);
          }
          if (destColId && destColId !== srcColId) {
            updatedItems = withResizedColumn(updatedItems, destColId);
          }

          return {
            ...prev,
            [currentId]: {
              ...c,
              items: updatedItems
            }
          };
        });
      } else {
        // Drop on canvas -> Create a new To-do card!
        setCanvases(prev => {
          const c = prev[currentId];
          const { item: srcTodo, colId: srcColId } = findTodo(c.items, todoId);
          if (!srcTodo) return prev;

          const taskToMove = srcTodo.items[rowIdx];
          if (!taskToMove) return prev;

          const newSrcItems = srcTodo.items.filter((_, idx) => idx !== rowIdx);

          const newTodoId = `todo-${Date.now()}`;
          const newTodoNode = {
            id: newTodoId,
            type: 'todo',
            x: canvasPt.x - 150,
            y: canvasPt.y - 60,
            w: 300,
            h: 120,
            color: srcTodo.color || 'white',
            showTitle: false,                 // pulled-out task → no title until the user adds one
            title: { es: '', en: '' },
            items: [{ ...taskToMove, indent: 0 }]
          };

          let updatedItems = updateTodo(c.items, todoId, { items: newSrcItems });
          updatedItems = updatedItems.concat([newTodoNode]);
          // If the SOURCE was a titleless (pulled-out) to-do and is now empty, remove it
          updatedItems = pruneEmptyTitlelessTodos(updatedItems, todoId, newSrcItems);

          if (srcColId) {
            updatedItems = withResizedColumn(updatedItems, srcColId);
          }

          return {
            ...prev,
            [currentId]: {
              ...c,
              items: updatedItems
            }
          };
        });
      }
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startAnchorDrag = (e, fromId, fromAnchor) => {
    e.stopPropagation(); e.preventDefault();
    const fromRect = window.getNodeRect?.(fromId, current.items);
    if (!fromRect) return;
    const startPos = anchorPos(fromRect, fromAnchor);
    setPendingConn({ fromId, fromAnchor, fromX: startPos.x, fromY: startPos.y, mx: startPos.x, my: startPos.y });

    // Node under the pointer while the arrow is dragged. On desktop
    // this shows up by itself, because hovering over a node lights up its
    // anchor points; with a finger there's no "hovering", so without
    // this there's no way to know whether the arrow will attach or end up loose.
    const highlightUnder = (ev) => {
      const el = document.elementFromPoint(ev.clientX, ev.clientY);
      const itemEl = el && el.closest ? el.closest('.item, .col-child-wrap') : null;
      const id = itemEl && itemEl.getAttribute('data-item-id');
      setLinkTargetId(id && id !== fromId ? id : null);
    };

    const onMove = (ev) => {
      const p = screenToCanvas(ev.clientX, ev.clientY);
      setPendingConn(pc => pc && { ...pc, mx: p.x, my: p.y });
      highlightUnder(ev);
    };
    const onUp = (ev) => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setLinkTargetId(null);
      const el = document.elementFromPoint(ev.clientX, ev.clientY);
      const itemEl = el?.closest('.item, .col-child-wrap');
      const targetId = itemEl?.getAttribute('data-item-id');
      if (targetId && targetId !== fromId) {
        const targetRect = window.getNodeRect?.(targetId, current.items);
        if (targetRect) {
          const p = screenToCanvas(ev.clientX, ev.clientY);
          const toAnchor = closestAnchor(targetRect, p.x, p.y);
          addConnector({ itemId: fromId, anchor: fromAnchor }, { itemId: targetId, anchor: toAnchor });
        }
      }
      // No free arrow from anchor drag — only Line tool creates floating arrows
      setPendingConn(null);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // ───── Line tool: draw an arrow (from item or free) ─────
  const startLineDrag = (e, fromId) => {
    e.stopPropagation(); e.preventDefault();
    const startPt = screenToCanvas(e.clientX, e.clientY);
    let fromEnd;
    if (fromId) {
      const fromRect = window.getNodeRect?.(fromId, current.items);
      if (fromRect) {
        const anchor = 'center';
        fromEnd = { itemId: fromId, anchor };
        const ap = { x: fromRect.x + fromRect.w / 2, y: fromRect.y + fromRect.h / 2 };
        setPendingConn({ fromX: ap.x, fromY: ap.y, mx: ap.x, my: ap.y });
      }
    } else {
      fromEnd = { x: startPt.x, y: startPt.y };
      setPendingConn({ fromX: startPt.x, fromY: startPt.y, mx: startPt.x, my: startPt.y });
    }
    if (!fromEnd) return;

    // Node under the pointer while the arrow is dragged. On desktop
    // this shows up by itself, because hovering over a node lights up its
    // anchor points; with a finger there's no "hovering", so without
    // this there's no way to know whether the arrow will attach or end up loose.
    const highlightUnder = (ev) => {
      const el = document.elementFromPoint(ev.clientX, ev.clientY);
      const itemEl = el && el.closest ? el.closest('.item, .col-child-wrap') : null;
      const id = itemEl && itemEl.getAttribute('data-item-id');
      setLinkTargetId(id && id !== fromId ? id : null);
    };

    const onMove = (ev) => {
      const p = screenToCanvas(ev.clientX, ev.clientY);
      setPendingConn(pc => pc && { ...pc, mx: p.x, my: p.y });
      highlightUnder(ev);
    };
    const onUp = (ev) => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setLinkTargetId(null);
      const el = document.elementFromPoint(ev.clientX, ev.clientY);
      const itemEl = el?.closest('.item, .col-child-wrap');
      const targetId = itemEl?.getAttribute('data-item-id');
      let toEnd;
      const dropPt = screenToCanvas(ev.clientX, ev.clientY);
      if (targetId && targetId !== fromId) {
        const targetRect = window.getNodeRect?.(targetId, current.items);
        if (targetRect) {
          const anchor = 'center';
          toEnd = { itemId: targetId, anchor };
        }
      }
      if (!toEnd) {
        // ensure minimum length for a 'free' arrow
        const startX = startPt.x, startY = startPt.y;
        const dist = Math.hypot(dropPt.x - startX, dropPt.y - startY);
        if (dist < 30) {
          // make a default-length arrow to the right
          toEnd = { x: dropPt.x + 120, y: dropPt.y };
        } else {
          toEnd = { x: dropPt.x, y: dropPt.y };
        }
      }
      addConnector(fromEnd, toEnd);
      setPendingConn(null);
      setActiveTool(null);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // ───── Item ops ─────
  const deleteItem = (itemId) => {
    window.playAudioTone && window.playAudioTone('delete');
    setCanvases(prev => {
      const c = prev[currentId];
      let item = c.items.find(i => i.id === itemId);
      let nextItems;
      if (item) {
        nextItems = c.items.filter(i => i.id !== itemId);
      } else {
        // The card can live INSIDE a column: before, these nodes couldn't
        // be deleted because only the first level of the canvas was searched
        nextItems = c.items.map(it => {
          if (it.type === 'column' && it.children) {
            const found = it.children.find(ch => ch.id === itemId);
            if (found) {
              item = found;
              return { ...it, children: it.children.filter(ch => ch.id !== itemId) };
            }
          }
          return it;
        });
        if (!item) return prev;
      }
      const nextCanvases = {
        ...prev,
        [currentId]: {
          ...c,
          items: nextItems,
          connectors: (c.connectors || []).filter(co => {
            const fromId = co.fromEnd?.itemId || co.from;
            const toId   = co.toEnd?.itemId   || co.to;
            return fromId !== itemId && toId !== itemId;
          }),
        },
      };
      if (item && item.type === 'board' && item.canvasId) {
        const toRemove = new Set([item.canvasId]);
        let added = true;
        while (added) {
          added = false;
          Object.keys(nextCanvases).forEach(k => {
            if (toRemove.has(k) && nextCanvases[k]) {
              (nextCanvases[k].items || []).forEach(it => {
                if (it.type === 'board' && it.canvasId && !toRemove.has(it.canvasId)) {
                  toRemove.add(it.canvasId); added = true;
                }
              });
            }
          });
        }
        toRemove.forEach(id => delete nextCanvases[id]);
      }
      return nextCanvases;
    });
    setSelected(null); setEditing(null); setContextMenu(null);
  };

  const duplicateItem = (itemId) => {
    window.playAudioTone && window.playAudioTone('create');
    setCanvases(prev => {
      const c = prev[currentId];
      const it = c.items.find(i => i.id === itemId);
      if (!it) return prev;
      const copy = JSON.parse(JSON.stringify(it));
      copy.id = `it-${Date.now()}-${Math.floor(Math.random()*9999)}`;
      copy.x += 28; copy.y += 28;
      copy._new = true;
      // The copy of a single node doesn't join the original's group or carry its lock.
      delete copy.grupo;
      delete copy.bloqueado;
      const ids = {}, tableros = [];
      renuevaHijos(copy, ids, tableros);
      window.OdiTarjetas.sueltaCopias([copy], ids);
      const next = { ...prev, [currentId]: { ...c, items: [...c.items, copy] } };
      tableros.forEach(t => duplicateCanvasState(next, t.orig, t.next));
      if (copy.type === 'board' && copy.canvasId) {
        const newCid = `b-${Date.now()}-${Math.floor(Math.random()*9999)}`;
        const orig = prev[copy.canvasId];
        if (orig) {
          duplicateCanvasState(next, copy.canvasId, newCid);
          next[newCid] = { ...next[newCid] };
          next[newCid].parent = currentId;
          next[newCid].parentLabel = c.title;
        }
        copy.canvasId = newCid;
      }
      return next;
    });
  };

  // ───── The same card in several places, and parent/child cards ─────
  // (rules in src/tarjetas.js, what is seen in src/Relaciones.jsx)
  const buscaNodo = (id) => {
    for (const it of (current.items || [])) {
      if (it.id === id) return it;
      const h = (it.children || []).find(c => c.id === id);
      if (h) return h;
    }
    return null;
  };
  const marcaEspejo = () => `e-${Date.now()}-${Math.floor(Math.random() * 99999)}`;
  const idNodo = () => `it-${Date.now()}-${Math.floor(Math.random() * 99999)}`;
  const avisaMisma = () => window.showToast && window.showToast(window.t(
    'Es la misma tarjeta: lo que cambies en una cambia en la otra. Llévala a donde quieras.',
    'It is the same card: what you change in one changes in the other. Take it wherever you like.'));
  // Moves the view to a card only if it isn't already in sight.
  const traeALaVista = (n) => {
    const r = surfaceRef.current && surfaceRef.current.getBoundingClientRect();
    if (!r || !n) return;
    const s = scaleRef.current || 1, q = panRef.current || pan;
    const a = { x: n.x * s + q.x, y: n.y * s + q.y };
    const izq = (window.odiIsMobile && window.odiIsMobile()) ? 8 : 90;
    if (a.x < izq || a.y < 60 || a.x + n.w * s > r.width - 20 || a.y + n.h * s > r.height - 90) {
      setPan({ x: r.width / 2 - (n.x + n.w / 2) * s, y: r.height / 2 - (n.y + n.h / 2) * s });
    }
  };
  const cajasOcupadas = (items) => items.filter(o => o.type !== 'frame').map(o => ({ x: o.x, y: o.y, w: o.w || defaultDims(o.type).w, h: o.h || defaultDims(o.type).h }));
  const repiteTarjeta = (id) => {
    const it = buscaNodo(id);
    if (!window.OdiTarjetas.puedeRepetirse(it)) return;
    const nuevoId = idNodo(), marca = marcaEspejo();
    window.playAudioTone && window.playAudioTone('create');
    const d = defaultDims(it.type), w = it.w || d.w, h = it.h || d.h;
    const sitio = window.OdiTarjetas.hueco(cajasOcupadas(current.items), { x: it.x + w + 40, y: it.y, w, h });
    setCanvases(prev => {
      const c = prev[currentId];
      const orig = c.items.find(i => i.id === id);
      if (!orig) return prev;
      const con = { ...orig, espejo: orig.espejo || marca };
      const otra = window.OdiTarjetas.otraAparicion(con, nuevoId, sitio.x, sitio.y);
      return { ...prev, [currentId]: { ...c, items: [...c.items.map(i => i.id === id ? con : i), otra] } };
    });
    setSelected(nuevoId); setSelectedIds([]); setEditing(null);
    traeALaVista({ ...sitio, w, h });
    avisaMisma();
  };
  // Ctrl+Shift+V: what was copied, as the same card, here (or in another board).
  const copiadasRepetibles = () => {
    const d = window._odiCopiedData;
    if (!d || !d.items) return [];
    const vivos = {};
    Object.keys(canvases).forEach(cid => ((canvases[cid] || {}).items || []).forEach(i => { vivos[i.id] = i; }));
    return d.items.map(i => vivos[i.id]).filter(window.OdiTarjetas.puedeRepetirse);
  };
  const pegaComoLaMisma = (en, cuales) => {
    const originales = cuales || copiadasRepetibles();
    if (!originales.length) {
      window.showToast && window.showToast(window.t(
        'Copia antes una tarjeta (Ctrl+C). Los tableros, las columnas, los marcos y los dibujos no se pueden repetir.',
        'Copy a card first (Ctrl+C). Boards, columns, frames and drawings cannot be repeated.'), 'error');
      return;
    }
    const m = lastMouseRef.current || { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    const pt = en || screenToCanvas(m.x, m.y);
    const tam = (i) => ({ w: i.w || defaultDims(i.type).w, h: i.h || defaultDims(i.type).h });
    const x0 = Math.min(...originales.map(i => i.x)), y0 = Math.min(...originales.map(i => i.y));
    const x1 = Math.max(...originales.map(i => i.x + tam(i).w)), y1 = Math.max(...originales.map(i => i.y + tam(i).h));
    const plan = {};
    originales.forEach(i => { plan[i.id] = { espejo: i.espejo || marcaEspejo(), id: idNodo() + '-' + Math.floor(Math.random() * 999) }; });
    const dx = Math.round(pt.x - (x0 + x1) / 2), dy = Math.round(pt.y - (y0 + y1) / 2);
    setCanvases(prev => {
      const next = { ...prev };
      const nuevas = [];
      Object.keys(prev).forEach(cid => {
        const c = prev[cid];
        if (!c || !(c.items || []).some(i => plan[i.id])) return;
        next[cid] = { ...c, items: c.items.map(i => {
          const p = plan[i.id];
          if (!p) return i;
          const con = i.espejo ? i : { ...i, espejo: p.espejo };
          nuevas.push(window.OdiTarjetas.otraAparicion(con, p.id, i.x + dx, i.y + dy));
          return con;
        }) };
      });
      next[currentId] = { ...next[currentId], items: [...next[currentId].items, ...nuevas] };
      return next;
    });
    const ids = originales.map(i => plan[i.id].id);
    if (ids.length === 1) { setSelected(ids[0]); setSelectedIds([]); } else { setSelected(null); setSelectedIds(ids); }
    traeALaVista({ x: x0 + dx, y: y0 + dy, w: x1 - x0, h: y1 - y0 });
    window.playAudioTone && window.playAudioTone('drop');
    avisaMisma();
  };
  const separaTarjeta = (id) => {
    const quita = (i) => { if (i.id !== id) return i; const n = { ...i }; delete n.espejo; return n; };
    setCanvases(prev => {
      const c = prev[currentId];
      return { ...prev, [currentId]: { ...c, items: c.items.map(i => i.children ? { ...quita(i), children: i.children.map(quita) } : quita(i)) } };
    });
    window.playAudioTone && window.playAudioTone('click');
    window.showToast && window.showToast(window.t('Separada: ahora es una tarjeta aparte.', 'Detached: it is a separate card now.'));
  };
  // In another board it travels as the search does: opens it, centers the card and lights it up.
  const vaATarjeta = (canvasId, itemId) => {
    if (canvasId === currentId) {
      traeALaVista(window.getNodeRect(itemId, current.items));
      setSelected(itemId); setSelectedIds([]); setEditingChildState(null);
      setJumpHighlight(itemId);
      setTimeout(() => setJumpHighlight(j => j === itemId ? null : j), 1700);
      return;
    }
    const donde = window.OdiSearch && window.OdiSearch.locate({ projects: (projects || []).filter(p => p.id === projectId), canvases, itemId, canvasId, lang });
    if (donde && onGoToNode) onGoToNode(donde);
  };
  const siguienteAparicion = (id) => {
    const it = buscaNodo(id);
    const todas = window.OdiTarjetas.apariciones(lienzosDelProyecto(canvases), it && it.espejo);
    if (todas.length < 2) return;
    const s = todas[(todas.findIndex(a => a.itemId === id) + 1) % todas.length];
    vaATarjeta(s.canvasId, s.colId || s.itemId);
  };
  const ponPadre = (ids, padreId) => {
    const validas = ids.filter(id => !padreId || window.OdiTarjetas.puedeSerHija(current.items, padreId, id));
    if (padreId && validas.length < ids.length) window.showToast && window.showToast(window.t(
      'Una tarjeta no puede ser hija de sí misma ni de una de sus hijas.',
      'A card cannot be a child of itself or of one of its own children.'), 'error');
    if (!validas.length) return false;
    setCanvases(prev => {
      const c = prev[currentId];
      return { ...prev, [currentId]: { ...c, items: c.items.map(i => validas.includes(i.id) ? { ...i, padre: padreId || null } : i) } };
    });
    window.playAudioTone && window.playAudioTone('click');
    return true;
  };
  const nuevaHija = (padreId) => {
    const p = current.items.find(i => i.id === padreId);
    if (!p) return;
    const tam = (i) => ({ w: i.w || defaultDims(i.type).w, h: i.h || defaultDims(i.type).h });
    // After the last sister, or below the parent if it is the first.
    const otras = window.OdiTarjetas.hijasDe(current.items, padreId);
    const ultima = otras[otras.length - 1];
    const x = ultima ? ultima.x + tam(ultima).w + 30 : p.x;
    const y = ultima ? ultima.y : p.y + tam(p).h + 70;
    const n = makeNewItem('note', x, y, 220, 100, lang);
    Object.assign(n, window.OdiTarjetas.hueco(cajasOcupadas(current.items), n));
    n.padre = padreId;
    window.playAudioTone && window.playAudioTone('create');
    setCanvases(prev => {
      const c = prev[currentId];
      return { ...prev, [currentId]: { ...c, items: [...c.items, n] } };
    });
    setSelected(n.id); setSelectedIds([]); setEditing(n.id);
    traeALaVista(n);
  };
  const familiaDe = (id) => [id, ...window.OdiTarjetas.descendencia(current.items, id).map(r => r.a)];
  const verFamilia = (id) => {
    const cajas = familiaDe(id).map(x => window.getNodeRect(x, current.items)).filter(Boolean);
    const r = surfaceRef.current && surfaceRef.current.getBoundingClientRect();
    if (!cajas.length || !r) return;
    const x0 = Math.min(...cajas.map(c => c.x)), y0 = Math.min(...cajas.map(c => c.y));
    const x1 = Math.max(...cajas.map(c => c.x + c.w)), y1 = Math.max(...cajas.map(c => c.y + c.h));
    const movil = window.odiIsMobile && window.odiIsMobile();
    const s = Math.max(0.1, Math.min(1, (r.width - (movil ? 32 : 240)) / Math.max(1, x1 - x0), (r.height - (movil ? 220 : 260)) / Math.max(1, y1 - y0)));
    setScale(s);
    setPan({ x: r.width / 2 - ((x0 + x1) / 2) * s, y: r.height / 2 - ((y0 + y1) / 2) * s });
  };
  const eligeFamilia = (id) => { setSelected(null); setSelectedIds(conGrupos(familiaDe(id))); };

  // Picking on the canvas: { modo: 'hijas', de } (each press adds or removes a
  // child, until "Done") or { modo: 'padre', hijas: [ids] } (one press and done).
  const [eligiendo, setEligiendo] = useStateCanvas(null);
  // …or { modo: 'llevar', id, canvasId }: the card goes where it is pressed, in
  // whichever board one walks to; that is why it survives changing canvas.
  useEffectCanvas(() => { setEligiendo(e => e && e.modo === 'llevar' ? e : null); }, [currentId]);
  const ponLaQueLlevo = (en) => {
    const it = ((canvases[eligiendo.canvasId] || {}).items || []).find(i => i.id === eligiendo.id);
    setEligiendo(null);
    if (it) pegaComoLaMisma(en, [it]);
  };
  const eligiendoNodos = eligiendo && eligiendo.modo !== 'llevar' ? eligiendo : null;
  const empiezaAElegir = (que) => { setActiveTool(null); setEditing(null); setContextMenu(null); setEligiendo(que); };
  const pulsaAlElegir = (id) => {
    if (eligiendo.modo === 'padre') {
      if (ponPadre(eligiendo.hijas, id)) { setEligiendo(null); setSelected(id); setSelectedIds([]); }
      return;
    }
    if (id === eligiendo.de) return;
    const it = current.items.find(i => i.id === id);
    ponPadre([id], it && it.padre === eligiendo.de ? null : eligiendo.de);
  };
  // What the panel and the little bar need to know about a card.
  const relaciones = (id) => {
    const T = window.OdiTarjetas;
    const it = buscaNodo(id);
    const todas = it && it.espejo ? T.apariciones(lienzosDelProyecto(canvases), it.espejo) : [];
    const p = T.padreDe(current.items, id);
    return {
      info: {
        veces: todas.length,
        puesto: todas.findIndex(a => a.itemId === id) + 1,
        hijas: T.hijasDe(current.items, id).length,
        padre: p ? ((window.OdiSearch.nodeText(p, lang, true) || '').trim().slice(0, 60) || window.t('Sin texto', 'No text')) : null,
      },
      acciones: {
        repite: () => repiteTarjeta(id),
        siguiente: () => siguienteAparicion(id),
        separa: () => separaTarjeta(id),
        lleva: () => { setSelected(null); empiezaAElegir({ modo: 'llevar', id, canvasId: currentId }); },
        irAlPadre: () => p && vaATarjeta(currentId, p.id),
        nuevaHija: () => nuevaHija(id),
        nuevaHermana: () => p && nuevaHija(p.id),
        verFamilia: () => verFamilia(id),
        eligeFamilia: () => eligeFamilia(id),
        eligeHijas: () => empiezaAElegir({ modo: 'hijas', de: id }),
        eligePadre: () => empiezaAElegir({ modo: 'padre', hijas: [id] }),
        suelta: () => ponPadre([id], null),
      },
    };
  };
  const abreRelaciones = (id) => {
    setSelected(id);
    setTimeout(() => window.dispatchEvent(new CustomEvent('odi-panel-nodo', { detail: { id, pane: 'relaciones' } })), 80);
  };
  // The small mark of the cards that appear more than once.
  const repetidas = useMemoCanvas(() => {
    const n = {};
    const cuenta = (i) => { if (i && i.espejo) n[i.espejo] = (n[i.espejo] || 0) + 1; };
    Object.keys(canvases).forEach(cid => ((canvases[cid] || {}).items || []).forEach(i => { cuenta(i); (i.children || []).forEach(cuenta); }));
    return n;
  }, [canvases]);

  const setItemColor = (itemId, color) => updateItem(itemId, { color });

  // ───── Resize ─────
  // ───── Rotating a node ─────
  //
  // It's rotated by dragging the bottom-left handle. The angle comes from
  // the line going from the node's center to the pointer, so the node "follows"
  // the mouse without jumps, wherever the gesture starts.
  //
  // Snapping: when passing near a multiple of 90° it sticks to it (there is more
  // tolerance to ENTER than to LEAVE, otherwise the node would come loose on its own
  // with the hand's tremor). With Shift it rotates finely, without snapping.
  const ANCLA_GIRO = 90;
  const TOLERANCIA_GIRO = 7;      // degrees to snap to a multiple of 90
  const startRotate = (e, itemId) => {
    { const it0 = current.items.find(i => i.id === itemId); if (it0 && it0.bloqueado) return; }
    if (panearSiEspacio(e)) return;
    e.stopPropagation(); e.preventDefault();
    const item = current.items.find(i => i.id === itemId);
    if (!item) return;
    document.body.classList.add('odi-busy');

    const w = item.w !== undefined ? item.w : defaultDims(item.type).w;
    const h = item.h !== undefined ? item.h : defaultDims(item.type).h;
    const cx = item.x + w / 2;
    const cy = item.y + h / 2;
    const rotInicial = item.rot || 0;

    const anguloHacia = (clientX, clientY) => {
      const p = screenToCanvas(clientX, clientY);
      return Math.atan2(p.y - cy, p.x - cx) * 180 / Math.PI;
    };
    const anguloInicial = anguloHacia(e.clientX, e.clientY);
    let ultimoRot = rotInicial;

    const onMove = (ev) => {
      let rot = rotInicial + (anguloHacia(ev.clientX, ev.clientY) - anguloInicial);
      if (!ev.shiftKey) {
        const cercano = Math.round(rot / ANCLA_GIRO) * ANCLA_GIRO;
        if (Math.abs(rot - cercano) <= TOLERANCIA_GIRO) rot = cercano;
      }
      // Normalized to [0, 360) so turns don't accumulate and "0" stays
      // 0 after three full rotations.
      ultimoRot = ((Math.round(rot * 10) / 10) % 360 + 360) % 360;
      updateItemSilent(itemId, { rot: ultimoRot });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      document.body.classList.remove('odi-busy');
      // The rotation enters the history as ONE step, not a hundred: during the
      // drag it's written silently and only on release is it recorded.
      updateItem(itemId, { rot: ultimoRot });
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startResize = (e, itemId, corner) => {
    if (panearSiEspacio(e)) return;
    e.stopPropagation(); e.preventDefault();
    const item = current.items.find(i => i.id === itemId);
    if (!item) return;
    if (item.bloqueado) return;
    document.body.classList.add('odi-busy');
    const startX = e.clientX, startY = e.clientY;
    const sx = item.x, sy = item.y, sw = item.w, sh = item.h;
    // An image can shrink as much as you want (requested by testers): the 100×50
    // minimum is for nodes with text, which are unreadable below that.
    // There's no upper limit: the canvas grows with what it holds.
    const libre = item.type === 'image';
    const minW = libre ? 8 : 100, minH = libre ? 8 : 50;
    const aspectRatio = sw / sh;
    // Nodes in compact mode (no preview): resizing keeps the
    // proportion (you can't make it "fatter or thinner"), same as with Shift.
    const aspectLocked = item.showPreview === false && ['board','doc','link'].includes(item.type);
    
    // Multi-resize logic setup
    const isMulti = selectedIds.length > 1 && selectedIds.includes(itemId);
    let groupStarts = null;
    let groupMinX = Infinity, groupMinY = Infinity, groupMaxX = -Infinity, groupMaxY = -Infinity;
    let groupW = 0, groupH = 0;
    
    if (isMulti) {
      const selectedItems = current.items.filter(it => selectedIds.includes(it.id));
      for (const it of selectedItems) {
        const w = it.w !== undefined ? it.w : (it.type === 'frame' ? 400 : 200);
        const h = it.h !== undefined ? it.h : (it.type === 'frame' ? 400 : 120);
        if (it.x < groupMinX) groupMinX = it.x;
        if (it.y < groupMinY) groupMinY = it.y;
        if (it.x + w > groupMaxX) groupMaxX = it.x + w;
        if (it.y + h > groupMaxY) groupMaxY = it.y + h;
      }
      groupW = groupMaxX - groupMinX;
      groupH = groupMaxY - groupMinY;
      
      groupStarts = selectedItems.map(it => {
        const w = it.w !== undefined ? it.w : (it.type === 'frame' ? 400 : 200);
        const h = it.h !== undefined ? it.h : (it.type === 'frame' ? 400 : 120);
        return {
          id: it.id,
          relX: groupW > 0 ? (it.x - groupMinX) / groupW : 0,
          relY: groupH > 0 ? (it.y - groupMinY) / groupH : 0,
          relW: groupW > 0 ? w / groupW : 0,
          relH: groupH > 0 ? h / groupH : 0,
          startX: it.x,
          startY: it.y,
          startW: w,
          startH: h
        };
      });
    }
    
    // From the very first moment we mark the height as manual on nodes that
    // auto-fit to their text, so they stop imposing their own height.
    if (['note', 'comment', 'todo'].includes(item.type) && !item.manualH) {
      updateItemSilent(itemId, { manualH: true });
    }

    let resizeMaster = null; // Locked to 'x' or 'y' on first move to prevent jumps
    let wasSnappedX = false;
    let wasSnappedY = false;

    // A rotated node is resized along its own axis, not the screen's:
    // pulling the corner of a node lying on its side, "wider"
    // goes in the direction the node POINTS. The gesture is brought to the node's
    // axis, the size is computed there, and then the center is repositioned so
    // the opposite corner stays pinned where it was. Alignment guides
    // are skipped while it's rotated: they compare straight edges, and
    // here there are no straight edges left to compare.
    const rotGrados = item.rot || 0;
    const girado = !!rotGrados;
    const signoX = corner === 'tr' || corner === 'br' ? 1 : -1;
    const signoY = corner === 'bl' || corner === 'br' ? 1 : -1;

    const onMoveGirado = (ev) => {
      const dxPantalla = (ev.clientX - startX) / scale;
      const dyPantalla = (ev.clientY - startY) / scale;
      const r = -rotGrados * Math.PI / 180;
      const dxL = dxPantalla * Math.cos(r) - dyPantalla * Math.sin(r);
      const dyL = dxPantalla * Math.sin(r) + dyPantalla * Math.cos(r);

      let nw = Math.max(minW, sw + signoX * dxL);
      let nh = Math.max(minH, sh + signoY * dyL);
      if (ev.shiftKey || aspectLocked) {
        if (Math.abs(dxL) >= Math.abs(dyL)) nh = Math.max(minH, nw / aspectRatio);
        else nw = Math.max(minW, nh * aspectRatio);
      }

      // The center shifts by half of what the node grows, along the node's
      // own axis; taken to canvas coordinates with the same rotation.
      const cxIni = sx + sw / 2, cyIni = sy + sh / 2;
      const despl = giraPunto(signoX * (nw - sw) / 2, signoY * (nh - sh) / 2, 0, 0, rotGrados);
      const cx = cxIni + despl.x, cy = cyIni + despl.y;

      updateItemSilent(itemId, {
        x: Math.round(cx - nw / 2), y: Math.round(cy - nh / 2),
        w: Math.round(nw), h: Math.round(nh),
      });
    };

    const onMove = (ev) => {
      if (girado && !isMulti) return onMoveGirado(ev);
      const dx = (ev.clientX - startX) / scale;
      const dy = (ev.clientY - startY) / scale;
      
      // Determine master axis once past a tiny deadzone
      if (resizeMaster === null && (Math.abs(dx) > 2 || Math.abs(dy) > 2)) {
        resizeMaster = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
      }

      let nx = sx, ny = sy, nw = sw, nh = sh;
      
      let activeGuidesX = [];
      let activeGuidesY = [];
      const snapThreshold = 10;
      const MAX_ALIGN_DIST = 99999;
      // With magnet on, the edge being stretched lands on the grid and the guides
      // from other nodes go quiet (as when moving).
      const iman = imanActivo(ev);
      const C = window.OdiCuadricula;
      const currentItems = iman ? [] : (current.items || []);

      if (ev.shiftKey || item.type === 'file' || aspectLocked) {
        const master = resizeMaster || 'x'; // default to x
        if (master === 'x') {
          if (corner.includes('r')) nw = Math.max(minW, sw + dx);
          if (corner.includes('l')) nw = Math.max(minW, sw - dx);
          if (iman) nw = C.estiraLado(corner.includes('r') ? 'r' : 'l', { p: sx, t: sw }, dx, pasoCuadricula(), minW).t;

          // Snap X
          let bestDiffX = snapThreshold;
          let snapXVal = null;
          let guideY1 = null, guideY2 = null;
          const myVal = corner.includes('r') ? (nx + nw) : (sx + sw - nw);

          for (const other of currentItems) {
            if (other.id === itemId || other.type === 'line') continue;
            const ow = other.w || 200;
            const oh = other.h || 120;
            const centerY = ny + nh / 2;
            const otherCenterY = other.y + oh / 2;
            if (Math.abs(centerY - otherCenterY) < MAX_ALIGN_DIST) {
              const otherXOpts = other.type === 'frame' ? [other.x, other.x + ow] : [other.x, other.x + ow/2, other.x + ow];
              for (const otherVal of otherXOpts) {
                const diff = Math.abs(myVal - otherVal);
                if (diff < bestDiffX) {
                  bestDiffX = diff;
                  snapXVal = otherVal;
                  guideY1 = Math.min(sy, other.y);
                  guideY2 = Math.max(sy + sh, other.y + oh);
                }
              }
            }
          }
          if (snapXVal !== null) {
            if (corner.includes('r')) {
              nw = snapXVal - nx;
            } else {
              nw = sx + sw - snapXVal;
            }
            activeGuidesX = [{ x: snapXVal, y1: guideY1, y2: guideY2 }];
          }

          nh = Math.max(minH, Math.round(nw / aspectRatio));
        } else {
          if (corner.includes('b')) nh = Math.max(minH, sh + dy);
          if (corner.includes('t')) nh = Math.max(minH, sh - dy);
          if (iman) nh = C.estiraLado(corner.includes('b') ? 'b' : 't', { p: sy, t: sh }, dy, pasoCuadricula(), minH).t;

          // Snap Y
          let bestDiffY = snapThreshold;
          let snapYVal = null;
          let guideX1 = null, guideX2 = null;
          const myVal = corner.includes('b') ? (ny + nh) : (sy + sh - nh);

          for (const other of currentItems) {
            if (other.id === itemId || other.type === 'line') continue;
            const ow = other.w || 200;
            const oh = other.h || 120;
            const centerX = nx + nw / 2;
            const otherCenterX = other.x + ow / 2;
            if (Math.abs(centerX - otherCenterX) < MAX_ALIGN_DIST) {
              const otherYOpts = other.type === 'frame' ? [other.y, other.y + oh] : [other.y, other.y + oh/2, other.y + oh];
              for (const otherVal of otherYOpts) {
                const diff = Math.abs(myVal - otherVal);
                if (diff < bestDiffY) {
                  bestDiffY = diff;
                  snapYVal = otherVal;
                  guideX1 = Math.min(sx, other.x);
                  guideX2 = Math.max(sx + sw, other.x + ow);
                }
              }
            }
          }
          if (snapYVal !== null) {
            if (corner.includes('b')) {
              nh = snapYVal - ny;
            } else {
              nh = sy + sh - snapYVal;
            }
            activeGuidesY = [{ y: snapYVal, x1: guideX1, x2: guideX2 }];
          }

          nw = Math.max(minW, Math.round(nh * aspectRatio));
        }
        
        // Re-adjust top-left position if resizing left or top sides
        if (corner.includes('l')) nx = sx + (sw - nw);
        if (corner.includes('t')) ny = sy + (sh - nh);
      } else {
        // Free resize
        if (corner.includes('r')) nw = Math.max(minW, sw + dx);
        if (corner.includes('b')) nh = Math.max(minH, sh + dy);
        if (corner.includes('l')) { nw = Math.max(minW, sw - dx); nx = sx + (sw - nw); }
        if (corner.includes('t')) { nh = Math.max(minH, sh - dy); ny = sy + (sh - nh); }
        if (iman) {
          const ladoX = corner.includes('r') ? 'r' : (corner.includes('l') ? 'l' : null);
          const ladoY = corner.includes('b') ? 'b' : (corner.includes('t') ? 't' : null);
          if (ladoX) { const r = C.estiraLado(ladoX, { p: sx, t: sw }, dx, pasoCuadricula(), minW); nx = r.p; nw = r.t; }
          if (ladoY) { const r = C.estiraLado(ladoY, { p: sy, t: sh }, dy, pasoCuadricula(), minH); ny = r.p; nh = r.t; }
        }

        // Snap X
        let bestDiffX = snapThreshold;
        let snapXVal = null;
        let guideY1 = null, guideY2 = null;
        const myXVal = corner.includes('r') ? (nx + nw) : (corner.includes('l') ? nx : null);

        if (myXVal !== null) {
          for (const other of currentItems) {
            if (other.id === itemId || other.type === 'line') continue;
            const ow = other.w || 200;
            const oh = other.h || 120;
            const centerY = ny + nh / 2;
            const otherCenterY = other.y + oh / 2;
            if (Math.abs(centerY - otherCenterY) < MAX_ALIGN_DIST) {
              const otherXOpts = other.type === 'frame' ? [other.x, other.x + ow] : [other.x, other.x + ow/2, other.x + ow];
              for (const otherVal of otherXOpts) {
                const diff = Math.abs(myXVal - otherVal);
                if (diff < bestDiffX) {
                  bestDiffX = diff;
                  snapXVal = otherVal;
                  guideY1 = Math.min(ny, other.y);
                  guideY2 = Math.max(ny + nh, other.y + oh);
                }
              }
            }
          }
          if (snapXVal !== null) {
            if (corner.includes('r')) {
              nw = snapXVal - nx;
            } else if (corner.includes('l')) {
              nx = snapXVal;
              nw = (sx + sw) - nx;
            }
            activeGuidesX = [{ x: snapXVal, y1: guideY1, y2: guideY2 }];
          }
        }

        // Snap Y
        let bestDiffY = snapThreshold;
        let snapYVal = null;
        let guideX1 = null, guideX2 = null;
        const myYVal = corner.includes('b') ? (ny + nh) : (corner.includes('t') ? ny : null);

        if (myYVal !== null) {
          for (const other of currentItems) {
            if (other.id === itemId || other.type === 'line') continue;
            const ow = other.w || 200;
            const oh = other.h || 120;
            const centerX = nx + nw / 2;
            const otherCenterX = other.x + ow / 2;
            if (Math.abs(centerX - otherCenterX) < MAX_ALIGN_DIST) {
              const otherYOpts = other.type === 'frame' ? [other.y, other.y + oh] : [other.y, other.y + oh/2, other.y + oh];
              for (const otherVal of otherYOpts) {
                const diff = Math.abs(myYVal - otherVal);
                if (diff < bestDiffY) {
                  bestDiffY = diff;
                  snapYVal = otherVal;
                  guideX1 = Math.min(nx, other.x);
                  guideX2 = Math.max(nx + nw, other.x + ow);
                }
              }
            }
          }
          if (snapYVal !== null) {
            if (corner.includes('b')) {
              nh = snapYVal - ny;
            } else if (corner.includes('t')) {
              ny = snapYVal;
              nh = (sy + sh) - ny;
            }
            activeGuidesY = [{ y: snapYVal, x1: guideX1, x2: guideX2 }];
          }
        }
      }
      
      // Snap sound feedback
      const currentlySnappedX = (activeGuidesX.length > 0);
      const currentlySnappedY = (activeGuidesY.length > 0);
      if ((currentlySnappedX && !wasSnappedX) || (currentlySnappedY && !wasSnappedY)) {
        window.playAudioTone && window.playAudioTone('snap');
      }
      wasSnappedX = currentlySnappedX;
      wasSnappedY = currentlySnappedY;

      setGuides({ x: activeGuidesX, y: activeGuidesY });
      if (isMulti && groupStarts) {
        const scaleX = sw > 0 ? nw / sw : 1;
        const scaleY = sh > 0 ? nh / sh : 1;
        _setCanvases(prev => {
          const c = prev[currentId];
          return {
            ...prev,
            [currentId]: {
              ...c,
              items: c.items.map(it => {
                const gs = groupStarts.find(x => x.id === it.id);
                if (gs) {
                  const newW = Math.max(minW, gs.startW * scaleX);
                  const newH = Math.max(minH, gs.startH * scaleY);
                  let newX = gs.startX;
                  let newY = gs.startY;
                  if (corner.includes('r')) {
                    newX = groupMinX + gs.relX * (groupW * scaleX);
                  } else if (corner.includes('l')) {
                    newX = groupMaxX - (1 - gs.relX) * (groupW * scaleX);
                  }
                  if (corner.includes('b')) {
                    newY = groupMinY + gs.relY * (groupH * scaleY);
                  } else if (corner.includes('t')) {
                    newY = groupMaxY - (1 - gs.relY) * (groupH * scaleY);
                  }
                  return { ...it, x: newX, y: newY, w: newW, h: newH };
                }
                return it;
              })
            }
          };
        });
      } else {
        updateItemSilent(itemId, { x: nx, y: ny, w: nw, h: nh });
      }
    };
    const onUp = () => {
      document.body.classList.remove('odi-busy');
      setGuides(null);
      // Mark that the height was set by the user, so that auto-fit to
      // content (notes/comments) stops overriding the chosen size.
      const manualPatch = ['note', 'comment', 'todo'].includes(item.type) ? { manualH: true } : {};
      updateItem(itemId, manualPatch);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // ───── Nested board open ─────
  const openBoard = (canvasId, fromItemId) => {
    // Depth tells whether people end up using boards inside
    // boards, which is what sets Odinote apart from the rest.
    window.odiTrack && window.odiTrack('tablero_abierto', { profundidad: stack.length });
    if (!canvases[canvasId] && soloVer) {
      window.showToast && window.showToast(window.t('Este tablero está vacío.', 'This board is empty.'));
      return;
    }
    if (!canvases[canvasId]) {
      let fromItem = current.items.find(i => i.id === fromItemId);
      if (!fromItem) {
        for (const it of current.items) {
          if (it.type === 'column' && it.children) {
            const child = it.children.find(c => c.id === fromItemId);
            if (child) { fromItem = child; break; }
          }
        }
      }
      setCanvases(prev => ({
        ...prev,
        [canvasId]: {
          title: fromItem?.content || { es: 'Tablero', en: 'Board' },
          parent: currentId,
          parentLabel: current.title,
          items: [], connectors: [],
        },
      }));
    }
    setStack(s => [...s, canvasId]);
    setTransition('entering');
    setTimeout(() => setTransition(null), 350);
    window.playAudioTone && window.playAudioTone('board_open');
  };

  const goBackTo = (idx) => {
    if (idx >= stack.length - 1) return;
    setStack(s => s.slice(0, idx + 1));
    setTransition('entering');
    setTimeout(() => setTransition(null), 350);
  };

  const renameCanvas = (canvasId, newName) => {
    setCanvases(prev => {
      const c = prev[canvasId];
      if (!c) return prev;
      const next = { ...prev, [canvasId]: { ...c, title: { ...(c.title || {}), [lang]: newName } } };
      // also update parent board item's content
      const parent = c.parent;
      if (parent && next[parent]) {
        next[parent] = {
          ...next[parent],
          items: next[parent].items.map(it => it.canvasId === canvasId
            ? { ...it, content: { ...(it.content || {}), [lang]: newName } } : it),
        };
      }
      return next;
    });
  };

  // ───── Helper: get items inside a board for preview ─────
  const getNestedItems = useCallbackCanvas((canvasId) => {
    return (canvases[canvasId]?.items) || [];
  }, [canvases]);

  const [editingChild, setEditingChildState] = useStateCanvas(null); // {colId, childId} | null

  // ── A board that becomes its own project ──
  //
  // Requested by users: a button on the board so that this board, with
  // everything inside it, turns into a separate project, "with a cool
  // animation, like a teleport, or flying off to the
  // left". It flies off to the back arrow, which is where projects live,
  // so the animation says where it went.
  //
  // What happens to the data: the board's canvas becomes the root canvas
  // of the new project (same information, under the project's key), and the
  // boards it contained go along with it on their own, because a project is everything
  // reachable from its root (collectProjectCanvases). The node and its arrows are
  // removed from the canvas here. The undo history starts
  // over: a Ctrl+Z that brought the board back would leave the new project without its
  // canvas. The images stay in the old project's folder until,
  // on saving the vault, they're copied to the new one (Boveda.reparaMedios); in the
  // meantime the server finds them there (Boveda.buscaMedio).
  const projectsRef = useRefCanvas(projects);
  projectsRef.current = projects;
  const reiniciaHistorial = () => {
    if (historyTimerRef.current) { clearTimeout(historyTimerRef.current); historyTimerRef.current = null; }
    historyRef.current = [];
    historyIdxRef.current = -1;
    lastSnapRef.current = null;
    ultimoObjRef.current = null;
    ultimoPasoRef.current = null;
    primerCambioRef.current = 0;
    setHistory([]);
    setHistoryIdx(-1);
  };
  const animaTeletransporte = (itemId) => new Promise((resolve) => {
    const el = document.querySelector(`.item[data-item-id="${itemId}"]`);
    const destino = document.querySelector('.crumb-back');
    if (!el || !destino || !el.animate) { resolve(); return; }
    const r = el.getBoundingClientRect();
    const d = destino.getBoundingClientRect();
    const ancho = el.offsetWidth || r.width, alto = el.offsetHeight || r.height;
    const escala = r.width / ancho;
    // A copy of the node, outside the canvas, is the one that travels: this way the
    // canvas edge doesn't clip it and the zoom doesn't move it.
    const copia = el.cloneNode(true);
    copia.querySelectorAll('.handle, .anchors, .connect-handle, .crop-handle').forEach(n => n.remove());
    copia.classList.remove('selected');
    copia.classList.add('teleporte-copia');
    Object.assign(copia.style, {
      position: 'fixed', margin: '0', zIndex: '9999', pointerEvents: 'none',
      width: ancho + 'px', height: alto + 'px',
      left: (r.left + r.width / 2 - ancho / 2) + 'px', top: (r.top + r.height / 2 - alto / 2) + 'px',
      transformOrigin: '50% 50%', transform: `scale(${escala})`,
    });
    document.body.appendChild(copia);
    el.style.visibility = 'hidden';
    // The portal ring, where the board was.
    const anillo = document.createElement('div');
    anillo.className = 'teleporte-anillo';
    const lado = Math.max(r.width, r.height) * 1.1;
    Object.assign(anillo.style, { left: (r.left + r.width / 2) + 'px', top: (r.top + r.height / 2) + 'px', width: lado + 'px', height: lado + 'px' });
    document.body.appendChild(anillo);
    window.playAudioTone && window.playAudioTone('teletransporte');
    const dx = d.left + d.width / 2 - (r.left + r.width / 2);
    const dy = d.top + d.height / 2 - (r.top + r.height / 2);
    const vuelo = copia.animate([
      { transform: `translate(0, 0) scale(${escala})`, opacity: 1, offset: 0 },
      // It charges up for a moment, like taking a run-up.
      { transform: `translate(0, 0) scale(${escala * 1.06})`, opacity: 1, offset: 0.16 },
      // And it leaves in an arc, up and to the left, shrinking.
      { transform: `translate(${dx * 0.42}px, ${dy * 0.3 - 60}px) scale(${escala * 0.42}) rotate(-8deg)`, opacity: 0.95, offset: 0.58 },
      { transform: `translate(${dx}px, ${dy}px) scale(0.03) rotate(-18deg)`, opacity: 0.15, offset: 1 },
    ], { duration: 950, easing: 'cubic-bezier(0.55, 0, 0.3, 1)', fill: 'forwards' });
    const termina = () => {
      copia.remove();
      anillo.remove();
      // The back arrow "receives" the project with a little hop.
      destino.classList.add('recibe');
      setTimeout(() => destino.classList.remove('recibe'), 650);
      window.playAudioTone && window.playAudioTone('board_open');
      resolve();
    };
    vuelo.onfinish = termina;
    vuelo.oncancel = termina;
  });
  const convierteEnProyecto = async (itemId) => {
    const c = canvases[currentId];
    const tablero = c && (c.items || []).find(i => i.id === itemId && i.type === 'board');
    if (!tablero || !tablero.canvasId || !canvases[tablero.canvasId]) return;
    const texto = (tablero.content && (tablero.content[lang] || tablero.content.es || tablero.content.en)) || '';
    const nombre = String(texto).replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim() || window.t('Tablero', 'Board');
    const vale = window.customConfirm
      ? await window.customConfirm(window.t(
          `¿Convertir «${nombre}» en un proyecto? Sale de este lienzo con todo lo que tiene dentro y aparece en tu pantalla de inicio.`,
          `Turn "${nombre}" into a project? It leaves this canvas with everything inside it and shows up on your home screen.`))
      : true;
    if (!vale) return;
    setSelected(null);
    setSelectedIds([]);
    setEditing(null);
    await animaTeletransporte(itemId);

    const nuevoId = `proj-${Date.now()}-${Math.floor(Math.random() * 9999)}`;
    const hex = tablero.color && window.resolveStickyColor ? window.resolveStickyColor(tablero.color) : null;
    // The cover comes from the board's color, so it's recognizable; a white one
    // keeps the usual yellow.
    const cover = hex && String(hex).toUpperCase() !== '#FFFFFF' && String(hex).toUpperCase() !== '#FAF9F6'
      ? `linear-gradient(135deg, ${hex} 0%, color-mix(in srgb, ${hex} 68%, #000) 100%)`
      : 'linear-gradient(135deg, #F7DA84 0%, #F0C24B 100%)';
    const actual = (projectsRef.current || []).find(p => p.id === projectId);
    const proyecto = {
      id: nuevoId,
      name: { es: nombre, en: nombre },
      emoji: tablero.icon && /^[a-z0-9_]+$/.test(tablero.icon) ? tablero.icon : 'dashboard',
      cover,
      updated: { es: 'ahora', en: 'just now' },
      items: 0,
      // In the same folder of the home screen as the project it comes from.
      ...(actual && actual.carpeta ? { carpeta: actual.carpeta } : null),
    };

    // The images travel on their own: the canvas takes its paths ('media/…') and the
    // server also looks for them in another project's folder until, on
    // saving the vault, they're copied to the new one (Boveda.reparaMedios). Here
    // they used to be copied immediately to the folder the project would have, but
    // if another project was already named the same, that folder was the other's:
    // it got renamed on save and took the images along.
    setCanvases(prev => {
      const cc = prev[currentId];
      if (!cc || !prev[tablero.canvasId]) return prev;
      const next = { ...prev };
      next[nuevoId] = { ...prev[tablero.canvasId], title: { es: nombre, en: nombre } };
      delete next[tablero.canvasId];
      next[currentId] = {
        ...cc,
        items: (cc.items || []).filter(i => i.id !== itemId),
        connectors: (cc.connectors || []).filter(co => {
          const de = co.fromEnd?.itemId || co.from;
          const a = co.toEnd?.itemId || co.to;
          return de !== itemId && a !== itemId;
        }),
      };
      return next;
    });
    setProjects(prev => [proyecto, ...(prev || [])]);
    reiniciaHistorial();
    window.showToast && window.showToast(window.t(
      `«${nombre}» ya es un proyecto: lo tienes en la pantalla de inicio.`,
      `"${nombre}" is now a project: it's on your home screen.`));
  };

  // What the nodes receive to talk to the canvas. The FUNCTIONS go
  // through a ref and always call the newest version, so there's no need to
  // rebuild the object when `canvases` changes: it used to be rebuilt on every
  // frame of a drag and, with it, ALL nodes were repainted
  // (5 frames per second dragging one among 500, measured). The object
  // only changes with the values the nodes paint (the ones below, in the
  // dependencies). Progress and board, which show things from other
  // canvases, receive separately what they look at (see «lienzos» in ItemRenderer).
  const callbacksVivos = ({
    convertirEnProyecto: convierteEnProyecto,
    relaciones,
    openBoard,
    openDoc: (id, colId) => setDocOpen({ id, colId }),
    openFile: (id) => setFileOpen({ id }),
    updateItem,
    // A new node to the right of another, at the same height (the palette
    // extracted from an image). The one that was selected stays selected.
    ponNodoAlLado: (itemId, nodo) => {
      const c = canvases[currentId];
      const junto = c && c.items.find(x => x.id === itemId);
      if (!junto) return;
      const d = defaultDims(junto.type);
      const nuevo = Object.assign({
        id: `it-${Date.now()}-${Math.floor(Math.random() * 99999)}`,
        x: Math.round((junto.x || 0) + (junto.w || d.w) + 30),
        y: Math.round(junto.y || 0),
        _new: true,
      }, nodo);
      setCanvases(prev => {
        const cv = prev[currentId];
        return { ...prev, [currentId]: { ...cv, items: [...cv.items, nuevo] } };
      });
    },
    getNestedItems,
    // What the progress node counts: the whole project or this board
    // with what it contains (window.OdiProgreso).
    cuentaProgreso: (alcance) => window.OdiProgreso
      ? window.OdiProgreso.cuenta(canvases, alcance === 'tablero' ? currentId : projectId)
      : { hechas: 0, total: 0, porcentaje: 0 },
    croppingId,
    setCroppingId,
    startEdit: (id) => setEditing(id),
    endEdit: () => setEditing(null),
    selectItem: (id) => {
      setSelected(id);
      let isColChild = false;
      const c = canvases[currentId];
      if (c && c.items) {
        for (const it of c.items) {
          if (it.type === 'column' && it.children && it.children.some(ch => ch.id === id)) {
            isColChild = true;
            break;
          }
        }
      }
      if (!isColChild) {
        setEditingChildState(null);
      }
    },
    isSelectedItem: (id) => selected === id,
    resizeItemSilent: (id, patch) => updateItemSilent(id, patch),
    startColChildDrag,
    startAnchorDrag,
    startDragTaskRow,
    editingChild,
    setEditingChild: (colId, childId) => setEditingChildState({ colId, childId }),
    updateColChild: (columnId, childId, patch) => {
      setCanvases(prev => {
        const c = prev[currentId];
        const col = c.items.find(x => x.id === columnId);
        const child = col?.children?.find(x => x.id === childId);
        let nextCanvases = { ...prev };
        if (child && child.type === 'board' && patch.content && child.canvasId) {
          if (nextCanvases[child.canvasId]) {
            nextCanvases[child.canvasId] = {
              ...nextCanvases[child.canvasId],
              title: { ...(nextCanvases[child.canvasId].title || {}), ...patch.content }
            };
          }
        }
        nextCanvases[currentId] = {
          ...c,
          items: withResizedColumn(
            c.items.map(it => {
              if (it.id !== columnId) return it;
              return { ...it, children: (it.children || []).map(ch => ch.id === childId ? { ...ch, ...patch } : ch) };
            }),
            columnId
          )
        };
        return nextCanvases;
      });
    },
    // Draw mode (consumed by the contextual bar)
    drawingId,
    enterDrawMode,
    saveDrawing,
    discardDrawing,
    drawTool, setDrawTool,
    drawColor, setDrawColor: recolorStroke,
    drawWidth, setDrawWidth,
    drawPressureMode, setDrawPressureMode,
    drawEstabilizador, setDrawEstabilizador,
    drawUndo, drawRedo,
    canDrawUndo: !!(drawSession && drawSession.past.length),
    canDrawRedo: !!(drawSession && drawSession.future.length),
    selectedStrokeId,
    deleteSelectedStroke,
  });
  const callbacksVivosRef = useRefCanvas(callbacksVivos);
  callbacksVivosRef.current = callbacksVivos;
  const callbacks = useMemoCanvas(() => {
    const r = {};
    Object.keys(callbacksVivosRef.current).forEach(k => {
      const v = callbacksVivosRef.current[k];
      r[k] = typeof v === 'function' ? (...args) => callbacksVivosRef.current[k](...args) : v;
    });
    return r;
  // eslint-disable-next-line
  }, [currentId, editingChild, selected, croppingId,
       drawingId, drawSession, drawTool, drawColor, drawWidth, drawPressureMode, drawEstabilizador, selectedStrokeId]);

  // ───── Breadcrumbs ─────
  const crumbs = useMemoCanvas(() => {
    const out = [{ id: '__home', label: window.TRANSLATIONS[lang].home }];
    stack.forEach((cid, idx) => {
      const c = canvases[cid];
      if (!c) return;
      const proj = window.SAMPLE_PROJECTS.find(p => p.id === cid);
      const fromParent = idx > 0 ? (canvases[stack[idx-1]]?.items || []).find(i => i.canvasId === cid) : null;
      const colorKey = window.colorClass(fromParent?.color || 'olive');
      out.push({
        id: cid,
        label: proj ? window.pickLang(proj.name, lang) : window.pickLang(c.title, lang),
        chipColor: idx === 0 ? 'var(--ink)' : window.COLOR_HEX_RESOLVED[colorKey],
      });
    });
    return out;
  }, [stack, canvases, lang]);

  const onCrumb = (idx) => {
    if (idx === 0) onHome();
    else if (idx >= 1 && idx < stack.length) goBackTo(idx - 1);
  };
  const onCrumbRename = (idx, newName) => {
    if (idx === 0) return;
    const cid = stack[idx - 1];
    renameCanvas(cid, newName);
  };

  // ── Favorite boards ──
  // To jump to a deeply nested board without going down level by level. The mark lives
  // on the canvas itself (`favorito: true`): it travels with its project (vault,
  // Drive, the view link) with no other list to store, and if the board is
  // deleted, its mark goes with it. Only this PROJECT's canvases are checked.
  // The path is looked up on press, not on paint: the board may have moved.
  const favoritos = useMemoCanvas(() => {
    const lienzos = lienzosDelProyecto(canvases);
    return Object.keys(lienzos)
      .filter(cid => cid !== projectId && lienzos[cid] && lienzos[cid].favorito)
      .map(cid => ({ id: cid, label: window.pickLang(lienzos[cid].title, lang) || window.t('Tablero', 'Board') }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [canvases, projectId, lang]);
  const esFavorito = (cid) => !!(cid && canvases[cid] && canvases[cid].favorito);
  // The labels of the whole project, with how many nodes carry each one on every board.
  const etiquetasProyecto = useMemoCanvas(() => {
    if (!window.OdiEtiquetas) return [];
    const titulo = (cid) => {
      if (cid === projectId) { const p = (window.SAMPLE_PROJECTS || []).find(x => x.id === cid); if (p) return window.pickLang(p.name, lang); }
      return (canvases[cid] && window.pickLang(canvases[cid].title, lang)) || window.t('Tablero', 'Board');
    };
    return window.OdiEtiquetas.recuentoEtiquetas(lienzosDelProyecto(canvases), titulo);
  }, [canvases, projectId, lang]);
  // The node's label panel (ContextSidebar) reads them from here.
  window.odiEtiquetasProyecto = etiquetasProyecto;
  const cambiaFavorito = (cid) => {
    if (!cid || cid === projectId) return;
    const ahora = !esFavorito(cid);
    setCanvases(prev => prev[cid] ? { ...prev, [cid]: { ...prev[cid], favorito: ahora } } : prev);
    window.playAudioTone && window.playAudioTone('click');
    window.showToast && window.showToast(ahora
      ? window.t('Tablero añadido a favoritos: lo tienes en la ruta de arriba.', 'Board added to favourites: find it in the path at the top.')
      : window.t('Tablero quitado de favoritos.', 'Board removed from favourites.'));
  };
  // ── Split screen (up to 4 boards; see PanelDividido.jsx) ──
  // `paneles` stores each panel's path; the active one's is the usual stack
  // (`stack`), so its slot in the list is updated when switching
  // panels. It isn't saved in the project: it's how you look, not what's there.
  const [division, setDivision] = useStateCanvas(null);   // { disp, paneles, camaras, activo }
  const caminoValido = (camino) => {
    const out = [];
    for (const cid of (camino || [])) {
      if (!canvases[cid]) break;
      out.push(cid);
    }
    return out.length && out[0] === projectId ? out : [projectId];
  };
  const ponDivision = (disp) => {
    const n = window.DISPOSICIONES_DIVISION[disp].paneles;
    window.playAudioTone && window.playAudioTone('click');
    if (n <= 1) { setDivision(null); return; }
    setDivision(d => {
      const paneles = d ? d.paneles.slice(0, n) : [stack];
      while (paneles.length < n) paneles.push([projectId]);
      let activo = d ? d.activo : 0;
      if (activo >= n) { activo = 0; setStack(caminoValido(paneles[0])); }
      return { disp, paneles, activo };
    });
  };
  // cam: what that panel was showing (whole-panel coordinates). The canvas
  // shows it the same instead of jumping to the board's saved camera, which is
  // the full-screen one (users: "it changes my view with every click").
  // And what the active one was showing passes to the panel it leaves, for the same reason.
  const activaPanel = (i, camino, cam) => {
    if (!division || i === division.activo) return;
    const paneles = division.paneles.slice();
    const camaras = (division.camaras || []).slice();
    paneles[division.activo] = stack;
    camaras[division.activo] = { cid: currentId, x: pan.x, y: pan.y, s: scale };
    paneles[i] = camino;
    camaras[i] = null;
    setDivision({ ...division, paneles, camaras, activo: i });
    const destino = caminoValido(camino);
    if (cam && cam.cid === destino[destino.length - 1]) {
      if (cam.cid === currentId) { setPan({ x: cam.x, y: cam.y }); setScale(cam.s); }
      else camaraForzadaRef.current = { cid: cam.cid, pan: { x: cam.x, y: cam.y }, scale: cam.s };
    }
    setStack(destino);
    setSelected(null); setSelectedIds([]); setEditing(null);
  };
  const caminoDePanel = (i, camino) => {
    setDivision(d => {
      if (!d) return d;
      const paneles = d.paneles.slice();
      paneles[i] = camino;
      return { ...d, paneles };
    });
  };
  const cierraPanel = (i) => {
    if (!division) return;
    const paneles = division.paneles.slice();
    const camaras = (division.camaras || []).slice();
    paneles[division.activo] = stack;
    paneles.splice(i, 1);
    camaras.splice(i, 1);
    window.playAudioTone && window.playAudioTone('click');
    // Closing the active one: the one left in its place becomes the one being edited.
    const cerrandoActivo = i === division.activo;
    const activo = cerrandoActivo ? Math.min(i, paneles.length - 1) : (division.activo > i ? division.activo - 1 : division.activo);
    if (cerrandoActivo) setStack(caminoValido(paneles[activo]));
    if (paneles.length <= 1) { setDivision(null); return; }
    setDivision({ disp: window.disposicionPara(paneles.length, division.disp), paneles, camaras, activo });
  };
  // "Open beside" a board: in the panel given or in a new one.
  const abreEnPanel = (camino, i) => {
    window.playAudioTone && window.playAudioTone('board_open');
    setDivision(d => {
      if (!d) return { disp: '2v', paneles: [stack, camino], activo: 0 };
      const paneles = d.paneles.slice();
      if (i === 'nuevo') {
        if (paneles.length >= 4) return d;
        paneles.push(camino);
        return { ...d, disp: window.disposicionPara(paneles.length, d.disp), paneles };
      }
      paneles[i] = camino;
      return { ...d, paneles };
    });
  };

  const irAFavorito = (cid) => {
    const camino = caminoHasta(canvases, cid);
    if (!camino) return;
    setStack(camino);
    setTransition('entering');
    setTimeout(() => setTransition(null), 350);
    window.playAudioTone && window.playAudioTone('board_open');
  };

  if (!current) return <div style={{padding:40}}>Canvas not found</div>;

  const matchesSearch = (item) => {
    // With a label picked, only the nodes that carry it are shown lit.
    if (filtroEtiquetas.length && !(item.etiquetas || []).some(t => filtroEtiquetas.includes(window.OdiEtiquetas.limpiaEtiqueta(t)))) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return JSON.stringify(item).toLowerCase().includes(q);
  };

  // With the search or the filter on, an arrow touching a dimmed node
  // is dimmed too (its text was glowing on top of everything).
  const filtrando = filtroEtiquetas.length > 0 || !!search.trim();
  const porIdItem = {};
  if (filtrando) (current.items || []).forEach(it => { porIdItem[it.id] = it; });
  const flechaApagada = (conn) => filtrando && [conn.fromEnd, conn.toEnd].some(e => e && e.itemId && porIdItem[e.itemId] && !matchesSearch(porIdItem[e.itemId]));

  const bounds = useMemoCanvas(() => {
    const items = current.items;
    if (!items.length) return { w: 2400, h: 1800 };
    let mx = 0, my = 0;
    items.forEach(i => { mx = Math.max(mx, i.x + i.w); my = Math.max(my, i.y + i.h); });
    return { w: Math.max(2400, mx + 400), h: Math.max(1800, my + 400) };
  }, [current.items]);

  const wrapClass = ['canvas-wrap', `canvas-bg-${current.bgColor || 'default'}`];
  // Arrow in progress: lights up the anchor points of all nodes
  if (pendingConn) wrapClass.push('conn-drag');
  if (transition === 'entering') wrapClass.push('entering');
  if (activeTool && activeTool !== 'line') wrapClass.push('placing');
  if (activeTool === 'line') wrapClass.push('linking');
  // The open hand signals that space is pressed before dragging.
  if (espacio) wrapClass.push(paneando ? 'paneando' : 'con-espacio');

  const selectedItem = (() => {
    if (editingChild) {
      const col = current.items.find(it => it.id === editingChild.colId);
      const child = col?.children?.find(c => c.id === editingChild.childId);
      if (child) return child;
    }
    if (!selected) return null;
    for (const it of current.items) {
      if (it.id === selected) return it;
      if (it.type === 'column' && it.children) {
        const child = it.children.find(c => c.id === selected);
        if (child) return child;
      }
    }
    return null;
  })();
  // Resolve doc item: either a top-level item or a child of a column
  let docItem = null;
  let docUpdater = null;
  if (docOpen) {
    if (docOpen.colId) {
      const col = current.items.find(i => i.id === docOpen.colId);
      const child = (col?.children || []).find(c => c.id === docOpen.id);
      if (child) {
        docItem = child;
        docUpdater = (patch) => callbacks.updateColChild(docOpen.colId, docOpen.id, patch);
      }
    } else {
      docItem = current.items.find(i => i.id === docOpen.id);
      if (docItem) docUpdater = (patch) => updateItem(docOpen.id, patch);
    }
  }

  // ───── Tool drag-from-toolbar ─────
  const onToolDragStart = (e, toolId) => {
    e.preventDefault();

    // With draw mode open there can't also be an armed tool.
    // The drawing layer swallows the canvas clicks, so the tool
    // stays set with no way to use it; and on leaving the drawing the canvas
    // stays "placing" something that was never placed. From the outside it looks like the
    // app has died: it neither places nodes nor lets you move the existing ones.
    //
    // The top bar stays clickable while drawing on purpose —from
    // there you exit, undo and switch canvases—, so the fix isn't to
    // block it: it's to close the drawing, which is what that person is asking for
    // by picking another tool.
    if (drawingId) saveDrawing();

    const startX = e.clientX, startY = e.clientY;
    let dragging = false;
    setActiveTool(toolId);
    setToolGhost({ x: e.clientX, y: e.clientY, tool: toolId });

    const onMove = (ev) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!dragging && Math.hypot(dx, dy) > 5) dragging = true;
      if (dragging) setToolGhost({ x: ev.clientX, y: ev.clientY, tool: toolId });
    };
    // Safety net in case the "release" never arrives (see below): if
    // the finger lifts and nobody has picked it up, it closes anyway. The latch prevents
    // the node from being created twice when both notices arrive.
    let terminado = false;

    const onUp = (ev) => {
      if (terminado) return;
      terminado = true;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('touchend', onDedoLevantado);
      window.removeEventListener('touchcancel', onDedoLevantado);
      setToolGhost(null);
      if (!dragging) {
        // Drawing isn't "placed": you start drawing. Pressing the button and
        // having to click the canvas again for anything to happen felt
        // odd — with the other nodes it makes sense to choose where it goes, but
        // here the stroke itself decides the spot.
        if (toolId === 'draw') {
          setActiveTool(null);
          const wrap = surfaceRef.current;
          const rect = wrap ? wrap.getBoundingClientRect() : { width: 900, height: 600 };
          // At the center of what is being viewed right now.
          const centro = screenToCanvas(rect.left + rect.width / 2, rect.top + rect.height / 2);
          const def = defaultDims('draw');
          const item = makeNewItem('draw', centro.x - def.w / 2, centro.y - def.h / 2, def.w, def.h, lang);
          if (item) {
            setCanvases(prev => {
              const c = prev[currentId];
              return { ...prev, [currentId]: { ...c, items: [...c.items, item] } };
            });
            window.playAudioTone && window.playAudioTone('create');
          }
          return;
        }
        // click without drag → keep tool active for click-create
        return;
      }
      // dropped over canvas?
      const wrap = surfaceRef.current;
      if (!wrap) { setActiveTool(null); return; }
      const rect = wrap.getBoundingClientRect();
      if (ev.clientX < rect.left || ev.clientX > rect.right || ev.clientY < rect.top || ev.clientY > rect.bottom) {
        setActiveTool(null);
        return;
      }
      // create at drop position
      const pt = screenToCanvas(ev.clientX, ev.clientY);
      if (toolId === 'line') {
        // create a default-length floating arrow
        addConnector({ x: pt.x - 60, y: pt.y }, { x: pt.x + 60, y: pt.y });
        setActiveTool(null);
        return;
      }
      const def = defaultDims(toolId);
      const item = makeNewItem(toolId, pt.x - def.w / 2, pt.y - def.h / 2, def.w, def.h, lang);
      if (item) {
        setCanvases(prev => {
          const c = prev[currentId];
          const next = { ...prev, [currentId]: { ...c, items: [...c.items, item] } };
          if (item.type === 'board') {
            next[item.canvasId] = {
              title: item.content,
              parent: currentId,
              parentLabel: c.title,
              items: [], connectors: [],
            };
          }
          return next;
        });
        setSelected(item.id);
        window.playAudioTone && window.playAudioTone('drop');
        if (['note','comment','bigtitle','shape','separator'].includes(item.type) && !skipAutoEdit()) setTimeout(() => setEditing(item.id), 40);
        if (item.type === 'doc') setTimeout(() => setDocOpen({ id: item.id }), 40);
        if (['link','todo','board','column','map','frame'].includes(item.type)) setTimeout(() => setEditing(item.id), 40);
      }
      setActiveTool(null);
    };

    // The finger lift, straight from the browser and without going through the mouse
    // translation. This notice always arrives, whether or not the button you were
    // dragging from still exists.
    const onDedoLevantado = (ev) => {
      const t = (ev.changedTouches && ev.changedTouches[0]) || null;
      onUp({ clientX: t ? t.clientX : startX, clientY: t ? t.clientY : startY });
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    window.addEventListener('touchend', onDedoLevantado);
    window.addEventListener('touchcancel', onDedoLevantado);
  };

  // ── Paste interceptor: hidden contentEditable that receives paste events when an image node is selected ──
  const onPasteIntercept = (e) => {
    if (!selected) return;
    const selItem = current.items.find(i => i.id === selected);
    if (!selItem || selItem.type !== 'image') return;
    e.preventDefault();
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const it of Array.from(items)) {
      if (it.type.startsWith('image/')) {
        const file = it.getAsFile();
        if (!file) continue;
        const fr = new FileReader();
        fr.onload = () => {
          const src = fr.result;
          const img = new Image();
          img.onload = () => {
            const ratio = img.naturalWidth / img.naturalHeight;
            const w = selItem.w || 260;
            updateItem(selected, { src, w, h: Math.max(60, Math.round(w / ratio)) });
          };
          img.onerror = () => updateItem(selected, { src });
          img.src = src;
        };
        fr.readAsDataURL(file);
        return;
      }
    }
  };

  // ── Canvas snapshot ──
  //
  // The controls that live INSIDE the canvas are hidden —search, status bar,
  // zoom and the background picker— and the real window is captured.
  // The top toolbar doesn't need hiding: it's outside
  // this area and the crop already leaves it out.
  //
  // `visibility` and not `display`: taking an element out of the flow reorders what
  // remains and the photo would come out with the content moved compared to what was seen.
  // Invisible still takes up its space.
  const capturaLienzo = async () => {
    const api = window.electronAPI;
    const zona = document.querySelector('.canvas-wrap');
    if (!api || !api.capturarLienzo || !zona || fogonazo) return;

    const mandos = Array.from(zona.children).filter(c => !c.classList.contains('canvas-surface'));
    mandos.forEach(m => { m.style.visibility = 'hidden'; });

    try {
      // The flash first: the edges light up white for an instant, like
      // a camera shutter. It's not decoration — between pressing and seeing the save
      // window almost a second passes, and with nothing in between it seems the button
      // did nothing and gets pressed again.
      setFogonazo(true);
      await new Promise(r => setTimeout(r, 420));
      setFogonazo(false);

      // Two frames before shooting. With just one, sometimes the capture comes out
      // with the controls still on: the browser hasn't repainted yet. And here
      // the flash also needs to be gone, or it would show up in the photo.
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

      const r = zona.getBoundingClientRect();
      const res = await api.capturarLienzo({ x: r.left, y: r.top, width: r.width, height: r.height,
        titulo: window.t('Guardar la captura', 'Save the screenshot'), tipo: window.t('Imagen PNG', 'PNG image') });

      if (res && res.ok) {
        window.showToast && window.showToast(window.t('Captura guardada.', 'Screenshot saved.'));
      } else if (res && res.motivo !== 'cancelado') {
        window.showToast && window.showToast(window.t('No se pudo guardar la captura.', 'Could not save the screenshot.'), 'error');
      }
    } finally {
      setFogonazo(false);
      // In a `finally` on purpose: if something fails halfway, what can't
      // happen is the person being left with a canvas without controls.
      mandos.forEach(m => { m.style.visibility = ''; });
    }
  };

  return (
    <div className={'app' + (soloVer ? ' solo-ver' : '')} data-screen-label={`Canvas · ${window.pickLang(current.title, lang)}`}>
      {/* Invisible paste interceptor — focused when an image node is selected, so Ctrl+V fires paste here */}
      <div
        ref={pasteIntRef}
        contentEditable
        suppressContentEditableWarning
        data-paste-interceptor="true"
        onPaste={onPasteIntercept}
        onInput={(e) => { e.currentTarget.innerHTML = ''; }}
        onKeyDown={(e) => {
          // Don't let typing accumulate; let canvas-level shortcuts (Backspace, Ctrl+D, etc.) still work
          if ((e.ctrlKey || e.metaKey) && (e.key === 'v' || e.key === 'V')) return;
          if (e.key.length === 1) e.preventDefault();
        }}
        style={{ position:'fixed', opacity:0, width:1, height:1, overflow:'hidden', top:0, left:0, zIndex:-1, outline:'none' }}
      />
      <window.Topbar
        soloVer={soloVer}
        lang={lang} setLang={setLang}
        theme={theme} setTheme={setTheme}
        crumbs={crumbs} onCrumb={onCrumb} onCrumbRename={onCrumbRename}
        favoritos={favoritos} onFavorito={irAFavorito}
        actualFavorito={stack.length > 1 ? esFavorito(currentId) : null}
        onCambiaFavorito={stack.length > 1 && !soloVer ? () => cambiaFavorito(currentId) : null}
        division={division ? division.disp : '1'}
        onDivision={!soloVer && window.PanelVista ? ponDivision : null}
        onSettingsClick={onSettingsClick}
        onManualSync={onManualSync}
        isSyncingDrive={isSyncingDrive}
        needsDriveAuth={needsDriveAuth}
        activeTool={activeTool} setActiveTool={setActiveTool}
        onHome={onHome}
        onUndo={undo} onRedo={redo}
        canUndo={historyIdx > 0} canRedo={historyIdx < history.length - 1}
        onToolDragStart={onToolDragStart}
        updateAvailable={updateAvailable}
        onUpdateClick={onUpdateClick}
        volume={volume}
        onChangeVolume={onChangeVolume}
        {...(() => {
          // The sharing state goes up to the top bar. Three states and not
          // two: published and "I can talk to Drive right now" are different
          // things, and mixing them up left published projects marked as
          // offline forever when the permission expired.
          if (!currentProject) return {};
          const publicado = !!currentProject.isPublic;
          const caido = publicado && driveReachable === false;
          // Being a guest in someone else's room overrides everything else.
          //
          // Before, that case fell into "offline" and the button turned gray, which is
          // what least resembles what's happening: you're not disconnected,
          // you're inside someone else's canvas and what you write is being seen
          // by them. Amber, like the borrowed projects in the menu; green
          // stays for whoever owns what's on screen.
          const invitado = enSala === 'invitado';
          return {
            estadoCompartir: invitado ? 'invitado' : !publicado ? 'offline' : caido ? 'caido' : 'online',
            estadoTitulo: invitado
              ? window.t('Estás en la sesión de otra persona. Haz clic para ver quién hay o salir.', 'You are in someone else\'s session. Click to see who is there or leave.')
              : !publicado
              ? window.t('Solo en este equipo. Haz clic para compartirlo o trabajar en vivo con alguien.', 'Only on this device. Click to share it or work live with someone.')
              : caido
                ? window.t('Publicado en tu Google Drive, pero ahora no hay conexión: los cambios se guardan aquí y se subirán al reconectar.', 'Published to your Google Drive, but there is no connection right now: changes are saved here and will upload once reconnected.')
                : window.t('Publicado en tu Google Drive. Haz clic para compartir o empezar una sesión en vivo.', 'Published to your Google Drive. Click to share or start a live session.'),
            onEstadoCompartir: () => { onSharingClick && onSharingClick(projectId); },
          };
        })()}
        userProfile={userProfile}
        esPatrocinador={esPatrocinador}
        onAbrirCorona={onAbrirCorona}
        onUserClick={onUserClick}
      />

      {toolGhost && <ToolGhost {...toolGhost} lang={lang}/>}

      {/* Contextual sidebar — hidden while actively editing THIS node's text (format sidebar shows instead) */}
      {/* The code node is the exception: while typing it DOES keep
          its bar, because the comment button lives there. The text-format
          one (bold, italic, colors) paints nothing in a code block, so
          none replaces it. */}
      {!soloVer && selectedItem && !captionFocusId && (editing !== selectedItem.id || selectedItem.type === 'code') && !selectedItem._editingTitle && (() => {
        const isColChild = editingChild && selectedItem.id === editingChild.childId;
        return (
          <window.ContextSidebar
            item={selectedItem}
            lang={lang}
            isColChild={isColChild}
            callbacks={callbacks}
            backlinks={backlinksForSelected}
            onGoToBacklink={(b) => onGoToNode && onGoToNode(b)}
            onStartEdit={() => setEditing(selectedItem.id)}
            editando={editing === selectedItem.id}
            onUpdate={(patch) => {
              if (isColChild) {
                callbacks.updateColChild(editingChild.colId, editingChild.childId, patch);
              } else {
                updateItem(selectedItem.id, patch);
              }
            }}
            onDelete={() => {
              if (isColChild) {
                setCanvases(prev => {
                  const c = prev[currentId];
                  return { ...prev, [currentId]: {
                    ...c,
                    items: withResizedColumn(
                      c.items.map(it => {
                        if (it.id !== editingChild.colId) return it;
                        return { ...it, children: (it.children || []).filter(ch => ch.id !== editingChild.childId) };
                      }),
                      editingChild.colId
                    )
                  }};
                });
                setEditingChildState(null);
              } else {
                deleteItem(selectedItem.id);
              }
            }}
            onDuplicate={() => {
              if (isColChild) {
                setCanvases(prev => {
                  const c = prev[currentId];
                  const col = c.items.find(it => it.id === editingChild.colId);
                  const child = col?.children?.find(ch => ch.id === editingChild.childId);
                  if (!child) return prev;
                  const copy = JSON.parse(JSON.stringify(child));
                  copy.id = `it-${Date.now()}-${Math.floor(Math.random()*9999)}`;
                  window.OdiTarjetas.sueltaCopias([copy], {});
                  if (copy.type === 'board' && copy.canvasId) {
                    const origCid = copy.canvasId;
                    const newCid = `b-${Date.now()}-${Math.floor(Math.random()*9999)}`;
                    copy.canvasId = newCid;
                    const next = { ...prev, [currentId]: {
                      ...c,
                      items: withResizedColumn(
                        c.items.map(it => {
                          if (it.id !== editingChild.colId) return it;
                          return { ...it, children: [...(it.children || []), copy] };
                        }),
                        editingChild.colId
                      )
                    }};
                    duplicateCanvasState(next, origCid, newCid);
                    return next;
                  } else {
                    return { ...prev, [currentId]: {
                      ...c,
                      items: withResizedColumn(
                        c.items.map(it => {
                          if (it.id !== editingChild.colId) return it;
                          return { ...it, children: [...(it.children || []), copy] };
                        }),
                        editingChild.colId
                      )
                    }};
                  }
                });
              } else {
                duplicateItem(selectedItem.id);
              }
            }}
            onOpen={selectedItem.type === 'board' ? () => {
              if (isColChild) {
                openBoard(selectedItem.canvasId, selectedItem.id);
              } else {
                openBoard(selectedItem.canvasId, selectedItem.id);
              }
            } : null}
            onClose={() => {
              if (isColChild) {
                setEditingChildState(null);
              } else {
                setSelected(null);
              }
            }}
          />
        );
      })()}

      {/* Connector sidebar (same style as item ctx) */}
      {selectedConn && (() => {
        const conn = (current.connectors || []).find(c => c.id === selectedConn);
        if (!conn) return null;
        const style = conn.style || 'solid';
        const shape = conn.shape || 'curve';
        const conCandado = flechaBloqueada(conn);
        const porNodos = flechaPorNodos(conn);

        return (
          <div className="ctx-side" onMouseDown={(e)=>e.stopPropagation()}>
            <button className="ctx-close" onClick={()=>setSelectedConn(null)} title={window.t('Cerrar', 'Close')}>
              <span className="material-symbols-rounded">arrow_back</span>
            </button>

            {/* The arrow's lock: still, no bending or deleting. If one
                of its nodes has it, the arrow goes with it. */}
            <button
              className={`ctx-btn ${conCandado ? 'active' : ''}`}
              onClick={()=>alternaBloqueoFlecha(conn.id)}
              title={porNodos && !conn.bloqueado
                ? window.t('Bloqueada porque uno de sus nodos tiene el candado', 'Locked because one of its nodes is locked')
                : conCandado
                  ? window.t('Quitar el candado (Ctrl+Shift+L)', 'Unlock (Ctrl+Shift+L)')
                  : window.t('Bloquear: no se mueve, no se dobla ni se borra (Ctrl+Shift+L)', 'Lock: it cannot be moved, bent or deleted (Ctrl+Shift+L)')}
            >
              <span className="material-symbols-rounded">{conCandado ? 'lock' : 'lock_open'}</span>
              <span>{conCandado ? window.t('Bloqueada', 'Locked') : window.t('Bloquear', 'Lock')}</span>
            </button>

            <div className="ctx-sep-h"/>

            <button className={`ctx-btn ${shape==='curve' ? 'active' : ''}`} disabled={conCandado} onClick={()=>updateConnector(conn.id, { shape: 'curve' })}>
              <span className="material-symbols-rounded">show_chart</span>
              <span>{window.t('Curva', 'Curve')}</span>
            </button>
            <button className={`ctx-btn ${shape==='orthogonal' ? 'active' : ''}`} disabled={conCandado} onClick={()=>updateConnector(conn.id, { ...(window.FlechaRecta ? window.FlechaRecta.patchAutomatica(conn) : { ortho: undefined, orthoManual: undefined }), shape: 'orthogonal', bend: { x: 0, y: 0 } })}>
              <span className="material-symbols-rounded">stairs</span>
              <span>{window.t('Recta', 'Right-angle')}</span>
            </button>
            {/* With the route made by hand, go back to automatic: the one that
                redoes itself when nodes move. */}
            {shape === 'orthogonal' && !conCandado && window.FlechaRecta && window.FlechaRecta.esAMano(conn) && (
              <button
                className="ctx-btn"
                onClick={()=>{ updateConnector(conn.id, window.FlechaRecta.patchAutomatica(conn)); window.playAudioTone && window.playAudioTone('click'); }}
                title={window.t('Volver al recorrido automático, el que se recoloca solo al mover los nodos', 'Back to the automatic route, which rearranges itself when nodes move')}
              >
                <span className="material-symbols-rounded">auto_fix_high</span>
                <span>{window.t('Automática', 'Automatic')}</span>
              </button>
            )}

            <div className="ctx-sep-h"/>

            <button className={`ctx-btn ${style==='solid' ? 'active' : ''}`} onClick={()=>updateConnector(conn.id, { style: 'solid' })}>
              <svg width="22" height="6"><line x1="0" y1="3" x2="22" y2="3" stroke="currentColor" strokeWidth="2.5"/></svg>
              <span>{window.t('Sólida', 'Solid')}</span>
            </button>
            <button className={`ctx-btn ${style==='dashed' ? 'active' : ''}`} onClick={()=>updateConnector(conn.id, { style: 'dashed' })}>
              <svg width="22" height="6"><line x1="0" y1="3" x2="22" y2="3" stroke="currentColor" strokeWidth="2.5" strokeDasharray="5 3"/></svg>
              <span>{window.t('Discontinua', 'Dashed')}</span>
            </button>
            <button className={`ctx-btn ${style==='dotted' ? 'active' : ''}`} onClick={()=>updateConnector(conn.id, { style: 'dotted' })}>
              <svg width="22" height="6"><line x1="0" y1="3" x2="22" y2="3" stroke="currentColor" strokeWidth="2.5" strokeDasharray="1 3" strokeLinecap="round"/></svg>
              <span>{window.t('Punteada', 'Dotted')}</span>
            </button>

            <div className="ctx-sep-h"/>

            <div style={{ padding: '4px 6px' }}>
              <window.SelectorColor
                valor={conn.color || '#1A1A1A'}
                onCambio={(c) => updateConnector(conn.id, { color: c, isColorExplicit: true })}
                colores={window.COLORES_ODINOTE_FLECHA}
                tam={20}
              />
            </div>

            <div className="ctx-sep-h"/>

            <button
              className={`ctx-btn ${conn.bidirectional ? 'active' : ''}`}
              onClick={()=>updateConnector(conn.id, { bidirectional: !conn.bidirectional })}
              title={window.t('Flecha bidireccional', 'Bidirectional arrow')}
            >
              <span className="material-symbols-rounded">sync_alt</span>
              <span>{window.t('Doble', 'Two-way')}</span>
            </button>

            <button
              className={`ctx-btn ${connLabelOpen ? 'active' : ''}`}
              onClick={()=>setConnLabelOpen(o => !o)}
              title={window.t('Etiqueta', 'Label')}
            >
              <span className="material-symbols-rounded">label</span>
              <span>{window.t('Etiqueta', 'Label')}</span>
            </button>

            {connLabelOpen && (
              <div style={{padding:'4px 6px'}}>
                <input
                  className="conn-label-input"
                  autoFocus
                  value={conn.label || ''}
                  placeholder={window.t('Etiqueta…', 'Label…')}
                  onChange={(e)=>updateConnector(conn.id, { label: e.target.value })}
                  onClick={(e)=>e.stopPropagation()}
                  onMouseDown={(e)=>e.stopPropagation()}
                  style={{ width:'100%', font:'inherit', fontSize:12, padding:'5px 7px', border:'1.5px solid var(--line-soft)', borderRadius:2 }}
                />
              </div>
            )}

            <div className="ctx-sep-h"/>

            <button className="ctx-btn danger" onClick={()=>{ if (conCandado) { avisaFlechaBloqueada(); return; } deleteConnector(conn.id); }}>
              <span className="material-symbols-rounded">delete</span>
              <span>{window.t('Eliminar', 'Delete')}</span>
            </button>
          </div>
        );
      })()}

      {/* Text format sidebar (when editing a text-based item) */}
      {!soloVer && ((editing && editing === selected)
        || (selectedItem && (selectedItem.type === 'map' || selectedItem.type === 'code' || selectedItem.type === 'carpeta' || selectedItem.type === 'timer') && selectedItem._editingTitle)
       ) && !captionFocusId && (() => {
        const it = selectedItem;
        if (!it) return null;
        const isEditingMapTitle = it.type === 'map' && it._editingTitle;
        // A code block's title is edited like the other titles:
        // with this same bar (color, bold, italic...), not with a separate
        // menu invented just for it.
        const isEditingCodeTitle = it.type === 'code' && it._editingTitle;
        // And the clock's the same: it's a title like the code block's,
        // stored in its own field and not inside the node's text.
        const isEditingTimerTitle = it.type === 'timer' && it._editingTitle;
        // And the folder's name: its own text field, with its color.
        const isEditingCarpetaTitle = it.type === 'carpeta' && it._editingTitle;
        // 'board' got in here because, when starting to type its title, the normal
        // context menu was hidden (it's always hidden when editing===selected)
        // and this text bar didn't cover it either: the left panel
        // vanished entirely while the board's name was being changed.
        const isEditingTextNode = editing && editing === selected && ['note','comment','bigtitle','frame','todo','board','shape','separator'].includes(it.type);
        if (!isEditingTextNode && !isEditingMapTitle && !isEditingCodeTitle && !isEditingTimerTitle && !isEditingCarpetaTitle) return null;
        return (
          <window.TextFormatSidebar
            item={it}
            lang={lang}
            onUpdate={(patch)=>updateItem(it.id, patch)}
            onClose={()=>{
              if (isEditingMapTitle || isEditingCodeTitle || isEditingTimerTitle || isEditingCarpetaTitle) {
                updateItem(it.id, { _editingTitle: false });
              } else {
                setEditing(null);
              }
            }}
          />
        );
      })()}

      {/* Caption ("leyenda") format sidebar — reduced option set, shown while a caption is focused */}
      {!soloVer && captionFocusId && (() => {
        const it = current.items.find(i => i.id === captionFocusId);
        if (!it) return null;
        return (
          <window.TextFormatSidebar
            variant="caption"
            item={it}
            lang={lang}
            onUpdate={(patch)=>updateItem(it.id, patch)}
            onClose={()=>{ setCaptionFocusId(null); }}
          />
        );
      })()}

      {/* You're looking, not editing.
          Without a sign, a canvas where what you touch snaps back looks like
          a broken program. It goes at the top center, where you look when you
          don't understand what's happening, and covers no tool. */}
      {(miRol === 'lector' || corte === 'reconectando') && (
        <div style={{
          position: 'fixed', top: 'calc(8px + env(safe-area-inset-top, 0px))', left: '50%',
          transform: 'translateX(-50%)', zIndex: 9000,
          display: 'flex', alignItems: 'center', gap: '6px',
          padding: '5px 12px', borderRadius: '999px',
          background: corte === 'reconectando' ? 'var(--yellow, #F7DA84)' : 'var(--wine, #E6544F)',
          color: corte === 'reconectando' ? '#1A1A1A' : 'white',
          fontSize: '11.5px', fontWeight: 700, boxShadow: 'var(--pop-sm)',
          pointerEvents: 'none', whiteSpace: 'nowrap',
        }}>
          <span className="material-symbols-rounded" style={{
            fontSize: 15,
            animation: corte === 'reconectando' ? 'spin 1.5s linear infinite' : undefined,
          }}>
            {corte === 'reconectando' ? 'progress_activity' : 'visibility'}
          </span>
          <span>
            {corte === 'reconectando'
              // What matters isn't that it got cut off, it's that what you type
              // right now isn't being seen by anyone.
              ? window.t('Reconectando… lo que hagas ahora no se está enviando', 'Reconnecting… what you do now is not being sent')
              : window.t('Solo lectura', 'Read only')}
          </span>
        </div>
      )}

      {/* The split-screen grid. It's always there, even with a single
          panel: if it appeared only on split, the canvas below would be mounted
          again and lose what binds it to its element (the wheel, the gestures). */}
      <div className={'division' + (division ? ' dividida' : '')} style={division ? {
        gridTemplateAreas: window.DISPOSICIONES_DIVISION[division.disp].zonas,
        gridTemplateColumns: window.DISPOSICIONES_DIVISION[division.disp].columnas,
        gridTemplateRows: window.DISPOSICIONES_DIVISION[division.disp].filas,
      } : undefined}>
      <div
        ref={surfaceRef}
        className={wrapClass.join(' ') + (division ? ' panel-activo' : '')}
        style={{
          gridArea: division ? window.ZONAS_DIVISION[division.activo] : undefined,
          backgroundSize: `${cuadricula.paso * scale}px ${cuadricula.paso * scale}px`,
          // Half a step back: the little triangle sits at the center of its
          // tile, so it lands on multiples of the step, which is where
          // node corners snap.
          backgroundPosition: `${pan.x - cuadricula.paso * scale / 2}px ${pan.y - cuadricula.paso * scale / 2}px`,
          ...(window.OdiCuadricula && cuadricula.paso !== window.OdiCuadricula.PASO_NORMAL ? {
            '--rejilla-claro': window.OdiCuadricula.fondo(cuadricula.paso, false),
            '--rejilla-oscuro': window.OdiCuadricula.fondo(cuadricula.paso, true),
          } : null),
        }}
        onMouseDown={onSurfaceMouseDown}
        onMouseMove={(e) => { if (sesionRef.current) mandaCursor(e.clientX, e.clientY); }}
        onDoubleClick={onSurfaceDoubleClick}
        onContextMenu={soloVer ? (e) => e.preventDefault() : onSurfaceContextMenu}
      >
        <div
          className="canvas-surface"
          style={{ 
            left: 0, 
            top: 0, 
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${scale})`, 
            transformOrigin: '0 0', 
            width: bounds.w,
            height: bounds.h,
          }}
        >
          <div className="canvas-content" style={{width: bounds.w, height: bounds.h}}>
            <svg className="connectors" width={bounds.w} height={bounds.h} viewBox={`0 0 ${bounds.w} ${bounds.h}`} style={{ overflow:'visible' }}>
              <g>
                {(current.connectors || []).map(conn => (
                  <g key={conn.id} style={flechaApagada(conn) ? { opacity: 0.15 } : undefined}>
                  <window.Connector
                    layer="lines"
                    conn={conn}
                    items={current.items}
                    selected={selectedConn === conn.id}
                    selectedIds={selectedIds}
                    onSelect={(id)=>{ setSelectedConn(id); setSelected(null); }}
                    onUpdate={updateConnector}
                    onDragNodes={dragItemsSilent}
                    onDragNodesEnd={commitItemsDrag}
                    panZoom={{ scale }}
                    screenToCanvas={screenToCanvas}
                    theme={theme}
                  />
                  </g>
                ))}
                {/* preview of pending connector */}
                {pendingConn && (
                  <g>
                    <line
                      x1={pendingConn.fromX} y1={pendingConn.fromY}
                      x2={pendingConn.mx} y2={pendingConn.my}
                      stroke="var(--olive)" strokeWidth="2" strokeDasharray="6 4" strokeLinecap="round"
                    />
                    <circle cx={pendingConn.mx} cy={pendingConn.my} r="5" fill="var(--olive)" stroke="white" strokeWidth="2"/>
                  </g>
                )}
              </g>
            </svg>

            {!soloVer && !drawingId && (() => {
              const id = eligiendoNodos ? eligiendoNodos.de : (selectedIds.length <= 1 && (selected || selectedIds[0]));
              const it = id && buscaNodo(id);
              return it ? <window.RelacionesLineas items={current.items} id={id} espejo={eligiendoNodos ? null : it.espejo}/> : null;
            })()}
            {(() => { varsTiradoresRef.current = { '--handle-scale': Math.min(3, 1 / scale), '--handle-libre': 1 / scale }; return null; })()}
            {[...current.items].sort((a, b) => {
              const ai = zOrder.indexOf(a.id), bi = zOrder.indexOf(b.id);
              return ai - bi;
            }).map(item => {
              const matches = matchesSearch(item);
              const isEditing = editing === item.id;
              const isDropTarget = dropTargetCol === item.id || dropTargetTodo === item.id;
              const def = defaultDims(item.type);
              const rawScale = Math.min((item.w || def.w) / def.w, (item.h || def.h) / def.h);
              const nodeScale = item.type === 'column'
                ? 1
                : 1 + (Math.min(2.25, Math.max(1, rawScale)) - 1) * 0.5;
              // Text size chosen by the user with the A+ / A− buttons
              const textScale = item.textScale || 1;
              return (
                <div
                  key={item.id}
                  data-item-id={item.id}
                  className={`item ${item.bloqueado ? 'bloqueado' : ''} ${item.type === 'frame' ? 'item-frame' : ''} ${(selected === item.id || selectedIds.includes(item.id)) ? 'selected' : ''} ${item._dragging ? 'dragging' : ''} ${isEditing ? 'editing' : ''} ${item._new ? 'new-item' : ''} ${isDropTarget ? 'drop-target' : ''} ${linkTargetId === item.id ? 'link-target' : ''} ${jumpHighlight === item.id ? 'jump-target' : ''} ${eligiendoNodos ? ((eligiendo.modo === 'hijas' ? eligiendo.de === item.id : eligiendo.hijas.includes(item.id)) ? 'eligiendo-desde' : 'eligiendo-esta') : ''}`}
                  style={{
                    left: item.x, top: item.y,
                    width: item.w !== undefined ? item.w : def.w,
                    height: item.h !== undefined ? item.h : def.h,
                    // The rotation is painted around the node's center, which is what
                    // one expects when dragging the handle: the node pivots, it doesn't
                    // wander off. x/y remain the node's corner
                    // UNrotated, so moving, saving and syncing
                    // don't know this exists.
                    transform: item.rot ? `rotate(${item.rot}deg)` : undefined,
                    '--node-scale': nodeScale,
                    '--text-scale': textScale,
                    ...(TIPOS_CON_TIRADORES.has(item.type) ? varsTiradoresRef.current : null),
                    zIndex: (selected === item.id || selectedIds.includes(item.id))
                      ? (item.type === 'frame' ? 1.5 : 100)
                      : (item.type === 'frame' ? 1 : 2),
                    // The node being drawn is painted by the drawing layer:
                    // leaving it visible here would show it twice, one under the veil.
                    opacity: drawingId === item.id ? 0 : (matches ? 1 : 0.18),
                    transition: item._dragging ? 'none' : 'opacity 200ms ease',
                    // An unselected drawing only responds on its strokes (see DrawItem): the
                    // empty part of its box lets the click through to whatever is underneath. Before,
                    // a thin drawing on top of some nodes covered them entirely and you had
                    // to move it aside to reach them. Selected, it's grabbed by the whole box.
                    pointerEvents: (item.type === 'draw' && (item.strokes || []).length && selected !== item.id && !selectedIds.includes(item.id)) ? 'none' : 'auto',
                  }}
                  // View only: a board opens with one click. There's nothing here to
                  // edit it could be confused with, and someone arriving by link
                  // doesn't know that in Oddinote you enter with a double click.
                  onClick={soloVer && item.type === 'board' && item.canvasId ? (e) => { e.stopPropagation(); openBoard(item.canvasId, item.id); } : undefined}
                  // Picking parent or children: the press belongs to that, not to what
                  // is inside the node (a checkbox, a button, a link).
                  onMouseDownCapture={eligiendoNodos ? (e) => {
                    if (e.button !== 0 || espacioRef.current || e.altKey) return;
                    e.preventDefault(); e.stopPropagation(); pulsaAlElegir(item.id);
                  } : undefined}
                  // The same single click for a board inside a column; on the way down
                  // because the column's child keeps the click for itself.
                  onClickCapture={eligiendoNodos ? (e) => { e.preventDefault(); e.stopPropagation(); }
                    : soloVer && item.type === 'column' ? (e) => {
                      const el = e.target.closest('[data-item-id]');
                      const h = el && (item.children || []).find(c => c.id === el.getAttribute('data-item-id'));
                      if (h && h.type === 'board' && h.canvasId) { e.stopPropagation(); openBoard(h.canvasId, h.id); }
                    } : undefined}
                  onDoubleClickCapture={eligiendoNodos ? (e) => { e.preventDefault(); e.stopPropagation(); } : undefined}
                  onMouseDown={(e)=>{
                    // View only: the gesture carries on to the canvas, which uses it to move.
                    if (soloVer) return;
                    if (croppingId === item.id) { e.stopPropagation(); return; }
                    if (activeTool === 'line') { startLineDrag(e, item.id); return; }
                    startDragItem(e, item.id);
                  }}
                  onDoubleClick={(e)=>{
                    if (item.type === 'doc') { e.stopPropagation(); setDocOpen({ id: item.id }); return; }
                    if (soloVer) return;
                    if (item.type === 'draw') { e.stopPropagation(); enterDrawMode(item.id); return; }
                    if (item.type === 'board') return;
                    if (['note','comment','todo','column','link','board','bigtitle','frame','shape','code','separator'].includes(item.type)) {
                      e.stopPropagation();
                      // The code block's two modes are mutually exclusive: on
                      // entering to type code, the title's closes. Otherwise
                      // both stayed on and you'd enter the code with the
                      // title's bar — or with no bar at all.
                      if (item.type === 'code' && item._editingTitle) updateItemSilent(item.id, { _editingTitle: false });
                      setSelected(item.id);
                      setSelectedIds([]);
                      setSelectedConn(null);
                      // With a finger you do NOT enter edit mode by tapping twice. Two
                      // taps in a row are what one does by accident when
                      // selecting and dragging, or when pressing Delete right
                      // after selecting, and the editor opened by itself (keyboard
                      // included). On touch, editing is done with the "Editar" button
                      // of the node's bar. It looks at the last gesture and not at the
                      // device's capability, so that on a touch laptop a mouse
                      // double click still enters edit mode.
                      if (!window.odiLastInputWasTouch) setEditing(item.id);
                    }
                  }}
                  onContextMenu={(e)=>{
                    if (soloVer) { e.preventDefault(); return; }
                    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.closest('[contenteditable="true"]')) {
                      return;
                    }
                    if (editing && editing !== item.id) {
                      setEditing(null);
                      setEditingChildState(null);
                    }
                    e.preventDefault(); e.stopPropagation();
                    setSelected(item.id);
                    const rect = surfaceRef.current.getBoundingClientRect();
                    setContextMenu({ x: e.clientX - rect.left, y: e.clientY - rect.top, itemId: item.id });
                  }}
                >
                  <window.NodeErrorBoundary key={`eb-${item.id}`}>
                    <window.ItemRenderer item={item} lang={lang} editing={isEditing} callbacks={callbacks} tema={theme}
                      lienzos={item.type === 'progreso' ? canvases : (item.type === 'board' ? canvases[item.canvasId] : undefined)}/>
                  </window.NodeErrorBoundary>
                  {/* Its labels, above the node; one click filters by that one. */}
                  {window.ChipEtiqueta && (item.etiquetas || []).length > 0 && (
                    <div className="item-etiquetas" onMouseDown={(e) => e.stopPropagation()}>
                      {item.etiquetas.slice(0, 6).map(t => (
                        <window.ChipEtiqueta key={t} t={t} activa={filtroEtiquetas.includes(window.OdiEtiquetas.limpiaEtiqueta(t))}
                          onClick={(e) => { e.stopPropagation(); alternaFiltro(window.OdiEtiquetas.limpiaEtiqueta(t)); }}/>
                      ))}
                    </div>
                  )}
                  {item.reactions && Object.keys(item.reactions).length > 0 && (
                    <div className="item-reactions" style={{position:'absolute', left: 6, bottom: -10, zIndex: 6}}>
                      {Object.entries(item.reactions).map(([emoji, count]) => (
                        <div key={emoji} className="item-reaction-pill">
                          <span>{emoji}</span>
                          <span>{count}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  {/* Comment badge */}
                  {item.comments && item.comments.length > 0 && (
                    <div
                      className="item-comment-badge"
                      onClick={(e)=>{ e.stopPropagation(); setSelected(item.id); }}
                      title={`${item.comments.length} ${window.t('comentarios', 'comments')}`}
                    >
                      {item.comments.length}
                    </div>
                  )}
                  {/* Miro-style connection points on the node's four sides.
                      They appear on hover; drag any of them to another node. */}
                  {/* Hidden while cropping: they covered the side handles. */}
                  {!isEditing && !activeTool && item.type !== 'line' && croppingId !== item.id && (
                    <div className="anchors" style={varsTiradoresRef.current}>
                      {['top', 'right', 'bottom', 'left'].map(pos => (
                        <div
                          key={pos}
                          className={`connect-handle ${pos === 'right' ? '' : `pos-${pos}`}`}
                          title={window.t('Arrastra para conectar', 'Drag to connect')}
                          onMouseDown={(e)=>startAnchorDrag(e, item.id, 'center')}
                        >
                          <span className="material-symbols-rounded">trip_origin</span>
                        </div>
                      ))}
                    </div>
                  )}
                  {/* With a finger: drag from ANY point of the node.
                      This overlay existed only for calendars and tables, and the
                      problem affected all nodes. Measured on a normal node,
                      45% of its surface did NOT drag it: the size handles
                      took 38% of the touches and the connection ones another 7%. On touch
                      those handles grow so a finger can hit them, and they grow INWARD:
                      on a node of 120x32 on screen —normal at 40% zoom— they
                      eat almost the whole interior. Hence the "no matter
                      what I do, I can't drag them": sometimes you landed on the
                      good part and sometimes not, with nothing to explain it.

                      The rule now is one and explains itself: inside the node it
                      moves, and to resize or pull a connector you use the outer half of
                      the handle, which sticks out past the edge. The overlay goes above them (see the z-index in
                      styles.css) precisely for that.

                      A clean tap without dragging enters edit mode, but only on
                      nodes where that has always meant something; on the
                      others it does nothing, which is right on a node that
                      is already selected.

                      And what's inside stays reachable: a tap without dragging and the
                      double tap are passed to whatever is underneath (see
                      bajoElEscudo, at the very top). Before, the overlay kept them
                      and on the phone you couldn't upload an image, write a caption
                      or open a board (issue 13). */}
                  {window.odiIsTouch && window.odiIsTouch() &&
                   selected === item.id && !isEditing && croppingId !== item.id && (
                    <div
                      className="item-drag-shield"
                      onMouseDown={(e) => {
                        const x0 = e.clientX, y0 = e.clientY;
                        const editaAlTocar = TIPOS_EDITAN_AL_TOCAR.includes(item.type);
                        const control = controlBajoEscudo(bajoElEscudo(e.currentTarget, x0, y0), editaAlTocar);
                        const gesto = { movido: false };
                        escudoGestoRef.current = gesto;
                        const alMover = (ev) => {
                          if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 6) gesto.movido = true;
                        };
                        const alSoltar = () => {
                          window.removeEventListener('mousemove', alMover);
                          window.removeEventListener('mouseup', alSoltar);
                          if (gesto.movido) return;
                          // On a button, a checkbox or the caption, the tap belongs
                          // to them (handled by the onClick below), not to
                          // opening the node.
                          if (editaAlTocar && !control) setEditing(item.id);
                        };
                        window.addEventListener('mousemove', alMover);
                        window.addEventListener('mouseup', alSoltar);
                        startDragItem(e, item.id);
                      }}
                      onClick={(e) => {
                        if (escudoGestoRef.current.movido) return;
                        const escudo = e.currentTarget;
                        const debajo = bajoElEscudo(escudo, e.clientX, e.clientY);
                        const control = controlBajoEscudo(debajo, TIPOS_EDITAN_AL_TOCAR.includes(item.type));
                        // On nodes that open with a tap, only the controls:
                        // the rest was already done by alSoltar.
                        if (!debajo || (TIPOS_EDITAN_AL_TOCAR.includes(item.type) && !control)) return;
                        e.stopPropagation();
                        if (control && esCampoDeTexto(control)) {
                          enfocaBajoEscudo(escudo, control, e.clientX, e.clientY);
                          return;
                        }
                        debajo.dispatchEvent(new MouseEvent('click', {
                          bubbles: true, cancelable: true, view: window, detail: 1,
                          clientX: e.clientX, clientY: e.clientY, screenX: e.screenX, screenY: e.screenY,
                        }));
                      }}
                      onDoubleClick={(e) => {
                        // The double tap, to what's underneath: this way it reaches the board
                        // (BoardItem opens it, not the node) and keeps going up to the
                        // node as before for everything else.
                        const debajo = bajoElEscudo(e.currentTarget, e.clientX, e.clientY);
                        if (!debajo) return;
                        e.stopPropagation();
                        debajo.dispatchEvent(new MouseEvent('dblclick', {
                          bubbles: true, cancelable: true, view: window, detail: 2,
                          clientX: e.clientX, clientY: e.clientY, screenX: e.screenX, screenY: e.screenY,
                        }));
                      }}
                    />
                  )}

                  {/* The same card elsewhere: a small mark, so editing it is no surprise. */}
                  {item.espejo && repetidas[item.espejo] > 1 && (
                    <div className="nodo-relacionado" title={window.t(`Esta tarjeta está en ${repetidas[item.espejo]} sitios`, `This card is in ${repetidas[item.espejo]} places`)}>
                      <span className="material-symbols-rounded">filter_none</span>
                    </div>
                  )}
                  {/* The lock: shown when selected, and it's what says why it
                      doesn't let itself be moved. */}
                  {item.bloqueado && (selected === item.id || selectedIds.includes(item.id)) && (
                    <div className="nodo-candado" style={varsTiradoresRef.current} title={window.t('Bloqueado', 'Locked')}>
                      <span className="material-symbols-rounded">lock</span>
                    </div>
                  )}
                  {/* Resize handles */}
                  {(selected === item.id || (selectedIds.includes(item.id) && selectedIds.length > 1)) && !isEditing && croppingId !== item.id && !item.bloqueado && (
                    <div className="handles" style={varsTiradoresRef.current}>
                      <div className="handle tl" onMouseDown={(e)=>startResize(e, item.id, 'tl')}/>
                      <div className="handle tr" onMouseDown={(e)=>startResize(e, item.id, 'tr')}/>
                      <div className="handle bl" onMouseDown={(e)=>startResize(e, item.id, 'bl')}/>
                      <div className="handle br" onMouseDown={(e)=>startResize(e, item.id, 'br')}/>
                      {/* Rotate. It sits outside the box and only with a single node
                          selected: in a group, each node would rotate around its
                          own center and the set would fall apart. */}
                      {selected === item.id && selectedIds.length <= 1 && (
                        <div
                          className="handle rot"
                          title={window.t('Girar · se pega cada 90°, con Shift gira fino', 'Rotate · snaps every 90°, hold Shift for fine')}
                          onMouseDown={(e)=>startRotate(e, item.id)}
                          onDoubleClick={(e)=>{ e.stopPropagation(); updateItem(item.id, { rot: 0 }); }}
                        >
                          <span className="material-symbols-rounded">rotate_right</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {/* The dotted border of each selected group: it says those nodes go
                together and how far the group reaches. */}
            {(() => {
              const ids = selectedIds.length ? selectedIds : (selected ? [selected] : []);
              const grupos = [...new Set(current.items.filter(it => ids.includes(it.id) && it.grupo).map(it => it.grupo))];
              return grupos.map(g => {
                const m = current.items.filter(it => it.grupo === g);
                if (m.length < 2) return null;
                const tam = (it) => ({ w: it.w !== undefined ? it.w : defaultDims(it.type).w, h: it.h !== undefined ? it.h : defaultDims(it.type).h });
                const x0 = Math.min(...m.map(it => it.x)), y0 = Math.min(...m.map(it => it.y));
                const x1 = Math.max(...m.map(it => it.x + tam(it).w)), y1 = Math.max(...m.map(it => it.y + tam(it).h));
                return <div key={'grupo-' + g} className="grupo-marco" style={{ left: x0 - 10, top: y0 - 10, width: x1 - x0 + 20, height: y1 - y0 + 20 }}/>;
              });
            })()}

            {/* Connector handles layer — drawn ABOVE the nodes so the center
                anchors stay grabbable even when they sit inside a node. */}
            <svg className="connectors connectors-top" width={bounds.w} height={bounds.h} viewBox={`0 0 ${bounds.w} ${bounds.h}`} style={{ overflow:'visible' }}>
              <g>
                {(current.connectors || []).map(conn => (
                  <g key={`h-${conn.id}`} style={flechaApagada(conn) ? { opacity: 0.15, pointerEvents: 'none' } : undefined}>
                  <window.Connector
                    layer="handles"
                    conn={conn}
                    items={current.items}
                    selected={selectedConn === conn.id}
                    selectedIds={selectedIds}
                    onSelect={(id)=>{ setSelectedConn(id); setSelected(null); }}
                    onUpdate={updateConnector}
                    onDragNodes={dragItemsSilent}
                    onDragNodesEnd={commitItemsDrag}
                    panZoom={{ scale }}
                    screenToCanvas={screenToCanvas}
                    theme={theme}
                  />
                  </g>
                ))}
              </g>
            </svg>

            {/* Drag-create preview */}
            {dragCreate && (dragCreate.w > 6 || dragCreate.h > 6) && (
              <div className="drag-preview" style={{ left: dragCreate.x, top: dragCreate.y, width: dragCreate.w, height: dragCreate.h }}/>
            )}

            {/* Marquee selection rectangle */}
            {marquee && (marquee.w > 2 || marquee.h > 2) && (
              <div className="marquee-rect" style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }}/>
            )}

            {/* Smart alignment guides (Canva-style) — inside the transform so they track the nodes */}
            {guides && (guides.x?.length || guides.y?.length || guides.spacing?.length) ? (
              <svg className="alignment-guides" width={bounds.w} height={bounds.h} viewBox={`0 0 ${bounds.w} ${bounds.h}`} style={{ overflow:'visible', position: 'absolute', left: 0, top: 0, pointerEvents: 'none', zIndex: 9000 }}>
                {guides.x && guides.x.map((g, idx) => (
                  <line key={`gx-${idx}`} x1={g.x} y1={g.y1} x2={g.x} y2={g.y2} stroke="#18a0fb" strokeWidth={1.5 / scale} strokeDasharray={`${4/scale} ${3/scale}`}/>
                ))}
                {guides.y && guides.y.map((g, idx) => (
                  <line key={`gy-${idx}`} x1={g.x1} y1={g.y} x2={g.x2} y2={g.y} stroke="#18a0fb" strokeWidth={1.5 / scale} strokeDasharray={`${4/scale} ${3/scale}`}/>
                ))}
                {/* Equal-spacing brackets (pink bars showing equal gaps between nodes) */}
                {guides.spacing && guides.spacing.map((s, idx) => {
                  const cap = 5 / scale, sw = 2 / scale, col = 'var(--pink, #E58AB8)';
                  if (s.horizontal) {
                    return (
                      <g key={`sp-${idx}`} stroke={col} strokeWidth={sw}>
                        <line x1={s.x} y1={s.y} x2={s.x + s.w} y2={s.y}/>
                        <line x1={s.x} y1={s.y - cap} x2={s.x} y2={s.y + cap}/>
                        <line x1={s.x + s.w} y1={s.y - cap} x2={s.x + s.w} y2={s.y + cap}/>
                      </g>
                    );
                  }
                  return (
                    <g key={`sp-${idx}`} stroke={col} strokeWidth={sw}>
                      <line x1={s.x} y1={s.y} x2={s.x} y2={s.y + s.h}/>
                      <line x1={s.x - cap} y1={s.y} x2={s.x + cap} y2={s.y}/>
                      <line x1={s.x - cap} y1={s.y + s.h} x2={s.x + cap} y2={s.y + s.h}/>
                    </g>
                  );
                })}
              </svg>
            ) : null}

            {/* Other people's cursors. They go inside the layer that
                moves with the canvas, so if someone points at a node, their
                arrow points at THAT node even if each person has the canvas somewhere
                else or at another zoom. Only those looking at this
                same board are shown. */}
            {Object.keys(cursoresAjenos).map(uid => {
              const c = cursoresAjenos[uid];
              if (!c || c.lienzo !== currentId) return null;
              const color = colorDe(uid);
              return (
                <div
                  key={uid}
                  className="odi-cursor"
                  // The pointer is always drawn at the same size: the canvas zoom is
                  // undone so it doesn't end up as a giant arrow when zooming out
                  // or a dot when zooming in.
                  style={{ left: c.x, top: c.y, transform: `scale(${1 / scale})` }}
                >
                  <svg width="20" height="22" viewBox="0 0 20 22" style={{ display: 'block' }}>
                    <path d="M2 1 L2 17 L6.5 13 L9.5 20 L12.5 18.7 L9.6 12 L15.5 12 Z"
                          fill={color} stroke="#fff" strokeWidth="1.4" strokeLinejoin="round"/>
                  </svg>
                  <span className="odi-cursor-nombre" style={{ background: color }}>{nombreDe(uid)}</span>
                </div>
              );
            })}

            {/* Connector toolbar moved to left sidebar (rendered above) */}
          </div>
        </div>

        {/* Freehand drawing layer: it sits outside .canvas-surface so it can veil
            the whole canvas, and repeats the same transform so the
            strokes stay pinned on top of the nodes. */}
        {drawingId && drawSession && (
          <window.DrawOverlay
            strokes={drawSession.strokes}
            tool={drawTool}
            color={drawColor}
            width={drawWidth}
            pressureMode={drawPressureMode}
            estabilizador={drawEstabilizador}
            scale={scale}
            pan={pan}
            bounds={bounds}
            theme={theme}
            selectedStrokeId={selectedStrokeId}
            onCommitStroke={commitStroke}
            onEraseStroke={eraseStroke}
            onEraseArea={eraseArea}
            onMoveStroke={moveStroke}
            onSelectStroke={setSelectedStrokeId}
          />
        )}

        {/* Mini-search */}
        <div
          className={'mini-search ' + (buscadorAbierto ? 'abierta' : 'plegada')}
          ref={buscadorRef}
          onMouseDown={(e)=>e.stopPropagation()}
        >
          {/* The magnifier is a real button, not decoration: on mobile it's the
              only thing visible when collapsed, and it's what opens and
              closes it. On desktop it collapses nothing, so it doesn't matter. */}
          <button
            className="mini-search-lupa"
            onClick={() => { setBuscadorAbierto(v => !v); if (buscadorAbierto) setSearch(''); }}
            title={window.t('Buscar en este lienzo', 'Search this canvas')}
          >
            <span className="material-symbols-rounded" style={{color:'var(--ink-3)', fontSize: 17}}>search</span>
          </button>
          <input ref={buscadorInputRef} placeholder={window.TRANSLATIONS[lang].search_canvas} value={search} onChange={(e)=>setSearch(e.target.value)}/>
          {/* Gateway to the global search. On mobile there's no Ctrl+K, so this
              button is the only access; on desktop it reminds you of the shortcut. */}
          <button
            className="mini-search-global"
            onClick={() => onSearchClick && onSearchClick()}
            title={window.t('Buscar en todos los proyectos (Ctrl+K)', 'Search every project (Ctrl+K)')}
          >
            <span className="material-symbols-rounded" style={{ fontSize: 16 }}>travel_explore</span>
            <span className="mini-search-kbd">{window.odiTecla ? window.odiTecla('Ctrl') : 'Ctrl'} K</span>
          </button>
          {/* Filter by label (src/Etiquetas.jsx). */}
          {window.MenuFiltroEtiquetas && (
            <>
              {/* With a name and not just an icon: nobody found the previous
                  one. With a filter on, you can see which one and remove it with the X. */}
              <button
                className={'mini-search-etiquetas' + (filtroEtiquetas.length ? ' activa' : '') + (menuEtiquetas ? ' abierta' : '')}
                onClick={() => setMenuEtiquetas(v => !v)}
                title={window.t('Ver juntos los nodos que comparten una etiqueta', 'See together the nodes that share a tag')}
              >
                <span className="material-symbols-rounded" style={{ fontSize: 16 }}>label</span>
                <span className="mini-search-etiqueta">{!filtroEtiquetas.length ? window.t('Etiquetas', 'Tags')
                  : filtroEtiquetas.length === 1 ? filtroEtiquetas[0] : window.t(`${filtroEtiquetas.length} etiquetas`, `${filtroEtiquetas.length} tags`)}</span>
              </button>
              {filtroEtiquetas.length > 0 && (
                <button className="mini-search-etiqueta-quita" onClick={() => setFiltroEtiquetas([])}
                  title={window.t('Quitar el filtro', 'Clear the filter')}>
                  <span className="material-symbols-rounded" style={{ fontSize: 14 }}>close</span>
                </button>
              )}
            </>
          )}
          {menuEtiquetas && window.MenuFiltroEtiquetas && (
            <window.MenuFiltroEtiquetas lista={etiquetasProyecto} actual={currentId} activas={filtroEtiquetas}
              onAlterna={alternaFiltro}
              onLimpia={() => setFiltroEtiquetas([])}
              onIr={(cid) => { setMenuEtiquetas(false); irAFavorito(cid); }}
              onClose={() => setMenuEtiquetas(false)}/>
          )}
          {search && (
            <button onClick={()=>setSearch('')}>
              <span className="material-symbols-rounded" style={{fontSize: 15, color:'var(--ink-3)'}}>close</span>
            </button>
          )}
        </div>

        {/* With several selected the side bar doesn't appear (it belongs to one node): this
            little bar above the selection groups and locks. */}
        {!soloVer && selectedIds.length > 1 && !drawingId && (() => {
          const sel = current.items.filter(it => selectedIds.includes(it.id));
          if (sel.length < 2) return null;
          const tam = (it) => ({ w: it.w !== undefined ? it.w : defaultDims(it.type).w, h: it.h !== undefined ? it.h : defaultDims(it.type).h });
          const x0 = Math.min(...sel.map(it => it.x)), y0 = Math.min(...sel.map(it => it.y));
          const x1 = Math.max(...sel.map(it => it.x + tam(it).w));
          const grupos = new Set(sel.map(it => it.grupo).filter(Boolean));
          const unGrupo = grupos.size === 1 && sel.every(it => it.grupo);
          const todosBloqueados = sel.every(it => it.bloqueado);
          const cx = ((x0 + x1) / 2) * scale + pan.x;
          const arriba = y0 * scale + pan.y - 56;
          return (
            <div className="seleccion-barra" style={{ left: cx, top: Math.max(60, arriba) }} onMouseDown={(e) => e.stopPropagation()}>
              <span className="seleccion-cuenta">{window.t(`${sel.length} nodos`, `${sel.length} nodes`)}</span>
              <button onClick={unGrupo ? desagrupaSeleccion : agrupaSeleccion}
                title={unGrupo ? window.t('Desagrupar (Ctrl+Shift+G)', 'Ungroup (Ctrl+Shift+G)') : window.t('Agrupar: se mueven, se copian y se borran juntos (Ctrl+G)', 'Group: they move, copy and delete together (Ctrl+G)')}>
                <span className="material-symbols-rounded">{unGrupo ? 'link_off' : 'link'}</span>
                <span>{unGrupo ? window.t('Desagrupar', 'Ungroup') : window.t('Agrupar', 'Group')}</span>
              </button>
              <button onClick={alternaBloqueo} className={todosBloqueados ? 'activo' : ''}
                title={todosBloqueados ? window.t('Quitar el candado (Ctrl+Shift+L)', 'Unlock (Ctrl+Shift+L)') : window.t('Bloquear: no se mueven, no se estiran ni se borran (Ctrl+Shift+L)', 'Lock: they cannot be moved, resized or deleted (Ctrl+Shift+L)')}>
                <span className="material-symbols-rounded">{todosBloqueados ? 'lock' : 'lock_open'}</span>
                <span>{todosBloqueados ? window.t('Bloqueados', 'Locked') : window.t('Bloquear', 'Lock')}</span>
              </button>
              <button className="poner-padre" onClick={() => empiezaAElegir({ modo: 'padre', hijas: sel.map(it => it.id) })}
                title={window.t('Ponerlas todas como hijas de otra tarjeta: pulsa después cuál', 'Make them all children of another card: then press which one')}>
                <span className="material-symbols-rounded">account_tree</span>
                <span>{window.t('Poner padre…', 'Set parent…')}</span>
              </button>
            </div>
          );
        })()}

        {/* Below the chosen card: its other places, its parent, its children. */}
        {!soloVer && !drawingId && !eligiendo && !editing && !contextMenu && selectedIds.length <= 1 && (() => {
          const id = selected || selectedIds[0];
          const it = id && buscaNodo(id);
          const r = it && !it._dragging && window.getNodeRect(id, current.items);
          if (!r) return null;
          const { info, acciones } = relaciones(id);
          const el = surfaceRef.current;
          const alto = el ? el.clientHeight : window.innerHeight, ancho = el ? el.clientWidth : window.innerWidth;
          const movil = window.odiIsMobile && window.odiIsMobile();
          // Under a narrow card it goes lower, so as not to cover the rotate handle.
          const arriba = (r.y + r.h) * scale + pan.y + (r.w * scale > 400 ? 16 : 60);
          // Out of view with its card; at the edges, it stays reachable.
          if (arriba < 60 || r.y * scale + pan.y > alto) return null;
          return <window.RelacionesBarra info={info} acciones={acciones} estilo={{
            left: Math.max(movil ? 120 : 230, Math.min(ancho - 130, (r.x + r.w / 2) * scale + pan.x)),
            top: Math.min(alto - (movil ? 200 : 100), arriba),
          }}/>;
        })()}

        {eligiendo && (() => {
          const cuantas = eligiendo.modo === 'hijas' ? window.OdiTarjetas.hijasDe(current.items, eligiendo.de).length : 0;
          return (
            <div className="place-hint eligiendo-aviso" onMouseDown={(e) => e.stopPropagation()}>
              <span className="material-symbols-rounded" style={{fontSize:15}}>ads_click</span>
              {eligiendo.modo === 'llevar'
                ? window.t('Entra en el tablero que quieras y pulsa dónde ponerla', 'Open the board you want and press where to put it')
                : eligiendo.modo === 'hijas'
                ? window.t(`Pulsa las tarjetas que son sus hijas (${cuantas})`, `Press the cards that are its children (${cuantas})`)
                : window.t('Pulsa la tarjeta que va a ser el padre', 'Press the card that will be the parent')}
              {eligiendo.modo === 'llevar' && (
                <button className="esc como-boton poner-aqui" onClick={() => {
                  const r = surfaceRef.current.getBoundingClientRect();
                  ponLaQueLlevo(screenToCanvas(r.left + r.width / 2, r.top + r.height / 2));
                }}>{window.t('Ponerla aquí', 'Put it here')}</button>
              )}
              <button className="esc como-boton" onClick={() => setEligiendo(null)}>
                {eligiendo.modo === 'hijas' ? window.t('Listo', 'Done') : window.t('Cancelar', 'Cancel')}
              </button>
            </div>
          );
        })()}

        {/* The pin (always on top and borderless), on the search line
            and at the far right: top left, next to the avatar,
            wasn't liked. Desktop only. */}
        {window.electronAPI && window.electronAPI.ventana && window.BotonFijar && (
          <div className="fijar-lienzo" onMouseDown={(e) => e.stopPropagation()}>
            <window.BotonFijar/>
          </div>
        )}

        {/* Place hint
            With a finger it said "simple click" and offered an `esc` key — on a
            phone there's neither, so the sign explained
            the gesture in a language that device doesn't speak and on top of that left an
            exit in view that couldn't be used. Same sign, worded
            appropriately, and the key becomes a real button. */}
        {activeTool && (() => {
          const dedo = !!(window.odiIsTouch && window.odiIsTouch());
          return (
            <div className="place-hint">
              <span className="material-symbols-rounded" style={{fontSize:15}}>
                {activeTool === 'line' ? 'arrow_outward' : 'ads_click'}
              </span>
              {activeTool === 'line'
                ? (window.t('Arrastra de un nodo a otro', 'Drag from one node to another'))
                : dedo
                  ? (window.t('Arrastra para darle tamaño · un toque para el normal', 'Drag to size · one tap for the normal size'))
                  : (window.t('Arrastra para dibujar · clic simple para tamaño por defecto', 'Drag to size · single click for default'))
              }
              {dedo ? (
                <button
                  className="esc como-boton"
                  onClick={() => { setActiveTool(null); window.playAudioTone && window.playAudioTone('click'); }}
                >
                  {window.t('Cancelar', 'Cancel')}
                </button>
              ) : (
                <span className="esc">esc</span>
              )}
            </div>
          );
        })()}

        {/* Status pills */}
        <div className="status-bar">
          {/* The Online/Offline pill moved to the top bar,
              next to the volume: it wasn't background information like "Saved" or the
              node count, but the button that opens sharing and the live
              sessions. At the very bottom nobody looked at it. */}
          {soloVer
            ? <div className="status-pill"><span className="material-symbols-rounded" style={{fontSize:14}}>visibility</span> {window.t('Solo lectura', 'Read only')}</div>
            : <div className="status-pill"><div className="dot-live"/> {window.t('Guardado', 'Saved')}</div>}
          {/* Connections view, next to the node counter: it's information
              about the canvas, so it lives with the rest of the information. */}
          <button
            className="odi-graph-btn"
            onClick={() => { onGraphClick && onGraphClick(); window.playAudioTone && window.playAudioTone('click'); }}
            title={window.t('Ver cómo se conectan los nodos', 'See how the nodes connect')}
          >
            <span className="material-symbols-rounded">hub</span>
            <span>{window.t('Conexiones', 'Connections')}</span>
          </button>
          <div className="status-pill">
            <span className="material-symbols-rounded" style={{fontSize:14}}>category</span>
            {current.items.length} {(() => {
              // «1 nodos» no: one in the singular. And Russian has a form for 2–4.
              const T = window.TRANSLATIONS[lang] || window.TRANSLATIONS.en, n = current.items.length;
              if (n === 1) return T.items_count_one || T.items_count;
              if (lang === 'ru' && n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14)) return 'узла';
              return T.items_count;
            })()}
          </div>
          {stack.length > 1 && (
            <div className="status-pill accent">
              <span className="material-symbols-rounded" style={{fontSize:14}}>layers</span>
              {window.t(`Nivel ${stack.length}`, `Level ${stack.length}`)}
            </div>
          )}
        </div>

        {/* The templates: bottom right, where users asked for them, to the
            left of the camera (or in its place, on the web, which doesn't have it). */}
        {window.OdiPlantillas && !drawingId && !soloVer && (
          <div className="plantillas-esquina" style={{ right: (window.electronAPI && window.electronAPI.capturarLienzo) ? 250 : 205 }}
            onMouseDown={(e) => e.stopPropagation()}>
            {plantillasAbiertas && (
              <div className="plantillas-panel">
                <div className="plantillas-tit">{window.t('Empezar con una plantilla', 'Start from a template')}</div>
                {window.OdiPlantillas.PLANTILLAS.map(pl => (
                  <button key={pl.id} className="plantilla" onClick={() => { ponPlantilla(pl.id); setPlantillasAbiertas(false); }}>
                    <span className="material-symbols-rounded plantilla-icono">{pl.icono}</span>
                    <span className="plantilla-textos">
                      <b>{window.t(pl.nombre.es, pl.nombre.en)}</b>
                      <small>{window.t(pl.descripcion.es, pl.descripcion.en)}</small>
                    </span>
                  </button>
                ))}
              </div>
            )}
            <button
              className={`icon-btn lift plantillas-boton ${plantillasAbiertas ? 'abierto' : ''}`}
              onClick={() => { setPlantillasAbiertas(v => !v); window.playAudioTone && window.playAudioTone('click'); }}
              title={window.t('Plantillas de tablero', 'Board templates')}
            >
              <span className="material-symbols-rounded">dashboard_customize</span>
              <span>{window.t('Plantillas', 'Templates')}</span>
            </button>
          </div>
        )}

        {/* Zoom controls */}
        <div className="zoom-ctrls">
          <button title={window.t('Alejar', 'Zoom out')} onClick={()=>setScale(s => Math.max(0.2, s - 0.1))}>
            <span className="material-symbols-rounded" style={{fontSize:15}}>remove</span>
          </button>
          <button
            className="zoom-level"
            title={(window.odiIsMobile && window.odiIsMobile()) ? window.t('Ver todo el lienzo', 'Show the whole canvas') : window.t('Volver al 100 %', 'Back to 100 %')}
            onClick={()=>{
              // On the phone, frame everything there is (like Freeform's "fit to
              // content"): pinching out to look for a lost
              // node is the most tedious part of a big canvas on mobile.
              // On desktop, back to 100% as always.
              if (!(window.odiIsMobile && window.odiIsMobile())) { setScale(1); setPan({x:40, y:20}); return; }
              const its = (current && current.items) || [];
              const r = surfaceRef.current ? surfaceRef.current.getBoundingClientRect() : { width: window.innerWidth, height: window.innerHeight };
              if (!its.length) { setScale(1); setPan({x:40, y:20}); return; }
              const x0 = Math.min(...its.map(i => i.x)), y0 = Math.min(...its.map(i => i.y));
              const x1 = Math.max(...its.map(i => i.x + (i.w || 0))), y1 = Math.max(...its.map(i => i.y + (i.h || 0)));
              // What's at the bottom (the bar and the zoom row) covers about 150 px.
              const libreAlto = Math.max(120, r.height - 150);
              const s = Math.max(0.2, Math.min(1.25, Math.min((r.width - 48) / Math.max(1, x1 - x0), (libreAlto - 48) / Math.max(1, y1 - y0))));
              setScale(s);
              setPan({ x: Math.round(r.width / 2 - ((x0 + x1) / 2) * s), y: Math.round(libreAlto / 2 - ((y0 + y1) / 2) * s) });
            }}
          >
            {Math.round(scale * 100)}%
          </button>
          <button title={window.t('Acercar', 'Zoom in')} onClick={()=>setScale(s => Math.min(2.5, s + 0.1))}>
            <span className="material-symbols-rounded" style={{fontSize:15}}>add</span>
          </button>
        </div>

        {/* The file field of «Importar Markdown…» (hidden). */}
        <input
          ref={importaMdRef}
          type="file"
          className="importa-md-input"
          accept=".md,.markdown,.txt,text/markdown,text/plain"
          multiple
          style={{ display: 'none' }}
          onChange={(e) => { importaMarkdown(e.target.files); e.target.value = ''; }}
        />

        {/* The minimap, above the zoom (src/Minimapa.jsx). Hidden while
            drawing: the drawing controls go down there. */}
        {window.Minimapa && !drawingId && (
          <window.Minimapa
            items={current.items}
            pan={pan}
            scale={scale}
            medida={() => surfaceRef.current ? surfaceRef.current.getBoundingClientRect() : null}
            onPan={setPan}
          />
        )}

        {/* The canvas snapshot. Standalone and not inside the zoom group: there
            it ended up crammed between the minus and the plus, and an action that saves
            a file isn't the same kind as adjusting magnification. */}
        {window.electronAPI && window.electronAPI.capturarLienzo && (
          <button
            className="icon-btn lift canvas-shot"
            title={window.t('Guardar una foto de este lienzo', 'Save a picture of this canvas')}
            onClick={capturaLienzo}
          >
            <span className="material-symbols-rounded" style={{fontSize:17}}>photo_camera</span>
          </button>
        )}

        {/* The flash. It lights up right before shooting and goes off before
            the camera looks, so it doesn't show up in the photo. */}
        {fogonazo && <div className="canvas-fogonazo" />}

        {/* Background Color Selector */}
        <div className="canvas-bg-selector" style={{ position: 'absolute', bottom: '16px', right: '160px', zIndex: 40 }}>
          <button 
            className="icon-btn lift" 
            style={{ 
              width: '32px', 
              height: '32px', 
              borderRadius: '2px', 
              display: 'flex', 
              alignItems: 'center', 
              justifyContent: 'center',
              cursor: 'pointer'
            }}
            onClick={() => setShowBgSelector(!showBgSelector)}
            title={window.t('Color de fondo del lienzo', 'Canvas background color')}
          >
            <span className="material-symbols-rounded" style={{ fontSize: '18px' }}>texture</span>
          </button>
          {showBgSelector && (
            <div 
              className="ctx-popout" 
              style={{ 
                position: 'absolute', 
                bottom: '40px', 
                right: '0', 
                top: 'auto',
                left: 'auto',
                width: 'auto',
                padding: '10px', 
                display: 'flex', 
                flexDirection: 'column', 
                gap: '8px', 
                minWidth: '130px',
                borderRadius: '4px',
                boxShadow: 'var(--pop-md)'
              }}
              onMouseDown={(e)=>e.stopPropagation()}
            >
              <div style={{ fontSize: '11px', fontWeight: '700', color: 'var(--text-soft, #595459)', marginBottom: '2px' }}>
                {window.t('Fondo del Lienzo', 'Canvas Background')}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px' }}>
                {['default', 'gray', 'sand', 'mint', 'sky', 'pink'].map(bgOpt => {
                  const colorsMap = {
                    default: { light: '#FAF8F6', dark: '#2A282A', label: window.t('Por defecto', 'Default') },
                    gray: { light: '#ECEAE6', dark: '#1E1C1E', label: window.t('Gris', 'Gray') },
                    sand: { light: '#F4EFE6', dark: '#38322B', label: window.t('Arena', 'Sand') },
                    mint: { light: '#EAF2EB', dark: '#25332A', label: window.t('Menta', 'Mint') },
                    sky: { light: '#E6F0FA', dark: '#232F3D', label: window.t('Celeste', 'Sky') },
                    pink: { light: '#FAEBEF', dark: '#3A232F', label: window.t('Rosa', 'Pink') }
                  };
                  const colorHex = theme === 'dark' ? colorsMap[bgOpt].dark : colorsMap[bgOpt].light;
                  const active = (current.bgColor || 'default') === bgOpt;
                  return (
                    <button
                      key={bgOpt}
                      style={{
                        width: '28px',
                        height: '28px',
                        borderRadius: '50%',
                        background: colorHex,
                        border: active ? '2.5px solid var(--wine, #7B2D26)' : '1px solid var(--line-soft, #E5E1DD)',
                        cursor: 'pointer',
                        boxShadow: active ? '0 0 4px rgba(0,0,0,0.2)' : 'none',
                        transition: 'transform 100ms'
                      }}
                      onClick={() => {
                        setCanvases(prev => ({
                          ...prev,
                          [currentId]: {
                            ...prev[currentId],
                            bgColor: bgOpt
                          }
                        }));
                      }}
                      title={colorsMap[bgOpt].label}
                    />
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Context menu */}
        {/* Right-click on empty canvas → quick-create menu */}
        {contextMenu && contextMenu.canvas && (
          <div ref={ctxMenuRef} className="context-menu context-menu-create" style={{ left: contextMenu.x, top: contextMenu.y }} onMouseDown={(e)=>e.stopPropagation()}>
            <button disabled={historyIdx <= 0} onClick={()=>{ undo(); setContextMenu(null); }}>
              <span className="material-symbols-rounded">undo</span>
              {window.t('Deshacer', 'Undo')} <span style={{marginLeft:'auto', fontFamily:'var(--font-mono)', fontSize:10, color:'var(--ink-3)'}}>⌘Z</span>
            </button>
            <button onClick={()=>{ selectAllItems(); setContextMenu(null); }}>
              <span className="material-symbols-rounded">select_all</span>
              {window.t('Seleccionar todo', 'Select all')} <span style={{marginLeft:'auto', fontFamily:'var(--font-mono)', fontSize:10, color:'var(--ink-3)'}}>⌘A</span>
            </button>
            {!soloVer && copiadasRepetibles().length > 0 && (
              <button className="ctx-pega-misma" onClick={()=>{ pegaComoLaMisma({ x: contextMenu.cx, y: contextMenu.cy }); setContextMenu(null); }}>
                <span className="material-symbols-rounded">filter_none</span>
                {window.t('Pegar como la misma tarjeta', 'Paste as the same card')} <span style={{marginLeft:'auto', fontFamily:'var(--font-mono)', fontSize:10, color:'var(--ink-3)'}}>⇧⌘V</span>
              </button>
            )}
            {window.OdiMarkdown && !soloVer && (
              <>
                <div className="ctx-sep"/>
                {window.OdiExporta && (
                  <>
                    <button className="ctx-exporta-png" onClick={()=>{ setContextMenu(null); exportaTablero('png'); }}>
                      <span className="material-symbols-rounded">image</span>
                      {window.t('Exportar tablero como imagen (PNG)', 'Export board as image (PNG)')}
                    </button>
                    <button className="ctx-exporta-pdf" onClick={()=>{ setContextMenu(null); exportaTablero('pdf'); }}>
                      <span className="material-symbols-rounded">picture_as_pdf</span>
                      {window.t('Exportar tablero como PDF', 'Export board as PDF')}
                    </button>
                    {window.ModalExportaProyecto && (
                      <button className="ctx-exporta-varios" onClick={()=>{ setContextMenu(null); setExportaVarios(true); }}>
                        <span className="material-symbols-rounded">picture_as_pdf</span>
                        {window.t('Exportar varios tableros en un PDF…', 'Export several boards as one PDF…')}
                      </button>
                    )}
                  </>
                )}
                <button className="ctx-md-exporta" onClick={()=>{ exportaMarkdown(); setContextMenu(null); }}>
                  <span className="material-symbols-rounded">download</span>
                  {window.t('Exportar a Markdown', 'Export to Markdown')}
                </button>
                <button className="ctx-md-importa" onClick={()=>{ importaMdEnRef.current = { x: contextMenu.cx, y: contextMenu.cy }; setContextMenu(null); importaMdRef.current && importaMdRef.current.click(); }}>
                  <span className="material-symbols-rounded">upload_file</span>
                  {window.t('Importar Markdown…', 'Import Markdown…')}
                </button>
              </>
            )}
             <div class="ctx-sep"/>
            {(window.TOOLS || []).map(tool => (
              <button key={tool.id} onClick={()=>{ createNodeAt(tool.id, contextMenu.cx, contextMenu.cy); setContextMenu(null); }}>
                <span className="material-symbols-rounded">{tool.icon}</span>
                {window.TRANSLATIONS[lang][tool.label] || tool.id}
              </button>
            ))}
            <div className="ctx-sep"/>
            <div style={{ padding: '6px 12px', fontSize: '11px', fontWeight: '700', color: 'var(--text-soft, #595459)' }}>
              {window.t('Cambiar fondo del lienzo', 'Change canvas background')}
            </div>
            <div style={{ display: 'flex', gap: '6px', padding: '4px 12px 10px 12px', justifyContent: 'space-between', width: '100%', boxSizing: 'border-box' }} onMouseDown={(e)=>e.stopPropagation()}>
              {['default', 'gray', 'sand', 'mint', 'sky', 'pink'].map(bgOpt => {
                const colorsMap = {
                  default: { light: '#FAF8F6', dark: '#2A282A', label: window.t('Por defecto', 'Default') },
                  gray: { light: '#ECEAE6', dark: '#1E1C1E', label: window.t('Gris', 'Gray') },
                  sand: { light: '#F4EFE6', dark: '#38322B', label: window.t('Arena', 'Sand') },
                  mint: { light: '#EAF2EB', dark: '#25332A', label: window.t('Menta', 'Mint') },
                  sky: { light: '#E6F0FA', dark: '#232F3D', label: window.t('Celeste', 'Sky') },
                  pink: { light: '#FAEBEF', dark: '#3A232F', label: window.t('Rosa', 'Pink') }
                };
                const colorHex = theme === 'dark' ? colorsMap[bgOpt].dark : colorsMap[bgOpt].light;
                const active = (current.bgColor || 'default') === bgOpt;
                return (
                  <button
                    key={bgOpt}
                    style={{
                      display: 'block',
                      width: '20px',
                      height: '20px',
                      minWidth: '20px',
                      padding: 0,
                      borderRadius: '50%',
                      background: colorHex,
                      border: active ? '2.5px solid var(--wine, #7B2D26)' : '1px solid var(--line-soft, #E5E1DD)',
                      cursor: 'pointer',
                      boxShadow: active ? '0 0 4px rgba(0,0,0,0.2)' : 'none',
                      transition: 'transform 100ms',
                      margin: 0
                    }}
                    onClick={() => {
                      setCanvases(prev => ({
                        ...prev,
                        [currentId]: {
                          ...prev[currentId],
                          bgColor: bgOpt
                        }
                      }));
                      setContextMenu(null);
                    }}
                    title={colorsMap[bgOpt].label}
                  />
                );
              })}
            </div>
          </div>
        )}

        {contextMenu && !contextMenu.canvas && (() => {
          const it = current.items.find(i => i.id === contextMenu.itemId);
          if (!it) return null;
          return (
            <div ref={ctxMenuRef} className="context-menu" style={{ left: contextMenu.x, top: contextMenu.y }} onMouseDown={(e)=>e.stopPropagation()}>
              {['note','todo','link','column','comment','board'].includes(it.type) && (
                <button onClick={()=>{ setEditing(it.id); setContextMenu(null); }}>
                  <span className="material-symbols-rounded">edit</span>
                  {window.t('Editar', 'Edit')}
                </button>
              )}
              {it.type === 'image' && (
                <button onClick={()=>{ setCroppingId(it.id); setContextMenu(null); }}>
                  <span className="material-symbols-rounded">crop</span>
                  {window.t('Recortar imagen', 'Crop Image')}
                </button>
              )}
              {it.type === 'image' && it.src && window.odiCopiaImagen && (
                <button onClick={()=>{ window.odiCopiaImagen(it); setContextMenu(null); }}>
                  <span className="material-symbols-rounded">content_paste</span>
                  {window.t('Copiar imagen para otra app', 'Copy image for another app')}
                </button>
              )}
              {it.type === 'doc' && (
                <button onClick={()=>{ setDocOpen({ id: it.id }); setContextMenu(null); }}>
                  <span className="material-symbols-rounded">edit_note</span>
                  {window.t('Abrir documento', 'Open document')}
                </button>
              )}
              {it.type === 'board' && (
                <button onClick={()=>{ openBoard(it.canvasId, it.id); setContextMenu(null); }}>
                  <span className="material-symbols-rounded">open_in_full</span>
                  {window.t('Abrir tablero', 'Open board')}
                </button>
              )}
              {/* Open the board in another panel of the split screen. */}
              {it.type === 'board' && it.canvasId && canvases[it.canvasId] && !soloVer && window.PanelVista && !(window.odiIsMobile && window.odiIsMobile()) && (() => {
                const camino = [...stack, it.canvasId];
                if (!division) return (
                  <button onClick={()=>{ abreEnPanel(camino); setContextMenu(null); }}>
                    <span className="material-symbols-rounded">view_column</span>
                    {window.t('Abrir al lado', 'Open side by side')}
                  </button>
                );
                return (
                  <>
                    {division.paneles.map((_, i) => i === division.activo ? null : (
                      <button key={'en-' + i} onClick={()=>{ abreEnPanel(camino, i); setContextMenu(null); }}>
                        <span className="material-symbols-rounded">view_column</span>
                        {window.t(`Abrir en el panel ${i + 1}`, `Open in pane ${i + 1}`)}
                      </button>
                    ))}
                    {division.paneles.length < 4 && (
                      <button onClick={()=>{ abreEnPanel(camino, 'nuevo'); setContextMenu(null); }}>
                        <span className="material-symbols-rounded">grid_view</span>
                        {window.t('Abrir en un panel nuevo', 'Open in a new pane')}
                      </button>
                    )}
                  </>
                );
              })()}
              {it.type === 'board' && it.canvasId && canvases[it.canvasId] && !soloVer && (
                <button onClick={()=>{ cambiaFavorito(it.canvasId); setContextMenu(null); }}>
                  <span className="material-symbols-rounded" style={esFavorito(it.canvasId) ? { fontVariationSettings: "'FILL' 1" } : undefined}>star</span>
                  {esFavorito(it.canvasId) ? window.t('Quitar de favoritos', 'Remove from favourites') : window.t('Añadir a favoritos', 'Add to favourites')}
                </button>
              )}
              {/* The folder where the file is (image, audio, video, file,
                  gallery): same as the button in the node's bar. */}
              {window.odiPuedeAbrirUbicacion && window.odiPuedeAbrirUbicacion(it) && (
                <button onClick={()=>{ window.odiAbreUbicacion(it); setContextMenu(null); }}>
                  <span className="material-symbols-rounded">folder_open</span>
                  {window.t('Abrir la carpeta del archivo', 'Open the file\'s folder')}
                </button>
              )}
              {window.PanelEtiquetas && !soloVer && (
                <button onClick={()=>{ abreEtiquetas(it.id); setContextMenu(null); }}>
                  <span className="material-symbols-rounded">label</span>
                  {window.t('Etiquetas…', 'Tags…')}
                </button>
              )}
              {!soloVer && window.OdiTarjetas.puedeRepetirse(it) && (
                <button className="ctx-repite" onClick={()=>{ repiteTarjeta(it.id); setContextMenu(null); }}>
                  <span className="material-symbols-rounded">filter_none</span>
                  {window.t('Repetir la misma tarjeta', 'Repeat the same card')}
                </button>
              )}
              {!soloVer && (
                <button className="ctx-relaciones" onClick={()=>{ abreRelaciones(it.id); setContextMenu(null); }}>
                  <span className="material-symbols-rounded">account_tree</span>
                  {window.t('Padre e hijas…', 'Parent and children…')}
                </button>
              )}
              <button onClick={()=>{ duplicateItem(it.id); setContextMenu(null); }}>
                <span className="material-symbols-rounded">content_copy</span>
                {window.t('Duplicar', 'Duplicate')} <span style={{marginLeft:'auto', fontFamily:'var(--font-mono)', fontSize:10, color:'var(--ink-3)'}}>⌘D</span>
              </button>
              <div className="ctx-sep"/>
              <button className="danger" onClick={()=>{ deleteItem(it.id); }}>
                <span className="material-symbols-rounded">delete</span>
                {window.t('Eliminar', 'Delete')} <span style={{marginLeft:'auto', fontFamily:'var(--font-mono)', fontSize:10, color:'var(--ink-3)'}}>⌫</span>
              </button>
            </div>
          );
        })()}
      </div>
      {division && window.PanelVista && division.paneles.map((camino, i) => i === division.activo ? null : (
        <window.PanelVista
          key={'panel-' + i}
          numero={i}
          canvases={canvases}
          trail={camino}
          lang={lang}
          theme={theme}
          onActivar={(c, cam) => activaPanel(i, c, cam)}
          camaraInicial={division.camaras ? division.camaras[i] : null}
          onTrail={(c) => caminoDePanel(i, c)}
          onCerrar={() => cierraPanel(i)}
        />
      ))}
      {/* The header of the panel being edited: the same as the others', with
          its "back" to go up one level ONLY in this panel. It goes on top of the
          canvas, in its same grid cell (not inside: so it doesn't move). */}
      {division && (
        <div className="panel-vista-cabeza panel-activo-cabeza" style={{ gridArea: window.ZONAS_DIVISION[division.activo] }}>
          {stack.length > 1 && (
            <button className="panel-vista-btn" onClick={() => goBackTo(stack.length - 2)} title={window.t('Volver al nivel anterior', 'Back one level')}>
              <span className="material-symbols-rounded">arrow_back</span>
            </button>
          )}
          <span className="panel-vista-titulo" title={crumbs.slice(1).map(c => c.label).join('  ›  ')}>{(crumbs[crumbs.length - 1] || {}).label}</span>
          <span className="panel-activo-marca">
            <span className="material-symbols-rounded">edit</span>
            <span>{window.t('Editando', 'Editing')}</span>
          </span>
          <button className="panel-vista-btn" onClick={() => cierraPanel(division.activo)} title={window.t('Cerrar este panel', 'Close this pane')}>
            <span className="material-symbols-rounded">close</span>
          </button>
        </div>
      )}
      </div>

      {exportaVarios && window.ModalExportaProyecto && (
        <window.ModalExportaProyecto projectId={projectId} canvases={canvases} lang={lang} theme={theme}
          nombreProyecto={(crumbs[1] || {}).label} onClose={() => setExportaVarios(false)}/>
      )}

      {/* Doc fullscreen modal */}
      {docItem && (
        <window.DocModal
          docItem={docItem}
          lang={lang}
          onClose={()=>setDocOpen(null)}
          onUpdate={docUpdater}
        />
      )}

      {/* File viewer modal (read-only, paginated) */}
      {fileOpen && (() => {
        const fileItem = current.items.find(i => i.id === fileOpen.id);
        if (!fileItem) return null;
        return <window.FileViewerModal fileItem={fileItem} lang={lang} onClose={()=>setFileOpen(null)} onUpdate={soloVer ? null : (patch) => updateItem(fileItem.id, patch)}/>;
      })()}

      {/* Alignment Guides */}
      {/* Dragged Task Ghost */}
      {draggedTask && (
        <div
          className="todo-drag-ghost"
          style={{
            position: 'fixed',
            left: draggedTask.x + 12,
            top: draggedTask.y + 12,
            pointerEvents: 'none',
            zIndex: 99999,
            background: 'var(--paper)',
            border: '1.5px solid var(--wine)',
            borderRadius: '3px',
            padding: '8px 12px',
            boxShadow: 'var(--pop-deep)',
            fontSize: '12px',
            fontWeight: '600',
            color: 'var(--ink)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            maxWidth: '240px',
            wordBreak: 'break-all',
            opacity: 0.95
          }}
        >
          <span className="material-symbols-rounded" style={{ fontSize: '15px', color: 'var(--wine)' }}>checklist</span>
          <span>{draggedTask.text || '...'}</span>
        </div>
      )}
    </div>
  );
}

window.Canvas = Canvas;


