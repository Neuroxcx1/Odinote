// =====================================================
// Oddinote — packages dist/Oddinote-win32-x64 into a .zip ready to distribute.
//
// It runs on its own, after electron-packager, as part of
// `npm run build:exe`. The zip comes out in dist/release/, never inside the
// folder node_modules uses for dependencies (that is where it used to be
// created by hand, mixed with internal packaging files).
//
// It includes no user data because there is none to include: projects and
// the vault live in app.getPath('userData') (completely outside this
// folder), so every zip is a clean copy of the code no matter how many
// times it is regenerated.
// =====================================================

const path = require('path');
const fs = require('fs');
const archiver = require('archiver');

const APP_DIR = path.join(__dirname, '..');
const pkg = require(path.join(APP_DIR, 'package.json'));

const SRC_DIR = path.join(APP_DIR, 'dist', 'Oddinote-win32-x64');
const RELEASE_DIR = path.join(APP_DIR, 'dist', 'release');
const ZIP_NAME = `Oddinote-${pkg.version}-win32-x64.zip`;
const ZIP_PATH = path.join(RELEASE_DIR, ZIP_NAME);

if (!fs.existsSync(SRC_DIR)) {
  console.error(`No se encuentra ${SRC_DIR}. Ejecuta electron-packager antes que este script.`);
  process.exit(1);
}

fs.mkdirSync(RELEASE_DIR, { recursive: true });
// Start clean: if a zip of this same version already existed, it is replaced
// entirely instead of being merged with it.
if (fs.existsSync(ZIP_PATH)) fs.unlinkSync(ZIP_PATH);

const output = fs.createWriteStream(ZIP_PATH);
const archive = archiver('zip', { zlib: { level: 9 } });

output.on('close', () => {
  const mb = (archive.pointer() / 1024 / 1024).toFixed(1);
  console.log(`\n  Listo: dist/release/${ZIP_NAME} (${mb} MB)\n`);
});
archive.on('warning', (err) => { console.warn(err); });
archive.on('error', (err) => { throw err; });

archive.pipe(output);
// The root folder inside the zip is called "Odinote", not "Odinote-win32-x64":
// when extracted, the shortcut people create ends up with a clean name.
archive.directory(SRC_DIR, 'Oddinote');
archive.finalize();
