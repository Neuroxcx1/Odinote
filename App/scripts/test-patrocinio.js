// =====================================================
// Odinote — tests for src/patrocinio.js (the sponsor crown).
//
//   node scripts/test-patrocinio.js
//
// The question that matters here isn't "can it read the list?" but "in which
// cases is the crown taken from someone who paid for it?". A network failure,
// an ad blocker or an airplane aren't answers, and none of them must turn it
// off. The only one that can turn it off is Firestore saying no.
//
// The other front is the opposite: that the crown does NOT stay stuck to the
// machine. It belongs to an account. If someone signs out and another person
// signs in on that computer, the second inherits nothing.
// =====================================================

const path = require('path');
const P = require(path.join(__dirname, '..', 'src', 'patrocinio.js'));

let fallos = 0;
const check = (nombre, ok, extra) => {
  console.log(`${ok ? 'OK   ' : 'FALLA'} ${nombre}${extra ? ' — ' + extra : ''}`);
  if (!ok) fallos++;
};

// ── The doubles ──

// A fake localStorage, which also lets you see what was left written.
function almacenFalso(inicial) {
  const datos = Object.assign({}, inicial || {});
  return {
    getItem: (k) => (k in datos ? datos[k] : null),
    setItem: (k, v) => { datos[k] = String(v); },
    removeItem: (k) => { delete datos[k]; },
    _datos: datos,
  };
}

// A fake Firebase. `consultas` counts the times it went to the network, which
// is how it's checked that the memory avoids needless queries.
function firebaseFalso({ correo, anonimo, existe, falla }) {
  const consultas = { n: 0, ultimaRuta: null };
  const api = {
    auth: () => ({
      currentUser: correo ? { email: correo, isAnonymous: !!anonimo } : null,
    }),
    firestore: () => ({
      collection: (col) => ({
        doc: (id) => ({
          get: () => {
            consultas.n++;
            consultas.ultimaRuta = col + '/' + id;
            return falla
              ? Promise.reject({ code: 'unavailable' })
              : Promise.resolve({ exists: !!existe });
          },
        }),
      }),
    }),
  };
  api._consultas = consultas;
  return api;
}

// What a previous successful startup leaves written.
const recuerdo = (correo, activo, edadMs, avisado) => ({
  'odinote.patrocinio.v1': JSON.stringify({
    correo,
    activo,
    comprobadoEn: Date.now() - (edadMs || 0),
    avisado: !!avisado,
  }),
});

const sinRuido = async (fn) => {
  const antes = console.warn;
  console.warn = () => {};
  try { return await fn(); } finally { console.warn = antes; }
};

async function main() {

  // ── What's known without asking anyone ──
  {
    global.localStorage = almacenFalso(recuerdo('ana@gmail.com', true));
    global.firebase = firebaseFalso({ correo: 'ana@gmail.com', existe: true });

    check('la corona sale antes de preguntar nada, con lo del último arranque',
      P.activo() === true);

    check('el correo se compara en minúsculas, no como lo escribiera en PayPal',
      P.activo('ANA@Gmail.com ') === true);
  }

  // ── The crown belongs to the account, not the computer ──
  {
    global.localStorage = almacenFalso(recuerdo('ana@gmail.com', true));
    global.firebase = firebaseFalso({ correo: 'luis@gmail.com', existe: false });

    check('el siguiente que entre en este equipo NO hereda la corona',
      P.activo() === false);

    global.localStorage = almacenFalso(recuerdo('ana@gmail.com', true));
    P.olvida();
    check('cerrar sesión borra el recuerdo',
      global.localStorage.getItem('odinote.patrocinio.v1') === null);
  }

  // ── Without a Google account there is nothing to query ──
  {
    global.localStorage = almacenFalso(recuerdo('ana@gmail.com', true));
    global.firebase = firebaseFalso({ correo: 'ana@gmail.com', anonimo: true, existe: true });

    check('una sesión anónima (la de entrar en una sala sin cuenta) no da corona',
      (await P.comprueba()) === false);
    check('y ni siquiera va a preguntar: no tiene correo por el que preguntar',
      global.firebase._consultas.n === 0);

    global.firebase = firebaseFalso({ correo: null, existe: true });
    check('sin sesión ninguna, tampoco', (await P.comprueba()) === false);
  }

  // ── The case that gives all this meaning: the airplane ──
  {
    global.localStorage = almacenFalso(recuerdo('ana@gmail.com', true, 48 * 60 * 60 * 1000));
    global.firebase = firebaseFalso({ correo: 'ana@gmail.com', falla: true });

    const sigue = await sinRuido(() => P.comprueba());
    check('sin línea, quien ya tenía la corona la conserva', sigue === true);
    check('y el recuerdo se queda intacto, no se sobrescribe con un "no"',
      JSON.parse(global.localStorage._datos['odinote.patrocinio.v1']).activo === true);
  }

  {
    global.localStorage = almacenFalso({});
    global.firebase = firebaseFalso({ correo: 'nuevo@gmail.com', falla: true });
    check('sin línea y sin recuerdo previo, no se inventa una corona',
      (await sinRuido(() => P.comprueba())) === false);
  }

  // ── Firestore is the only one that can take it away ──
  {
    global.localStorage = almacenFalso(recuerdo('ana@gmail.com', true, 48 * 60 * 60 * 1000));
    global.firebase = firebaseFalso({ correo: 'ana@gmail.com', existe: false });

    check('si Firestore dice que ya no está, la corona se apaga',
      (await P.comprueba()) === false);
    check('se pregunta por el documento correcto',
      global.firebase._consultas.ultimaRuta === 'patrocinadores/ana@gmail.com',
      global.firebase._consultas.ultimaRuta);
  }

  // ── Don't spend quota asking what is already known ──
  {
    global.localStorage = almacenFalso(recuerdo('ana@gmail.com', true, 60 * 1000));
    global.firebase = firebaseFalso({ correo: 'ana@gmail.com', existe: true });

    check('con una respuesta de hace un minuto, se responde de memoria',
      (await P.comprueba()) === true);
    check('y no se toca la red', global.firebase._consultas.n === 0);

    check('forzando, sí se pregunta', (await P.comprueba({ forzar: true })) === true);
    check('y esta vez sí se ha ido a la red', global.firebase._consultas.n === 1);
  }

  {
    global.localStorage = almacenFalso(recuerdo('ana@gmail.com', true, 48 * 60 * 60 * 1000));
    global.firebase = firebaseFalso({ correo: 'ana@gmail.com', existe: true });
    await P.comprueba();
    check('pasado un día se vuelve a preguntar', global.firebase._consultas.n === 1);
  }

  // ── The one who just paid: a "no" expires quickly ──
  //
  // If a no lasted as long as a yes, someone who donates today might not see
  // the crown until tomorrow. That is exactly the moment it feels worst, so a
  // no is worth a quarter of an hour and not a day.
  {
    global.localStorage = almacenFalso(recuerdo('ana@gmail.com', false, 30 * 60 * 1000));
    global.firebase = firebaseFalso({ correo: 'ana@gmail.com', existe: true });
    check('un "no" de hace media hora se vuelve a preguntar (acaba de donar)',
      (await P.comprueba()) === true);
    check('y esta vez fue a la red', global.firebase._consultas.n === 1);
  }

  {
    global.localStorage = almacenFalso(recuerdo('ana@gmail.com', false, 5 * 60 * 1000));
    global.firebase = firebaseFalso({ correo: 'ana@gmail.com', existe: true });
    check('un "no" de hace cinco minutos todavía vale, no se pregunta',
      (await P.comprueba()) === false);
    check('y no se tocó la red', global.firebase._consultas.n === 0);
  }

  {
    global.localStorage = almacenFalso(recuerdo('ana@gmail.com', true, 30 * 60 * 1000));
    global.firebase = firebaseFalso({ correo: 'ana@gmail.com', existe: true });
    check('en cambio un "sí" de hace media hora NO se vuelve a preguntar',
      (await P.comprueba()) === true);
    check('quien ya tiene la corona no gasta cuota cada rato', global.firebase._consultas.n === 0);
  }

  // ── Thanks are given once, not on every startup ──
  {
    global.localStorage = almacenFalso({});
    global.firebase = firebaseFalso({ correo: 'ana@gmail.com', existe: true });

    await P.comprueba();
    check('la primera vez que aparece la corona, hay que dar las gracias',
      P.esNuevo() === true);

    P.marcaAvisado();
    check('ya dadas, no se repiten', P.esNuevo() === false);

    // Another startup the next day, with the same account and the same yes.
    const viejo = JSON.parse(global.localStorage._datos['odinote.patrocinio.v1']);
    viejo.comprobadoEn = Date.now() - 48 * 60 * 60 * 1000;
    global.localStorage._datos['odinote.patrocinio.v1'] = JSON.stringify(viejo);

    await P.comprueba();
    check('ni al día siguiente, aunque se vuelva a consultar',
      P.esNuevo() === false);
  }

  {
    // It left the list and came back: that does deserve thanks again.
    global.localStorage = almacenFalso(recuerdo('ana@gmail.com', false, 48 * 60 * 60 * 1000, true));
    global.firebase = firebaseFalso({ correo: 'ana@gmail.com', existe: true });
    await P.comprueba();
    check('quien vuelve a la lista después de salir, recibe las gracias de nuevo',
      P.esNuevo() === true);
  }

  // ── That none of this blows up where there is nowhere to store ──
  {
    delete global.localStorage;
    global.firebase = firebaseFalso({ correo: 'ana@gmail.com', existe: true });
    check('sin localStorage (modo privado), no se cae', P.activo() === false);
    check('y la consulta sigue funcionando', (await P.comprueba()) === true);
    P.olvida();
    P.marcaAvisado();
    check('olvidar y marcar tampoco se caen sin almacén', true);
  }

  console.log('');
  console.log(fallos === 0 ? 'Todo en orden.' : fallos + ' fallo(s).');
  process.exit(fallos === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('La prueba se rompió:', err);
  process.exit(1);
});
