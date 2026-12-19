// =====================================================
// Oddinote — leave the code already translated in a packaged copy.
//
//   require('./precompila')(carpeta)   ·   node scripts/precompila.js <carpeta>
//
// The app writes JSX and the browser translates it with Babel AT STARTUP: 21
// files on every launch, about 2.5 s until something shows (requested for
// 1.2.2: «fast startup»). In the packaged copy that is unnecessary:
// here each <script type="text/babel" src="./src/X.jsx?v=N"> is translated
// once into X.js and the tag becomes a normal <script>; Babel leaves the page
// and the copy. It is the same thing Movil/scripts/preparar-web.js does
// for the APK. The source code is not touched: only the copy that is distributed.
//
// Only with the React preset, like the APK: the browser's Babel added
// transform-object-rest-spread on its own (see CLAUDE.md, «_excluded»), and
// here it isn't needed because Chromium already understands ...resto.
// =====================================================
const fs = require('fs');
const path = require('path');

function precompila(carpeta) {
  const B = require(path.join(__dirname, '..', 'lib', 'babel.min.js'));
  const Babel = B && B.transform ? B : global.Babel;
  const indice = path.join(carpeta, 'index.html');
  let html = fs.readFileSync(indice, 'utf8');
  const hechos = [];
  html = html.replace(/<script\b[^>]*type="text\/babel"[^>]*><\/script>/g, (etiqueta) => {
    const m = etiqueta.match(/src="\.\/([^"?]+)(\?[^"]*)?"/);
    if (!m) throw new Error('etiqueta text/babel sin src: ' + etiqueta);
    const relativo = m[1], marca = m[2] || '';
    const origen = path.join(carpeta, relativo);
    const destinoRel = relativo.replace(/\.jsx$/, '.js');
    // A .jsx compiled to .js must not land on another file whose name only
    // differs in case: Windows (and the APK built here) would overwrite it
    // silently. Progreso.jsx did that to progreso.js (GitHub issue 18).
    if (destinoRel !== relativo) {
      const dir = path.dirname(path.join(carpeta, destinoRel));
      const base = path.basename(destinoRel).toLowerCase();
      const choca = fs.readdirSync(dir).find(n => n.toLowerCase() === base);
      if (choca) throw new Error(relativo + ' would overwrite ' + choca + ' (same name, different case)');
    }
    const codigo = fs.readFileSync(origen, 'utf8');
    const salida = Babel.transform(codigo, { presets: ['react'], filename: path.basename(origen) }).code;
    fs.writeFileSync(path.join(carpeta, destinoRel), salida, 'utf8');
    if (destinoRel !== relativo) fs.unlinkSync(origen);
    hechos.push(destinoRel);
    return '<script src="./' + destinoRel + marca + '"></script>';
  });
  if (!hechos.length) throw new Error('no había nada que traducir en ' + indice);
  // Goodbye Babel: nothing is left to translate.
  html = html.replace(/[ \t]*<script src="\.\/lib\/babel\.min\.js"><\/script>\r?\n/, '');
  if (/babel\.min\.js/.test(html)) throw new Error('index.html sigue cargando Babel');
  fs.writeFileSync(indice, html, 'utf8');
  try { fs.unlinkSync(path.join(carpeta, 'lib', 'babel.min.js')); } catch (e) {}
  return hechos;
}

module.exports = precompila;

if (require.main === module) {
  const c = process.argv[2];
  if (!c) { console.error('Uso: node scripts/precompila.js <carpeta con index.html>'); process.exit(1); }
  const h = precompila(path.resolve(c));
  console.log(`Traducidos ${h.length} archivos; Babel fuera.`);
}
