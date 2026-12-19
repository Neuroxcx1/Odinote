// =====================================================
// Odinote — the Ko-fi notice that lights up the crown
//
// Ko-fi can't talk to Firebase, and the app each person has installed doesn't
// find out either that someone has paid. This file is what sits in the middle:
// an internet address that Ko-fi calls at the moment of payment, and which
// records the payer's email in the `patrocinadores` collection.
//
// From there the app does the rest on its own: when that person signs in with
// their Google, it checks whether their email is on the list and turns on
// the cosmetics. Nobody has to note anything by hand.
//
// It lives INSIDE Firebase on purpose. That way there is no private key to
// generate, or to store anywhere, or that could leak: running inside the
// project it already has permission to write. That is also the reason it can
// write to `patrocinadores` when the rules forbid everyone else — the admin
// SDK doesn't go through the rules.
//
// The first-generation API (`firebase-functions/v1`) is used for a practical
// reason: its address is predictable and can be written in advance in the
// instructions and in Ko-fi's panel. Second-generation functions carry a
// random piece in the address that is only known after deploying them.
//
// ── How to set it up (once and done) ──
//
//   1. npm --prefix functions install
//   2. firebase login
//   3. firebase functions:secrets:set KOFI_TOKEN   ← paste Ko-fi's token here
//      when asked. It isn't left written in any file.
//   4. firebase deploy --only functions,firestore:rules
//   5. At https://ko-fi.com/manage/webhooks, paste as the URL:
//      https://us-central1-odinote-firebase.cloudfunctions.net/kofi97941138ba45a559b3e4
// =====================================================

const functions = require('firebase-functions/v1');
const admin = require('firebase-admin');
const crypto = require('crypto');
const R = require('./reclamacion.js');

admin.initializeApp();

// Comparing two secret texts with `===` takes longer the more alike they are,
// and that time difference, measured many times, lets the token be guessed
// letter by letter. This one always compares in the same time.
function mismoToken(recibido, esperado) {
  if (typeof recibido !== 'string' || typeof esperado !== 'string') return false;
  const a = Buffer.from(recibido, 'utf8');
  const b = Buffer.from(esperado, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// A sponsor's identifier is their lowercase email. Firestore distinguishes
// case in document names, so without this "Juan@gmail.com" and
// "juan@gmail.com" would be two different people and the crown wouldn't
// appear depending on how they had typed their email in PayPal.
function normalizaCorreo(valor) {
  if (typeof valor !== 'string') return null;
  const limpio = valor.trim().toLowerCase();
  // A deliberately loose check: it doesn't validate addresses, it only discards
  // what Firestore doesn't accept as a document name: the slash, which would
  // split the path, and names surrounded by underscores, which are
  // reserved. No real email address falls into that.
  if (!limpio || limpio.length > 320) return null;
  if (/^__.*__$/.test(limpio)) return null;
  if (limpio.includes('/')) return null;
  if (!limpio.includes('@')) return null;
  return limpio;
}

// ── The avalanche firewall ──
//
// What is really the expensive resource here: Firestore. The calls to the
// function are almost all within what Google gives away, but every write and
// every read of the database counts against a much narrower daily quota. So
// what needs protecting isn't the function: it's the database.
//
// This counter lives in the memory of whichever copy is running and costs
// nothing —neither a read nor a write—. When more notices arrive than there
// can really be, it answers and cuts off BEFORE touching Firestore. An
// attacker can make the function run; what they can't do is make it write.
//
// It doesn't matter that the counter is lost when the copy shuts down:
// shutting down is already proof that there was no avalanche. And with
// `maxInstances: 1` there is a single copy, so this counter sees them all.
const VENTANA = 60 * 1000;
const TOPE_POR_VENTANA = 20;   // Ko-fi sends a few a month, not 20 a minute
let ventanaInicio = Date.now();
let ventanaCuenta = 0;

function hayAvalancha() {
  const ahora = Date.now();
  if (ahora - ventanaInicio > VENTANA) {
    ventanaInicio = ahora;
    ventanaCuenta = 0;
  }
  ventanaCuenta++;
  return ventanaCuenta > TOPE_POR_VENTANA;
}

exports.kofi97941138ba45a559b3e4 = functions
  .region('us-central1')
  .runWith({
    // The token Ko-fi sends inside every notice to prove that the notice is
    // theirs and not a prankster's. It is kept in Google's secret store, not in
    // this file: the repository is public and here it would be in plain view.
    // It arrives as an environment variable.
    secrets: ['KOFI_TOKEN'],

    // The bill's handbrake, and it's not decoration.
    //
    // The pay-as-you-go plan has no cap: if someone discovered this address and
    // called it a million times, every call would be a cost. A SINGLE copy at
    // most. It is the strongest brake that can be put from here: however many
    // calls arrive at once, they are served one at a time and the rest wait or
    // are left out. Ko-fi's legitimate notices are a few a month, so one copy is
    // more than enough, and in return the worst case is bounded from above.
    maxInstances: 1,

    // What this does is read a short message and write a line. With the minimum
    // memory it is more than enough, and it is what costs least per call. The
    // maximum time, short for the same reason: you pay for execution time and
    // here nothing legitimate takes even a second.
    memory: '128MB',
    timeoutSeconds: 10,
  })
  .https.onRequest(async (req, res) => {
    if (req.method !== 'POST') {
      return res.status(405).send('Solo POST');
    }

    // The very first thing, before reading anything and before touching the database.
    if (hayAvalancha()) {
      console.error('[kofi] Demasiados avisos seguidos. Cortando sin tocar Firestore.');
      // 429 and not 500: it is the response that tells Ko-fi "not now, try
      // again", so a legitimate notice that fell right in the middle of an
      // avalanche wouldn't be lost.
      return res.status(429).send('Demasiadas peticiones');
    }

    // The `trim()` isn't cosmetic. The token is stored by hand, and storing it
    // from a text file drags along a trailing line break that is invisible
    // everywhere. Without this, the stored token and the one Ko-fi sends
    // wouldn't be equal, every notice would be rejected with a 401, and in the
    // console there would be not a hint of why: a correct token would be seen.
    const esperado = (process.env.KOFI_TOKEN || '').trim();
    if (!esperado) {
      // Deployed without the secret. Better to shout it in the log than to accept
      // any notice that arrives.
      console.error('[kofi] Falta el secreto KOFI_TOKEN. Ejecuta: firebase functions:secrets:set KOFI_TOKEN');
      return res.status(500).send('Sin configurar');
    }

    // Ko-fi sends a form with a single field, `data`, and inside that field
    // goes the real JSON.
    const crudo = req.body && req.body.data;
    if (!crudo) {
      console.warn('[kofi] Aviso sin campo `data`. Ignorado.');
      return res.status(400).send('Sin datos');
    }

    let pago;
    try {
      pago = typeof crudo === 'string' ? JSON.parse(crudo) : crudo;
    } catch (err) {
      console.warn('[kofi] El campo `data` no era JSON válido.');
      return res.status(400).send('Datos ilegibles');
    }

    if (!mismoToken(pago.verification_token, esperado)) {
      // Just enough is noted to know WHY it doesn't match without writing the
      // token anywhere: how many letters each has and whether the shape is that
      // of a Ko-fi identifier. With that, a token from another account (same
      // length) can be told apart from one cut off when pasting, from an extra
      // space, or from none arriving at all. A log is no place for a secret,
      // not even a piece of one.
      const recibido = typeof pago.verification_token === 'string' ? pago.verification_token : '';
      console.error('[kofi] Token incorrecto. Guardado:', esperado.length, 'letras; recibido:', recibido.length,
        '; misma longitud:', esperado.length === recibido.length,
        '; el recibido tiene forma de UUID:', /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(recibido),
        '; el guardado tiene forma de UUID:', /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(esperado));
      return res.status(401).send('No autorizado');
    }

    const correo = normalizaCorreo(pago.email);
    if (!correo) {
      // It happens with anonymous donations. It isn't a failure, and we must
      // respond that all went well: if an error is returned, Ko-fi retries the
      // same notice for days.
      console.warn('[kofi] Pago sin correo utilizable (¿donación anónima?). No se apunta a nadie.');
      return res.status(200).send('OK');
    }

    const ahora = admin.firestore.FieldValue.serverTimestamp();
    const ficha = {
      nivel: 'apoyo',
      nombre: typeof pago.from_name === 'string' ? pago.from_name.slice(0, 120) : 'Anónimo',
      origen: 'kofi',
      ultimoPago: ahora,
      ultimaTransaccion: typeof pago.kofi_transaction_id === 'string' ? pago.kofi_transaction_id : null,
      // The amount is stored as a record of what happened, not as a password:
      // claiming no longer asks for it (see `reclamacion.js`). It isn't shown
      // anywhere in the app.
      importe: R.normalizaImporte(pago.amount),
      moneda: typeof pago.currency === 'string' ? pago.currency.slice(0, 8) : null,
      // `desde` is only written if the document didn't exist yet. That way, whoever
      // donates a second time keeps the date of the first.
      desde: ahora,
    };

    try {
      const db = admin.firestore();
      const ref = db.collection('patrocinadores').doc(correo);
      // A transaction and not a plain `set(..., { merge: true })`, because the
      // original `desde` must be respected and for that we have to read first.
      // Ko-fi retries notices it doesn't get an answer to in time, so this path
      // is sometimes walked twice with the same payment; written like this,
      // repeating it changes nothing.
      await db.runTransaction(async (tx) => {
        const previo = await tx.get(ref);
        if (previo.exists) {
          const actualizacion = Object.assign({}, ficha);
          delete actualizacion.desde;
          tx.update(ref, actualizacion);
        } else {
          tx.set(ref, ficha);
        }
      });
      console.log('[kofi] Patrocinador apuntado:', correo);
    } catch (err) {
      // Here it is right to return an error: the payment is real and the failure
      // is ours, so we want Ko-fi to retry.
      console.error('[kofi] No se pudo escribir en Firestore:', err);
      return res.status(500).send('Error al guardar');
    }

    return res.status(200).send('OK');
  });

// =====================================================
// Claim a donation made with ANOTHER email
//
// The case: someone pays on Ko-fi with their Hotmail and signs in to Odinote
// with their Google. They are two emails and the crown doesn't reach them.
// Here they say which email they paid with and their Google email is noted too.
//
// This address IS public, and it isn't an oversight: it is called by the app,
// which is open source, so hiding it would be lying to ourselves. What
// protects it is that it demands a real Google session —an identifier signed
// by Google that the browser can't forge— and that the decision is made in
// `reclamacion.js`, not here.
// =====================================================

// Its own counter, separate from Ko-fi's: they are two different addresses and
// an avalanche on one must not shut down the other.
//
// The cap went up from 10 to 40 per minute when the app started to check by
// itself as soon as the email is typed. Before, each attempt was a button
// deliberately pressed; now a person who makes a typo and corrects it can use
// up three or four without noticing, and with the old cap the next one to
// arrive —another person, somewhere else— would get a "too many" they hadn't
// caused. Each call is ONE Firestore read, so 40 a minute is still peanuts
// compared to the 50,000 a day Google gives away.
var ventanaRecInicio = Date.now();
var ventanaRecCuenta = 0;

function hayAvalanchaReclamos() {
  var ahora = Date.now();
  if (ahora - ventanaRecInicio > 60 * 1000) {
    ventanaRecInicio = ahora;
    ventanaRecCuenta = 0;
  }
  ventanaRecCuenta++;
  return ventanaRecCuenta > 40;
}

exports.reclamarPatrocinio = functions
  .region('us-central1')
  .runWith({
    maxInstances: 1,

    // 512MB and not the 128 from before, and it isn't about memory: in
    // first-generation functions the CPU is tied to the chosen size —128MB give
    // 200MHz, 512MB give 800— and what is paid for here isn't memory, it's the
    // cold start. This function is called a few times a month, so the copy is
    // off almost all the time and EVERY claim eats that startup: loading
    // firebase-admin and verifying Google's signature at 200MHz is what turns a
    // three-second wait into a twenty-second one, with the person in front
    // looking at "Comprobando…" not knowing whether that is still alive.
    //
    // It is billed per gigabyte-second, so quadrupling the memory of something
    // that runs one second a month doesn't show on the bill: Google gives away
    // 400,000 GB-seconds a month and this uses less than one.
    memory: '512MB',
    timeoutSeconds: 15,
  })
  .https.onRequest(async (req, res) => {
    // The app is served from several places —github.io on the web, a local
    // server inside the desktop program—, so filtering by origin here would
    // be pointless. What decides who gets in is the Google session, not where
    // the request comes from.
    res.set('Access-Control-Allow-Origin', '*');
    res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.set('Access-Control-Max-Age', '3600');

    if (req.method === 'OPTIONS') return res.status(204).send('');
    if (req.method !== 'POST') return res.status(405).json({ motivo: 'metodo' });

    if (hayAvalanchaReclamos()) {
      console.error('[reclamar] Demasiadas reclamaciones seguidas. Cortando.');
      return res.status(429).json({ motivo: 'demasiadas' });
    }

    // The timings of each step are left in the log. Without this, "it takes a
    // long time" is all that's known, and you can't fix what you don't measure.
    var t0 = Date.now();

    var cabecera = req.get('Authorization') || '';
    var idToken = cabecera.indexOf('Bearer ') === 0 ? cabecera.slice(7) : '';
    if (!idToken) return res.status(401).json({ motivo: 'sin-sesion' });

    var sesion;
    try {
      sesion = await admin.auth().verifyIdToken(idToken);
    } catch (err) {
      console.warn('[reclamar] Identificador de sesión no válido.');
      return res.status(401).json({ motivo: 'sin-sesion' });
    }
    var tSesion = Date.now();

    var cuerpo = req.body || {};
    var correoPedido = R.normalizaCorreo(cuerpo.correo);
    if (!correoPedido) return res.status(400).json({ motivo: 'correo-invalido' });

    var db = admin.firestore();
    var refOrigen = db.collection('patrocinadores').doc(correoPedido);

    var ficha = null;
    try {
      var doc = await refOrigen.get();
      ficha = doc.exists ? doc.data() : null;
    } catch (err) {
      console.error('[reclamar] No se pudo leer la ficha:', err);
      return res.status(500).json({ motivo: 'error' });
    }
    var tFicha = Date.now();
    console.log('[reclamar] Tiempos: firma de Google', tSesion - t0, 'ms; lectura de la ficha', tFicha - tSesion, 'ms.');

    // The amount sent by old versions of the app is simply ignored: the decision
    // no longer looks at it, and returning an error over a spare field would
    // leave without a crown whoever hasn't updated.
    var veredicto = R.evalua(ficha, cuerpo.correo, sesion.email);
    if (!veredicto.ok) {
      // On purpose, from the outside, "it doesn't exist" and "the amount doesn't
      // match" are NOT distinguished: saying which of the two fails would turn
      // this into a way to find out who has donated. Inside it is noted.
      console.warn('[reclamar] Rechazada:', veredicto.motivo);
      var publicos = ['ya-reclamado', 'es-el-mismo', 'sin-sesion', 'correo-invalido'];
      var motivo = publicos.indexOf(veredicto.motivo) !== -1 ? veredicto.motivo : 'no-cuadra';
      return res.status(404).json({ motivo: motivo });
    }

    var ahora = admin.firestore.FieldValue.serverTimestamp();
    var refDestino = db.collection('patrocinadores').doc(veredicto.mio);

    try {
      await db.runTransaction(async (tx) => {
        // It is read again inside the transaction: between the read above and this
        // moment seconds can pass, and in those seconds someone else could have
        // claimed it. Without this, two people at once would walk away with the
        // same donation.
        var actual = await tx.get(refOrigen);
        if (!actual.exists || actual.data().reclamadoPor) {
          throw new Error('ya-reclamado');
        }
        tx.update(refOrigen, { reclamadoPor: veredicto.mio, reclamadoEn: ahora });
        tx.set(refDestino, {
          nivel: 'apoyo',
          origen: 'reclamado',
          nombre: actual.data().nombre || null,
          reclamadoDe: veredicto.correo,
          desde: ahora,
          ultimoPago: ahora,
        }, { merge: true });
      });
    } catch (err) {
      if (err && err.message === 'ya-reclamado') {
        return res.status(404).json({ motivo: 'ya-reclamado' });
      }
      console.error('[reclamar] No se pudo guardar:', err);
      return res.status(500).json({ motivo: 'error' });
    }

    console.log('[reclamar] Donación de', veredicto.correo, 'reclamada por', veredicto.mio,
      '— en total', Date.now() - t0, 'ms.');
    return res.status(200).json({ ok: true });
  });
