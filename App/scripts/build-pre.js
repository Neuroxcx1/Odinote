// =====================================================
// Odinote — TEST build (pre-release).
//
//   npm run build:pre
//
// Packages into dist/pre-release/, separate from the good version's folder.
// This way the test build can be opened without touching or replacing the
// installation used day to day: they are two different folders and neither
// overwrites the other.
//
// Careful: the data is the same in both. Projects and vault live in
// AppData\Roaming\Odinote, outside these folders. Testing here uses the
// real notes.
// =====================================================

const { execSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const APP_DIR = path.join(__dirname, '..');
const pkg = require(path.join(APP_DIR, 'package.json'));
const OUT_DIR = path.join(APP_DIR, 'dist', 'pre-release');

fs.mkdirSync(OUT_DIR, { recursive: true });

console.log(`\n  Compilando prueba de la ${pkg.version} en dist/pre-release/ …\n`);

// Through the shell: on Windows the package executable is a .cmd, and execFile
// can't launch it directly.
//
// The --ignore for dist/ is NOT optional. The packager only excludes the
// output folder it is given, and here that folder is dist/pre-release:
// everything else in dist/ (the good build and its zip) used to sneak INSIDE
// the test executable. It came out at 1 GB instead of 260 MB, and the zip to
// distribute weighed five times what it should.
// Since 1.2.2 it goes through scripts/empaqueta.js: with Node 26 the packager
// hung silently, and it also leaves the code already translated (starts faster).
require('./empaqueta')({ nombre: 'Odinote-pre', salida: OUT_DIR });

const PACK_DIR = path.join(OUT_DIR, 'Odinote-pre-win32-x64');
const exe = path.join(PACK_DIR, 'Odinote-pre.exe');
console.log(`\n  Listo. Ábrelo desde:\n  ${exe}\n`);
console.log('  (Tu instalación normal en dist/Odinote-win32-x64 no se ha tocado.)\n');

// ── And the zip, to be able to upload it to a release and test the update notice ──
// It carries the version number in its name because that is what whoever
// downloads it from GitHub sees, not the name of the inner folder.
const archiver = require('archiver');
const ZIP_NAME = `Odinote-${pkg.version}-win32-x64.zip`;
const ZIP_PATH = path.join(OUT_DIR, ZIP_NAME);
if (fs.existsSync(ZIP_PATH)) fs.unlinkSync(ZIP_PATH);

const salida = fs.createWriteStream(ZIP_PATH);
const zip = archiver('zip', { zlib: { level: 9 } });
salida.on('close', () => {
  const mb = (zip.pointer() / 1024 / 1024).toFixed(1);
  console.log(`  Y el zip para repartir:\n  ${ZIP_PATH}  (${mb} MB)\n`);
});
zip.on('error', (err) => { throw err; });
zip.pipe(salida);
// Inside the zip everything hangs from a folder named after the program, so
// that extracting it doesn't scatter files across the downloads folder.
zip.directory(PACK_DIR, `Odinote-${pkg.version}`);
zip.finalize();
