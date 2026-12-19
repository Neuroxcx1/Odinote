// The spell checker.  node scripts/test-corrector.js
//
// The Hunspell suggestions used here are the ones the .exe really gave on
// 2/12 (prueba-corrector.mjs). The fake dictionary only has the words needed
// for each case.
const path = require('path');
const C = require(path.join(__dirname, '..', 'src', 'corrector.js'));

let fallos = 0;
const check = (nombre, ok, extra) => {
  console.log(`${ok ? 'OK   ' : 'FALLA'} ${nombre}${extra ? ' — ' + extra : ''}`);
  if (!ok) fallos++;
};
const DIC = new Set(['imagen', 'imágenes', 'imagines', 'liento', 'pienso', 'lienzo', 'tableo', 'tablo', 'tablero', 'también', 'tan', 'bien',
  'ambientan', 'porque', 'porte', 'escribir', 'recibir', 'necesito', 'casa', 'cosa', 'caso', 'saco', 'cara']);
const es = (w) => DIC.has(w);

const casos = [
  ['iamgen', ['imagen'], 'imagen'],
  ['lienso', ['liento', 'pienso', 'lienzo', 'soliendo', 'soliesen'], 'lienzo'],
  ['tablro', ['tableo', 'tablo', 'tablero'], 'tablero'],
  ['tanbien', ['tan bien', 'tan-bien', 'ambientan', 'ambienta', 'enrabietan'], 'también'],
  ['porqe', ['porque', 'porte'], 'porque'],
  ['ecribir', ['escribir', 'recibir'], 'escribir'],
  ['imagenes', ['imágenes', 'imagines', 'imagen es', 'imagen-es'], 'imágenes'],
];
for (const [p, h, esperada] of casos) {
  const l = C.sugerencias(p, h, es);
  check(`«${p}»: la primera sugerencia es «${esperada}»`, l[0] === esperada, l.join(', '));
}

// ── What is corrected on its own and what isn't ──
check('«iamgen» se corrige sola', C.obvia('iamgen', ['imagen'], es) === 'imagen');
check('«tanbien» se corrige sola a «también»', C.obvia('tanbien', ['tan bien', 'tan-bien', 'ambientan'], es) === 'también', String(C.obvia('tanbien', ['tan bien'], es)));
check('«osea» → «o sea» siempre', C.obvia('osea', [], es) === 'o sea');
check('«haiga» → «haya» siempre', C.obvia('haiga', [], es) === 'haya');
check('«cas» con varias opciones parecidas NO se corrige sola', C.obvia('cas', ['casa', 'cosa', 'caso'], es) === null, String(C.obvia('cas', ['casa', 'cosa', 'caso'], es)));
check('un nombre con mayúsculas por dentro no se toca', C.obvia('OdiNote', ['oddinote'], es) === null);
check('palabras de dos letras no se tocan', C.obvia('xq', ['que'], es) === null);
check('mantiene la mayúscula inicial', C.obvia('Iamgen', ['imagen'], es) === 'Imagen');
check('y todo en mayúsculas', C.obvia('IAMGEN', ['imagen'], es) === 'IMAGEN');

// ── The distance ──
check('dos letras cambiadas cuestan menos que una distinta', C.distancia('iamgen', 'imagen') < C.distancia('iamgen', 'iamxen'));
check('solo la tilde cuesta muy poco', C.distancia('arbol', 'árbol') < 0.3);
check('s por z cuesta menos que s por t', C.distancia('lienso', 'lienzo') < C.distancia('lienso', 'liento'));

console.log(fallos ? `\n${fallos} FALLAN` : '\nTodo bien');
process.exit(fallos ? 1 : 0);
