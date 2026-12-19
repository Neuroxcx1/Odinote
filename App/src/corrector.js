// =====================================================
// Oddinote — the spell checker: order suggestions properly and fix the obvious.
//
//   OdiCorrector.sugerencias(palabra, deHunspell, esCorrecta) → sorted list
//   OdiCorrector.obvia(palabra, deHunspell, esCorrecta)        → correction or null
//
// Requested on 2/12: «I use words like iamgen and it gives me something else».
// Measured in the .exe: Hunspell (Chromium's spell checker) DETECTS correctly
// but orders badly: «lienso» gave liento, pienso, lienzo; «tablro» tableo,
// tablo, tablero; «tanbien» never gave también. Here the list is reordered with
// what people really get wrong when typing in Spanish: letters that sound the
// same (s/z/c, b/v, ll/y, g/j, the h), accents, two letters swapped, «nb» for
// «mb», a neighboring key. And candidates that Hunspell doesn't propose are
// added, checked against its dictionary (`esCorrecta`), which is left untouched.
//
// No React or Electron: `esCorrecta` is supplied by the caller (in the .exe,
// webFrame.isWordMisspelled via preload.js; in tests, a list).
// =====================================================
(function () {
  const VOCALES_TILDE = { a: 'á', e: 'é', i: 'í', o: 'ó', u: 'ú' };
  const SIN_TILDE = { 'á': 'a', 'é': 'e', 'í': 'i', 'ó': 'o', 'ú': 'u', 'ü': 'u' };
  const quita = (c) => SIN_TILDE[c] || c;

  // Pairs that sound the same or nearly so (cheap to swap).
  const SUENA = [['s', 'z'], ['s', 'c'], ['z', 'c'], ['b', 'v'], ['y', 'i'], ['g', 'j'], ['k', 'c'], ['x', 's'], ['m', 'n'], ['r', 'rr']];
  const suenaIgual = (a, b) => SUENA.some(([x, y]) => (a === x && b === y) || (a === y && b === x));

  // Neighboring keys on a Spanish keyboard (QWERTY).
  const FILAS = ['qwertyuiop', 'asdfghjklñ', 'zxcvbnm'];
  const POS = {};
  FILAS.forEach((f, r) => [...f].forEach((c, i) => { POS[c] = [r, i + r * 0.5]; }));
  const vecinas = (a, b) => {
    const p = POS[a], q = POS[b];
    return !!p && !!q && Math.abs(p[0] - q[0]) <= 1 && Math.abs(p[1] - q[1]) <= 1.01;
  };

  // What it costs to swap one letter for another.
  function costeCambio(a, b) {
    if (a === b) return 0;
    if (quita(a) === quita(b)) return 0.15;          // only the accent
    if (suenaIgual(quita(a), quita(b))) return 0.35;
    if (vecinas(quita(a), quita(b))) return 0.6;
    return 1;
  }
  const costeLetraSuelta = (c) => (c === 'h' ? 0.3 : 'aeiou'.includes(quita(c)) ? 0.7 : 0.85);

  // Edit distance with weights (Damerau: two letters swapped count for little,
  // which is «iamgen»).
  function distancia(a, b) {
    const n = a.length, m = b.length;
    const d = [];
    for (let i = 0; i <= n; i++) { d[i] = [i === 0 ? 0 : d[i - 1][0] + costeLetraSuelta(a[i - 1])]; }
    for (let j = 1; j <= m; j++) d[0][j] = d[0][j - 1] + costeLetraSuelta(b[j - 1]);
    for (let i = 1; i <= n; i++) {
      for (let j = 1; j <= m; j++) {
        let v = Math.min(
          d[i - 1][j] + costeLetraSuelta(a[i - 1]),
          d[i][j - 1] + costeLetraSuelta(b[j - 1]),
          d[i - 1][j - 1] + costeCambio(a[i - 1], b[j - 1]),
        );
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, d[i - 2][j - 2] + 0.4);
        // «ll» ↔ «y» and «qu» ↔ «c/k»: two letters for one that sound the same.
        if (i > 1 && j > 0 && a.slice(i - 2, i) === 'll' && b[j - 1] === 'y') v = Math.min(v, d[i - 2][j - 1] + 0.35);
        if (j > 1 && i > 0 && b.slice(j - 2, j) === 'll' && a[i - 1] === 'y') v = Math.min(v, d[i - 1][j - 2] + 0.35);
        d[i][j] = v;
      }
    }
    return d[n][m];
  }

  // Very common words: when similarity is equal, they win. A short hand-written
  // list (a frequency dictionary of half a megabyte isn't needed).
  const FRECUENTES = new Set(('que de no a la el es y en lo un por qué me una te los se con para mi está si bien pero yo eso las sí su tu aquí del al como le todo esto ya muy hay ahora algo así nada cuando él este más bueno puede tengo sólo solo también donde hacer favor gracias ser estoy esta tiene vamos hasta ella fue porque quiero era desde nos tienes sin años mismo tiempo voy otra poco vez dónde siempre ese verdad casa entonces hola hoy día mejor nunca mucho vida hace luego después antes estás dos quién ahí estaba tal sobre todos sabe había ver tan creo cosa necesito escribir imagen imágenes tablero tableros lienzo nodo nodos proyecto proyectos nota notas idea ideas trabajo juego juegos personaje personajes nivel niveles diseño mundo historia escena color texto archivo archivos carpeta carpetas página páginas lista tarea tareas también además mientras través entre hacia contra según durante mediante sino aunque pues cada otro otros primera primero último menos parte forma manera ejemplo general nuevo nueva grande pequeño necesario posible importante problema problemas pregunta respuesta momento lugar persona gente mundo cosas veces hecho haber hacia allí allá acá arriba abajo dentro fuera cerca lejos encima debajo delante detrás haya hayan sea sean fueron estaban tenía tenían podría debería').split(' '));

  // Candidates that Hunspell doesn't always give: accents, sounds, «nb»→«mb»,
  // two letters swapped and the h. Few (hundreds) and checked against the
  // dictionary by the caller.
  function candidatos(p) {
    const out = new Set();
    const add = (s) => { if (s && s !== p) out.add(s); };
    for (let i = 0; i < p.length; i++) {
      const c = p[i];
      if (VOCALES_TILDE[c]) add(p.slice(0, i) + VOCALES_TILDE[c] + p.slice(i + 1));
      for (const [x, y] of SUENA) {
        if (p.startsWith(x, i)) add(p.slice(0, i) + y + p.slice(i + x.length));
        if (p.startsWith(y, i)) add(p.slice(0, i) + x + p.slice(i + y.length));
      }
      if (i < p.length - 1) add(p.slice(0, i) + p[i + 1] + p[i] + p.slice(i + 2));
      add(p.slice(0, i) + p.slice(i + 1));                         // one extra letter
      for (const v of 'aeiouhlrnst') add(p.slice(0, i) + v + p.slice(i));   // one missing
    }
    for (const v of 'aeiouhlrnst') add(p + v);
    add(p.replace(/n([bp])/g, 'm$1'));
    if (p.startsWith('h')) add(p.slice(1)); else add('h' + p);
    add(p.replace(/ll/g, 'y')); add(p.replace(/y/g, 'll'));
    // With an accent on top of another fix: «tanbien» → «tambien» → «también».
    const base = [...out];
    for (const s of base) {
      for (let i = 0; i < s.length; i++) if (VOCALES_TILDE[s[i]]) add(s.slice(0, i) + VOCALES_TILDE[s[i]] + s.slice(i + 1));
    }
    return [...out];
  }

  // Words so typically run together or misspelled that they are always corrected.
  const SIEMPRE = {
    osea: 'o sea', aveces: 'a veces', enserio: 'en serio', talvez: 'tal vez', apesar: 'a pesar',
    almenos: 'al menos', porfavor: 'por favor', haiga: 'haya', haigan: 'hayan', nadien: 'nadie',
    aserca: 'acerca', atravez: 'a través', atravéz: 'a través', ahun: 'aún', alrrededor: 'alrededor',
    nesecito: 'necesito', nesesito: 'necesito', tambien: 'también', despues: 'después', ademas: 'además',
  };

  // Keeps the capitalization as typed (Iamgen → Imagen, IAMGEN → IMAGEN).
  function comoLaEscribio(original, nueva) {
    if (original.length > 1 && original === original.toUpperCase()) return nueva.toUpperCase();
    if (original[0] && original[0] === original[0].toUpperCase() && original[0] !== original[0].toLowerCase()) return nueva[0].toUpperCase() + nueva.slice(1);
    return nueva;
  }

  function puntua(p, c, posHunspell) {
    let s = distancia(p, c.toLowerCase());
    if (/[\s-]/.test(c)) s += 0.9;                       // «tan bien», «tan-bien»
    if (FRECUENTES.has(c.toLowerCase())) s -= 0.3;
    if (posHunspell >= 0) s += posHunspell * 0.03;       // its order, only to break ties
    return s;
  }

  function lista(palabra, deHunspell, esCorrecta) {
    const p = String(palabra || '').toLowerCase();
    if (!p) return [];
    const vistos = new Map();
    (deHunspell || []).forEach((c, i) => { if (c) vistos.set(c.toLowerCase(), { c: c.toLowerCase(), pos: i }); });
    if (SIEMPRE[p]) vistos.set(SIEMPRE[p], { c: SIEMPRE[p], pos: -1, siempre: true });
    if (typeof esCorrecta === 'function' && p.length <= 24) {
      for (const c of candidatos(p)) {
        if (vistos.has(c)) continue;
        try { if (esCorrecta(c)) vistos.set(c, { c, pos: -1 }); } catch (e) {}
      }
    }
    return [...vistos.values()]
      .map(v => ({ c: v.c, s: v.siempre ? -1 : puntua(p, v.c, v.pos) }))
      .sort((a, b) => a.s - b.s);
  }

  function sugerencias(palabra, deHunspell, esCorrecta, tope) {
    return lista(palabra, deHunspell, esCorrecta).slice(0, tope || 6).map(x => comoLaEscribio(palabra, x.c));
  }

  // Only corrects itself when it is very clear: very similar and with no rival
  // nearby. If in doubt, it stays underlined and the user chooses.
  function obvia(palabra, deHunspell, esCorrecta) {
    const p = String(palabra || '');
    if (p.length < 3 || /\d/.test(p)) return null;
    // A word with capitals inside (iPhone, OdiNote) is a name.
    if (/[a-zñáéíóú][A-ZÑÁÉÍÓÚ]/.test(p)) return null;
    const l = lista(p, deHunspell, esCorrecta);
    if (!l.length) return null;
    const [a, b] = l;
    if (a.s === -1) return comoLaEscribio(p, a.c);
    // Only truly small mistakes (letters swapped, accents, letters that sound
    // the same): a missing letter («cas» → casa, caso…) almost always has
    // rivals and is left for the user to choose.
    const claro = distancia(p.toLowerCase(), a.c) <= 0.55 && (!b || b.s - a.s >= 0.35);
    return claro ? comoLaEscribio(p, a.c) : null;
  }

  // Those corrected even if the dictionary accepts them («haiga» is fine as far as
  // Hunspell is concerned).
  const siempre = (p) => {
    const v = SIEMPRE[String(p || '').toLowerCase()];
    return v ? comoLaEscribio(p, v) : null;
  };

  const API = { sugerencias, obvia, siempre, distancia, candidatos, lista };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  if (typeof window !== 'undefined') window.OdiCorrector = API;
})();
