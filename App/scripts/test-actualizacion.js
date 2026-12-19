// Tests for the "new version available" notice.  node scripts/test-actualizacion.js
//
// This came from a problem you can't see by testing the application: for it
// to show up you have to publish a real version on GitHub, and to see the
// bug you have to publish TWO, one of them for Android. By the time it was
// noticed, half an hour of people would already have missed an update.
//
// The decision — which of the releases applies to the desktop — lives in a
// separate function, so here any lists needed can be fed to it to see what it
// answers. The function is NOT copied: it is extracted from app.jsx itself,
// so this test talks about the one actually in use.
const path = require('path');
const fs = require('fs');

let fallos = 0;
const check = (nombre, ok, extra) => {
  console.log(`${ok ? 'OK   ' : 'FALLA'} ${nombre}${extra ? ' — ' + extra : ''}`);
  if (!ok) fallos++;
};

const ruta = (...p) => path.join(__dirname, '..', ...p);
const app = fs.readFileSync(ruta('src', 'app.jsx'), 'utf-8');

const re = /function eligePublicacionDeEscritorio\(publicaciones\) \{([\s\S]*?)\r?\n\}/;
const m = app.match(re);
check('se encuentra eligePublicacionDeEscritorio en app.jsx', !!m);
if (!m) { console.log('\n1 FALLOS'); process.exit(1); }
const elige = new Function('publicaciones', m[1]);

// Shortcuts to write the lists below without repeating ourselves.
const windows = (tag) => ({ tag_name: tag, draft: false, prerelease: false, assets: [{ name: 'Odinote-' + tag.replace(/^v/, '') + '-win32-x64.zip' }] });
const android = (tag) => ({ tag_name: tag, draft: false, prerelease: false, assets: [{ name: 'Oddinote-1.0.8.1.apk' }] });

// ── The usual: only Windows releases ──
check('con una sola, esa',
  elige([windows('v1.0.8.1')]).tag_name === 'v1.0.8.1');
check('con varias, la primera de la lista (GitHub las da de nueva a vieja)',
  elige([windows('v1.0.8.1'), windows('v1.0.8'), windows('v1.0.7')]).tag_name === 'v1.0.8.1');

// ── What the Android version brings ──
//
// The case that matters: the mobile one is the most recent, and behind it
// comes a Windows one that is indeed new. Before, the mobile one was picked
// and the desktop said "you're up to date".
check('la del móvil NO tapa a la de Windows que va detrás',
  elige([android('v1.0.8.1-android'), windows('v1.0.8.1')]).tag_name === 'v1.0.8.1');
check('con dos de Android delante, sigue encontrando la de Windows',
  elige([android('v1.0.9-android'), android('v1.0.8.1-android'), windows('v1.0.8')]).tag_name === 'v1.0.8');

// If there are only Android releases there is nothing to offer a computer:
// better "you're up to date" than sending it to download an APK.
check('si solo hay de Android, no elige ninguna',
  elige([android('v1.0.9-android')]) === null);

// And if one day everything is uploaded together in a single release, that one counts.
check('una publicación con el APK y el zip juntos sí cuenta',
  elige([{ tag_name: 'v1.0.9', draft: false, prerelease: false,
           assets: [{ name: 'Oddinote-1.0.9.apk' }, { name: 'Odinote-1.0.9-win32-x64.zip' }] }]).tag_name === 'v1.0.9');

// ── Drafts and pre-releases ──
check('un borrador no se ofrece a nadie',
  elige([{ tag_name: 'v2.0', draft: true, prerelease: false, assets: [{ name: 'x.zip' }] }, windows('v1.0.8.1')]).tag_name === 'v1.0.8.1');
check('un prelanzamiento tampoco, habiendo una estable',
  elige([{ tag_name: 'v2.0', draft: false, prerelease: true, assets: [{ name: 'x.zip' }] }, windows('v1.0.8.1')]).tag_name === 'v1.0.8.1');
check('pero si SOLO hay prelanzamientos, se usa como respaldo',
  elige([{ tag_name: 'v2.0', draft: false, prerelease: true, assets: [{ name: 'x.zip' }] }]).tag_name === 'v2.0');

// ── It must not crash on garbage ──
//
// This answers from the internet: anything can arrive, and an exception here
// would leave the program never checking for updates again.
check('si no es una lista, ninguna', elige(null) === null);
check('si viene un error de la API en vez de la lista, ninguna', elige({ message: 'API rate limit exceeded' }) === null);
check('una publicación sin archivos no cuenta', elige([{ tag_name: 'v9', draft: false, prerelease: false, assets: [] }]) === null);
check('una publicación sin la lista de archivos tampoco', elige([{ tag_name: 'v9', draft: false, prerelease: false }]) === null);
check('un archivo sin nombre no rompe nada', elige([{ tag_name: 'v9', draft: false, prerelease: false, assets: [{}] }]).tag_name === 'v9');
check('un hueco en la lista no rompe nada', elige([null, windows('v1.0.8.1')]).tag_name === 'v1.0.8.1');

// ── Uppercase ──
check('.APK en mayúsculas también es un APK',
  elige([{ tag_name: 'v9', draft: false, prerelease: false, assets: [{ name: 'Oddinote.APK' }] }]) === null);

console.log('');
if (fallos) { console.log(fallos + ' FALLOS'); process.exit(1); }
console.log('Todo en orden.');
