// =====================================================
// Oddinote — publish a version on GitHub, in one go.
//
//   node scripts/publica.js --notas notas.md                 (only says what it would do)
//   node scripts/publica.js --notas notas.md --de-verdad     (does it)
//   node scripts/publica.js --sustituye [--notas linea.md] [--de-verdad]
//
// By default it publishes NOTHING: it shows what it would do. Publishing is
// something everyone sees and that notifies anyone with the app installed, so
// it has to be requested with --de-verdad (and the user's "yes" each time).
//
// Since 1.2.2 (requested): NO zips. What is distributed:
//   · Windows: dist/release/Oddinote-Setup-<version>.exe (scripts/compila-publicacion.js)
//   · Android: dist/release/Oddinote-<version>.apk (npm run apk, from Movil/)
//   · Linux (AppImage) and Mac (.dmg): built and uploaded by the GitHub
//     workflows (.github/workflows/linux.yml and mac.yml) when the version is
//     published; on a replacement they are relaunched with the tag.
//
// And ALWAYS with the build marker in the notes (<!-- odinote-build: N -->,
// src/actualizacion-logica.js): without it, a mini update of the same version
// would notify nobody. The marker comes from the compiled build.
//
// --sustituye: another build of the SAME version (a mini update). Moves the
// tag to what was compiled (saves the previous one as respaldo/v<version>-build<N>),
// swaps the release files, puts the new marker in its notes (adding what
// --notas gives, if any) and relaunches Linux and Mac.
//
// The gh session is opened by whoever publishes, just once: `gh auth login`.
// This script doesn't touch credentials. And the website (GitHub Pages)
// serves main: after publishing, `git push origin main`.
// =====================================================
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const A = require('../src/actualizacion-logica.js');

const APP = path.join(__dirname, '..');
const REPO = 'Neuroxcx1/Odinote';   // the repository is still called that (don't rename)

const args = process.argv.slice(2);
const deVerdad = args.includes('--de-verdad');
const sustituye = args.includes('--sustituye');
const iNotas = args.indexOf('--notas');
const notas = iNotas >= 0 ? args[iNotas + 1] : null;

const pkg = JSON.parse(fs.readFileSync(path.join(APP, 'package.json'), 'utf8'));
const version = pkg.version;
const etiqueta = 'v' + version;
const build = (fs.readFileSync(path.join(APP, 'src', 'app.jsx'), 'utf8').match(/ODINOTE_BUILD = '([^']+)'/) || [])[1] || '';

const fallo = (texto) => { console.error('\n  ✗ ' + texto + '\n'); process.exit(1); };
const paso = (texto) => console.log('  · ' + texto);

// gh may not be in the PATH of a console opened before installing it.
function rutaGh() {
  for (const c of ['gh', 'C:\\Program Files\\GitHub CLI\\gh.exe']) {
    try { execFileSync(c, ['--version'], { stdio: 'ignore' }); return c; } catch (e) {}
  }
  return null;
}
// git with safe.directory: after the PC was reformatted the folder ended up
// owned by the previous Windows user and git won't touch it without this.
const corre = (exe, a, opciones) => execFileSync(exe, exe === 'git' ? ['-c', 'safe.directory=*'].concat(a) : a, Object.assign({ cwd: APP, encoding: 'utf8' }, opciones || {}));

console.log(`\n  ${sustituye ? 'Sustituir' : 'Publicar'} Oddinote ${version} (build ${build}, ${etiqueta}) en ${REPO}${deVerdad ? '' : '  —  PRUEBA: no se publica nada'}\n`);

if (!A.numeroBuild(build)) fallo('No leo la build de src/app.jsx (window.ODINOTE_BUILD).');
if (A.versionDe(build) !== version) fallo(`La build (${build}) no es de la versión de package.json (${version}): node scripts/marca-build.js`);

const gh = rutaGh();
if (!gh) fallo('No encuentro gh (GitHub CLI). Se instala con: winget install --id GitHub.cli');
let conSesion = true;
try { corre(gh, ['auth', 'status'], { stdio: 'pipe' }); } catch (e) { conSesion = false; }
if (!conSesion && deVerdad) fallo('gh no tiene la sesión abierta. Ábrela una vez con: gh auth login');
paso(conSesion ? 'gh listo y con la sesión abierta' : 'gh instalado, SIN sesión (antes de publicar: gh auth login)');

// The files: the installer (required) and the APK. No zips.
const dirRelease = path.join(APP, 'dist', 'release');
const setup = path.join(dirRelease, `Oddinote-Setup-${version}.exe`);
if (!fs.existsSync(setup)) fallo(`No está el instalador: ${setup}\n    Se hace con: node scripts/compila-publicacion.js`);
// The installer must be from THIS build: compila-publicacion.js leaves its folder.
if (!fs.existsSync(path.join(APP, 'dist', `compila-${build}`))) fallo(`El instalador no es de la build ${build} (no está dist/compila-${build}). Vuelve a compilarlo: node scripts/compila-publicacion.js`);
const archivos = [setup];
const apk = path.join(dirRelease, `Oddinote-${version}.apk`);
if (fs.existsSync(apk)) archivos.push(apk);
else console.log('  ! Sin APK de esta versión (se publica sin él). Se hace con: npm run apk, desde Movil/');
archivos.forEach(a => paso('archivo: ' + path.basename(a) + ' (' + (fs.statSync(a).size / 1048576).toFixed(1) + ' MB)'));
paso('Linux (AppImage) y Mac (.dmg): los suben los flujos de GitHub');

const sucio = corre('git', ['status', '--porcelain', '--', '.']).trim();
if (sucio) fallo('Hay cambios sin guardar en git dentro de App/. La etiqueta tiene que apuntar a lo que se compiló:\n' + sucio);
paso('git sin cambios pendientes');

// The notes, with their build marker.
const tmpNotas = path.join(require('os').tmpdir(), `oddinote-notas-${build}.md`);
let textoNotas;
if (sustituye) {
  let actuales = '';
  if (conSesion) {
    try { actuales = corre(gh, ['release', 'view', etiqueta, '--repo', REPO, '--json', 'body', '-q', '.body'], { stdio: 'pipe' }); }
    catch (e) { fallo(`No existe la publicación ${etiqueta}: para una versión nueva, sin --sustituye.`); }
  }
  const extra = notas ? fs.readFileSync(path.resolve(process.cwd(), notas), 'utf8').trim() : '';
  textoNotas = A.ponMarca(A.ponMarca(actuales || 'x', build).replace(A.MARCA, '').replace(/\s*$/, '') + (extra ? '\n\n' + extra : ''), build);
} else {
  if (!notas) fallo('Faltan las notas: --notas archivo.md (en inglés).');
  const rutaNotas = path.resolve(process.cwd(), notas);
  if (!fs.existsSync(rutaNotas)) fallo('No existe el archivo de notas: ' + rutaNotas);
  textoNotas = A.ponMarca(fs.readFileSync(rutaNotas, 'utf8'), build);
}
fs.writeFileSync(tmpNotas, textoNotas, 'utf8');
paso(`notas con la marca de la build ${A.numeroBuild(build)}: ${tmpNotas}`);

let tieneEtiqueta = false;
try { corre('git', ['rev-parse', '-q', '--verify', 'refs/tags/' + etiqueta], { stdio: 'pipe' }); tieneEtiqueta = true; } catch (e) {}

const ordenes = [];
if (sustituye) {
  if (tieneEtiqueta) {
    const antes = corre('git', ['rev-parse', etiqueta + '^{commit}']).trim();
    ordenes.push(['git', ['tag', '-f', `respaldo/${etiqueta}-antes-de-${A.numeroBuild(build)}`, antes]]);
  }
  ordenes.push(['git', ['tag', '-f', '-a', etiqueta, '-m', 'Oddinote ' + version]]);
  ordenes.push(['git', ['push', '-f', 'origin', 'refs/tags/' + etiqueta]]);
  ordenes.push([gh, ['release', 'upload', etiqueta, '--repo', REPO, '--clobber'].concat(archivos)]);
  ordenes.push([gh, ['release', 'edit', etiqueta, '--repo', REPO, '--notes-file', tmpNotas]]);
  // Editing a release doesn't launch the workflows: they are launched by hand.
  ordenes.push([gh, ['workflow', 'run', 'linux.yml', '--repo', REPO, '-f', 'etiqueta=' + etiqueta]]);
  ordenes.push([gh, ['workflow', 'run', 'mac.yml', '--repo', REPO, '-f', 'etiqueta=' + etiqueta]]);
} else {
  if (!tieneEtiqueta) ordenes.push(['git', ['tag', '-a', etiqueta, '-m', 'Oddinote ' + version]]);
  ordenes.push(['git', ['push', 'origin', etiqueta]]);
  // When published, the Linux and Mac workflows start on their own (release: published).
  ordenes.push([gh, ['release', 'create', etiqueta, '--repo', REPO, '--title', 'Oddinote ' + version, '--notes-file', tmpNotas, '--latest', '--verify-tag'].concat(archivos)]);
}

console.log('');
for (const [exe, a] of ordenes) {
  const linea = [path.basename(exe)].concat(a.map(x => (/\s/.test(x) ? `"${x}"` : x))).join(' ');
  if (!deVerdad) { console.log('  haría: ' + linea); continue; }
  console.log('  > ' + linea);
  try { corre(exe, a, { stdio: 'inherit' }); }
  catch (e) { fallo('Falló ese paso; lo de antes ya está hecho. Mira el mensaje de arriba.'); }
}
console.log(deVerdad
  ? `\n  ✓ Hecho: https://github.com/${REPO}/releases/tag/${etiqueta}\n    Falta: git push origin main (la web sirve main).\n`
  : '\n  Para hacerlo de verdad, lo mismo con --de-verdad.\n');
