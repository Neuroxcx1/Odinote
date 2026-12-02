// =====================================================
// Oddinote — lo que hace el corrector mientras se escribe.
//
//  · Autocorrige lo obvio al terminar la palabra (espacio o signo): solo si
//    src/corrector.js lo da por claro. Retroceso justo después lo deshace,
//    como en el teléfono. Ajustes → «Corregir solas las palabras obvias»
//    (localStorage odinote.autocorrige).
//  · Subraya en azul los errores de gramática (src/gramatica.js) en el texto
//    que se está editando, con la API de resaltados de Chromium: NO toca el
//    HTML de la nota (nada de <span> que se guardaría). Ajustes → «Marcar la
//    gramática en azul» (odinote.gramatica_azul). El clic derecho encima
//    ofrece el cambio (app.jsx, menú del corrector).
//
// Solo en el escritorio (window.odiDiccionario lo pone preload.js) y solo con
// la aplicación en español: las reglas son de español.
// =====================================================
(function () {
  const dic = () => window.odiDiccionario;
  const ajuste = (k) => { try { return localStorage.getItem(k) !== '0'; } catch (e) { return true; } };
  window.odiAutocorrige = () => ajuste('odinote.autocorrige');
  window.odiGramaticaAzul = () => ajuste('odinote.gramatica_azul');
  const enEspanol = () => /^es/.test(document.documentElement.lang || '');
  const LETRA = /[A-Za-zñÑáéíóúÁÉÍÓÚüÜ]/;
  const SEPARA = /^[\s .,;:!?)]$/;

  // Dónde se corrige: lo que se puede escribir y no ha apagado el corrector
  // (el bloque de código lleva spellCheck={false}).
  function editable(el) {
    if (!el || el.spellcheck === false) return null;
    if (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && /^(text|search)$/i.test(el.type || 'text'))) return el;
    const ce = el.closest && el.closest('[contenteditable="true"], [contenteditable=""]');
    if (!ce || ce.spellcheck === false || ce.closest('[spellcheck="false"]')) return null;
    return ce;
  }

  // ¿Qué palabra corregir sola? null si ninguna.
  function decide(palabra) {
    const C = window.OdiCorrector, D = dic();
    if (!C || !D) return null;
    const fija = C.siempre(palabra);
    if (fija) return fija;
    if (!D.mal(palabra)) return null;
    return C.obvia(palabra, D.sugiere(palabra), (w) => !D.mal(w));
  }

  let ultimo = null;   // la última corrección, por si se deshace con retroceso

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
    // insertText deja el cambio en el deshacer del campo y avisa a React.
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
    // Una palabra partida entre dos trozos (la mitad en negrita) no se toca.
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
    } catch (err) { /* el corrector nunca debe romper la escritura */ }
  }, true);

  // Retroceso justo después de una corrección: vuelve lo que se escribió.
  document.addEventListener('keydown', (e) => {
    // Cualquier otra tecla (que no sea solo un modificador) cierra la ventana
    // para deshacer: después de seguir escribiendo, retroceso borra sin más.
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
  // Cualquier otra tecla o clic hace que la corrección ya no se deshaga así.
  document.addEventListener('mousedown', () => { ultimo = null; }, true);

  // ── Gramática en azul ──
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
    // Al salir del editor se quitan (salvo que se vaya al menú del corrector).
    setTimeout(() => {
      const a = document.activeElement;
      if (a && a.closest && a.closest('.custom-context-menu')) return;
      if (!editable(a)) limpiaMarcas();
    }, 0);
  }, true);

  // Dónde se hizo el último clic derecho (el menú se abre con lo que diga el
  // proceso principal, pero las coordenadas buenas son estas, ya con el zoom).
  let ultimoMenu = null;
  document.addEventListener('contextmenu', (e) => { ultimoMenu = { x: e.clientX, y: e.clientY }; }, true);

  // ¿Hay un error de gramática donde se hizo clic derecho?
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
  // ── Atajos de formato (discusión 14 de GitHub) ──
  // Ctrl+Mayús+H resalta y Ctrl+Mayús+K pone color al texto elegido, con el
  // último color usado en el editor de documentos (odinote.doc_colors) o, si
  // no hay, amarillo y rojo. Otra vez el mismo atajo sobre lo ya marcado lo
  // quita. Ctrl+Mayús+C no: en Chromium abre las herramientas de desarrollo.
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
    // Si ya lo tiene, se quita: transparente el resalte, el color de siempre el texto.
    const quitar = actual && mismoColor(actual, color);
    document.execCommand('styleWithCSS', false, true);
    if (k === 'h') document.execCommand('hiliteColor', false, quitar ? 'transparent' : color);
    else document.execCommand('foreColor', false, quitar ? getComputedStyle(el).color : color);
    document.execCommand('styleWithCSS', false, false);
  }, true);

  // Las sugerencias del corrector, reordenadas (para el menú de app.jsx).
  window.odiOrdenaSugerencias = function (palabra, deHunspell) {
    const C = window.OdiCorrector, D = dic();
    if (!C || !enEspanol()) return deHunspell;
    const fija = C.siempre(palabra);
    const l = C.sugerencias(palabra, deHunspell, D ? (w) => !D.mal(w) : null);
    return fija && !l.includes(fija) ? [fija, ...l] : l;
  };
})();
