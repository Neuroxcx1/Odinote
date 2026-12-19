// What runs INSIDE Electron's Node (see empaqueta.js). Don't launch by hand:
// node scripts/empaqueta.js <name> <output>.
//
// process.noAsar: Electron's fs opens .asar files as if they were folders, and
// the packager fails with «Invalid package …default_app.asar» when copying the
// Electron template.
process.noAsar = true;
const path = require('path');
const APP = path.join(__dirname, '..');
const packager = require(path.join(APP, 'node_modules', 'electron-packager'));
const precompila = require('./precompila');
const [nombre, salida, plataforma] = process.argv.slice(2);

packager({
  dir: APP,
  name: nombre,
  platform: plataforma || 'win32',
  arch: 'x64',
  out: salida,
  overwrite: true,
  icon: path.join(APP, 'Icon', plataforma === 'linux' ? 'Icon.png' : 'Icon.ico'),
  // dist/ (what's compiled) and instalador/ (its license text) don't go inside.
  ignore: [/^\/dist($|\/)/, /^\/instalador($|\/)/],
  electronVersion: require(path.join(APP, 'node_modules', 'electron', 'package.json')).version,
  // With the copy already made and before closing it: the code, translated.
  afterCopy: [(carpeta, version, plataforma, arquitectura, listo) => {
    try {
      const h = precompila(carpeta);
      console.log(`  Código ya traducido: ${h.length} archivos (Babel fuera).`);
      listo();
    } catch (e) { listo(e); }
  }],
}).then((rutas) => {
  console.log('  Empaquetado:', rutas.join(', '));
}).catch((e) => { console.error(e); process.exit(1); });
