// =====================================================
// Oddinote — why Google Drive failed, explained for people
// (window.OdiDriveFallos)
//
// A teammate of the maintainer, on the web, got «No se pudo subir a Google
// Drive: el proyecto se queda offline» and there was no way to know why: the
// upload returned null at any of its ten steps and the notice was the same for
// everything. Here we record WHICH step failed and with what response, and
// translate it into something that can be fixed.
//
// The most expected case is someone signing in for the first time: Google asks
// for the account and the Drive permission at once, and the Drive one is a
// checkbox that must be CHECKED. Whoever presses «Continuar» without checking it
// gets in with their account but without Drive, and Drive answers 403
// «insufficient authentication scopes».
//
// No React or DOM: tested from Node (scripts/test-drive-fallos.js).
// =====================================================
(function () {
  const ALCANCE_DRIVE = 'https://www.googleapis.com/auth/drive.file';
  const t = (es, en) => (typeof window !== 'undefined' && window.t ? window.t(es, en) : es);

  // From a Drive response that didn't go well: { paso, status, reason }.
  async function deRespuesta(paso, res) {
    let reason = '';
    try {
      const data = await res.clone().json();
      const err = data && data.error;
      reason = (err && (err.message || (err.errors && err.errors[0] && err.errors[0].reason))) || '';
    } catch (e) {}
    return { paso, status: res.status, reason };
  }

  // What is thrown when there isn't even a response (no internet, or something in
  // the browser blocking the request): status 0.
  function deExcepcion(paso, err) {
    return { paso, status: 0, reason: (err && err.message) || String(err || '') };
  }

  const esFaltaDePermiso = (f) => !!f && f.status === 403 &&
    /insufficient|scope|permission/i.test(f.reason || '') && !/storage|quota/i.test(f.reason || '');

  // The notice text. It always ends by saying the project is still offline,
  // which is what matters: nothing has been lost.
  function explica(f) {
    const offline = t(' El proyecto se queda offline: no se ha perdido nada.', ' The project stays offline: nothing was lost.');
    if (!f) return t('No se pudo subir a Google Drive.', 'Could not upload to Google Drive.') + offline;
    const reason = f.reason || '';
    if (esFaltaDePermiso(f)) {
      return t(
        'Google no dio permiso para usar tu Drive. Al entrar con Google hay que MARCAR la casilla de Google Drive (puede venir sin marcar). Cierra la sesión y vuelve a entrar marcándola.',
        'Google did not grant access to your Drive. When signing in with Google you have to TICK the Google Drive box (it may come unticked). Sign out and sign in again ticking it.'
      ) + offline;
    }
    if (f.status === 0) {
      return t(
        'No hubo conexión con Google Drive. Revisa internet; si lo tienes, puede que una extensión del navegador (un bloqueador) esté cortando la conexión con Google.',
        'Could not reach Google Drive. Check your internet; if it works, a browser extension (a blocker) may be cutting the connection to Google.'
      ) + offline;
    }
    if (f.status === 401) {
      return t('El permiso de Google caducó. Pulsa ↻ (o vuelve a entrar con Google) y reintenta.',
        'The Google permission expired. Press ↻ (or sign in with Google again) and retry.') + offline;
    }
    if (f.status === 403 && /storage|quota/i.test(reason)) {
      return t('Tu Google Drive está lleno. Libera espacio y vuelve a intentarlo.',
        'Your Google Drive is full. Free some space and try again.') + offline;
    }
    if ((f.status === 403 || f.status === 429) && /rate|limit/i.test(reason)) {
      return t('Google Drive pide esperar un momento (demasiadas peticiones seguidas). Prueba en un minuto.',
        'Google Drive asks to wait a moment (too many requests in a row). Try again in a minute.') + offline;
    }
    const donde = f.paso ? ` (${f.paso})` : '';
    return t(
      `No se pudo subir a Google Drive${donde}: error ${f.status}${reason ? ' — ' + reason : ''}.`,
      `Could not upload to Google Drive${donde}: error ${f.status}${reason ? ' — ' + reason : ''}.`
    ) + offline;
  }

  // Does this permission allow using Drive? Drive itself is asked with a
  // minimal request (who the user is), with the token in the header as always.
  // Returns null if all is well or if it couldn't be determined (no connection:
  // better not to alarm anyone then), and the failure if Drive says no: this
  // way the warning comes right after signing in, and not when trying to
  // upload.
  async function compruebaDrive(accessToken) {
    if (!accessToken) return null;
    try {
      const r = await fetch('https://www.googleapis.com/drive/v3/about?fields=user', {
        headers: { Authorization: 'Bearer ' + accessToken },
      });
      if (r.ok) return null;
      const f = await deRespuesta(t('comprobar el permiso de Drive', 'checking the Drive permission'), r);
      return f.status === 401 || f.status === 403 ? f : null;
    } catch (e) { return null; }
  }

  // What is said right after signing in if the permission is missing: nothing has
  // been tried to upload yet, so there is no project that «se queda offline».
  const avisoSinPermiso = () => t(
    'Has entrado, pero Google no dio permiso para usar tu Drive: la casilla de Google Drive no estaba marcada. Sin él no se puede guardar en Drive ni compartir proyectos. Para dárselo, cierra la sesión y vuelve a entrar marcándola.',
    'You are signed in, but Google did not grant access to your Drive: the Google Drive box was not ticked. Without it nothing can be saved to Drive or shared. To grant it, sign out and sign in again ticking it.'
  );

  const OdiDriveFallos = { ALCANCE_DRIVE, deRespuesta, deExcepcion, esFaltaDePermiso, explica, compruebaDrive, avisoSinPermiso };
  if (typeof window !== 'undefined') window.OdiDriveFallos = OdiDriveFallos;
  if (typeof module !== 'undefined' && module.exports) module.exports = OdiDriveFallos;
})();
