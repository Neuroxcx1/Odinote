// =====================================================
// Oddinote for Android — prepare what goes INSIDE the APK
//
// An APK is not a server: it carries the files with it and opens them from the
// phone itself, with coverage or without it. That's why three things are done
// here that weren't needed on the desktop.
//
// 1. Translate the JSX once and for all. In the browser the app translates
//    itself at startup: Babel with fifteen files, 1.7 MB. On a computer that is
//    tenths of a second; on a modest phone it is several seconds looking at a
//    blank screen. And the result is ALWAYS the same, so it's done here once and
//    the phone finds it ready-made. Babel itself is also left out, which is
//    almost a megabyte that does nothing inside the APK.
//
// 2. Put Firebase inside. The app fetches it from gstatic.com at startup;
//    without coverage that means waiting for a server that won't answer. The
//    three pieces already travel in the APK.
//
// 3. Say that this is Android. The platform is deduced from the domain, and
//    inside the APK the domain is "localhost" — the same as the test server.
//    Without this, every phone would count in the statistics as if it were me
//    developing, and we'd never know how many people use it on the phone.
//
// What does NOT go in, on purpose: node_modules and dist (which are the whole
// Electron, hundreds of megabytes), main.js and preload.js (which are the
// desktop), scripts/, and above all google-oauth.json — it is a secret, and
// anyone can open an APK with an unzip tool.
// =====================================================

const fs = require('fs');
const path = require('path');

const RAIZ = path.resolve(__dirname, '..');
const APP = path.resolve(RAIZ, '..', 'App');
const WWW = path.join(RAIZ, 'www');
const VENDOR = path.join(RAIZ, 'vendor');

// The Babel that already travels inside the project. The same one the app
// uses in the browser is used so the result is identical: if one day one of
// the two changes version, I don't want the phone to compile differently.
const B = require(path.join(APP, 'lib', 'babel.min.js'));
const Babel = B && B.transform ? B : global.Babel;

function limpia(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
}

function copiaArbol(src, dst, saltar) {
  fs.mkdirSync(dst, { recursive: true });
  for (const nombre of fs.readdirSync(src)) {
    const desde = path.join(src, nombre);
    const hasta = path.join(dst, nombre);
    if (saltar && saltar(nombre, desde)) continue;
    const st = fs.statSync(desde);
    if (st.isDirectory()) copiaArbol(desde, hasta, saltar);
    else fs.copyFileSync(desde, hasta);
  }
}

function pesa(dir) {
  let total = 0;
  for (const nombre of fs.readdirSync(dir)) {
    const p = path.join(dir, nombre);
    const st = fs.statSync(p);
    total += st.isDirectory() ? pesa(p) : st.size;
  }
  return total;
}

const mb = (n) => (n / 1024 / 1024).toFixed(1) + ' MB';

// ── 1. Sitio limpio ──
limpia(WWW);

// ── 2. What is copied as is ──
// Babel is left out of lib/: in the APK there is nothing left to translate.
copiaArbol(path.join(APP, 'lib'), path.join(WWW, 'lib'), (nombre) => nombre === 'babel.min.js');

// From src/ the stylesheets and the .js files that don't go through Babel are
// copied; the .jsx are not, because for those the already-translated version
// is written below.
copiaArbol(path.join(APP, 'src'), path.join(WWW, 'src'), (nombre) => nombre.endsWith('.jsx'));

fs.mkdirSync(path.join(WWW, 'Icon'), { recursive: true });
fs.copyFileSync(path.join(APP, 'Icon', 'Icon.png'), path.join(WWW, 'Icon', 'Icon.png'));
fs.copyFileSync(path.join(APP, 'boveda.js'), path.join(WWW, 'boveda.js'));

// Firebase, kept in vendor/ and not downloaded on the fly: a build can't
// depend on gstatic.com answering today.
// Since build 249 it travels in App/lib/firebase (the desktop also carries it
// inside), so it already arrives with lib/ and there is nothing to copy here.

// ── 3. Translate the JSX and rewrite index.html ──
let html = fs.readFileSync(path.join(APP, 'index.html'), 'utf8');

const traducidos = [];
let fallos = 0;

// Each <script type="text/babel" ... src="./src/X.jsx?v=N"> is translated into
// a normal file and the tag becomes an ordinary <script>. The order of the
// tags is not touched: the app depends on it (each file hangs its things off
// window and the next one already uses them).
html = html.replace(/<script\b[^>]*type="text\/babel"[^>]*><\/script>/g, (etiqueta) => {
  const m = etiqueta.match(/src="\.\/([^"?]+)(\?[^"]*)?"/);
  if (!m) { fallos++; return etiqueta; }

  const relativo = m[1];
  const marca = m[2] || '';
  const origen = path.join(APP, relativo);
  const destinoRel = relativo.replace(/\.jsx$/, '.js');
  const destino = path.join(WWW, destinoRel);

  const codigo = fs.readFileSync(origen, 'utf8');
  const salida = Babel.transform(codigo, { presets: ['react'], filename: path.basename(origen) }).code;

  fs.mkdirSync(path.dirname(destino), { recursive: true });
  fs.writeFileSync(destino, salida, 'utf8');
  traducidos.push(destinoRel);

  return '<script src="./' + destinoRel + marca + '"></script>';
});

// Out with the browser's Babel: there is nothing left to translate on the phone.
html = html.replace(/[ \t]*<script src="\.\/lib\/babel\.min\.js"><\/script>\r?\n/, '');

// Firebase, from gstatic to the local copy.
let firebaseCambiados = 0;
html = html.replace(/https:\/\/www\.gstatic\.com\/firebasejs\/[0-9.]+\/(firebase-[a-z-]+\.js)/g, (_, archivo) => {
  return './lib/firebase/' + archivo;
});
// Count the ones left pointing at the inside copy (index.html has carried
// them that way since build 249).
firebaseCambiados = (html.match(/\.\/lib\/firebase\/firebase-[a-z-]+\.js/g) || []).length;

// And the platform. It is marked with its own flag instead of asking
// window.Capacitor: the flag is set before anything runs, and so it doesn't
// depend on when the phone injects its bridge.
const anclaPlataforma = 'window.ODINOTE_PLATFORM = (function () {';
if (!html.includes(anclaPlataforma)) {
  console.error('AVISO: no encuentro donde se decide la plataforma; el APK contaría como "dev".');
  fallos++;
} else {
  html = html.replace(anclaPlataforma, 'window.ODINOTE_ANDROID = true;\n      ' + anclaPlataforma);
  html = html.replace(
    "if (window.electronAPI) return 'desktop';",
    "if (window.ODINOTE_ANDROID) return 'android';\n        if (window.electronAPI) return 'desktop';"
  );
}

fs.writeFileSync(path.join(WWW, 'index.html'), html, 'utf8');

// ── 4. Contarlo ──
console.log('JSX traducido de una vez : ' + traducidos.length + ' archivos');
console.log('Firebase metido dentro   : ' + firebaseCambiados + ' de 3');
console.log('Plataforma               : android');
console.log('Peso de lo que va dentro : ' + mb(pesa(WWW)));
if (fs.existsSync(path.join(WWW, 'google-oauth.json'))) {
  console.error('PARA: se ha colado google-oauth.json dentro del APK.');
  process.exit(1);
}
if (fallos) {
  console.error('Hubo ' + fallos + ' problema(s) al preparar; míralos antes de compilar.');
  process.exit(1);
}
