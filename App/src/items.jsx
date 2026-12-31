// =====================================================
// Odinote — item renderers v4
// • Light mode = white-dominant
// • Columns: drop targets (items physically move IN); no internal picker
// • Board: vibrant category color + double-click rename in foot
// • Calendar: month view like Notion, Google or Apple, with photos per day
// =====================================================

function resolveMediaSrc(src) {
  if (!src) return '';
  if (src.startsWith('data:') || src.startsWith('http://') || src.startsWith('https://')) {
    return src;
  }
  if (src.startsWith('file:///') || src.includes(':/') || src.includes(':\\')) {
    const mediaMatch = src.match(/media\/[^/]+$/i);
    if (mediaMatch) {
      return `/vault-media/${mediaMatch[0]}`;
    }
  }
  if (src.startsWith('media/')) {
    // Stored relative to the project folder, so it must be prefixed with which
    // one. If unknown —at startup, before any is open— it is requested without
    // it and the server looks for it in the usual common pool.
    const carpeta = window.odiCarpetaProyecto;
    return carpeta ? `/vault-media/${encodeURIComponent(carpeta)}/${src}` : `/vault-media/${src}`;
  }
  if (src.startsWith('/vault-media/')) {
    return src;
  }
  return src;
}
window.resolveMediaSrc = resolveMediaSrc;

// Src to show for a media item: in the .exe the vault's local copy (srcLocal)
// is preferred so everything loads offline; on the web the remote src is used.
function displayMediaSrc(item) {
  if (window.electronAPI && item.srcLocal) return resolveMediaSrc(item.srcLocal);
  return resolveMediaSrc(item.src);
}
window.displayMediaSrc = displayMediaSrc;

// Node background respecting the theme: if the user did NOT pick a color, the
// node follows the theme (dark paper in dark mode) instead of staying fixed
// white. An explicitly chosen color (white included) is respected as is.
// A background color can come from two places: a name from the usual palette
// ("yellow", "sage") or a free color picked with the selector, stored as-is
// in hexadecimal. They are told apart by the hash sign.
function esColorLibre(c) {
  return typeof c === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(c);
}
window.esColorLibre = esColorLibre;

// Whether to ask for white or black text on top of a free color. Perceived
// brightness is used, not the channel average: the eye sees green as much
// lighter than blue, and with the average a vivid green came out "dark" and
// got white text, which can't be read on it.
function brilloDe(hex) {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.split('').map(x => x + x).join('');
  const n = parseInt(h.slice(0, 6), 16);
  if (!isFinite(n)) return 1;
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

// A hexadecimal with the requested transparency. Used in frames, which are
// not just another node: they are a box that groups others, and if painted
// opaque they cover what lies beneath, which is exactly what they were meant
// to surround.
function conAlfa(hex, alfa) {
  let h = String(hex || '').replace('#', '');
  if (h.length === 3) h = h.split('').map(x => x + x).join('');
  const n = parseInt(h.slice(0, 6), 16);
  if (!isFinite(n)) return hex;
  return 'rgba(' + ((n >> 16) & 255) + ', ' + ((n >> 8) & 255) + ', ' + (n & 255) + ', ' + alfa + ')';
}
window.conAlfa = conAlfa;

function nodeBg(item) {
  // A note nobody has coloured follows the theme: white in light, dark in dark
  // (GitHub discussion 21: new notes were a white flash in the dark theme).
  if (!item.color) return item.type === 'note' ? 'var(--nota)' : 'var(--paper)';
  // A free color is passed through untranslated: the name table doesn't know it
  // and would return white, so the chosen color would be lost.
  if (esColorLibre(item.color)) return item.color;
  return window.resolveStickyColor ? window.resolveStickyColor(item.color) : '#FFFFFF';
}
// Text color matching the background: no color → theme ink; dark background →
// white; chosen light background → fixed dark ink.
function nodeInk(item) {
  if (!item.color) return 'var(--ink)';
  if (esColorLibre(item.color)) return brilloDe(item.color) < 0.6 ? '#FFFFFF' : '#1A1A1A';
  const dark = ['olive','wine','dark','green','red','purple','navy','indigo','plum','forest','black'].includes(item.color);
  return dark ? '#FFFFFF' : '#1A1A1A';
}
window.nodeBg = nodeBg;
window.nodeInk = nodeInk;

// Fallback chain if an image fails to load:
// 1) the vault's local copy failed → try the original remote URL
// 2) the Drive lh3 URL failed (permission still propagating) → try the thumbnails endpoint
function driveImageFallback(e) {
  const img = e.currentTarget || e.target;
  if (!img) return;
  const remote = img.dataset.remoteSrc;
  if (remote && !img.dataset.odiTriedRemote && img.src !== remote && !img.src.startsWith('https://lh3.') && !img.src.startsWith('https://drive.google.com/thumbnail')) {
    img.dataset.odiTriedRemote = '1';
    img.src = remote;
    return;
  }
  if (img.dataset.odiFallback) return;
  const m = (img.src || '').match(/^https:\/\/lh3\.googleusercontent\.com\/d\/([\w-]+)/);
  if (m) {
    img.dataset.odiFallback = '1';
    img.src = `https://drive.google.com/thumbnail?id=${m[1]}&sz=w2000`;
  }
}
window.driveImageFallback = driveImageFallback;

// Safety net: if a single node throws during render, show a small fallback for THAT node
// instead of blanking the whole app.
class NodeErrorBoundary extends React.Component {
  constructor(props) { super(props); this.state = { err: false }; }
  static getDerivedStateFromError() { return { err: true }; }
  componentDidCatch(e) { console.error('[Odinote] node render error:', e); }
  render() {
    if (this.state.err) {
      return (
        <div style={{ width:'100%', height:'100%', display:'grid', placeItems:'center', background:'var(--paper)', border:'1.5px solid var(--wine)', borderRadius:2, color:'var(--wine)', fontSize:11, fontWeight:600, padding:8, textAlign:'center' }}>
          ⚠ {window.t('Error al mostrar este nodo', 'Could not show this node')}
        </div>
      );
    }
    return this.props.children;
  }
}
window.NodeErrorBoundary = NodeErrorBoundary;

const COLOR_HEX_RESOLVED = {
  white: '#FFFFFF', cream: '#FEF7E0', sage: '#E8F0DA', rose: '#FBDFDD',
  stone: '#F5F4F6', mist: '#E1DFE3', olive: '#90B968', wine: '#E6544F',
  yellow: '#F7DA84', pink: '#FBDFDD', mint: '#E8F0DA', sky: '#F5F4F6',
  lavender: '#E6544F', lav: '#E6544F', coral: '#F7DA84', lime: '#E8F0DA',
  paper: '#FFFFFF',
};
const STICKY_COLORS_NEW = ['white','cream','sage','rose','stone','mist','olive','wine'];

// categorization palette — maps to user's 5-color palette
const CATEGORY_COLORS = ['red','orange','yellow','green','teal','blue','purple','pink'];
const CATEGORY_HEX = {
  red:    '#E6544F', orange: '#E6544F', yellow: '#F7DA84', green:  '#90B968',
  teal:   '#90B968', blue:   '#595459', purple: '#595459', pink:   '#E6544F',
};

function colorClass(c) {
  // A free color has no class. The white one is returned to avoid emitting a
  // class name with a hash sign, which isn't valid in CSS; the real background
  // is set by `nodeBg` inline.
  if (typeof c === 'string' && c.charAt(0) === '#') return 'white';
  const map = {
    yellow:'cream', pink:'rose', mint:'sage', sky:'stone',
    lavender:'wine', lav:'wine', coral:'cream', lime:'sage', paper:'white',
    green: 'olive', red: 'wine',
  };
  return map[c] || c || 'white';
}

// Extracts the text from content stored in several languages and ALWAYS
// returns a string. The second part is what matters: content people write is
// stored as {es, en} and nothing else, even though the interface has eleven
// languages. With the app in French, `titulo[lang]` doesn't exist, and any
// fallback like `titulo[lang] || titulo` ends up returning the whole object.
// React can't render an object: it throws error 31 and leaves the screen
// blank.
function pickLang(v, lang) {
  if (v == null) return '';
  if (typeof v === 'string') return v;
  // In the other nine languages, English before Spanish: it is more useful to
  // someone using the app in French. What people write is stored the same in
  // both, so this only changes what the app supplies (templates, default
  // titles).
  if (lang !== 'es') {
    if (v[lang]) return v[lang];
    // A text supplied by the app (the title of a new list) is stored as
    // { es, en } and in French showed up as "To-do". If the exact pair is in the
    // catalog it is translated; what people write matches none and stays as is.
    if (lang !== 'en' && window.odiTraduce && window.odiTraduce.fija && typeof v.es === 'string') {
      const t = window.odiTraduce.fija(lang, v.es, v.en);
      if (t) return t;
    }
    return v.en || v.es || '';
  }
  return v.es || v.en || '';
}
// Attached to window on purpose. It used to work only because Babel leaves
// functions loose in the global scope, which is an accident and not a contract.
window.pickLang = pickLang;

// ──────────────── NOTE ────────────────
// ── When entering edit mode, the cursor goes inside ──
//
// Found while testing the app: a note was added, it entered writing mode on
// its own… and what was typed appeared nowhere. You had to click inside
// before typing.
//
// The reason: after EVERY selection change, at 50 ms, the canvas gives focus
// to an invisible field that exists only so Ctrl+V can paste images — unless
// something editable already has focus. The new node entered writing mode
// but nobody gave it focus, so the invisible field kept it and what was typed
// went there, where it can't be seen. The same happened when entering with
// the "Edit" button, which on mobile is the only way to do it.
//
// Now the node itself takes focus when entering edit mode, so the invisible
// field no longer takes it away. If it was entered by double-clicking a word,
// that selection is respected; otherwise the cursor goes to the END. This has
// to be checked before focusing: on focus, Chrome puts the cursor at the
// start, and the first version mistook that for a cursor placed on purpose.
// A loose cursor inside doesn't count either: it is left by the click that
// selected the node.
//
// selectAll: for when what is written is only the sample text the node is
// born with ("Título Grande"). There what is typed has to REPLACE it, not go
// after it: while testing, a new title ended up saying "Título GrandeMi título".
function usaCursorAlEditar(ref, editing, seleccionarTodo) {
  React.useEffect(() => {
    if (!editing || !ref.current) return;
    const el = ref.current;
    if (!el.isContentEditable) return;
    if (el.contains(document.activeElement)) return;
    const sel = window.getSelection();
    const palabra = sel && sel.rangeCount && !sel.isCollapsed && el.contains(sel.anchorNode)
      ? sel.getRangeAt(0).cloneRange()
      : null;
    el.focus();
    const r = palabra || document.createRange();
    if (!palabra) { r.selectNodeContents(el); if (!seleccionarTodo) r.collapse(false); }
    const s2 = window.getSelection();
    s2.removeAllRanges();
    s2.addRange(r);
  }, [editing]);
}

// Rich text via contentEditable + execCommand (per-selection styling)
function NoteItem({ item, lang, editing, onUpdate }) {
  const cls = colorClass(item.color || 'white');
  const text = pickLang(item.content, lang);
  const bg = window.nodeBg(item);
  const textColor = window.nodeInk(item);
  const ref = React.useRef(null);
  usaCursorAlEditar(ref, editing);

  // Ensure every <pre> has an editable <p> sibling after it (so user can click below)
  const ensureTrailingParagraph = (root) => {
    if (!root) return false;
    let changed = false;
    root.querySelectorAll('pre').forEach(pre => {
      const next = pre.nextElementSibling;
      if (!next || next.tagName !== 'P') {
        const p = document.createElement('p');
        p.appendChild(document.createElement('br'));
        pre.parentNode.insertBefore(p, pre.nextSibling);
        changed = true;
      }
    });
    return changed;
  };

  // Set HTML once when entering edit mode / item changes
  React.useEffect(() => {
    if (!ref.current) return;
    if (ref.current.innerHTML !== (text || '')) {
      ref.current.innerHTML = text || '';
    }
    // Always guarantee a free <p> after every code block
    if (ensureTrailingParagraph(ref.current) && editing) {
      onUpdate({ content: { es: ref.current.innerHTML, en: ref.current.innerHTML } });
    }
    // Syntax highlight code blocks (only when NOT editing, to avoid cursor jumps)
    if (!editing && window.hljs) {
      ref.current.querySelectorAll('pre code').forEach(el => {
        if (!el.textContent.trim()) return; // skip empty code blocks to prevent highlight.js warning
        try {
          if (!el.dataset.highlighted) {
            el.textContent = el.textContent; // Strip existing HTML spans to prevent warnings
            window.hljs.highlightElement(el);
          }
        } catch {}
      });
    }
  // eslint-disable-next-line
  }, [editing, item.id, text]);

  // Re-highlight on blur (when user finishes editing a code block)
  const reHighlight = () => {
    if (!ref.current || !window.hljs) return;
    ref.current.querySelectorAll('pre code').forEach(el => {
      if (!el.textContent.trim()) return;
      try {
        delete el.dataset.highlighted;
        el.className = el.className.replace(/\bhljs\b[^\s]*/g, '').trim();
        el.textContent = el.textContent; // Strip existing HTML spans to prevent warnings
        window.hljs.highlightElement(el);
      } catch {}
    });
  };

  const onInput = () => {
    if (!ref.current) return;
    // Always keep a free paragraph after any <pre> so the user can click below
    ensureTrailingParagraph(ref.current);
    onUpdate({ content: { es: ref.current.innerHTML, en: ref.current.innerHTML } });
  };

  // Live highlight code blocks while preserving caret
  const liveHighlight = () => {
    if (!ref.current || !window.hljs) return;
    const sel = window.getSelection();
    let caretOffset = null;
    let activeCode = null;
    if (sel && sel.rangeCount) {
      let node = sel.anchorNode;
      while (node && node !== ref.current && !(node.tagName === 'CODE' && node.parentNode?.tagName === 'PRE')) {
        node = node.parentNode;
      }
      if (node && node.tagName === 'CODE') {
        activeCode = node;
        // compute caret offset as plain text position
        const range = sel.getRangeAt(0);
        const pre = range.cloneRange();
        pre.selectNodeContents(node);
        pre.setEnd(range.endContainer, range.endOffset);
        caretOffset = pre.toString().length;
      }
    }
    ref.current.querySelectorAll('pre code').forEach(el => {
      if (!el.textContent.trim()) return;
      try {
        delete el.dataset.highlighted;
        el.className = el.className.replace(/\bhljs\b[^\s]*|\blanguage-[^\s]+/g, '').trim();
        el.textContent = el.textContent; // Strip existing HTML spans to prevent warnings
        window.hljs.highlightElement(el);
      } catch {}
    });
    if (activeCode && caretOffset != null) {
      // restore caret by walking text nodes
      const walker = document.createTreeWalker(activeCode, NodeFilter.SHOW_TEXT);
      let total = 0, target = null, targetOffset = 0;
      let n;
      while ((n = walker.nextNode())) {
        const len = n.nodeValue.length;
        if (total + len >= caretOffset) {
          target = n; targetOffset = caretOffset - total; break;
        }
        total += len;
      }
      if (target) {
        const range = document.createRange();
        range.setStart(target, Math.min(targetOffset, target.nodeValue.length));
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
      }
    }
  };

  // Throttle highlighting to avoid breaking typing flow
  const highlightTimer = React.useRef(null);
  const scheduleHighlight = () => {
    if (highlightTimer.current) clearTimeout(highlightTimer.current);
    highlightTimer.current = setTimeout(liveHighlight, 350);
  };

  React.useEffect(() => {
    if (!ref.current) return;
    // While dragging/resizing we don't recalculate: this effect used to revert
    // the height on every frame, which is why the note "only stretched
    // horizontally".
    if (document.body.classList.contains('odi-busy')) return;
    const contentEl = ref.current;
    const origHeight = contentEl.style.height;
    contentEl.style.height = 'auto';
    const naturalHeight = contentEl.scrollHeight;
    contentEl.style.height = origHeight;
    const totalHeight = Math.max(80, Math.round(naturalHeight + 3));
    // With a manually set height we respect that size, but we DO grow if the text
    // no longer fits (e.g. when raising the size with the A+ buttons). We never
    // shrink, so as not to undo the chosen height.
    if (item.manualH) {
      if (totalHeight > (item.h || 0)) onUpdate({ h: totalHeight });
      return;
    }
    if (Math.abs((item.h || 0) - totalHeight) > 3) {
      onUpdate({ h: totalHeight });
    }
  // eslint-disable-next-line
  }, [item.content, editing, item.h, lang, item.manualH, item.textScale]);

  if (editing) {
    return (
      <div className={`note c-${cls}`} style={{width:'100%', height:'100%'}}>
        <div className="item-card" style={{ background: bg }}>
          <div
            ref={ref}
            className="note-edit rich"
            style={{ fontSize: `calc(13.5px * var(--node-scale, 1) * var(--vista-escala, ${item.textScale || 1}))` }}
            contentEditable
            suppressContentEditableWarning
            spellCheck={true}
            data-placeholder={window.t('Escribe tu nota…', 'Write your note…')}
            onInput={(e) => { onInput(); scheduleHighlight(); }}
            onBlur={reHighlight}
            onClick={(e)=>e.stopPropagation()}
            onMouseDown={(e)=>e.stopPropagation()}
            onKeyDown={(e)=>{
              if (e.key === 'Tab') {
                const sel = window.getSelection();
                if (sel && sel.rangeCount) {
                  let node = sel.anchorNode;
                  while (node && node !== ref.current && node.tagName !== 'PRE') {
                    node = node.parentNode;
                  }
                  if (node && node.tagName === 'PRE') {
                    e.preventDefault();
                    const range = sel.getRangeAt(0);
                    
                    if (!range.collapsed) {
                      // Selection exists: indent or unindent all selected lines
                      const selectedText = range.toString();
                      let processedText = '';
                      if (e.shiftKey) {
                        // Shift+Tab: remove up to 4 spaces from start of each line
                        processedText = selectedText.split('\n').map(line => line.replace(/^ {1,4}/, '')).join('\n');
                      } else {
                        // Tab: add 4 spaces to start of each line
                        processedText = selectedText.split('\n').map(line => '    ' + line).join('\n');
                      }
                      range.deleteContents();
                      const textNode = document.createTextNode(processedText);
                      range.insertNode(textNode);
                      
                      // Select the new text
                      const newRange = document.createRange();
                      newRange.selectNodeContents(textNode);
                      sel.removeAllRanges();
                      sel.addRange(newRange);
                    } else {
                      // No selection (collapsed cursor)
                      if (e.shiftKey) {
                        // Shift+Tab: unindent (remove up to 4 spaces before or after the cursor)
                        const startNode = range.startContainer;
                        const startOffset = range.startOffset;
                        if (startNode.nodeType === Node.TEXT_NODE) {
                          const textBefore = startNode.textContent.substring(0, startOffset);
                          const matchBefore = textBefore.match(/ {1,4}$/);
                          if (matchBefore) {
                            const numSpaces = matchBefore[0].length;
                            const newRange = document.createRange();
                            newRange.setStart(startNode, startOffset - numSpaces);
                            newRange.setEnd(startNode, startOffset);
                            sel.removeAllRanges();
                            sel.addRange(newRange);
                            newRange.deleteContents();
                          } else {
                            const textAfter = startNode.textContent.substring(startOffset);
                            const matchAfter = textAfter.match(/^ {1,4}/);
                            if (matchAfter) {
                              const numSpaces = matchAfter[0].length;
                              const newRange = document.createRange();
                              newRange.setStart(startNode, startOffset);
                              newRange.setEnd(startNode, startOffset + numSpaces);
                              sel.removeAllRanges();
                              sel.addRange(newRange);
                              newRange.deleteContents();
                            }
                          }
                        }
                      } else {
                        // Tab: insert 4 spaces at cursor
                        const spaces = '    ';
                        range.deleteContents();
                        const textNode = document.createTextNode(spaces);
                        range.insertNode(textNode);
                        
                        const r2 = document.createRange();
                        r2.setStartAfter(textNode);
                        r2.collapse(true);
                        sel.removeAllRanges();
                        sel.addRange(r2);
                      }
                    }
                    ref.current.dispatchEvent(new Event('input', { bubbles: true }));
                    onInput();
                    scheduleHighlight();
                    return;
                  }
                }
              }
              if (e.key === 'Escape') { e.target.blur(); return; }

              // Exit blockquote/heading/pre on backspace when empty
              if (e.key === 'Backspace') {
                const sel = window.getSelection();
                if (sel && sel.isCollapsed && sel.anchorOffset === 0) {
                  let node = sel.anchorNode;
                  let liNode = sel.anchorNode;
                  while (liNode && liNode !== ref.current && liNode.tagName !== 'LI') {
                    liNode = liNode.parentNode;
                  }
                  if (liNode && liNode.tagName === 'LI') {
                    e.preventDefault();
                    const list = liNode.parentNode;
                    const p = document.createElement('p');
                    p.innerHTML = liNode.innerHTML || '<br>';
                    if (list.children.length === 1) {
                      list.parentNode.replaceChild(p, list);
                    } else {
                      list.parentNode.insertBefore(p, list.nextSibling);
                      liNode.remove();
                    }
                    const range = document.createRange();
                    range.selectNodeContents(p);
                    range.collapse(true);
                    sel.removeAllRanges();
                    sel.addRange(range);
                    ref.current.dispatchEvent(new Event('input', { bubbles: true }));
                    return;
                  }
                  while (node && node !== ref.current && !['BLOCKQUOTE','H1','H2','PRE'].includes(node.tagName)) {
                    node = node.parentNode;
                  }
                  if (node && node !== ref.current) {
                    // If the block has no content, remove the whole block
                    if (!node.textContent.trim()) {
                      e.preventDefault();
                      const p = document.createElement('p');
                      p.appendChild(document.createElement('br'));
                      node.parentNode.replaceChild(p, node);
                      const range = document.createRange();
                      range.setStart(p, 0);
                      range.collapse(true);
                      sel.removeAllRanges();
                      sel.addRange(range);
                      ref.current.dispatchEvent(new Event('input', { bubbles: true }));
                    } else if (node.tagName !== 'PRE') {
                      e.preventDefault();
                      document.execCommand('formatBlock', false, 'P');
                      ref.current.dispatchEvent(new Event('input', { bubbles: true }));
                    }
                  }
                }
              }
              // Enter inside PRE: always insert a newline of code (intuitive).
              // To exit the block, click the free paragraph below or press ArrowDown.
              if (e.key === 'Enter') {
                const sel = window.getSelection();
                if (sel && sel.isCollapsed) {
                  let node = sel.anchorNode;
                  while (node && node !== ref.current && node.tagName !== 'PRE') {
                    node = node.parentNode;
                  }
                  if (node && node.tagName === 'PRE') {
                    e.preventDefault();
                    const range = sel.getRangeAt(0);
                    range.deleteContents();
                    // Detect if caret is at the end of the code block. If so we need
                    // to insert TWO newlines (and place caret between them) because
                    // a trailing single \n is invisible in pre/contenteditable.
                    const probe = document.createRange();
                    probe.selectNodeContents(node);
                    probe.setStart(range.endContainer, range.endOffset);
                    const atEnd = probe.toString().replace(/\s+$/, '') === '';
                    const nl = document.createTextNode('\n');
                    range.insertNode(nl);
                    if (atEnd) {
                      const trail = document.createTextNode('\n');
                      nl.parentNode.insertBefore(trail, nl.nextSibling);
                    }
                    const r2 = document.createRange();
                    r2.setStartAfter(nl);
                    r2.collapse(true);
                    sel.removeAllRanges();
                    sel.addRange(r2);
                    ref.current.dispatchEvent(new Event('input', { bubbles: true }));
                    return;
                  }
                  // Enter on empty blockquote/heading line exits it
                  if (!e.shiftKey) {
                    let bnode = sel.anchorNode;
                    while (bnode && bnode !== ref.current && !['BLOCKQUOTE','H1','H2'].includes(bnode.tagName)) {
                      bnode = bnode.parentNode;
                    }
                    if (bnode && bnode !== ref.current && (bnode.textContent || '').trim() === '') {
                      e.preventDefault();
                      document.execCommand('formatBlock', false, 'P');
                      ref.current.dispatchEvent(new Event('input', { bubbles: true }));
                    }
                  }
                }
              }
              // Arrow Down at end of pre → exit
              if (e.key === 'ArrowDown') {
                const sel = window.getSelection();
                if (sel && sel.isCollapsed) {
                  let node = sel.anchorNode;
                  while (node && node !== ref.current && node.tagName !== 'PRE') {
                    node = node.parentNode;
                  }
                  if (node && node.tagName === 'PRE' && !node.nextSibling) {
                    e.preventDefault();
                    const p = document.createElement('p');
                    p.appendChild(document.createElement('br'));
                    node.parentNode.appendChild(p);
                    const range = document.createRange();
                    range.setStart(p, 0);
                    range.collapse(true);
                    sel.removeAllRanges();
                    sel.addRange(range);
                    ref.current.dispatchEvent(new Event('input', { bubbles: true }));
                  }
                }
              }
            }}
            style={{ color: textColor }}
          />
        </div>
      </div>
    );
  }

  // Read-only render — HTML content with syntax highlight
  return (
    <div className={`note c-${cls}`} style={{width:'100%', height:'100%'}}>
      <div className="item-card" style={{ background: bg }}>
        <div
          ref={ref}
          className="note-inner rich"
          style={{ color: textColor, fontSize: `calc(13.5px * var(--node-scale, 1) * var(--vista-escala, ${item.textScale || 1}))` }}
        />
      </div>
    </div>
  );
}

// ──────────────── CAPTION ("leyenda" — shared rich text) ────────────────
// A small contentEditable used by image/link/board/comment/calendar/audio nodes.
// Stores HTML in item.caption[lang] and reports focus/blur so the reduced
// caption format sidebar (Color/H1/B/I/S/U) can show next to it.
function NodeCaption({ item, lang, onUpdate, className, placeholder, style, autoGrow }) {
  const ref = React.useRef(null);
  const focusedRef = React.useRef(false);
  const html = (item.caption && item.caption[lang]) || '';

  // Keep current height / latest onUpdate in refs so the ResizeObserver isn't stale
  const itemHRef = React.useRef(item.h); itemHRef.current = item.h;
  const onUpdateRef = React.useRef(onUpdate); onUpdateRef.current = onUpdate;

  React.useEffect(() => {
    if (!ref.current) return;
    if (!focusedRef.current && ref.current.innerHTML !== html) {
      ref.current.innerHTML = html;
    }
  }, [html, lang]);

  // Grow / shrink the NODE so the caption expands downward instead of being squashed.
  React.useEffect(() => {
    if (!autoGrow || !ref.current || typeof ResizeObserver === 'undefined') return;
    const el = ref.current;
    let last = null;
    const ro = new ResizeObserver(() => {
      const h = el.offsetHeight;
      if (last == null) { last = h; return; }      // ignore the initial measurement
      const delta = h - last;
      if (Math.abs(delta) >= 1) {
        last = h;
        onUpdateRef.current({ h: Math.max(40, Math.round((itemHRef.current || 0) + delta)) });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [autoGrow]);

  const commit = () => {
    if (!ref.current) return;
    onUpdate({ caption: { es: ref.current.innerHTML, en: ref.current.innerHTML } });
  };

  return (
    <div
      ref={ref}
      className={`node-caption rich-caption${className ? ' ' + className : ''}`}
      style={{ ...(style || {}), ...(item.captionSize ? { fontSize: `${item.captionSize}px` } : {}) }}
      contentEditable
      suppressContentEditableWarning
      spellCheck={true}
      data-placeholder={placeholder || (window.t('Añade una leyenda…', 'Add a caption…'))}
      onInput={commit}
      onClick={(e)=>e.stopPropagation()}
      onMouseDown={(e)=>e.stopPropagation()}
      onDoubleClick={(e)=>e.stopPropagation()}
      onFocus={()=>{ focusedRef.current = true; if (window.__odiCaptionFocus) window.__odiCaptionFocus(item.id); }}
      onBlur={()=>{ focusedRef.current = false; commit(); if (window.__odiCaptionBlur) window.__odiCaptionBlur(item.id); }}
      onKeyDown={(e)=>{ if (e.key === 'Escape') { e.preventDefault(); e.target.blur(); } }}
    />
  );
}

// ──────────────── IMAGE ────────────────
function ImageItem({ item, lang, onUpdate, callbacks }) {
  const cb = callbacks || {};
  const fileRef = React.useRef(null);
  const hasImage = !!item.src;
  const bg = window.nodeBg(item);
  const [naturalRatio, setNaturalRatio] = React.useState(null);
  const onUpdateRef = React.useRef(onUpdate);
  React.useEffect(() => { onUpdateRef.current = onUpdate; }, [onUpdate]);
  const itemWRef = React.useRef(item.w);
  React.useEffect(() => { itemWRef.current = item.w; }, [item.w]);

  const loadFile = (file) => {
    if (!file || !file.type.startsWith('image/')) return false;
    const reader = new FileReader();
    reader.onload = () => {
      const src = reader.result;
      const img = new Image();
      const rutaOrigen = window.rutaDeArchivo ? window.rutaDeArchivo(file) : null;
      img.onload = () => {
        const ratio = img.naturalWidth / img.naturalHeight;
        setNaturalRatio(ratio);
        const w = itemWRef.current || 260;
        onUpdateRef.current({ src, w, h: Math.max(60, Math.round(w / ratio)), naturalRatio: ratio, rutaOrigen });
      };
      img.onerror = () => onUpdateRef.current({ src, rutaOrigen });
      img.src = src;
    };
    reader.readAsDataURL(file);
    return true;
  };

  const onPick = (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    loadFile(f);
    e.target.value = '';
  };

  React.useEffect(() => {
    if (item._triggerImagePick) {
      fileRef.current?.click();
      onUpdate({ _triggerImagePick: false });
    }
  }, [item._triggerImagePick]);

  const crop = item.crop || { x: 0, y: 0, w: 100, h: 100 };
  const isCropping = cb.croppingId === item.id;

  const startCropDrag = (e, handle) => {
    e.stopPropagation();
    e.preventDefault();

    const startX = e.clientX;
    const startY = e.clientY;
    
    const imgFrame = e.currentTarget.parentElement;
    if (!imgFrame) return;
    const rect = imgFrame.getBoundingClientRect();

    const initialCrop = { ...crop };

    const onMove = (ev) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;

      const dpX = (dx / rect.width) * 100;
      const dpY = (dy / rect.height) * 100;

      let newX = initialCrop.x;
      let newY = initialCrop.y;
      let newW = initialCrop.w;
      let newH = initialCrop.h;

      if (handle === 'tl') {
        newX = Math.max(0, Math.min(initialCrop.x + initialCrop.w - 10, initialCrop.x + dpX));
        newW = initialCrop.x + initialCrop.w - newX;
        newY = Math.max(0, Math.min(initialCrop.y + initialCrop.h - 10, initialCrop.y + dpY));
        newH = initialCrop.y + initialCrop.h - newY;
      } else if (handle === 'tr') {
        newW = Math.max(10, Math.min(100 - initialCrop.x, initialCrop.w + dpX));
        newY = Math.max(0, Math.min(initialCrop.y + initialCrop.h - 10, initialCrop.y + dpY));
        newH = initialCrop.y + initialCrop.h - newY;
      } else if (handle === 'bl') {
        newX = Math.max(0, Math.min(initialCrop.x + initialCrop.w - 10, initialCrop.x + dpX));
        newW = initialCrop.x + initialCrop.w - newX;
        newH = Math.max(10, Math.min(100 - initialCrop.y, initialCrop.h + dpY));
      } else if (handle === 'br') {
        newW = Math.max(10, Math.min(100 - initialCrop.x, initialCrop.w + dpX));
        newH = Math.max(10, Math.min(100 - initialCrop.y, initialCrop.h + dpY));
      } else if (handle === 't') {
        newY = Math.max(0, Math.min(initialCrop.y + initialCrop.h - 10, initialCrop.y + dpY));
        newH = initialCrop.y + initialCrop.h - newY;
      } else if (handle === 'b') {
        newH = Math.max(10, Math.min(100 - initialCrop.y, initialCrop.h + dpY));
      } else if (handle === 'l') {
        newX = Math.max(0, Math.min(initialCrop.x + initialCrop.w - 10, initialCrop.x + dpX));
        newW = initialCrop.x + initialCrop.w - newX;
      } else if (handle === 'r') {
        newW = Math.max(10, Math.min(100 - initialCrop.x, initialCrop.w + dpX));
      } else if (handle === 'move') {
        // Drag the whole crop area without changing its size
        newX = Math.max(0, Math.min(100 - initialCrop.w, initialCrop.x + dpX));
        newY = Math.max(0, Math.min(100 - initialCrop.h, initialCrop.y + dpY));
      }

      // Silently: inside the crop nothing is an undo step yet. The whole step
      // (chosen area and box) is recorded by Canvas when Done is pressed;
      // otherwise Ctrl+Z left the old box with the new crop and the photo
      // stretched.
      (cb.resizeItemSilent && !item._inColumn ? (p) => cb.resizeItemSilent(item.id, p) : onUpdate)({
        crop: {
          x: parseFloat(newX.toFixed(2)),
          y: parseFloat(newY.toFixed(2)),
          w: parseFloat(newW.toFixed(2)),
          h: parseFloat(newH.toFixed(2))
        }
      });
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };
  
  // ── The image fills its box, even if that distorts it ──
  //
  // Before, if the box didn't have the image's proportion, the image kept its
  // own, centered, and left empty bands: you stretched a square photo into an
  // elongated one and the only thing that grew was the gap around it. There was
  // no way to distort it on purpose.
  //
  // Now the image takes up the whole box: stretching it stretches it. To give it
  // back its proportion there is the "Fit" button in the side bar, which fits
  // the box to the image's real shape (cropped, if it is).
  //
  // Images added from the app are born with the box already at their
  // proportion, so almost none of the existing ones change: only the ones
  // someone had stretched, which are exactly the ones that had a gap.
  const frameW = '100%';
  const frameH = '100%';
  const frameLeft = '0px';
  const frameTop = '0px';

  return (
    <div className={`image-card${hasImage ? '' : ' empty'}`} style={{width:'100%', height:'100%'}}>
      <div className="item-card" style={{ backgroundColor: hasImage ? 'transparent' : bg }}>
        {hasImage ? (
          <div
            className="image-frame"
            style={{ width: frameW, height: frameH, overflow: 'hidden', position: 'absolute', left: frameLeft, top: frameTop }}
            onDoubleClick={(e)=>{ e.stopPropagation(); if (!isCropping) fileRef.current?.click(); }}
          >
            <img
              src={displayMediaSrc(item)}
              data-remote-src={/^https?:\/\//.test(item.src || '') ? item.src : undefined}
              draggable={false}
              onError={driveImageFallback}
              onLoad={(e) => {
                const img = e.currentTarget;
                if (img.naturalWidth && img.naturalHeight) {
                  const ratio = img.naturalWidth / img.naturalHeight;
                  setNaturalRatio(ratio);
                  if (item.naturalRatio !== ratio) {
                    onUpdate({ naturalRatio: ratio });
                  }
                }
              }}
              style={{
                position: 'absolute',
                width: isCropping ? '100%' : `${(100 / crop.w) * 100}%`,
                height: isCropping ? '100%' : `${(100 / crop.h) * 100}%`,
                left: isCropping ? 0 : `${(-crop.x / crop.w) * 100}%`,
                top: isCropping ? 0 : `${(-crop.y / crop.h) * 100}%`,
                objectFit: 'fill',
                pointerEvents: 'none',
                transform: `${item.flipH ? 'scaleX(-1) ' : ''}${item.flipV ? 'scaleY(-1)' : ''}`.trim() || undefined
              }}
            />
            {isCropping && (
              <>
                {/* Semi-transparent white mask layers */}
                <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: `${crop.y}%`, background: 'rgba(0,0,0,0.45)', pointerEvents: 'none' }} />
                <div style={{ position: 'absolute', top: `${crop.y + crop.h}%`, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.45)', pointerEvents: 'none' }} />
                <div style={{ position: 'absolute', top: `${crop.y}%`, left: 0, width: `${crop.x}%`, height: `${crop.h}%`, background: 'rgba(0,0,0,0.45)', pointerEvents: 'none' }} />
                <div style={{ position: 'absolute', top: `${crop.y}%`, left: `${crop.x + crop.w}%`, right: 0, height: `${crop.h}%`, background: 'rgba(0,0,0,0.45)', pointerEvents: 'none' }} />

                {/* The area that stays: dragged to move the crop without changing its
                    size. With the thirds grid inside, as in the phone's photo
                    editor. */}
                <div
                  className="crop-area"
                  onMouseDown={(e) => startCropDrag(e, 'move')}
                  title={window.t('Arrastra para mover el recorte', 'Drag to move the crop area')}
                  style={{ left: `${crop.x}%`, top: `${crop.y}%`, width: `${crop.w}%`, height: `${crop.h}%` }}
                >
                  <i className="crop-tercio v1" /><i className="crop-tercio v2" />
                  <i className="crop-tercio h1" /><i className="crop-tercio h2" />
                </div>

                {/* The handles: L-shaped corners and bars on the sides. They used to be
                    four little 12 px squares that were barely visible. The look is in
                    styles.css (.crop-handle). */}
                {[
                  ['tl', crop.x, crop.y], ['tr', crop.x + crop.w, crop.y],
                  ['bl', crop.x, crop.y + crop.h], ['br', crop.x + crop.w, crop.y + crop.h],
                  ['t', crop.x + crop.w / 2, crop.y], ['b', crop.x + crop.w / 2, crop.y + crop.h],
                  ['l', crop.x, crop.y + crop.h / 2], ['r', crop.x + crop.w, crop.y + crop.h / 2],
                ].map(([h, px, py]) => (
                  <div
                    key={h}
                    className={`crop-handle ${h}`}
                    onMouseDown={(e) => startCropDrag(e, h)}
                    style={{ left: `${px}%`, top: `${py}%` }}
                  />
                ))}

              </>
            )}
            {!isCropping && (
              <button
                className="image-change-btn"
                onClick={(e)=>{ e.stopPropagation(); fileRef.current?.click(); }}
                onMouseDown={(e)=>e.stopPropagation()}
                title={window.t('Cambiar imagen', 'Change image')}
              >
                <span className="material-symbols-rounded">swap_horiz</span>
              </button>
            )}
          </div>
        ) : item.bg ? (
          <div
            className="image-frame image-mood"
            style={{ background: item.bg }}
            onDoubleClick={(e)=>{ e.stopPropagation(); fileRef.current?.click(); }}
          >
            {item.content && <div className="image-mood-caption">{pickLang(item.content, lang)}</div>}
          </div>
        ) : (
          <div
            className="image-empty"
            onClick={(e)=>{ e.stopPropagation(); fileRef.current?.click(); }}
          >
            <span className="material-symbols-rounded">add_photo_alternate</span>
            <span style={{fontSize:11, fontWeight: 600, textAlign:'center', lineHeight:1.3}}>
              {window.t('Clic · pegar · soltar imagen', 'Click · paste · drop image')}
            </span>
          </div>
        )}
        {/* The caption goes OUTSIDE the image frame on purpose. Inside, it
            overlapped the photo, and the frame has overflow:hidden, so it
            couldn't be pulled out with CSS alone either: it got clipped. Down
            here it has its own strip and the image is seen whole. */}
        {item.showCaption && (
          <NodeCaption item={item} lang={lang} onUpdate={onUpdate} className="image-caption"/>
        )}
        <input ref={fileRef} type="file" accept="image/*" style={{display:'none'}} onChange={onPick}/>
      </div>
    </div>
  );
}

// ──────────────── LINK ────────────────
// The address as typed may not carry "https://" ("example.com"). The card
// already rendered fine (parseLink adds it), but "Open" passed the text as is
// to window.open, which takes it for a path within the app itself: on the
// phone it opened https://localhost/example.com and on the PC the local
// server. With its own scheme (https:, mailto:…) it is left as is.
function urlParaAbrir(url) {
  const u = String(url || '').trim();
  return /^[a-z][a-z0-9+.-]*:/i.test(u) ? u : 'https://' + u;
}

function parseLink(url) {
  if (!url) return null;
  let u = url.trim();
  if (!u) return null;
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  try {
    const parsed = new URL(u);
    const host = parsed.hostname.replace(/^www\./, '');
    let yt = null;
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') yt = parsed.searchParams.get('v');
    else if (host === 'youtu.be') yt = parsed.pathname.slice(1);
    if (yt) return { kind: 'youtube', host: 'youtube.com', url: u, thumb: `https://i.ytimg.com/vi/${yt}/hqdefault.jpg`, title: 'YouTube · ' + yt, favicon: 'https://www.google.com/s2/favicons?domain=youtube.com&sz=32' };
    if (host === 'vimeo.com')           return { kind: 'vimeo',   host, url: u, title: 'Vimeo',   favicon: 'https://www.google.com/s2/favicons?domain=vimeo.com&sz=32' };
    if (host === 'open.spotify.com' || host === 'spotify.com')
                                        return { kind: 'spotify', host, url: u, title: 'Spotify', favicon: 'https://www.google.com/s2/favicons?domain=spotify.com&sz=32' };
    return {
      kind: 'generic', host, url: u,
      title: parsed.pathname === '/' ? host : (parsed.pathname.split('/').filter(Boolean).pop() || host),
      favicon: `https://www.google.com/s2/favicons?domain=${host}&sz=32`,
    };
  } catch { return null; }
}

// link-preview metadata cache (sessions)
const LINK_META_CACHE = {};
async function fetchLinkMeta(url) {
  if (LINK_META_CACHE[url]) return LINK_META_CACHE[url];
  try {
    // Abort if the preview API takes too long so the UI doesn't feel stuck
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 7000);
    const res = await fetch(`https://api.microlink.io/?url=${encodeURIComponent(url)}`, { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) throw new Error('http ' + res.status);
    const json = await res.json();
    if (json.status !== 'success') return null;
    const d = json.data || {};
    const meta = {
      title: d.title || '',
      description: d.description || '',
      image: d.image?.url || null,
      logo: d.logo?.url || null,
      publisher: d.publisher || '',
    };
    LINK_META_CACHE[url] = meta;
    // Preload the image so it appears instantly once metadata arrives
    if (meta.image) { const im = new Image(); im.src = meta.image; }
    return meta;
  } catch (e) {
    return null;
  }
}

// Extract YouTube video id from a URL (supports youtube.com, music.youtube.com, youtu.be)
function extractYouTubeId(url) {
  if (!url) return null;
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, '');
    if (host === 'youtu.be') return u.pathname.slice(1).split('/')[0] || null;
    if (host.endsWith('youtube.com')) return u.searchParams.get('v');
  } catch { }
  return null;
}

function LinkItem({ item, lang, onUpdate, editing, onEndEdit }) {
  const hasUrl = !!item.url;
  const meta = hasUrl ? parseLink(item.url) : null;
  const [fetched, setFetched] = React.useState(null);
  const [playing, setPlaying] = React.useState(false);
  const bg = window.nodeBg(item);
  const isDarkBg = ['olive','wine','dark','green','red','purple'].includes(item.color);
  const showPreview = item.showPreview !== false;
  const showInfo = item.showInfo !== false;
  const showCaption = item.showCaption === true;
  const caption = (item.caption && item.caption[lang]) || '';
  const ytId = hasUrl ? extractYouTubeId(item.url) : null;
  const [loadingMeta, setLoadingMeta] = React.useState(false);
  const onUpdateRef = React.useRef(onUpdate);
  React.useEffect(() => { onUpdateRef.current = onUpdate; }, [onUpdate]);

  React.useEffect(() => {
    if (!hasUrl) { setFetched(null); setLoadingMeta(false); return; }
    if (meta?.thumb) { setFetched(null); setLoadingMeta(false); return; }
    let cancelled = false;
    setLoadingMeta(true);
    fetchLinkMeta(item.url).then(m => { if (!cancelled) { setFetched(m); setLoadingMeta(false); } });
    return () => { cancelled = true; };
  }, [item.url, hasUrl]);

  // Reset playback when URL changes
  React.useEffect(() => { setPlaying(false); }, [item.url]);

  if (!hasUrl || editing) {
    // Empty: the paste box and, below it, the services that are shown inside the
    // node (src/EnlaceServicio.jsx), so it's known that it can be done.
    const SERVICIOS = [['youtube', 'YouTube', 'youtube.com'], ['spotify', 'Spotify', 'spotify.com'], ['soundcloud', 'SoundCloud', 'soundcloud.com'], ['codepen', 'CodePen', 'codepen.io']];
    return (
      <div className="link-card empty enlace-vacio" style={{width:'100%', height:'100%'}}>
        <div className="item-card" style={{ background: bg, color: window.nodeInk(item) }}>
          <div className="link-edit-row">
            <span className="material-symbols-rounded link-prefix" style={{fontSize: 18, color:'var(--ink-3)'}}>link</span>
            <input
              className="link-input"
              autoFocus
              title={window.t('Enter para guardar · Esc para salir', 'Enter to save · Esc to exit')}
              placeholder={window.t('Pega un enlace…', 'Paste a link…')}
              value={item.url || ''}
              onClick={(e)=>e.stopPropagation()}
              onMouseDown={(e)=>e.stopPropagation()}
              onChange={(e)=>onUpdate({ url: e.target.value })}
              onBlur={(e)=>{
                // Apply the link and exit edit mode automatically — no Enter required
                const v = e.target.value.trim();
                // A YouTube, Spotify, SoundCloud or CodePen link takes the size of its card;
                // any other one, the usual one (290).
                const sv = v && window.OdiIncrusta ? window.OdiIncrusta.servicio(v) : null;
                const grow = !v ? { h: 104, _grewForUrl: false }
                  : sv ? { w: sv.tamano.w, h: sv.tamano.h, _grewForUrl: true }
                  : ((item.h || 0) < 200 ? { h: 290, _grewForUrl: true } : {});
                onUpdate({ url: v, _editing: false, ...grow });
                onEndEdit && onEndEdit();
              }}
              onKeyDown={(e)=>{
                if (e.key === 'Enter' || e.key === 'Escape') e.target.blur();
              }}
            />
          </div>
          <div className="enlace-vacio-servicios">
            <span>{window.t('Se ven dentro:', 'Play inside:')}</span>
            {SERVICIOS.map(([k, nombre, dominio]) => (
              <span key={k} className={`enlace-chip chip-${k}`}>
                <img src={`https://www.google.com/s2/favicons?domain=${dominio}&sz=64`} alt="" />
                {nombre}
              </span>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // YouTube, Spotify, SoundCloud and CodePen: their own card. Any other web
  // page, the usual one (further below).
  const servicioDeEnlace = showPreview && window.OdiIncrusta && window.EnlaceServicio ? window.OdiIncrusta.servicio(item.url) : null;
  if (servicioDeEnlace) {
    return (
      <div className="link-card link-servicio" style={{width:'100%', height:'100%'}}>
        <div className="item-card svc-card">
          <window.EnlaceServicio item={item} servicio={servicioDeEnlace} onOpen={() => window.open(urlParaAbrir(item.url), '_blank', 'noopener,noreferrer')} />
        </div>
      </div>
    );
  }

  const thumb = showPreview ? (meta?.thumb || fetched?.image) : null;
  const titleVal = item.title != null ? item.title : (fetched?.title || meta?.title || '');
  const titlePlaceholder = window.t('Título del enlace…', 'Link title…');
  const desc = fetched?.description;
  const openLink = () => item.url && window.open(urlParaAbrir(item.url), '_blank', 'noopener,noreferrer');
  // Spotify, SoundCloud and CodePen (src/incrustados.js): like YouTube, they
  // are shown inside the node when pressing ▶. The player is only loaded then,
  // not when opening the canvas.
  const embed = !ytId && window.OdiIncrusta ? window.OdiIncrusta.incrustado(item.url) : null;
  const srcReproductor = ytId ? `https://www.youtube.com/embed/${ytId}?autoplay=1` : (embed ? embed.src : null);

  return (
    <div className="link-card" style={{width:'100%', height:'100%'}}>
      <div className="item-card" style={{ background: bg, color: window.nodeInk(item) }}>
        {showPreview && (
        <div
          className="link-thumb"
          style={ thumb && !playing ? { backgroundImage: `url(${thumb})` } : null }
          // A click NO longer opens the page: it was the same click that selects or
          // starts dragging the node, and "half passing the click through" took you out
          // of the app. It opens with the "Open" button (appears on hover), with the ↗
          // below, or with Ctrl+click, like a link in a text editor.
          onClick={(e)=>{ if (!ytId && (e.ctrlKey || e.metaKey)) { e.stopPropagation(); openLink(); } }}
          title={!ytId ? window.t('Ctrl+clic para abrir el enlace', 'Ctrl+click to open the link') : null}
        >
          {!playing && (
            <button
              className="link-abrir"
              onClick={(e)=>{ e.stopPropagation(); openLink(); }}
              onMouseDown={(e)=>e.stopPropagation()}
            >
              <span className="material-symbols-rounded">open_in_new</span>
              <span>{window.t('Abrir', 'Open')}</span>
            </button>
          )}
          {srcReproductor && playing ? (
            <iframe
              src={srcReproductor}
              title={ytId ? 'YouTube video' : (embed ? embed.tipo : '')}
              frameBorder="0"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; fullscreen; gyroscope; picture-in-picture"
              allowFullScreen
              // YouTube (since 2025) and Vimeo need to know which page they are embedded
              // from: without the origin address, YouTube says "This video is not
              // available" inside the program.
              referrerPolicy="strict-origin-when-cross-origin"
              style={{ position:'absolute', inset: 0, width:'100%', height:'100%', border: 0 }}
              onMouseDown={(e)=>e.stopPropagation()}
            />
          ) : (
            <>
              {srcReproductor && (
                <button
                  className="link-play-btn"
                  onClick={(e)=>{ e.stopPropagation(); setPlaying(true); }}
                  onMouseDown={(e)=>e.stopPropagation()}
                  title={embed && embed.tipo === 'codepen' ? window.t('Ver aquí', 'View here') : window.t('Reproducir', 'Play')}
                >
                  <span className="material-symbols-rounded">{embed && embed.tipo === 'codepen' ? 'code' : 'play_arrow'}</span>
                </button>
              )}
              {!ytId && !thumb && (
                <div className="link-thumb-placeholder">
                  {meta?.favicon ? (
                    <img src={meta.favicon} alt="" className="link-thumb-favicon" onError={(e)=>e.target.style.display='none'}/>
                  ) : (
                    <span className="material-symbols-rounded">
                      {meta?.kind === 'spotify' ? 'music_note' : meta?.kind === 'vimeo' ? 'play_circle' : 'language'}
                    </span>
                  )}
                  {loadingMeta && <div className="link-thumb-spinner"/>}
                </div>
              )}
            </>
          )}
        </div>
        )}
        {showInfo && (
        <div className="link-body">
          <div className="link-host">
            {meta?.favicon && <img src={meta.favicon} alt="" onError={(e)=>e.target.style.display='none'}/>}
            <span>{meta?.host || item.url}</span>
            <button
              className="link-open-btn"
              onClick={(e)=>{ e.stopPropagation(); openLink(); }}
              onMouseDown={(e)=>e.stopPropagation()}
              title={window.t('Abrir enlace', 'Open link')}
            >
              <span className="material-symbols-rounded">open_in_new</span>
            </button>
          </div>
          {item.showTitle !== false && (
            <textarea
              className="link-title-input"
              value={titleVal}
              placeholder={titlePlaceholder}
              onChange={(e)=>{
                onUpdate({ title: e.target.value });
                e.target.style.height = 'auto';
                e.target.style.height = e.target.scrollHeight + 'px';
              }}
              ref={(el) => {
                if (el) {
                  el.style.height = 'auto';
                  el.style.height = el.scrollHeight + 'px';
                }
              }}
              onClick={(e)=>e.stopPropagation()}
              onMouseDown={(e)=>e.stopPropagation()}
              onDoubleClick={(e)=>e.stopPropagation()}
              onKeyDown={(e)=>{ if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } }}
              rows={1}
              style={{
                resize: 'none',
                overflowY: 'hidden',
                height: 'auto',
                display: 'block',
                width: '100%',
                background: 'transparent',
                border: 'none',
                outline: 'none',
                fontFamily: 'inherit',
                fontWeight: '700',
                color: 'inherit',
                padding: 0
              }}
            />
          )}
          {showCaption && (
            <NodeCaption item={item} lang={lang} onUpdate={onUpdate} className="link-caption-input" autoGrow/>
          )}
        </div>
        )}
      </div>
    </div>
  );
}

// ──────────────── TODO ────────────────
// Tasks used to be stored as plain text and are now stored with formatting.
// When opening a list written earlier we must decide which of the two it is:
// if the text carries none of the tags the program generates, it is plain
// text and gets escaped. Without this, a task saying "fix x < y" would be
// interpreted as markup and half a line would vanish.
const ETIQUETAS_DE_FILA = /<\/?(b|i|u|s|em|strong|strike|br|span|a|font)[ >\/]/i;
function htmlDeFila(txt) {
  const t = txt == null ? '' : String(txt);
  if (ETIQUETAS_DE_FILA.test(t)) return t;
  return t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Puts the cursor in task number "i" of the list as soon as it exists. With a
// fixed setTimeout (10 ms after Enter, 50 after "New task") the new row
// sometimes wasn't painted yet: there was nowhere to put the cursor and what
// was typed stayed in the previous task ("Wind gust attacksP" + "hase music").
// It waits until there are "cuantas" rows (otherwise, pressing Enter in the
// middle of the list sent the cursor to the next row, which already existed)
// and retries on every frame, half a second at most.
function enfocaFilaTodo(lista, i, cuantas) {
  let intentos = 0;
  const prueba = () => {
    const inputs = lista ? lista.querySelectorAll('.todo-input') : [];
    if (inputs.length >= cuantas && inputs[i]) { inputs[i].focus(); return; }
    if (++intentos < 30) requestAnimationFrame(prueba);
  };
  requestAnimationFrame(prueba);
}

function TodoItem({ item, lang, onUpdate, editing, callbacks }) {
  const subs = item.items || [];
  const bg = window.nodeBg(item);
  const isDarkBg = ['olive','wine','dark','green','red','purple'].includes(item.color);

  const [focusedRowId, setFocusedRowId] = React.useState(() => {
    if (window._focusedTodoRow && window._focusedTodoRow.todoId === item.id) {
      return window._focusedTodoRow.rowId;
    }
    return subs[0]?.id || null;
  });

  React.useEffect(() => {
    if (window._focusedTodoRow && window._focusedTodoRow.todoId === item.id) {
      setFocusedRowId(window._focusedTodoRow.rowId);
    } else {
      setFocusedRowId(subs[0]?.id || null);
    }
  }, [item.id, subs[0]?.id]);

  const setFocusedRow = (rowId) => {
    setFocusedRowId(rowId);
    window._focusedTodoRow = {
      todoId: item.id,
      rowId: rowId,
    };
    window._notifyFocusedRowChanged?.();
  };

  const computeRowState = (idx) => {
    const row = subs[idx];
    if (!row) return { state: 'empty' };
    const myIndent = row.indent || 0;
    const children = [];
    for (let i = idx + 1; i < subs.length; i++) {
      const r = subs[i];
      const rIndent = r.indent || 0;
      if (rIndent <= myIndent) break;
      if (rIndent === myIndent + 1) children.push(r);
    }
    if (!children.length) return { state: row.done ? 'done' : 'open' };
    const doneCount = children.filter(c => c.done).length;
    if (doneCount === children.length) return { state: 'done' };
    if (doneCount > 0) return { state: 'partial' };
    return { state: 'open' };
  };

  const toggleRow = (idx) => {
    const row = subs[idx];
    const myIndent = row.indent || 0;
    const nowDone = !row.done;
    const next = subs.map(r => ({ ...r }));
    next[idx].done = nowDone;
    for (let i = idx + 1; i < next.length; i++) {
      const rIndent = next[i].indent || 0;
      if (rIndent <= myIndent) break;
      next[i].done = nowDone;
    }
    onUpdate({ items: next });
  };

  const updateRow = (idx, patch) => {
    onUpdate({ items: subs.map((r, i) => i === idx ? { ...r, ...patch } : r) });
  };
  const indentRow = (idx, delta) => {
    onUpdate({ items: subs.map((r, i) => i === idx ? { ...r, indent: Math.max(0, Math.min(2, (r.indent || 0) + delta)) } : r) });
  };
  const addRow = (afterIdx) => {
    const indent = afterIdx >= 0 ? (subs[afterIdx]?.indent || 0) : 0;
    const newRow = { id: `t-${Date.now()}-${Math.floor(Math.random()*9999)}`, text: { es: '', en: '' }, done: false, indent };
    onUpdate({ items: [...subs.slice(0, afterIdx + 1), newRow, ...subs.slice(afterIdx + 1)] });
  };
  const deleteRow = (idx) => {
    if (subs.length === 1) return;
    onUpdate({ items: subs.filter((_, i) => i !== idx) });
  };

  const cardRef = React.useRef(null);

  const moveRow = (idx, direction) => {
    const next = [...subs];
    const targetIdx = idx + direction;
    if (targetIdx < 0 || targetIdx >= subs.length) return;
    const temp = next[idx];
    next[idx] = next[targetIdx];
    next[targetIdx] = temp;
    onUpdate({ items: next });
  };

  React.useEffect(() => {
    if (!cardRef.current) return;
    const cardEl = cardRef.current;
    const titleEl = cardEl.querySelector('.todo-title');
    const listEl = cardEl.querySelector('.todo-list');
    if (!listEl) return;

    const overrideStyle = (el, prop, val) => {
      if (!el) return null;
      const origVal = el.style.getPropertyValue(prop);
      const origPrio = el.style.getPropertyPriority(prop);
      el.style.setProperty(prop, val, 'important');
      return () => {
        if (origVal) {
          el.style.setProperty(prop, origVal, origPrio);
        } else {
          el.style.removeProperty(prop);
        }
      };
    };

    // 1. Temporarily unconstrain height of all parent and container elements for natural layout measurement
    const itemEl = cardEl.parentElement;
    const itemCardEl = cardEl.querySelector('.item-card');
    const restores = [];

    restores.push(overrideStyle(itemEl, 'height', 'auto'));
    restores.push(overrideStyle(cardEl, 'height', 'auto'));
    restores.push(overrideStyle(itemCardEl, 'height', 'auto'));
    restores.push(overrideStyle(listEl, 'height', 'auto'));
    restores.push(overrideStyle(listEl, 'min-height', '0'));
    restores.push(overrideStyle(listEl, 'flex', 'none'));
    restores.push(overrideStyle(listEl, 'overflow-y', 'visible'));

    // 2. Adjust height of title edit if present under unconstrained height
    const titleEdits = cardEl.querySelectorAll('.todo-title-edit');
    titleEdits.forEach(el => {
      el.style.height = '0px';
      el.style.height = el.scrollHeight + 'px';
    });

    const padding = 22; // default padding in pixels (11 * 2)
    let totalHeight = padding;

    if (titleEl) {
      totalHeight += titleEl.offsetHeight + 8; // title + margin-bottom
    }

    const children = Array.from(listEl.children);
    let listHeight = 0;
    children.forEach((child) => {
      let chH = 0;
      if (child.classList.contains('todo-row')) {
        const inputEl = child.querySelector('.todo-input');
        if (inputEl) {
          inputEl.style.height = '0px';
          const sh = inputEl.scrollHeight;
          inputEl.style.height = sh + 'px';

          const metaEl = child.querySelector('.todo-row-meta');
          const controlsEl = child.querySelector('.todo-row-controls');
          const metaH = metaEl ? metaEl.offsetHeight : 0;
          const controlsH = controlsEl ? controlsEl.offsetHeight : 0;

          // textarea scrollHeight + meta height + controls height + padding
          chH = sh + metaH + controlsH + (metaEl || controlsEl ? 4 : 0) + 8;
        } else {
          chH = child.offsetHeight;
        }
      } else {
        chH = child.offsetHeight;
      }
      listHeight += chH + 3; // gap is 3px
    });
    totalHeight += listHeight;
    totalHeight += 4; // borders and minor spacing

    const calculatedHeight = Math.max(100, Math.round(totalHeight));

    // Restore the original styles so DOM matches state until update completes
    restores.forEach(restore => restore?.());

    // The height that is set automatically goes silently, with no undo step: when
    // the list is selected the focused task's bar appears and grows, and when
    // released it goes back. With onUpdate, merely selecting a to-do used up a
    // Ctrl+Z (of 22 node types, it was the only one; the canvas bot saw it).
    // Not inside a column: the silent one looks for the node in the canvas and a
    // column's task isn't there, so it would never grow.
    const ponAlto = (h) => (callbacks && callbacks.resizeItemSilent && !item._inColumn ? callbacks.resizeItemSilent(item.id, { h }) : onUpdate({ h }));
    // With a manually set height we respect that size, but grow if the content no
    // longer fits (otherwise "New task" would be cut off at the bottom).
    if (item.manualH) {
      if (calculatedHeight > (item.h || 0)) ponAlto(calculatedHeight);
      return;
    }
    if (Math.abs((item.h || 0) - calculatedHeight) > 3) {
      ponAlto(calculatedHeight);
    }
  // focusedRowId and the selection are in the dependencies: when a task is
  // focused its control bar appears (~20px) and without recalculating here the
  // content overflowed and hid the "New task" button.
  }, [subs, item.title, editing, item.h, lang, item.manualH, item.textScale, focusedRowId,
      callbacks?.isSelectedItem ? callbacks.isSelectedItem(item.id) : false]);

  return (
    <div ref={cardRef} className="todo-card" style={{width:'100%', height:'100%'}}>
      <div className="item-card" style={{ background: bg, color: window.nodeInk(item) }}>
        {item.showTitle !== false && (
          <div className="todo-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
            {editing ? (
              <textarea
                className="todo-title-edit"
                value={pickLang(item.title, lang)}
                onChange={(e)=>{
                  onUpdate({ title: { es: e.target.value, en: e.target.value } });
                  e.target.style.height = 'auto';
                  e.target.style.height = e.target.scrollHeight + 'px';
                }}
                ref={(el) => {
                  if (el) {
                    el.style.height = 'auto';
                    el.style.height = el.scrollHeight + 'px';
                    // The title takes the cursor on opening, EXCEPT when typing in a task:
                    // typing in a task also opens the list's editing (startEdit in its onFocus),
                    // and with autoFocus the title took the cursor away. You pressed "New
                    // task", typed, and the text ended up before the title. Only once per
                    // opening (the ref runs on every paint).
                    if (!el.dataset.enfocado) {
                      el.dataset.enfocado = '1';
                      const ae = document.activeElement;
                      if (!(ae && ae.closest && ae.closest('.todo-row'))) el.focus();
                    }
                  }
                }}
                onClick={(e)=>e.stopPropagation()}
                onMouseDown={(e)=>e.stopPropagation()}
                onFocus={(e)=>{ if (item._new) e.target.select(); }}
                onKeyDown={(e)=>{ if (e.key==='Enter') { e.preventDefault(); e.target.blur(); } }}
                rows={1}
                style={{
                  resize: 'none',
                  overflowY: 'hidden',
                  height: 'auto',
                  display: 'block',
                  width: '100%',
                  background: 'transparent',
                  border: 'none',
                  outline: 'none',
                  fontFamily: 'inherit',
                  fontWeight: '700',
                  color: 'inherit',
                  padding: 0
                }}
              />
            ) : (
              <span>{pickLang(item.title, lang) || (window.t('Pendientes', 'To-do'))}</span>
            )}
            {!editing && subs.some(ti => ti.done) && (
              <button
                className="todo-clear-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  const remaining = subs.filter(ti => !ti.done);
                  if (remaining.length === 0) {
                    remaining.push({ id: `t-${Date.now()}-1`, text: { es: '', en: '' }, done: false, indent: 0 });
                  }
                  onUpdate({ items: remaining });
                }}
                onMouseDown={(e)=>e.stopPropagation()}
                title={window.t('Eliminar tareas completadas', 'Clear completed tasks')}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--wine, #E6544F)',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  padding: '2px 4px',
                  borderRadius: '4px',
                  opacity: 0.8
                }}
              >
                <span className="material-symbols-rounded" style={{ fontSize: '16px' }}>delete_sweep</span>
              </button>
            )}
          </div>
        )}
        <div className="todo-list">
          {subs.map((ti, idx) => {
            const state = computeRowState(idx).state;
            const indent = Math.min(2, ti.indent || 0);
            const hasMeta = ti.dueDate || ti.assignee;
            const isSelected = callbacks?.isSelectedItem ? callbacks.isSelectedItem(item.id) : false;
            const isRowFocused = isSelected && focusedRowId === ti.id;

            return (
              <div
                key={ti.id}
                className={`todo-row ${ti.done ? 'done' : ''} indent-${indent} ${isRowFocused ? 'focused' : ''}`}
                onClick={(e)=>{
                  setFocusedRow(ti.id);
                }}
              >
                <div
                  className="todo-drag-handle"
                  onMouseDown={(e) => {
                    if (callbacks?.startDragTaskRow) {
                      callbacks.startDragTaskRow(e, item.id, idx);
                    }
                  }}
                  title={window.t('Arrastrar tarea fuera o reordenar', 'Drag task out or reorder')}
                >
                  <span className="material-symbols-rounded">drag_indicator</span>
                </div>
                <div
                  className={`todo-check ${state === 'done' ? 'done' : ''} ${state === 'partial' ? 'partial' : ''}`}
                  onClick={(e)=>{e.stopPropagation(); toggleRow(idx);}}
                  onMouseDown={(e)=>{ callbacks?.selectItem?.(item.id); e.stopPropagation(); }}
                />
                <div className="todo-row-body">
                  {/* Formatted text, not plain text.
                      It used to be a <textarea>, and a <textarea> can't hold formatting:
                      bold had to be stored as a property of the WHOLE TASK, so it was
                      applied to the entire line even if you had only marked one word.
                      Being an editable with formatting, bold, italic, color and links
                      apply to what is selected, just like in a note. The old properties
                      are respected as the row's base style, so as not to change what
                      was already written. */}
                  <div
                    className="todo-input"
                    contentEditable
                    suppressContentEditableWarning
                    spellCheck={true}
                    data-placeholder={window.t('Tarea…', 'Task…')}
                    ref={(el) => {
                      if (!el) return;
                      const html = htmlDeFila(pickLang(ti.text, lang));
                      // Only written if needed, and never while typing: rebuilding the
                      // content sends the cursor to the start on every key.
                      if (el.innerHTML !== html && document.activeElement !== el) {
                        el.innerHTML = html;
                      }
                    }}
                    onInput={(e)=>{
                      const html = e.currentTarget.innerHTML;
                      updateRow(idx, { text: { es: html, en: html } });
                    }}
                    onClick={(e)=>e.stopPropagation()}
                    onMouseDown={(e)=>{ callbacks?.selectItem?.(item.id); e.stopPropagation(); }}
                    onFocus={()=>{
                      setFocusedRow(ti.id);
                      // Typing in a task enters edit mode, just like in a note. Without
                      // this the canvas kept thinking the node was only SELECTED, so the
                      // side bar kept showing the to-do's options instead of those of
                      // the text you were typing.
                      callbacks?.startEdit?.(item.id);
                    }}
                    onPaste={(e)=>{
                      // Pasted as plain text: otherwise a task drags along the colors
                      // and sizes of the page it comes from.
                      e.preventDefault();
                      const t = (e.clipboardData || window.clipboardData).getData('text/plain');
                      document.execCommand('insertText', false, t);
                    }}
                    onKeyDown={(e)=>{
                      const vacia = !(e.currentTarget.textContent || '').trim();
                      if (e.key === 'Enter') {
                        if (e.shiftKey) {
                          // Shift+Enter splits the line within the same task
                        } else {
                          e.preventDefault();
                          addRow(idx);
                          enfocaFilaTodo(e.target.closest('.todo-list'), idx + 1, subs.length + 1);
                        }
                      }
                      if (e.key === 'Tab') {
                        e.preventDefault();
                        indentRow(idx, e.shiftKey ? -1 : +1);
                      }
                      if (e.key === 'Backspace' && vacia) {
                        // First leave the indentation; once at level 0, the row is deleted
                        if ((ti.indent || 0) > 0) {
                          e.preventDefault();
                          indentRow(idx, -1);
                          return;
                        }
                        if (subs.length > 1) {
                          e.preventDefault();
                          const prevInput = e.target.closest('.todo-list').querySelectorAll('.todo-input')[idx-1];
                          deleteRow(idx);
                          setTimeout(()=>{ prevInput?.focus(); }, 10);
                        }
                      }
                    }}
                    style={{
                      // Size from the A+/A− buttons (inline: the inherited CSS variable
                      // didn't reach here). The rest are the old per-row properties,
                      // which still count as the task's base style.
                      fontSize: `calc(13px * var(--node-scale, 1) * var(--vista-escala, ${item.textScale || 1}))`,
                      fontWeight: ti.bold ? 700 : undefined,
                      fontStyle: ti.italic ? 'italic' : undefined,
                      textDecoration: [ti.underline && 'underline', ti.strike && 'line-through'].filter(Boolean).join(' ') || undefined,
                      color: ti.color || undefined,
                    }}
                  />
                  {hasMeta && (
                    <div className="todo-row-meta">
                      {ti.assignee && (
                        <span
                          className="todo-meta-chip assignee"
                          onClick={(e)=>{ e.stopPropagation(); updateRow(idx, { assignee: null }); }}
                          title={window.t('Clic para quitar', 'Click to remove')}
                        >
                          @{ti.assignee}
                        </span>
                      )}
                      {ti.dueDate && (
                        <span
                          className="todo-meta-chip due"
                          onClick={(e)=>{ e.stopPropagation(); updateRow(idx, { dueDate: null }); }}
                          title={window.t('Clic para quitar', 'Click to remove')}
                        >
                          <span className="material-symbols-rounded">notifications</span>
                          {window.t('Vence', 'Due')} {(() => {
                            const d = new Date(ti.dueDate + 'T00:00:00');
                            return isNaN(d.getTime()) ? ti.dueDate : d.toLocaleDateString(lang, { day:'numeric', month:'short' });
                          })()}
                        </span>
                      )}
                    </div>
                  )}
                  {isRowFocused && (
                    <div className="todo-row-controls" onMouseDown={(e)=>e.stopPropagation()} style={{ marginTop: '4px', marginLeft: 0 }}>
                      <button
                        disabled={ti.indent === 0}
                        onClick={(e) => { e.stopPropagation(); indentRow(idx, -1); }}
                        title={window.t('Disminuir sangría', 'Decrease indent')}
                      >
                        <span className="material-symbols-rounded">format_indent_decrease</span>
                      </button>
                      <button
                        disabled={ti.indent >= 2}
                        onClick={(e) => { e.stopPropagation(); indentRow(idx, 1); }}
                        title={window.t('Aumentar sangría', 'Increase indent')}
                      >
                        <span className="material-symbols-rounded">format_indent_increase</span>
                      </button>
                      <button
                        disabled={idx === 0}
                        onClick={(e) => { e.stopPropagation(); moveRow(idx, -1); }}
                        title={window.t('Subir tarea', 'Move up')}
                      >
                        <span className="material-symbols-rounded">arrow_upward</span>
                      </button>
                      <button
                        disabled={idx === subs.length - 1}
                        onClick={(e) => { e.stopPropagation(); moveRow(idx, 1); }}
                        title={window.t('Bajar tarea', 'Move down')}
                      >
                        <span className="material-symbols-rounded">arrow_downward</span>
                      </button>
                      <button
                        onClick={(e) => { e.stopPropagation(); deleteRow(idx); }}
                        title={window.t('Eliminar tarea', 'Delete task')}
                        className="danger"
                      >
                        <span className="material-symbols-rounded">delete</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          <div
            className="todo-add"
            onClick={(e)=>{
              e.stopPropagation();
              const total = subs.length;
              addRow(subs.length - 1);
              enfocaFilaTodo(e.target.closest('.todo-list'), total, total + 1);
            }}
            onMouseDown={(e)=>e.stopPropagation()}
          >
            <span className="material-symbols-rounded">add</span>
            <span>{window.t('Nueva tarea', 'New task')}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

// ──────────────── COLUMN — drop target for items ────────────────
function ColumnItem({ item, lang, onUpdate, editing, callbacks }) {
  const stripColor = window.resolveStickyColor ? window.resolveStickyColor(item.color || 'white') : '#FFFFFF';
  const stripIsDark = isColorDark(stripColor);
  const children = item.children || [];

  // The column computes its height by adding its cards' heights and the top
  // strip's (colNeededHeight, in Canvas.jsx). The strip measures 58 px with a
  // one-line title, but a long title wraps to two and then the last card got
  // cut off. So it is really measured and, if it isn't what was counted, it is
  // noted on the column (silently: not an undo step, it's the app adjusting
  // itself). offsetHeight is in canvas px: zoom is a transformation and doesn't
  // change it.
  const tiraRef = React.useRef(null);
  const colRef = React.useRef(item);
  colRef.current = item;
  React.useLayoutEffect(() => {
    const el = tiraRef.current;
    if (!el || !callbacks || !callbacks.resizeItemSilent || !window.colNeededHeight) return;
    const mira = () => {
      const col = colRef.current;
      if (!(col.children || []).length) return;
      const alto = Math.round(el.offsetHeight + 3); // + the card border, top and bottom
      // With a margin: for one pixel it's not worth touching the column (and
      // saving it) every time the project is opened.
      if (!alto || Math.abs(alto - (col.altoCabecera || 58)) < 3) return;
      const conAlto = Object.assign({}, col, { altoCabecera: alto });
      callbacks.resizeItemSilent(col.id, { altoCabecera: alto, h: window.colNeededHeight(conAlto, false) });
    };
    mira();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(mira);
    ro.observe(el);
    return () => ro.disconnect();
  }, [children.length, item.altoCabecera]);

  return (
    <div className="column-card" style={{width:'100%', height:'100%'}}>
      <div className="item-card" style={{ overflow: 'hidden', padding: 0 }}>
        <div
          ref={tiraRef}
          className={`column-strip ${stripIsDark ? 'dark' : ''}`}
          style={{ background: stripColor }}
        >
          <div className="column-strip-head">
            <span className="material-symbols-rounded column-strip-icon">{item.icon || 'view_column'}</span>
            {item.showTitle !== false && (editing ? (
              <textarea
                autoFocus
                value={pickLang(item.content, lang)}
                onChange={(e)=>{
                  onUpdate({ content: { es: e.target.value, en: e.target.value } });
                  e.target.style.height = 'auto';
                  e.target.style.height = e.target.scrollHeight + 'px';
                }}
                ref={(el) => {
                  if (el) {
                    el.style.height = 'auto';
                    el.style.height = el.scrollHeight + 'px';
                  }
                }}
                onClick={(e)=>e.stopPropagation()}
                onMouseDown={(e)=>e.stopPropagation()}
                onFocus={(e)=>{ if (item._new) e.target.select(); }}
                onKeyDown={(e)=>{ if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } }}
                rows={1}
                style={{
                  color: 'inherit',
                  textAlign: 'center',
                  resize: 'none',
                  overflowY: 'hidden',
                  height: 'auto',
                  display: 'block',
                  width: '100%',
                  background: 'transparent',
                  border: 'none',
                  outline: 'none',
                  fontFamily: 'inherit',
                  fontWeight: '700',
                  padding: 0
                }}
              />
            ) : (
              <span className="column-strip-title">{pickLang(item.content, lang) || (window.t('Nueva Columna', 'New Column'))}</span>
            ))}
          </div>
          <div className="column-strip-meta">
            {children.length} {children.length === 1 ? (window.t('nodo', 'node')) : (window.t('nodos', 'nodes'))}
          </div>
        </div>
        <div className="column-body">
          {children.length === 0 && (
            <div className="column-empty">
              <span className="material-symbols-rounded">stacks</span>
              <span>{window.t('Arrastra tarjetas aquí', 'Drag cards here')}</span>
            </div>
          )}
          {children.map(child => {
            const isBoardCompact = child.type === 'board' && child.showPreview === false;
            const h = isBoardCompact ? 58 : (child.h || (child.type === 'board' ? 200 :
                                  child.type === 'note' ? 90 :
                                  child.type === 'todo' ? 140 :
                                  child.type === 'link' ? 180 :
                                  child.type === 'image' ? 140 :
                                  child.type === 'doc' ? 90 :
                                  child.type === 'comment' ? 80 :
                                  child.type === 'calendar' ? 220 : 90));
            const w = (item.w || 240) - 36;
            const isEditingChild = callbacks.editingChild && callbacks.editingChild.colId === item.id && callbacks.editingChild.childId === child.id;
            const isSelected = callbacks.isSelectedItem?.(child.id);
            return (
              <div
                key={child.id}
                className={`col-child-wrap ${isSelected ? 'selected' : ''}`}
                data-col-child-id={child.id}
                data-col-parent-id={item.id}
                data-item-id={child.id}
                style={{
                  height: h, width: '100%', position: 'relative',
                  // Rotation also inside a column: the Rotate button saved it (rot) but here it
                  // wasn't painted. It rotates in place, around its center, and stays above the
                  // neighbors.
                  transform: child.rot ? `rotate(${child.rot}deg)` : undefined,
                  transition: 'transform 320ms var(--muelle)',
                  zIndex: child.rot ? 1 : undefined,
                }}
                onMouseDown={(e) => {
                  if (isEditingChild) return;
                  callbacks.startColChildDrag && callbacks.startColChildDrag(e, item.id, child.id);
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  callbacks.setEditingChild && callbacks.setEditingChild(item.id, child.id);
                  callbacks.selectItem && callbacks.selectItem(child.id);
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  if (child.type === 'doc') { callbacks.openDoc && callbacks.openDoc(child.id, item.id); return; }
                  if (child.type === 'board') { callbacks.openBoard && callbacks.openBoard(child.canvasId, child.id); return; }
                  callbacks.setEditingChild && callbacks.setEditingChild(item.id, child.id);
                }}
              >
                <window.ItemRenderer
                  item={{ ...child, w, h, _inColumn: true }}
                  lang={lang}
                  editing={isEditingChild}
                  callbacks={{
                    ...callbacks,
                    updateItem: (id, patch) => callbacks.updateColChild(item.id, child.id, patch),
                  }}
                />
                {!isEditingChild && callbacks.startAnchorDrag && (
                  <div className="anchors">
                    <div
                      className="connect-handle"
                      title={window.t('Arrastra para conectar', 'Drag to connect')}
                      onMouseDown={(e)=>callbacks.startAnchorDrag(e, child.id, 'center')}
                    >
                      <span className="material-symbols-rounded">trip_origin</span>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ──────────────── BOARD ────────────────
const BOARD_ICONS = ['dashboard','folder','category','widgets','book','map','palette','psychology','rocket_launch','sports_esports','castle','science'];

// Icon glyph shown for each node type in the board preview
const TYPE_ICON = {
  note: 'sticky_note_2', todo: 'checklist', doc: 'description', image: 'image',
  link: 'link', calendar: 'calendar_month', table: 'table_chart', board: 'dashboard',
  column: 'view_column', comment: 'forum', audio: 'audiotrack', color: 'palette', file: 'draft',
};

// Decide if a hex color is dark (so text on it should be white)
function isColorDark(hex) {
  if (!hex || hex[0] !== '#' || hex.length < 7) return false;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) < 140;
}

function BoardItem({ item, lang, onUpdate, onOpenBoard, editing, getNestedItems, onStartEdit, favorito }) {
  const accent = window.resolveStickyColor ? window.resolveStickyColor(item.color || 'white') : '#FFFFFF';
  const darkAccent = isColorDark(accent);
  const nestedItems = getNestedItems ? getNestedItems(item.canvasId) : [];

  const cardRef = React.useRef(null);
  const lastCalculatedH = React.useRef(item.h);
  // The board title went from <textarea> to an editable with formatting, like
  // the big title: this way it can carry a link to another node (Link needs to
  // select real text, and a textarea doesn't allow it), and color/bold/italic
  // remain properties of the whole node —not per selection—, so the board's
  // footer doesn't end up with two different font sizes in two words.
  const titleRef = React.useRef(null);
  const boardTitleText = pickLang(item.content, lang);
  React.useEffect(() => {
    if (!titleRef.current) return;
    const sano = window.repairEscapedMarkup ? window.repairEscapedMarkup(boardTitleText || '') : (boardTitleText || '');
    if (titleRef.current.innerHTML !== sano) titleRef.current.innerHTML = sano;
    if (sano !== (boardTitleText || '')) onUpdate({ content: { es: sano, en: sano } });
  }, [item.id, boardTitleText]);

  // null until the first effect: calibrated with the footer's REAL measurements.
  // (Before, it was estimated with a fixed -60 that didn't match the measured
  // footer — especially with two-line titles — and the node grew ~12px on every
  // startup.)
  const desiredPreviewH = React.useRef(null);
  const [iconPickerOpen, setIconPickerOpen] = React.useState(false);

  // If item.h changes from the outside (e.g. user drag resize), update our desired preview height
  if (desiredPreviewH.current !== null && item.h !== lastCalculatedH.current) {
    const footEl = cardRef.current?.querySelector('.board-foot');
    const captionEl = cardRef.current?.querySelector('.node-caption-row');
    const footH = footEl ? footEl.offsetHeight : 52;
    const captionH = captionEl ? captionEl.offsetHeight : 0;
    const colorBarH = 8;
    const borderH = 3;
    const currentPreviewH = item.h - colorBarH - footH - captionH - borderH;
    desiredPreviewH.current = Math.max(50, currentPreviewH);
    lastCalculatedH.current = item.h;
  }

  const compact = item.showPreview === false; // compact = no preview, just a small square with logo + title

  React.useEffect(() => {
    if (compact) return; // compact mode uses a fixed small square, no preview auto-height
    if (!cardRef.current) return;
    const footEl = cardRef.current.querySelector('.board-foot');
    const captionEl = cardRef.current.querySelector('.node-caption-row');
    if (!footEl) return;

    const overrideStyle = (el, prop, val) => {
      if (!el) return null;
      const origVal = el.style.getPropertyValue(prop);
      const origPrio = el.style.getPropertyPriority(prop);
      el.style.setProperty(prop, val, 'important');
      return () => {
        if (origVal) {
          el.style.setProperty(prop, origVal, origPrio);
        } else {
          el.style.removeProperty(prop);
        }
      };
    };

    // Temporarily unconstrain height of all parent and container elements for natural layout measurement
    const cardEl = cardRef.current;
    const itemEl = cardEl.parentElement;
    const itemCardEl = cardEl.querySelector('.item-card');
    const restores = [];

    restores.push(overrideStyle(itemEl, 'height', 'auto'));
    restores.push(overrideStyle(cardEl, 'height', 'auto'));
    restores.push(overrideStyle(itemCardEl, 'height', 'auto'));

    const footH = footEl.offsetHeight;
    const captionH = captionEl ? captionEl.offsetHeight : 0;
    const colorBarH = 8;
    const borderH = 3;

    // Restore the original styles
    restores.forEach(restore => restore?.());

    // First render: derive the preview height from item.h with the real measurements.
    // The saved item.h is already correct — there is nothing to update.
    if (desiredPreviewH.current === null) {
      desiredPreviewH.current = Math.max(50, item.h - colorBarH - footH - captionH - borderH);
      lastCalculatedH.current = item.h;
      return;
    }

    const totalHeight = Math.round(desiredPreviewH.current + colorBarH + footH + captionH + borderH);

    if (Math.abs((item.h || 0) - totalHeight) > 3) {
      lastCalculatedH.current = totalHeight;
      onUpdate({ h: totalHeight });
    }
  }, [item.content, editing, item.h, lang, item.showCaption, compact]);

  const previewW = item.w - 16;
  const colorBarH = 8;
  const borderH = 3;
  
  // Estimate or calculate the actual preview height for scale math
  const footElForScale = cardRef.current?.querySelector('.board-foot');
  const captionElForScale = cardRef.current?.querySelector('.node-caption-row');
  const footHForScale = footElForScale ? footElForScale.offsetHeight : 52;
  const captionHForScale = captionElForScale ? captionElForScale.offsetHeight : 0;
  const previewH = Math.max(50, item.h - colorBarH - footHForScale - captionHForScale - borderH);

  let scale = 1, bx = 8, by = 8;
  if (nestedItems.length) {
    let mx = 0, my = 0;
    nestedItems.forEach(it => { mx = Math.max(mx, it.x + it.w); my = Math.max(my, it.y + it.h); });
    const sx = (previewW - 16) / Math.max(mx, 1);
    const sy = (previewH - 16) / Math.max(my, 1);
    scale = Math.min(sx, sy, 0.35);
  }

  // ── Inside a column (compact) OR Compact Mode on Canvas: Milanote-style horizontal card (icon left, name + count right) ──
  if (compact) {
    return (
      <div
        className={`board-card board-in-column ${editing ? 'editing' : ''}`}
        style={{width:'100%', height:'100%'}}
        onDoubleClick={!item._inColumn ? (e)=>{ e.stopPropagation(); onOpenBoard && onOpenBoard(item.canvasId, item.id); } : undefined}
      >
        <div className="board-col-card" style={compact ? { border: '1.5px solid var(--line)', background: 'var(--paper)', borderRadius: '6px', overflow: 'hidden' } : {}}>
          <div
            className="board-col-icon"
            style={{ background: accent, color: darkAccent ? '#fff' : '#1A1A1A', cursor: editing ? 'pointer' : 'inherit', position: 'relative' }}
            onClick={editing ? (e)=>{ e.stopPropagation(); setIconPickerOpen(o=>!o); } : undefined}
            onMouseDown={editing ? (e)=>e.stopPropagation() : undefined}
            title={editing ? window.t('Cambiar icono', 'Change icon') : undefined}
          >
            <span className="material-symbols-rounded">{item.icon || 'dashboard'}</span>
            {editing && iconPickerOpen && (
              <div className="board-col-iconpicker" onMouseDown={(e)=>e.stopPropagation()} onClick={(e)=>e.stopPropagation()}>
                {BOARD_ICONS.map(ic => (
                  <button key={ic} className={`board-col-iconopt ${(item.icon||'dashboard')===ic?'active':''}`}
                    onClick={(e)=>{ e.stopPropagation(); onUpdate({ icon: ic }); setIconPickerOpen(false); }}>
                    <span className="material-symbols-rounded">{ic}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="board-col-meta">
            {editing ? (
              <input
                className="board-col-title-edit"
                autoFocus
                value={pickLang(item.content, lang)}
                onChange={(e)=>onUpdate({ content: { es: e.target.value, en: e.target.value } })}
                onClick={(e)=>e.stopPropagation()}
                onMouseDown={(e)=>e.stopPropagation()}
                onFocus={(e)=>e.target.select()}
                onKeyDown={(e)=>{ if (e.key==='Enter' || e.key==='Escape') e.target.blur(); }}
              />
            ) : (
              <div className="board-col-title">{pickLang(item.content, lang) || (window.t('Tablero', 'Board'))}</div>
            )}
            <div className="board-col-count">{nestedItems.length} {window.t('nodos', 'nodes')} · {window.t('doble clic para abrir', 'double-click to open')}</div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={cardRef}
      className="board-card"
      style={{width:'100%', height:'100%'}}
      onDoubleClick={(e)=>{ e.stopPropagation(); onOpenBoard && onOpenBoard(item.canvasId, item.id); }}
    >
      <div className="item-card" style={{borderColor: 'var(--line)'}}>
        <div className="board-color-bar" style={{background: accent}}/>
        <div className="board-cover" style={{ height: previewH, flex: 'none' }}>
          <div className="board-cover-grid"/>
          {nestedItems.length === 0 && (
            <div className="board-preview-item empty-message">
              {window.t('Tablero vacío', 'Empty board')}
            </div>
          )}
          {nestedItems.slice(0, 12).map((it) => {
            const x = bx + it.x * scale;
            const y = by + it.y * scale;
            const w = Math.max(30, it.w * scale);
            const h = Math.max(26, it.h * scale);
            // Always coerce to a string — some titles/contents are bilingual objects ({es,en})
            const rawLabel = pickLang(it.content, lang) || pickLang(it.title, lang) || '';
            const label = typeof rawLabel === 'string' ? rawLabel : '';
            return (
              <div
                key={it.id}
                className={`board-preview-item kind-${it.type}`}
                style={{ left: x, top: y, width: w, height: h }}
                title={label}
              >
                <span className="material-symbols-rounded board-preview-icon">{TYPE_ICON[it.type] || 'crop_square'}</span>
                <span className="board-preview-label">{label.slice(0, 24)}</span>
              </div>
            );
          })}
        </div>
        <div
          className={`board-foot ${darkAccent ? 'dark' : ''} ${item.showTitle === false ? 'no-title' : ''}`}
          style={{ background: accent }}
          onDoubleClick={(e)=>{ e.stopPropagation(); onStartEdit && onStartEdit(item.id); }}
        >
          <span className="material-symbols-rounded board-foot-icon">{item.icon || 'dashboard'}</span>
          {item.showTitle !== false && (
            <div
              ref={titleRef}
              className="board-foot-title"
              contentEditable={editing}
              suppressContentEditableWarning
              data-placeholder={window.t('Tablero', 'Board')}
              onInput={()=>{
                if (!titleRef.current) return;
                onUpdate({ content: { es: titleRef.current.innerHTML, en: titleRef.current.innerHTML } });
              }}
              onClick={(e)=>{ if (editing) e.stopPropagation(); }}
              onMouseDown={(e)=>{ if (editing) e.stopPropagation(); }}
              onFocus={()=>{
                if (item._new && titleRef.current) {
                  const r = document.createRange();
                  r.selectNodeContents(titleRef.current);
                  const s = window.getSelection();
                  s.removeAllRanges();
                  s.addRange(r);
                }
              }}
              onBlur={()=>{
                const val = (titleRef.current?.textContent || '').trim();
                if (!val) {
                  const defaultName = window.t('Nuevo tablero', 'New board');
                  onUpdate({ content: { es: defaultName, en: defaultName }, _editing: false });
                } else {
                  onUpdate({ _editing: false });
                }
              }}
              onKeyDown={(e)=>{ if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
              style={{
                flex: 1, minWidth: 0, cursor: 'text',
                fontWeight: item.bold === false ? 500 : 700,
                fontStyle: item.italic ? 'italic' : 'normal',
                textDecoration: [item.underline && 'underline', item.strike && 'line-through'].filter(Boolean).join(' ') || 'none',
                color: item.textColor && item.textColor !== 'inherit' ? item.textColor : 'inherit',
                outline: 'none',
              }}
            />
          )}
          {/* Favorite board (the mark lives on its canvas: see "Favorite boards" in Canvas.jsx). */}
          {favorito && <span className="material-symbols-rounded board-fav" style={{ fontVariationSettings: "'FILL' 1" }} title={window.t('Tablero favorito', 'Favourite board')}>star</span>}
          <span className="board-count">{nestedItems.length}</span>
        </div>
        {item.showCaption && (
          <div className="node-caption-row">
            <NodeCaption item={item} lang={lang} onUpdate={onUpdate} autoGrow/>
          </div>
        )}
      </div>
    </div>
  );
}

// ──────────────── DOC ────────────────
function DocItem({ item, lang, onOpenDoc }) {
  const body = pickLang(item.body, lang);
  const bg = window.nodeBg(item);
  const isDarkBg = ['olive','wine','dark','green','red','purple'].includes(item.color);
  const compact = item.showPreview === false; // preview off → just the doc logo
  const title = pickLang(item.title, lang) || (window.t('Documento', 'Document'));
  return (
    <div className={`doc-card ${compact ? 'doc-compact-mode' : ''}`} style={{width:'100%', height:'100%'}}>
      <div
        className="item-card"
        style={{ background: compact ? 'transparent' : bg, color: window.nodeInk(item) }}
        onDoubleClick={(e)=>{ e.stopPropagation(); onOpenDoc && onOpenDoc(item.id); }}
      >
        {compact ? (
          <div className="doc-compact">
            <div className="doc-compact-paper">
              <span className="material-symbols-rounded doc-compact-icon">description</span>
              <div className="doc-compact-lines"><i/><i/><i/><i/></div>
            </div>
            <div className="doc-compact-title">{title}</div>
          </div>
        ) : (
          <>
            <div className="doc-head">
              <span className="material-symbols-rounded">description</span>
              <span style={{flex:1, wordBreak:'break-word', whiteSpace:'pre-wrap'}}>{title}</span>
            </div>
            <div className="doc-body-preview" style={{ fontSize: `calc(12px * var(--node-scale, 1) * var(--vista-escala, ${item.textScale || 1}))` }} dangerouslySetInnerHTML={{ __html: body || '' }}/>
          </>
        )}
      </div>
    </div>
  );
}

// ──────────────── TABLE ────────────────
// Column letter from index: 0 → A, 1 → B, ..., 25 → Z, 26 → AA
function colLetter(n) {
  let s = '';
  n = n + 1;
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

// Convert "A" → 0, "B" → 1, "AA" → 26
function colIndexFromLetters(s) {
  let c = 0;
  for (let i = 0; i < s.length; i++) c = c * 26 + (s.toUpperCase().charCodeAt(i) - 64);
  return c - 1;
}

// Evaluate a formula. Supports SUM/SUBTRACT/AVERAGE/COUNT/MIN/MAX with comma args and ranges (A1:C1),
// cell references (including refs to other formula cells), and basic arithmetic (=A1+B2*2).
function evaluateFormula(formula, cells, _depth = 0) {
  if (!formula || !formula.startsWith('=')) return null;
  if (_depth > 20) return '#REF'; // circular reference guard
  let expr = formula.slice(1).trim();
  try {
    // Resolve a cell's numeric value — evaluating its formula recursively if needed
    const cellNum = (r, c) => {
      const raw = cells[`${r},${c}`]?.value;
      if (raw == null || raw === '') return 0;
      if (typeof raw === 'string' && raw.startsWith('=')) {
        const sub = evaluateFormula(raw, cells, _depth + 1);
        const n = parseFloat(sub);
        return isNaN(n) ? 0 : n;
      }
      const v = parseFloat(raw);
      return isNaN(v) ? 0 : v;
    };
    const refToVal = (ref) => {
      const m = ref.match(/^([A-Za-z]+)(\d+)$/);
      if (!m) return 0;
      return cellNum(parseInt(m[2], 10) - 1, colIndexFromLetters(m[1]));
    };
    const expandRange = (a, b) => {
      const ma = a.match(/^([A-Za-z]+)(\d+)$/), mb = b.match(/^([A-Za-z]+)(\d+)$/);
      if (!ma || !mb) return [];
      const A = { r: parseInt(ma[2],10)-1, c: colIndexFromLetters(ma[1]) };
      const B = { r: parseInt(mb[2],10)-1, c: colIndexFromLetters(mb[1]) };
      const vals = [];
      for (let r = Math.min(A.r,B.r); r <= Math.max(A.r,B.r); r++)
        for (let c = Math.min(A.c,B.c); c <= Math.max(A.c,B.c); c++)
          vals.push(cellNum(r, c));
      return vals;
    };
    const argsToValues = (argStr) => {
      const vals = [];
      argStr.split(',').map(s=>s.trim()).filter(Boolean).forEach(p => {
        if (p.includes(':')) { const [a,b] = p.split(':'); vals.push(...expandRange(a,b)); }
        else if (/^[A-Za-z]+\d+$/.test(p)) vals.push(refToVal(p));
        else { const n = parseFloat(p); if (!isNaN(n)) vals.push(n); }
      });
      return vals;
    };
    // Aggregate functions
    expr = expr.replace(/(SUM|SUBTRACT|AVERAGE|COUNT|MIN|MAX)\s*\(([^)]*)\)/gi, (_, fn, args) => {
      const vals = argsToValues(args);
      let res = 0;
      switch (fn.toUpperCase()) {
        case 'SUM':      res = vals.reduce((a,b)=>a+b,0); break;
        case 'SUBTRACT': res = vals.length ? vals.reduce((a,b)=>a-b) : 0; break;
        case 'AVERAGE':  res = vals.length ? vals.reduce((a,b)=>a+b,0)/vals.length : 0; break;
        case 'COUNT':    res = vals.length; break;
        case 'MIN':      res = vals.length ? Math.min(...vals) : 0; break;
        case 'MAX':      res = vals.length ? Math.max(...vals) : 0; break;
      }
      return String(res);
    });
    // Remaining single cell references
    expr = expr.replace(/([A-Za-z]+)(\d+)/g, (m) => String(refToVal(m)));
    if (!/^[\d\s+\-*/().,]*$/.test(expr)) return '#ERR';
    // eslint-disable-next-line no-new-func
    const res = Function('"use strict";return (' + expr + ')')();
    return typeof res === 'number' && !isNaN(res) ? String(Math.round(res * 1e6) / 1e6) : '#ERR';
  } catch { return '#ERR'; }
}

// Formula function suggestions for the cell autocomplete
const FORMULA_FUNCTIONS = [
  { name: 'SUM',      desc: { es:'Suma de un rango',     en:'Sum of a range' } },
  { name: 'SUBTRACT', desc: { es:'Resta (A1-B1-…)',      en:'Subtract (A1-B1-…)' } },
  { name: 'AVERAGE',  desc: { es:'Promedio',             en:'Average' } },
  { name: 'COUNT',    desc: { es:'Contar números',       en:'Count numbers' } },
  { name: 'MIN',      desc: { es:'Mínimo',               en:'Minimum' } },
  { name: 'MAX',      desc: { es:'Máximo',               en:'Maximum' } },
];

function TableItem({ item, lang, onUpdate, editing, selected, onSelectItem, onResize }) {
  const rows = item.rows || 4;
  const cols = item.cols || 3;
  const cells = item.cells || {};
  const title = pickLang(item.title, lang) || '';
  const caption = pickLang(item.caption, lang) || '';
  const bg = window.nodeBg(item);
  const isWhite = !item.color || item.color === 'white';

  const MIN_COL_W = 80;
  // Column widths and row heights set by hand (discussion 19: "like Excel").
  // They are stored in pixels but drawn as fr / flex-grow weights, so the node
  // keeps them exactly at its current size and, if the whole node is stretched
  // later, every column grows in proportion instead of leaving empty space.
  // A list that doesn't match the number of columns/rows is ignored.
  const MIN_COL_A_MANO = 36, MIN_FILA = 30;
  const [arrastreTbl, setArrastreTbl] = React.useState(null); // live drag: { colW, rowH, w, h }
  const colWGuardado = Array.isArray(item.colW) && item.colW.length === cols ? item.colW : null;
  const rowHGuardado = Array.isArray(item.rowH) && item.rowH.length === rows ? item.rowH : null;
  const colW = (arrastreTbl && arrastreTbl.colW) || colWGuardado;
  const rowH = (arrastreTbl && arrastreTbl.rowH) || rowHGuardado;
  const colTemplate = colW
    ? `30px ${colW.map(w => `minmax(${MIN_COL_A_MANO}px, ${w}fr)`).join(' ')}`
    : `30px repeat(${cols}, minmax(${MIN_COL_W}px, 1fr))`;

  const [selectedCell, setSelectedCell] = React.useState(null); // 'r,c' — the focus/anchor cell
  const [selRange, setSelRange] = React.useState(null); // { anchor:'r,c', focus:'r,c' } for multi-cell selection
  const [editingCell, setEditingCell] = React.useState(null); // 'r,c'
  const [cellDraft, setCellDraft] = React.useState('');
  const [suggestActive, setSuggestActive] = React.useState(0);
  const boxRef = React.useRef(null);
  const cellInputRef = React.useRef(null);
  // Tracks whether the table item was ALREADY selected at the moment the current gesture started.
  const gestureSelectedRef = React.useRef(false);
  // Fresh refs so the global focusedTableCell methods never use stale editing state
  const editingCellRef = React.useRef(editingCell);
  editingCellRef.current = editingCell;
  const cellDraftRef = React.useRef(cellDraft);
  cellDraftRef.current = cellDraft;
  // Keep fresh dims for the ResizeObserver callback
  const dimsRef = React.useRef({ w: item.w, h: item.h });
  dimsRef.current = { w: item.w, h: item.h };

  // Set of cell keys currently selected (single cell or rectangle)
  const selectedKeys = React.useMemo(() => {
    const set = new Set();
    if (selRange) {
      const [ar, ac] = selRange.anchor.split(',').map(Number);
      const [fr, fc] = selRange.focus.split(',').map(Number);
      for (let r = Math.min(ar,fr); r <= Math.max(ar,fr); r++)
        for (let c = Math.min(ac,fc); c <= Math.max(ac,fc); c++)
          set.add(`${r},${c}`);
    } else if (selectedCell) {
      set.add(selectedCell);
    }
    return set;
  }, [selRange, selectedCell]);

  // Clear cell selection when the canvas item is no longer selected
  React.useEffect(() => {
    if (!selected) {
      // Persist any in-progress edit before clearing (onBlur won't fire on unmount)
      if (editingCellRef.current != null) updateCellValue(editingCellRef.current, cellDraftRef.current);
      setSelectedCell(null);
      setSelRange(null);
      setEditingCell(null);
      setCellDraft('');
    }
  }, [selected]);

  // Enforce a minimum height (rows fill the rest) and a minimum width (columns need room).
  // Rows stretch to fill any extra height, so the user can resize taller without white space.
  React.useEffect(() => {
    const TITLE = (item.showTitle === true) ? 36 : 0;
    const minH = 32 + TITLE + rows * 30 + 4;
    const minW = 30 + cols * (colWGuardado ? MIN_COL_A_MANO : MIN_COL_W) + 4;
    const patch = {};
    if ((item.h || 0) < minH) patch.h = minH;
    if ((item.w || 0) < minW) patch.w = minW;
    // Silent resize so it doesn't pollute the undo history
    if (Object.keys(patch).length) (onResize || onUpdate)(patch);
  }, [rows, cols, item.showTitle]);

  // Are we currently building a formula in some cell?
  const buildingFormula = editingCell && cellDraft.trim().startsWith('=');
  // Live preview of a range being dragged while building a formula
  const [rangePreview, setRangePreview] = React.useState(null); // { start: 'r,c', end: 'r,c' }

  // Start a click/drag selection over cells to insert a reference or range into the formula
  const startRefDrag = (startKey, e) => {
    e.preventDefault(); // keep the editing input focused
    let endKey = startKey;
    setRangePreview({ start: startKey, end: startKey });
    const onMove = (ev) => {
      const el = document.elementFromPoint(ev.clientX, ev.clientY);
      const cellEl = el && el.closest ? el.closest('[data-cell-key]') : null;
      // Only accept cells that belong to THIS table (avoids selecting cells from another table)
      if (cellEl && cellEl.dataset.cellKey && cellEl.dataset.tableId === item.id) {
        const k = cellEl.dataset.cellKey;
        const [r, c] = k.split(',').map(Number);
        if (r >= 0 && r < rows && c >= 0 && c < cols) {
          endKey = k;
          setRangePreview({ start: startKey, end: endKey });
        }
      }
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setRangePreview(null);
      // Single click (no drag): toggle — if the reference is already in the formula, remove it
      if (startKey === endKey) {
        const ref = keyToRef(startKey);
        const tokenRe = new RegExp('\\b' + ref + '\\b');
        if (tokenRe.test(cellDraftRef.current)) { removeRef(ref); return; }
        insertRef(ref);
        return;
      }
      insertRef(`${keyToRef(startKey)}:${keyToRef(endKey)}`);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Normal cell selection drag (Excel-style): click to select one, drag to select a rectangle
  const startSelectDrag = (startKey, e) => {
    e.stopPropagation();
    // Persist any in-progress edit before switching cells (onBlur won't fire on unmount)
    if (editingCellRef.current != null) updateCellValue(editingCellRef.current, cellDraftRef.current);
    setSelectedCell(startKey);
    setSelRange({ anchor: startKey, focus: startKey });
    setEditingCell(null);
    setCellDraft('');
    let moved = false;
    const onMove = (ev) => {
      const el = document.elementFromPoint(ev.clientX, ev.clientY);
      const cellEl = el && el.closest ? el.closest('[data-cell-key]') : null;
      if (cellEl && cellEl.dataset.cellKey && cellEl.dataset.tableId === item.id) {
        const k = cellEl.dataset.cellKey;
        const [r, c] = k.split(',').map(Number);
        if (r >= 0 && r < rows && c >= 0 && c < cols) {
          moved = true;
          setSelRange({ anchor: startKey, focus: k });
          setSelectedCell(k);
        }
      }
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      if (!moved) setSelRange({ anchor: startKey, focus: startKey });
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Move cell selection helper for keyboard navigation
  const moveCell = (dr, dc, save = true) => {
    if (!selectedCell) return;
    const [r, c] = selectedCell.split(',').map(Number);
    const nr = Math.max(0, Math.min(rows - 1, r + dr));
    const nc = Math.max(0, Math.min(cols - 1, c + dc));
    if (save && editingCell) {
      updateCellValue(editingCell, cellDraft);
    }
    const key = `${nr},${nc}`;
    setSelectedCell(key);
    setSelRange({ anchor: key, focus: key });
    setEditingCell(key);
    setCellDraft(cells[key]?.value || '');
  };

  const clampCell = (key, newRows, newCols) => {
    if (!key) return null;
    const [r, c] = key.split(',').map(Number);
    if (r >= newRows || c >= newCols) return null;
    return `${Math.min(r, newRows - 1)},${Math.min(c, newCols - 1)}`;
  };

  // Expose the selected cell + updater globally so the context sidebar can edit it
  React.useEffect(() => {
    if (selectedCell != null) {
      window._focusedTableCell = {
        itemId: item.id,
        cellKey: selectedCell,
        cellData: cells[selectedCell] || {},
        // Apply a patch to ALL currently selected cells (range or single)
        updateCell: (patch) => {
          const next = { ...cells };
          const keys = selectedKeys.size ? Array.from(selectedKeys) : [selectedCell];
          keys.forEach(k => { next[k] = { ...(next[k] || {}), ...patch }; });
          onUpdate({ cells: next });
        },
        addRow: () => {
          // Grow the node by one row's current height so rows stay consistent
          const headersH = 32 + (item.showTitle === true ? 36 : 0) + 4;
          const rowH = Math.max(30, ((item.h || 220) - headersH) / rows);
          // With heights set by hand the new row gets the average one, and the list grows with it.
          if (rowHGuardado) {
            const media = Math.round(rowHGuardado.reduce((a, b) => a + b, 0) / rows);
            onUpdate({ rows: rows + 1, rowH: [...rowHGuardado, media], h: Math.round((item.h || 220) + media) });
            return;
          }
          onUpdate({ rows: rows + 1, h: Math.round((item.h || 220) + rowH) });
        },
        addCol: () => {
          if (colWGuardado) {
            const media = Math.round(colWGuardado.reduce((a, b) => a + b, 0) / cols);
            onUpdate({ cols: cols + 1, colW: [...colWGuardado, media], w: Math.round((item.w || 380) + media) });
            return;
          }
          const colW = Math.max(MIN_COL_W, ((item.w || 380) - 30) / cols);
          onUpdate({ cols: cols + 1, w: Math.round((item.w || 380) + colW) });
        },
        removeRow: () => {
          if (rows <= 1) return;
          // Remove the LAST row (preserves data in rows 1, 2, 3…)
          const lastR = rows - 1;
          const next = {};
          Object.keys(cells).forEach(k => {
            const [r, c] = k.split(',').map(Number);
            if (r < lastR) next[k] = cells[k];
          });
          const headersH = 32 + (item.showTitle === true ? 36 : 0) + 4;
          const rowH = rowHGuardado ? rowHGuardado[lastR] : Math.max(30, ((item.h || 220) - headersH) / rows);
          const extraFila = rowHGuardado ? { rowH: rowHGuardado.slice(0, lastR) } : {};
          onUpdate({ rows: rows - 1, cells: next, ...extraFila, h: Math.round(Math.max(headersH + 30, (item.h || 220) - rowH)) });
          // Keep selection valid
          const [sr, sc] = selectedCell.split(',').map(Number);
          if (sr >= lastR) { const k = `${lastR - 1},${sc}`; setSelectedCell(k); setSelRange({ anchor: k, focus: k }); }
        },
        removeCol: () => {
          if (cols <= 1) return;
          // Remove the LAST column (preserves data in columns A, B, C…)
          const lastC = cols - 1;
          const next = {};
          Object.keys(cells).forEach(k => {
            const [r, c] = k.split(',').map(Number);
            if (c < lastC) next[k] = cells[k];
          });
          const colW = colWGuardado ? colWGuardado[lastC] : Math.max(MIN_COL_W, ((item.w || 380) - 30) / cols);
          const extraCol = colWGuardado ? { colW: colWGuardado.slice(0, lastC) } : {};
          onUpdate({ cols: cols - 1, cells: next, ...extraCol, w: Math.round(Math.max(30 + MIN_COL_A_MANO, (item.w || 380) - colW)) });
          const [sr, sc] = selectedCell.split(',').map(Number);
          if (sc >= lastC) { const k = `${sr},${lastC - 1}`; setSelectedCell(k); setSelRange({ anchor: k, focus: k }); }
        },
        clearCellSelection: () => { setSelectedCell(null); setSelRange(null); setEditingCell(null); },
        startFormula: () => {
          setSelRange({ anchor: selectedCell, focus: selectedCell });
          setEditingCell(selectedCell);
          setCellDraft('=');
          setSuggestActive(0);
        },
        isEditingCell: () => editingCellRef.current != null,
        moveSelection: (dr, dc) => {
          const [r, c] = selectedCell.split(',').map(Number);
          const nr = Math.max(0, Math.min(rows - 1, r + dr));
          const nc = Math.max(0, Math.min(cols - 1, c + dc));
          const key = `${nr},${nc}`;
          setSelectedCell(key);
          setSelRange({ anchor: key, focus: key });
        },
        typeChar: (ch) => {
          // Excel-style: typing on a selected cell enters edit mode. If already editing
          // this cell (focus race), append instead of replacing — prevents text from resetting.
          if (editingCellRef.current === selectedCell) {
            setCellDraft(cellDraftRef.current + ch);
          } else {
            setSelRange({ anchor: selectedCell, focus: selectedCell });
            setEditingCell(selectedCell);
            setCellDraft(ch);
          }
          setSuggestActive(0);
        },
        editCell: () => {
          // F2 / Enter to edit keeping existing content
          setEditingCell(selectedCell);
          setCellDraft(cells[selectedCell]?.value || '');
        },
        clearContent: () => {
          // Clear value of ALL selected cells (keep formatting). Used by Delete/Backspace.
          const next = { ...cells };
          const keys = selectedKeys.size ? Array.from(selectedKeys) : [selectedCell];
          keys.forEach(k => { if (next[k]) next[k] = { ...next[k], value: '' }; });
          onUpdate({ cells: next });
        },
      };
      window._notifyFocusedRowChanged?.();
    } else {
      if (window._focusedTableCell?.itemId === item.id) {
        window._focusedTableCell = null;
        window._notifyFocusedRowChanged?.();
      }
    }
  }, [selectedCell, selectedKeys, cells, rows, cols, item.id, item.colW, item.rowH, item.w, item.h]);

  // ── Resizing a column or a row by its edge in the header ──
  // The first drag freezes every column (or row) at the size it has on screen,
  // so only the one being dragged changes and the node grows or shrinks by the
  // same amount. While dragging, only this component's state changes (the
  // table spills over its node for a moment); on release it is ONE normal
  // change, so a single Ctrl+Z undoes it.
  const midePx = (sel) => {
    const z = window.odiZoomActual || 1;
    return Array.from(boxRef.current ? boxRef.current.querySelectorAll(sel) : []).map(el => Math.round(el.getBoundingClientRect()[sel === '.tbl-row' ? 'height' : 'width'] / z));
  };
  const empiezaTamano = (eje, i, e) => {
    e.stopPropagation();
    e.preventDefault();
    const esCol = eje === 'col';
    const base = esCol ? (colWGuardado ? colWGuardado.slice() : midePx('.tbl-colhead')) : (rowHGuardado ? rowHGuardado.slice() : midePx('.tbl-row'));
    if (base.length !== (esCol ? cols : rows)) return;
    const z = window.odiZoomActual || 1;
    const x0 = esCol ? e.clientX : e.clientY;
    const lado0 = esCol ? (item.w || 380) : (item.h || 220);
    const suma0 = base.reduce((a, b) => a + b, 0);
    const minimo = esCol ? MIN_COL_A_MANO : MIN_FILA;
    let ultimo = null;
    document.body.classList.add(esCol ? 'odi-tbl-col' : 'odi-tbl-fila');
    const calcula = (ev) => {
      const d = ((esCol ? ev.clientX : ev.clientY) - x0) / z;
      const lista = base.slice();
      lista[i] = Math.round(Math.max(minimo, base[i] + d));
      const lado = Math.round(lado0 + (lista.reduce((a, b) => a + b, 0) - suma0));
      return esCol ? { colW: lista, w: lado } : { rowH: lista, h: lado };
    };
    const mueve = (ev) => { ultimo = calcula(ev); setArrastreTbl(ultimo); };
    const suelta = () => {
      window.removeEventListener('pointermove', mueve);
      window.removeEventListener('pointerup', suelta);
      window.removeEventListener('pointercancel', suelta);
      document.body.classList.remove('odi-tbl-col', 'odi-tbl-fila');
      setArrastreTbl(null);
      if (ultimo) onUpdate(ultimo);
    };
    window.addEventListener('pointermove', mueve);
    window.addEventListener('pointerup', suelta);
    window.addEventListener('pointercancel', suelta);
  };
  // Double click on a column edge: fit it to its longest text, as in Excel.
  const ajustaColumna = (c, e) => {
    e.stopPropagation();
    e.preventDefault();
    const base = colWGuardado ? colWGuardado.slice() : midePx('.tbl-colhead');
    if (base.length !== cols || !boxRef.current) return;
    let ancho = MIN_COL_A_MANO;
    boxRef.current.querySelectorAll(`.tbl-cell[data-cell-key$=",${c}"] .tbl-cell-view`).forEach(v => {
      ancho = Math.max(ancho, v.scrollWidth + 14);
    });
    const lista = base.slice();
    lista[c] = Math.round(Math.min(600, ancho));
    onUpdate({ colW: lista, w: Math.round((item.w || 380) + (lista[c] - base[c])) });
  };

  const updateCellValue = (key, value) => {
    let v = value;
    // Auto-close unbalanced parentheses for formulas
    if (v && v.startsWith('=')) {
      const open = (v.match(/\(/g) || []).length;
      const close = (v.match(/\)/g) || []).length;
      if (open > close) v = v + ')'.repeat(open - close);
    }
    const next = { ...cells };
    next[key] = { ...(next[key] || {}), value: v };
    onUpdate({ cells: next });
  };

  // Save the in-progress edit (the input doesn't fire onBlur when it unmounts on cell switch,
  // so we must persist the draft explicitly before changing/clearing the editing cell).
  const commitEdit = () => {
    if (editingCellRef.current != null) {
      updateCellValue(editingCellRef.current, cellDraftRef.current);
    }
  };

  // key "r,c" → "A1"
  const keyToRef = (key) => { const [r, c] = key.split(',').map(Number); return colLetter(c) + (r + 1); };

  // Insert arbitrary text at the cursor of the editing input
  const insertText = (text) => {
    const input = cellInputRef.current;
    if (!input) { setCellDraft(d => d + text); return; }
    const start = input.selectionStart ?? cellDraft.length;
    const end = input.selectionEnd ?? cellDraft.length;
    const nd = cellDraft.slice(0, start) + text + cellDraft.slice(end);
    setCellDraft(nd);
    requestAnimationFrame(() => {
      const el = cellInputRef.current;
      if (el) { el.focus(); const pos = start + text.length; el.setSelectionRange(pos, pos); }
    });
  };

  // Insert a reference (single "A1" or range "A1:C3"), auto-adding a comma when inside function args
  const insertRef = (refStr) => {
    const input = cellInputRef.current;
    const start = input ? (input.selectionStart ?? cellDraft.length) : cellDraft.length;
    const before = cellDraft.slice(0, start);
    const openParens = (before.match(/\(/g) || []).length - (before.match(/\)/g) || []).length;
    const lastChar = before.replace(/\s+$/, '').slice(-1);
    const needsComma = openParens > 0 && /[A-Za-z0-9)]/.test(lastChar);
    insertText((needsComma ? ',' : '') + refStr);
  };

  // Remove a reference token (e.g. "A1") from the formula, cleaning up an adjacent comma
  const removeRef = (refStr) => {
    let d = cellDraftRef.current;
    const tries = [
      new RegExp(',\\s*' + refStr + '\\b'),   // ",A1"
      new RegExp('\\b' + refStr + '\\s*,'),    // "A1,"
      new RegExp('\\b' + refStr + '\\b'),      // "A1"
    ];
    for (const re of tries) {
      if (re.test(d)) { d = d.replace(re, ''); break; }
    }
    setCellDraft(d);
    requestAnimationFrame(() => cellInputRef.current?.focus());
  };

  const showTitle = item.showTitle === true;
  const showCaption = item.showCaption === true;

  // Compute filtered formula suggestions based on what's typed after =
  const showSuggest = editingCell && cellDraft.startsWith('=') && !cellDraft.includes('(');
  const suggestFilter = showSuggest ? cellDraft.slice(1).toUpperCase().trim() : '';
  const suggestList = showSuggest
    ? FORMULA_FUNCTIONS.filter(f => f.name.startsWith(suggestFilter))
    : [];
  const applySuggest = (fnName) => {
    // Re-assert edit mode in case the input blurred when the dropdown was clicked
    if (selectedCell) setEditingCell(selectedCell);
    setCellDraft(`=${fnName}(`);
    requestAnimationFrame(() => cellInputRef.current?.focus());
  };

  // Dropdown screen position — placed right below the selected cell (portal, so it's never clipped)
  const [suggestPos, setSuggestPos] = React.useState(null);
  React.useLayoutEffect(() => {
    if (showSuggest && suggestList.length && cellInputRef.current) {
      const cellEl = cellInputRef.current.closest('.tbl-cell') || cellInputRef.current;
      const r = cellEl.getBoundingClientRect();
      setSuggestPos({ left: r.left, top: r.bottom + 2, width: Math.max(160, r.width) });
    } else {
      setSuggestPos(null);
    }
  }, [showSuggest, editingCell, cellDraft, suggestList.length]);

  // Highlight cells referenced in the formula being built (parsed refs + live drag preview)
  const referencedKeys = React.useMemo(() => {
    const set = new Set();
    if (buildingFormula) {
      // Expand ranges A1:C3 and single refs from the draft
      const upper = cellDraft.toUpperCase();
      const rangeRe = /([A-Z]+)(\d+):([A-Z]+)(\d+)/g;
      let consumed = upper;
      let rm;
      while ((rm = rangeRe.exec(upper))) {
        const c1 = colIndexFromLetters(rm[1]), r1 = parseInt(rm[2],10)-1;
        const c2 = colIndexFromLetters(rm[3]), r2 = parseInt(rm[4],10)-1;
        for (let r = Math.min(r1,r2); r <= Math.max(r1,r2); r++)
          for (let c = Math.min(c1,c2); c <= Math.max(c1,c2); c++)
            if (r >= 0 && c >= 0) set.add(`${r},${c}`);
        consumed = consumed.replace(rm[0], ' '.repeat(rm[0].length));
      }
      const singleRe = /([A-Z]+)(\d+)/g;
      let m;
      while ((m = singleRe.exec(consumed))) {
        const cc = colIndexFromLetters(m[1]);
        const rr = parseInt(m[2], 10) - 1;
        if (rr >= 0 && cc >= 0) set.add(`${rr},${cc}`);
      }
    }
    // Live drag preview
    if (rangePreview) {
      const [sr, sc] = rangePreview.start.split(',').map(Number);
      const [er, ec] = rangePreview.end.split(',').map(Number);
      for (let r = Math.min(sr,er); r <= Math.max(sr,er); r++)
        for (let c = Math.min(sc,ec); c <= Math.max(sc,ec); c++)
          set.add(`${r},${c}`);
    }
    return set;
  }, [buildingFormula, cellDraft, rangePreview]);

  return (
    <div className="table-card" style={{
      width: arrastreTbl && arrastreTbl.w ? arrastreTbl.w + 'px' : '100%',
      height: arrastreTbl && arrastreTbl.h ? arrastreTbl.h + 'px' : '100%',
    }}>
      <div className="item-card">
        <div ref={boxRef} className="tbl-box" style={{ background: bg }}>
          {/* Title row (if enabled) — above the A,B,C references */}
          {showTitle && (
            <div className="tbl-title-row">
              <input
                className="tbl-title"
                value={title}
                placeholder={window.t('Nueva Tabla', 'New Table')}
                onChange={(e)=>onUpdate({ title: { es: e.target.value, en: e.target.value } })}
                onClick={(e)=>e.stopPropagation()}
                onMouseDown={(e)=>e.stopPropagation()}
                onDoubleClick={(e)=>e.stopPropagation()}
              />
            </div>
          )}
          {/* Column header row */}
          <div className="tbl-colhead-row" style={{gridTemplateColumns: colTemplate, background: isWhite ? null : bg}}>
            <div className="tbl-corner" style={!isWhite ? { background: bg } : null}/>
            {Array.from({length: cols}, (_, c) => (
              <div
                key={c}
                className={`tbl-colhead ${selectedCell && selectedCell.split(',')[1] === String(c) ? 'active' : ''}`}
                style={!isWhite ? { background: bg } : null}
              >
                {colLetter(c)}
                <span
                  className="tbl-col-asa"
                  title={window.t('Arrastra para cambiar el ancho (doble clic: ajustar al texto)', 'Drag to change the width (double click: fit to the text)')}
                  onPointerDown={(e) => empiezaTamano('col', c, e)}
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => e.stopPropagation()}
                  onDoubleClick={(e) => ajustaColumna(c, e)}
                />
              </div>
            ))}
          </div>
          {/* Data rows */}
          <div className="tbl-grid">
            {Array.from({length: rows}, (_, r) => (
              <div key={r} className="tbl-row" style={rowH ? { gridTemplateColumns: colTemplate, flex: `${rowH[r]} 1 0` } : { gridTemplateColumns: colTemplate }}>
                <div
                  className={`tbl-rownum ${selectedCell && selectedCell.split(',')[0] === String(r) ? 'active' : ''}`}
                  style={!isWhite ? { background: bg } : null}
                >{r + 1}
                  <span
                    className="tbl-fila-asa"
                    title={window.t('Arrastra para cambiar el alto', 'Drag to change the height')}
                    onPointerDown={(e) => empiezaTamano('fila', r, e)}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => e.stopPropagation()}
                    onDoubleClick={(e) => e.stopPropagation()}
                  />
                </div>
                {Array.from({length: cols}, (_, c) => {
                  const key = `${r},${c}`;
                  const cell = cells[key] || {};
                  const isSel = selectedCell === key;
                  const isEd = editingCell === key;
                  const displayValue = cell.value && cell.value.startsWith('=')
                    ? evaluateFormula(cell.value, cells)
                    : (cell.value || '');
                  const style = {
                    background: cell.color || 'transparent',
                    fontWeight: cell.bold ? 700 : 400,
                    fontStyle: cell.italic ? 'italic' : 'normal',
                    textDecoration: [cell.underline && 'underline', cell.strike && 'line-through'].filter(Boolean).join(' ') || 'none',
                    textAlign: cell.align || 'left',
                    color: cell.textColor || 'inherit',
                    // The toolbar's "Size" (discussion 19): same multiplier as notes, base 14 px.
                    fontSize: `calc(14px * var(--vista-escala, ${item.textScale || 1}))`,
                  };
                  return (
                    <div
                      key={c}
                      data-cell-key={key}
                      data-table-id={item.id}
                      className={`tbl-cell ${selectedKeys.has(key) ? 'selected' : ''} ${selectedCell === key ? 'focus' : ''} ${referencedKeys.has(key) ? 'ref-highlight' : ''}`}
                      style={style}
                      onClick={(e)=>e.stopPropagation()}
                      onDoubleClick={(e)=>{
                        e.stopPropagation();
                        if (buildingFormula && editingCell !== key) return;
                        setSelectedCell(key);
                        setSelRange({ anchor: key, focus: key });
                        setEditingCell(key);
                        setCellDraft(cell.value || '');
                      }}
                      onMouseDown={(e)=>{
                        e.stopPropagation();
                        // Formula building: click/drag over cells to insert a reference or range
                        if (buildingFormula && editingCell !== key) {
                          startRefDrag(key, e);
                          return;
                        }
                        // First gesture on a not-yet-selected table only selects the node
                        gestureSelectedRef.current = !!selected;
                        if (!selected) { if (onSelectItem) onSelectItem(item.id); return; }
                        // Excel-style: click selects the cell, drag selects a range (no edit until double-click)
                        startSelectDrag(key, e);
                      }}
                    >
                      {isEd ? (
                        <>
                          <input
                            autoFocus
                            key="tbl-cell-edit"
                            ref={cellInputRef}
                            name="tbl-cell-edit"
                            autoComplete="off"
                            data-lpignore="true"
                            className="tbl-cell-input"
                            value={cellDraft}
                            style={{textAlign: cell.align || 'left'}}
                            onClick={(e)=>e.stopPropagation()}
                            onMouseDown={(e)=>e.stopPropagation()}
                            onChange={(e)=>{ setCellDraft(e.target.value); setSuggestActive(0); }}
                            onBlur={()=>{ updateCellValue(key, cellDraft); setEditingCell(null); setCellDraft(''); }}
                            onKeyDown={(e)=>{
                              // Formula suggestion navigation takes priority
                              if (showSuggest && suggestList.length) {
                                if (e.key === 'ArrowDown') { e.preventDefault(); setSuggestActive(i => (i + 1) % suggestList.length); return; }
                                if (e.key === 'ArrowUp')   { e.preventDefault(); setSuggestActive(i => (i - 1 + suggestList.length) % suggestList.length); return; }
                                if (e.key === 'Tab' || e.key === 'Enter') {
                                  e.preventDefault();
                                  const fn = suggestList[suggestActive] || suggestList[0];
                                  if (fn) applySuggest(fn.name);
                                  return;
                                }
                                if (e.key === 'Escape') { setEditingCell(null); setCellDraft(''); return; }
                              }
                              // Excel-like navigation
                              if (e.key === 'Tab') {
                                e.preventDefault();
                                moveCell(0, e.shiftKey ? -1 : 1);
                                return;
                              }
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                moveCell(e.shiftKey ? -1 : 1, 0);
                                return;
                              }
                              if (e.key === 'Escape') { setEditingCell(null); setCellDraft(''); e.target.blur(); return; }
                              // (arrow keys move the text cursor while editing — like Excel)
                            }}
                          />
                          {showSuggest && suggestList.length > 0 && suggestPos && ReactDOM.createPortal(
                            <div
                              className="tbl-formula-suggest"
                              style={{ position:'fixed', left: suggestPos.left, top: suggestPos.top, minWidth: suggestPos.width }}
                              onMouseDown={(e)=>e.preventDefault()}
                            >
                              {suggestList.map((f, i) => (
                                <button
                                  key={f.name}
                                  className={`tbl-formula-suggest-item ${i === suggestActive ? 'active' : ''}`}
                                  onMouseDown={(e)=>{ e.preventDefault(); e.stopPropagation(); }}
                                  onClick={(e)=>{ e.stopPropagation(); applySuggest(f.name); }}
                                  onMouseEnter={()=>setSuggestActive(i)}
                                >
                                  {f.name}
                                  <span className="desc">{f.desc[lang]}</span>
                                </button>
                              ))}
                              <div className="tbl-formula-help">
                                {window.t('↑↓ navegar · Tab/Enter elegir', '↑↓ navigate · Tab/Enter pick')}
                              </div>
                            </div>,
                            document.body
                          )}
                        </>
                      ) : (
                        <span className="tbl-cell-view">{displayValue}</span>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

// ──────────────── COMMENT ────────────────
// Behaves like a Note (rich contentEditable + text-format sidebar) but with a
// user header (avatar + name) on top.
function CommentItem({ item, lang, onUpdate, editing }) {
  const ref = React.useRef(null);
  usaCursorAlEditar(ref, editing);
  const html = (item.text && (item.text[lang] || item.text.es || item.text.en)) || '';
  const bg = window.resolveStickyColor ? window.resolveStickyColor(item.color || 'cream') : null;
  const isDarkBg = ['olive','wine','dark','green','red','purple'].includes(item.color);

  React.useEffect(() => {
    if (!ref.current) return;
    if (ref.current.innerHTML !== html) ref.current.innerHTML = html;
  }, [html, lang, editing]);

  // Focus the editor and drop the caret at the end when entering edit mode
  React.useEffect(() => {
    if (!editing || !ref.current) return;
    ref.current.focus();
    const r = document.createRange();
    r.selectNodeContents(ref.current);
    r.collapse(false);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
  }, [editing]);

  const onInput = () => {
    if (!ref.current) return;
    onUpdate({ text: { es: ref.current.innerHTML, en: ref.current.innerHTML } });
  };

  return (
    <div className="comment-card" style={{width:'100%', height:'100%'}}>
      <div className="item-card" style={{ background: bg, color: window.nodeInk(item) }}>
        <div className="comment-head">
          <div className="comment-avatar" style={{background: COLOR_HEX_RESOLVED[colorClass(item.avatarColor || 'sage')]}}>
            {item.avatar || 'A'}
          </div>
          <div className="comment-name">{item.name}</div>
        </div>
        {editing ? (
          <div
            ref={ref}
            className="note-edit rich comment-rich"
            contentEditable
            suppressContentEditableWarning
            spellCheck={true}
            data-placeholder={window.t('Escribe un comentario…', 'Write a comment…')}
            onInput={onInput}
            onClick={(e)=>e.stopPropagation()}
            onMouseDown={(e)=>e.stopPropagation()}
            onKeyDown={(e)=>{ if (e.key==='Escape') e.target.blur(); }}
            style={{ color: window.nodeInk(item), fontSize: `calc(13.5px * var(--node-scale, 1) * var(--vista-escala, ${item.textScale || 1}))` }}
          />
        ) : (
          <div ref={ref} className="note-inner rich comment-rich" style={{ color: window.nodeInk(item), fontSize: `calc(13.5px * var(--node-scale, 1) * var(--vista-escala, ${item.textScale || 1}))` }}/>
        )}
        {item.showCaption && (
          <div className="node-caption-row">
            <NodeCaption item={item} lang={lang} onUpdate={onUpdate} autoGrow/>
          </div>
        )}
      </div>
    </div>
  );
}

// ──────────────── AUDIO ────────────────
// Helper: luminance-based dark-color check (same logic as Column strip)
function isAudioColorDark(hex) {
  if (!hex || hex === '#FFFFFF' || hex === '#ffffff') return false;
  const c = hex.replace('#', '');
  const r = parseInt(c.substring(0, 2), 16);
  const g = parseInt(c.substring(2, 4), 16);
  const b = parseInt(c.substring(4, 6), 16);
  // Relative luminance formula
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum < 0.5;
}

function AudioItem({ item, lang, onUpdate }) {
  const audioRef = React.useRef(null);
  const fileInputRef = React.useRef(null);
  const hasAudio = !!item.src;

  const [playing, setPlaying] = React.useState(false);
  const [muted, setMuted] = React.useState(false);
  const [currentTime, setCurrentTime] = React.useState(0);
  const [duration, setDuration] = React.useState(0);
  const [editingName, setEditingName] = React.useState(false);
  const [nameInput, setNameInput] = React.useState('');
  const nameInputRef = React.useRef(null);

  // Sync loop state to DOM
  React.useEffect(() => {
    if (audioRef.current) {
      audioRef.current.loop = !!item.loop;
    }
  }, [item.loop]);

  // Handle source changes - restart playback state if src changes
  React.useEffect(() => {
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
  }, [item.src]);

  // Focus input when entering edit mode
  React.useEffect(() => {
    if (editingName && nameInputRef.current) {
      nameInputRef.current.focus();
      nameInputRef.current.select();
    }
  }, [editingName]);

  const togglePlay = (e) => {
    e.stopPropagation();
    if (!audioRef.current) return;
    if (playing) {
      audioRef.current.pause();
      setPlaying(false);
    } else {
      audioRef.current.play()
        .then(() => setPlaying(true))
        .catch(err => console.error("Playback failed:", err));
    }
  };

  const toggleMute = (e) => {
    e.stopPropagation();
    if (!audioRef.current) return;
    const nextMute = !muted;
    audioRef.current.muted = nextMute;
    setMuted(nextMute);
  };

  const handleTimeUpdate = () => {
    if (!audioRef.current) return;
    setCurrentTime(audioRef.current.currentTime);
  };

  const handleLoadedMetadata = () => {
    if (!audioRef.current) return;
    setDuration(audioRef.current.duration);
  };

  const handleEnded = () => {
    setPlaying(false);
    setCurrentTime(0);
  };

  const handleScrub = (e) => {
    e.stopPropagation();
    if (!audioRef.current) return;
    const val = parseFloat(e.target.value);
    audioRef.current.currentTime = val;
    setCurrentTime(val);
  };

  const triggerFilePick = (e) => {
    e.stopPropagation();
    fileInputRef.current?.click();
  };

  const onFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('audio/')) {
      alert(window.t('Por favor selecciona un archivo de audio válido.', 'Please select a valid audio file.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      onUpdate({
        src: reader.result,
        name: file.name,
        _originalName: file.name,
        size: file.size,
        rutaOrigen: window.rutaDeArchivo ? window.rutaDeArchivo(file) : null
      });
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const startEditName = (e) => {
    e.stopPropagation();
    setNameInput(item.name || item._originalName || 'audio.mp3');
    setEditingName(true);
  };

  const commitName = () => {
    const trimmed = nameInput.trim();
    // If empty, revert to the original filename stored when the file was first loaded
    const resolved = trimmed || item._originalName || 'audio.mp3';
    onUpdate({ name: resolved });
    setEditingName(false);
  };

  const formatTime = (time) => {
    if (isNaN(time) || time === Infinity) return '0:00';
    const mins = Math.floor(time / 60);
    const secs = Math.floor(time % 60);
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  };

  const formatSize = (bytes) => {
    if (!bytes) return '';
    const mb = bytes / (1024 * 1024);
    return `${mb.toFixed(1).replace('.', ',')} MB`;
  };

  const bg = window.resolveStickyColor ? window.resolveStickyColor(item.color || 'white') : '#FFFFFF';
  const isDark = isAudioColorDark(bg);
  // On a light background the ink is FIXED dark, not 'inherit' nor var(--ink-3).
  // The audio card is always painted light if no color was chosen, but those
  // two values are decided by the theme: in dark mode they came out almost
  // white and the file name vanished against the card's own white.
  const nameColor = isDark ? 'white' : '#1A1A1A';
  const metaColor = isDark ? 'rgba(255,255,255,0.65)' : '#595459';

  if (!hasAudio) {
    return (
      <div className="audio-card empty" style={{ width: '100%', height: '100%' }}>
        <div className="item-card" style={{ backgroundColor: bg }}>
          <div className="audio-empty" onClick={triggerFilePick}>
            <span className="material-symbols-rounded">cloud_upload</span>
            <span style={{ fontSize: 11, fontWeight: 700, textAlign: 'center', lineHeight: 1.3 }}>
              {window.t('Clic para subir un audio', 'Click to upload audio')}
            </span>
            <input ref={fileInputRef} type="file" accept="audio/*" style={{ display: 'none' }} onChange={onFileChange} />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="audio-card" style={{ width: '100%', height: '100%' }}>
      <div className="item-card" style={{ backgroundColor: bg }}>
        {/* Custom audio element */}
        <audio
          ref={audioRef}
          src={displayMediaSrc(item)}
          onTimeUpdate={handleTimeUpdate}
          onLoadedMetadata={handleLoadedMetadata}
          onEnded={handleEnded}
        />

        {/* Custom Player Header — header itself is draggable; only the controls stop propagation */}
        <div className="audio-player-header">
          <button className="audio-play-btn" onClick={togglePlay} onMouseDown={(e)=>e.stopPropagation()} title={playing ? 'Pause' : 'Play'}>
            <span className="material-symbols-rounded">{playing ? 'pause' : 'play_arrow'}</span>
          </button>

          <button className="audio-volume-btn" onClick={toggleMute} onMouseDown={(e)=>e.stopPropagation()} title={muted ? 'Unmute' : 'Mute'}>
            <span className="material-symbols-rounded">{muted ? 'volume_off' : 'volume_up'}</span>
          </button>

          <div className="audio-scrubber-container">
            <input
              type="range"
              className="audio-scrubber"
              min={0}
              max={duration || 100}
              value={currentTime || 0}
              onChange={handleScrub}
              onMouseDown={(e)=>e.stopPropagation()}
            />
            <div
              className="audio-scrubber-progress"
              style={{ width: `${(currentTime / (duration || 1)) * 100}%` }}
            />
          </div>

          <div className="audio-time">
            {formatTime(currentTime)} / {formatTime(duration)}
          </div>
        </div>

        {/* Card Body */}
        <div className="audio-body">
          {/* Music file icon */}
          <svg className="audio-file-icon" viewBox="0 0 32 38" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M22 0H3C1.35 0 0 1.35 0 3V35C0 36.65 1.35 38 3 38H29C30.65 38 32 36.65 32 35V10L22 0Z" fill="#F1F3F5"/>
            <path d="M22 0V10H32L22 0Z" fill="#DCDCE0"/>
            <path d="M3 36.5H29C29.8284 36.5 30.5 35.8284 30.5 35V11H21V1.5H3C2.17157 1.5 1.5 2.17157 1.5 3V35C1.5 35.8284 2.17157 36.5 3 36.5Z" stroke="var(--line)" strokeWidth="1.5"/>
            <path d="M21 1.5L30.5 11" stroke="var(--line)" strokeWidth="1.5"/>
            <circle cx="11" cy="24" r="2.5" fill="#4A90E2" stroke="var(--line)" strokeWidth="1.25"/>
            <circle cx="19" cy="21" r="2.5" fill="#4A90E2" stroke="var(--line)" strokeWidth="1.25"/>
            <path d="M13.5 24V14H21.5V21" stroke="var(--line)" strokeWidth="1.25" fill="none"/>
            <path d="M13.5 17.5H21.5" stroke="var(--line)" strokeWidth="1.25"/>
          </svg>

          <div className="audio-details">
            {item.showTitle !== false && (editingName ? (
              <input
                ref={nameInputRef}
                className="audio-name-input"
                value={nameInput}
                style={{ color: nameColor }}
                onChange={(e) => setNameInput(e.target.value)}
                onBlur={commitName}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === 'Escape') {
                    if (e.key === 'Escape') setNameInput(item.name || item._originalName || 'audio.mp3');
                    nameInputRef.current?.blur();
                  }
                }}
                onClick={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
              />
            ) : (
              <div
                className="audio-file-name"
                title={item.name || 'audio.mp3'}
                style={{ color: nameColor, cursor: 'text' }}
                onDoubleClick={startEditName}
              >
                {item.name || 'audio.mp3'}
              </div>
            ))}
            <div className="audio-actions" onMouseDown={(e) => e.stopPropagation()} style={{ color: metaColor }}>
              <a
                className="audio-download-link"
                href={item.src}
                download={item.name || 'audio.mp3'}
                style={{ color: metaColor }}
              >
                {window.t('Descargar', 'Download')}
              </a>
              <span>-</span>
              <span>{formatSize(item.size)}</span>
            </div>
          </div>
        </div>

        {/* Caption Row */}
        {item.showCaption && (
          <div className="audio-caption-row">
            <NodeCaption item={item} lang={lang} onUpdate={onUpdate} className="audio-caption-input" autoGrow/>
          </div>
        )}
      </div>
    </div>
  );
}

// ──────────────── COLOR ────────────────
// Curated named colors (Name-That-Color style) — used to label a swatch by nearest match.
const COLOR_NAMES = [
  ['Black','#000000'],['White','#FFFFFF'],['Gray','#808080'],['Silver','#C0C0C0'],
  ['Gallery','#EFEFEF'],['Dove Gray','#666666'],['Mine Shaft','#333333'],['Boulder','#7A7A7A'],
  ['Red','#E6544F'],['Crimson','#D7263D'],['Monza','#C00A1E'],['Cardinal','#C41E3A'],
  ['Coral','#FF7F50'],['Salmon','#FA8072'],['Tomato','#FF6347'],['Burnt Sienna','#E97451'],
  ['Orange','#F5A66B'],['Carrot Orange','#ED9121'],['Tangerine','#F28500'],['Pumpkin','#FF7518'],
  ['Gold','#DDAF2C'],['Sunglow','#FFCC33'],['Mustard','#FFDB58'],['Cream Can','#F7DA84'],
  ['Yellow','#F2D14E'],['Khaki','#C3B091'],['Olive','#6A8546'],['Olivine','#9AB973'],
  ['Sushi','#90B968'],['Green','#3DA35D'],['Forest Green','#228B22'],['Fern','#5FB878'],
  ['Sea Green','#2E8B57'],['Jade','#00A86B'],['Emerald','#2ECC71'],['Spring Green','#00FA9A'],
  ['Teal','#008080'],['Tradewind','#56B3A7'],['Gossamer','#079E8B'],['Persian Green','#00A693'],
  ['Turquoise','#40E0D0'],['Cyan','#22B8CF'],['Pacific Blue','#0093C4'],['Cerulean','#02A4D3'],
  ['Sky','#8AC1E8'],['Picton Blue','#45B1E8'],['Dodger Blue','#3B82F6'],['Blue','#3D5A80'],
  ['Royal Blue','#4169E1'],['Navy','#2C3E70'],['Denim','#1560BD'],['Indigo','#4B0082'],
  ['Lavender','#B084D0'],['Purple','#955BA5'],['Amethyst','#9966CC'],['Violet','#7C5CBF'],
  ['Plum','#8E4585'],['Magenta','#C2185B'],['Pink','#E58AB8'],['Rose','#F472B6'],
  ['Cerise','#DE3163'],['Hot Pink','#FF69B4'],['Wine','#993844'],['Maroon','#7B1E2B'],
  ['Brown','#8B5A2B'],['Chocolate','#7B3F00'],['Tan','#D2B48C'],['Beige','#E8DCC0'],
  ['Cream','#FEF7E0'],['Ivory','#FFFFF0'],['Mist','#ECEBEB'],['Slate','#595459'],
];
function nearestColorName(hex) {
  const h = (hex || '').replace('#', '');
  if (h.length < 6) return hex || '';
  const r = parseInt(h.slice(0,2),16), g = parseInt(h.slice(2,4),16), b = parseInt(h.slice(4,6),16);
  let best = COLOR_NAMES[0], bestD = Infinity;
  for (const [name, chex] of COLOR_NAMES) {
    const c = chex.slice(1);
    const dr = r - parseInt(c.slice(0,2),16), dg = g - parseInt(c.slice(2,4),16), db = b - parseInt(c.slice(4,6),16);
    const d = dr*dr + dg*dg + db*db;
    if (d < bestD) { bestD = d; best = [name, chex]; }
  }
  return best[0];
}

function ColorItem({ item, lang, onUpdate }) {
  const hex = (item.hex || '#56B3A7').toUpperCase();
  const showHex = item.showHex !== false;
  const dark = isAudioColorDark(hex);
  const txt = dark ? 'rgba(255,255,255,0.95)' : '#1A1A1A';
  const name = nearestColorName(hex);
  return (
    <div className="color-card" style={{width:'100%', height:'100%'}}>
      <div className="item-card" style={{ display:'flex', flexDirection:'column', overflow:'hidden' }}>
        <div className="color-swatch" style={{ background: hex, color: txt }}>
          {showHex && <span className="color-hex">{hex}</span>}
        </div>
        <div className="color-name-row">
          <span className="color-name">{name}</span>
        </div>
        {item.showCaption && (
          <div className="node-caption-row">
            <NodeCaption item={item} lang={lang} onUpdate={onUpdate} autoGrow/>
          </div>
        )}
      </div>
    </div>
  );
}

// ──────────────── TIME ────────────────
//
// Three in one: countdown, stopwatch and pomodoro. Which of the three is
// chosen from the node's bar.
//
// Time is NOT counted by adding up on an interval: an interval falls behind
// as soon as the tab loses focus or the canvas is busy, and after ten minutes
// the count is off. The instant it was started is stored and subtracted from
// the clock — so it doesn't matter if the interval arrives late, because it
// only serves to repaint.

const MODOS_TIEMPO = ['cuentaAtras', 'cronometro', 'pomodoro'];

function nombreModoTiempo(modo) {
  if (modo === 'cronometro') return window.t('Cronómetro', 'Stopwatch');
  if (modo === 'pomodoro') return window.t('Pomodoro', 'Pomodoro');
  return window.t('Cuenta atrás', 'Countdown');
}
window.MODOS_TIEMPO = MODOS_TIEMPO;
window.nombreModoTiempo = nombreModoTiempo;

// From milliseconds to "12:34" (or "1:02:03" if it goes past an hour).
function formateaTiempo(ms) {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const dos = (n) => (n < 10 ? '0' : '') + n;
  return h > 0 ? `${h}:${dos(m)}:${dos(s)}` : `${m}:${dos(s)}`;
}
window.formateaTiempo = formateaTiempo;

// How long the current phase lasts, in milliseconds.
function duracionFase(item) {
  const modo = item.modoTiempo || 'cuentaAtras';
  if (modo === 'cronometro') return 0;   // counting up, with no end
  if (modo === 'pomodoro') {
    // The pomodoro also counts seconds: the clock is edited in the node itself
    // with two boxes (mm:ss) and it would be odd if one of the two weren't
    // saved depending on which phase you were in.
    const trabajo = ((item.minutosTrabajo != null ? item.minutosTrabajo : 25) * 60 + (item.segundosTrabajo || 0)) * 1000;
    const descanso = ((item.minutosDescanso != null ? item.minutosDescanso : 5) * 60 + (item.segundosDescanso || 0)) * 1000;
    return item.faseDescanso ? descanso : trabajo;
  }
  const min = item.minutos != null ? item.minutos : 5;
  const seg = item.segundos != null ? item.segundos : 0;
  return (min * 60 + seg) * 1000;
}
window.duracionFase = duracionFase;

// What comes next when a pomodoro phase ends. It lives out here, without
// touching the clock or React, for a specific reason: the jump from work to
// break could only be seen by waiting the real minutes, so it was never
// checked. As a separate function the four cases can be passed in and
// measured.
//
// `sigueCorriendo` distinguishes the two ways of changing phase: chaining on
// its own (the next one starts) and by hand (it starts only if it was already
// running).
function siguienteFasePomodoro(item, ahora, sigueCorriendo) {
  const enDescanso = !!item.faseDescanso;
  return {
    faseDescanso: !enDescanso,
    // The round is counted when WORK ends, not when the break ends: what one
    // tallies at the end of the day is the work sessions.
    rondas: enDescanso ? (item.rondas || 0) : (item.rondas || 0) + 1,
    arrancadoEn: sigueCorriendo ? ahora : null,
    acumulado: 0,
  };
}
window.siguienteFasePomodoro = siguienteFasePomodoro;

function TimerItem({ item, lang, onUpdate }) {
  const modo = MODOS_TIEMPO.indexOf(item.modoTiempo) !== -1 ? item.modoTiempo : 'cuentaAtras';
  const enMarcha = !!item.arrancadoEn;
  const acumulado = item.acumulado || 0;      // what had already run before the last pause
  const duracion = duracionFase(item);
  // The stopwatch has nothing to set: it counts up from zero.
  const seAjusta = modo !== 'cronometro';

  // It only serves to repaint: the real count comes from the clock, not from here.
  const [, repinta] = React.useState(0);
  React.useEffect(() => {
    if (!enMarcha) return;
    const id = setInterval(() => repinta(n => n + 1), 250);
    return () => clearInterval(id);
  }, [enMarcha]);

  // The clock is typed IN THE NODE, not in the left-hand menu: setting three
  // minutes is what's done most with this node, and sending you to a side panel
  // for that turned the shortest gesture into the longest.
  const [borrador, setBorrador] = React.useState(null);
  // Which mode is shown when pressing the badge in the bar.
  const [eligiendoModo, setEligiendoModo] = React.useState(false);

  const transcurrido = acumulado + (enMarcha ? Date.now() - item.arrancadoEn : 0);
  const restante = Math.max(0, duracion - transcurrido);
  const seAcabo = modo !== 'cronometro' && duracion > 0 && restante <= 0;

  // Sound ONCE per expiry, not on every repaint.
  const yaSono = React.useRef(false);
  React.useEffect(() => {
    if (!seAcabo) { yaSono.current = false; return; }
    if (yaSono.current) return;
    yaSono.current = true;
    window.playAudioTone && window.playAudioTone('alarma');
    if (modo === 'pomodoro' && item.autoCambio !== false) {
      // Chaining on its own is what one wants not to have to remember… but only if
      // it was requested: with the switch off it stops and waits.
      onUpdate(siguienteFasePomodoro(item, Date.now(), true));
    } else {
      onUpdate({ arrancadoEn: null, acumulado: duracion });
    }
    // eslint-disable-next-line
  }, [seAcabo]);

  const arranca = () => {
    window.playAudioTone && window.playAudioTone('click');
    onUpdate({ arrancadoEn: Date.now() });
  };
  const pausa = () => {
    window.playAudioTone && window.playAudioTone('click');
    onUpdate({ arrancadoEn: null, acumulado: transcurrido });
  };
  const reinicia = () => {
    window.playAudioTone && window.playAudioTone('delete');
    onUpdate({ arrancadoEn: null, acumulado: 0, faseDescanso: false, rondas: 0 });
  };
  const cambiaFase = () => {
    window.playAudioTone && window.playAudioTone('click');
    onUpdate(siguienteFasePomodoro(item, Date.now(), enMarcha));
  };

  // ── Typing the time into the clock itself ──
  const abreReloj = () => {
    if (!seAjusta) return;
    const total = Math.round(duracion / 1000);
    setBorrador({ min: String(Math.floor(total / 60)), seg: String(total % 60).padStart(2, '0') });
  };
  const guardaReloj = () => {
    if (!borrador) return;
    const min = Math.max(0, Math.min(600, parseInt(borrador.min, 10) || 0));
    const seg = Math.max(0, Math.min(59, parseInt(borrador.seg, 10) || 0));
    setBorrador(null);
    // A clock at zero counts nothing, and it's almost always a box that was
    // emptied to type and left half done: it stays as it was.
    if (min === 0 && seg === 0) return;
    const patch = { arrancadoEn: null, acumulado: 0 };
    if (modo === 'pomodoro') {
      if (item.faseDescanso) { patch.minutosDescanso = min; patch.segundosDescanso = seg; }
      else { patch.minutosTrabajo = min; patch.segundosTrabajo = seg; }
    } else {
      patch.minutos = min; patch.segundos = seg;
    }
    onUpdate(patch);
  };

  // What is shown big.
  const mostrado = modo === 'cronometro' ? transcurrido : restante;
  // How much remains, from 0 to 1, for the progress ring.
  const avance = duracion > 0 ? Math.min(1, transcurrido / duracion) : 0;

  const colorSolido = item.color && item.color !== 'white'
    ? (window.resolveStickyColor ? window.resolveStickyColor(item.color) : item.color)
    : '#FFFFFF';
  // Semi-transparent and blurring what's behind: a clock is a gadget placed ON
  // TOP of the board, not one more sheet of paper stuck to it. Opaque, it
  // covered the notes it was left over.
  const colorFondo = window.conAlfa ? window.conAlfa(colorSolido, 0.58) : colorSolido;
  // The color of the numbers is chosen by the user; if none was chosen, it is
  // taken from the SOLID background —not the transparent one— so it's always
  // readable.
  const colorNumeros = item.numberColor || (window.tintaLegible ? window.tintaLegible(colorSolido) : '#1A1A1A');

  // The top bar carries a real color, which is what separates it from the
  // translucent body and makes room for the name. It is born in the node's own
  // red, the same as its button in the toolbar.
  const colorBarra = item.barColor || '#E6544F';
  const titulo = item.timerTitle || '';
  // The title is edited from its own button in the node's menu, like the code
  // block's: the flag travels in the item because the side bar also has to see
  // it to show the text options.
  const editandoTitulo = item._editingTitle === true;
  const colorTitulo = item.titleColor && item.titleColor !== 'inherit'
    ? item.titleColor
    : (window.tintaLegible ? window.tintaLegible(colorBarra) : '#FFFFFF');
  // The same fields the text bar writes on the frame, the map and the code
  // block, so this title behaves like the others.
  const estiloTitulo = {
    color: colorTitulo,
    fontWeight: item.bold === false ? 500 : 700,
    fontStyle: item.italic ? 'italic' : 'normal',
    textDecoration: [item.underline ? 'underline' : '', item.strike ? 'line-through' : ''].filter(Boolean).join(' ') || 'none',
    textAlign: item.titleAlign || 'left',
  };

  const faseTexto = item.faseDescanso ? window.t('Descanso', 'Break') : window.t('Trabajo', 'Focus');

  return (
    <div className="timer-card" style={{ width: '100%', height: '100%' }}>
      <div
        className="item-card timer-body"
        style={{ background: colorFondo, borderColor: window.conAlfa ? window.conAlfa(colorNumeros, 0.22) : undefined }}
      >
        {/* The top bar: the name and what is being counted */}
        <div className="timer-bar" style={{ background: colorBarra }}>
          {editandoTitulo ? (
            <input
              className="timer-title-input"
              style={estiloTitulo}
              /* Saved as it is typed, not on blur: the text bar closes with its own
                 arrow, and that unmounts this field without a blur ever happening —
                 what was typed was lost without a word. */
              value={titulo}
              autoFocus
              onMouseDown={(e)=>e.stopPropagation()}
              onChange={(e)=>onUpdate({ timerTitle: e.target.value })}
              onKeyDown={(e)=>{ if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur(); }}
            />
          ) : (
            <span
              className={`timer-title${titulo ? '' : ' vacio'}`}
              style={estiloTitulo}
              onDoubleClick={(e)=>{ e.stopPropagation(); onUpdate({ _editingTitle: true }); }}
              title={window.t('Doble clic para ponerle nombre', 'Double-click to name it')}
            >
              {titulo || window.t('sin nombre', 'untitled')}
            </span>
          )}
          {/* The badge says which of the three it is AND serves to change it: the
              mode is the first thing touched when placing the node, and having it
              only in the left-hand menu hid it. */}
          <button
            className="timer-modo"
            style={{ color: colorTitulo, borderColor: window.conAlfa ? window.conAlfa(colorTitulo, 0.45) : colorTitulo }}
            onMouseDown={(e)=>e.stopPropagation()}
            onClick={(e)=>{ e.stopPropagation(); setEligiendoModo(v => !v); }}
            title={window.t('Cuenta atrás, cronómetro o pomodoro', 'Countdown, stopwatch or pomodoro')}
          >
            {nombreModoTiempo(modo)}
            <span className="material-symbols-rounded">expand_more</span>
          </button>
        </div>

        {eligiendoModo && (
          <>
            {/* A cover underneath so that the next click closes the list, without
                leaving the node (the card clips whatever sticks out). */}
            <div className="timer-modos-tapa" onMouseDown={(e)=>e.stopPropagation()} onClick={()=>setEligiendoModo(false)}/>
            <div className="timer-modos" onMouseDown={(e)=>e.stopPropagation()}>
              {MODOS_TIEMPO.map(m => (
                <button
                  key={m}
                  className={`timer-modo-item ${modo === m ? 'activo' : ''}`}
                  /* Changing mode resets the clock to zero: leaving the count of another
                     mode running would show a number that means nothing in the one you
                     just chose. */
                  onClick={()=>{
                    setEligiendoModo(false);
                    setBorrador(null);
                    window.playAudioTone && window.playAudioTone('click');
                    onUpdate({ modoTiempo: m, arrancadoEn: null, acumulado: 0, faseDescanso: false, rondas: 0 });
                  }}
                >
                  <span>{nombreModoTiempo(m)}</span>
                  {modo === m && <span className="material-symbols-rounded">check</span>}
                </button>
              ))}
            </div>
          </>
        )}

        <div className="timer-cuerpo">
          {/* Pomodoro only: in the other two modes this row repeated the top
              bar's badge letter for letter. */}
          {modo === 'pomodoro' && (
            <div className="timer-fase" style={{ color: colorNumeros, opacity: 0.65 }}>
              {faseTexto}
              {(item.rondas || 0) > 0 && (
                <span className="timer-rondas">
                  {'·'} {item.rondas} {item.rondas === 1 ? window.t('ronda', 'round') : window.t('rondas', 'rounds')}
                </span>
              )}
            </div>
          )}

          {borrador ? (
            <div className="timer-reloj editando" style={{ color: colorNumeros }} onMouseDown={(e)=>e.stopPropagation()}>
              <input
                className="timer-num"
                type="text"
                inputMode="numeric"
                value={borrador.min}
                autoFocus
                onFocus={(e)=>e.target.select()}
                onChange={(e)=>setBorrador(b => ({ ...b, min: e.target.value.replace(/\D/g, '').slice(0, 3) }))}
                onKeyDown={(e)=>{ if (e.key === 'Enter') guardaReloj(); if (e.key === 'Escape') setBorrador(null); }}
                onBlur={(e)=>{ if (!e.relatedTarget || !e.relatedTarget.classList.contains('timer-num')) guardaReloj(); }}
              />
              <span className="timer-dosp">:</span>
              <input
                className="timer-num"
                type="text"
                inputMode="numeric"
                value={borrador.seg}
                onFocus={(e)=>e.target.select()}
                onChange={(e)=>setBorrador(b => ({ ...b, seg: e.target.value.replace(/\D/g, '').slice(0, 2) }))}
                onKeyDown={(e)=>{ if (e.key === 'Enter') guardaReloj(); if (e.key === 'Escape') setBorrador(null); }}
                onBlur={(e)=>{ if (!e.relatedTarget || !e.relatedTarget.classList.contains('timer-num')) guardaReloj(); }}
              />
            </div>
          ) : (
            <div
              className={`timer-reloj${seAjusta ? ' ajustable' : ''}`}
              style={{ color: colorNumeros }}
              onMouseDown={(e)=>{ if (seAjusta) e.stopPropagation(); }}
              onClick={abreReloj}
              title={seAjusta ? window.t('Clic para poner el tiempo', 'Click to set the time') : undefined}
            >
              {formateaTiempo(mostrado)}
            </div>
          )}

          {/* The progress bar only makes sense if there is an end to reach. */}
          {modo !== 'cronometro' && (
            <div className="timer-barra" style={{ borderColor: colorNumeros }}>
              <i style={{ width: `${avance * 100}%`, background: colorNumeros }}/>
            </div>
          )}

          <div className="timer-botones" onMouseDown={(e)=>e.stopPropagation()}>
            <button
              className="timer-btn principal"
              style={{ borderColor: colorNumeros, color: colorNumeros }}
              onClick={enMarcha ? pausa : arranca}
              title={enMarcha ? window.t('Pausar', 'Pause') : window.t('Empezar', 'Start')}
            >
              <span className="material-symbols-rounded">{enMarcha ? 'pause' : 'play_arrow'}</span>
            </button>
            <button
              className="timer-btn"
              style={{ borderColor: colorNumeros, color: colorNumeros }}
              onClick={reinicia}
              title={window.t('Volver a empezar', 'Reset')}
            >
              <span className="material-symbols-rounded">refresh</span>
            </button>
            {/* Switching to break (or back to work) by hand. It's needed even with
                chaining on: a phase ends early or runs long, and until now the only
                way out was restarting everything. */}
            {modo === 'pomodoro' && (
              <button
                className="timer-btn"
                style={{ borderColor: colorNumeros, color: colorNumeros }}
                onClick={cambiaFase}
                title={item.faseDescanso
                  ? window.t('Pasar a trabajo', 'Switch to focus')
                  : window.t('Pasar a descanso', 'Switch to break')}
              >
                <span className="material-symbols-rounded">{item.faseDescanso ? 'work' : 'coffee'}</span>
              </button>
            )}
          </div>

          {modo === 'pomodoro' && (
            <button
              className={`timer-auto${item.autoCambio === false ? '' : ' on'}`}
              style={{ color: colorNumeros }}
              role="switch"
              aria-checked={item.autoCambio !== false}
              onMouseDown={(e)=>e.stopPropagation()}
              onClick={()=>{
                window.playAudioTone && window.playAudioTone('click');
                onUpdate({ autoCambio: item.autoCambio === false });
              }}
              title={window.t('Al acabar, empezar la fase siguiente sin preguntar',
                              'When one phase ends, start the next on its own')}
            >
              <span className="timer-auto-carril" style={{ borderColor: colorNumeros, background: item.autoCambio !== false ? colorNumeros : 'transparent' }}>
                <i style={{ background: item.autoCambio !== false ? colorSolido : colorNumeros }}/>
              </span>
              <span>{window.t('Encadenar solo', 'Auto switch')}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// ──────────────── CODE ────────────────
//
// A real code block: dark blue background, text colored only according to
// the language, and a bar on top with the name and the language.
//
// The coloring is done by highlight.js, which ALREADY ships inside the
// application (App/lib/highlight.min.js, 36 languages) — nothing new needs
// to be brought in or requested over the internet, which is exactly what an
// application that has to work offline can't do.

// What is offered in the menu, with the name people use and not the internal one.
const LENGUAJES_CODIGO = [
  // The first and the default: let it guess. Nobody comes to a canvas to tell a
  // text box which language they're writing in, and if you get the language
  // wrong the code shows up uncolored and looks broken. highlight.js compares
  // against the 34 and keeps the best fit.
  { id: 'auto',       nombre: 'Automático',  comentario: '// ' },
  { id: 'plaintext',  nombre: 'Texto plano', comentario: '# ' },
  { id: 'javascript', nombre: 'JavaScript',  comentario: '// ' },
  { id: 'typescript', nombre: 'TypeScript',  comentario: '// ' },
  { id: 'python',     nombre: 'Python',      comentario: '# ' },
  { id: 'csharp',     nombre: 'C#',          comentario: '// ' },
  { id: 'cpp',        nombre: 'C++',         comentario: '// ' },
  { id: 'c',          nombre: 'C',           comentario: '// ' },
  { id: 'java',       nombre: 'Java',        comentario: '// ' },
  { id: 'lua',        nombre: 'Lua',         comentario: '-- ' },
  { id: 'rust',       nombre: 'Rust',        comentario: '// ' },
  { id: 'go',         nombre: 'Go',          comentario: '// ' },
  { id: 'ruby',       nombre: 'Ruby',        comentario: '# ' },
  { id: 'php',        nombre: 'PHP',         comentario: '// ' },
  { id: 'swift',      nombre: 'Swift',       comentario: '// ' },
  { id: 'kotlin',     nombre: 'Kotlin',      comentario: '// ' },
  { id: 'sql',        nombre: 'SQL',         comentario: '-- ' },
  { id: 'bash',       nombre: 'Bash',        comentario: '# ' },
  { id: 'shell',      nombre: 'Shell',       comentario: '# ' },
  { id: 'json',       nombre: 'JSON',        comentario: '// ' },
  { id: 'yaml',       nombre: 'YAML',        comentario: '# ' },
  { id: 'xml',        nombre: 'HTML / XML',  comentario: '<!-- ' },
  { id: 'css',        nombre: 'CSS',         comentario: '/* ' },
  { id: 'scss',       nombre: 'SCSS',        comentario: '// ' },
  { id: 'markdown',   nombre: 'Markdown',    comentario: '<!-- ' },
  { id: 'ini',        nombre: 'INI / TOML',  comentario: '; ' },
  { id: 'diff',       nombre: 'Diff',        comentario: '# ' },
  { id: 'r',          nombre: 'R',           comentario: '# ' },
  { id: 'perl',       nombre: 'Perl',        comentario: '# ' },
  { id: 'objectivec', nombre: 'Objective-C', comentario: '// ' },
  { id: 'vbnet',      nombre: 'VB.NET',      comentario: "' " },
  { id: 'makefile',   nombre: 'Makefile',    comentario: '# ' },
  { id: 'graphql',    nombre: 'GraphQL',     comentario: '# ' },
  { id: 'less',       nombre: 'Less',        comentario: '// ' },
  { id: 'wasm',       nombre: 'WebAssembly', comentario: ';; ' },
];
window.LENGUAJES_CODIGO = LENGUAJES_CODIGO;

function lenguajeCodigo(id) {
  const l = LENGUAJES_CODIGO.find(x => x.id === id) || LENGUAJES_CODIGO[0];
  return Object.assign({}, l, { nombre: nombreLenguaje(l) });
}
// The two that aren't a real language are said in the interface's language;
// the others are called the same everywhere.
function nombreLenguaje(l) {
  if (!l) return '';
  if (l.id === 'auto') return window.t('Automático', 'Auto');
  if (l.id === 'plaintext') return window.t('Texto plano', 'Plain text');
  return l.nombre;
}
window.nombreLenguaje = nombreLenguaje;
window.lenguajeCodigo = lenguajeCodigo;

// Colors a piece of code. If the language isn't there or the highlighter
// fails, the escaped text is returned: better without color than without text.
function coloreaCodigo(texto, lenguaje) {
  const plano = String(texto || '');
  const escapado = plano
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const hljs = window.hljs;
  if (!hljs || !lenguaje || lenguaje === 'plaintext') return escapado;
  try {
    // Automatic: asks the library itself, which compares against the 34 it
    // carries and keeps the best fit. This way the code comes out colored even if
    // the chosen language isn't the one being written.
    if (lenguaje === 'auto') return hljs.highlightAuto(plano).value;
    if (hljs.listLanguages && hljs.listLanguages().indexOf(lenguaje) === -1) return escapado;
    return hljs.highlight(plano, { language: lenguaje, ignoreIllegals: true }).value;
  } catch (e) {
    return escapado;
  }
}

// Which language it guessed, so it can be shown in the node's bar: if it
// isn't said, "Automático" tells nothing and there's no way to know if it
// got it right.
function adivinaLenguaje(texto) {
  const hljs = window.hljs;
  if (!hljs || !hljs.highlightAuto || !String(texto || '').trim()) return null;
  try {
    const r = hljs.highlightAuto(String(texto));
    if (!r.language) return null;
    const conocido = LENGUAJES_CODIGO.find(l => l.id === r.language);
    return conocido ? conocido.nombre : r.language;
  } catch (e) { return null; }
}
window.adivinaLenguaje = adivinaLenguaje;
window.coloreaCodigo = coloreaCodigo;

// Comment or uncomment the lines the selection spans.
//
// It is decided once for the whole block: if ALL the lines are already
// commented, they are uncommented; if even one is uncommented, everything is
// commented. It is what any editor does, and avoids the zipper effect of
// going line by line alternating.
function alternaComentario(texto, ini, fin, marca) {
  const lineas = String(texto).split('\n');
  // From character position to line number.
  let pos = 0, primera = 0, ultima = 0;
  for (let i = 0; i < lineas.length; i++) {
    const finLinea = pos + lineas[i].length;
    if (pos <= ini && ini <= finLinea) primera = i;
    if (pos <= fin && fin <= finLinea) { ultima = i; break; }
    ultima = i;
    pos = finLinea + 1;
  }
  const marcaSinEspacio = marca.trim();
  const afectadas = lineas.slice(primera, ultima + 1);
  const conTexto = afectadas.filter(l => l.trim() !== '');
  const todasComentadas = conTexto.length > 0 &&
    conTexto.every(l => l.trimStart().startsWith(marcaSinEspacio));

  for (let i = primera; i <= ultima; i++) {
    const l = lineas[i];
    if (todasComentadas) {
      const sangria = l.length - l.trimStart().length;
      const resto = l.slice(sangria);
      if (resto.startsWith(marca)) lineas[i] = l.slice(0, sangria) + resto.slice(marca.length);
      else if (resto.startsWith(marcaSinEspacio)) lineas[i] = l.slice(0, sangria) + resto.slice(marcaSinEspacio.length);
    } else if (l.trim() !== '') {
      const sangria = l.length - l.trimStart().length;
      lineas[i] = l.slice(0, sangria) + marca + l.slice(sangria);
    }
  }
  return lineas.join('\n');
}
window.alternaComentario = alternaComentario;

function CodeItem({ item, lang, editing, onUpdate, callbacks }) {
  const areaRef = React.useRef(null);
  const preRef = React.useRef(null);
  const cb = callbacks || {};
  const codigo = typeof item.code === 'string' ? item.code : '';
  const lenguaje = lenguajeCodigo(item.codeLang || 'auto');
  const titulo = item.codeTitle || '';
  // The title is edited from its own button in the node's bar, which also opens
  // ITS menu (color, bold…). That's why the flag travels in the item and not in
  // a state in here: the side bar also has to see it.
  const editandoTitulo = item._editingTitle === true;

  // The title's color and its bar's can be changed; the background's can't,
  // because the dark blue with the gradient IS the node.
  const colorBarra = item.barColor || 'rgba(255,255,255,0.06)';
  const colorTitulo = item.titleColor && item.titleColor !== 'inherit' ? item.titleColor : '#DDE6F5';
  // The same fields the text bar writes on the frame and the map, so the title
  // here behaves like the other titles.
  const estiloTitulo = {
    color: colorTitulo,
    fontWeight: item.bold === false ? 500 : 700,
    fontStyle: item.italic ? 'italic' : 'normal',
    textDecoration: [item.underline ? 'underline' : '', item.strike ? 'line-through' : ''].filter(Boolean).join(' ') || 'none',
    textAlign: item.titleAlign || 'left',
  };

  // Commenting the selection is requested from the node's bar, which has no
  // access to the textarea: a function hanging from the node is left here while
  // editing. `editing` arrives as YES/NO, not as the node's id: that is how the
  // canvas passes it to all nodes.
  React.useEffect(() => {
    if (!editing) return;
    const clave = `__codigoComentar_${item.id}`;
    window[clave] = () => {
      const ta = areaRef.current;
      if (!ta) return;
      const ini = ta.selectionStart, fin = ta.selectionEnd;
      const nuevo = alternaComentario(ta.value, ini, fin, lenguaje.comentario);
      onUpdate({ code: nuevo });
      // The text changes length: the cursor is left where it was instead of sending
      // it to the end, which is what makes you lose your place.
      requestAnimationFrame(() => {
        const t = areaRef.current;
        if (!t) return;
        t.focus();
        const desplaza = nuevo.length - ta.value.length;
        t.setSelectionRange(ini, Math.max(ini, fin + desplaza));
      });
    };
    return () => { delete window[clave]; };
  }, [editing, item.id, lenguaje.comentario, onUpdate]);

  // The highlighting is painted behind and the textarea on top, transparent.
  // This way you type with the usual cursor and selection BUT with the colors
  // underneath, instead of having to leave edit mode to see them.
  const alDesplazar = () => {
    const ta = areaRef.current, pre = preRef.current;
    if (ta && pre) { pre.scrollTop = ta.scrollTop; pre.scrollLeft = ta.scrollLeft; }
  };

  const alEscribirTecla = (e) => {
    // Tab inside code is a tab, not a jump to the next control: without this
    // nothing can be indented.
    if (e.key === 'Tab') {
      e.preventDefault();
      const ta = e.currentTarget;
      const ini = ta.selectionStart, fin = ta.selectionEnd;
      const nuevo = ta.value.slice(0, ini) + '  ' + ta.value.slice(fin);
      onUpdate({ code: nuevo });
      requestAnimationFrame(() => {
        const t = areaRef.current;
        if (t) { t.focus(); t.setSelectionRange(ini + 2, ini + 2); }
      });
      return;
    }
    if (e.key === 'Escape') { e.stopPropagation(); cb.endEdit && cb.endEdit(); }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      e.stopPropagation();
      ejecutar();
    }
  };

  const estaEditando = !!editing;

  // ── The terminal ──
  // Runs the block (JavaScript only: it is what the browser knows how to run
  // without downloading anything) in an isolated worker, with no network or
  // access to the application (ejecuta-codigo.js), and shows what it prints
  // below. What comes out isn't saved in the project: it's of the moment, like
  // any editor's console.
  const adivinado = lenguaje.id === 'auto' ? adivinaLenguaje(codigo) : null;
  const ejecutable = !!window.OdiEjecuta && (lenguaje.id === 'javascript' || adivinado === 'JavaScript');
  const [terminal, setTerminal] = React.useState(null);
  const enMarcha = React.useRef(null);
  const salidaRef = React.useRef(null);
  React.useEffect(() => () => { if (enMarcha.current) enMarcha.current.para(); }, []);
  React.useEffect(() => {
    const el = salidaRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [terminal]);
  const ejecutar = () => {
    // With another language it doesn't run, but it says why and how to change it:
    // a ▶ that does nothing, or that doesn't appear, makes it look like the
    // terminal doesn't exist.
    if (!ejecutable) {
      const nombre = lenguaje.id === 'auto' ? (adivinado || window.t('un lenguaje que no se reconoce', 'an unrecognised language')) : lenguaje.nombre;
      setTerminal({ lineas: [{ tipo: 'info', texto: window.t(
        `Esta terminal ejecuta JavaScript, y este bloque está en ${nombre}. Para ejecutarlo, elige «JavaScript» en el botón del lenguaje de la barra del nodo (el de < >).`,
        `This terminal runs JavaScript, and this block is in ${nombre}. To run it, pick «JavaScript» with the language button in the node bar (the < > one).`) }], estado: 'nojs' });
      return;
    }
    if (enMarcha.current) enMarcha.current.para();
    const lineas = [];
    setTerminal({ lineas: [], estado: 'corriendo' });
    const c = window.OdiEjecuta.ejecuta(codigo, (l) => {
      if (l.tipo === 'limpia') lineas.length = 0;
      else { lineas.push(l); if (lineas.length > 500) lineas.shift(); }
      setTerminal(t => (t ? Object.assign({}, t, { lineas: lineas.slice() }) : t));
    }, { palabraLinea: window.t('línea', 'line') });
    enMarcha.current = c;
    c.hecho.then(r => {
      if (enMarcha.current !== c) return;
      enMarcha.current = null;
      const estado = r.motivo === 'fin' ? (r.fallo ? 'fallo' : 'hecho') : r.motivo;
      setTerminal(t => (t ? { lineas: lineas.slice(), estado, ms: r.ms, resultado: r.hay ? r.resultado : null } : t));
    });
  };
  const paraYa = () => { if (enMarcha.current) enMarcha.current.para(); };
  const estadoTerminal = (t) => {
    if (t.estado === 'corriendo') return window.t('ejecutando…', 'running…');
    if (t.estado === 'hecho') return window.t('listo', 'done') + ' · ' + Math.round(t.ms) + ' ms';
    if (t.estado === 'fallo') return window.t('con un error', 'with an error');
    if (t.estado === 'tiempo') return window.t('parado: más de 5 s (¿un bucle sin fin?)', 'stopped: over 5 s (an endless loop?)');
    if (t.estado === 'nojs') return window.t('solo JavaScript', 'JavaScript only');
    return window.t('parado', 'stopped');
  };
  const sinArrastrar = (e) => e.stopPropagation();

  return (
    <div className="code-card" style={{ width: '100%', height: '100%' }}>
      <div className="item-card code-body">
        {/* Top bar: name and language */}
        <div className="code-bar" style={{ background: colorBarra }}>
          <span className="code-dots"><i/><i/><i/></span>
          {editandoTitulo ? (
            <input
              className="code-title-input"
              style={estiloTitulo}
              /* Saved as it is typed. Saving it only on blur lost it entirely: the
                 text bar closes with its back arrow, that unmounts this field, and
                 from an unmounted field the browser sends no blur. */
              value={titulo}
              autoFocus
              onMouseDown={(e)=>e.stopPropagation()}
              onChange={(e)=>onUpdate({ codeTitle: e.target.value })}
              onKeyDown={(e)=>{ if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur(); }}
            />
          ) : (
            <span
              className={`code-title${titulo ? '' : ' vacio'}`}
              style={estiloTitulo}
              onDoubleClick={(e)=>{ e.stopPropagation(); onUpdate({ _editingTitle: true }); }}
              title={window.t('Doble clic para ponerle nombre', 'Double-click to name it')}
            >
              {titulo || window.t('sin nombre', 'untitled')}
            </span>
          )}
          {/* In automatic it shows what it guessed, with a dot in front: if it
              only said "Automático" there would be no way to know if it got it
              right. */}
          <span className="code-lang">
            {lenguaje.id === 'auto'
              ? (adivinado ? `• ${adivinado}` : window.t('Automático', 'Auto'))
              : lenguaje.nombre}
          </span>
          {window.OdiEjecuta && (
            <button
              type="button"
              className={`code-run ${terminal && terminal.estado === 'corriendo' ? 'corriendo' : ''} ${ejecutable ? '' : 'otro-lenguaje'}`}
              onMouseDown={sinArrastrar}
              onDoubleClick={sinArrastrar}
              onClick={(e) => { e.stopPropagation(); if (terminal && terminal.estado === 'corriendo') paraYa(); else ejecutar(); }}
              title={terminal && terminal.estado === 'corriendo'
                ? window.t('Parar', 'Stop')
                : window.t('Ejecutar (Ctrl+Enter al escribir)', 'Run (Ctrl+Enter while typing)')}
              aria-label={window.t('Ejecutar', 'Run')}
            >
              <span className="material-symbols-rounded">{terminal && terminal.estado === 'corriendo' ? 'stop' : 'play_arrow'}</span>
            </button>
          )}
        </div>

        {/* The code */}
        <div className="code-scroll">
          <pre ref={preRef} className="code-pre" aria-hidden="true">
            <code
              className="hljs"
              /* Not one extra line break: the color layer and the typing layer have
                 to measure EXACTLY the same. With the '\n' that was here, the color
                 one was a line taller, and on scrolling down the two layers stopped
                 matching — the colored text ended up a line above the cursor. */
              dangerouslySetInnerHTML={{ __html: coloreaCodigo(codigo, lenguaje.id) }}
            />
          </pre>
          {/* While the TITLE is being typed, the code receives nothing: otherwise
              you could click inside and end up typing in two places at once, or
              entering the code without its menu showing up. */}
          {estaEditando && !editandoTitulo && (
            <textarea
              ref={areaRef}
              className="code-area"
              value={codigo}
              spellCheck={false}
              autoFocus
              onChange={(e)=>onUpdate({ code: e.target.value })}
              onScroll={alDesplazar}
              onKeyDown={alEscribirTecla}
              onMouseDown={(e)=>e.stopPropagation()}
              onDoubleClick={(e)=>e.stopPropagation()}
              placeholder={window.t('Escribe o pega tu código…', 'Type or paste your code…')}
            />
          )}
        </div>

        {terminal && (
          <div className="code-terminal" onMouseDown={sinArrastrar} onDoubleClick={sinArrastrar} onClick={sinArrastrar}>
            <div className="code-terminal-barra">
              <span className="material-symbols-rounded code-terminal-icono">terminal</span>
              <span className="code-terminal-tit">{window.t('Terminal', 'Terminal')}</span>
              <span className={`code-terminal-estado ${terminal.estado}`}>{estadoTerminal(terminal)}</span>
              <button type="button" className="code-terminal-btn" onClick={() => setTerminal(t => Object.assign({}, t, { lineas: [], resultado: null }))}
                title={window.t('Limpiar', 'Clear')} aria-label={window.t('Limpiar', 'Clear')}>
                <span className="material-symbols-rounded">block</span>
              </button>
              <button type="button" className="code-terminal-btn" onClick={() => { paraYa(); setTerminal(null); }}
                title={window.t('Cerrar la terminal', 'Close the terminal')} aria-label={window.t('Cerrar la terminal', 'Close the terminal')}>
                <span className="material-symbols-rounded">close</span>
              </button>
            </div>
            <div className="code-terminal-salida" ref={salidaRef}>
              {terminal.lineas.map((l, i) => (
                <div key={i} className={`code-linea ${l.tipo}`}>{l.texto}</div>
              ))}
              {terminal.resultado != null && (
                <div className="code-linea resultado">← {terminal.resultado}</div>
              )}
              {!terminal.lineas.length && terminal.resultado == null && terminal.estado !== 'corriendo' && (
                <div className="code-linea vacia">{window.t('(sin salida: usa console.log para ver algo aquí)', '(no output: use console.log to see something here)')}</div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ──────────────── FILE ────────────────
function fileKind(ext) {
  const e = (ext || '').toLowerCase();
  if (['png','jpg','jpeg','gif','webp','svg','bmp'].includes(e)) return 'image';
  // A video and an audio aren't "others": they are what people drop most often
  // after an image, and until now both ended up as a gray square with a logo in
  // the middle. Mkv and avi are included on purpose even though the browser
  // almost never knows how to play them: if it can't, it says so, which is
  // better than pretending the file isn't a video.
  if (['mp4','webm','ogv','mov','m4v','mkv','avi'].includes(e)) return 'video';
  if (['mp3','wav','ogg','oga','m4a','flac','aac'].includes(e)) return 'audio';
  if (e === 'pdf') return 'pdf';
  if (['mp4','webm','ogv','m4v','mov','mkv','avi'].includes(e)) return 'video';
  if (['mp3','wav','ogg','oga','m4a','flac','aac'].includes(e)) return 'audio';
  if (e === 'docx' || e === 'doc') return 'docx';
  if (['xlsx','xls','ods'].includes(e)) return 'excel';   // SheetJS also reads .ods
  if (['pptx','odp'].includes(e)) return 'slides';        // they are zip: the text of each slide is extracted
  if (e === 'odt') return 'odt';                          // also zip: the document's text
  if (['txt','md','csv','json','js','jsx','ts','tsx','html','css','xml','log','yml','yaml'].includes(e)) return 'text';
  return 'other';   // old .ppt and .doc (binary OLE) fall here: there is nothing to open them with
}

// The bytes of a vault file.
//
// This used to decode base64 from `src` itself, assuming it was a data: URL.
// In the vault it is NOT: a file is stored as "media/algo.xlsx" (or
// "file:///…/media/algo.xlsx"), so the decoder returned ZERO bytes and the
// Word and Excel views came out blank. `fetch` works for all three cases:
// data:, /vault-media/… and http(s).
function fetchFileBytes(src) {
  return fetch(window.resolveMediaSrc(src)).then(r => {
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.arrayBuffer();
  });
}

// A pptx, an odt and an odp are compressed folders. The Excel library that
// already ships inside (SheetJS) knows how to decompress, so it is reused
// instead of adding another library just for this.
function zipEntries(buf) {
  if (!window.XLSX || !window.XLSX.CFB) return null;
  const cfb = window.XLSX.CFB.read(new Uint8Array(buf), { type: 'array' });
  const out = {};
  (cfb.FullPaths || []).forEach((full, i) => {
    const f = cfb.FileIndex && cfb.FileIndex[i];
    if (!f || !f.content) return;
    out[String(full).replace(/^[^/]*\//, '')] = f.content;   // out goes the "Root Entry/"
  });
  return out;
}
function zipText(entries, name) {
  const c = entries && entries[name];
  if (!c) return '';
  try { return new TextDecoder('utf-8').decode(new Uint8Array(c)); } catch (e) { return ''; }
}
function escapaHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
// Undoes the XML entities that come out of the already tag-free text.
function desescapaXml(s) {
  return String(s)
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (m, d) => String.fromCharCode(Number(d)))
    .replace(/&amp;/g, '&');
}

// PowerPoint (.pptx): each slide is an XML with the text in <a:t>.
function renderPptx(entries) {
  const nombres = Object.keys(entries)
    .filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => {
      const na = Number(a.match(/(\d+)/)[1]), nb = Number(b.match(/(\d+)/)[1]);
      return na - nb;
    });
  if (!nombres.length) return null;
  const bloques = nombres.map((n, i) => {
    const xml = zipText(entries, n);
    // The <a:t> of a single <a:p> are pieces of one paragraph (formatting
    // changes within the line), so they are joined per paragraph.
    const parrafos = [...xml.matchAll(/<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g)]
      .map(m => [...m[1].matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map(t => desescapaXml(t[1])).join(''))
      .map(t => t.trim())
      .filter(Boolean);
    const cuerpo = parrafos.length
      ? parrafos.map((p, j) => j === 0
          ? `<h2>${escapaHtml(p)}</h2>`
          : `<p>${escapaHtml(p)}</p>`).join('')
      : '<p class="file-slide-vacia">(diapositiva sin texto)</p>';
    return `<section class="file-slide"><div class="file-slide-num">${i + 1}</div>${cuerpo}</section>`;
  });
  return `<div class="file-slides">${bloques.join('')}</div>`;
}

// OpenDocument (.odt text, .odp presentation): the content is in
// content.xml, with the paragraphs in <text:p> / <text:h>.
function renderOdf(entries, kind) {
  const xml = zipText(entries, 'content.xml');
  if (!xml) return null;
  const trozo = (frag) => [...frag.matchAll(/<text:(p|h)\b[^>]*>([\s\S]*?)<\/text:\1>/g)]
    .map(m => desescapaXml(m[2].replace(/<[^>]+>/g, '')).trim())
    .filter(Boolean);

  if (kind === 'slides') {
    // .odp: one <draw:page> per slide.
    const paginas = [...xml.matchAll(/<draw:page\b[^>]*>([\s\S]*?)<\/draw:page>/g)];
    if (paginas.length) {
      const bloques = paginas.map((pg, i) => {
        const ps = trozo(pg[1]);
        const cuerpo = ps.length
          ? ps.map((p, j) => j === 0 ? `<h2>${escapaHtml(p)}</h2>` : `<p>${escapaHtml(p)}</p>`).join('')
          : '<p class="file-slide-vacia">(diapositiva sin texto)</p>';
        return `<section class="file-slide"><div class="file-slide-num">${i + 1}</div>${cuerpo}</section>`;
      });
      return `<div class="file-slides">${bloques.join('')}</div>`;
    }
  }
  const parrafos = trozo(xml);
  if (!parrafos.length) return null;
  return parrafos.map(p => `<p>${escapaHtml(p)}</p>`).join('');
}

// docx → html (mammoth) · xlsx/ods → table (SheetJS) · pptx/odp → the slides'
// text · odt → the document's text. Resolves null if it can't be done.
function renderOfficeFile(kind, src, ext) {
  // The libraries are no longer loaded at startup (see window.odiLib in
  // index.html): they are requested here, along with the file's bytes.
  const lib = kind === 'docx' ? 'mammoth' : 'xlsx';
  const pideLib = window.odiLib ? window.odiLib(lib).catch(() => null) : Promise.resolve();
  return Promise.all([fetchFileBytes(src), pideLib]).then(([buf]) => {
    if (kind === 'docx') {
      if (!window.mammoth) return null;
      return window.mammoth.convertToHtml({ arrayBuffer: buf }).then(r => r.value || '<p></p>');
    }
    if (kind === 'excel') {
      if (!window.XLSX) return null;
      const wb = window.XLSX.read(new Uint8Array(buf), { type: 'array' });
      const nombre = wb.SheetNames[0];
      const ws = wb.Sheets[nombre];
      // Clip the range so a sheet with a huge declared area can't freeze the UI
      if (ws && ws['!ref']) {
        const r = window.XLSX.utils.decode_range(ws['!ref']);
        r.e.r = Math.min(r.e.r, r.s.r + 200);
        r.e.c = Math.min(r.e.c, r.s.c + 30);
        ws['!ref'] = window.XLSX.utils.encode_range(r);
      }
      const otras = wb.SheetNames.length > 1 ? ` · +${wb.SheetNames.length - 1}` : '';
      return `<div class="file-xlsx"><div class="file-hoja">${escapaHtml(nombre || '')}${otras}</div>${ws ? window.XLSX.utils.sheet_to_html(ws) : ''}</div>`;
    }
    if (kind === 'slides' || kind === 'odt') {
      const entries = zipEntries(buf);
      if (!entries) return null;
      const e = (ext || '').toLowerCase();
      if (e === 'pptx') return renderPptx(entries);
      return renderOdf(entries, kind);
    }
    return null;
  });
}

// Visual metadata (badge label + accent) for common file types.
function fileMeta(ext) {
  const e = (ext || '').toLowerCase();
  if (e === 'doc' || e === 'docx') return { label: 'W',   color: '#2B579A' };
  if (e === 'xls' || e === 'xlsx' || e === 'csv') return { label: 'X', color: '#217346' };
  if (e === 'ppt' || e === 'pptx') return { label: 'P',   color: '#D24726' };
  if (e === 'odt') return { label: 'ODT', color: '#2B579A' };
  if (e === 'ods') return { label: 'ODS', color: '#217346' };
  if (e === 'odp') return { label: 'ODP', color: '#D24726' };
  if (e === 'pdf') return { label: 'PDF', color: '#E6544F' };
  if (['zip','rar','7z','tar','gz'].includes(e)) return { label: 'ZIP', color: '#9A969A' };
  if (['png','jpg','jpeg','gif','webp','svg','bmp'].includes(e)) return { label: 'IMG', color: '#3CA59E' };
  if (['mp3','wav','ogg','m4a','flac'].includes(e)) return { label: '♪', color: '#955BA5' };
  if (['mp4','mov','avi','webm','mkv'].includes(e)) return { label: '▶', color: '#3D5A80' };
  return { label: (e ? e.slice(0, 4).toUpperCase() : 'FILE'), color: '#595459' };
}

// A video doesn't fit in the same box as a PDF. When the file arrives, the
// node is given the shape of what it holds: landscape for video, page-shaped
// for documents, a strip for audio, and the usual small box for what can't
// be shown.
const FORMA_POR_TIPO = {
  video: { w: 340, h: 230 },
  image: { w: 300, h: 220 },
  audio: { w: 320, h: 110 },
  pdf:   { w: 260, h: 340 },
  docx:  { w: 260, h: 340 },
  excel: { w: 320, h: 240 },
  text:  { w: 280, h: 300 },
};

function formaDeArchivo(ext) {
  return FORMA_POR_TIPO[fileKind(ext)] || null;
}
window.formaDeArchivo = formaDeArchivo;
window.fileKind = fileKind;

function FileItem({ item, lang, onUpdate, onOpenFile }) {
  const fileInputRef = React.useRef(null);
  const [uploading, setUploading] = React.useState(false);
  const [progress, setProgress] = React.useState(0);
  const [docHtml, setDocHtml] = React.useState(null); // rendered docx preview
  const [mediaError, setMediaError] = React.useState(false); // video that Chromium doesn't know how to play
  const hasFile = !!item.src;
  const ext = item.fileType || (item.name ? item.name.split('.').pop() : '');
  const meta = fileMeta(ext);
  const showPreview = item.showPreview === true;
  const showInfo = item.showInfo === true;
  const showCaption = item.showCaption === true;

  const fmtSize = (b) => {
    if (!b) return '';
    if (b < 1024) return `${b} B`;
    if (b < 1024 * 1024) return `${Math.round(b / 1024)} KB`;
    return `${(b / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
  };

  const onFileChange = (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    setUploading(true); setProgress(0);
    const reader = new FileReader();
    reader.onprogress = (ev) => { if (ev.lengthComputable) setProgress(Math.round((ev.loaded / ev.total) * 100)); };
    reader.onload = () => {
      const fext = (file.name.split('.').pop() || '').toLowerCase();
      const src = reader.result;
      const k = fileKind(fext);
      const rutaOrigen = window.rutaDeArchivo ? window.rutaDeArchivo(file) : null;
      const base = { src, name: file.name, size: file.size, fileType: fext, rutaOrigen };

      // A file node that receives an image or an audio BECOMES the image or audio
      // node. There it can really be seen and heard, with the player and the crop
      // those nodes already have, instead of staying as a card with the file's
      // name. The rest (documents, video, archives…) stays as a file.
      if (k === 'image') {
        const img = new Image();
        const conRatio = (ratio) => {
          const w = Math.max(item.w || 260, 200);
          onUpdate({ ...base, type: 'image', naturalRatio: ratio,
                     w, h: Math.max(60, Math.round(w / (ratio || 1))) });
          setUploading(false); setProgress(100);
        };
        img.onload = () => conRatio(img.naturalWidth / img.naturalHeight);
        img.onerror = () => conRatio(1);
        img.src = src;
        return;
      }
      if (k === 'audio') {
        onUpdate({ ...base, type: 'audio',
                   w: Math.max(item.w || 320, 300), h: 140,
                   loop: false, autoplay: false });
        setUploading(false); setProgress(100);
        return;
      }

      // Only the first time: if the size was already changed by hand, it is respected.
      const forma = formaDeArchivo(fext);
      onUpdate(Object.assign({
        ...base,
        // Born showing what it is. A square with a logo in the middle says nothing
        // the file's name didn't already say.
        showPreview: item.showPreview !== false,
      }, (forma && !item.manualH) ? forma : {}));
      setUploading(false); setProgress(100);
    };
    reader.onerror = () => setUploading(false);
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  // Auto-open the picker right after the node is created — ONLY on mount.
  // Before, it depended on `item._triggerFilePick` in the dependency array, so
  // if that flag became true again for any reason unrelated to creation (a
  // project reload, undo, sync) the effect fired again and reopened the Windows
  // picker without the user touching anything. With the ref it can only open
  // once each time the component truly mounts, and only if there really is no
  // file.
  const autoOpenedRef = React.useRef(false);
  React.useEffect(() => {
    if (autoOpenedRef.current) return;
    autoOpenedRef.current = true;
    if (item._triggerFilePick) {
      if (!hasFile) fileInputRef.current?.click();
      onUpdate({ _triggerFilePick: false });
    }
    // eslint-disable-next-line
  }, []);

  // Changing the file is now an EXPLICIT request from the node's bar
  // ("Cambiar archivo"). Before, the only way was a double click on the card,
  // and that gesture is the one you make to VIEW the file — besides being the
  // one that sneaks in on its own: when picking a file with a double click in
  // the Windows dialog, the second click lands on the card that just appeared
  // under the cursor and reopened the picker.
  React.useEffect(() => {
    if (!item._replaceFile) return;
    onUpdate({ _replaceFile: false });
    fileInputRef.current?.click();
    // eslint-disable-next-line
  }, [item._replaceFile]);

  const kind = fileKind(ext);
  const esOffice = kind === 'docx' || kind === 'excel' || kind === 'slides' || kind === 'odt';
  const REF = kind === 'excel' ? 1100 : 794; // excel is landscape/wide; docs are A4-portrait
  const scale = (item.w || 230) / REF;        // render at page width then scale to the node ("like an image")

  // Render docx (mammoth) / excel (SheetJS) / pptx-odp-odt (zip) → html when previewing
  React.useEffect(() => {
    if (!showPreview || !item.src) return;
    let cancelled = false;
    if (esOffice) {
      setDocHtml('loading');
      renderOfficeFile(kind, item.src, ext).then(h => { if (!cancelled) setDocHtml(h); }).catch(() => { if (!cancelled) setDocHtml(null); });
    }
    return () => { cancelled = true; };
  }, [showPreview, kind, item.src]);

  // Another file, another chance: if the node's file is changed, the "cannot be
  // played" notice from the previous one must not stay stuck.
  React.useEffect(() => { setMediaError(false); }, [item.src]);

  // The preview isn't mounted until it is shown for the FIRST time, and from
  // then on it is never unmounted.
  //
  // Both halves matter. Without the second, a PDF went blank when the preview
  // was toggled off and on. And without the FIRST, something worse happened:
  // the <iframe> existed from startup, so opening a project requested all the
  // files at once — and a PDF hosted on Google Drive is served as a download,
  // so Electron popped up its "Save as" window every time the project was
  // opened, without anyone having asked for anything.
  const [yaSeMostro, setYaSeMostro] = React.useState(showPreview);
  React.useEffect(() => { if (showPreview) setYaSeMostro(true); }, [showPreview]);

  // Which address is given to the viewer.
  //
  // First the vault's local copy (srcLocal): in the .exe it is there and avoids
  // going to the cloud for something already on disk. Before, this node always
  // used `item.src` and skipped that copy, which exists precisely for this.
  // The local copy is only valid if it is of the SAME type as the file.
  //
  // Copies saved before the cache was fixed carry a `.png` extension even
  // though there is a PDF inside: the server serves them as an image and the
  // viewer can't paint them. When the extension doesn't match the node's type,
  // the original address is used instead of showing a broken view — and this
  // way the notes that were already saved fix themselves, without touching the
  // disk.
  const extLocal = item.srcLocal ? String(item.srcLocal).split('.').pop().toLowerCase() : '';
  const copiaLocalSirve = !!item.srcLocal && (!ext || fileKind(extLocal) === fileKind(ext));
  const srcVisor = (window.displayMediaSrc && copiaLocalSirve)
    ? window.displayMediaSrc(item)
    : window.resolveMediaSrc(item.src);
  // A Google Drive PDF can NOT be put in an <iframe>: Drive serves it as a
  // download, so Chromium doesn't paint it and Electron ends up popping up its
  // "Save as" window. It is detected and a card with a button is shown, instead
  // of triggering a download nobody asked for.
  const pdfRemoto = kind === 'pdf' && /^https?:\/\//i.test(String(srcVisor || ''));

  // Uploading state
  if (uploading) {
    return (
      <div className="file-card" style={{width:'100%', height:'100%'}}>
        <div className="item-card file-uploading">
          <div className="file-icon" style={{ '--file-accent': '#9A969A' }}>
            <span className="file-icon-label">{window.t('Subiendo', 'Uploading')}</span>
            <div className="file-progress"><div className="file-progress-bar" style={{ width: `${progress}%` }}/></div>
          </div>
        </div>
      </div>
    );
  }

  // Empty state (no file yet) — click to upload
  if (!hasFile) {
    return (
      <div className="file-card" style={{width:'100%', height:'100%'}}>
        <div className="item-card">
          <div className="file-empty" onClick={(e)=>{ e.stopPropagation(); fileInputRef.current?.click(); }}>
            <span className="material-symbols-rounded">upload_file</span>
            <span style={{fontSize:11, fontWeight:700, textAlign:'center'}}>{window.t('Clic para subir un archivo', 'Click to upload a file')}</span>
          </div>
          <input ref={fileInputRef} type="file" style={{display:'none'}} onChange={onFileChange}/>
        </div>
      </div>
    );
  }

  const cardBg = window.resolveStickyColor ? window.resolveStickyColor(item.color || 'white') : '#fff';
  return (
    <div className="file-card" style={{width:'100%', height:'100%'}}>
      <div className="item-card" style={{ display:'flex', flexDirection:'column', overflow:'hidden', backgroundColor: cardBg }}>
        {/* The preview stays ALWAYS mounted (only its display is changed)
            instead of being removed from the DOM when showPreview is false.
            A PDF inside an <iframe> is fragile: unmounting and remounting it
            made Chromium's viewer go blank the second time the preview was
            activated. Hiding it with CSS, the <iframe> never reloads. */}
        <div
          className="file-preview"
          style={{ display: showPreview ? undefined : 'none' }}
          onDoubleClick={(e)=>{ e.stopPropagation(); onOpenFile && onOpenFile(item.id); }}
          title={window.t('Doble clic para ver completo', 'Double-click to view full')}
        >
          {kind === 'image' && <img src={srcVisor} alt={item.name} onError={driveImageFallback}/>}
          {kind === 'pdf' && (
            pdfRemoto
              ? <div className="file-preview-empty">
                  <div className="file-icon" style={{ '--file-accent': meta.color }}><span className="file-icon-label">{meta.label}</span></div>
                  <span>{window.t('En la nube · doble clic para abrirlo', 'In the cloud · double-click to open')}</span>
                </div>
              // On iPad and Android an <iframe> doesn't let you turn pages (or doesn't even
              // paint the PDF): the in-house viewer goes there (src/VisorPdf.jsx).
              : (yaSeMostro && (window.VisorPdf && window.odiPdfConVisorPropio && window.odiPdfConVisorPropio()
                  ? <window.VisorPdf src={srcVisor}/>
                  : <iframe title={item.name} src={srcVisor}/>))
          )}
          {/* Video and audio play right here, on the canvas.
              The mouse split has a trick: the player needs the clicks for "play"
              to work, but if it keeps ALL of them the node can no longer be
              dragged and you have to surround it with a selection box to move
              it. So on top of the video goes a transparent layer covering
              everything EXCEPT the controls strip at the bottom: there the node
              is dragged like anywhere else, and the controls keep responding.
              If Chromium doesn't know the format (an .mkv, an .avi), onError
              says so instead of leaving a broken player. */}
          {kind === 'video' && (
            mediaError
              ? <div className="file-preview-empty">
                  <div className="file-icon" style={{ '--file-accent': meta.color }}><span className="file-icon-label">{meta.label}</span></div>
                  <span>{window.t('Este vídeo no se puede reproducir aquí', 'This video cannot play here')}</span>
                </div>
              // The in-house player (src/Reproductor.jsx): click = play/pause, dragging
              // from the video moves the node, the bar doesn't let clicks through to the
              // canvas. Without it (it didn't load), Chromium's, as before.
              : window.ReproductorVideo
                ? <div className="file-video-wrap">
                    <window.ReproductorVideo id={item.id} src={srcVisor} onError={()=>setMediaError(true)} velocidad={item.velocidad}/>
                  </div>
                : <div className="file-video-wrap">
                  <video className="file-media" src={srcVisor} controls preload="metadata" playsInline onMouseDown={(e)=>e.stopPropagation()} onError={()=>setMediaError(true)}/>
                </div>
          )}
          {kind === 'audio' && (
            <div className="file-audio-wrap" onMouseDown={(e)=>e.stopPropagation()} onDoubleClick={(e)=>e.stopPropagation()}>
              <div className="file-icon" style={{ '--file-accent': meta.color }}><span className="file-icon-label">{meta.label}</span></div>
              <audio
                className="file-media"
                src={srcVisor}
                controls preload="metadata"
              />
            </div>
          )}
          {kind === 'text' && (
            <div className="file-page-scale" style={{ width: REF, transform: `scale(${scale})`, transformOrigin: 'top left' }}>
              <FilePreviewText src={srcVisor}/>
            </div>
          )}
          {esOffice && (
            docHtml && docHtml !== 'loading'
              ? <div className="file-page-scale" style={{ width: REF, transform: `scale(${scale})`, transformOrigin: 'top left' }}>
                  <div className="file-doc-html" dangerouslySetInnerHTML={{ __html: docHtml }}/>
                </div>
              : <div className="file-preview-empty"><span className="material-symbols-rounded">{docHtml==='loading'?'hourglass_top':'description'}</span><span>{docHtml==='loading'?(window.t('Generando vista…', 'Rendering…')):(window.t('Sin vista previa', 'No preview'))}</span></div>
          )}
          {kind === 'other' && (
            <div className="file-preview-empty">
              <div className="file-icon" style={{ '--file-accent': meta.color }}><span className="file-icon-label">{meta.label}</span></div>
              <span>{window.t('Sin vista previa', 'No preview')}</span>
            </div>
          )}
        </div>
        {showPreview && showInfo && (
          <div className="file-info-row">
            <span className="file-info-name" title={item.name}>{item.name}</span>
            <span className="file-info-size">{fmtSize(item.size)}</span>
          </div>
        )}
        {!showPreview && (
          <div
            className="file-compact"
            onDoubleClick={(e)=>{ e.stopPropagation(); onOpenFile && onOpenFile(item.id); }}
            title={window.t('Doble clic para ver completo', 'Double-click to view full')}
          >
            <div className="file-icon" style={{ '--file-accent': meta.color }}>
              <span className="file-icon-label">{meta.label}</span>
            </div>
            <div className="file-name" title={item.name}>{item.name}</div>
            <div className="file-size">{fmtSize(item.size)}</div>
          </div>
        )}
        {showCaption && (
          <div className="node-caption-row">
            <NodeCaption item={item} lang={lang} onUpdate={onUpdate} autoGrow/>
          </div>
        )}
        <input ref={fileInputRef} type="file" style={{display:'none'}} onChange={onFileChange}/>
      </div>
    </div>
  );
}

// The text of a .txt/.md/.csv for the preview.
//
// This also assumed the src was a data: URL and decoded base64 by hand; with
// a vault file ("media/notas.txt") it got nothing and the view came out
// empty. It is requested with fetch, which works for data:, /vault-media/…
// and http(s). It is cut at 20,000 characters: a log of several megabytes has
// no reason to hang the canvas for a thumbnail.
function FilePreviewText({ src }) {
  const [txt, setTxt] = React.useState('');
  React.useEffect(() => {
    let cancelado = false;
    fetch(src)
      .then(r => r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`)))
      .then(t => { if (!cancelado) setTxt(t.length > 20000 ? t.slice(0, 20000) + '\n…' : t); })
      .catch(() => { if (!cancelado) setTxt(''); });
    return () => { cancelado = true; };
  }, [src]);
  return <pre className="file-text-preview">{txt}</pre>;
}

// ──────────────── FILE VIEWER (read-only, large, dark backdrop) ────────────────
function FileViewerModal({ fileItem, lang, onClose, onUpdate }) {
  // The same address as the node's view: the vault's local copy if there is
  // one. With bare fileItem.src a video uploaded to Drive didn't load (the
  // empty player showed up at 0:00).
  const srcVer = window.displayMediaSrc ? window.displayMediaSrc(fileItem) : window.resolveMediaSrc(fileItem.src);
  const ext = (fileItem.fileType || (fileItem.name ? fileItem.name.split('.').pop() : '') || '').toLowerCase();
  const kind = fileKind(ext);
  const meta = fileMeta(ext);
  const [docHtml, setDocHtml] = React.useState(null);

  const esOffice = kind === 'docx' || kind === 'excel' || kind === 'slides' || kind === 'odt';

  React.useEffect(() => {
    if (!esOffice || !fileItem.src) return;
    let cancelled = false;
    renderOfficeFile(kind, fileItem.src, ext).then(h => { if (!cancelled) setDocHtml(h); }).catch(() => { if (!cancelled) setDocHtml(null); });
    return () => { cancelled = true; };
  }, [kind, fileItem.src]);

  React.useEffect(() => {
    const onKey = (ev) => { if (ev.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="doc-modal-backdrop file-viewer-backdrop" onMouseDown={onClose}>
      <div className="file-viewer" onMouseDown={(ev)=>ev.stopPropagation()}>
        <div className="file-viewer-head">
          <div className="file-icon file-icon-sm" style={{ '--file-accent': meta.color }}><span className="file-icon-label">{meta.label}</span></div>
          <span className="file-viewer-name" title={fileItem.name}>{fileItem.name}</span>
          {/* The link has to go through resolveMediaSrc: a vault file is stored
              as "media/algo.docx", and as such the browser looked for it where
              it isn't and the download gave a 404. */}
          {kind !== 'pdf' && (
            <a className="file-viewer-btn" href={srcVer} download={fileItem.name} title={window.t('Guardar una copia del archivo', 'Save a copy of the file')}>
              <span className="material-symbols-rounded">download</span>
              {window.t('Descargar', 'Download')}
            </a>
          )}
          <button className="file-viewer-cerrar" onClick={onClose} title={window.t('Cerrar (Esc)', 'Close (Esc)')}>
            <span className="material-symbols-rounded">close</span>
          </button>
        </div>
        <div className={`file-viewer-body kind-${kind}`}>
          {kind === 'image' && <img src={window.resolveMediaSrc(fileItem.src)} alt={fileItem.name} onError={driveImageFallback}/>}
          {/* There used to be TWO video players and two audio ones (one repeated
              further below) and both came out empty. Now one: the in-house one. */}
          {kind === 'video' && (window.ReproductorVideo
            ? <div className="file-viewer-video"><window.ReproductorVideo src={srcVer} autoPlay velocidad={fileItem.velocidad}/></div>
            : <video className="file-media" src={srcVer} controls autoPlay playsInline/>)}
          {kind === 'pdf' && (window.VisorPdf && window.odiPdfConVisorPropio && window.odiPdfConVisorPropio()
            ? <window.VisorPdf src={window.resolveMediaSrc(fileItem.src)}/>
            : <iframe title={fileItem.name} src={window.resolveMediaSrc(fileItem.src)}/>)}
          {kind === 'audio' && (
            <div className="file-viewer-audio">
              <div className="file-icon" style={{ '--file-accent': meta.color }}><span className="file-icon-label">{meta.label}</span></div>
              <audio src={srcVer} controls autoPlay/>
            </div>
          )}
          {kind === 'text' && <FilePreviewText src={window.resolveMediaSrc(fileItem.src)}/>}
          {esOffice && (
            docHtml
              ? <div className="file-doc-html file-doc-page" dangerouslySetInnerHTML={{ __html: docHtml }}/>
              : <div className="file-preview-empty"><span className="material-symbols-rounded">hourglass_top</span><span>{window.t('Generando vista…', 'Rendering…')}</span></div>
          )}
          {kind === 'other' && (
            <div className="file-preview-empty">
              <div className="file-icon" style={{ '--file-accent': meta.color }}><span className="file-icon-label">{meta.label}</span></div>
              <span>{window.t('Sin vista previa · usa Descargar', 'No preview · use Download')}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function FrameItem({ item, lang, editing, onUpdate, callbacks }) {
  const text = pickLang(item.title, lang);
  // A frame paints its background with a CSS class (`c-yellow`, `c-olive`), so
  // a free color never reached it: `c-#FFFFFF` came out, which doesn't exist,
  // and the frame stayed the same whatever you did. When it is free it is
  // painted inline and the class stays transparent so it doesn't override the
  // background.
  const colorLibre = window.esColorLibre && window.esColorLibre(item.color) ? item.color : null;
  const cls = colorLibre ? 'transparent' : (item.color === 'green' ? 'olive' : (item.color || 'transparent'));
  const align = item.titleAlign || 'left';
  const titleColor = item.titleColor || 'inherit';
  const titleSize = item.titleSize || 14;

  const handleTitleChange = (val) => {
    onUpdate({ title: { es: val, en: val } });
  };

  const increaseSize = (e) => {
    e.stopPropagation();
    const sizes = [12, 14, 18, 24, 30, 36, 48, 60];
    const idx = sizes.indexOf(titleSize);
    const next = idx < sizes.length - 1 ? sizes[idx + 1] : sizes[sizes.length - 1];
    onUpdate({ titleSize: next });
  };

  const decreaseSize = (e) => {
    e.stopPropagation();
    const sizes = [12, 14, 18, 24, 30, 36, 48, 60];
    const idx = sizes.indexOf(titleSize);
    const next = idx > 0 ? sizes[idx - 1] : sizes[0];
    onUpdate({ titleSize: next });
  };

  return (
    <div className={`frame-card c-${cls}`} style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', boxSizing: 'border-box', ...(colorLibre ? { background: conAlfa(colorLibre, 0.20) } : null) }}>
      <div 
        className="frame-header" 
        style={{ 
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'flex-start',
          padding: '6px 12px', 
          borderBottom: '1px dashed var(--line-soft, #E5E1DD)',
          // The header, a bit less transparent than the body: it is the part grabbed to
          // move the frame and the one carrying the name, so it should be readable over
          // whatever is underneath.
          ...(colorLibre ? { background: conAlfa(colorLibre, 0.42) } : null),
          pointerEvents: 'auto',
          cursor: 'move',
          gap: '8px'
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          if (callbacks && callbacks.startEdit) {
            callbacks.startEdit(item.id);
          }
        }}
      >
        <div style={{ flex: 1, textAlign: align }}>
          {editing ? (
            <input
              type="text"
              value={text}
              onChange={(e) => handleTitleChange(e.target.value)}
              className="frame-title-input"
              style={{ 
                width: '100%', 
                background: 'none', 
                border: 'none', 
                outline: 'none', 
                fontWeight: 800,
                fontSize: `var(--vista-titulo, ${titleSize}px)`,
                fontFamily: 'var(--font-display)',
                textAlign: align,
                color: titleColor === 'inherit' ? 'var(--frame-title-color, var(--ink))' : titleColor
              }}
              onClick={(e)=>e.stopPropagation()}
              onMouseDown={(e)=>e.stopPropagation()}
              onBlur={(e) => {
                const v = e.target.value.trim();
                onUpdate({ title: { es: v, en: v } });
                if (callbacks && callbacks.endEdit) {
                  callbacks.endEdit();
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === 'Escape') {
                  e.target.blur();
                }
              }}
              placeholder={window.t('Nombre del marco', 'Frame name')}
              autoFocus
            />
          ) : (
            <div 
              className="frame-title" 
              style={{ 
                fontWeight: 800, 
                fontSize: `var(--vista-titulo, ${titleSize}px)`, 
                fontFamily: 'var(--font-display)',
                color: titleColor === 'inherit' ? 'var(--frame-title-color, var(--ink))' : titleColor,
                textAlign: align
              }}
            >
              {text || window.t('Sin título', 'Untitled')}
            </div>
          )}
        </div>
      </div>
      <div className="frame-body" style={{ flex: 1, pointerEvents: 'none' }}>
        {/* Empty transparent body for grouping */}
      </div>
    </div>
  );
}

// ──────────────── BIG TITLE ( head heading ) ────────────────
// ══════════════════════════════════════════════════════════
// SHAPES — with text inside
// ══════════════════════════════════════════════════════════
//
// Eight shapes: the four usual diagramming ones (circle, diamond, pill,
// hexagon), the rectangle and the triangle that were missing, the
// parallelogram —which in a diagram is "data input"— and the star, which
// diagrams nothing but marks what's important, which is what it's really
// used for.
//
// Drawn in SVG and not with `clip-path`: a clip leaves no border, and in this
// application everything carries its 1.5 px line. Besides, the stroke doesn't
// distort when stretching the node, because the viewBox is in the node's real
// pixels.
//
// No shape is "the round one" and "the oval one" separately: it's the same
// one, and it becomes round with the equalize button in the right-hand bar.
// Two entries for the same shape only force you to choose twice.
// The usual eight, and after them the ones asked for daily in a diagram:
// arrows for direction, cylinder for "data", cloud for "something external",
// trapezoid and chevron for steps, cross for "sum" and document for "paper".
const FIGURAS = [
  'circulo', 'rectangulo', 'rombo', 'pildora', 'hexagono', 'triangulo',
  'paralelogramo', 'estrella',
  'flechaDerecha', 'flechaIzquierda', 'flechaDoble',
  'pentagono', 'octogono', 'cruz', 'nube',
  'cilindro', 'trapecio', 'galon', 'documento', 'escudo',
];

// How far to inset the text on each side, as a percentage, so it doesn't spill
// out where the shape narrows. A triangle has no room at the top — it ends in
// a point there —, so its text starts lower.
const HUECO_FIGURA = {
  circulo:       { i: 15, d: 15, a: 13, b: 13 },
  rectangulo:    { i: 8,  d: 8,  a: 8,  b: 8 },
  rombo:         { i: 25, d: 25, a: 22, b: 22 },
  pildora:       { i: 11, d: 11, a: 8,  b: 8 },
  hexagono:      { i: 17, d: 17, a: 9,  b: 9 },
  triangulo:     { i: 22, d: 22, a: 38, b: 8 },
  paralelogramo: { i: 18, d: 18, a: 10, b: 10 },
  estrella:      { i: 28, d: 28, a: 30, b: 24 },
  flechaDerecha:   { i: 10, d: 26, a: 14, b: 14 },
  flechaIzquierda: { i: 26, d: 10, a: 14, b: 14 },
  flechaDoble:     { i: 24, d: 24, a: 14, b: 14 },
  pentagono:       { i: 16, d: 16, a: 22, b: 10 },
  octogono:        { i: 15, d: 15, a: 15, b: 15 },
  cruz:            { i: 26, d: 26, a: 26, b: 26 },
  nube:            { i: 18, d: 18, a: 24, b: 20 },
  cilindro:        { i: 10, d: 10, a: 22, b: 18 },
  trapecio:        { i: 20, d: 20, a: 12, b: 8 },
  galon:           { i: 18, d: 22, a: 12, b: 12 },
  documento:       { i: 9,  d: 9,  a: 9,  b: 18 },
  escudo:          { i: 14, d: 14, a: 10, b: 22 },
};

// Black or white, depending on how dark the fill is. And real black, not
// `var(--ink)`: a shape's fill is the same in light and dark theme, so the
// text color has to be too. With the variable, a white shape in dark theme
// came out with white text on top.
function tintaLegible(hex) {
  const m = /^#([0-9a-fA-F]{6})$/.exec(String(hex || '').trim());
  if (!m) return '#1A1A1A';
  const n = parseInt(m[1], 16);
  const luz = 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255);
  return luz < 140 ? '#FFFFFF' : '#1A1A1A';
}

// The ten points of a five-pointed star: five outer and five inner,
// alternating. It is computed and not written by hand so it stays a star when
// the node stops being square.
function puntosEstrella(w, h, m) {
  const cx = w / 2, cy = h / 2;
  const rx = w / 2 - m, ry = h / 2 - m;
  const puntos = [];
  for (let i = 0; i < 10; i++) {
    const dentro = i % 2 === 1;
    const f = dentro ? 0.42 : 1;
    // It starts at the top: -90 degrees.
    const ang = (Math.PI / 5) * i - Math.PI / 2;
    puntos.push((cx + Math.cos(ang) * rx * f).toFixed(1) + ',' + (cy + Math.sin(ang) * ry * f).toFixed(1));
  }
  return puntos.join(' ');
}

window.tintaLegible = tintaLegible;

function FiguraSVG({ figura, w, h, relleno, grosor = 1.5 }) {
  // The stroke is painted centered on the edge, so without this margin half the
  // line would be cut off by the node's edge.
  const m = grosor / 2 + 0.5;
  const pintura = { fill: relleno, stroke: 'var(--line)', strokeWidth: grosor, strokeLinejoin: 'round' };
  const an = Math.max(2 * m + 1, w);
  const al = Math.max(2 * m + 1, h);

  let dibujo;
  if (figura === 'rectangulo') {
    dibujo = <rect x={m} y={m} width={an - 2 * m} height={al - 2 * m} rx={6} style={pintura} />;
  } else if (figura === 'rombo') {
    dibujo = <polygon points={`${an / 2},${m} ${an - m},${al / 2} ${an / 2},${al - m} ${m},${al / 2}`} style={pintura} />;
  } else if (figura === 'pildora') {
    dibujo = <rect x={m} y={m} width={an - 2 * m} height={al - 2 * m} rx={Math.min(an, al) / 2} style={pintura} />;
  } else if (figura === 'hexagono') {
    const q = Math.min(an * 0.24, al * 0.5);
    dibujo = <polygon points={`${q},${m} ${an - q},${m} ${an - m},${al / 2} ${an - q},${al - m} ${q},${al - m} ${m},${al / 2}`} style={pintura} />;
  } else if (figura === 'triangulo') {
    dibujo = <polygon points={`${an / 2},${m} ${an - m},${al - m} ${m},${al - m}`} style={pintura} />;
  } else if (figura === 'paralelogramo') {
    const k = Math.min(an * 0.2, 46);
    dibujo = <polygon points={`${k},${m} ${an - m},${m} ${an - k},${al - m} ${m},${al - m}`} style={pintura} />;
  } else if (figura === 'estrella') {
    dibujo = <polygon points={puntosEstrella(an, al, m)} style={pintura} />;
  } else if (figura === 'flechaDerecha' || figura === 'flechaIzquierda') {
    // The body takes two thirds and the tip the rest; the tip doesn't grow more
    // than needed in a very wide node, or it stops looking like an arrow.
    const punta = Math.min(an * 0.34, al * 0.9);
    const grueso = al * 0.28;
    const pts = figura === 'flechaDerecha'
      ? `${m},${grueso} ${an - punta},${grueso} ${an - punta},${m} ${an - m},${al / 2} ${an - punta},${al - m} ${an - punta},${al - grueso} ${m},${al - grueso}`
      : `${an - m},${grueso} ${punta},${grueso} ${punta},${m} ${m},${al / 2} ${punta},${al - m} ${punta},${al - grueso} ${an - m},${al - grueso}`;
    dibujo = <polygon points={pts} style={pintura} />;
  } else if (figura === 'flechaDoble') {
    const punta = Math.min(an * 0.22, al * 0.9);
    const grueso = al * 0.28;
    dibujo = <polygon points={`${m},${al / 2} ${punta},${m} ${punta},${grueso} ${an - punta},${grueso} ${an - punta},${m} ${an - m},${al / 2} ${an - punta},${al - m} ${an - punta},${al - grueso} ${punta},${al - grueso} ${punta},${al - m}`} style={pintura} />;
  } else if (figura === 'pentagono') {
    const pts = [];
    for (let i = 0; i < 5; i++) {
      const ang = (Math.PI * 2 / 5) * i - Math.PI / 2;
      pts.push(((an / 2) + Math.cos(ang) * (an / 2 - m)).toFixed(1) + ',' + ((al / 2) + Math.sin(ang) * (al / 2 - m)).toFixed(1));
    }
    dibujo = <polygon points={pts.join(' ')} style={pintura} />;
  } else if (figura === 'octogono') {
    const kx = an * 0.29, ky = al * 0.29;
    dibujo = <polygon points={`${kx},${m} ${an - kx},${m} ${an - m},${ky} ${an - m},${al - ky} ${an - kx},${al - m} ${kx},${al - m} ${m},${al - ky} ${m},${ky}`} style={pintura} />;
  } else if (figura === 'cruz') {
    const bx = an * 0.32, by = al * 0.32;
    dibujo = <polygon points={`${bx},${m} ${an - bx},${m} ${an - bx},${by} ${an - m},${by} ${an - m},${al - by} ${an - bx},${al - by} ${an - bx},${al - m} ${bx},${al - m} ${bx},${al - by} ${m},${al - by} ${m},${by} ${bx},${by}`} style={pintura} />;
  } else if (figura === 'nube') {
    // Four bumps and a straight base: it is drawn in a 100x60 box and stretched
    // with the viewBox, so the cloud deforms with the node like the rest.
    dibujo = (
      <path
        d="M25,52 A17,17 0 0,1 25,20 A15,15 0 0,1 50,10 A18,18 0 0,1 78,22 A16,16 0 0,1 78,52 Z"
        style={pintura}
        transform={`scale(${(an - 2 * m) / 100}, ${(al - 2 * m) / 60}) translate(${m}, ${m})`}
      />
    );
  } else if (figura === 'cilindro') {
    const rx = (an - 2 * m) / 2, ry = Math.min(al * 0.14, 22);
    dibujo = (
      <g style={pintura}>
        <path d={`M${m},${m + ry} A${rx},${ry} 0 0,1 ${an - m},${m + ry} L${an - m},${al - m - ry} A${rx},${ry} 0 0,1 ${m},${al - m - ry} Z`} />
        <ellipse cx={an / 2} cy={m + ry} rx={rx} ry={ry} style={{ ...pintura, fill: 'none' }} />
      </g>
    );
  } else if (figura === 'trapecio') {
    const k = Math.min(an * 0.18, 48);
    dibujo = <polygon points={`${k},${m} ${an - k},${m} ${an - m},${al - m} ${m},${al - m}`} style={pintura} />;
  } else if (figura === 'galon') {
    const k = Math.min(an * 0.16, 40);
    dibujo = <polygon points={`${m},${m} ${an - k},${m} ${an - m},${al / 2} ${an - k},${al - m} ${m},${al - m} ${k},${al / 2}`} style={pintura} />;
  } else if (figura === 'documento') {
    // The paper with the wave at the bottom: the classic "document" symbol.
    const onda = al * 0.14;
    dibujo = (
      <path
        d={`M${m},${m} L${an - m},${m} L${an - m},${al - m - onda} Q${an * 0.75},${al - m} ${an / 2},${al - m - onda * 0.6} T${m},${al - m - onda} Z`}
        style={pintura}
      />
    );
  } else if (figura === 'escudo') {
    dibujo = (
      <path
        d={`M${m},${m} L${an - m},${m} L${an - m},${al * 0.58} Q${an - m},${al - m} ${an / 2},${al - m} Q${m},${al - m} ${m},${al * 0.58} Z`}
        style={pintura}
      />
    );
  } else {
    dibujo = <ellipse cx={an / 2} cy={al / 2} rx={an / 2 - m} ry={al / 2 - m} style={pintura} />;
  }

  return (
    <svg viewBox={`0 0 ${an} ${al}`} width="100%" height="100%" preserveAspectRatio="none" style={{ display: 'block' }}>
      {dibujo}
    </svg>
  );
}

function ShapeItem({ item, lang, editing, onUpdate }) {
  const figura = FIGURAS.indexOf(item.figura) !== -1 ? item.figura : 'circulo';
  const w = Math.max(1, item.w || 200);
  const h = Math.max(1, item.h || 160);
  const relleno = window.resolveStickyColor ? window.resolveStickyColor(item.color || 'white') : '#FFFFFF';
  const texto = pickLang(item.content, lang);
  const ref = React.useRef(null);
  usaCursorAlEditar(ref, editing);
  const hueco = HUECO_FIGURA[figura] || HUECO_FIGURA.circulo;

  // Same treatment as the big title: written in innerHTML and not innerText, so
  // a link to another node doesn't get erased on its own when saving.
  React.useEffect(() => {
    if (!ref.current) return;
    const sano = window.repairEscapedMarkup ? window.repairEscapedMarkup(texto || '') : (texto || '');
    if (ref.current.innerHTML !== sano) ref.current.innerHTML = sano;
  }, [item.id, texto]);

  // ── The shape grows with what is typed ──
  //
  // Without this, a fifteen-line list inside a circle swallowed its first lines
  // without warning: the text is clipped at top and bottom and there's no
  // scrollbar to hint at it.
  //
  // It is measured with the box loose —without `bottom`, automatic height—
  // because when fitted between the two edges its `scrollHeight` can't be less
  // than the gap, and then the shape would grow but never shrink again when
  // deleting text. And what was measured has to be converted back to shape
  // size: the text only occupies the strip in the middle, so a circle needs to
  // grow more than a rectangle for the same paragraph.
  React.useEffect(() => {
    if (!ref.current) return;
    if (document.body.classList.contains('odi-busy')) return;
    const el = ref.current;
    const antesBottom = el.style.bottom;
    const antesHeight = el.style.height;
    el.style.bottom = 'auto';
    el.style.height = 'auto';
    const necesario = el.scrollHeight;
    el.style.bottom = antesBottom;
    el.style.height = antesHeight;

    const franja = Math.max(0.2, 1 - (hueco.a + hueco.b) / 100);
    const total = Math.max(90, Math.round(necesario / franja) + 4);
    // It grows, but doesn't shrink. A note can shrink because it's a rectangle
    // and its proportion doesn't matter; a shape can't: when fitted to a line of
    // text, a 200x160 circle turned into a 200x90 sliver as soon as you typed
    // inside. Here the starting height is a floor, and whoever wants less drags
    // it or presses Equalize.
    if (total > (item.h || 0)) onUpdate({ h: total });
  // eslint-disable-next-line
  }, [texto, editing, item.h, item.w, item.figura, item.textScale, item.manualH, lang]);

  const onInput = () => {
    if (!ref.current) return;
    onUpdate({ content: { es: ref.current.innerHTML, en: ref.current.innerHTML } });
  };

  const color = item.textColor && item.textColor !== 'inherit' ? item.textColor : tintaLegible(relleno);
  const decoracion = [item.underline && 'underline', item.strike && 'line-through'].filter(Boolean).join(' ') || 'none';

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <FiguraSVG figura={figura} w={w} h={h} relleno={relleno} />
      <div
        ref={ref}
        className="figura-texto"
        contentEditable={editing}
        suppressContentEditableWarning
        onInput={onInput}
        onMouseDown={(e) => editing && e.stopPropagation()}
        onClick={(e) => editing && e.stopPropagation()}
        data-placeholder={window.t('Escribe aquí…', 'Write here…')}
        style={{
          position: 'absolute',
          left: hueco.i + '%', right: hueco.d + '%',
          top: hueco.a + '%', bottom: hueco.b + '%',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          flexDirection: 'column',
          textAlign: item.align || 'center',
          color: color,
          fontWeight: item.bold === false ? 500 : 700,
          fontStyle: item.italic ? 'italic' : 'normal',
          textDecoration: decoracion,
          fontSize: `calc(15px * var(--vista-escala, ${item.textScale || 1}))`,
          lineHeight: 1.25,
          overflow: 'hidden',
          outline: 'none',
          cursor: editing ? 'text' : 'move',
          wordBreak: 'break-word',
        }}
      />
    </div>
  );
}

// ──────────────── SEPARATOR ────────────────
// A line with a title to split a large canvas into zones. Until now the only
// way to separate two parts of a board was to leave a gap between them and
// hope it was understood.
//
// The line takes whatever width is left over, so the separator stretches like
// any node; and to make it vertical there is the usual rotation, which also
// rotates the title. Without a title, only the line remains, edge to edge.
const ESTILOS_SEPARADOR = ['continua', 'discontinua', 'punteada', 'doble'];
const TEXTOS_EJEMPLO_SEPARADOR = ['Nueva sección', 'New section'];

// The line's border, in one place: the node and the swatches in its menu use
// it, so the menu shows exactly what will be painted.
function bordeSeparador(estilo, grosor, color) {
  const g = Math.max(1, grosor || 2);
  if (estilo === 'doble') return Math.max(3, g * 2 + 1) + 'px double ' + color;
  const tipo = estilo === 'discontinua' ? 'dashed' : estilo === 'punteada' ? 'dotted' : 'solid';
  return g + 'px ' + tipo + ' ' + color;
}
window.bordeSeparador = bordeSeparador;
window.ESTILOS_SEPARADOR = ESTILOS_SEPARADOR;

function SeparatorItem({ item, lang, editing, onUpdate }) {
  const texto = pickLang(item.content, lang) || '';
  const ref = React.useRef(null);
  // A freshly placed one says "Nueva sección": what is typed replaces it.
  usaCursorAlEditar(ref, editing, TEXTOS_EJEMPLO_SEPARADOR.includes(texto.trim()));

  React.useEffect(() => {
    if (!ref.current) return;
    const sano = window.repairEscapedMarkup ? window.repairEscapedMarkup(texto) : texto;
    if (ref.current.innerHTML !== sano) ref.current.innerHTML = sano;
  }, [item.id, texto]);

  const onInput = () => {
    if (!ref.current) return;
    onUpdate({ content: { es: ref.current.innerHTML, en: ref.current.innerHTML } });
  };

  const align = ['left', 'center', 'right'].includes(item.align) ? item.align : 'left';
  const estilo = ESTILOS_SEPARADOR.includes(item.estiloLinea) ? item.estiloLinea : 'continua';
  // With no color chosen, the theme's secondary ink: visible in light and dark.
  const color = item.color ? (window.resolveStickyColor ? window.resolveStickyColor(item.color) : item.color) : 'var(--ink-2)';
  const sinTitulo = !editing && !texto.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim();
  const linea = { borderTop: bordeSeparador(estilo, item.grosor, color) };

  return (
    <div className={`separador sep-${align} ${sinTitulo ? 'sin-titulo' : ''}`}>
      <span className="sep-linea sep-antes" style={linea}/>
      <div
        ref={ref}
        className="sep-titulo"
        contentEditable={editing}
        suppressContentEditableWarning
        onInput={onInput}
        onMouseDown={(e) => editing && e.stopPropagation()}
        onClick={(e) => editing && e.stopPropagation()}
        // It is a title line: Enter doesn't split in two, since the separator has no
        // height for a second line.
        onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
        data-placeholder={window.t('Título de la sección', 'Section title')}
        style={{
          color: item.color ? color : 'var(--ink)',
          fontSize: `calc(18px * var(--vista-escala, ${item.textScale || 1}))`,
          cursor: editing ? 'text' : 'move',
        }}
      />
      <span className="sep-linea sep-despues" style={linea}/>
    </div>
  );
}

// ── The title fits its box, like an image ──
//
// Before, the title's font size was pinned at 32 px, and the two size buttons
// there were didn't touch it. Making a big title was impossible: the box was
// enlarged and the text stayed the same, lost in the middle.
//
// Now it's the other way around: the box rules. You stretch the corner and the
// text grows until it fills it, just like an image. The math is simple: the
// text is measured once at 100 px and scaled by what fits, in width and in
// height, keeping whichever runs out first. The line breaks you type are
// respected, but the title does NOT wrap lines on its own: if it did,
// stretching the box wider would put more words per line instead of enlarging
// the text, which is exactly the opposite of what's expected from something
// that works like an image.
const ALTO_LINEA_TITULO = 1.12;
// The text a title is born with, in the two languages it stores it in.
const TEXTOS_EJEMPLO_TITULO = ['Título Grande', 'Large Title'];
const LETRA_TITULO_ANTIGUA = 32;
// A hair less than what would fit exactly: the browser rounds widths and,
// without this margin, the last letter sometimes grazed the edge of the box.
const HOLGURA_TITULO = 0.97;

const medidasTitulo = new Map();
let medidorTitulo = null;

function mideTitulo(html, peso, cursiva) {
  const clave = peso + '|' + (cursiva ? 1 : 0) + '|' + html;
  const guardada = medidasTitulo.get(clave);
  if (guardada) return guardada;
  if (!medidorTitulo) {
    medidorTitulo = document.createElement('div');
    medidorTitulo.setAttribute('aria-hidden', 'true');
    medidorTitulo.style.cssText = [
      'position:absolute', 'left:-99999px', 'top:0', 'visibility:hidden', 'pointer-events:none',
      'display:inline-block', 'white-space:pre', 'font-size:100px', 'padding:0', 'margin:0',
      'font-family:var(--font-display)', 'line-height:' + ALTO_LINEA_TITULO,
    ].join(';');
    document.body.appendChild(medidorTitulo);
  }
  medidorTitulo.style.fontWeight = String(peso);
  medidorTitulo.style.fontStyle = cursiva ? 'italic' : 'normal';
  medidorTitulo.innerHTML = html;
  const medida = {
    w: Math.max(1, medidorTitulo.offsetWidth),
    h: Math.max(1, medidorTitulo.offsetHeight),
  };
  // Cap in case someone types nonstop: with this it doesn't grow forever.
  if (medidasTitulo.size > 300) medidasTitulo.clear();
  medidasTitulo.set(clave, medida);
  return medida;
}

// Measurements taken before the title's typeface arrives come out with the
// fallback one, which is narrower: they are thrown away as soon as the real
// one is ready.
if (typeof document !== 'undefined' && document.fonts && document.fonts.ready) {
  document.fonts.ready.then(() => medidasTitulo.clear());
}

function BigTitleItem({ item, lang, editing, onUpdate }) {
  const text = pickLang(item.content, lang);
  const ref = React.useRef(null);
  usaCursorAlEditar(ref, editing, TEXTOS_EJEMPLO_TITULO.includes((text || '').trim()));
  const align = item.align || 'center';
  const color = item.textColor || 'inherit';
  // Whole-node styles (B/I/S/U) of the title
  const weight = item.bold === false ? 500 : 800;
  const fontStyle = item.italic ? 'italic' : 'normal';
  const textDecoration = [item.underline && 'underline', item.strike && 'line-through'].filter(Boolean).join(' ') || 'none';

  // innerHTML and not innerText: reading with innerText erased any tag on save,
  // so a link inserted in a title vanished the instant it was typed. The title
  // still has no formatting of its own —its bold, color and alignment are node
  // properties—, but it can now contain links to other nodes, like notes.
  React.useEffect(() => {
    if (!ref.current) return;
    const sano = window.repairEscapedMarkup ? window.repairEscapedMarkup(text || '') : (text || '');
    if (ref.current.innerHTML !== sano) {
      ref.current.innerHTML = sano;
    }
    // If it was escaped, it is also fixed in the data, so the markup doesn't show
    // up again on the next startup.
    if (sano !== (text || '')) {
      onUpdate({ content: { es: sano, en: sano } });
    }
  }, [item.id, text]);

  const onInput = () => {
    if (!ref.current) return;
    onUpdate({ content: { es: ref.current.innerHTML, en: ref.current.innerHTML } });
  };

  const hasColor = item.color && item.color !== 'transparent';
  const bg = hasColor && window.resolveStickyColor ? window.resolveStickyColor(item.color) : 'transparent';

  // What the box leaves for the text: the card's padding (only if it has a
  // color) plus the text's own 4 px, on each side.
  const rellenoX = (hasColor ? 12 * 2 : 0) + 4 * 2;
  const rellenoY = (hasColor ? 8 * 2 : 0) + 4 * 2;
  const tieneCaja = typeof item.w === 'number' && typeof item.h === 'number';
  const anchoLibre = Math.max(10, (tieneCaja ? item.w : 300) - rellenoX);
  const altoLibre = Math.max(10, (tieneCaja ? item.h : 80) - rellenoY);

  // What is measured is the real text; if empty, the placeholder shown in its
  // place ("Escribe un título…"), so a freshly placed title doesn't come out
  // with a gigantic font for having nothing to measure.
  const [, setFuentesListas] = React.useState(0);
  React.useEffect(() => {
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => setFuentesListas(v => v + 1));
  }, []);
  const htmlParaMedir = (text && text.replace(/<br\s*\/?>/gi, '').trim())
    ? text
    : window.t('Escribe un título…', 'Write a title…');
  const medida = mideTitulo(htmlParaMedir, weight, !!item.italic);
  const letra = Math.max(6, 100 * HOLGURA_TITULO * Math.min(anchoLibre / medida.w, altoLibre / medida.h));

  // ── Titles that already existed don't change appearance ──
  //
  // Until now they were all painted at 32 px, with whatever box was around them
  // (usually bigger than the text). If they were simply fitted to that box,
  // upon release of this version every title on every board would change size.
  // So the first time an old one is painted, its box is trimmed to what its
  // text occupied at 32 px: the calculation above then gives 32 px and it looks
  // exactly as before. The flag avoids repeating it.
  React.useEffect(() => {
    if (item.ajustaCaja || editing || !tieneCaja) return;
    const real = mideTitulo(htmlParaMedir, weight, !!item.italic);
    const factor = LETRA_TITULO_ANTIGUA / (100 * HOLGURA_TITULO);
    const w = Math.max(item.w, Math.ceil(real.w * factor + rellenoX));
    const h = Math.ceil(real.h * factor + rellenoY);
    onUpdate({ w, h, ajustaCaja: true });
  }, [item.id, item.ajustaCaja]);

  return (
    <div 
      className={`bigtitle-card ${hasColor ? 'has-bg' : ''}`}
      style={{ 
        width: '100%', 
        height: '100%', 
        display: 'flex', 
        alignItems: 'center', 
        justifyContent: align === 'center' ? 'center' : (align === 'right' ? 'flex-end' : 'flex-start'),
        background: bg,
        border: hasColor ? '1.5px solid var(--line)' : 'none',
        borderRadius: hasColor ? '8px' : '0px',
        boxShadow: hasColor ? 'var(--pop-sm)' : 'none',
        boxSizing: 'border-box',
        padding: hasColor ? '8px 12px' : '0px'
      }}
    >
      <div
        ref={ref}
        contentEditable={editing}
        suppressContentEditableWarning
        className="bigtitle-edit"
        onInput={onInput}
        onClick={(e)=>editing && e.stopPropagation()}
        onMouseDown={(e)=>editing && e.stopPropagation()}
        style={{
          fontFamily: 'var(--font-display)',
          fontSize: letra + 'px',
          lineHeight: ALTO_LINEA_TITULO,
          // No line wrapping: the writer puts them in, not the box's width.
          whiteSpace: 'pre',
          fontWeight: weight,
          fontStyle: fontStyle,
          textDecoration: textDecoration,
          textAlign: align,
          color: color === 'inherit' ? 'var(--ink)' : color,
          background: 'none',
          border: 'none',
          outline: 'none',
          width: '100%',
          cursor: editing ? 'text' : 'move',
          padding: '4px'
        }}
        data-placeholder={window.t('Escribe un título…', 'Write a title…')}
      />
    </div>
  );
}

// ──────────────── GOOGLE MAPS PREVIEW ────────────────
const getMapsEmbedUrl = (url) => {
  if (!url) return '';
  let query = url.trim();

  // If it is already a native Google embed link, use it as is
  if (query.includes('output=embed') || query.includes('/embed')) {
    return query;
  }

  // If it is a normal Google Maps link from the browser
  if (query.includes('google.com/maps') || query.includes('google.es/maps') || query.includes('google.co/maps') || query.includes('google.com.co/maps')) {
    // 1. Intentar buscar /place/NOMBRE_LUGAR
    const placeMatch = query.match(/\/place\/([^\/]+)/);
    if (placeMatch && placeMatch[1]) {
      try {
        query = decodeURIComponent(placeMatch[1].replace(/\+/g, ' '));
      } catch {
        query = placeMatch[1].replace(/\+/g, ' ');
      }
    } else {
      // 2. Try to find coordinates of the form /@LAT,LON
      const coordMatch = query.match(/\/@(-?\d+\.\d+),(-?\d+\.\d+)/);
      if (coordMatch && coordMatch[1] && coordMatch[2]) {
        query = `${coordMatch[1]},${coordMatch[2]}`;
      }
    }
  }

  return `https://maps.google.com/maps?q=${encodeURIComponent(query)}&t=&z=14&ie=UTF8&iwloc=&output=embed`;
};

function MapItem({ item, lang, onUpdate, editing, onEndEdit, callbacks }) {
  const title = pickLang(item.title, lang);
  const caption = pickLang(item.caption, lang);
  const hasUrl = !!item.url;
  const embedUrl = getMapsEmbedUrl(item.url);
  const align = item.titleAlign || 'left';
  const titleColor = item.titleColor || 'inherit';

  if (!hasUrl || editing) {
    return (
      <div className="map-card empty" style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', boxSizing: 'border-box' }}>
        <div className="item-card" style={{ display: 'flex', flexDirection: 'column', height: '100%', padding: '12px', justifyContent: 'center', boxSizing: 'border-box' }}>
          <div style={{ textAlign: 'center', marginBottom: '8px', color: 'var(--text-soft, #595459)' }}>
            <span className="material-symbols-rounded" style={{ fontSize: '24px' }}>map</span>
            <div style={{ fontSize: '11px', fontWeight: '800', marginTop: '2px' }}>
              {window.t('Configurar Mapa de Google', 'Configure Google Map')}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', background: 'var(--paper-2)', padding: '6px 8px', borderRadius: '4px', border: '1.5px solid var(--line)' }}>
            <span className="material-symbols-rounded" style={{ fontSize: 16, color: 'var(--ink-3)' }}>pin_drop</span>
            <input
              className="link-input"
              autoFocus
              style={{ flex: 1, background: 'none', border: 'none', outline: 'none', fontSize: '12.5px', color: 'var(--ink)', width: '100%' }}
              placeholder={window.t('Pega dirección o enlace de Maps…', 'Paste address or Maps link…')}
              value={item.url || ''}
              onClick={(e)=>e.stopPropagation()}
              onMouseDown={(e)=>e.stopPropagation()}
              onChange={(e)=>onUpdate({ url: e.target.value })}
              onBlur={(e)=>{
                const v = e.target.value.trim();
                const patch = { url: v, _editing: false };
                if (v) {
                  patch.w = 340;
                  patch.h = 280;
                }
                onUpdate(patch);
                onEndEdit && onEndEdit();
              }}
              onKeyDown={(e)=>{
                if (e.key === 'Enter' || e.key === 'Escape') e.target.blur();
              }}
            />
          </div>
          <div style={{ fontSize: '9px', color: 'var(--text-soft, #595459)', textAlign: 'center', marginTop: '6px' }}>
            {window.t('Enter para confirmar · Esc para salir', 'Enter to confirm · Esc to exit')}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="map-card" style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', boxSizing: 'border-box' }}>
      <div className="item-card" style={{ display: 'flex', flexDirection: 'column', height: '100%', padding: '12px', boxSizing: 'border-box' }}>
        
        <div className="map-iframe-container" style={{ flex: 1, background: 'var(--bg-2, #ECEAE6)', borderRadius: '4px', overflow: 'hidden', border: '1.5px solid var(--line-soft, #E5E1DD)', minHeight: 0, position: 'relative' }}>
          {embedUrl ? (
            <>
              <iframe
                title="Google Maps Preview"
                src={embedUrl}
                width="100%"
                height="100%"
                style={{ border: 0, display: 'block' }}
                allowFullScreen=""
                loading="lazy"
                onMouseDown={(e)=>e.stopPropagation()}
              />
            </>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', padding: '20px', textAlign: 'center', color: 'var(--text-soft, #595459)', boxSizing: 'border-box' }}>
              <span className="material-symbols-rounded" style={{ fontSize: '32px', marginBottom: '8px' }}>pin_drop</span>
              <div style={{ fontSize: '11.5px', fontWeight: '700' }}>
                {window.t('Sin dirección configurada', 'No address configured')}
              </div>
              <div style={{ fontSize: '10px', marginTop: '4px' }}>
                {window.t('Pega un enlace o dirección en la configuración lateral', 'Paste a link or address in the sidebar settings')}
              </div>
            </div>
          )}
        </div>

        <div className="map-info-row" style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '10px', color: 'var(--text-soft, #595459)', fontSize: '11px', fontFamily: 'var(--font-body)' }}>
          <span className="material-symbols-rounded" style={{ fontSize: '15px', color: '#EA4335' }}>pin_drop</span>
          <span style={{
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            flex: 1
          }}>
            {item.url}
          </span>
        </div>

        {item.showTitle !== false && (
          item._editingTitle === true ? (
            <input
              type="text"
              className="map-title-input"
              value={title}
              placeholder={window.t('Google Maps', 'Google Maps')}
              onChange={(e) => onUpdate({ title: { es: e.target.value, en: e.target.value } })}
              onClick={(e)=>e.stopPropagation()}
              onMouseDown={(e)=>e.stopPropagation()}
              onBlur={(e) => {
                const v = e.target.value.trim();
                onUpdate({ title: { es: v, en: v }, _editingTitle: false });
              }}
              onKeyDown={(e)=>{
                if (e.key === 'Enter' || e.key === 'Escape') {
                  e.target.blur();
                }
              }}
              style={{
                fontWeight: 800,
                fontSize: '14px',
                fontFamily: 'var(--font-display)',
                marginTop: '8px',
                color: titleColor === 'inherit' ? 'var(--ink)' : titleColor,
                textAlign: align,
                width: '100%',
                background: 'none',
                border: 'none',
                outline: 'none',
                padding: 0
              }}
              autoFocus
            />
          ) : (
            <div 
              className="map-title" 
              style={{ 
                fontWeight: 800, 
                fontSize: '14px', 
                fontFamily: 'var(--font-display)', 
                marginTop: '8px', 
                color: titleColor === 'inherit' ? 'var(--ink)' : titleColor,
                textAlign: align,
                cursor: 'pointer',
                userSelect: 'none'
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                onUpdate({ _editingTitle: true });
              }}
            >
              {title || window.t('Google Maps', 'Google Maps')}
            </div>
          )
        )}

        {item.showCaption && (
          <div className="map-caption-wrap" style={{ marginTop: '8px', borderTop: '1px dashed var(--line-soft, #E5E1DD)', paddingTop: '6px' }}>
            <NodeCaption item={item} lang={lang} onUpdate={onUpdate} className="map-caption-input" autoGrow/>
          </div>
        )}
      </div>
    </div>
  );
}

// ──────────────── TITLE (heading) ────────────────
function TitleItem({ item, lang }) {
  return (
    <div className="title-card" style={{ width: '100%', height: '100%' }}>
      <span className="title-text">{pickLang(item.content, lang)}</span>
    </div>
  );
}

// ──────────────── SWATCH (legacy palette) ────────────────
function SwatchItem({ item, lang }) {
  const colors = item.colors || [];
  return (
    <div className="swatch-card" style={{ width: '100%', height: '100%' }}>
      <div className="item-card">
        <div className="swatch-title">{pickLang(item.title, lang)}</div>
        <div className="swatch-row">
          {colors.map((c, i) => (
            <div key={i} className="swatch-chip" style={{ background: c.hex }} title={`${c.name || ''} ${c.hex}`}>
              <span className="swatch-hex">{c.hex}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ──────────────── Dispatcher ────────────────
// ──────────────── DRAWING ────────────────
//
// Strokes are stored as vectors in their own space (vw × vh) and the node
// only stretches them to its box. That's why it can be moved, scaled and
// recolored without losing a hair of sharpness — and why they take up a
// fraction of what the same stroke would take stored as an image.
function DrawItem({ item }) {
  const D = window.OdiDraw;
  const strokes = item.strokes || [];
  const vw = item.vw || item.w || 300;
  const vh = item.vh || item.h || 200;

  if (!strokes.length) {
    return (
      <div className="draw-card draw-empty">
        <span className="material-symbols-rounded">gesture</span>
        <span>{window.t('Doble clic para dibujar', 'Double-click to draw')}</span>
      </div>
    );
  }

  return (
    <div className="draw-card" style={{ width: '100%', height: '100%' }}>
      <svg
        width="100%"
        height="100%"
        viewBox={`0 0 ${vw} ${vh}`}
        preserveAspectRatio="none"
        style={{ display: 'block', overflow: 'visible' }}
      >
        {strokes.map(s => {
          const g = D.strokeGeometry(s);
          if (!g) return null;
          // Each stroke has behind it another identical but invisible and thicker one:
          // it is where the drawing is grabbed (an unselected node only responds on its
          // strokes), and a 1 px one would be impossible to hit.
          const agarre = <path key={s.id + '-agarre'} d={g.d} fill={g.mode === 'fill' ? 'transparent' : 'none'} stroke="transparent"
                    strokeWidth={Math.max(12, (g.width || 0) + 10)} strokeLinecap="round" strokeLinejoin="round"
                    style={{ pointerEvents: g.mode === 'fill' ? 'visible' : 'stroke', cursor: 'move' }}/>;
          return g.mode === 'fill'
            ? [agarre, <path key={s.id} d={g.d} fill={s.color} stroke="none" fillRule="nonzero"/>]
            : [agarre, <path key={s.id} d={g.d} fill="none" stroke={s.color} strokeWidth={g.width}
                    strokeLinecap="round" strokeLinejoin="round"/>];
        })}
      </svg>
    </div>
  );
}

// ── Where did this file come from? ──
//
// When Oddinote saves an image or a PDF it keeps the content embedded in the
// note and forgets where it came from, so afterwards there is no folder to
// open. Here the path is recorded, and only that: the path, not the file,
// which keeps traveling embedded as always.
//
// On desktop, Electron puts `path` on files that are picked or dropped. In
// the browser it does NOT exist —and cannot, because a web page has no
// business knowing what your folders are called—, so there this returns null
// and the open-folder button simply doesn't appear.
//
// It only works for files added from now on: for those already inside a note
// there is nowhere to get the path from.
window.rutaDeArchivo = function (archivo) {
  try {
    const ruta = archivo && typeof archivo.path === 'string' && archivo.path ? archivo.path : null;
    // What arrived with each file is written to the log
    // (%APPDATA%Odinoteodinote-debug.log). Without this, when the open-folder
    // button doesn't appear there's no way to know whether the file came in
    // before this existed, or the system didn't give the path this time.
    console.log('[Oddinote] archivo añadido: ' + ((archivo && archivo.name) || '?') +
      ' · ruta: ' + (ruta || 'no llegó ninguna'));
    return ruta;
  } catch (e) {
    return null;
  }
};

// "lienzos" (and "tema") are not used by ItemRenderer: they are there so that
// React.memo repaints the node when they change. Progress receives all the
// canvases (it counts checkboxes across the whole project) and the board its
// own (it shows what it contains); the others get nothing, and aren't
// repainted when another node changes.
function ItemRenderer({ item, lang, editing, callbacks, lienzos }) {
  const cb = callbacks || {};
  const onUpdate = (patch) => {
    if (cb.updateItem) {
      cb.updateItem(item.id, patch);
    } else {
      console.warn('ItemRenderer: falta callbacks.updateItem, el cambio no se guarda');
    }
  };
  switch (item.type) {
    case 'note':     return <NoteItem  item={item} lang={lang} editing={editing} onUpdate={onUpdate}/>;
    case 'image':    return <ImageItem item={item} lang={lang} onUpdate={onUpdate} callbacks={cb}/>;
    case 'link':     return <LinkItem  item={item} lang={lang} editing={editing} onUpdate={onUpdate} onEndEdit={cb.endEdit}/>;
    case 'todo':     return <TodoItem  item={item} lang={lang} editing={editing} onUpdate={onUpdate} callbacks={cb}/>;
    case 'column':   return <ColumnItem item={item} lang={lang} editing={editing} onUpdate={onUpdate} callbacks={cb}/>;
    case 'board':    return <BoardItem item={item} lang={lang} editing={editing} onUpdate={onUpdate} onOpenBoard={cb.openBoard} getNestedItems={cb.getNestedItems} onStartEdit={cb.startEdit} favorito={!!(lienzos && lienzos.favorito)}/>;
    case 'doc':      return <DocItem   item={item} lang={lang} onOpenDoc={cb.openDoc}/>;
    case 'calendar': return window.CalendarItem ? <window.CalendarItem item={item} lang={lang} editing={editing} onUpdate={onUpdate}/> : null;
    case 'table':    return <TableItem item={item} lang={lang} editing={editing} onUpdate={onUpdate} selected={cb.isSelectedItem ? cb.isSelectedItem(item.id) : false} onSelectItem={cb.selectItem} onResize={cb.resizeItemSilent}/>;
    case 'comment':  return <CommentItem item={item} lang={lang} editing={editing} onUpdate={onUpdate}/>;
    case 'audio':    return <AudioItem item={item} lang={lang} onUpdate={onUpdate}/>;
    case 'color':    return <ColorItem item={item} lang={lang} onUpdate={onUpdate}/>;
    case 'code':     return <CodeItem  item={item} lang={lang} editing={editing} onUpdate={onUpdate} callbacks={cb}/>;
    case 'timer':    return <TimerItem item={item} lang={lang} onUpdate={onUpdate}/>;
    case 'file':     return <FileItem  item={item} lang={lang} onUpdate={onUpdate} onOpenFile={cb.openFile}/>;
    case 'title':    return <TitleItem item={item} lang={lang}/>;
    case 'swatch':   return <SwatchItem item={item} lang={lang}/>;
    case 'frame':    return <FrameItem item={item} lang={lang} editing={editing} onUpdate={onUpdate} callbacks={cb}/>;
    case 'shape':    return <ShapeItem item={item} lang={lang} editing={editing} onUpdate={onUpdate}/>;
    case 'separator': return <SeparatorItem item={item} lang={lang} editing={editing} onUpdate={onUpdate}/>;
    case 'carpeta':  return window.CarpetaItem ? <window.CarpetaItem item={item} lang={lang} onUpdate={onUpdate}/> : null;
    case 'ruleta':   return window.RuletaItem ? <window.RuletaItem item={item} lang={lang} onUpdate={onUpdate}/> : null;
    case 'galeria':  return window.GaleriaItem ? <window.GaleriaItem item={item} lang={lang} onUpdate={onUpdate}/> : null;
    case 'progreso': return window.ProgresoItem ? <window.ProgresoItem item={item} lang={lang} callbacks={cb}/> : null;
    case 'bigtitle': return <BigTitleItem item={item} lang={lang} editing={editing} onUpdate={onUpdate}/>;
    case 'map':      return <MapItem item={item} lang={lang} editing={editing} onUpdate={onUpdate} onEndEdit={cb.endEdit} callbacks={cb}/>;
    case 'draw':     return <DrawItem item={item}/>;
    default:         return <NoteItem  item={item} lang={lang}/>;
  }
}
// Memoized: when panning or zooming the canvas is repainted entirely, and
// with it ALL the nodes, even though none has changed (same item, same
// language, same callbacks). With 500 nodes panning ran at 6 fps (measured by
// the canvas bot). What a node needs to know about zoom can't come from being
// painted again: the gallery listens for it with the 'odi-zoom' event.
const ItemRendererMemo = React.memo(ItemRenderer);


Object.assign(window, {
  ItemRenderer: ItemRendererMemo, COLOR_HEX_RESOLVED, STICKY_COLORS_NEW, BOARD_ICONS,
  // The right-hand bar paints the same shapes for choosing them, so the drawing
  // lives in a single place.
  FIGURAS, FiguraSVG,
  CATEGORY_COLORS, CATEGORY_HEX,
  colorClass, pickLang, parseLink,
  FileViewerModal,
});
