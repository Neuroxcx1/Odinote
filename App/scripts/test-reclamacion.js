// =====================================================
// Odinote — tests for functions/reclamacion.js
//
//   node scripts/test-reclamacion.js
//
// This decides whether someone gets another's crown, so there are two
// questions and neither is decoration:
//
//   1. Does it let through someone it shouldn't? An already claimed donation,
//      a session without an email, the email you've already signed in with:
//      all of that must be a no.
//
//   2. Does it leave out someone it should let in? This is the one that gets
//      forgotten, and it's what led to dropping the amount: people type their
//      email with capital letters or with a trailing space, and their donation
//      may be one of the old ones, recorded when how much was paid wasn't even stored.
//
// The amount no longer enters the decision, but `normalizaImporte` is still
// alive: it is what leaves the Ko-fi notice stored in the record, and there it
// does matter that "3", "3,00" and "$3.00" end up being the same.
// =====================================================

const path = require('path');
const R = require(path.join(__dirname, '..', '..', 'functions', 'reclamacion.js'));

let fallos = 0;
const check = (nombre, ok, extra) => {
  console.log(`${ok ? 'OK   ' : 'FALLA'} ${nombre}${extra ? ' — ' + extra : ''}`);
  if (!ok) fallos++;
};

// A donation exactly as the Ko-fi notice leaves it.
const donacion = (extra) => Object.assign({
  nivel: 'apoyo',
  nombre: 'Ana',
  origen: 'kofi',
  importe: '5.00',
  moneda: 'USD',
}, extra || {});

// ── The same thing written seven ways ──
{
  const casos = [
    ['5', '5.00'],
    ['5.00', '5.00'],
    ['5,00', '5.00'],
    ['  5.00  ', '5.00'],
    ['$5.00', '5.00'],
    ['5.00 USD', '5.00'],
    ['1.234,56', '1234.56'],
    ['1,234.56', '1234.56'],
    [5, '5.00'],
    [3.5, '3.50'],
  ];
  for (const [entra, sale] of casos) {
    check(`"${entra}" se entiende como ${sale}`, R.normalizaImporte(entra) === sale,
      String(R.normalizaImporte(entra)));
  }

  for (const basura of ['', '   ', 'hola', null, undefined, {}, '-3']) {
    check(`no se traga ${JSON.stringify(basura)}`, R.normalizaImporte(basura) === null);
  }
}

// ── Who can NOT claim ──
{
  check('una donación que no existe',
    R.evalua(null, 'otro@hotmail.com', 'yo@gmail.com').motivo === 'no-existe');

  check('una que ya reclamó otro',
    R.evalua(donacion({ reclamadoPor: 'primero@gmail.com' }), 'otro@hotmail.com', 'yo@gmail.com')
      .motivo === 'ya-reclamado');

  check('sin sesión de Google (sesión anónima, sin correo)',
    R.evalua(donacion(), 'otro@hotmail.com', null).motivo === 'sin-sesion');

  check('reclamando el correo con el que ya has entrado',
    R.evalua(donacion(), 'yo@gmail.com', 'yo@gmail.com').motivo === 'es-el-mismo');

  check('con un correo que no es un correo',
    R.evalua(donacion(), 'esto-no-vale', 'yo@gmail.com').motivo === 'correo-invalido');

  check('sin decir ningún correo',
    R.evalua(donacion(), '', 'yo@gmail.com').motivo === 'correo-invalido');

  check('una barra dentro del correo (partiría la ruta de Firestore)',
    R.evalua(donacion(), 'a/b@hotmail.com', 'yo@gmail.com').motivo === 'correo-invalido');
}

// ── Who CAN ──
{
  const v = R.evalua(donacion(), 'otro@hotmail.com', 'yo@gmail.com');
  check('el correo de la donación, sin más', v.ok === true, v.motivo);
  check('devuelve los dos correos ya normalizados',
    v.correo === 'otro@hotmail.com' && v.mio === 'yo@gmail.com');

  check('da igual cómo escriba el correo (mayúsculas y espacios)',
    R.evalua(donacion(), '  Otro@Hotmail.COM ', 'YO@gmail.com').ok === true);

  // The ones from before the amount was stored. With the old rule they were left
  // out over a piece of data that wasn't the payer's fault.
  check('una donación vieja, sin importe guardado',
    R.evalua(donacion({ importe: null }), 'otro@hotmail.com', 'yo@gmail.com').ok === true);

  // And the amount no longer decides anything: it's in the record as a note, but
  // claiming doesn't look at it.
  check('el importe guardado ya no hace de contraseña',
    R.evalua(donacion({ importe: '999.00' }), 'otro@hotmail.com', 'yo@gmail.com').ok === true);

  // Hotmail, Yahoo, whichever: nobody's provider is looked at here.
  for (const correo of ['a@hotmail.com', 'b@yahoo.es', 'c@proton.me', 'd@empresa.com.co']) {
    check(`vale un correo de ${correo.split('@')[1]}`,
      R.evalua(donacion(), correo, 'yo@gmail.com').ok === true);
  }
}

console.log('');
console.log(fallos === 0 ? 'Todo en orden.' : fallos + ' fallo(s).');
process.exit(fallos === 0 ? 0 : 1);
