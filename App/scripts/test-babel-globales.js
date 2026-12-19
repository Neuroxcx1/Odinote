// That two .jsx files don't leave the same global variable.  node scripts/test-babel-globales.js
//
// The .jsx files are compiled in the browser, each on its own, and run in the
// SAME global scope. Some ways of writing make Babel add a fixed-name helper
// at the top of the file: «const { a, ...resto } = o» leaves
// «const _excluded = [...]». If two files have it, the second fails to load
// («Identifier '_excluded' has already been declared») and the application
// stays BLANK. Each file compiles fine on its own, so it only shows when
// opening the app. It happened on October 17 with the templates.
const fs = require('fs');
const path = require('path');
const B = require('../lib/babel.min.js');
const Babel = B.transform ? B : global.Babel;

let fallos = 0;
const check = (nombre, ok, extra) => {
  console.log(`${ok ? 'OK   ' : 'FALLA'} ${nombre}${extra ? ' — ' + extra : ''}`);
  if (!ok) fallos++;
};

// It has to compile LIKE the browser: to a <script type="text/babel"> without
// data-plugins, Babel adds these three plugins on its own (it's in
// lib/babel.min.js, where it builds each tag's options). With just
// presets: ['react'] the «...resto» stays as is and the test sees nothing.
const PLUGINS_DEL_NAVEGADOR = ['transform-class-properties', 'transform-object-rest-spread', 'transform-flow-strip-types'];
const compila = (codigo, f) => Babel.transform(codigo, { presets: ['react'], plugins: PLUGINS_DEL_NAVEGADOR, filename: f }).code;

// Only the helpers Babel inserts (they start with an underscore) and that end
// up at the very top of the file: each file's own variables aren't its
// concern. A repeated «function _objectSpread» in two scripts breaks nothing
// (the second overwrites the first, which is identical); what can't be
// declared twice in the global scope is const, let and class.
const ayudas = (codigo) => [...codigo.matchAll(/^(var|let|const|class|function) (_[A-Za-z]\w*)\b/gm)]
  .map(m => ({ nombre: m[2], fija: /^(let|const|class)$/.test(m[1]) }));

// Before looking at the real ones: the test must know how to see the failure.
check('la prueba ve la ayuda de «...resto»',
  ayudas(compila('function f(o){ const { a, ...r } = o; return r; }', 'x.jsx')).some(a => a.nombre === '_excluded' && a.fija));

// The index.html tags say what is loaded and in what order.
const INDEX = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const etiquetas = [...INDEX.matchAll(/<script type="text\/babel"([^>]*)src="\.\/([^"?]+)/g)];
check('index.html carga .jsx con Babel', etiquetas.length > 10, etiquetas.length + ' etiquetas');
check('ninguna etiqueta cambia los plugins de Babel', etiquetas.every(m => !/data-plugins/.test(m[1])));

const deQuien = {};
for (const [, , rel] of etiquetas) {
  const codigo = compila(fs.readFileSync(path.join(__dirname, '..', rel), 'utf8'), path.basename(rel));
  for (const a of ayudas(codigo)) {
    const d = deQuien[a.nombre] = deQuien[a.nombre] || { archivos: new Set(), fija: false };
    d.archivos.add(path.basename(rel));
    d.fija = d.fija || a.fija;
  }
}
const repetidas = Object.entries(deQuien)
  .filter(([, d]) => d.fija && d.archivos.size > 1)
  .map(([n, d]) => [n, [...d.archivos]]);
check('ninguna ayuda de Babel se repite entre archivos', repetidas.length === 0,
  repetidas.map(([n, a]) => `${n} en ${a.join(' y ')}`).join('; '));

console.log(fallos ? `\n${fallos} FALLAN` : '\nTodo bien');
process.exit(fallos ? 1 : 0);
