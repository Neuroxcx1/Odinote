// =====================================================
// Oddinote for Android — build the APK
//
// Gradle needs to know where Java and the Android SDK are, and on this machine
// they aren't installed "in the system": they live in a loose folder
// (C:\Users\USER\android-tools) so nothing else is touched and so they can be
// deleted in one go if they ever get in the way. So the script looks for them itself.
//
// In the end the APK is copied to Movil/dist with the version in the name. It
// does this separately on purpose: the one Gradle spits out is ALWAYS called
// app-debug.apk, and three of those in the phone's downloads folder are
// indistinguishable.
// =====================================================

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const RAIZ = path.resolve(__dirname, '..');
const ANDROID = path.join(RAIZ, 'android');

// The APK goes to App/dist/Oddinote-Android, next to the other deliverables:
// the daily-use install, pre-release and release are already there. Having the
// things that get distributed in one place and Android's in another is how you
// end up uploading last week's file to a release.
const DIST = path.resolve(RAIZ, '..', 'App', 'dist', 'Oddinote-Android');
const HERRAMIENTAS = path.join(process.env.USERPROFILE || 'C:\\Users\\USER', 'android-tools');

function buscaJava() {
  if (process.env.JAVA_HOME && fs.existsSync(process.env.JAVA_HOME)) return process.env.JAVA_HOME;
  if (fs.existsSync(HERRAMIENTAS)) {
    const jdk = fs.readdirSync(HERRAMIENTAS).find(n => n.startsWith('jdk-21'));
    if (jdk) return path.join(HERRAMIENTAS, jdk);
  }
  return null;
}

function buscaSdk() {
  if (process.env.ANDROID_HOME && fs.existsSync(process.env.ANDROID_HOME)) return process.env.ANDROID_HOME;
  const suelto = path.join(HERRAMIENTAS, 'sdk');
  if (fs.existsSync(suelto)) return suelto;
  return null;
}

const java = buscaJava();
const sdk = buscaSdk();

if (!java || !sdk) {
  console.error('Falta Java 21 o el SDK de Android.');
  console.error('  Java: ' + (java || 'no encontrado'));
  console.error('  SDK : ' + (sdk || 'no encontrado'));
  console.error('Mira Movil/README.md: explica cómo dejarlos otra vez en su sitio.');
  process.exit(1);
}

const entorno = Object.assign({}, process.env, { JAVA_HOME: java, ANDROID_HOME: sdk });
const gradlew = path.join(ANDROID, process.platform === 'win32' ? 'gradlew.bat' : 'gradlew');

console.log('Java : ' + java);
console.log('SDK  : ' + sdk);
console.log('Compilando…');

// With shell: true and the name quoted, not bare. Node no longer allows
// launching a .bat directly (it was closed off for security a few versions ago),
// and it failed without saying a word: it printed "Compilando…" and left,
// making you believe the problem was in Gradle.
// Everything in a single string and not with the argument list separate: mixing
// the two Node warns (rightly) that the arguments aren't escaped.
const r = spawnSync('"' + gradlew + '" assembleDebug', {
  cwd: ANDROID, env: entorno, stdio: 'inherit', shell: true,
});
if (r.error) {
  console.error('No se pudo ni lanzar Gradle: ' + r.error.message);
  process.exit(1);
}
if (r.status !== 0) {
  console.error('Gradle terminó con error (' + r.status + ').');
  process.exit(r.status === null ? 1 : r.status);
}

// The version comes from where it always does: App/package.json.
const version = require(path.resolve(RAIZ, '..', 'App', 'package.json')).version;
const origen = path.join(ANDROID, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
if (!fs.existsSync(origen)) {
  console.error('Gradle dijo que sí, pero no hay APK en ' + origen);
  process.exit(1);
}

fs.mkdirSync(DIST, { recursive: true });
const destino = path.join(DIST, 'Oddinote-' + version + '.apk');
fs.copyFileSync(origen, destino);

const mb = (fs.statSync(destino).size / 1024 / 1024).toFixed(1);

// A little note next to the APK. It is rewritten on every build so it can't
// keep talking about a version that is no longer the one in the folder, and
// it's here because in three months nobody remembers what was needed to
// install it or what things didn't work yet.
const hoy = new Date().toISOString().slice(0, 10);
const leeme = [
  'Oddinote ' + version + ' para Android',
  'Compilado el ' + hoy + ' — ' + mb + ' MB',
  '',
  'CÓMO INSTALARLO',
  '  Pasa el .apk al teléfono (cable, Drive, WhatsApp… da igual) y ábrelo',
  '  DESDE EL TELÉFONO. Avisará de que viene de una fuente desconocida: hay',
  '  que darle permiso una vez. Es lo normal fuera de las tiendas.',
  '',
  'QUÉ FUNCIONA SIN INTERNET',
  '  Todo lo de escribir: los tableros y las notas se guardan en el propio',
  '  teléfono. La aplicación entera va dentro del archivo, no se baja nada.',
  '',
  'QUÉ NO FUNCIONA TODAVÍA',
  '  Entrar con Google, y por tanto Drive, las salas en vivo y la corona.',
  '  Google bloquea a propósito su ventana de inicio de sesión dentro de una',
  '  aplicación como esta; hay que rehacerla abriendo el navegador del',
  '  teléfono. Tampoco está lo que era de Electron: el corrector, el menú del',
  '  botón derecho y la captura del lienzo a archivo.',
  '',
  'PARA PUBLICARLO',
  '  Sube este .apk tal cual a una publicación de GitHub. Sin comprimir: un',
  '  APK ya es un archivo comprimido, y metido en un zip el teléfono no puede',
  '  instalarlo de una pasada.',
  '',
  'Se rehace con: npm run apk   (desde la carpeta Movil)',
  '',
].join('\r\n');
fs.writeFileSync(path.join(DIST, 'LEEME.txt'), leeme, 'utf8');

console.log('');
console.log('APK listo: ' + destino);
console.log('Pesa ' + mb + ' MB. Al lado queda un LEEME.txt con las instrucciones.');
