// =====================================================
// Odinote — the decision on whether a claim is valid
//
// It lives in its own file and without depending on Firebase on purpose: it is
// the only part of all this that decides anything, and this way it can be
// tested for real with `node scripts/test-reclamacion.js`, with no cloud and
// no accounts.
//
// The problem it solves: someone donates on Ko-fi with their Hotmail email and
// then signs in to Odinote with their Google. They are two different emails,
// so the crown doesn't reach them. To fix it they say which email they paid
// with, and their Google one is noted too.
//
// ── Why the amount is no longer asked for ──
//
// It was asked for as proof: someone's email can be known, how much they
// donated can't. But that proof was eaten by the donors themselves. After
// three days nobody remembers whether it was 3 or 5, the receipt was deleted
// with the week's promotion, and Ko-fi charges in the payer's currency, so
// not even the number one remembers need be the one that was stored. The
// result was a door that mostly kept out those entitled to go through, who are
// precisely the only ones who were going to knock on it.
//
// How far this goes, stated plainly: whoever knows which email another person
// donated with can take their crown if they get there before them. It isn't a
// cryptographic lock and doesn't pretend to be — on the other side there is an
// ornament, not a paid feature. What still stands is that each donation is
// claimed only once: the second to arrive finds the door closed.
// =====================================================

(function () {
  'use strict';

  // Amounts arrive from different places and written in different ways: Ko-fi
  // sends "3.00", the person types "3", or "3,00" if they have a Spanish
  // keyboard, or "$3" if they copy from their receipt. They are all the same donation.
  function normalizaImporte(valor) {
    if (typeof valor === 'number') {
      return isFinite(valor) ? valor.toFixed(2) : null;
    }
    if (typeof valor !== 'string') return null;

    // The sign is discarded before cleaning, not after. If cleaned first, "-3"
    // would end up as "3" and pass as a donation of three: the filter below
    // eats the hyphen and with it the only sign that this number wasn't what
    // it claimed to be.
    if (valor.indexOf('-') !== -1) return null;

    var limpio = valor.trim().replace(/[^0-9.,]/g, '');
    if (!limpio) return null;

    // If it carries both, the last one is the decimal and the other separates thousands.
    if (limpio.indexOf(',') !== -1 && limpio.indexOf('.') !== -1) {
      limpio = limpio.lastIndexOf(',') > limpio.lastIndexOf('.')
        ? limpio.replace(/\./g, '').replace(',', '.')
        : limpio.replace(/,/g, '');
    } else if (limpio.indexOf(',') !== -1) {
      limpio = limpio.replace(',', '.');
    }

    var n = parseFloat(limpio);
    if (!isFinite(n) || n < 0) return null;
    return n.toFixed(2);
  }

  function normalizaCorreo(valor) {
    if (typeof valor !== 'string') return null;
    var limpio = valor.trim().toLowerCase();
    if (!limpio || limpio.length > 320) return null;
    if (limpio.indexOf('/') !== -1) return null;
    if (limpio.indexOf('@') === -1) return null;
    if (/^__.*__$/.test(limpio)) return null;
    return limpio;
  }

  // `ficha` is what is stored for that donation, or null if there is nothing.
  // It always returns a reason, because the caller above needs to know what to
  // tell the person: "I can't find that donation" is not the same as "that
  // donation was already claimed by someone".
  function evalua(ficha, correoPedido, correoDeSesion) {
    var correo = normalizaCorreo(correoPedido);
    if (!correo) return { ok: false, motivo: 'correo-invalido' };

    var mio = normalizaCorreo(correoDeSesion);
    if (!mio) return { ok: false, motivo: 'sin-sesion' };

    // Claiming the email you already signed in with makes no sense: if that
    // donation existed, you would already have the crown without doing anything.
    if (correo === mio) return { ok: false, motivo: 'es-el-mismo' };

    if (!ficha) return { ok: false, motivo: 'no-existe' };
    if (ficha.reclamadoPor) return { ok: false, motivo: 'ya-reclamado' };

    // Old donations, noted before the amount was stored, are now valid too.
    // Before they were left out over a piece of data that wasn't the payer's fault.
    return { ok: true, motivo: 'vale', correo: correo, mio: mio };
  }

  var Reclamacion = { evalua: evalua, normalizaImporte: normalizaImporte, normalizaCorreo: normalizaCorreo };
  if (typeof module !== 'undefined' && module.exports) module.exports = Reclamacion;
  if (typeof window !== 'undefined') window.Reclamacion = Reclamacion;
})();
