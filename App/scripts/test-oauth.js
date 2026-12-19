// Tests for the non-expiring Google Drive access (PKCE + refresh token).
//   node scripts/test-oauth.js
//
// main.js can't be loaded from Node (it needs Electron), so two different
// things are checked here: that the PKCE method's COMPUTATION is correct
// —against the standard's official example— and that main.js asks Google for
// the parameters without which there is no refresh token. They are exactly the
// details that make this work or fail silently within an hour.
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

let fallos = 0;
const check = (nombre, ok, extra) => {
  console.log(`${ok ? 'OK   ' : 'FALLA'} ${nombre}${extra ? ' — ' + extra : ''}`);
  if (!ok) fallos++;
};

const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf-8');
const preload = fs.readFileSync(path.join(__dirname, '..', 'preload.js'), 'utf-8');

// ── The PKCE computation, against the official example (RFC 7636, appendix B) ──
const base64url = (buf) =>
  buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const verificadorEjemplo = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
const retoEsperado = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
const reto = base64url(crypto.createHash('sha256').update(verificadorEjemplo).digest());
check('el reto PKCE coincide con el ejemplo oficial de la norma',
  reto === retoEsperado, reto);

check('el reto no lleva caracteres que haya que escapar en una URL',
  !/[+/=]/.test(reto));

// ── main.js asks for what's needed ──
check('se pide access_type=offline (sin esto NO hay token de refresco)',
  /access_type:\s*'offline'/.test(main));
// Since 1.2.2: the permissions screen only when needed (it was annoying to
// always see it). It asks to choose an account, and 'consent' only if Google
// doesn't give a refresh token and we didn't have one stored for that account.
check('normalmente solo se pide elegir cuenta, no los permisos',
  /prompt:\s*pedirPermisos\s*\?\s*'consent'\s*:\s*'select_account'/.test(main));
check('el primer intento va sin pantalla de permisos',
  /urlDeAutorizacion\(false\)/.test(main));
check('sin token de refresco ni llave guardada, se repite pidiendo los permisos',
  /urlDeAutorizacion\(true\)/.test(main) && /leeLlaves\(\)\[/.test(main));
check('cerrar sesión no tira la llave de la cuenta (para no volver a pedir permisos)',
  /ipcMain\.handle\('google-sign-out', async \(\) => \{ borraRefresco\(\); return/.test(main));
check('el método del reto es S256, no "plain"',
  /code_challenge_method:\s*'S256'/.test(main));
check('se manda el verificador al canjear el código',
  /code_verifier:\s*verificador/.test(main));
check('se pide el permiso de Drive',
  /auth\/drive\.file/.test(main));

// ── The credentials ──
// Google REQUIRES the secret in desktop clients too, even when PKCE is used:
// without it the exchange fails with "client_secret is missing". So it has to
// be sent, but it MUST NOT be written in the code: GitHub's protection blocks
// the push as soon as it recognizes it. It lives in google-oauth.json, which
// is outside the repository and does get into the executable when packaging.
const APP_DIR = path.join(__dirname, '..');
const fuentes = ['main.js', 'preload.js', 'src/app.jsx', 'google-oauth.example.json']
  .map(f => ({ f, txt: fs.readFileSync(path.join(APP_DIR, f), 'utf-8') }));

fuentes.forEach(({ f, txt }) => {
  check(`no hay credenciales escritas en ${f}`,
    !/GOCSPX-[A-Za-z0-9_-]{10,}/.test(txt) &&
    !/\d{10,}-[a-z0-9]{20,}\.apps\.googleusercontent\.com/.test(txt));
});

check('las credenciales se leen de google-oauth.json',
  /google-oauth\.json/.test(main) && /function leeCredenciales/.test(main));
check('el secreto se manda al canjear el código (sin él Google rechaza)',
  /client_secret: GOOGLE_CLIENT_SECRET,[\s\S]{0,120}grant_type: 'authorization_code'/.test(main));
check('…y también al renovar con el token de refresco',
  /client_secret: GOOGLE_CLIENT_SECRET,[\s\S]{0,120}grant_type: 'refresh_token'/.test(main));
check('sin credenciales se avisa con todas las letras, no se falla en silencio',
  /sin-credenciales/.test(main));
check('hay un ejemplo con instrucciones para quien compile',
  fs.existsSync(path.join(APP_DIR, 'google-oauth.example.json')));

// And that the real file can't be pushed even by accident
const gitignore = fs.readFileSync(path.join(APP_DIR, '..', '.gitignore'), 'utf-8');
check('google-oauth.json está en .gitignore',
  /App\/google-oauth\.json/.test(gitignore));

// ── The refresh token is stored encrypted, or not stored ──
check('el token de refresco se cifra con safeStorage',
  /safeStorage\.encryptString/.test(main));
check('si no hay cifrado disponible NO se escribe en claro',
  /isEncryptionAvailable\(\)/.test(main) &&
  /no se guarda el token de refresco/.test(main));
check('se borra el token cuando Google dice que ya no vale',
  /invalid_grant[\s\S]{0,80}borraRefresco\(\)/.test(main));

// ── Google's response is checked before trusting it ──
check('se rechaza una respuesta cuyo estado no cuadra',
  /estado\s*!==\s*pkceState/.test(main));
check('el verificador es de un solo uso',
  /pkceVerifier\s*=\s*null;\s*pkceState\s*=\s*null/.test(main));

// ── The bridge with the application ──
['googleRefreshAccess', 'googleHasRefresh', 'googleSignOut'].forEach(fn => {
  check(`preload.js expone ${fn}`, preload.includes(fn));
});
['google-refresh-access', 'google-has-refresh', 'google-sign-out'].forEach(canal => {
  check(`main.js atiende el canal ${canal}`, main.includes(`'${canal}'`));
});

// ── The application renews before it expires, not after ──
const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.jsx'), 'utf-8');
check('la aplicación intenta renovar sola antes de dar la sesión por perdida',
  /const nuevo = await renuevaAccesoDrive\(\)/.test(app));
check('se renueva a los 50 minutos, antes de la hora en que caduca',
  /50 \* 60 \* 1000/.test(app));

console.log(fallos ? `\n${fallos} FALLOS` : '\nTodo correcto');
process.exit(fallos ? 1 : 0);
