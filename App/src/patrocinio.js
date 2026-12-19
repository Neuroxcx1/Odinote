// =====================================================
// Odinote — the crown for whoever has bought a coffee
//
// All the real work is done by Ko-fi notifying Firebase (see
// `functions/index.js`). Here only one thing is asked, once a day: is my
// email on the supporters list?
//
// Three decisions worth understanding before touching anything:
//
//   · The answer is remembered on the device. Odinote is used on planes, on
//     the subway and in places without coverage, and losing the crown for
//     having no connection would be exactly the worst moment to remind
//     someone that they paid. Until there is a new answer, the last one holds.
//
//   · It is asked by the Google session's email, not by the one the app had
//     stored from before. They are almost always the same, but Firestore's
//     rules check the session's, so asking for another would only earn a
//     "permission denied" that helps no one.
//
//   · If the query fails —no connection, ad blocker, Firestore down— the
//     crown is NOT turned off. A network failure is not an answer.
//
// And one thing that is not an oversight: anyone who wants to put on the
// crown without paying can do so, because the program is open source and it
// is enough to edit this file. There is no way to prevent that in a program
// that runs on someone else's machine, and it isn't worth trying: it is an
// ornament, not a paid feature. Nothing Odinote does is behind this.
// =====================================================

(function () {
  'use strict';

  var CLAVE = 'odinote.patrocinio.v1';

  // How often it asks again. And the interval is not the same for a yes as for
  // a no, on purpose:
  //
  //   · A YES lasts a day. They already have the crown; asking again every so
  //     often gives them nothing and only spends quota.
  //
  //   · A NO expires in a quarter of an hour. This is the case that matters:
  //     someone who has just paid. If a no lasted a day, someone could donate,
  //     open Odinote excited and see nothing until the next day, which is
  //     exactly the moment it feels worst. Fifteen minutes is how long it takes
  //     to drink a coffee.
  //
  // Asking too much here costs nothing: it is ONE read per person every quarter
  // of an hour at most, against the 50,000 daily ones Firestore gives for free.
  var VIGENCIA_SI = 24 * 60 * 60 * 1000;
  var VIGENCIA_NO = 15 * 60 * 1000;

  // The store and the session are looked up this way, and not directly, so that
  // the tests in `scripts/test-patrocinio.js` can supply their own. In the
  // browser they return exactly what they always did.
  function almacen() {
    try {
      return typeof localStorage !== 'undefined' ? localStorage : null;
    } catch (err) {
      // Private mode with cookies blocked: merely naming it throws.
      return null;
    }
  }

  function sesion() {
    try {
      if (typeof firebase === 'undefined' || !firebase.auth) return null;
      return firebase.auth();
    } catch (err) {
      return null;
    }
  }

  // Is there a real Google session, with an email and everything?
  //
  // The claim panel asks this so as not to show itself too early. Without a
  // session, that panel can't work —the server requires an identifier signed by
  // Google— and all it achieved was taking someone to a form that was going to
  // reject them without them having done anything wrong.
  //
  // An anonymous session doesn't count: it is the one the application uses for
  // cloud work by someone who hasn't signed in with their account, and it
  // carries no email.
  function haySesion() {
    var auth = sesion();
    var usuario = auth && auth.currentUser;
    return !!(usuario && !usuario.isAnonymous && usuario.email);
  }

  // Notifies every time that changes. Returns the unsubscribe function, or an
  // empty one if there is no Firebase here (the unconfigured web, the tests).
  function vigilaSesion(alCambiar) {
    var auth = sesion();
    if (!auth || typeof auth.onAuthStateChanged !== 'function') return function () {};
    return auth.onAuthStateChanged(function () { alCambiar(haySesion()); });
  }

  function leeCache() {
    var caja = almacen();
    if (!caja) return null;
    try {
      var crudo = caja.getItem(CLAVE);
      if (!crudo) return null;
      var dato = JSON.parse(crudo);
      if (!dato || typeof dato.correo !== 'string') return null;
      return dato;
    } catch (err) {
      return null;
    }
  }

  function guardaCache(dato) {
    var caja = almacen();
    if (!caja) return;
    try {
      caja.setItem(CLAVE, JSON.stringify(dato));
    } catch (err) {
      // No space or private mode. It's no reason to break anything: it will be
      // asked again on the next startup.
    }
  }

  function normaliza(correo) {
    return typeof correo === 'string' ? correo.trim().toLowerCase() : '';
  }

  // The email it can be asked with: the Google session's. An anonymous session
  // —the one opened to enter a room without an account— has no email, and with
  // it there is nothing to query.
  function correoDeSesion() {
    var auth = sesion();
    if (!auth) return '';
    var usuario = auth.currentUser;
    if (!usuario || usuario.isAnonymous) return '';
    return normaliza(usuario.email);
  }

  // What is known right now, without asking anyone and without waiting. It is
  // what the first screen paints: if the last startup said yes, the crown shows
  // up right away, without the flicker of waiting for Firestore to answer.
  function activo(correo) {
    var cache = leeCache();
    if (!cache) return false;
    var quien = normaliza(correo) || correoDeSesion();
    if (!quien) return false;
    if (cache.correo !== quien) return false;
    return cache.activo === true;
  }

  // Is this the first time this person finds out they have the crown? It serves
  // to say thanks only once and not on every startup.
  function esNuevo(correo) {
    var cache = leeCache();
    if (!cache || cache.activo !== true) return false;
    if (cache.correo !== (normaliza(correo) || correoDeSesion())) return false;
    return cache.avisado !== true;
  }

  function marcaAvisado() {
    var cache = leeCache();
    if (!cache) return;
    cache.avisado = true;
    guardaCache(cache);
  }

  // On sign-out it is erased: the crown belongs to an account, not the device.
  // If it weren't erased, the next person to sign in on that computer would
  // inherit it.
  function olvida() {
    var caja = almacen();
    if (!caja) return;
    try {
      caja.removeItem(CLAVE);
    } catch (err) {}
  }

  function disponible() {
    try {
      return typeof firebase !== 'undefined' && !!firebase.firestore;
    } catch (err) {
      return false;
    }
  }

  // The real query. It always returns something usable: if it can't be asked,
  // the last thing that was known.
  function comprueba(opciones) {
    opciones = opciones || {};
    var correo = correoDeSesion();

    if (!correo) {
      // Nobody with a Google account in front. The memory isn't erased: the session
      // may not have finished restoring at startup.
      return Promise.resolve(false);
    }

    var cache = leeCache();
    var mismoDueno = !!cache && cache.correo === correo;
    var loSabido = mismoDueno && cache.activo === true;
    var vigencia = loSabido ? VIGENCIA_SI : VIGENCIA_NO;
    var reciente = mismoDueno &&
                   typeof cache.comprobadoEn === 'number' &&
                   (Date.now() - cache.comprobadoEn) < vigencia;

    if (reciente && !opciones.forzar) {
      return Promise.resolve(loSabido);
    }

    if (!disponible()) {
      return Promise.resolve(loSabido);
    }

    return firebase.firestore().collection('patrocinadores').doc(correo).get()
      .then(function (doc) {
        var esta = !!(doc && doc.exists);
        guardaCache({
          correo: correo,
          activo: esta,
          comprobadoEn: Date.now(),
          // If someone stops being on the list and comes back, they should be thanked
          // again. The regular isn't repeated to on every startup.
          avisado: esta && loSabido ? cache.avisado === true : false,
        });
        return esta;
      })
      .catch(function (err) {
        // No connection, with an ad blocker in the way, or with Firestore returning
        // a no. The one thing that is NOT done here is turning off the crown: the
        // memory isn't touched and the last thing known is returned.
        console.warn('[Patrocinio] No se pudo consultar la lista:', err && err.code);
        return loSabido;
      });
  }

  // ── Claiming a donation made with another email ──
  //
  // On Ko-fi you pay with the PayPal or card email, which very often isn't the
  // Google one: a longtime Hotmail, a Yahoo from high school. That person paid
  // and sees nothing, and there is no way for the program to guess it by itself.
  //
  // Here they prove it: they say which email they paid with and how much, and
  // the server —the only one that can read the whole list— checks whether that
  // exists and is unclaimed. See `functions/reclamacion.js`, where the decision
  // and its tests live.
  //
  // This address isn't hidden and doesn't need to be: it is called by this very
  // application, which is open source. What protects it is that it requires a
  // signed Google session, which can't be forged from the browser.
  var URL_RECLAMO = 'https://us-central1-odinote-firebase.cloudfunctions.net/reclamarPatrocinio';

  function reclama(correo) {
    var auth = sesion();
    var usuario = auth && auth.currentUser;
    if (!usuario || usuario.isAnonymous) {
      return Promise.resolve({ ok: false, motivo: 'sin-sesion' });
    }

    // The timings of each leg go to the log, and it's not curiosity: this wait
    // has felt like twenty or thirty seconds, and with a single number at the end
    // there's no way to know whether it went on renewing Google's identifier, on
    // the trip, or on the function being off and having to start up. In the
    // desktop program the console ends up in %APPDATA%\Odinote\odinote-debug.log,
    // so it gets written down.
    var t0 = Date.now();
    var tToken = t0;

    return usuario.getIdToken()
      .then(function (token) {
        tToken = Date.now();
        return fetch(URL_RECLAMO, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer ' + token,
          },
          body: JSON.stringify({ correo: correo }),
        });
      })
      .then(function (respuesta) {
        return respuesta.json()
          .catch(function () { return {}; })
          .then(function (cuerpo) {
            return {
              ok: respuesta.ok && cuerpo.ok === true,
              motivo: cuerpo.motivo || (respuesta.ok ? null : 'error'),
            };
          });
      })
      .then(function (resultado) {
        var fin = Date.now();
        console.log('[Patrocinio] Reclamación: identificador de Google ' + (tToken - t0) +
          ' ms, servidor ' + (fin - tToken) + ' ms, total ' + (fin - t0) + ' ms.');
        // If it went well, the whole cached entry is thrown away. The next query goes
        // to Firestore for real and finds the crown that was just granted, instead of
        // answering with the "no" that had been stored a moment ago.
        if (resultado.ok) olvida();
        return resultado;
      })
      .catch(function () {
        console.warn('[Patrocinio] La reclamación no llegó a contestar tras ' + (Date.now() - t0) + ' ms.');
        return { ok: false, motivo: 'sin-conexion' };
      });
  }

  var Patrocinio = {
    CLAVE: CLAVE,
    reclama: reclama,
    haySesion: haySesion,
    vigilaSesion: vigilaSesion,
    VIGENCIA_SI: VIGENCIA_SI,
    VIGENCIA_NO: VIGENCIA_NO,
    activo: activo,
    esNuevo: esNuevo,
    marcaAvisado: marcaAvisado,
    comprueba: comprueba,
    olvida: olvida,
  };

  if (typeof window !== 'undefined') window.Patrocinio = Patrocinio;
  if (typeof module !== 'undefined' && module.exports) module.exports = Patrocinio;
})();
