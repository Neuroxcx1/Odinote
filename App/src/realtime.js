// =====================================================
// Odinote — live sessions (window.OdiRealtime)
//
// Two people working on the same canvas. Firebase is used ONLY so they can
// find each other: each one leaves their network address there, they read
// each other's, and from then on they talk directly between their two
// computers. Neither the text of a note nor a drawing goes through any
// server.
//
// The shape is a star: whoever opens the room is the center and the others
// connect to them, and they relay to the rest. With two or six people it is
// the simplest thing that works, and it leaves ONE good copy —the host's—
// which is the one saved to disk and to their Drive.
//
// Messages that travel over the channel:
//   { t:'ops',      ops:[...] }        canvas changes (see src/sync.js)
//   { t:'cursor',   x, y, lienzo }     where their mouse is
//   { t:'hola',     nombre }           whoever joins says what their name is
//   { t:'quienes',  lista:[...] }      who is here, what color and which role
//   { t:'proyecto', canvases, raiz }   the initial dump for whoever joins
//   { t:'expulsado' }                  the host has kicked you out of the room
//   { t:'trozo',    id, i, n, d }      a piece of any of the above
//   { t:'adios' }
// =====================================================
(function () {
  'use strict';

  const SERVIDORES_HIELO = [
    // Google's public STUN: it only serves so each side can find out their own
    // public address. It sees no byte of what is sent afterwards.
    //
    // There are five and not two: when one of them doesn't answer —it
    // happens, and more so on mobile—, the browser is left with no public
    // address to offer and the connection dies without anyone knowing why.
    // Asking several costs a few tiny packets and removes that point of failure.
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun3.l.google.com:19302' },
    { urls: 'stun:stun4.l.google.com:19302' },
  ];

  // Roles inside a room. They are handed out by whoever opened it.
  //
  //   editor — can touch the canvas; their changes are applied and relayed.
  //   lector — sees everything and sees the cursors, but changes nothing.
  //
  // The host's machine ALWAYS has the final word: even if someone tampered
  // with their copy of the program to send changes while being a reader, they
  // are dropped there before being applied and before being relayed to the
  // others.
  const ROLES = ['editor', 'lector'];

  // Can this person touch the canvas?
  //
  // It lives out here, standalone, so it can be tested without setting up half
  // a network connection. Whoever is not on the list can NOT: that is the case
  // of someone just kicked out whose last message arrives after the door has
  // already been closed on them.
  function puedeEditar(ficha) {
    if (!ficha) return false;
    if (ficha.anfitrion) return true;
    return ficha.rol !== 'lector';
  }

  // ── Splitting and reassembling a large message ──
  //
  // Standalone out here, and tested round trip in scripts/test-sala.js: the
  // bug they fix (images that never reached anyone) is the kind you only see
  // with two people and a photo, and that can't be tested by hand every time
  // this file is touched.
  function parteEnTrozos(texto, tamano, id) {
    const n = Math.max(1, Math.ceil(texto.length / tamano));
    const out = [];
    for (let i = 0; i < n; i++) {
      out.push({ t: 'trozo', id, i, n, d: texto.slice(i * tamano, (i + 1) * tamano) });
    }
    return out;
  }

  // Returns the whole message once no piece is missing, and null in the
  // meantime. `montones` is a Map kept by the receiver.
  function juntaTrozos(montones, m) {
    if (!m || m.t !== 'trozo' || !m.id || !(m.n > 0)) return null;
    let monton = montones.get(m.id);
    if (!monton) { monton = { partes: new Array(m.n), faltan: m.n }; montones.set(m.id, monton); }
    if (m.i < 0 || m.i >= monton.partes.length) return null;
    if (monton.partes[m.i] === undefined) {
      monton.partes[m.i] = m.d;
      monton.faltan--;
    }
    if (monton.faltan > 0) return null;
    montones.delete(m.id);
    return monton.partes.join('');
  }

  // Puts the handshake papers in the order they were written and marks as
  // stale the old offers of whoever sent more than one.
  //
  // Firestore delivers them unordered. Handling an old offer first and then
  // the good one would open a connection, kill it with the next one, and leave
  // the right answer traveling toward something that no longer existed: from
  // the other side it looked as if nobody had ever answered.
  function ordenaYFiltra(papeles) {
    const orden = (papeles || []).slice().sort((a, b) => (a.creadaEn || 0) - (b.creadaEn || 0));
    const ultima = new Map();
    orden.forEach(p => { if (p.tipo === 'oferta') ultima.set(p.de, p.id); });
    return orden.map(p => ({ ...p, rancia: p.tipo === 'oferta' && ultima.get(p.de) !== p.id }));
  }

  // Cursor colors. The host hands them out in order of arrival, so the same
  // person is the same color for EVERYONE in the room: that lets you say "the
  // blue cursor" by voice and be understood.
  const COLORES = [
    '#90B968', '#3D5A80', '#E6544F', '#955BA5',
    '#D88040', '#3CA59E', '#DDAF2C', '#E58AB8',
  ];

  // ── Expiry date, so the server sweeps away whatever is left loose ──
  //
  // A room nobody closes —the host shuts the laptop abruptly, the power goes
  // out, the battery dies— would stay there forever, and with it its signals,
  // which are the ones that really weigh.
  //
  // The program can NOT sweep them on its own: the rules deliberately forbid
  // asking for the list of rooms, because if they could be enumerated, the
  // six-letter code would stop being a key — you would just look at which
  // ones exist. So the cleanup is done by the server, which does see them
  // all, guided by this field (expiry policy in the Firebase console).
  //
  // It has to be a Firestore timestamp, not a number: the policy only
  // understands the "date and time" type and ignores anything else.
  const VIDA_SALA = 24 * 60 * 60 * 1000;   // one day: nobody has a longer session
  const VIDA_SENAL = 60 * 60 * 1000;       // one hour: the handshake takes seconds

  function caduca(ms) {
    return window.firebase.firestore.Timestamp.fromMillis(Date.now() + ms);
  }

  const ALFABETO = '23456789BCDFGHJKLMNPQRSTVWXYZ';   // no vowels or easily confused letters
  function nuevoCodigo(largo) {
    const n = largo || 6;
    let out = '';
    const bytes = new Uint8Array(n);
    (window.crypto || window.msCrypto).getRandomValues(bytes);
    for (let i = 0; i < n; i++) out += ALFABETO[bytes[i] % ALFABETO.length];
    return out;
  }

  function disponible() {
    return typeof window !== 'undefined' &&
           typeof window.firebase !== 'undefined' &&
           !!window.firebase.firestore &&
           typeof RTCPeerConnection !== 'undefined';
  }

  // Each participant needs an identifier. If they already signed in with
  // Google that one is used; if not, an anonymous session — which asks nobody
  // for an account and is what makes it possible to invite someone without a
  // Google account.
  async function identifica() {
    const auth = window.firebase.auth();
    if (auth.currentUser) return auth.currentUser.uid;
    const cred = await auth.signInAnonymously();
    return (cred && cred.user && cred.user.uid) || auth.currentUser.uid;
  }

  // ── A connection with another person ──
  function creaPar({ db, sala, miUid, otroUid, esAnfitrion, etiqueta, onCanal, onEstado }) {
    const pc = new RTCPeerConnection({ iceServers: SERVIDORES_HIELO });
    const senales = db.collection('salas').doc(sala).collection('senales');

    pc.onicecandidate = (ev) => {
      if (!ev.candidate) return;
      senales.add({
        de: miUid, para: otroUid, tipo: 'candidato',
        // The attempt's tag travels INSIDE the paper, next to the
        // address. That way the other side knows whether this address belongs
        // to the conversation they have open now or to one from ten minutes
        // ago.
        carga: JSON.stringify({ ...ev.candidate.toJSON(), intento: (etiqueta && etiqueta()) || null }),
        creadaEn: Date.now(),
        expiraEn: caduca(VIDA_SENAL),
      }).catch(() => {});
    };

    pc.onconnectionstatechange = () => {
      onEstado && onEstado(otroUid, pc.connectionState);
    };

    if (esAnfitrion) {
      // The guest opens the channel; the host receives it.
      pc.ondatachannel = (ev) => onCanal(ev.channel);
    } else {
      const canal = pc.createDataChannel('odinote', { ordered: true });
      onCanal(canal);
    }

    return pc;
  }

  // ── Session (valid for the host and for the guest) ──
  function creaSesion({ db, miUid, codigo, esAnfitrion, yo, callbacks }) {
    const cb = callbacks || {};
    const pares = new Map();      // uid -> { pc, canal }
    const pendientes = new Map(); // uid -> candidates that arrived ahead of time
    const roster = new Map();     // uid -> { uid, nombre, color, anfitrion, rol }
    const vetados = new Set();    // uid -> kicked out, they are not let in again
    // Tag of the connection attempt that is alive with each person. It serves
    // to tell the papers of THIS conversation apart from those left lying
    // around by a previous attempt (see «Papeles rancios» further down).
    const intentoDe = new Map();  // uid -> tag of the attempt in progress
    const ofertaDe = new Map();   // uid -> when their last offer was written
    let miIntento = null;         // the tag of MY attempt (as a guest)
    let anfitrionUid = null;      // whom I am calling (as a guest)
    let reintentos = 0;           // consecutive calls without managing to get in
    let reintentoT = null;
    // Which role whoever joins from now on gets. The host changes it before
    // giving out the code, to invite someone already as a reader.
    let rolNuevos = 'editor';
    let cerrada = false;
    const desuscribir = [];

    function anota(uid, datos) {
      if (!roster.has(uid)) {
        roster.set(uid, {
          uid,
          nombre: (datos && datos.nombre) || 'Invitado',
          color: COLORES[roster.size % COLORES.length],
          anfitrion: !!(datos && datos.anfitrion),
          // Whoever opens the room always edits; everyone else gets the role the
          // host has set at that moment.
          rol: (datos && datos.anfitrion) ? 'editor' : ((datos && datos.rol) || rolNuevos),
        });
      } else {
        const r = roster.get(uid);
        if (datos && datos.nombre) r.nombre = datos.nombre;
        if (datos && datos.rol) r.rol = datos.rol;
      }
      return roster.get(uid);
    }

    function lista() { return [...roster.values()]; }
    function rolDe(uid) {
      const r = roster.get(uid);
      return (r && r.rol) || 'editor';
    }

    // ── Sending over the channel: in pieces and in turns ──
    //
    // A data channel does NOT accept a message of any size: above the
    // connection's limit (256 KB in the best case, quite a bit less on some
    // phones) `send` throws, and here that was swallowed in an empty catch.
    //
    // And what weighs the most is precisely what people share: a pasted image
    // travels as `data:image/png;base64,…`, which is megabytes. Result: each
    // person saw their own images and nobody saw anyone else's — a shared
    // canvas where what was shared was the empty frames. Even worse, going over
    // the limit can close the whole channel, and from then on NOTHING arrived:
    // that is why the host's screen got stuck in an old state while the other
    // person kept working happily.
    //
    // Now everything large is split, and each person has their own queue with a
    // single thread draining it. The queue is not a luxury: without it, a note
    // move sent while an image is being split would sneak in ahead and arrive
    // before the node it refers to.
    const TROZO = 16 * 1024;        // characters per piece; fits in any channel
    const TOPE_BUZON = 1024 * 1024; // if the outgoing buffer goes over this, wait
    let contadorEnvios = 0;

    // Waits until the channel has room. Sending three megabytes at once fills
    // the browser's memory, and on a phone that means a dead tab.
    function esperaSitio(canal) {
      if (canal.bufferedAmount < TOPE_BUZON) return null;
      return new Promise(sigue => {
        const t = setInterval(() => {
          if (canal.readyState !== 'open' || canal.bufferedAmount < TOPE_BUZON) {
            clearInterval(t); sigue();
          }
        }, 30);
      });
    }

    async function bombea(par) {
      if (par.bombeando) return;
      par.bombeando = true;
      try {
        while (par.cola && par.cola.length) {
          const canal = par.canal;
          if (!canal || canal.readyState !== 'open') { par.cola.length = 0; break; }
          const texto = par.cola.shift();

          if (texto.length <= TROZO) {
            const sitio = esperaSitio(canal);
            if (sitio) await sitio;
            try { canal.send(texto); } catch (e) { break; }
            continue;
          }

          const id = 'e' + (++contadorEnvios) + Math.random().toString(36).slice(2, 7);
          for (const trozo of parteEnTrozos(texto, TROZO, id)) {
            if (canal.readyState !== 'open') break;
            const sitio = esperaSitio(canal);
            if (sitio) await sitio;
            try { canal.send(JSON.stringify(trozo)); } catch (e) { break; }
          }
        }
      } finally {
        par.bombeando = false;
      }
    }

    function enviaA(uid, mensaje) {
      const p = pares.get(uid);
      if (!p || !p.canal || p.canal.readyState !== 'open') return false;
      if (!p.cola) p.cola = [];
      // A cursor that arrives late is worth nothing.
      //
      // If there is a queue —for example, a three-megabyte image in progress—,
      // storing twenty mouse positions only makes the other person's pointer
      // shoot off later, replaying a path from half a minute ago.
      if (mensaje && mensaje.t === 'cursor' && p.cola.length) return true;
      let texto;
      try { texto = JSON.stringify(mensaje); } catch (e) { return false; }
      p.cola.push(texto);
      bombea(p);
      return true;
    }

    function envia(mensaje, excepto) {
      let n = 0;
      pares.forEach((_, uid) => { if (uid !== excepto && enviaA(uid, mensaje)) n++; });
      return n;
    }

    // ── And reassembling what arrives in pieces ──
    //
    // The pieces of one message arrive in order (the channel is ordered), but
    // they can come interleaved with those of another, so each pile is kept
    // under its tag until it is complete.
    function juntaTrozo(par, m) {
      if (!par.montones) par.montones = new Map();
      return juntaTrozos(par.montones, m);
    }

    function recibe(deUid, texto) {
      let m;
      try { m = JSON.parse(texto); } catch (e) { return; }
      if (!m || !m.t) return;

      // A piece of something larger: it is set aside until the whole message is
      // there and then handled as if it had arrived in one piece.
      if (m.t === 'trozo') {
        const par = pares.get(deUid);
        if (!par) return;
        const entero = juntaTrozo(par, m);
        if (entero) recibe(deUid, entero);
        return;
      }

      if (esAnfitrion) {
        // A reader doesn't write, and that is decided HERE.
        //
        // Putting the lock only on the other person's screen is not a lock:
        // the program is open source and their copy does whatever they want.
        // On the host's machine, on the other hand, it is the last word: if
        // their changes are neither applied nor relayed, they didn't happen.
        if (m.t === 'ops' && !puedeEditar(roster.get(deUid))) return;

        // Whoever joins says what their name is. Before, this message was received
        // and nothing was done with it, so in the room's list EVERYONE was
        // "Invitado" and there was no way to know who was being given
        // permission to edit or who was being kicked out.
        if (m.t === 'hola') {
          anota(deUid, { nombre: m.nombre });
          envia({ t: 'quienes', lista: lista() }, null);
          cb.onParticipantes && cb.onParticipantes(lista());
        }

        // The host is the center: what arrives from one person is passed on to the
        // others. Without this, with three people each would only see the host.
        if (m.t === 'ops' || m.t === 'cursor') envia({ ...m, de: deUid }, deUid);
      } else if (m.t === 'quienes') {
        // The guest also keeps the list, so they can ask about their own role
        // without depending on whoever is drawing it.
        roster.clear();
        (m.lista || []).forEach(p => roster.set(p.uid, p));
      }

      cb.onMensaje && cb.onMensaje(m, m.de || deUid);
    }

    function preparaCanal(uid, canal) {
      const par = pares.get(uid) || {};
      par.canal = canal;
      pares.set(uid, par);

      canal.onopen = () => {
        // Joined: the retry count goes back to zero, and if one was scheduled it
        // is cancelled.
        reintentos = 0;
        if (reintentoT) { clearTimeout(reintentoT); reintentoT = null; }
        cb.onEstado && cb.onEstado('conectado', uid);
        if (esAnfitrion) {
          // Whoever joins first receives the full picture of the project and then
          // only the changes.
          const foto = cb.pideProyecto && cb.pideProyecto();
          if (foto) enviaA(uid, { t: 'proyecto', ...foto });
          envia({ t: 'quienes', lista: lista() }, null);
          cb.onParticipantes && cb.onParticipantes(lista());
        } else {
          enviaA(uid, { t: 'hola', nombre: yo.nombre });
        }
      };
      canal.onmessage = (ev) => recibe(uid, ev.data);
      canal.onclose = () => {
        // Only if the channel being closed is still this person's.
        //
        // When rejoining with the same code, a new connection is opened while
        // the old one is still dying; when the old one closed, this notice
        // arrived late and deleted the NEW ENTRY. From then on the host could
        // send them nothing: neither the project nor the changes. The person
        // saw "connected successfully", stayed in their own canvas, and
        // everything they touched was lost. It was the same bug behind both
        // symptoms.
        const actual = pares.get(uid);
        if (!actual || actual.canal !== canal) return;
        pares.delete(uid);
        roster.delete(uid);
        cb.onEstado && cb.onEstado('desconectado', uid);
        if (esAnfitrion) {
          envia({ t: 'quienes', lista: lista() }, null);
          cb.onParticipantes && cb.onParticipantes(lista());
        } else {
          // The one feeding me has dropped. The session is not given up for lost:
          // it calls again (and there it finds out whether the room is still
          // open or the host has finished).
          programaReintento();
        }
      };
    }

    // ── What whoever opened the room can do ──
    //
    // These three things only take effect on the host's machine. If a guest
    // calls them nothing happens: it's not that their button is hidden, it's
    // that there is no such button.

    function ponRol(uid, rol) {
      if (!esAnfitrion || ROLES.indexOf(rol) < 0) return false;
      const r = roster.get(uid);
      if (!r || r.anfitrion) return false;
      r.rol = rol;
      envia({ t: 'quienes', lista: lista() }, null);
      cb.onParticipantes && cb.onParticipantes(lista());
      return true;
    }

    // The role the NEXT person to arrive will join with. It is decided before
    // handing out the code, which is when you know who you are giving it to.
    function ponRolNuevos(rol) {
      if (!esAnfitrion || ROLES.indexOf(rol) < 0) return false;
      rolNuevos = rol;
      return true;
    }

    async function expulsa(uid) {
      if (!esAnfitrion) return false;
      const r = roster.get(uid);
      if (!r || r.anfitrion) return false;
      // They are warned BEFORE cutting and given a moment so the warning can
      // get out over the wire. Closing the channel at the same instant leaves
      // the other person staring at a canvas that suddenly doesn't update,
      // not knowing whether they were kicked out or their wifi dropped.
      vetados.add(uid);
      enviaA(uid, { t: 'expulsado' });
      await new Promise(sigue => setTimeout(sigue, 200));
      const p = pares.get(uid);
      if (p) {
        try { p.canal && p.canal.close(); } catch (e) {}
        try { p.pc && p.pc.close(); } catch (e) {}
      }
      pares.delete(uid);
      pendientes.delete(uid);
      intentoDe.delete(uid);
      roster.delete(uid);
      envia({ t: 'quienes', lista: lista() }, null);
      cb.onParticipantes && cb.onParticipantes(lista());
      return true;
    }

    // ── Firestore signals ──
    const senales = db.collection('salas').doc(codigo).collection('senales');

    async function limpiaMisSenales() {
      try {
        const mias = await senales.where('de', '==', miUid).get();
        const lote = db.batch();
        mias.forEach(d => lote.delete(d.ref));
        await lote.commit();
      } catch (e) {}
    }

    // Papers already handled, so they aren't repeated when the sweep sees them again.
    const atendidas = new Set();
    const intentos = new Map();   // id -> how many times it has been attempted
    const enCurso = new Set();    // ids currently being handled

    // Papers from PREVIOUS attempts, thrown away before starting.
    //
    // An old answer applied to a new connection blows up ("wrong state"), and
    // since failures are now retried, it kept going around forever and
    // dragged the good answer down with it. Each attempt starts with a clean
    // table.
    async function tiraLoViejo() {
      try {
        const q = await senales.where('para', '==', miUid).get();
        if (q.empty) return;
        const lote = db.batch();
        q.forEach(d => lote.delete(d.ref));
        await lote.commit();
      } catch (e) {}
    }

    async function atiende(doc) {
      if (cerrada || atendidas.has(doc.id) || enCurso.has(doc.id)) return;
      // It is set aside BEFORE starting, not after.
      //
      // The live notice and the periodic sweep can see the same paper almost at
      // the same time. Marking it only when done, both got past the check and
      // handled it twice: two offers answered, two connections opened for the
      // same person, the second killing the first, and the good answer
      // arriving at a connection that was already closed ("wrong state:
      // stable"). That is why rejoining never worked.
      enCurso.add(doc.id);
      try {
        await manejaSenal(doc.data());
      } catch (e) {
        enCurso.delete(doc.id);
        // Three attempts and into the trash: a paper that can never be handled
        // (an answer from another connection, for example) must not stay stuck
        // clogging the queue of the ones that do work.
        const n = (intentos.get(doc.id) || 0) + 1;
        intentos.set(doc.id, n);
        if (n >= 3) {
          console.warn('[SALA] señal descartada tras 3 intentos', e);
          atendidas.add(doc.id);
          doc.ref.delete().catch(() => {});
          return;
        }
        // The paper is left where it is: the sweep will try again.
        //
        // Before, it was deleted no matter what. If writing the answer
        // failed —and the connection to Firebase drops by itself every so
        // often— the offer disappeared and nobody ever tried again: the guest
        // was left waiting forever. That was exactly what happened on
        // rejoining.
        console.warn('[SALA] no se pudo atender una señal, se reintentará', e);
        return;
      }
      atendidas.add(doc.id);
      doc.ref.delete().catch(() => {});
    }

    // The papers, in order and without the stale offers (see `ordenaYFiltra`).
    async function procesa(docs) {
      const porId = new Map();
      const fichas = docs.map(d => {
        porId.set(d.id, d);
        const dd = d.data() || {};
        return { id: d.id, tipo: dd.tipo, de: dd.de, creadaEn: dd.creadaEn };
      });
      for (const ficha of ordenaYFiltra(fichas)) {
        if (cerrada) return;
        const doc = porId.get(ficha.id);
        if (!doc) continue;
        if (ficha.rancia) {
          atendidas.add(doc.id);
          doc.ref.delete().catch(() => {});
          continue;
        }
        await atiende(doc);
      }
    }

    function escuchaSenales() {
      const off = senales.where('para', '==', miUid).onSnapshot(async (snap) => {
        const nuevos = [];
        snap.docChanges().forEach(cambio => {
          if (cambio.type === 'added') nuevos.push(cambio.doc);
        });
        if (nuevos.length) await procesa(nuevos);
      }, (err) => {
        cb.onError && cb.onError(err);
      });
      desuscribir.push(off);

      // Periodic sweep: a safety net for what the live notice didn't bring —
      // because handling it failed, or because the connection to Firebase
      // dropped and came back without reporting what happened in between.
      //
      // Every two seconds and not every four: this sweep decides how long an
      // offer takes to be handled AT MOST, and whoever is waiting to get in
      // pays that delay in full.
      const repaso = setInterval(async () => {
        if (cerrada) return;
        try {
          const q = await senales.where('para', '==', miUid).get();
          await procesa(q.docs);
        } catch (e) {}
      }, 2000);
      desuscribir.push(() => clearInterval(repaso));
    }

    // ── Stale papers ──
    //
    // The handshake papers are deleted once used, but whoever receives them
    // can't always delete them: the Firestore rules only allow deleting what
    // you wrote yourself. So on the second attempt to enter the same room, the
    // offer and the answer from the first were still there.
    //
    // And an old answer doesn't raise an error: it is a perfectly valid
    // connection description, just from another conversation. The browser
    // accepts it, takes it as good, and then both sides spend half an hour
    // calling addresses nobody answers anymore. From the phone that looks like
    // "the other person didn't respond in time" — and it was a lie: they had
    // responded, but the wrong answer was being handled.
    //
    // The cure is for each attempt to carry its tag and for everything that
    // doesn't carry it to be thrown away unseen.
    function etiquetaDe(otro) {
      return esAnfitrion ? (intentoDe.get(otro) || null) : miIntento;
    }

    async function manejaSenal(d) {
      const otro = d.de;
      let carga;
      try { carga = JSON.parse(d.carga); } catch (e) { return; }
      if (!carga) return;

      if (d.tipo === 'oferta' && esAnfitrion) {
        if (vetados.has(otro)) return;   // kicked out: they are not let in again
        // An offer older than the one already answered is garbage from the past.
        const cuando = d.creadaEn || 0;
        if (cuando && (ofertaDe.get(otro) || 0) > cuando) return;
        ofertaDe.set(otro, cuando);
        intentoDe.set(otro, carga.intento || null);

        // If this person already had a connection, it is closed before opening
        // another. Leaving the old one alive was what caused the race above.
        const previo = pares.get(otro);
        if (previo) {
          try { previo.canal && previo.canal.close(); } catch (e) {}
          try { previo.pc && previo.pc.close(); } catch (e) {}
          pares.delete(otro);
          pendientes.delete(otro);
        }
        anota(otro, {});
        const pc = creaPar({ db, sala: codigo, miUid, otroUid: otro, esAnfitrion: true,
          etiqueta: () => etiquetaDe(otro),
          onCanal: (c) => preparaCanal(otro, c),
          onEstado: (uid, est) => cb.onEstado && cb.onEstado(est, uid) });
        pares.set(otro, { ...(pares.get(otro) || {}), pc });
        await pc.setRemoteDescription({ type: carga.type, sdp: carga.sdp });
        const respuesta = await pc.createAnswer();
        await pc.setLocalDescription(respuesta);
        await senales.add({
          de: miUid, para: otro, tipo: 'respuesta',
          // The answer goes back with the SAME tag the offer carried: it is the
          // only way the other side has to recognize it as theirs.
          carga: JSON.stringify({ type: respuesta.type, sdp: respuesta.sdp, intento: carga.intento || null }),
          creadaEn: Date.now(),
          expiraEn: caduca(VIDA_SENAL),
        });
        apunta(`contestada la oferta de ${String(otro).slice(0, 6)}`);
        // A remote description now exists: the candidates that came early go in.
        await sueltaPendientes(otro);
        return;
      }

      if (d.tipo === 'respuesta' && !esAnfitrion) {
        if (carga.intento && miIntento && carga.intento !== miIntento) return;
        const par = pares.get(otro);
        if (par && par.pc) {
          // And already answered: a second answer on top of a connection that
          // already has one blows up with "wrong state" and is retried in vain.
          if (par.pc.remoteDescription) return;
          await par.pc.setRemoteDescription({ type: carga.type, sdp: carga.sdp });
          await sueltaPendientes(otro);
        }
        return;
      }

      if (d.tipo === 'candidato') {
        const mia = etiquetaDe(otro);
        if (carga.intento && mia && carga.intento !== mia) return;
        const limpio = { ...carga };
        delete limpio.intento;
        await agregaCandidato(otro, limpio);
      }
    }

    // ── Network candidates that arrive ahead of time ──
    //
    // Each side keeps announcing where it can be reached, and those notices
    // travel through Firebase in parallel with the offer and the answer. It is
    // normal for some to arrive BEFORE this side knows who it is talking to,
    // and the browser rejects them if there is no remote description yet.
    //
    // Before, they were silently discarded. On the first connection it didn't
    // matter because they arrived late and were redundant; on rejoining they
    // arrived all at once and the good ones were lost, so the connection died
    // in "failed" — and the person saw that they got in but nothing happened.
    // Now they are stored and delivered as soon as there is someone to give
    // them to.
    async function agregaCandidato(uid, candidato) {
      const par = pares.get(uid);
      if (!par || !par.pc) {
        pendientes.set(uid, (pendientes.get(uid) || []).concat([candidato]));
        return;
      }
      if (!par.pc.remoteDescription) {
        pendientes.set(uid, (pendientes.get(uid) || []).concat([candidato]));
        return;
      }
      try { await par.pc.addIceCandidate(candidato); } catch (e) {}
    }

    async function sueltaPendientes(uid) {
      const cola = pendientes.get(uid);
      if (!cola || !cola.length) return;
      pendientes.delete(uid);
      const par = pares.get(uid);
      if (!par || !par.pc) return;
      for (const c of cola) {
        try { await par.pc.addIceCandidate(c); } catch (e) {}
      }
    }

    // ── Calling again when it drops ──
    //
    // Until now there was NONE of this: as soon as the connection broke —a
    // wifi micro-outage, the phone switching antennas, the laptop sleeping for
    // two seconds— the session ended forever and you had to ask for the code
    // again. Hence the feeling that "it disconnects all the time": it wasn't
    // disconnecting more than normal, it's that no disconnection fixed itself.
    //
    // It calls again with growing waits, and before each attempt it checks
    // whether the room is still open. That tells apart the two things that
    // looked the same: the host finished (the room is gone: nothing to retry)
    // or the network dropped (the room is still there: keep trying).
    const ESPERAS = [1200, 2500, 5000, 9000, 15000];

    function anunciaCaida(motivo) {
      if (reintentoT) { clearTimeout(reintentoT); reintentoT = null; }
      cb.onEstado && cb.onEstado(motivo, anfitrionUid);
    }

    function programaReintento() {
      if (cerrada || esAnfitrion || reintentoT || !anfitrionUid) return;
      if (reintentos >= ESPERAS.length) { anunciaCaida('perdida'); return; }
      const espera = ESPERAS[reintentos++];
      cb.onEstado && cb.onEstado('reconectando', anfitrionUid);
      apunta(`conexión perdida; reintento ${reintentos} en ${espera}ms`);
      reintentoT = setTimeout(async () => {
        reintentoT = null;
        if (cerrada) return;
        try {
          const sala = await db.collection('salas').doc(codigo).get();
          if (!sala.exists) { apunta('la sala ya no existe: el anfitrión terminó'); anunciaCaida('terminada'); return; }
          const previo = pares.get(anfitrionUid);
          if (previo) {
            try { previo.canal && previo.canal.close(); } catch (e) {}
            try { previo.pc && previo.pc.close(); } catch (e) {}
            pares.delete(anfitrionUid);
            pendientes.delete(anfitrionUid);
          }
          await limpiaMisSenales();
          await arrancaComoInvitado(anfitrionUid);
          // If it doesn't open within fifteen seconds, try again.
          setTimeout(() => {
            if (cerrada) return;
            const p = pares.get(anfitrionUid);
            if (!p || !p.canal || p.canal.readyState !== 'open') programaReintento();
          }, 15000);
        } catch (e) {
          apunta('reintento fallido: ' + (e && e.message));
          programaReintento();
        }
      }, espera);
    }

    async function arrancaComoInvitado(uidAnfitrion) {
      anfitrionUid = uidAnfitrion;
      anota(uidAnfitrion, { anfitrion: true });
      // A new tag on every attempt: whatever the host answers from now on is
      // recognized by it, and anything from before is ignored.
      miIntento = nuevoCodigo(10);
      const pc = creaPar({ db, sala: codigo, miUid, otroUid: uidAnfitrion, esAnfitrion: false,
        etiqueta: () => miIntento,
        onCanal: (c) => preparaCanal(uidAnfitrion, c),
        onEstado: (uid, est) => {
          cb.onEstado && cb.onEstado(est, uid);
          // `failed` is final: the browser has already stopped trying on its own.
          // Without checking it here we had to wait for the channel to close,
          // and sometimes it never closes: it stays mute and open.
          if (est === 'failed') programaReintento();
        } });
      // Keeping whatever was already there: whoever invites creates the channel
      // INSIDE creaPar, so preparaCanal has already stored the channel here
      // before reaching this line. Writing a bare `{ pc }` erased it, and then
      // the guest received everything but couldn't send anything — the other
      // side never saw their changes or their cursor.
      pares.set(uidAnfitrion, { ...(pares.get(uidAnfitrion) || {}), pc });
      const oferta = await pc.createOffer();
      await pc.setLocalDescription(oferta);
      await senales.add({
        de: miUid, para: uidAnfitrion, tipo: 'oferta',
        carga: JSON.stringify({ type: oferta.type, sdp: oferta.sdp, intento: miIntento }),
        creadaEn: Date.now(),
        expiraEn: caduca(VIDA_SENAL),
      });
    }

    // Has the host answered yet? It is the boundary between «they didn't hear
    // me» and «they heard me but our networks can't see each other», which are
    // two different faults with different solutions.
    function hayRespuesta() {
      return [...pares.values()].some(p => p.pc && p.pc.remoteDescription);
    }

    async function cierra() {
      if (cerrada) return;
      cerrada = true;
      // Hanging up on purpose must not trigger the automatic retry.
      if (reintentoT) { clearTimeout(reintentoT); reintentoT = null; }
      envia({ t: 'adios' }, null);
      pares.forEach(p => { try { p.canal && p.canal.close(); } catch (e) {} try { p.pc && p.pc.close(); } catch (e) {} });
      pares.clear();
      roster.clear();
      desuscribir.forEach(f => { try { f(); } catch (e) {} });
      await limpiaMisSenales();
      if (esAnfitrion) {
        // The papers FIRST, THEN the room.
        //
        // Firestore doesn't delete in cascade: dropping the room document
        // leaves its signals subcollection alive and orphaned forever — in the
        // console you recognize them because the name appears in italics,
        // documents that don't exist but still hold things inside. And they are
        // precisely the ones that weigh: each signal carries up to 8 KB of
        // network description and a session generates dozens. The room itself
        // is a hundred and fifty bytes.
        //
        // In this star topology every signal is host↔guest, so between `de:yo`
        // and `para:yo` is EVERYTHING in the room: the host can leave it empty
        // by themselves.
        await barreSenales();
        try { await db.collection('salas').doc(codigo).delete(); } catch (e) {}
        // Picked up and stored: next time there is nothing left to pick up from this one.
        olvidaSala(codigo);
      }
      cb.onEstado && cb.onEstado('cerrada', null);
    }

    // Empties the room's subcollection. In batches, because `batch` allows 500
    // operations and a long session with several retries can go over that.
    async function barreSenales() {
      try {
        const q = await senales.get();
        if (q.empty) return;
        let lote = db.batch();
        let n = 0;
        for (const doc of q.docs) {
          lote.delete(doc.ref);
          if (++n % 400 === 0) { await lote.commit(); lote = db.batch(); }
        }
        if (n % 400 !== 0) await lote.commit();
      } catch (e) {
        // If any can't be deleted, the server's expiry policy will get rid of it
        // anyway.
      }
    }

    return {
      codigo, miUid, esAnfitrion,
      escuchaSenales, arrancaComoInvitado, anota, lista, tiraLoViejo,
      limpiaMisSenales, hayRespuesta,
      envia, enviaA, cierra,
      // Papers (they only do anything on the host's machine)
      ponRol, ponRolNuevos, expulsa,
      rolNuevos: () => rolNuevos,
      rolDe,
      miRol: () => rolDe(miUid),
      cuantos: () => pares.size,
      // So we can say what is happening when someone reports that "nothing
      // reaches them": it says whether the channel with each person is really open.
      diagnostico: () => [...pares.entries()].map(([uid, p]) => ({
        uid,
        canal: p.canal ? p.canal.readyState : 'sin canal',
        conexion: p.pc ? p.pc.connectionState : 'sin conexión',
        // `connectionState` doesn't exist in somewhat old mobile browsers, and
        // without it a network failure is never detected: the clock ran out.
        hielo: p.pc ? p.pc.iceConnectionState : 'sin conexión',
      })),
    };
  }

  // ── Does the browser let you talk to Firebase? ──
  //
  // Ad blockers (the ones built into Opera and Brave, uBlock, and the filters
  // of many routers) cut off firestore.googleapis.com because it comes from a
  // Google domain. The whole application works the same, but live sessions
  // don't: that is the route by which the two machines tell each other where
  // they are.
  //
  // Without this check the symptom was maddening — "connecting…" for
  // twenty-five seconds and a failure with no explanation — and there is no
  // way for anyone to guess that the blocker is to blame.
  async function compruebaPaso(db) {
    try {
      // An ordinary name: Firestore RESERVES identifiers that start and end with
      // a double underscore, and rejects the query with "invalid-argument" —
      // which here was read as "there is a blocker" and accused the browser of
      // something it wasn't doing.
      await db.collection('salas').doc('PRUEBADEPASO').get();
      return true;
    } catch (e) {
      // Only what smells like a cut network counts as blocking. A denied
      // permission or an invalid argument are something else and must not be
      // confused with it.
      return !(e && (e.code === 'unavailable' || e.code === 'internal' ||
                     String(e.message || '').includes('network')));
    }
  }

  // Trace of what happens while connecting.
  //
  // On a phone there are no devtools to open, so when the page comes from the
  // test server this goes out through the PC's console (see the /__log
  // mailbox in dev-server.js and `window.odiRemoteLog` in touch.js). It is
  // the difference between knowing which step it gets stuck on and going back
  // to "it doesn't work".
  function apunta(texto) {
    try {
      console.log('[SALA] ' + texto);
      if (typeof window !== 'undefined' && window.odiRemoteLog) window.odiRemoteLog('SALA', texto);
    } catch (e) {}
  }

  function resume(sesion) {
    try {
      return sesion.diagnostico()
        .map(p => `${p.uid.slice(0, 6)}: canal=${p.canal} conexión=${p.conexion} hielo=${p.hielo}`)
        .join(' | ') || 'sin nadie al otro lado';
    } catch (e) { return 'sin diagnóstico'; }
  }

  // Waits for something to happen, with an expiry time and a quick way out
  // for when it is already known that it won't happen.
  //
  // Returns 'ok', 'roto' (the failure condition was met) or 'tarde'. It never
  // throws: the caller decides what each outcome means.
  function espera({ condicion, falla, limite, paso }) {
    return new Promise((termina) => {
      const desde = Date.now();
      const tic = setInterval(() => {
        let fin = null;
        try {
          if (condicion()) fin = 'ok';
          else if (falla && falla()) fin = 'roto';
          else if (Date.now() - desde >= limite) fin = 'tarde';
        } catch (e) { fin = 'roto'; }
        if (fin) { clearInterval(tic); termina(fin); }
      }, paso || 200);
    });
  }

  // ── Public API ──
  // ── The rooms I left open last time ──
  //
  // When the session is closed properly, the host empties their signals and
  // deletes the room. The problem is the other way of ending: shutting the
  // laptop abruptly, running out of battery, the program crashing. Nothing is
  // executed then and the room stays forever.
  //
  // It can't be swept by searching: asking for the LIST of rooms is forbidden
  // on purpose, because being able to enumerate them would turn the
  // six-letter code into something that isn't a key. But there is no need to
  // search — I do know which ones are MINE, if I write them down. So they are
  // saved here when opened and, the next time this person opens a session,
  // the previous one's dishes are cleared away.
  //
  // It is the same thing a server-side expiry policy does, but without having
  // to go configure anything in any console.
  const MIS_SALAS = 'odinote.salas_abiertas';

  function apuntaSala(codigo) {
    try {
      const previas = JSON.parse(localStorage.getItem(MIS_SALAS) || '[]');
      if (previas.indexOf(codigo) === -1) previas.push(codigo);
      localStorage.setItem(MIS_SALAS, JSON.stringify(previas.slice(-20)));
    } catch (e) {}
  }

  function olvidaSala(codigo) {
    try {
      const previas = JSON.parse(localStorage.getItem(MIS_SALAS) || '[]');
      localStorage.setItem(MIS_SALAS, JSON.stringify(previas.filter(c => c !== codigo)));
    } catch (e) {}
  }

  async function recogeLoDeAyer(db, miUid) {
    let previas = [];
    try { previas = JSON.parse(localStorage.getItem(MIS_SALAS) || '[]'); } catch (e) {}
    if (!previas.length) return;
    for (const codigo of previas) {
      try {
        const senales = db.collection('salas').doc(codigo).collection('senales');
        const q = await senales.get();
        if (!q.empty) {
          const lote = db.batch();
          q.forEach(d => lote.delete(d.ref));
          await lote.commit();
        }
        await db.collection('salas').doc(codigo).delete();
      } catch (e) {
        // It can legitimately fail: if that session was anonymous, today's
        // identifier is a different one and the rules no longer let me touch
        // it. It is forgotten anyway — insisting every time a room is opened
        // would be worse.
      }
    }
    try { localStorage.removeItem(MIS_SALAS); } catch (e) {}
  }

  async function abreSala({ nombre, rol, callbacks }) {
    if (!disponible()) throw new Error('sin-soporte');
    const db = window.firebase.firestore();
    // The session FIRST: the rules require being identified to read anything,
    // so checking the route before that always gave "blocker", even with no
    // blocker at all.
    const miUid = await identifica();
    // And now for real: an ad blocker cuts Firebase and sessions can't even
    // start. It is detected without making anyone wait 25 seconds.
    if (!(await compruebaPaso(db))) throw new Error('bloqueador');

    // Before opening today's, the ones left over from other times are picked up.
    // It has no `await` on purpose: it is background cleanup and nobody has to
    // wait for it to start working.
    recogeLoDeAyer(db, miUid);

    const codigo = nuevoCodigo(6);

    await db.collection('salas').doc(codigo).set({
      anfitrion: miUid,
      creadaEn: Date.now(),
      expiraEn: caduca(VIDA_SALA),
      version: 1,
    });
    apuntaSala(codigo);

    const sesion = creaSesion({
      db, miUid, codigo, esAnfitrion: true,
      yo: { nombre: nombre || 'Anfitrión' },
      callbacks,
    });
    if (rol) sesion.ponRolNuevos(rol);
    sesion.anota(miUid, { nombre: nombre || 'Anfitrión', anfitrion: true });
    // Clean slate: papers from previous attempts out before listening.
    // Both directions, because the rules only allow deleting your own, and
    // what does the most harm is precisely what you yourself left written.
    await sesion.tiraLoViejo();
    await sesion.limpiaMisSenales();
    sesion.escuchaSenales();
    callbacks && callbacks.onParticipantes && callbacks.onParticipantes(sesion.lista());
    return sesion;
  }

  async function entraSala({ codigo, nombre, callbacks }) {
    if (!disponible()) throw new Error('sin-soporte');
    const db = window.firebase.firestore();
    // The session FIRST: the rules require being identified to read anything,
    // so checking the route before that always gave "blocker", even with no
    // blocker at all.
    const miUid = await identifica();
    // And now for real: an ad blocker cuts Firebase and sessions can't even
    // start. It is detected without making anyone wait 25 seconds.
    if (!(await compruebaPaso(db))) throw new Error('bloqueador');
    const limpio = String(codigo || '').trim().toUpperCase();

    const doc = await db.collection('salas').doc(limpio).get();
    if (!doc.exists) throw new Error('sala-no-existe');
    const uidAnfitrion = doc.data().anfitrion;
    if (uidAnfitrion === miUid) throw new Error('es-tu-propia-sala');

    const sesion = creaSesion({
      db, miUid, codigo: limpio, esAnfitrion: false,
      yo: { nombre: nombre || 'Invitado' },
      callbacks,
    });
    sesion.anota(miUid, { nombre: nombre || 'Invitado' });
    // Clean slate: papers from previous attempts out before listening.
    //
    // `limpiaMisSenales` is the important one of the two. It deletes the
    // offers this very device left in previous attempts, and it is THEY that
    // poisoned the next one: the host could handle the old one, answer a
    // connection that no longer existed, and leave this side waiting for an
    // answer that was never going to be for it.
    await sesion.limpiaMisSenales();
    await sesion.tiraLoViejo();
    sesion.escuchaSenales();
    const avisa = (paso) => {
      try { callbacks && callbacks.onProgreso && callbacks.onProgreso(paso); } catch (e) {}
    };
    avisa('llamando');
    apunta(`entrando en ${limpio}; el anfitrión es ${String(uidAnfitrion).slice(0, 6)}`);
    await sesion.arrancaComoInvitado(uidAnfitrion);
    apunta('oferta escrita, esperando respuesta');

    // It isn't said to be "connected" until the channel is truly open, and the
    // wait goes in TWO stretches with short clocks.
    //
    // Before, it was a single twenty-five-second wait for everything. It made
    // no difference whether the host had never answered or had answered and the
    // two networks couldn't see each other: the message was the same, said
    // nothing useful, and on a phone twenty-five seconds of staring at
    // "connecting…" are indistinguishable from a hung program. Now each stretch
    // has its own clock, its own on-screen notice and its own explanation when
    // it runs out.

    // Stretch 1: the host answers. If they have the room open this takes two
    // seconds; eight is plenty even going through the periodic sweep.
    avisa('esperando');
    if (await espera({ condicion: () => sesion.hayRespuesta(), limite: 8000 }) !== 'ok') {
      apunta('el anfitrión no contestó en 8s — ' + resume(sesion));
      await sesion.cierra();
      throw new Error('sin-respuesta');
    }
    apunta('respuesta recibida, enlazando redes');

    // Stretch 2: the two networks find each other. This one can truly fail
    // (routers that don't let traffic through, guest wifis that isolate their
    // devices), and as soon as the browser gives it up for lost it is cut
    // off: there is no reason to wait for the clock if the answer is already known.
    avisa('enlazando');
    const enlace = await espera({
      condicion: () => sesion.diagnostico().some(p => p.canal === 'open'),
      falla: () => sesion.diagnostico().some(p => p.conexion === 'failed' || p.hielo === 'failed'),
      limite: 12000,
    });
    if (enlace !== 'ok') {
      apunta(`las redes no se enlazaron (${enlace}) — ` + resume(sesion));
      await sesion.cierra();
      throw new Error('no-se-pudo-conectar');
    }
    apunta('canal abierto: dentro');
    return sesion;
  }

  const OdiRealtime = {
    disponible, abreSala, entraSala, nuevoCodigo,
    ROLES, COLORES, SERVIDORES_HIELO,
    // Standalone and testable from `scripts/test-sala.js`.
    puedeEditar, ordenaYFiltra, parteEnTrozos, juntaTrozos,
  };
  if (typeof window !== 'undefined') window.OdiRealtime = OdiRealtime;
  if (typeof module !== 'undefined' && module.exports) module.exports = OdiRealtime;
})();
