// The grammar rules.  node scripts/test-gramatica.js
//
// Every typical error has to be caught, and a correctly written sentence must
// not be underlined: that is what would annoy the most.
const path = require('path');
const G = require(path.join(__dirname, '..', 'src', 'gramatica.js'));

let fallos = 0;
const check = (nombre, ok, extra) => {
  console.log(`${ok ? 'OK   ' : 'FALLA'} ${nombre}${extra ? ' — ' + extra : ''}`);
  if (!ok) fallos++;
};
const aplica = (t) => {
  let s = t;
  for (const r of G.revisa(t).reverse()) s = s.slice(0, r.desde) + r.cambio + s.slice(r.hasta);
  return s;
};

const MAL = [
  ['Espero que haiga tiempo', 'Espero que haya tiempo'],
  ['Ya lo he echo todo', 'Ya lo he hecho todo'],
  ['Espero que lo haya echo bien', 'Espero que lo haya hecho bien'],
  ['haber si vienes mañana', 'a ver si vienes mañana'],
  ['debe a ver llegado', 'debe haber llegado'],
  ['está por hay', 'está por ahí'],
  ['ahí que hacerlo hoy', 'hay que hacerlo hoy'],
  ['que te valla bien', 'que te vaya bien'],
  ['¿Porque no vino?', '¿Por qué no vino?'],
  ['¿por que lo hiciste?', '¿Por qué lo hiciste?'],
  ['¿Tú fuistes al cine?', '¿Tú fuiste al cine?'],
  ['no vino nadien', 'no vino nadie'],
  ['quiero mucho mas', 'quiero mucho más'],
  ['más o menos y mas o menos', 'más o menos y más o menos'],
  ['la casa de el vecino', 'la casa del vecino'],
  ['vamos a el parque', 'vamos al parque'],
  ['el el tablero', 'el tablero'],
  ['hola , qué tal ?', 'hola, qué tal?'],
  ['Haiga paz', 'Haya paz'],
];
for (const [t, bien] of MAL) check(`«${t}»`, aplica(t) === bien, aplica(t));

const BIEN = [
  'Espero que haya tiempo',
  'Ya lo he hecho todo, te echo de menos',
  'a ver si vienes mañana',
  'vamos a ver la película',
  'de ahí que no viniera',
  'hay que hacerlo hoy',
  'una valla alta',
  'Lo hice porque quise',
  'el motivo por que lo dejó',
  'tú vistes muy bien',
  'tú asistes a clase',
  'mas no lo consiguió',
  'el regalo de él',
  'se lo di a él',
  'que que no, no no',
  'El Salvador es bonito',
  'iPhone, iPad.',
];
for (const t of BIEN) {
  const r = G.revisa(t);
  check(`bien escrita, sin subrayar: «${t}»`, r.length === 0, JSON.stringify(r));
}

console.log(fallos ? `\n${fallos} FALLAN` : '\nTodo bien');
process.exit(fallos ? 1 : 0);
