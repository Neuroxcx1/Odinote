// =====================================================
// Odinote — usage measurement (window.odiTrack)
//
// It only counts HOW MANY and WHAT, never WHO: no name, no email and no note
// content travels here. Sending anything that identifies a person would
// violate Google's terms and data protection law, besides betraying what the
// application promises.
//
// All of this switches itself off when the copy is neither the official web
// nor the installed program (window.ODINOTE_PLATFORM === 'dev'), so whoever
// works on the code sends nothing and doesn't pollute the accounts. It is
// also switched off for the author's account, so their own tests aren't
// counted as real use (see `excluido`).
// =====================================================
(function () {
  'use strict';

  // ── Who is NOT counted ──
  //
  // The author's own use pollutes their numbers: they open the application
  // twenty times a day to test things, and that is not a user. Only THEY are
  // excluded, by recognizing their account; everyone else's use is counted as
  // usual, which is what the statistics are for.
  //
  // That's why this is NOT a switch in Settings. One was once put in plain
  // sight and removed on purpose: a "don't count me" option offered to
  // everyone empties exactly the data needed to know whether the application
  // is used. What is measured is how many and what, never who.
  const SIN_ESTADISTICAS = 'odinote.sin_estadisticas';

  // The author's email is not written here: this file is in plain view on
  // GitHub and publishing an address is handing it to spam crawlers. Its hash
  // is stored instead, which recognizes it without saying which one it is.
  // It's not a lock —it protects nothing— so a short, fast hash is enough
  // (32-bit FNV-1a).
  const HUELLA_AUTOR = '5ffb0317';

  function huella(texto) {
    let h = 0x811c9dc5;
    for (let i = 0; i < texto.length; i++) {
      h ^= texto.charCodeAt(i);
      h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
    }
    return h.toString(16);
  }

  function excluido() {
    try {
      if (localStorage.getItem(SIN_ESTADISTICAS) === '1') return true;
      const perfil = JSON.parse(localStorage.getItem('odinote.google_profile') || 'null');
      const correo = perfil && perfil.email;
      if (!correo) return false;
      if (huella(String(correo).trim().toLowerCase()) !== HUELLA_AUTOR) return false;
      // Recognized: it is noted down so it keeps applying even if the session is
      // closed on this machine later.
      localStorage.setItem(SIN_ESTADISTICAS, '1');
      return true;
    } catch (e) {
      return false;   // no localStorage (private window): counted as usual
    }
  }
  // Manual lever, with no button anywhere: it's for leaving out a specific
  // machine of the author's where they won't sign in (a test machine, for
  // example). It's typed from the browser console:
  //
  //     odiPonSinEstadisticas(true)
  //
  // Its existence changes nothing for anyone else: whoever doesn't know it's
  // here —that is, everybody— is still counted the same.
  window.odiSinEstadisticas = excluido;
  window.odiPonSinEstadisticas = (si) => {
    try { localStorage.setItem(SIN_ESTADISTICAS, si ? '1' : '0'); } catch (e) {}
  };

  const activo = () =>
    typeof window !== 'undefined' &&
    window.ODINOTE_PLATFORM &&
    window.ODINOTE_PLATFORM !== 'dev' &&
    typeof window.gtag === 'function' &&
    !excluido();

  // ── Don't let anything from the user slip through ──
  //
  // The event parameters are types, numbers and codes, but some come from an
  // error message (the "motivo" of room failures carries err.message), and a
  // Firebase or network error may include an email, a URL with its key, an IP
  // or a path with the Windows user name. Sending that would break what the
  // policy promises and §7 of the Google Analytics terms. It is cleaned HERE,
  // the only place everything passes through, so it doesn't depend on every
  // call remembering to.
  const RE_CORREO = /[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[a-z]{2,}/gi;
  const RE_URL = /\b(?:[a-z][a-z0-9+.-]*):\/\/\S+/gi;
  const RE_RUTA = /(?:\b[a-z]:[\\/]|\\\\|~\/|\/(?:Users|home|mnt|var|tmp|private|data|storage|sdcard)\/)\S*/gi;
  const RE_IP4 = /\b\d{1,3}(?:\.\d{1,3}){3}\b/g;
  const RE_IP6 = /\b(?:[0-9a-f]{1,4}:){2,7}[0-9a-f]{0,4}\b/gi;
  const RE_NUMERO_LARGO = /\d{6,}/g;   // ids, phone numbers, transaction codes

  function limpiaTexto(v, tope) {
    return String(v)
      .replace(RE_CORREO, '[correo]')
      .replace(RE_URL, '[url]')
      .replace(RE_RUTA, '[ruta]')
      .replace(RE_IP4, '[ip]')
      .replace(RE_IP6, '[ip]')
      .replace(RE_NUMERO_LARGO, '[n]')
      .slice(0, tope);
  }

  // A failure's reason is reduced to a CLOSED list: either it is one of the
  // app's own codes (sala-no-existe, bloqueador, sin-respuesta…, all lowercase
  // and hyphenated), or it is sorted into a few buckets. That way free text
  // never travels, which is what the review asked for.
  function limpiaMotivo(v) {
    const s = String(v == null ? '' : v).trim();
    if (/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s) && s.length <= 40) return s;
    if (/permission|permiso|denied|denegad|unauthori[sz]ed|forbidden/i.test(s)) return 'permiso';
    if (/network|offline|unavailable|failed to fetch|timeout|timed out|conexi[oó]n|\bred\b/i.test(s)) return 'sin-conexion';
    if (/not[- ]found|no existe|missing/i.test(s)) return 'no-existe';
    return 'otro';
  }

  function limpiaParams(params) {
    const fuera = {};
    if (!params) return fuera;
    for (const k of Object.keys(params)) {
      const v = params[k];
      if (k === 'motivo') fuera[k] = limpiaMotivo(v);
      // 100 characters is the most GA4 stores per parameter value.
      else if (typeof v === 'string') fuera[k] = limpiaTexto(v, 100);
      else if (typeof v === 'number' || typeof v === 'boolean') fuera[k] = v;
      // Objects, lists or functions have no business here: out.
    }
    return fuera;
  }

  // Neutral title and address in EVERY event (the same as index.html sets):
  // document.title carries the project name on a view-link page, and the
  // #ver=<id> in the address is that link's key.
  function paginaNeutra() {
    try {
      return { page_title: 'Oddinote', page_location: location.origin + location.pathname };
    } catch (e) {
      return { page_title: 'Oddinote' };
    }
  }

  function odiTrack(nombre, params) {
    if (!activo()) return;
    try {
      window.gtag('event', nombre, Object.assign({
        odi_platform: window.ODINOTE_PLATFORM,
        odi_version: window.ODINOTE_BUILD || '',
      }, limpiaParams(params), paginaNeutra()));
    } catch (e) {}
  }
  window.odiTrack = odiTrack;

  // Desktop and web told apart WITHOUT touching anything in the console.
  //
  // The fine way to separate them is the odi_platform property above, but to
  // see it you have to register it as a custom dimension in Google Analytics,
  // and until that happens the data is collected but can't be looked at. A
  // different event name per platform shows up in the events report as is,
  // with no setup: two counters that read at a glance.
  function odiTrackPorPlataforma(nombre, params) {
    odiTrack(nombre, params);
    odiTrack(nombre + '_' + (window.ODINOTE_PLATFORM || 'x'), params);
  }
  window.odiTrackPorPlataforma = odiTrackPorPlataforma;

  // ── Real minutes of use ──
  //
  // The "engagement time" Analytics gives on its own falls short for a
  // canvas: it only runs with the window in the foreground, and someone who
  // leaves Odinote open beside them while working adds nothing. Worse, a
  // window forgotten for hours would count as use if only visibility were
  // checked.
  //
  // Here a minute counts if the window is in view AND the person has done
  // something in the last two minutes. That is "actually using it".
  const MINUTO = 60 * 1000;
  const INACTIVIDAD = 2 * MINUTO;
  let ultimoGesto = Date.now();
  let minutos = 0;

  const marcaGesto = () => { ultimoGesto = Date.now(); };
  ['pointerdown', 'keydown', 'wheel', 'pointermove'].forEach(ev => {
    // pointermove without `passive` would block scrolling; and in capture so it
    // arrives even if some node stops propagation.
    window.addEventListener(ev, marcaGesto, { passive: true, capture: true });
  });

  function arrancaLatido() {
    setInterval(() => {
      if (!activo()) return;
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - ultimoGesto > INACTIVIDAD) return;
      minutos++;
      // The cumulative number shows the distribution (how many people get past
      // minute 5, minute 20…), which is what really tells whether the
      // application is used or only tried out.
      odiTrackPorPlataforma('uso_activo', { minuto: minutos });
    }, MINUTO);
  }

  // ── Apertura ──
  function anunciaApertura() {
    if (!activo()) return;
    odiTrackPorPlataforma('app_abierta', {
      tema: document.body.getAttribute('data-theme') || 'light',
      idioma: (window.currentLang || 'es'),
      // Width in bands, not exact: it tells whether mobile needs care and doesn't
      // single anyone out.
      pantalla: window.innerWidth < 860 ? 'movil' : (window.innerWidth < 1280 ? 'mediana' : 'grande'),
    });
    arrancaLatido();
  }

  // Wait until the application is truly alive before announcing anything.
  //
  // This file is plain JavaScript and runs immediately, but the rest of the
  // application is .jsx that Babel translates in the browser and takes a long
  // while to start. If it was announced blindly at 1.2 seconds, the version
  // came out blank right in the most important event — and on a slow
  // computer the notice arrived before the application itself.
  let esperas = 0;
  (function esperaALaApp() {
    if (window.ODINOTE_BUILD) { anunciaApertura(); return; }
    if (++esperas > 60) { anunciaApertura(); return; }  // 30 s: something failed, notify anyway
    setTimeout(esperaALaApp, 500);
  })();

  if (typeof module !== 'undefined' && module.exports) module.exports = { odiTrack, limpiaParams, limpiaMotivo, limpiaTexto };
})();
