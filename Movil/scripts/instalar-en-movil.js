// =====================================================
// Oddinote for Android — put the APK on a plugged-in phone
//
// This is the equivalent of the desktop's Start-Process: building and not
// being able to test it is useless. With the phone connected by USB it takes
// seconds, and it avoids the dance of uploading the file to Drive, downloading
// it on the phone and finding it in the downloads folder every time a line changes.
//
// If there is no phone at hand it isn't an error: the APK is built and can be
// passed over by hand. So here it only warns and exits peacefully.
// =====================================================

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const RAIZ = path.resolve(__dirname, '..');
const HERRAMIENTAS = path.join(process.env.USERPROFILE || 'C:\\Users\\USER', 'android-tools');
const sdk = (process.env.ANDROID_HOME && fs.existsSync(process.env.ANDROID_HOME))
  ? process.env.ANDROID_HOME
  : path.join(HERRAMIENTAS, 'sdk');
const adb = path.join(sdk, 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb');

if (!fs.existsSync(adb)) {
  console.log('No encuentro adb; no intento instalar nada.');
  process.exit(0);
}

const version = require(path.resolve(RAIZ, '..', 'App', 'package.json')).version;
const apk = path.resolve(RAIZ, '..', 'App', 'dist', 'Oddinote-Android', 'Oddinote-' + version + '.apk');
if (!fs.existsSync(apk)) {
  console.error('No hay APK que instalar en ' + apk);
  process.exit(1);
}

// "adb devices" lists a header and then one phone per line. Only those that
// say "device" count: an "unauthorized" is the phone waiting for the debugging
// prompt to be accepted on its screen, and an "offline" is the cable.
const lista = spawnSync(adb, ['devices'], { encoding: 'utf8' });
const lineas = (lista.stdout || '').split('\n').slice(1).map(l => l.trim()).filter(Boolean);
const listos = lineas.filter(l => /\bdevice$/.test(l));
const pendientes = lineas.filter(l => /unauthorized|offline/.test(l));

if (!listos.length) {
  console.log('');
  if (pendientes.length) {
    console.log('El teléfono está enchufado pero no da permiso todavía.');
    console.log('Mira su pantalla: sale un aviso de "¿Permitir depuración por USB?" — acéptalo.');
  } else {
    console.log('No hay ningún teléfono enchufado, así que el APK se queda aquí:');
    console.log('  ' + apk);
    console.log('');
    console.log('Para instalarlo por cable, en el teléfono: Ajustes › Información del');
    console.log('teléfono › pulsar siete veces en "Número de compilación" para abrir las');
    console.log('opciones de desarrollador, y ahí encender "Depuración por USB".');
  }
  process.exit(0);
}

console.log('Instalando en ' + listos[0].split(/\s+/)[0] + '…');
const r = spawnSync(adb, ['install', '-r', apk], { encoding: 'utf8' });
const salida = (r.stdout || '') + (r.stderr || '');
console.log(salida.trim());

// The typical failure when going from one APK to another signed with a
// different key. Android reports it with a name that says nothing, so it is translated.
if (/INSTALL_FAILED_UPDATE_INCOMPATIBLE|signatures do not match/i.test(salida)) {
  console.log('');
  console.log('Ya hay un Oddinote instalado firmado con otra clave. Hay que desinstalar');
  console.log('el de antes (se van sus notas con él, así que exporta primero si hay algo):');
  console.log('  adb uninstall io.github.neuroxcx1.oddinote');
  process.exit(1);
}
if (r.status !== 0) process.exit(1);
console.log('Listo: ábrelo en el teléfono, se llama Oddinote.');
