// Two source files must not share a name once compiled, ignoring case.
//   node scripts/test-nombres.js
// The build turns X.jsx into X.js; on Windows a file that only differs in
// case gets overwritten without a word (Progreso.jsx ate progreso.js, so the
// packaged app could not count tasks: GitHub issue 18).
const fs = require('fs');
const path = require('path');
const raiz = path.join(__dirname, '..', 'src');
let fallos = 0;
(function mira(dir) {
  const vistos = {};
  for (const n of fs.readdirSync(dir)) {
    const p = path.join(dir, n);
    if (fs.statSync(p).isDirectory()) { mira(p); continue; }
    if (!/\.jsx?$/.test(n)) continue;
    const clave = n.replace(/\.jsx$/, '.js').toLowerCase();
    if (vistos[clave]) { console.log('  ✗ ' + path.relative(raiz, dir) + ': ' + vistos[clave] + ' and ' + n + ' compile to the same file'); fallos++; }
    vistos[clave] = n;
  }
})(raiz);
if (fallos) { console.log(fallos + ' name clash(es)'); process.exit(1); }
console.log('test-nombres: no name clashes');
