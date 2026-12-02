// =====================================================
// Oddinote — errores de gramática típicos en español (subrayado azul).
//
//   OdiGramatica.revisa(texto) → [{ desde, hasta, cambio, motivo }]
//
// Pedido el 2/12: la gramática en azul. No hay librería que lo haga en
// español sin mandar el texto a un servidor (LanguageTool lo manda, y su API
// gratis pide que no se use de forma automática), así que van reglas
// propias, sin internet, de los errores que más se ven. Cada regla es
// estrecha a propósito: es peor subrayar algo bien escrito que dejar pasar un
// error. Solo español.
// =====================================================
(function () {
  const L = 'a-zA-ZñÑáéíóúÁÉÍÓÚüÜ';
  const B = `(?<![${L}])`, F = `(?![${L}])`;   // bordes de palabra que entienden tildes y eñes

  // [expresión, cambio (texto o función), motivo, banderas]. Con «i» no
  // importan las mayúsculas; «de el» y «a el» no la llevan (El Salvador).
  const REGLAS = [
    [`${B}haiga(n|s|mos)?${F}`, (m, t) => 'haya' + (t || ''), 'Se escribe «haya»', 'i'],
    [`${B}(he|has|ha|hemos|habéis|han|había|habías|habíamos|habían|haber|habría|habrías|habrían|hubiera|hubieras|hubieran|hubiese|haya|hayas|hayamos|hayan) echo${F}`, (m, v) => v + ' hecho', '«Hecho», de hacer, va con h', 'i'],
    [`${B}haber si${F}`, () => 'a ver si', 'Es «a ver si»', 'i'],
    [`${B}a ver (\\S+?(?:ado|ido|ada|ida|ados|idos))${F}`, (m, p) => 'haber ' + p, 'Con un participio es «haber»'],
    [`${B}por hay${F}`, () => 'por ahí', 'El lugar es «ahí»', 'i'],
    [`(?<!de )${B}ahí que${F}`, () => 'hay que', 'La obligación es «hay que»', 'i'],
    [`${B}(que (?:te|le|les|nos|me|os)) valla${F}`, (m, a) => a + ' vaya', 'Del verbo ir es «vaya»'],
    [`¿\\s*porque${F}`, () => '¿Por qué', 'En una pregunta es «por qué»', 'i'],
    [`¿\\s*por que${F}`, () => '¿Por qué', 'En una pregunta es «por qué»', 'i'],
    [`${B}(fuistes|dijistes|hicistes|tuvistes|estuvistes|pudistes|quisistes|vinistes|trajistes|supistes|pusistes|dejastes|llegastes|hablastes|pensastes|mandastes|comprastes|jugastes|empezastes|terminastes|olvidastes|pasastes|tomastes|encontrastes|escribistes|comistes|salistes|abristes|perdistes|aprendistes)${F}`, (m, v) => v.slice(0, -1), 'Sin la «s» final', 'i'],
    [`${B}nadien${F}`, () => 'nadie', 'Se escribe «nadie»', 'i'],
    [`${B}(mucho|es|un poco|cada vez|lo|algo|nada|poco) mas${F}`, (m, a) => a + ' más', '«Más» (cantidad) lleva tilde'],
    [`${B}mas o menos${F}`, () => 'más o menos', '«Más» (cantidad) lleva tilde'],
    [`${B}de el${F}`, () => 'del', '«De el» se junta en «del»'],
    [`${B}a el${F}`, () => 'al', '«A el» se junta en «al»'],
    [`${B}([${L}]{2,}) \\1${F}`, (m, w) => w, 'Palabra repetida', 'i'],
    [` +([,.;:!?)])`, (m, p) => p, 'Sin espacio antes del signo'],
  ];
  const COMPILADAS = REGLAS.map(([re, cambio, motivo, banderas]) => ({ re: new RegExp(re, 'g' + (banderas || '')), cambio, motivo }));

  // Palabras que se repiten bien a propósito (no son errores).
  const REPETIR_BIEN = new Set(['que', 'no', 'sí', 'si', 'ya', 'muy', 'poco', 'pronto', 'bla', 'je', 'ja', 'jo']);

  function revisa(texto) {
    const t = String(texto || '');
    const out = [];
    for (const { re, cambio, motivo } of COMPILADAS) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(t))) {
        if (motivo === 'Palabra repetida' && REPETIR_BIEN.has(m[1].toLowerCase())) continue;
        let nuevo = typeof cambio === 'function' ? cambio(...m) : cambio;
        // La mayúscula de la primera letra se respeta («Haiga» → «Haya»).
        if (m[0][0] && m[0][0] !== m[0][0].toLowerCase() && nuevo[0] === nuevo[0].toLowerCase()) nuevo = nuevo[0].toUpperCase() + nuevo.slice(1);
        if (nuevo === m[0]) continue;
        const desde = m.index, hasta = m.index + m[0].length;
        if (out.some(o => desde < o.hasta && hasta > o.desde)) continue;   // sin solapes
        out.push({ desde, hasta, cambio: nuevo, motivo });
      }
    }
    return out.sort((a, b) => a.desde - b.desde);
  }

  const API = { revisa };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  if (typeof window !== 'undefined') window.OdiGramatica = API;
})();
