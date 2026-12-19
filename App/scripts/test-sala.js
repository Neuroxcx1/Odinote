// =====================================================
// Odinote — tests for src/realtime.js (the live rooms).
//
//   node scripts/test-sala.js
//
// Two questions, and both come from breakdowns that were really seen:
//
//   1. Can a reader sneak in changes? The answer has to be no even if their
//      copy of the program is tampered with, because the decision is made on
//      the host's machine and not on theirs.
//
//   2. Is the right paper handled when someone tries twice? Answering the old
//      offer left the other side waiting forever, and that showed on screen as
//      "the other person didn't respond in time".
//
// The whole handshake needs two browsers and doesn't fit here, so what is
// tested are the two pieces where the failure was, exactly as the program uses them.
// =====================================================

const path = require('path');
const R = require(path.join(__dirname, '..', 'src', 'realtime.js'));

let fallos = 0;
const check = (nombre, ok, extra) => {
  console.log(`${ok ? 'OK   ' : 'FALLA'} ${nombre}${extra ? ' — ' + extra : ''}`);
  if (!ok) fallos++;
};

// ── Who can touch the canvas ──
{
  check('un editor edita', R.puedeEditar({ uid: 'a', rol: 'editor' }) === true);
  check('un lector no edita', R.puedeEditar({ uid: 'b', rol: 'lector' }) === false);
  check('el anfitrión edita siempre, le pongas el papel que le pongas',
    R.puedeEditar({ uid: 'c', rol: 'lector', anfitrion: true }) === true);
  check('sin papel escrito se asume editor (es como entraba todo el mundo antes)',
    R.puedeEditar({ uid: 'd' }) === true);
  // Someone who is no longer on the list is someone who has just been kicked
  // out: their last messages may arrive when the door is already closed on them.
  check('quien no está en la sala no edita', R.puedeEditar(null) === false);
  check('quien no está en la sala no edita (sin ficha)', R.puedeEditar(undefined) === false);
}

// ── The order of the handshake's papers ──
{
  const papeles = [
    { id: 'c2', tipo: 'candidato', de: 'movil', creadaEn: 300 },
    { id: 'o1', tipo: 'oferta', de: 'movil', creadaEn: 100 },
    { id: 'c1', tipo: 'candidato', de: 'movil', creadaEn: 200 },
  ];
  const orden = R.ordenaYFiltra(papeles).map(p => p.id);
  check('se atienden en el orden en que se escribieron, no como los dé Firestore',
    orden.join(',') === 'o1,c1,c2', orden.join(','));
}

{
  // The case that broke mobile: it tries to get in, it doesn't work, and it
  // tries again without closing anything. BOTH offers remain in the room.
  const papeles = [
    { id: 'vieja', tipo: 'oferta', de: 'movil', creadaEn: 1000 },
    { id: 'nueva', tipo: 'oferta', de: 'movil', creadaEn: 2000 },
  ];
  const salida = R.ordenaYFiltra(papeles);
  const vieja = salida.find(p => p.id === 'vieja');
  const nueva = salida.find(p => p.id === 'nueva');
  check('de dos intentos de la misma persona solo vale el último',
    vieja.rancia === true && nueva.rancia === false);
}

{
  // And don't confuse two different people: one retrying can't knock down the
  // other's good offer.
  const papeles = [
    { id: 'movil-1', tipo: 'oferta', de: 'movil', creadaEn: 1000 },
    { id: 'portatil', tipo: 'oferta', de: 'portatil', creadaEn: 1500 },
    { id: 'movil-2', tipo: 'oferta', de: 'movil', creadaEn: 2000 },
  ];
  const salida = R.ordenaYFiltra(papeles);
  const rancias = salida.filter(p => p.rancia).map(p => p.id);
  check('la oferta de otra persona no se descarta por el camino',
    rancias.length === 1 && rancias[0] === 'movil-1', rancias.join(',') || 'ninguna');
}

{
  // Answers and candidates are never filtered: all are needed, and the surplus
  // ones are already discarded by the attempt's tag.
  const papeles = [
    { id: 'r1', tipo: 'respuesta', de: 'anfitrion', creadaEn: 10 },
    { id: 'r2', tipo: 'respuesta', de: 'anfitrion', creadaEn: 20 },
    { id: 'k1', tipo: 'candidato', de: 'anfitrion', creadaEn: 30 },
  ];
  check('respuestas y candidatos pasan todos',
    R.ordenaYFiltra(papeles).every(p => !p.rancia));
}

{
  check('sin papeles no revienta', R.ordenaYFiltra([]).length === 0 && R.ordenaYFiltra(null).length === 0);
  // A paper without a date (written by an old version) can't sneak in at the
  // front and disorder the rest.
  const orden = R.ordenaYFiltra([
    { id: 'b', tipo: 'candidato', de: 'x', creadaEn: 5 },
    { id: 'a', tipo: 'candidato', de: 'x' },
  ]).map(p => p.id);
  check('un papel sin fecha va el primero y no estorba', orden.join(',') === 'a,b', orden.join(','));
}

// ── Splitting and reassembling large messages ──
//
// This is what makes a pasted image reach the other side. Before, it was sent
// whole in one go, the channel rejected it for size, and the error got lost in
// an empty catch: everyone saw their own images and nobody saw anyone else's.
{
  const junta = (trozos) => {
    const montones = new Map();
    let entero = null;
    trozos.forEach(t => { const r = R.juntaTrozos(montones, t); if (r) entero = r; });
    return { entero, sobra: montones.size };
  };

  // An "image": the same kind of long string a data:base64 produces.
  const imagen = JSON.stringify({ t: 'ops', ops: [{ o: 'nodo+', nodo: {
    id: 'n1', type: 'image', src: 'data:image/png;base64,' + 'QUJD'.repeat(200000),
  } }] });
  const trozos = R.parteEnTrozos(imagen, 16 * 1024, 'x1');

  check('una imagen se parte en muchos trozos', trozos.length > 40, trozos.length + ' trozos');
  check('ningún trozo pasa del tamaño pedido', trozos.every(t => t.d.length <= 16 * 1024));
  check('todos los trozos dicen cuántos son y cuál es',
    trozos.every((t, i) => t.i === i && t.n === trozos.length && t.id === 'x1'));

  const r1 = junta(trozos);
  check('recomponiéndolos sale exactamente lo que entró', r1.entero === imagen);
  check('y no queda basura guardada al terminar', r1.sobra === 0);

  // The channel is ordered, but a repeated chunk (a retry) can't count twice or
  // leave the pile half done forever.
  const conRepetido = [trozos[0], trozos[0]].concat(trozos.slice(1));
  check('un trozo repetido no rompe el montaje', junta(conRepetido).entero === imagen);
}

{
  // Two messages at once: their chunks can arrive interleaved and each pile
  // has to be assembled on its own.
  const a = 'aaaa'.repeat(3000);
  const b = 'bbbb'.repeat(3000);
  const ta = R.parteEnTrozos(a, 1000, 'A');
  const tb = R.parteEnTrozos(b, 1000, 'B');
  const mezclados = [];
  for (let i = 0; i < Math.max(ta.length, tb.length); i++) {
    if (ta[i]) mezclados.push(ta[i]);
    if (tb[i]) mezclados.push(tb[i]);
  }
  const montones = new Map();
  const salidas = [];
  mezclados.forEach(t => { const r = R.juntaTrozos(montones, t); if (r) salidas.push(r); });
  check('dos mensajes intercalados se recomponen los dos, sin mezclarse',
    salidas.length === 2 && salidas.indexOf(a) >= 0 && salidas.indexOf(b) >= 0);
  check('y tampoco queda nada colgando', montones.size === 0);
}

{
  // A message that fits easily is still a single chunk, and an empty one can't
  // produce zero chunks (the other side would be left waiting).
  check('lo pequeño va en un solo trozo', R.parteEnTrozos('hola', 16000, 'z').length === 1);
  check('lo vacío también va en un trozo', R.parteEnTrozos('', 16000, 'z').length === 1);
  const montones = new Map();
  check('y se recompone igual', R.juntaTrozos(montones, R.parteEnTrozos('hola', 16000, 'z')[0]) === 'hola');
  check('basura por trozo no revienta',
    R.juntaTrozos(new Map(), null) === null &&
    R.juntaTrozos(new Map(), { t: 'ops' }) === null &&
    R.juntaTrozos(new Map(), { t: 'trozo', id: 'q', i: 5, n: 2, d: 'x' }) === null);
}

// ── The papers that are handed out ──
{
  check('solo hay dos papeles, editor y lector',
    Array.isArray(R.ROLES) && R.ROLES.length === 2 &&
    R.ROLES.indexOf('editor') >= 0 && R.ROLES.indexOf('lector') >= 0);
}

console.log(fallos === 0 ? '\nTodo correcto.' : `\n${fallos} prueba(s) fallidas.`);
process.exit(fallos === 0 ? 0 : 1);
