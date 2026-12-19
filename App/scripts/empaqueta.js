// =====================================================
// Oddinote — package for Windows (used by build-pre.js, build:exe and
// compila-publicacion.js).
//
//   node scripts/empaqueta.js <name> <output folder> [win32|linux]
//   require('./empaqueta')({ nombre, salida, plataforma })   → path of the folder made
// Without a platform, the machine's own (Linux uses it in the GitHub workflow linux.yml).
//
// Why not just `npx electron-packager`:
//  · electron-packager 17 hangs SILENTLY with Node 26 (it says
//    «Packaging…» and exits with no folder and no error: npm run build:pre
//    used to leave a 0 MB zip). That's why it is run with the Node 18 that
//    ships with Electron (ELECTRON_RUN_AS_NODE), in empaqueta-electron.js.
//  · From Git Bash the --ignore for dist/ arrived mangled and the whole folder
//    sneaked in (CLAUDE.md): here it goes as an expression, through the API.
//  · And it leaves the code already translated (precompila.js): starts a lot sooner.
// =====================================================
const path = require('path');
const { spawnSync } = require('child_process');

const APP = path.join(__dirname, '..');

function empaqueta({ nombre, salida, plataforma }) {
  const pl = plataforma || (process.platform === 'linux' ? 'linux' : 'win32');
  const electron = path.join(APP, 'node_modules', 'electron', 'dist', process.platform === 'win32' ? 'electron.exe' : 'electron');
  const r = spawnSync(electron, [path.join(__dirname, 'empaqueta-electron.js'), nombre, path.resolve(salida), pl], {
    cwd: APP,
    stdio: 'inherit',
    env: Object.assign({}, process.env, { ELECTRON_RUN_AS_NODE: '1' }),
  });
  if (r.status !== 0) throw new Error(`el empaquetado falló (código ${r.status})`);
  return path.join(path.resolve(salida), `${nombre}-${pl}-x64`);
}

module.exports = empaqueta;

if (require.main === module) {
  const [nombre, salida, plataforma] = process.argv.slice(2);
  if (!nombre || !salida) { console.error('Uso: node scripts/empaqueta.js <nombre> <carpeta de salida> [win32|linux]'); process.exit(1); }
  try { console.log('Hecho:', empaqueta({ nombre, salida, plataforma })); } catch (e) { console.error(e.message); process.exit(1); }
}
