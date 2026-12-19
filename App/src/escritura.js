// =====================================================
// Oddinote — what the spell checker does while typing.
//
//   · Autocorrects the obvious when a word ends (space or punctuation): only if
//     src/corrector.js considers it clear. Backspace right afterward undoes it,
//     like on the phone. Settings → «Corregir solas las palabras obvias»
//     (localStorage odinote.autocorrige).
//   · Underlines grammar errors in blue (src/gramatica.js) in the text being
//     edited, with Chromium's highlight API: it does NOT touch the note's HTML
//     (no <span> that would get saved). Settings → «Marcar la gramática en azul»
//     (odinote.gramatica_azul). Right-clicking on it offers the change
//     (app.jsx, spell checker menu).
//
// Desktop only (window.odiDiccionario is set by preload.js) and only with the
// application in Spanish: the rules are for Spanish.
// =====================================================
(function () {
  const dic = () => window.odiDiccionario;
  const ajuste = (k) => { try { return localStorage.getItem(k) !== '0'; } catch (e) { return true; } };
  window.odiAutocorrige = () => ajuste('odinote.autocorrige');
  window.odiGramaticaAzul = () => ajuste('odinote.gramatica_azul');
  const enEspanol = () => /^es/.test(document.documentElement.lang || '');
  const LETRA = /[A-Za-zñÑáéíóúÁÉÍÓÚüÜ]/;
  const SEPARA = /^[\s .,;:!?)]$/;

  // Where to correct: what can be typed in and hasn't turned the checker off
  // (the code block carries spellCheck={false}).
  function editable(el) {
    if (!el || el.spellcheck === false) return null;
    if (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && /^(text|search)$/i.test(el.type || 'text'))) return el;
    const ce = el.closest && el.closest('[contenteditable="true"], [contenteditable=""]');
    if (!ce || ce.spellcheck === false || ce.closest('[spellcheck="false"]')) return null;
    return ce;
  }

  // Which word to correct on its own? null if none.
  function decide(palabra) {
    const C = window.OdiCorrector, D = dic();
    if (!C || !D) return null;
    const fija = C.siempre(palabra);
    if (fija) return fija;
    if (!D.mal(palabra)) return null;
    return C.obvia(palabra, D.sugiere(palabra), (w) => !D.mal(w));
  }

  let ultimo = null;   // the last correction, in case it is undone with backspace

  function corrigeCampo(el, largoSep) {
    const fin = el.selectionStart - largoSep;
    if (fin <= 0 || el.selectionStart !== el.selectionEnd) return;
    const antes = el.value.slice(0, fin);
    const m = /[A-Za-zñÑáéíóúÁÉÍÓÚüÜ]+$/.exec(antes);
    if (!m) return;
    const palabra = m[0], ini = fin - palabra.length;
    const nueva = decide(palabra);
    if (!nueva || nueva === palabra) return;
    const cursor = el.selectionStart;
    el.setSelectionRange(ini, fin);
    // insertText leaves the change in the field's undo stack and notifies React.
    document.execCommand('insertText', false, nueva);
    const pos = cursor + nueva.length - palabra.length;
    el.setSelectionRange(pos, pos);
    ultimo = { el, palabra, nueva, sep: el.value.slice(pos - largoSep, pos), cuando: Date.now() };
  }

  function corrigeEditable(largoSep) {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || !sel.isCollapsed) return;
    const n = sel.focusNode;
    if (!n || n.nodeType !== 3) return;
    const fin = sel.focusOffset - largoSep;
    if (fin <= 0) return;
    const m = /[A-Za-zñÑáéíóúÁÉÍÓÚüÜ]+$/.exec(n.data.slice(0, fin));
    if (!m) return;
    const palabra = m[0], ini = fin - palabra.length;
    // A word split between two chunks (half in bold) is not touched.
    if (ini === 0 && n.previousSibling && n.previousSibling.textContent && LETRA.test(n.previousSibling.textContent.slice(-1))) return;
    const nueva = decide(palabra);
    if (!nueva || nueva === palabra) return;
    const sep = n.data.slice(fin, fin + largoSep);
    const r = document.createRange();
    r.setStart(n, ini); r.setEnd(n, fin);
    sel.removeAllRanges(); sel.addRange(r);
    document.execCommand('insertText', false, nueva);
    for (let i = 0; i < largoSep; i++) sel.modify('move', 'forward', 'character');
    ultimo = { el: null, palabra, nueva, sep, cuando: Date.now() };
  }

  document.addEventListener('input', (e) => {
    if (!e.isTrusted || e.inputType !== 'insertText' || !e.data || !SEPARA.test(e.data)) return;
    if (!dic() || !window.odiAutocorrige() || !enEspanol()) return;
    const el = editable(e.target);
    if (!el) return;
    try {
      if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') corrigeCampo(el, e.data.length);
      else corrigeEditable(e.data.length);
    } catch (err) { /* the spell checker must never break typing */ }
  }, true);

  // Backspace right after a correction: what was typed comes back.
  document.addEventListener('keydown', (e) => {
    // Any other key (that isn't just a modifier) closes the undo window:
    // after typing on, backspace simply deletes.
    if (e.key !== 'Backspace') { if (!['Shift', 'Control', 'Alt', 'Meta', 'AltGraph'].includes(e.key)) ultimo = null; return; }
    if (!ultimo || Date.now() - ultimo.cuando > 8000 || e.ctrlKey || e.metaKey) { ultimo = null; return; }
    const u = ultimo; ultimo = null;
    const largo = u.nueva.length + u.sep.length;
    try {
      const t = e.target;
      if (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT') {
        const p = t.selectionStart;
        if (t.selectionEnd !== p || t.value.slice(p - largo, p) !== u.nueva + u.sep) return;
        e.preventDefault();
        t.setSelectionRange(p - largo, p);
        document.execCommand('insertText', false, u.palabra + u.sep);
      } else {
        const sel = window.getSelection();
        if (!sel || !sel.isCollapsed) return;
        for (let i = 0; i < largo; i++) sel.modify('extend', 'backward', 'character');
        if (sel.toString().replace(/ /g, ' ') !== (u.nueva + u.sep).replace(/ /g, ' ')) { sel.collapseToEnd(); return; }
        e.preventDefault();
        document.execCommand('insertText', false, u.palabra + u.sep);
      }
    } catch (err) {}
  }, true);
  // Any other key or click means the correction can no longer be undone this way.
  document.addEventListener('mousedown', () => { ultimo = null; }, true);

  // ── Grammar in blue ──
  let marcas = [];          // [{ range, cambio, motivo }]
  let temporizador = null;
  const puedeResaltar = () => typeof CSS !== 'undefined' && CSS.highlights && typeof Highlight !== 'undefined';

  function limpiaMarcas() {
    marcas = [];
    if (puedeResaltar()) CSS.highlights.delete('odi-gramatica');
  }
  function revisaEditor(ce) {
    if (!ce || !window.OdiGramatica || !puedeResaltar() || !window.odiGramaticaAzul() || !enEspanol()) { limpiaMarcas(); return; }
    const nuevas = [];
    const recorre = document.createTreeWalker(ce, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = recorre.nextNode())) {
      if (!n.data || n.data.length < 3) continue;
      for (const r of window.OdiGramatica.revisa(n.data)) {
        const range = document.createRange();
        range.setStart(n, r.desde); range.setEnd(n, r.hasta);
        nuevas.push({ range, cambio: r.cambio, motivo: r.motivo });
      }
    }
    marcas = nuevas;
    if (marcas.length) CSS.highlights.set('odi-gramatica', new Highlight(...marcas.map(m => m.range)));
    else CSS.highlights.delete('odi-gramatica');
  }
  const programa = (ce) => { clearTimeout(temporizador); temporizador = setTimeout(() => revisaEditor(ce), 450); };
  document.addEventListener('input', (e) => { const el = editable(e.target); if (el && el.tagName !== 'TEXTAREA' && el.tagName !== 'INPUT') programa(el); }, true);
  document.addEventListener('focusin', (e) => { const el = editable(e.target); if (el && el.tagName !== 'TEXTAREA' && el.tagName !== 'INPUT') programa(el); }, true);
  document.addEventListener('focusout', (e) => {
    // On leaving the editor they are removed (unless going to the spell checker menu).
    setTimeout(() => {
      const a = document.activeElement;
      if (a && a.closest && a.closest('.custom-context-menu')) return;
      if (!editable(a)) limpiaMarcas();
    }, 0);
  }, true);

  // Where the last right click happened (the menu opens with what the main
  // process says, but the right coordinates are these, already with the zoom).
  let ultimoMenu = null;
  document.addEventListener('contextmenu', (e) => { ultimoMenu = { x: e.clientX, y: e.clientY }; }, true);

  // Is there a grammar error where the right click was made?
  window.odiGramaticaEnMenu = function () {
    if (!ultimoMenu || !marcas.length || !document.caretRangeFromPoint) return null;
    const p = document.caretRangeFromPoint(ultimoMenu.x, ultimoMenu.y);
    if (!p) return null;
    const m = marcas.find(mk => { try { return mk.range.isPointInRange(p.startContainer, p.startOffset); } catch (e) { return false; } });
    return m ? { cambio: m.cambio, motivo: m.motivo, original: m.range.toString(), marca: m } : null;
  };
  window.odiAplicaGramatica = function (g) {
    if (!g || !g.marca) return;
    const r = g.marca.range;
    const ce = r.startContainer.parentElement && r.startContainer.parentElement.closest('[contenteditable="true"], [contenteditable=""]');
    try {
      if (ce) ce.focus();
      const sel = window.getSelection();
      sel.removeAllRanges(); sel.addRange(r);
      document.execCommand('insertText', false, g.cambio);
    } catch (e) {}
    if (ce) revisaEditor(ce);
  };
  // ── Formatting shortcuts (GitHub discussion 14) ──
  //
  // Ctrl+Shift+H highlights and Ctrl+Shift+K colors the selected text, with the
  // last color used in the document editor (odinote.doc_colors) or, if there is
  // none, yellow and red. The same shortcut again on something already marked
  // removes it. Ctrl+Shift+C is not used: in Chromium it opens the developer
  // tools.
  const COLOR_RESALTE = '#FFE58A', COLOR_TEXTO = '#E6544F';
  const ultimoColorDoc = (tipo) => {
    try { const g = JSON.parse(localStorage.getItem('odinote.doc_colors') || '{}'); return g[tipo] && g[tipo] !== 'transparent' ? g[tipo] : null; } catch (e) { return null; }
  };
  const mismoColor = (a, b) => {
    const norm = (c) => { const d = document.createElement('div'); d.style.color = c; document.body.appendChild(d); const v = getComputedStyle(d).color; d.remove(); return v; };
    try { return norm(a) === norm(b); } catch (e) { return false; }
  };
  document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || !e.shiftKey || e.altKey) return;
    const k = (e.key || '').toLowerCase();
    if (k !== 'h' && k !== 'k') return;
    const el = editable(e.target);
    if (!el || el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) return;
    e.preventDefault(); e.stopPropagation();
    const cmd = k === 'h' ? 'hiliteColor' : 'foreColor';
    const color = k === 'h' ? (ultimoColorDoc('mark') || COLOR_RESALTE) : (ultimoColorDoc('text') || COLOR_TEXTO);
    const actual = document.queryCommandValue(k === 'h' ? 'backColor' : 'foreColor');
    // If it already has it, it is removed: transparent for the highlight, the usual color for the text.
    const quitar = actual && mismoColor(actual, color);
    document.execCommand('styleWithCSS', false, true);
    if (k === 'h') document.execCommand('hiliteColor', false, quitar ? 'transparent' : color);
    else document.execCommand('foreColor', false, quitar ? getComputedStyle(el).color : color);
    document.execCommand('styleWithCSS', false, false);
  }, true);

  // The spell checker's suggestions, reordered (for the app.jsx menu).
  window.odiOrdenaSugerencias = function (palabra, deHunspell) {
    const C = window.OdiCorrector, D = dic();
    if (!C || !enEspanol()) return deHunspell;
    const fija = C.siempre(palabra);
    const l = C.sugerencias(palabra, deHunspell, D ? (w) => !D.mal(w) : null);
    return fija && !l.includes(fija) ? [fija, ...l] : l;
  };
})();
