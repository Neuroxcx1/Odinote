// =====================================================
// Oddinote — how much is done (window.OdiProgreso)
//
// What the progress node counts: the checkboxes of ALL the task lists, of the
// whole project or of one board and what it contains, including those inside
// a column. No React or DOM: it is tested from Node
// (scripts/test-progreso.js), which is where you can see whether it counts
// correctly.
//
// Named progreso-logica.js, not progreso.js, on purpose: the build turns
// Progreso.jsx into Progreso.js, and on Windows (case-insensitive) that file
// overwrote this one, so the packaged app had no counter at all and every
// Progress node said there were no tasks (GitHub issue 18).
//
// A task with subtasks is not counted at the same time as its subtasks: it
// would be counted twice (the list marks it done when all those below it
// are). Only the bottom-level ones are counted. And an empty row —the one a
// freshly added list comes with— is not a task.
// =====================================================
(function () {
  // The canvases reachable from one: itself and those of its boards, at any
  // level (same as collectProjectCanvases in drive.js).
  function lienzosDesde(lienzos, raiz) {
    const vistos = {};
    const visita = (id) => {
      const c = lienzos && lienzos[id];
      if (!c || vistos[id]) return;
      vistos[id] = c;
      (c.items || []).forEach(it => {
        if (it.canvasId) visita(it.canvasId);
        (it.children || []).forEach(h => { if (h.canvasId) visita(h.canvasId); });
      });
    };
    visita(raiz);
    return vistos;
  }

  const sinTexto = (t) => {
    if (!t) return true;
    if (typeof t === 'string') return !t.replace(/<[^>]*>/g, '').trim();
    return Object.values(t).every(v => sinTexto(v));
  };

  // The tasks of a list: { hechas, total }.
  function cuentaLista(filas) {
    const lista = Array.isArray(filas) ? filas : [];
    let hechas = 0, total = 0;
    lista.forEach((f, i) => {
      const siguiente = lista[i + 1];
      const tieneHijas = siguiente && (siguiente.indent || 0) > (f.indent || 0);
      if (tieneHijas || sinTexto(f.text)) return;
      total++;
      if (f.done) hechas++;
    });
    return { hechas, total };
  }

  // All of those in the canvases reachable from `raiz`.
  function cuenta(lienzos, raiz) {
    let hechas = 0, total = 0, listas = 0;
    const suma = (it) => {
      if (it && it.type === 'todo') {
        const c = cuentaLista(it.items);
        hechas += c.hechas; total += c.total;
        if (c.total) listas++;
      }
    };
    Object.values(lienzosDesde(lienzos, raiz)).forEach(c => {
      (c.items || []).forEach(it => {
        suma(it);
        (it.children || []).forEach(suma);
      });
    });
    return { hechas, total, listas, porcentaje: total ? Math.round(hechas / total * 100) : 0 };
  }

  const OdiProgreso = { lienzosDesde, cuentaLista, cuenta };
  if (typeof window !== 'undefined') window.OdiProgreso = OdiProgreso;
  if (typeof module !== 'undefined' && module.exports) module.exports = OdiProgreso;
})();
