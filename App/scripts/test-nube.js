// =====================================================
// Odinote — tests for src/nube.js (instant mode).
//
//   node scripts/test-nube.js
//
// The question that matters, and the same one that sank this code's previous
// version: when something arrives from the other side, is anything of mine lost?
//
// The answer has to be no on three fronts: my OTHER projects aren't even
// touched, what I just wrote isn't undone, and what goes up carries only the
// shared project and not the rest of my work.
// =====================================================

const path = require('path');
const N = require(path.join(__dirname, '..', 'src', 'nube.js'));

let fallos = 0;
const check = (nombre, ok, extra) => {
  console.log(`${ok ? 'OK   ' : 'FALLA'} ${nombre}${extra ? ' — ' + extra : ''}`);
  if (!ok) fallos++;
};
const copia = (o) => JSON.parse(JSON.stringify(o));

// A realistic state: the shared project, a board of its own, and ANOTHER
// project that is only mine and has nothing to do with all this.
const estado = () => ({
  compartido: {
    title: { es: 'Compartido', en: 'Shared' },
    items: [
      { id: 'n1', type: 'note', x: 10, y: 10, content: { es: 'hola', en: 'hi' } },
      { id: 'n2', type: 'note', x: 200, y: 10, content: { es: 'dos', en: 'two' } },
      { id: 'b1', type: 'board', canvasId: 'tablero' },
    ],
    connectors: [],
  },
  tablero: { title: { es: 'Dentro', en: 'Inside' }, items: [], connectors: [] },
  miProyecto: {
    title: { es: 'Solo mío', en: 'Mine only' },
    items: [{ id: 'secreto', type: 'note', content: { es: 'privado', en: 'private' } }],
    connectors: [],
  },
});

// ── What goes up ──
{
  const todo = estado();
  const subo = N.soloDelProyecto(todo, 'compartido');
  check('sube el proyecto y los tableros que cuelgan de él',
    !!subo.compartido && !!subo.tablero);
  check('NO sube mis otros proyectos', subo.miProyecto === undefined,
    Object.keys(subo).join(','));
  check('sin raíz no sube nada', Object.keys(N.soloDelProyecto(todo, null)).length === 0);
}

// ── The size cap ──
{
  const pequeno = estado();
  check('un proyecto normal cabe de sobra', N.cabe(pequeno), N.pesa(pequeno) + ' bytes');

  const gordo = { c: { title: {}, connectors: [], items: [
    { id: 'x', type: 'note', content: { es: 'a'.repeat(1000000), en: '' } },
  ] } };
  check('uno que se pasa del mega se detecta antes de subirlo', !N.cabe(gordo));
}

// ── Receiving without overwriting: THE IMPORTANT THING ──
{
  // The other one changes note n1. Meanwhile I've written in n2 and haven't
  // sent it yet. When their change arrives, both have to survive.
  const mios = estado();
  mios.compartido = { ...mios.compartido, items: mios.compartido.items.map(
    i => i.id === 'n2' ? { ...i, content: { es: 'MI TEXTO NUEVO', en: '' } } : i) };

  const ultimoRemoto = N.soloDelProyecto(estado(), 'compartido');   // the photo I've already seen
  const remoto = copia(ultimoRemoto);
  remoto.compartido.items = remoto.compartido.items.map(
    i => i.id === 'n1' ? { ...i, x: 999 } : i);

  const r = N.fusiona({ locales: mios, ultimoRemoto, remoto, raiz: 'compartido' });
  const n1 = r.lienzos.compartido.items.find(i => i.id === 'n1');
  const n2 = r.lienzos.compartido.items.find(i => i.id === 'n2');

  check('llega el cambio del otro', n1.x === 999);
  check('y NO se deshace lo que yo acababa de escribir',
    n2.content.es === 'MI TEXTO NUEVO', n2.content.es);
  check('mi otro proyecto sigue intacto',
    r.lienzos.miProyecto.items[0].content.es === 'privado');
}

{
  // The case that wiped disks: a snapshot arrives that contains only the shared
  // project. The rest of the state isn't even brushed.
  const mios = estado();
  const remoto = N.soloDelProyecto(estado(), 'compartido');
  const r = N.fusiona({ locales: mios, ultimoRemoto: remoto, remoto, raiz: 'compartido' });
  check('una foto sin cambios no toca nada', r.cambio === false && r.lienzos === mios);
  check('y mis otros proyectos siguen ahí', !!r.lienzos.miProyecto);
}

{
  // First time, with no previous snapshot: you catch up with what's there.
  const mios = estado();
  const remoto = copia(N.soloDelProyecto(estado(), 'compartido'));
  remoto.compartido.items.push({ id: 'n3', type: 'note', content: { es: 'del otro', en: '' } });

  const r = N.fusiona({ locales: mios, ultimoRemoto: null, remoto, raiz: 'compartido' });
  check('sin foto anterior se adopta lo que hay en el servidor',
    !!r.lienzos.compartido.items.find(i => i.id === 'n3'));
  check('y aun así mis otros proyectos no se tocan', !!r.lienzos.miProyecto);
}

{
  // Deleting travels too: if the other one throws away a note, it disappears here.
  const mios = estado();
  const ultimoRemoto = N.soloDelProyecto(estado(), 'compartido');
  const remoto = copia(ultimoRemoto);
  remoto.compartido.items = remoto.compartido.items.filter(i => i.id !== 'n1');

  const r = N.fusiona({ locales: mios, ultimoRemoto, remoto, raiz: 'compartido' });
  check('lo que el otro borra, se borra aquí',
    !r.lienzos.compartido.items.find(i => i.id === 'n1'));
  check('pero solo eso', !!r.lienzos.compartido.items.find(i => i.id === 'n2'));
}

// ── When to upload ──
{
  const a = N.soloDelProyecto(estado(), 'compartido');
  check('sin nada acordado antes, se sube', N.hayQueSubir(a, null) === true);
  check('si no ha cambiado nada, no se sube', N.hayQueSubir(a, copia(a)) === false);
  const b = copia(a);
  b.compartido.items[0].x = 77;
  check('si cambió algo, se sube', N.hayQueSubir(b, a) === true);
}

// ── Who can get in ──
{
  const proy = { collaborators: [{ id: 'Amiga@Gmail.com' }, { id: 'otro@gmail.com' }] };
  const c = N.correosDe(proy, 'Dueno@Gmail.com');
  check('el dueño va el primero y todo en minúsculas',
    c[0] === 'dueno@gmail.com' && c.indexOf('amiga@gmail.com') > 0, c.join(','));
  check('no se repiten', N.correosDe({ collaborators: [{ id: 'a@b.c' }] }, 'a@b.c').length === 1);
  check('sin colaboradores queda solo el dueño', N.correosDe({}, 'x@y.z').length === 1);
  check('sin nada no revienta', N.correosDe(null, null).length === 0);
}

console.log(fallos === 0 ? '\nTodo correcto.' : `\n${fallos} prueba(s) fallidas.`);
process.exit(fallos === 0 ? 0 : 1);
