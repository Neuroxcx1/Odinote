// =====================================================
// Oddinote — the cache marker and the version, set by the build itself
//
//   node scripts/marca-build.js            bumps the build number (build:pre
//                                          and build:exe do it on their own)
//   node scripts/marca-build.js --mira     only reports the state
//
// Before, every build required manually bumping ?v=NNN in the 37 tags of
// index.html and window.ODINOTE_BUILD in app.jsx. Forgetting it gave no
// error: the cached version was served and it looked like the change hadn't
// been made, and time was lost chasing bugs that didn't exist.
//
// And the version was written twice (package.json and CURRENT_VERSION in
// app.jsx); when they didn't match, the update bell stayed lit forever. Now
// the version lives ONLY in package.json: this script copies it to
// ODINOTE_BUILD ("1.2.0-212") and app.jsx reads it from there.
//
// The files are CRLF: only pieces inside a line are changed, so line
// endings are left alone.
// =====================================================

const fs = require('fs');
const path = require('path');

const APP = path.join(__dirname, '..');
const RUTA_INDEX = path.join(APP, 'index.html');
const RUTA_APP = path.join(APP, 'src', 'app.jsx');
const RUTA_PKG = path.join(APP, 'package.json');

const RE_BUILD = /window\.ODINOTE_BUILD = '([^']*)';/;
const RE_V = /\?v=(\d+)\b/g;

// How everything stands right now. Writes nothing.
function lee() {
  const index = fs.readFileSync(RUTA_INDEX, 'utf8');
  const app = fs.readFileSync(RUTA_APP, 'utf8');
  const pkg = JSON.parse(fs.readFileSync(RUTA_PKG, 'utf8'));
  const m = RE_BUILD.exec(app);
  const marca = m ? m[1] : null;
  const partes = marca ? /^(.*)-(\d+)$/.exec(marca) : null;
  const vs = [...index.matchAll(RE_V)].map(x => Number(x[1]));
  return {
    version: pkg.version,
    marca,
    versionDeLaMarca: partes ? partes[1] : null,
    numero: partes ? Number(partes[2]) : null,
    vs,
    index, app,
  };
}

// What doesn't add up, in words. Empty if everything is fine.
function problemas(e) {
  const p = [];
  if (!e.marca) p.push('app.jsx no tiene window.ODINOTE_BUILD');
  if (e.marca && e.numero == null) p.push(`ODINOTE_BUILD no acaba en un número: "${e.marca}"`);
  if (e.versionDeLaMarca && e.versionDeLaMarca !== e.version) {
    p.push(`ODINOTE_BUILD dice ${e.versionDeLaMarca} y package.json ${e.version}`);
  }
  if (!e.vs.length) p.push('index.html no tiene ninguna etiqueta ?v=');
  const distintos = [...new Set(e.vs)];
  if (distintos.length > 1) p.push(`index.html mezcla marcadores: ${distintos.join(', ')}`);
  if (e.numero != null && distintos.length === 1 && distintos[0] !== e.numero) {
    p.push(`index.html usa ?v=${distintos[0]} y ODINOTE_BUILD el ${e.numero}`);
  }
  return p;
}

// The next number: one more than the highest there is, so a number already
// served is never repeated even if the files were out of step.
function sube() {
  const e = lee();
  const n = Math.max(e.numero || 0, ...e.vs, 0) + 1;
  const marca = `${e.version}-${n}`;
  const app = e.app.replace(RE_BUILD, `window.ODINOTE_BUILD = '${marca}';`);
  const index = e.index.replace(RE_V, `?v=${n}`);
  fs.writeFileSync(RUTA_APP, app, 'utf8');
  fs.writeFileSync(RUTA_INDEX, index, 'utf8');
  return { marca, etiquetas: e.vs.length };
}

module.exports = { lee, problemas, sube };

if (require.main === module) {
  if (process.argv.includes('--mira')) {
    const e = lee();
    const p = problemas(e);
    console.log(`  versión ${e.version} · build ${e.marca} · ${e.vs.length} etiquetas ?v en index.html`);
    p.forEach(x => console.log('  NO CUADRA: ' + x));
    process.exit(p.length ? 1 : 0);
  }
  const r = sube();
  console.log(`\n  Build ${r.marca} (${r.etiquetas} etiquetas ?v en index.html)\n`);
}
