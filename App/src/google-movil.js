// =====================================================
// Signing in with Google from the Android APK.
//
// Google blocks its sign-in window inside an app like this one, so the work is
// done by the phone itself (Movil/.../EntrarConGoogle.java): it opens Google in
// the browser, picks up the return at 127.0.0.1 and stores the refresh token
// encrypted. Here the app is only given the same shape it has on desktop in
// window.electronAPI (googleRefreshAccess, googleHasRefresh, googleSignOut),
// so app.jsx doesn't need to know which of the two it is in.
//
// Outside the APK, window.odiGoogleMovil doesn't exist.
// =====================================================
(function () {
  if (!window.ODINOTE_ANDROID) return;

  // The Capacitor bridge is set by the phone when the page loads; it is looked up
  // at the moment of use and not when this file loads, in case it isn't there yet.
  const plugin = () => {
    const C = window.Capacitor;
    if (!C) return null;
    if (C.Plugins && C.Plugins.EntrarConGoogle) return C.Plugins.EntrarConGoogle;
    if (typeof C.registerPlugin === 'function') return C.registerPlugin('EntrarConGoogle');
    return null;
  };

  const motivo = (e) => (e && (e.code || e.message)) || 'desconocido';

  window.odiGoogleMovil = {
    disponible: () => !!plugin(),

    // { accessToken, idToken, expiresIn } or an error with its code
    // (cancelado, tiempo, google:access_denied, sin-credenciales, red…).
    entrar: () => {
      const p = plugin();
      if (!p) return Promise.reject(Object.assign(new Error('Sin el puente de Android'), { code: 'sin-puente' }));
      return p.entrar();
    },

    // Stops waiting for Google (the phone closes its listener).
    cancelar: () => {
      const p = plugin();
      if (p && p.cancelar) p.cancelar().catch(() => {});
    },

    googleRefreshAccess: async () => {
      const p = plugin();
      if (!p) return { ok: false, reason: 'sin-puente' };
      try {
        const r = await p.renovar();
        return { ok: true, accessToken: r.accessToken, idToken: r.idToken || null, expiresIn: r.expiresIn || 3600 };
      } catch (e) {
        return { ok: false, reason: motivo(e) };
      }
    },

    googleHasRefresh: async () => {
      const p = plugin();
      if (!p) return { ok: false };
      try { return await p.hayRefresco(); } catch (e) { return { ok: false }; }
    },

    googleSignOut: async () => {
      const p = plugin();
      if (!p) return { ok: false };
      try { await p.salir(); return { ok: true }; } catch (e) { return { ok: false }; }
    },
  };
})();
