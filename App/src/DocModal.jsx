// =====================================================
// Odinote — DocModal (fullscreen rich text editor)
// Uses contenteditable + execCommand for B/I/U/lists.
// =====================================================

// Selector font sizes, in pixels. The same scale used by Word or
// Google Docs: short steps at reading sizes and big jumps above,
// where a point more or less is no longer noticeable.
const DOC_FONT_SIZES = [11, 12, 13, 14, 16, 18, 20, 24, 28, 32, 40, 48, 64, 80];
// Four and not fourteen. A row of fourteen similar circles forces you to
// compare, and comparing costs more than choosing; the four cover what is used
// almost always and the rest is in the free selector below, which was
// already there. They are the same four as in the rest of the application.
// With a hand-written fallback: these two constants are evaluated when the
// file loads, and it is enough for someone to move a <script> tag in index.html
// for ColorPicker.jsx to arrive later and this to blow up at startup.
const DOC_TEXT_COLORS = window.COLORES_ODINOTE || ['#1A1A1A', '#E6544F', '#90B968', '#3D5A80'];
const DOC_MARK_COLORS = (window.COLORES_ODINOTE_SUAVES || ['#FFF3A3', '#FFC7C2', '#CFEFD6', '#CDE9FF']).concat(['transparent']);
// Typefaces. Families are offered, not single fonts: if the machine lacks
// the first one, the browser falls back to the next and the text doesn't end up in
// some random font. The first option returns the document to the program's font.
const DOC_FONTS = [
  { n: 'Del programa', v: '' },
  { n: 'Georgia', v: 'Georgia, "Times New Roman", serif' },
  { n: 'Times', v: '"Times New Roman", Times, serif' },
  { n: 'Arial', v: 'Arial, Helvetica, sans-serif' },
  { n: 'Verdana', v: 'Verdana, Geneva, sans-serif' },
  { n: 'Courier', v: '"Courier New", Courier, monospace' },
];
// Line spacing, in multiples of the line height, as in Word.
const DOC_LINE_HEIGHTS = [1, 1.15, 1.5, 2, 2.5, 3];
// Blocks where changing line spacing or indentation makes sense.
const DOC_BLOCKS = 'P,H1,H2,H3,LI,BLOCKQUOTE,PRE,DIV';

// Languages offered in code blocks. "auto" lets the
// highlighter guess, and "plaintext" turns colors off —which is what is needed
// when the block holds plain text and not code: otherwise the guesser
// paints single words of prose as if they were keywords.
const DOC_LANGS = [
  { id: 'auto', n: 'Automático', en: 'Automatic' },
  { id: 'plaintext', n: 'Texto sin colores', en: 'Plain text' },
  { id: 'javascript', n: 'JavaScript' }, { id: 'typescript', n: 'TypeScript' },
  { id: 'python', n: 'Python' },         { id: 'json', n: 'JSON' },
  { id: 'css', n: 'CSS' },               { id: 'xml', n: 'HTML / XML' },
  { id: 'sql', n: 'SQL' },               { id: 'bash', n: 'Bash' },
  { id: 'c', n: 'C' },                   { id: 'cpp', n: 'C++' },
  { id: 'csharp', n: 'C#' },             { id: 'java', n: 'Java' },
  { id: 'go', n: 'Go' },                 { id: 'rust', n: 'Rust' },
  { id: 'lua', n: 'Lua' },               { id: 'php', n: 'PHP' },
  { id: 'ruby', n: 'Ruby' },             { id: 'yaml', n: 'YAML' },
];
// Only the common languages are left to it for guessing. With the 36 the
// highlighter ships, a paragraph in Spanish ended up detected as Perl and came out
// painted in meaningless colors.
const DOC_AUTO_LANGS = ['javascript', 'python', 'json', 'css', 'xml', 'sql', 'bash', 'java', 'cpp', 'csharp', 'go', 'rust', 'php', 'yaml', 'lua'];


function escapaTexto(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Below this, what is in the block doesn't look like code in that language.
// A short JavaScript function hovers around 10; a paragraph of Spanish prose
// stays between 0 and 3, and without this threshold it ended up painted in random colors.
const RELEVANCIA_MINIMA = 5;

// How a line is commented in each language.
const DOC_COMENTARIO = {
  javascript: '//', typescript: '//', java: '//', c: '//', cpp: '//', csharp: '//',
  go: '//', rust: '//', php: '//', css: '/*', scss: '//', less: '//',
  python: '#', bash: '#', shell: '#', yaml: '#', ruby: '#', makefile: '#',
  sql: '--', lua: '--', ini: ';', xml: '<!--', plaintext: '#', auto: '//',
};

// =====================================================
// CODE BLOCK
//
// A real code editor, not a piece of rich text.
//
// Before, code lived inside the same contenteditable as the rest of the
// document, and that doesn't work: the browser decides on its own what
// Enter does, swallows lone line breaks, Tab takes the focus away, and
// every time the colors have to be repainted the cursor jumps somewhere else. Each
// fix opened a new hole.
//
// Now each block is an isolated widget (`contenteditable=false`) holding the
// usual technique for this: a transparent <textarea> on top of a
// colored layer, aligned to the pixel. The browser handles the cursor, the
// selection, Enter, Tab and drag-to-select —which is
// what it does well—, and we only paint the colors behind.
//
// SAVING: the document is still saved as <pre data-lang><code>text</code>,
// as before. The widget is mounted on open and undone on save, so
// what was already written can still be read and the file doesn't bloat with the machinery.
// =====================================================

const CLASE_WIDGET = 'odi-code';

function esWidget(pre) {
  return pre && pre.classList && pre.classList.contains(CLASE_WIDGET);
}

// Colors the text and puts it in the back layer.
function pintaCapa(pre, texto) {
  const capa = pre.querySelector('.odi-code-hl > code');
  if (!capa) return;
  const idioma = pre.getAttribute('data-lang') || 'auto';
  let html = escapaTexto(texto), detectado = '';

  if (window.hljs && texto.trim()) {
    try {
      if (idioma === 'auto') {
        const r = window.hljs.highlightAuto(texto, DOC_AUTO_LANGS);
        if (r && (r.relevance || 0) >= RELEVANCIA_MINIMA) {
          html = r.value;
          detectado = r.language || '';
        }
      } else if (idioma !== 'plaintext') {
        html = window.hljs.highlight(texto, { language: idioma, ignoreIllegals: true }).value;
      }
    } catch (e) { /* if the highlighter fails, the text is shown as is */ }
  }
  pre.setAttribute('data-detectado', detectado);
  // The trailing line break gives the last line its height: without it, pressing Enter at the
  // very bottom made the cursor fall out of the box.
  capa.innerHTML = html + '\n';
}

// Fits the widget's height to the text's: the colored layer is in charge, and
// the textarea stretches on top. This way no scrollbar appears
// inside the block, which in a long document is extremely annoying.
function ajustaAlto(pre) {
  const capa = pre.querySelector('.odi-code-hl');
  const ta = pre.querySelector('.odi-code-src');
  if (!capa || !ta) return;
  ta.style.height = capa.offsetHeight + 'px';
}

function refrescaWidget(pre) {
  const ta = pre.querySelector('.odi-code-src');
  if (!ta) return;
  pintaCapa(pre, ta.value);
  ajustaAlto(pre);
}

// Builds the widget inside a <pre data-lang><code>text</code></pre>.
function montaCodigo(pre, cb) {
  if (!pre || esWidget(pre)) return;
  const texto = (pre.textContent || '').replace(/\n$/, '');
  if (!pre.getAttribute('data-lang')) pre.setAttribute('data-lang', 'auto');

  pre.classList.add(CLASE_WIDGET);
  pre.setAttribute('contenteditable', 'false');
  pre.innerHTML =
    '<div class="odi-code-head">' +
      '<span class="odi-code-lang"></span>' +
      '<span class="odi-code-tip">' +
        window.t('Tab sangra', 'Tab indents') + ' · ' +
        escapaTexto(etiquetaAtajoComentar()) + ' ' + window.t('comenta', 'comments') + ' · ' +
        window.t('Ctrl+Intro sale', 'Ctrl+Enter exits') +
      '</span>' +
    '</div>' +
    '<div class="odi-code-body">' +
      '<pre class="odi-code-hl" aria-hidden="true"><code></code></pre>' +
      '<textarea class="odi-code-src" spellcheck="false" autocapitalize="off" ' +
        'autocorrect="off" autocomplete="off"></textarea>' +
    '</div>';

  const ta = pre.querySelector('.odi-code-src');
  ta.value = texto;
  refrescaWidget(pre);
  ponEtiqueta(pre);
  enchufaTeclado(pre, ta, cb);
}

function ponEtiqueta(pre) {
  const et = pre.querySelector('.odi-code-lang');
  if (!et) return;
  const idioma = pre.getAttribute('data-lang') || 'auto';
  const det = pre.getAttribute('data-detectado') || '';
  const legible = idioma === 'auto' ? window.t('Automático', 'Automatic')
    : idioma === 'plaintext' ? window.t('Texto sin colores', 'Plain text')
    : ((DOC_LANGS.find(l => l.id === idioma) || {}).n || idioma);
  et.textContent = idioma === 'auto' && det ? 'auto · ' + det : legible;
}

// ── Code editor keyboard ──
//
// All of this is trivial in a <textarea> and was hell in a contenteditable:
// here the text is a string and the cursor is two numbers.
const PASO_TAB = '  ';

// Is this the comment key? First we look at what the user has
// configured in Settings, and if nothing, the two built-in forms.
function esAtajoComentar(e) {
  const cfg = (window.shortcuts || {}).commentCode;
  if (cfg && cfg.key) {
    const igual = (e.key || '').toLowerCase() === String(cfg.key).toLowerCase();
    if (igual && !!e.shiftKey === !!cfg.shift && !!e.altKey === !!cfg.alt) return true;
  }
  return e.key === '/' || e.key === '7' || e.code === 'Slash' || e.code === 'Digit7';
}

// The combination as it must be shown in the block's header.
function etiquetaAtajoComentar() {
  const cfg = (window.shortcuts || {}).commentCode;
  return (cfg && cfg.label) || 'Ctrl + 7';
}

function enchufaTeclado(pre, ta, cb) {
  const avisa = () => {
    pre.setAttribute('data-src', ta.value);
    pintaCapa(pre, ta.value);
    ajustaAlto(pre);
    ponEtiqueta(pre);
    cb && cb.cambio && cb.cambio();
  };
  pre.setAttribute('data-src', ta.value);

  // Replaces a piece of the text leaving the cursor where told
  const pon = (texto, desde, hasta) => {
    ta.value = texto;
    ta.selectionStart = desde;
    ta.selectionEnd = hasta === undefined ? desde : hasta;
    avisa();
  };

  // The lines the selection touches, and where each one starts and ends
  const lineasTocadas = () => {
    const t = ta.value;
    const iniLinea = t.lastIndexOf('\n', ta.selectionStart - 1) + 1;
    let finLinea = t.indexOf('\n', ta.selectionEnd);
    if (finLinea === -1) finLinea = t.length;
    return { iniLinea, finLinea, trozo: t.slice(iniLinea, finLinea) };
  };

  ta.addEventListener('input', () => { avisa(); cb && cb.escribe && cb.escribe(); });

  ta.addEventListener('focus', () => { cb && cb.foco && cb.foco(pre); });
  ta.addEventListener('blur', () => { cb && cb.desenfoca && cb.desenfoca(pre); });

  ta.addEventListener('keydown', (e) => {
    // No document or canvas shortcut must get past here
    const ctrl = e.ctrlKey || e.metaKey;
    const t = ta.value;
    const a = ta.selectionStart, b = ta.selectionEnd;

    // ── Tab key: indent / outdent ──
    if (e.key === 'Tab') {
      e.preventDefault(); e.stopPropagation();
      cb && cb.antesDeCambiar && cb.antesDeCambiar();
      const { iniLinea, finLinea, trozo } = lineasTocadas();
      if (!e.shiftKey && a === b && !trozo.includes('\n')) {
        pon(t.slice(0, a) + PASO_TAB + t.slice(a), a + PASO_TAB.length);
        return;
      }
      const lineas = trozo.split('\n');
      let corrIni = 0, corrTot = 0;
      const nuevas = lineas.map((l, i) => {
        if (e.shiftKey) {
          const quita = l.startsWith(PASO_TAB) ? PASO_TAB.length : (l.startsWith(' ') || l.startsWith('\t') ? 1 : 0);
          if (i === 0) corrIni -= quita;
          corrTot -= quita;
          return l.slice(quita);
        }
        if (i === 0) corrIni += PASO_TAB.length;
        corrTot += PASO_TAB.length;
        return PASO_TAB + l;
      });
      pon(t.slice(0, iniLinea) + nuevas.join('\n') + t.slice(finLinea),
        Math.max(iniLinea, a + corrIni), Math.max(iniLinea, b + corrTot));
      return;
    }

    // ── Comment and uncomment ──
    // Three forms are accepted on purpose: the shortcut the user set in
    // Settings, the built-in Ctrl+7 —which on a Spanish keyboard is pressed in one
    // go— and the usual Ctrl+/, for those coming from another editor. On a Spanish
    // keyboard that "/" is Shift+7, which is why it can't be the only one.
    if (ctrl && esAtajoComentar(e)) {
      e.preventDefault(); e.stopPropagation();
      cb && cb.antesDeCambiar && cb.antesDeCambiar();
      const idioma = (pre.getAttribute('data-lang') !== 'auto' && pre.getAttribute('data-lang')) ||
        pre.getAttribute('data-detectado') || 'auto';
      const marca = DOC_COMENTARIO[idioma] || '//';
      const { iniLinea, finLinea, trozo } = lineasTocadas();
      const lineas = trozo.split('\n');
      const conTexto = lineas.filter(l => l.trim());
      // If ALL the lines with something written are already commented, they are uncommented
      const todasComentadas = conTexto.length > 0 &&
        conTexto.every(l => l.trimStart().startsWith(marca));
      // The common indentation, so the comment doesn't break the alignment
      const sangria = conTexto.reduce((min, l) => {
        const s = (l.match(/^[ \t]*/) || [''])[0];
        return min === null || s.length < min.length ? s : min;
      }, null) || '';

      let corrIni = 0, corrTot = 0;
      const nuevas = lineas.map((l, i) => {
        if (!l.trim()) return l;
        let salida;
        if (todasComentadas) {
          const idx = l.indexOf(marca);
          const trasMarca = l.slice(idx + marca.length);
          salida = l.slice(0, idx) + (trasMarca.startsWith(' ') ? trasMarca.slice(1) : trasMarca);
        } else {
          salida = sangria + marca + ' ' + l.slice(sangria.length);
        }
        const delta = salida.length - l.length;
        if (i === 0) corrIni += delta;
        corrTot += delta;
        return salida;
      });
      pon(t.slice(0, iniLinea) + nuevas.join('\n') + t.slice(finLinea),
        Math.max(iniLinea, a + corrIni), Math.max(iniLinea, b + corrTot));
      return;
    }

    // ── Enter: line break inheriting the indentation, and one more step after "{" ──
    if (e.key === 'Enter' && !e.shiftKey && !ctrl) {
      e.preventDefault(); e.stopPropagation();
      cb && cb.antesDeCambiar && cb.antesDeCambiar();
      const lineaActual = t.slice(0, a).split('\n').pop();
      let sangria = (lineaActual.match(/^[ \t]*/) || [''])[0];
      if (/[{[(]\s*$/.test(lineaActual)) sangria += PASO_TAB;
      const mete = '\n' + sangria;
      pon(t.slice(0, a) + mete + t.slice(b), a + mete.length);
      return;
    }

    // ── Leaving the block ──
    // Ctrl+Enter and Escape take you to the paragraph below. So does Down arrow,
    // if you are already on the last line: it is what one tries by instinct.
    const bajaAlSalir = () => {
      e.preventDefault(); e.stopPropagation();
      cb && cb.sal && cb.sal(pre);
    };
    if ((ctrl && e.key === 'Enter') || e.key === 'Escape') { bajaAlSalir(); return; }
    if (e.key === 'ArrowDown' && a === b && t.indexOf('\n', a) === -1) { bajaAlSalir(); return; }
    if (e.key === 'ArrowUp' && a === b && t.lastIndexOf('\n', a - 1) === -1) {
      e.preventDefault(); e.stopPropagation();
      cb && cb.sube && cb.sube(pre);
      return;
    }

    // Backspace in an empty block: the whole block is deleted. Without this, a
    // block added by mistake couldn't be removed from the keyboard.
    if (e.key === 'Backspace' && !t && a === 0) {
      e.preventDefault(); e.stopPropagation();
      cb && cb.borra && cb.borra(pre);
      return;
    }

    // Undo/redo: the <textarea>'s are the browser's and work
    // fine here, but they must not bubble up to the document or the canvas.
    if (ctrl && (e.key === 'z' || e.key === 'Z' || e.key === 'y' || e.key === 'Y')) {
      e.stopPropagation();
      return;
    }
    // Any other key stays inside the block
    e.stopPropagation();
  });
}

// Undoes all the widgets in a copy of the document and returns the HTML to be
// saved. It works on a clone: the editor the user sees is not touched.
function htmlParaGuardar(raiz) {
  if (!raiz) return '';
  const copia = raiz.cloneNode(true);
  copia.querySelectorAll('pre.' + CLASE_WIDGET).forEach(w => {
    // In the clone the textareas don't carry their value, so it is read from the original
    const limpio = document.createElement('pre');
    limpio.setAttribute('data-lang', w.getAttribute('data-lang') || 'auto');
    const code = document.createElement('code');
    code.textContent = w.getAttribute('data-src') || '';
    limpio.appendChild(code);
    w.parentNode.replaceChild(limpio, w);
  });
  return copia.innerHTML;
}

// A toolbar group: the buttons and, below, the category name.
//
// It lives OUTSIDE the component on purpose. Declared inside, React would treat it as
// a different component type on every render and would unmount and recreate
// the whole bar each time the selection changes: flicker, and the
// buttons you already had in hand stopped responding because the element
// the mouse was pointing at was no longer on the page.
function DocGrupo({ nombre, children }) {
  return (
    <div className="doc-group">
      <div className="doc-group-btns">{children}</div>
      <div className="doc-group-name">{nombre}</div>
    </div>
  );
}

function DocModal({ docItem, lang, onClose, onUpdate }) {
  const titleRef = React.useRef(null);
  const bodyRef = React.useRef(null);
  const [active, setActive] = React.useState({});
  const [linkMenu, setLinkMenu] = React.useState(null); // { top, left, value }
  const [pop, setPop] = React.useState(null);           // 'size' | 'text' | 'mark' | null
  const savedRangeRef = React.useRef(null);             // selection captured when the link menu opened
  const linkInputRef = React.useRef(null);
  const popRangeRef = React.useRef(null);               // selection when opening a toolbar dropdown
  const colorLibreRef = React.useRef(null);             // color chosen in the color panel
  const arcoDocRef = React.useRef(null);
  const [panelDocAbierto, setPanelDocAbierto] = React.useState(false);

  // Last color used of each kind. It is remembered between sessions because almost
  // nobody changes color on every sentence: you pick one and repeat it.
  const [ultimoColor, setUltimoColor] = React.useState(() => {
    try {
      const g = JSON.parse(localStorage.getItem('odinote.doc_colors') || '{}');
      return { text: g.text || '#E6544F', mark: g.mark || '#FFF3A3' };
    } catch (e) { return { text: '#E6544F', mark: '#FFF3A3' }; }
  });
  const recuerdaColor = (kind, color) => {
    setUltimoColor(prev => {
      const next = { ...prev, [kind === 'text' ? 'text' : 'mark']: color };
      try { localStorage.setItem('odinote.doc_colors', JSON.stringify(next)); } catch (e) {}
      return next;
    });
  };

  const timeoutRef = React.useRef(null);
  const pendingUpdateRef = React.useRef(null);

  const debounceUpdate = React.useCallback((patch) => {
    pendingUpdateRef.current = { ...pendingUpdateRef.current, ...patch };
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = setTimeout(() => {
      if (pendingUpdateRef.current) {
        onUpdate(pendingUpdateRef.current);
        pendingUpdateRef.current = null;
      }
    }, 600); // 600ms debounce
  }, [onUpdate]);

  // Flush pending updates on unmount
  React.useEffect(() => {
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      if (pendingUpdateRef.current) {
        onUpdate(pendingUpdateRef.current);
      }
    };
  }, [onUpdate]);

  // ── The document's own undo and redo ──
  //
  // The canvas intercepts Ctrl+Z even while typing inside a node, so you
  // can undo moving a note while you edit it. Inside the
  // document that is wrong: here Ctrl+Z must undo WHAT WAS TYPED. And the
  // browser's undo isn't good enough either, because it knows nothing about the changes
  // we make to the DOM ourselves (font size, indentation, line spacing,
  // code); it would remember only half of what happened, which is worse than nothing.
  //
  // Snapshots of the content are saved: one when typing stops and one on
  // each side of toolbar operations.
  const pilaRef = React.useRef([]);
  const idxRef = React.useRef(-1);
  const capturaTimerRef = React.useRef(null);
  const MAX_HISTORIA = 120;

  const captura = React.useCallback(() => {
    const el = bodyRef.current;
    if (!el) return;
    // Always the clean form: if the code editor's HTML were saved, undoing
    // would rebuild widgets inside widgets.
    const html = htmlParaGuardar(el);
    if (pilaRef.current[idxRef.current] === html) return;
    // Typing after having undone makes whatever was redone meaningless.
    pilaRef.current = pilaRef.current.slice(0, idxRef.current + 1);
    pilaRef.current.push(html);
    if (pilaRef.current.length > MAX_HISTORIA) pilaRef.current.shift();
    idxRef.current = pilaRef.current.length - 1;
  }, []);

  // Immediate snapshot, without waiting for typing to stop. Used BEFORE
  // each toolbar operation, so undo returns to the previous state.
  const capturaYa = React.useCallback(() => {
    if (capturaTimerRef.current) { clearTimeout(capturaTimerRef.current); capturaTimerRef.current = null; }
    captura();
  }, [captura]);

  const restaura = (html) => {
    const el = bodyRef.current;
    if (!el || html == null) return;
    el.innerHTML = html;
    montaTodosLosCodigos();
    el.focus();
    // Cursor at the end: putting it back where it was would require saving the
    // selection in every snapshot too, and it isn't worth it.
    const sel = window.getSelection();
    const r = document.createRange();
    r.selectNodeContents(el);
    r.collapse(false);
    sel.removeAllRanges();
    sel.addRange(r);
    debounceUpdate({ body: { es: html, en: html } });
    refreshActive();
  };

  const deshacer = () => {
    capturaYa();
    if (idxRef.current <= 0) return;
    idxRef.current--;
    restaura(pilaRef.current[idxRef.current]);
  };

  const rehacer = () => {
    if (idxRef.current >= pilaRef.current.length - 1) return;
    idxRef.current++;
    restaura(pilaRef.current[idxRef.current]);
  };

  // Set initial content once
  React.useEffect(() => {
    if (bodyRef.current) {
      bodyRef.current.innerHTML = window.pickLang(docItem.body, lang) || '';
      // Saved code blocks are recolored when opened: the
      // colors are not saved in the document, they are computed. This way a change to the
      // highlighter shows up in what was already written, and the saved file doesn't bloat
      // with hundreds of color tags.
      montaTodosLosCodigos();
      pilaRef.current = [htmlParaGuardar(bodyRef.current)];
      idxRef.current = 0;
    }
    if (titleRef.current) {
      titleRef.current.value = window.pickLang(docItem.title, lang) || '';
      // Adjust height to fit loaded title
      titleRef.current.style.height = 'auto';
      titleRef.current.style.height = titleRef.current.scrollHeight + 'px';
    }
    // The size selector's number has to say something from the start,
    // not a dash until the user touches the text.
    setTimeout(() => { bodyRef.current?.focus(); refreshActive(); }, 50);
  // eslint-disable-next-line
  }, [docItem.id]);

  const refreshActive = () => {
    const sel = window.getSelection();
    const hasSel = !!(sel && sel.rangeCount && !sel.isCollapsed &&
      bodyRef.current && bodyRef.current.contains(sel.getRangeAt(0).commonAncestorContainer));
      
    let isH1 = false;
    let isH2 = false;
    let isH3 = false;
    let isQuote = false;
    if (sel && sel.rangeCount) {
      let node = sel.anchorNode;
      while (node && node !== bodyRef.current) {
        if (node.nodeType === 1) {
          if (node.tagName === 'H1') isH1 = true;
          if (node.tagName === 'H2') isH2 = true;
          if (node.tagName === 'H3') isH3 = true;
          if (node.tagName === 'BLOCKQUOTE') isQuote = true;
        }
        node = node.parentNode;
      }
    }
    const isP = !isH1 && !isH2 && !isH3 && !isQuote && !document.queryCommandState('insertUnorderedList') && !document.queryCommandState('insertOrderedList');

    // Is typing happening inside a code block? The document's selection can no longer be
    // checked: the block is a separate editor with its own focus, so we keep
    // track of which one has it.
    const preActual = codigoActivoRef.current;

    // Font size where the cursor is. It is read from the computed style instead of
    // the attribute: this way the size inherited from an H1 or a quote also comes out
    // right, which is what the user is seeing on screen.
    let size = null;
    if (sel && sel.anchorNode && bodyRef.current && bodyRef.current.contains(sel.anchorNode)) {
      let node = sel.anchorNode;
      // When the selection spans whole elements, the anchor is the parent and the
      // offset says which of its children the selection starts at. Without descending into
      // that child, the paragraph's size would be read and not the chosen text's: the
      // number stayed at 16 with the text already set to 18.
      if (node.nodeType === 1 && node.childNodes[sel.anchorOffset]) {
        node = node.childNodes[sel.anchorOffset];
      }
      const el = node.nodeType === 1 ? node : node.parentElement;
      if (el && el.nodeType === 1) {
        const px = parseFloat(getComputedStyle(el).fontSize);
        if (px) size = Math.round(px);
      }
    }

    setActive({
      size,
      bold:      document.queryCommandState('bold'),
      italic:    document.queryCommandState('italic'),
      underline: document.queryCommandState('underline'),
      strike:    document.queryCommandState('strikeThrough'),
      ul:        document.queryCommandState('insertUnorderedList'),
      ol:        document.queryCommandState('insertOrderedList'),
      alignC:    document.queryCommandState('justifyCenter'),
      alignR:    document.queryCommandState('justifyRight'),
      alignJ:    document.queryCommandState('justifyFull'),
      sup:       document.queryCommandState('superscript'),
      sub:       document.queryCommandState('subscript'),
      h1:        isH1,
      h2:        isH2,
      h3:        isH3,
      p:         isP,
      quote:     isQuote,
      hasSel,
      enCodigo: !!preActual,
      langCodigo: preActual ? (preActual.getAttribute('data-lang') || 'auto') : null,
      // Word and character count, like Word's status bar. For
      // someone who really writes it is working information, not decoration.
      words: cuentaPalabras(bodyRef.current),
      chars: (bodyRef.current ? (bodyRef.current.innerText || '') : '').replace(/\s+$/,'').length,
    });
  };

  const cuentaPalabras = (el) => {
    const texto = (el ? (el.innerText || '') : '').trim();
    return texto ? texto.split(/\s+/).length : 0;
  };

  const exec = (cmd, val) => {
    capturaYa();
    if (cmd === 'formatBlock') {
      const cleanTag = val.replace(/[<>]/g, '').toLowerCase();
      const changed = window.changeBlockTag && window.changeBlockTag(bodyRef.current, cleanTag);
      if (changed) {
        bodyRef.current?.focus();
        refreshActive();
        commitBody();
        return;
      }
      // Clean inline styling so the block takes theme styles cleanly
      document.execCommand('removeFormat', false, null);
    }
    document.execCommand(cmd, false, val);
    bodyRef.current?.focus();
    refreshActive();
    commitBody();
  };

  const commitBody = () => {
    if (!bodyRef.current) return;
    // The CLEAN form is saved: code blocks go back to being
    // <pre><code>text</code></pre>, without the editor's machinery.
    const html = htmlParaGuardar(bodyRef.current);
    debounceUpdate({ body: { es: html, en: html } });
    // Snapshot when typing stops: undo goes from pause to pause, as in
    // a word processor, not letter by letter.
    if (capturaTimerRef.current) clearTimeout(capturaTimerRef.current);
    capturaTimerRef.current = setTimeout(() => { capturaTimerRef.current = null; captura(); }, 500);
  };

  const commitTitle = () => {
    if (!titleRef.current) return;
    debounceUpdate({ title: { es: titleRef.current.value, en: titleRef.current.value } });
  };

  // A normal paragraph must ALWAYS remain after a code block.
  // If the block is the last thing in the document there is nowhere to click to leave
  // it: the cursor gets trapped inside and everything typed afterwards
  // ends up being code.
  const garantizaSalidaTrasCodigo = () => {
    const ed = bodyRef.current;
    if (!ed) return false;
    let cambió = false;
    [...ed.children].filter(n => n.tagName === 'PRE').forEach(pre => {
      const sig = pre.nextElementSibling;
      if (!sig || sig.tagName === 'PRE') {
        const p = document.createElement('p');
        p.appendChild(document.createElement('br'));
        pre.parentNode.insertBefore(p, pre.nextSibling);
        cambió = true;
      }
    });
    return cambió;
  };

  // Moves the cursor to the end of the document, always into a normal paragraph.
  const vaAlFinal = () => {
    const ed = bodyRef.current;
    if (!ed) return;
    garantizaSalidaTrasCodigo();
    let destino = ed.lastElementChild;
    if (!destino) {
      const p = document.createElement('p');
      p.appendChild(document.createElement('br'));
      ed.appendChild(p);
      destino = p;
    }
    const r = document.createRange();
    r.selectNodeContents(destino);
    r.collapse(false);
    const s = window.getSelection();
    s.removeAllRanges();
    s.addRange(r);
    ed.focus();
    refreshActive();
  };

  // ── Code blocks, which are separate widgets ──
  const codigoActivoRef = React.useRef(null);   // the block that has focus

  // What the widget does when something happens inside it.
  const ganchosCodigo = {
    antesDeCambiar: () => capturaYa(),
    cambio: () => commitBody(),
    foco: (pre) => { codigoActivoRef.current = pre; refreshActive(); },
    desenfoca: (pre) => {
      if (codigoActivoRef.current === pre) codigoActivoRef.current = null;
      refreshActive();
    },
    // Leave the block towards the paragraph below (or the one above)
    sal: (pre) => { garantizaSalidaTrasCodigo(); ponCursorEnBloque(pre.nextElementSibling, true); },
    sube: (pre) => { ponCursorEnBloque(pre.previousElementSibling, false); },
    borra: (pre) => {
      capturaYa();
      const sig = pre.nextElementSibling || pre.previousElementSibling;
      pre.remove();
      ponCursorEnBloque(sig, true);
      commitBody();
    },
  };

  const ponCursorEnBloque = (el, alPrincipio) => {
    const ed = bodyRef.current;
    if (!ed) return;
    if (!el) {
      const p = document.createElement('p');
      p.appendChild(document.createElement('br'));
      ed.appendChild(p);
      el = p;
    }
    if (esWidget(el)) { const ta = el.querySelector('.odi-code-src'); if (ta) ta.focus(); return; }
    const r = document.createRange();
    r.selectNodeContents(el);
    r.collapse(!!alPrincipio);
    const s = window.getSelection();
    s.removeAllRanges();
    s.addRange(r);
    ed.focus();
    refreshActive();
  };

  // Mounts the editor inside each code block saved as text.
  // Only the <pre>s that are direct children of the editor. The widget carries INSIDE
  // another <pre> (the colors layer), and without this filter an editor would be mounted
  // inside another until it blew up.
  const bloquesDeCodigo = () => {
    const ed = bodyRef.current;
    if (!ed) return [];
    return [...ed.children].filter(n => n.tagName === 'PRE');
  };

  const montaTodosLosCodigos = () => {
    bloquesDeCodigo().forEach(pre => montaCodigo(pre, ganchosCodigo));
    garantizaSalidaTrasCodigo();
  };

  const cambiaIdiomaCodigo = (id) => {
    const pre = codigoActivoRef.current ||
      (bodyRef.current && bodyRef.current.querySelector('pre.' + CLASE_WIDGET));
    if (!pre) return;
    capturaYa();
    pre.setAttribute('data-lang', id);
    refrescaWidget(pre);
    ponEtiqueta(pre);
    const ta = pre.querySelector('.odi-code-src');
    if (ta) ta.focus();
    commitBody();
    refreshActive();
  };

  // ── Selection: almost everything below only makes sense on selected text ──
  const selectionInBody = () => {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || !bodyRef.current) return null;
    const range = sel.getRangeAt(0);
    if (!bodyRef.current.contains(range.commonAncestorContainer)) return null;
    return { sel, range };
  };

  // The toolbar dropdowns are placed at fixed coordinates next to the button
  // pressed. The bar is a narrow column that can overflow and have its
  // own scrollbar: a panel placed inside it would get
  // clipped, which is exactly what already happened with the shortcuts help.
  const abrePop = (kind, e) => {
    if (pop && pop.kind === kind) { setPop(null); return; }
    // The marked text is saved on open. It is needed for the free color
    // picker: it is a system field, and to open it has to take
    // focus, which clears the document's selection. With the piece saved it
    // can be put back before applying the color.
    const found = selectionInBody();
    popRangeRef.current = found && !found.sel.isCollapsed ? found.range.cloneRange() : null;

    const r = e.currentTarget.getBoundingClientRect();
    const alto = kind === 'size' ? 320 : 190;
    const ancho = 210;
    setPop({
      kind,
      // The bar is now horizontal and at the top, so the panel hangs below
      // the button, not to its right.
      left: Math.max(12, Math.min(r.left, window.innerWidth - ancho - 12)),
      top: Math.min(r.bottom + 6, window.innerHeight - alto - 12),
    });
  };

  // Gives back to the document the text that was marked when the dropdown opened.
  const recuperaSeleccion = () => {
    const rango = popRangeRef.current;
    if (!rango || !bodyRef.current) return false;
    if (!bodyRef.current.contains(rango.commonAncestorContainer)) return false;
    bodyRef.current.focus();
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(rango);
    return true;
  };

  const aplicaColorLibre = () => {
    const c = colorLibreRef.current;
    if (!c || !pop) return;
    colorLibreRef.current = null;
    recuperaSeleccion();
    applyColor(pop.kind === 'text' ? 'foreColor' : 'hiliteColor', c);
    setPop(null);
  };

  const avisaSelecciona = () => {
    window.showToast && window.showToast(
      window.t('Selecciona antes el texto que quieres cambiar.', 'Select the text you want to change first.')
    );
  };

  // ── Font size, as in Word ──
  //
  // execCommand('fontSize') only accepts the seven HTML 3.2 sizes and writes
  // <font>, a dead tag. But it is the only thing that knows how to spread a change
  // across a selection that crosses several paragraphs, lists and bold, which is
  // the really hard part. So it is asked for size 7 —the one nobody uses,
  // to recognize what it just created— and then those <font>s are replaced
  // with a <span> with the real size in pixels.
  const applyFontSize = (px) => {
    const ed = bodyRef.current;
    const found = selectionInBody();
    if (!ed || !found || found.sel.isCollapsed) { avisaSelecciona(); return; }
    capturaYa();

    document.execCommand('styleWithCSS', false, false);
    document.execCommand('fontSize', false, '7');

    const creados = [];
    ed.querySelectorAll('font[size="7"]').forEach(f => {
      const span = document.createElement('span');
      span.style.fontSize = px + 'px';
      while (f.firstChild) span.appendChild(f.firstChild);
      f.parentNode.replaceChild(span, f);
      creados.push(span);
    });

    // A size written further inside beats the outer one, so if the selection
    // already had pieces with their own size they must be stripped of it; otherwise, changing
    // the size of the whole paragraph wouldn't touch those pieces and it would be half done.
    creados.forEach(span => {
      span.querySelectorAll('[style*="font-size"]').forEach(hijo => {
        hijo.style.fontSize = '';
        if (!hijo.getAttribute('style')) hijo.removeAttribute('style');
      });
    });

    // The same thing that was there is left selected, so the size can keep going up or
    // down in steps without marking the text again each time.
    if (creados.length) {
      const r = document.createRange();
      r.setStartBefore(creados[0]);
      r.setEndAfter(creados[creados.length - 1]);
      const s = window.getSelection();
      s.removeAllRanges();
      s.addRange(r);
    }
    ed.focus();
    refreshActive();
    commitBody();
  };

  // Goes up or down to the next size on the scale from the current one.
  const stepFontSize = (dir) => {
    const actual = active.size || 16;
    const px = dir > 0
      ? (DOC_FONT_SIZES.find(s => s > actual) || DOC_FONT_SIZES[DOC_FONT_SIZES.length - 1])
      : (DOC_FONT_SIZES.slice().reverse().find(s => s < actual) || DOC_FONT_SIZES[0]);
    applyFontSize(px);
  };

  // ── Typeface ──
  // Same trick as with size: the browser spreads the change across the
  // selection by writing <font face>, and here it is replaced with a <span>.
  const applyFontFamily = (familia) => {
    const ed = bodyRef.current;
    const found = selectionInBody();
    if (!ed || !found || found.sel.isCollapsed) { avisaSelecciona(); return; }
    capturaYa();

    document.execCommand('styleWithCSS', false, false);
    document.execCommand('fontName', false, familia || 'ODI-RESET');

    const creados = [];
    ed.querySelectorAll('font[face]').forEach(f => {
      const span = document.createElement('span');
      if (familia) span.style.fontFamily = familia;
      while (f.firstChild) span.appendChild(f.firstChild);
      f.parentNode.replaceChild(span, f);
      creados.push(span);
    });
    // "Del programa" doesn't set a specific font: it removes any there were, so
    // the document goes back to inheriting the rest of the application's.
    creados.forEach(span => {
      span.querySelectorAll('[style*="font-family"]').forEach(hijo => {
        hijo.style.fontFamily = '';
        if (!hijo.getAttribute('style')) hijo.removeAttribute('style');
      });
      if (!familia && !span.getAttribute('style')) {
        while (span.firstChild) span.parentNode.insertBefore(span.firstChild, span);
        span.remove();
      }
    });
    ed.focus();
    commitBody();
  };

  // ── Blocks touched by the selection ──
  // Line spacing and indentation are properties of the paragraph, not of the piece of
  // marked text: we have to find the blocks the selection crosses.
  const bloquesDeLaSeleccion = () => {
    const ed = bodyRef.current;
    const found = selectionInBody();
    if (!ed) return [];
    if (!found) return [];
    const todos = [...ed.querySelectorAll(DOC_BLOCKS)];
    const dentro = todos.filter(b => found.range.intersectsNode(b));
    // With no blocks (loose text directly in the editor) the editor is used.
    if (!dentro.length) return [ed];
    // Only the innermost blocks: if an <li> is inside a <ul> and both
    // come out in the list, putting the style on both applies it twice.
    return dentro.filter(b => !dentro.some(o => o !== b && b.contains(o)));
  };

  const applyLineHeight = (lh) => {
    const bloques = bloquesDeLaSeleccion();
    if (!bloques.length) { avisaSelecciona(); return; }
    capturaYa();
    bloques.forEach(b => { b.style.lineHeight = String(lh); });
    bodyRef.current?.focus();
    commitBody();
  };

  // Indentation: the block's left margin moves in steps of 32px, like the
  // tab stop of a word processor. The browser's "indent" command is not used
  // because it wraps the paragraph in a quote and changes its look.
  const stepIndent = (dir) => {
    const bloques = bloquesDeLaSeleccion();
    if (!bloques.length) { avisaSelecciona(); return; }
    capturaYa();
    bloques.forEach(b => {
      const actual = parseFloat(b.style.marginLeft) || 0;
      const nuevo = Math.max(0, Math.min(320, actual + dir * 32));
      b.style.marginLeft = nuevo ? nuevo + 'px' : '';
      if (!b.getAttribute('style')) b.removeAttribute('style');
    });
    bodyRef.current?.focus();
    commitBody();
  };

  // ── Text color and highlight ──
  const applyColor = (cmd, color) => {
    let found = selectionInBody();
    // If the dropdown took the focus, the piece that was marked is put back
    if ((!found || found.sel.isCollapsed) && recuperaSeleccion()) found = selectionInBody();
    if (!found || found.sel.isCollapsed) { avisaSelecciona(); return; }
    capturaYa();
    // With styleWithCSS the color comes out as a style on a <span>; without it, the
    // browser still writes <font color>, which is no longer styled the same
    // everywhere. It is then returned to its normal value so as not to change how
    // bold and italic behave, which do come out better as tags.
    document.execCommand('styleWithCSS', false, true);
    document.execCommand(cmd, false, color);
    document.execCommand('styleWithCSS', false, false);
    recuerdaColor(cmd === 'foreColor' ? 'text' : 'mark', color);
    bodyRef.current?.focus();
    commitBody();
  };

  // ── Code: inline if it's a short piece, block if not ──
  // Same criterion as in notes, so the document node doesn't behave
  // differently from the rest of the program.
  const insertCode = () => {
    const ed = bodyRef.current;
    if (!ed) return;
    capturaYa();
    const found = selectionInBody();
    const sel = found ? found.sel : window.getSelection();
    const texto = sel && !sel.isCollapsed ? sel.toString() : '';

    // Short single-line piece → INLINE code, inside the paragraph.
    if (texto && !texto.includes('\n') && texto.length < 60) {
      const range = sel.getRangeAt(0);
      const code = document.createElement('code');
      code.appendChild(range.extractContents());
      range.insertNode(code);
      ed.focus();
      commitBody();
      return;
    }

    // Anything else → code BLOCK. A <pre> is a block and can't go inside
    // a <p>: if inserted there, the browser closes the paragraph on its own and
    // the result is the misaligned box, with the text spilling out, that used to
    // happen. So the block is ALWAYS placed at the same level as the paragraph,
    // after it, and the chosen text is pulled out of where it was.
    const pre = document.createElement('pre');
    pre.setAttribute('data-lang', 'auto');
    const code = document.createElement('code');
    code.textContent = texto || (window.t('// código', '// code'));
    pre.appendChild(code);

    // The block containing the selection; if there is none, the editor itself.
    let bloque = null;
    if (found) {
      const nodo = found.range.startContainer;
      const el = nodo.nodeType === 1 ? nodo : nodo.parentElement;
      bloque = el && el.closest ? el.closest(DOC_BLOCKS) : null;
      if (bloque && !ed.contains(bloque)) bloque = null;
      if (sel && !sel.isCollapsed) sel.getRangeAt(0).deleteContents();
    }

    if (bloque && bloque !== ed) {
      // If the paragraph is left empty, the block takes its place; if not, it goes after it
      const vacío = !(bloque.textContent || '').trim();
      if (vacío) bloque.parentNode.replaceChild(pre, bloque);
      else bloque.parentNode.insertBefore(pre, bloque.nextSibling);
    } else {
      ed.appendChild(pre);
    }

    // It becomes a code editor and a paragraph is left after it
    montaCodigo(pre, ganchosCodigo);
    garantizaSalidaTrasCodigo();

    // Cursor inside the newly created block, which is where typing will happen
    const ta = pre.querySelector('.odi-code-src');
    if (ta) { ta.focus(); ta.selectionStart = ta.selectionEnd = ta.value.length; }
    commitBody();
    refreshActive();
  };

  // ── Link to ANOTHER NODE in the program (not to an internet address) ──
  // It is the same as the notes' format bar does: it opens the search in
  // "choose destination" mode and it takes care of wrapping the selection.
  const linkToNode = () => {
    const found = selectionInBody();
    if (!found || found.sel.isCollapsed) {
      window.showToast && window.showToast(
        window.t('Selecciona antes el texto que quieres enlazar.', 'Select the text you want to link first.')
      );
      return;
    }
    window.odiStartLinkFromSelection && window.odiStartLinkFromSelection(found.range.cloneRange());
  };

  // Toggle blockquote on/off
  const toggleQuote = () => {
    const sel = window.getSelection();
    let node = sel?.anchorNode;
    while (node && node !== bodyRef.current) {
      if (node.tagName === 'BLOCKQUOTE') { exec('formatBlock', '<p>'); return; }
      node = node.parentNode;
    }
    exec('formatBlock', '<blockquote>');
  };

  // Open the floating link editor next to the current text selection.
  const openLinkMenu = () => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    // Must be inside the editor
    if (!bodyRef.current || !bodyRef.current.contains(range.commonAncestorContainer)) return;
    savedRangeRef.current = range.cloneRange();
    const rect = range.getBoundingClientRect();
    // Pre-fill if the selection already sits inside an existing link
    let existing = '';
    let node = sel.anchorNode;
    while (node && node !== bodyRef.current) {
      if (node.tagName === 'A') { existing = node.getAttribute('href') || ''; break; }
      node = node.parentNode;
    }
    const top = (rect.bottom || rect.top) + 8;
    const left = rect.left || rect.x || 0;
    setLinkMenu({ top, left, value: existing });
    setTimeout(() => linkInputRef.current?.focus(), 0);
  };

  // Apply (or update) the link on the saved selection, painted with the wine accent via CSS.
  const applyLink = () => {
    const url = (linkMenu?.value || '').trim();
    const sel = window.getSelection();
    if (savedRangeRef.current) { sel.removeAllRanges(); sel.addRange(savedRangeRef.current); }
    if (url) {
      const href = /^(https?:\/\/|mailto:)/i.test(url) ? url : 'https://' + url;
      if (savedRangeRef.current && savedRangeRef.current.collapsed) {
        // No text selected → insert the URL itself as the linked text
        const safe = href.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        document.execCommand('insertHTML', false, `<a href="${safe}">${safe}</a>`);
      } else {
        document.execCommand('createLink', false, href);
      }
    } else if (savedRangeRef.current && !savedRangeRef.current.collapsed) {
      document.execCommand('unlink');
    }
    setLinkMenu(null);
    commitBody();
    bodyRef.current?.focus();
  };

  const removeLink = () => {
    const sel = window.getSelection();
    if (savedRangeRef.current) { sel.removeAllRanges(); sel.addRange(savedRangeRef.current); }
    document.execCommand('unlink');
    setLinkMenu(null);
    commitBody();
    bodyRef.current?.focus();
  };

  // Turn a bare URL ending at the caret into a hyperlink. Returns true if it did.
  const linkifyBeforeCaret = (addSpace) => {
    const sel = window.getSelection();
    if (!sel || !sel.isCollapsed) return false;
    const node = sel.anchorNode;
    if (!node || node.nodeType !== 3) return false; // must be a text node
    // bail out if we're already inside a link, or outside the editor
    let p = node.parentNode;
    while (p && p !== bodyRef.current) { if (p.nodeName === 'A') return false; p = p.parentNode; }
    if (p !== bodyRef.current) return false;
    const offset = sel.anchorOffset;
    const m = node.textContent.slice(0, offset).match(/(https?:\/\/[^\s]+|www\.[^\s]+)$/i);
    if (!m) return false;
    const url = m[0];
    const range = document.createRange();
    range.setStart(node, offset - url.length);
    range.setEnd(node, offset);
    sel.removeAllRanges();
    sel.addRange(range);
    const href = /^https?:\/\//i.test(url) ? url : 'https://' + url;
    document.execCommand('createLink', false, href);
    // drop the caret just after the new link (plus a space if requested) so typing continues outside it
    let aEl = window.getSelection().anchorNode;
    while (aEl && aEl.nodeName !== 'A' && aEl !== bodyRef.current) aEl = aEl.parentNode;
    if (aEl && aEl.nodeName === 'A') {
      const after = document.createTextNode(addSpace ? ' ' : '');
      aEl.parentNode.insertBefore(after, aEl.nextSibling);
      const rng = document.createRange();
      rng.setStart(after, after.length);
      rng.collapse(true);
      const s2 = window.getSelection();
      s2.removeAllRanges();
      s2.addRange(rng);
    }
    commitBody();
    return true;
  };

  // Paste of a single bare URL → insert it as a clickable link automatically.
  const onBodyPaste = (e) => {
    const text = ((e.clipboardData && e.clipboardData.getData('text/plain')) || '').trim();
    if (text && !/\s/.test(text) && /^(https?:\/\/|www\.)\S+$/i.test(text)) {
      e.preventDefault();
      const href = /^https?:\/\//i.test(text) ? text : 'https://' + text;
      const safe = href.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      document.execCommand('insertHTML', false, `<a href="${safe}">${safe}</a>`);
      commitBody();
    }
  };

  const onBodyKey = (e) => {
    // Document undo/redo. Propagation has to be stopped in addition
    // to cancelling the default action: otherwise the shortcut keeps bubbling up to the
    // canvas, which undoes the board's LAST change instead of what was typed.
    const conCtrl = e.ctrlKey || e.metaKey;
    if (conCtrl && (e.key === 'z' || e.key === 'Z')) {
      e.preventDefault(); e.stopPropagation();
      e.shiftKey ? rehacer() : deshacer();
      return;
    }
    if (conCtrl && (e.key === 'y' || e.key === 'Y')) {
      e.preventDefault(); e.stopPropagation();
      rehacer();
      return;
    }
    if (e.key === 'Escape') { onClose(); return; }
    // Typing a space right after a bare URL auto-links it
    if (e.key === ' ') {
      if (linkifyBeforeCaret(true)) { e.preventDefault(); return; }
    }
    // Backspace at start of empty blockquote exits it
    if (e.key === 'Backspace') {
      const sel = window.getSelection();
      if (sel?.isCollapsed && sel.anchorOffset === 0) {
        let node = sel.anchorNode;
        while (node && node !== bodyRef.current) {
          if (node.tagName === 'BLOCKQUOTE') {
            if ((node.textContent || '').trim() === '') {
              e.preventDefault();
              document.execCommand('formatBlock', false, '<p>');
              commitBody();
            }
            return;
          }
          node = node.parentNode;
        }
      }
    }
    // Enter on empty blockquote line exits it
    if (e.key === 'Enter' && !e.shiftKey) {
      // auto-link a bare URL at the end of the line before the new line is created
      linkifyBeforeCaret(false);
      const sel = window.getSelection();
      let node = sel?.anchorNode;
      while (node && node !== bodyRef.current) {
        if (node.tagName === 'BLOCKQUOTE') {
          if ((node.textContent || '').trim() === '') {
            e.preventDefault();
            document.execCommand('formatBlock', false, '<p>');
            commitBody();
          }
          return;
        }
        node = node.parentNode;
      }
    }
  };

  // Open links on click inside contentEditable
  const onBodyClick = (e) => {
    const a = e.target.closest('a[href]');
    if (a) {
      e.preventDefault();
      window.open(a.href, '_blank', 'noopener,noreferrer');
    }
  };

  const onKey = (e) => {
    if (e.key === 'Escape') onClose();
  };

  return (
    // Not closing on outside click: the document fills the whole screen and that
    // habit closed the editor by accident as soon as you clicked next to
    // a dropdown. You leave with the X or with Esc, which are visible and don't surprise.
    <div className="doc-modal-backdrop">
      <div className="doc-modal" onMouseDown={(e)=>e.stopPropagation()} onKeyDown={onKey}>
        <div className="doc-modal-head">
          <span className="material-symbols-rounded" style={{color:'var(--wine)'}}>description</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 1, minWidth: 0 }}>
            <textarea
              ref={titleRef}
              className="doc-title-input"
              placeholder={window.t('Sin título', 'Untitled')}
              onChange={(e) => {
                commitTitle();
                e.target.style.height = 'auto';
                e.target.style.height = e.target.scrollHeight + 'px';
              }}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } }}
              rows={1}
              style={{
                resize: 'none',
                overflowY: 'hidden',
                height: 'auto',
                fontFamily: 'var(--font-display)',
                fontWeight: '800',
                fontSize: '20px',
                flex: 1,
                letterSpacing: '-0.02em',
                background: 'transparent',
                border: 'none',
                outline: 'none',
                color: 'inherit',
                padding: '4px 0'
              }}
            />
            <button
              className="icon-btn lift"
              onClick={() => titleRef.current?.select()}
              title={window.t('Editar título', 'Edit title')}
              style={{
                padding: '6px',
                minWidth: 'auto',
                height: 'auto',
                flexShrink: 0,
                background: '#FFFFFF',
                borderColor: '#E1DFE3',
              }}
            >
              <span className="material-symbols-rounded" style={{ fontSize: '18px', color: '#595459' }}>edit</span>
            </button>
          </div>
          <button className="btn btn-ghost" onClick={onClose}>
            <span className="material-symbols-rounded">close</span>
            {window.t('Cerrar', 'Close')}
          </button>
        </div>
        {/* Horizontal toolbar grouped by category. Before it
            was a column of 31 unnamed buttons: you had to try them one
            by one to find the one you wanted. */}
        <div className="doc-ribbon" onMouseDown={(e)=>e.preventDefault()}>
          <DocGrupo nombre={window.t('Deshacer', 'Undo')}>
            <button onClick={deshacer} title={window.t('Deshacer (Ctrl+Z)', 'Undo (Ctrl+Z)')}>
              <span className="material-symbols-rounded">undo</span>
            </button>
            <button onClick={rehacer} title={window.t('Rehacer (Ctrl+Y)', 'Redo (Ctrl+Y)')}>
              <span className="material-symbols-rounded">redo</span>
            </button>
          </DocGrupo>

          <DocGrupo nombre={window.t('Texto', 'Text')}>
            <button onClick={()=>exec('bold')} className={active.bold ? 'active' : ''} title={window.t('Negrita (Ctrl+B)', 'Bold (Ctrl+B)')}>
              <span className="doc-tool-label">B</span>
            </button>
            <button onClick={()=>exec('italic')} className={active.italic ? 'active' : ''} title={window.t('Cursiva (Ctrl+I)', 'Italic (Ctrl+I)')}>
              <i>I</i>
            </button>
            <button onClick={()=>exec('underline')} className={active.underline ? 'active' : ''} title={window.t('Subrayado (Ctrl+U)', 'Underline (Ctrl+U)')}>
              <span style={{textDecoration:'underline', fontWeight: 700}}>U</span>
            </button>
            <button onClick={()=>exec('strikeThrough')} className={active.strike ? 'active' : ''} title={window.t('Tachado', 'Strikethrough')}>
              <span style={{textDecoration:'line-through', fontWeight: 700}}>S</span>
            </button>
            <button onClick={()=>exec('superscript')} className={active.sup ? 'active' : ''} title={window.t('Superíndice', 'Superscript')}>
              <span className="material-symbols-rounded">superscript</span>
            </button>
            <button onClick={()=>exec('subscript')} className={active.sub ? 'active' : ''} title={window.t('Subíndice', 'Subscript')}>
              <span className="material-symbols-rounded">subscript</span>
            </button>
            <button onClick={()=>exec('removeFormat')} title={window.t('Limpiar formato', 'Clear formatting')}>
              <span className="material-symbols-rounded">format_clear</span>
            </button>
          </DocGrupo>

          <DocGrupo nombre={window.t('Letra', 'Font')}>
            <button
              className={`doc-font-btn ${pop && pop.kind === 'font' ? 'active' : ''}`}
              onClick={(e)=>abrePop('font', e)}
              title={window.t('Tipo de letra', 'Typeface')}
            >
              <span className="material-symbols-rounded">font_download</span>
              <span className="material-symbols-rounded doc-caret">expand_more</span>
            </button>
            <div className="doc-size-ctrl">
              <button onClick={()=>stepFontSize(-1)} title={window.t('Reducir el tamaño de la letra', 'Decrease font size')}>
                <span className="material-symbols-rounded">text_decrease</span>
              </button>
              <button
                className={`doc-size-num ${pop && pop.kind === 'size' ? 'active' : ''}`}
                onClick={(e)=>abrePop('size', e)}
                title={window.t('Elegir el tamaño de la letra', 'Choose font size')}
              >
                {active.size || '—'}
              </button>
              <button onClick={()=>stepFontSize(1)} title={window.t('Aumentar el tamaño de la letra', 'Increase font size')}>
                <span className="material-symbols-rounded">text_increase</span>
              </button>
            </div>
          </DocGrupo>

          <DocGrupo nombre={window.t('Color', 'Colour')}>
            {/* The bar under the icon shows the last color used, as
                in Word: at a glance you know what it will apply without opening anything. */}
            <button
              className={`doc-color-btn ${pop && pop.kind === 'text' ? 'active' : ''}`}
              onClick={(e)=>abrePop('text', e)}
              title={window.t('Color del texto (Ctrl+Mayús+K)', 'Text colour (Ctrl+Shift+K)')}
            >
              <span className="material-symbols-rounded">format_color_text</span>
              <i className="doc-color-bar" style={{ background: ultimoColor.text }}/>
            </button>
            <button
              className={`doc-color-btn ${pop && pop.kind === 'mark' ? 'active' : ''}`}
              onClick={(e)=>abrePop('mark', e)}
              title={window.t('Resaltar (Ctrl+Mayús+H)', 'Highlight (Ctrl+Shift+H)')}
            >
              <span className="material-symbols-rounded">format_ink_highlighter</span>
              <i
                className="doc-color-bar"
                style={ultimoColor.mark === 'transparent'
                  ? { background: 'repeating-linear-gradient(45deg, var(--line-soft) 0 3px, transparent 3px 6px)' }
                  : { background: ultimoColor.mark }}
              />
            </button>
          </DocGrupo>

          <DocGrupo nombre={window.t('Estilo', 'Style')}>
            <button onClick={()=>exec('formatBlock', '<h1>')} className={active.h1 ? 'active' : ''} title={window.t('Título 1', 'Heading 1')}>
              <span style={{fontFamily:'var(--font-display)', fontWeight: 800, fontSize: 14}}>H1</span>
            </button>
            <button onClick={()=>exec('formatBlock', '<h2>')} className={active.h2 ? 'active' : ''} title={window.t('Título 2', 'Heading 2')}>
              <span style={{fontFamily:'var(--font-display)', fontWeight: 700, fontSize: 12.5}}>H2</span>
            </button>
            <button onClick={()=>exec('formatBlock', '<h3>')} className={active.h3 ? 'active' : ''} title={window.t('Título 3', 'Heading 3')}>
              <span style={{fontFamily:'var(--font-display)', fontWeight: 700, fontSize: 11.5}}>H3</span>
            </button>
            <button onClick={()=>exec('formatBlock', '<p>')} className={active.p ? 'active' : ''} title={window.t('Texto normal', 'Paragraph')}>
              <span className="material-symbols-rounded">notes</span>
            </button>
            <button onClick={toggleQuote} className={active.quote ? 'active' : ''} title={window.t('Cita', 'Quote')}>
              <span className="material-symbols-rounded">format_quote</span>
            </button>
          </DocGrupo>

          <DocGrupo nombre={window.t('Párrafo', 'Paragraph')}>
            <button onClick={()=>exec('insertUnorderedList')} className={active.ul ? 'active' : ''} title={window.t('Lista con viñetas', 'Bulleted list')}>
              <span className="material-symbols-rounded">format_list_bulleted</span>
            </button>
            <button onClick={()=>exec('insertOrderedList')} className={active.ol ? 'active' : ''} title={window.t('Lista numerada', 'Numbered list')}>
              <span className="material-symbols-rounded">format_list_numbered</span>
            </button>
            <button onClick={()=>exec('justifyLeft')} className={!active.alignC && !active.alignR && !active.alignJ ? 'active' : ''} title={window.t('Alinear a la izquierda', 'Align left')}>
              <span className="material-symbols-rounded">format_align_left</span>
            </button>
            <button onClick={()=>exec('justifyCenter')} className={active.alignC ? 'active' : ''} title={window.t('Centrar', 'Align centre')}>
              <span className="material-symbols-rounded">format_align_center</span>
            </button>
            <button onClick={()=>exec('justifyRight')} className={active.alignR ? 'active' : ''} title={window.t('Alinear a la derecha', 'Align right')}>
              <span className="material-symbols-rounded">format_align_right</span>
            </button>
            <button onClick={()=>exec('justifyFull')} className={active.alignJ ? 'active' : ''} title={window.t('Justificar', 'Justify')}>
              <span className="material-symbols-rounded">format_align_justify</span>
            </button>
            <button onClick={()=>stepIndent(1)} title={window.t('Aumentar sangría', 'Increase indent')}>
              <span className="material-symbols-rounded">format_indent_increase</span>
            </button>
            <button onClick={()=>stepIndent(-1)} title={window.t('Reducir sangría', 'Decrease indent')}>
              <span className="material-symbols-rounded">format_indent_decrease</span>
            </button>
            <button
              onClick={(e)=>abrePop('lh', e)}
              className={pop && pop.kind === 'lh' ? 'active' : ''}
              title={window.t('Interlineado', 'Line spacing')}
            >
              <span className="material-symbols-rounded">format_line_spacing</span>
            </button>
          </DocGrupo>

          <DocGrupo nombre={window.t('Insertar', 'Insert')}>
            <button onClick={insertCode} title={window.t('Código', 'Code')}>
              <span className="material-symbols-rounded">code</span>
            </button>
            {/* Choose the language of the block where the cursor is. It can only be
                used inside a block: outside there would be nothing to apply it to. */}
            <button
              onClick={(e)=>abrePop('lang', e)}
              disabled={!active.enCodigo}
              className={pop && pop.kind === 'lang' ? 'active' : ''}
              title={active.enCodigo
                ? (window.t('Lenguaje del bloque de código', 'Code block language'))
                : (window.t('Pon el cursor dentro de un bloque de código', 'Put the caret inside a code block'))}
            >
              <span className="material-symbols-rounded">manage_search</span>
            </button>
            <button onClick={()=>exec('insertHorizontalRule')} title={window.t('Línea separadora', 'Horizontal rule')}>
              <span className="material-symbols-rounded">horizontal_rule</span>
            </button>
            <button
              onClick={openLinkMenu}
              disabled={!active.hasSel}
              className={linkMenu ? 'active' : ''}
              title={active.hasSel ? (window.t('Enlace a una dirección de internet', 'Link to a web address')) : (window.t('Selecciona texto primero', 'Select text first'))}
            >
              <span className="material-symbols-rounded">link</span>
            </button>
            {/* Link to another node: it is what feeds backlinks and the
                connections view, so the document needs it just as
                notes do. */}
            <button
              onClick={linkToNode}
              disabled={!active.hasSel}
              title={active.hasSel
                ? (window.t('Enlazar la selección con otro nodo', 'Link selection to another node'))
                : (window.t('Selecciona texto primero', 'Select text first'))}
            >
              <span className="material-symbols-rounded">add_link</span>
            </button>
          </DocGrupo>
        </div>

        <div className="doc-modal-body">
          <div className="doc-modal-pane-wrap">
            {/* Clicking the gap below the text takes the cursor to the end of the
                document. Before it only focused, and if the last thing was a code
                block the cursor ended up inside it: you wanted to type normal
                text and kept typing code. */}
            <div className="doc-modal-editor-pane" onClick={(e) => { if (e.target === e.currentTarget) vaAlFinal(); }}>
              <div
                ref={bodyRef}
                className="doc-modal-content"
                contentEditable
                suppressContentEditableWarning
                spellCheck={true}
                onInput={(e)=>{ garantizaSalidaTrasCodigo(); commitBody(); refreshActive(); }}
                onKeyUp={refreshActive}
                onMouseUp={refreshActive}
                onKeyDown={onBodyKey}
                onPaste={onBodyPaste}
                onClick={onBodyClick}
              />
            </div>
            {/* Status bar, like Word's */}
            <div className="doc-status">
              <span>{active.words || 0} {window.t(active.words === 1 ? 'palabra' : 'palabras', active.words === 1 ? 'word' : 'words')}</span>
              <span className="doc-status-sep">·</span>
              <span>{active.chars || 0} {window.t('caracteres', 'characters')}</span>
              {active.size && (
                <>
                  <span className="doc-status-sep">·</span>
                  <span>{active.size} px</span>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Toolbar dropdowns (size, color, highlight) */}
      {pop && ReactDOM.createPortal(
        <>
          <div className="doc-link-overlay" onMouseDown={(e)=>{ e.preventDefault(); setPop(null); }}/>
          <div
            className="doc-tool-pop"
            style={{ position:'fixed', top: pop.top, left: pop.left }}
            onMouseDown={(e)=>{ e.preventDefault(); e.stopPropagation(); }}
          >
            {pop.kind === 'size' ? (
              <div className="doc-size-list">
                {DOC_FONT_SIZES.map(s => (
                  <button
                    key={s}
                    className={active.size === s ? 'active' : ''}
                    onClick={()=>{ applyFontSize(s); setPop(null); }}
                  >{s}</button>
                ))}
              </div>
            ) : pop.kind === 'font' ? (
              <div className="doc-menu-list">
                {DOC_FONTS.map(f => (
                  <button
                    key={f.n}
                    style={{ fontFamily: f.v || 'var(--font-body, inherit)' }}
                    onClick={()=>{ applyFontFamily(f.v); setPop(null); }}
                  >
                    {f.v ? f.n : (window.t('Del programa', 'App default'))}
                  </button>
                ))}
              </div>
            ) : pop.kind === 'lh' ? (
              <div className="doc-menu-list">
                {DOC_LINE_HEIGHTS.map(lh => (
                  <button key={lh} onClick={()=>{ applyLineHeight(lh); setPop(null); }}>
                    {lh.toFixed(2).replace(/\.?0+$/, '')}
                  </button>
                ))}
              </div>
            ) : pop.kind === 'lang' ? (
              <div className="doc-menu-list">
                {DOC_LANGS.map(l => (
                  <button
                    key={l.id}
                    className={active.langCodigo === l.id ? 'active' : ''}
                    onClick={()=>{ cambiaIdiomaCodigo(l.id); setPop(null); }}
                  >
                    {l.id === 'auto' ? window.t('Automático', 'Automatic') : l.id === 'plaintext' ? window.t('Texto sin colores', 'Plain text') : l.n}
                  </button>
                ))}
              </div>
            ) : (
              <>
                <div className="doc-pop-title">
                  {pop.kind === 'text'
                    ? (window.t('Color del texto', 'Text color'))
                    : (window.t('Resaltar', 'Highlight'))}
                </div>
                <div className="doc-color-grid">
                  {(pop.kind === 'text' ? DOC_TEXT_COLORS : DOC_MARK_COLORS).map(c => (
                    <button
                      key={c}
                      className="doc-color-swatch"
                      style={{
                        background: c === 'transparent' ? 'var(--paper)' : c,
                        borderColor: c === '#FFFFFF' || c === 'transparent' ? 'var(--line-soft)' : 'var(--line)',
                      }}
                      title={c === 'transparent' ? (window.t('Sin resaltado', 'No highlight')) : c}
                      onClick={()=>{
                        applyColor(pop.kind === 'text' ? 'foreColor' : 'hiliteColor', c);
                        setPop(null);
                      }}
                    >
                      {c === 'transparent' && (
                        <span className="material-symbols-rounded" style={{fontSize:13}}>format_color_reset</span>
                      )}
                    </button>
                  ))}
                </div>
                {/* Any color, not just the palette's. The ones above are
                    the everyday ones; this is for the rest: the application-wide color
                    panel (ColorPicker.jsx). Here it is applied
                    on pressing «Listo» and not while dragging, so as not to fill the
                    document's undo history with one color for every
                    pixel moved. */}
                <div className="doc-color-libre">
                  <button
                    ref={arcoDocRef}
                    className={`doc-color-ok ${panelDocAbierto ? 'abierto' : ''}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => setPanelDocAbierto(v => !v)}
                  >
                    <span className="doc-color-arco" aria-hidden="true" />
                    {window.t('Cualquier color…', 'Any colour…')}
                  </button>
                  {panelDocAbierto && window.PanelColorLibre && (
                    <window.PanelColorLibre
                      valor={pop.kind === 'text' ? '#1A1A1A' : '#FFF3A3'}
                      recientes={window.odiLeeRecientes ? window.odiLeeRecientes() : []}
                      ancla={arcoDocRef.current}
                      onVivo={(c) => { colorLibreRef.current = c; }}
                      onListo={(c) => {
                        colorLibreRef.current = c;
                        setPanelDocAbierto(false);
                        window.odiApuntaReciente && window.odiApuntaReciente(c);
                        aplicaColorLibre();
                      }}
                      onCancela={() => { colorLibreRef.current = null; setPanelDocAbierto(false); }}
                    />
                  )}
                </div>
              </>
            )}
          </div>
        </>,
        document.body
      )}

      {/* Floating link editor — appears right next to the selected text */}
      {linkMenu && ReactDOM.createPortal(
        <>
          <div className="doc-link-overlay" onMouseDown={(e)=>{ e.preventDefault(); setLinkMenu(null); }}/>
          <div
            className="doc-link-pop"
            style={{ position:'fixed', top: linkMenu.top, left: linkMenu.left }}
            onMouseDown={(e)=>e.stopPropagation()}
          >
            <span className="material-symbols-rounded" style={{fontSize:18, color:'var(--olive)'}}>link</span>
            <input
              ref={linkInputRef}
              className="doc-link-input"
              placeholder={window.t('Pega o escribe el enlace…', 'Paste or type the link…')}
              value={linkMenu.value}
              onChange={(e)=>setLinkMenu(m => ({ ...m, value: e.target.value }))}
              onKeyDown={(e)=>{
                if (e.key === 'Enter') { e.preventDefault(); applyLink(); }
                if (e.key === 'Escape') { e.preventDefault(); setLinkMenu(null); bodyRef.current?.focus(); }
              }}
            />
            {linkMenu.value && (
              <button className="doc-link-rm" title={window.t('Quitar enlace', 'Remove link')} onClick={removeLink}>
                <span className="material-symbols-rounded" style={{fontSize:17}}>link_off</span>
              </button>
            )}
            <button className="doc-link-ok" onClick={applyLink}>{window.t('Aplicar', 'Apply')}</button>
          </div>
        </>,
        document.body
      )}
    </div>
  );
}

window.DocModal = DocModal;
