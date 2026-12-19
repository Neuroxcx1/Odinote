// =====================================================
// Oddinote — build what gets published for Windows (since 1.2.2).
//
//   node scripts/compila-publicacion.js
//
// 1. Packages as «Odinote» (scripts/empaqueta.js: with the code already
//    translated) into dist/compila-<version>-<build>/. It is called Odinote
//    and not Oddinote on purpose: the installer looks for Odinote.exe
//    (productName in package.json, which is NOT changed: the data folder
//    hangs from it), and main.js recognizes an installed copy by
//    «Uninstall Odinote.exe».
// 2. Builds the installer with electron-builder on that folder
//    (--prepackaged): per-user NSIS, without asking for administrator, with
//    the license screen (instalador/aviso.txt + LICENSE: that is where the
//    statistics are accepted, as requested) and which can also install
//    silently (/S), which is how it updates itself.
// 3. Leaves it in dist/release/Oddinote-Setup-<version>.exe and prints its sha256.
//
// It uploads nothing: publishing is separate and needs the user's "yes". The
// release notes must carry <!-- odinote-build: N --> (see
// src/actualizacion-logica.js): with it a replacement also notifies.
// =====================================================
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const empaqueta = require('./empaqueta');

const APP = path.join(__dirname, '..');
const pkg = require(path.join(APP, 'package.json'));
const build = (fs.readFileSync(path.join(APP, 'src', 'app.jsx'), 'utf8').match(/ODINOTE_BUILD = '([^']+)'/) || [])[1] || pkg.version;
const SALIDA = path.join(APP, 'dist', `compila-${build}`);
const RELEASE = path.join(APP, 'dist', 'release');

(async () => {
  console.log(`\n  Compilando la ${build} para publicar…\n`);
  const carpeta = empaqueta({ nombre: 'Odinote', salida: SALIDA });

  // The installer's license: the notice and, below it, the whole license.
  const licencia = path.join(SALIDA, 'licencia-instalador.txt');
  fs.writeFileSync(licencia, '﻿' + fs.readFileSync(path.join(APP, 'instalador', 'aviso.txt'), 'utf8') + fs.readFileSync(path.join(APP, 'LICENSE'), 'utf8'), 'utf8');

  const builder = require(path.join(APP, 'node_modules', 'electron-builder'));
  const salidaNsis = path.join(SALIDA, 'instalador');
  await builder.build({
    targets: builder.Platform.WINDOWS.createTarget(['nsis'], builder.Arch.x64),
    prepackaged: carpeta,
    publish: 'never',
    config: {
      ...pkg.build,
      directories: { output: salidaNsis },
      nsis: { ...pkg.build.nsis, license: licencia },
    },
  });
  const setup = fs.readdirSync(salidaNsis).find(f => /^Oddinote-Setup-.*\.exe$/.test(f));
  if (!setup) throw new Error('electron-builder no dejó el instalador');
  fs.mkdirSync(RELEASE, { recursive: true });
  const destino = path.join(RELEASE, setup);
  fs.copyFileSync(path.join(salidaNsis, setup), destino);
  const sha = crypto.createHash('sha256').update(fs.readFileSync(destino)).digest('hex');
  const mb = (fs.statSync(destino).size / 1048576).toFixed(1);
  console.log(`\n  Instalador: ${destino} (${mb} MB)\n  sha256: ${sha}\n  En las notas de la publicación: <!-- odinote-build: ${build.split('-')[1]} -->\n`);
})().catch(e => { console.error(e); process.exit(1); });
