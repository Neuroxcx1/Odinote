// =====================================================
// Oddinote — vault layout tests
//
//   node scripts/test-boveda.js
//
// This decides which folder each project's notes and images end up in, so a
// failure here isn't a crooked button: it's a folder overwritten by another,
// or a project that shows up empty because its folder changed name on its
// own. The two questions:
//
//   1. Can two projects end up in the same folder? Never.
//   2. Does a project's folder change without anyone renaming it? Never.
// =====================================================

const fs = require('fs');
const path = require('path');
const B = require(path.join(__dirname, '..', 'boveda.js'));

let fallos = 0;
const check = (nombre, ok, extra) => {
  console.log(`${ok ? 'OK   ' : 'FALLA'} ${nombre}${extra ? ' — ' + extra : ''}`);
  if (!ok) fallos++;
};

// ── Names Windows accepts ──
{
  const casos = [
    ['Diana', 'Diana'],
    ['Aurora Studio — Showcase', 'Aurora Studio — Showcase'],
    ['Portfolio: Agosto/2026', 'Portfolio- Agosto-2026'],
    ['  con espacios  ', 'con espacios'],
    ['termina en punto.', 'termina en punto'],
    ['termina en espacio ', 'termina en espacio'],
    ['a<b>c:d"e|f?g*h', 'a-b-c-d-e-f-g-h'],
    ['CON', 'CON-'],
    ['lpt3', 'lpt3-'],
  ];
  for (const [entra, sale] of casos) {
    check(`"${entra}" → "${sale}"`, B.saneaNombre(entra) === sale, B.saneaNombre(entra));
  }
  check('un nombre kilométrico se recorta a 60',
    B.saneaNombre('x'.repeat(200)).length === 60, String(B.saneaNombre('x'.repeat(200)).length));
  check('lo que queda en nada devuelve nada', B.saneaNombre('///') === '---');
  check('vacío es vacío', B.saneaNombre('') === '' && B.saneaNombre(null) === '');
}

// ── The project name, however it comes ──
{
  check('nombre en dos idiomas', B.nombreLegible({ name: { es: 'Diana', en: 'Diana' } }) === 'Diana');
  check('nombre suelto', B.nombreLegible({ name: 'Suelto' }) === 'Suelto');
  check('sin nombre no revienta', B.nombreLegible({}) === '' && B.nombreLegible(null) === '');
  check('si falta el idioma pedido, tira del que haya',
    B.nombreLegible({ name: { en: 'Only English' } }, 'es') === 'Only English');
}

// ── One folder per project, and none shared ──
{
  const proyectos = [
    { id: 'proj-1788366801338-2299', name: { es: 'Diana' } },
    { id: 'proj-1788366801339-4471', name: { es: 'Diana' } },       // same name
    { id: 'proj-1788366801340-0002', name: { es: 'Aurora Studio' } },
    { id: 'proj-1788366801341-0003', name: { es: '' } },            // no name
    { id: 'proj-1788366801342-0004', name: { es: '???' } },
  ];
  const mapa = B.carpetasDeProyectos(proyectos);

  check('el primer "Diana" se queda con su nombre limpio', mapa['proj-1788366801338-2299'] === 'Diana', mapa['proj-1788366801338-2299']);
  check('el segundo "Diana" no pisa al primero',
    mapa['proj-1788366801339-4471'] !== mapa['proj-1788366801338-2299'], mapa['proj-1788366801339-4471']);
  check('y se distingue por su identificador', /Diana \(\w+\)/.test(mapa['proj-1788366801339-4471']), mapa['proj-1788366801339-4471']);
  check('un proyecto sin nombre tiene carpeta igual', !!mapa['proj-1788366801341-0003'], mapa['proj-1788366801341-0003']);

  const carpetas = Object.values(mapa).map(c => c.toLowerCase());
  check('ninguna carpeta se repite (ni cambiando mayúsculas)', new Set(carpetas).size === carpetas.length);

  // What really matters: calling twice gives the same result. If not, a
  // project's folder would change on its own between two saves and its images would be lost.
  const otraVez = B.carpetasDeProyectos(proyectos);
  check('dos llamadas seguidas dan lo mismo', JSON.stringify(mapa) === JSON.stringify(otraVez));

  // And adding a project at the end doesn't move the earlier ones.
  const conUnoMas = B.carpetasDeProyectos(proyectos.concat([{ id: 'proj-9', name: { es: 'Nuevo' } }]));
  check('añadir un proyecto no mueve las carpetas de los demás',
    proyectos.every(p => conUnoMas[p.id] === mapa[p.id]));
}

// ── Where a node's file is ──
{
  const casos = [
    ['media/foto.png', 'Diana', 'Diana/media/foto.png'],
    ['media/foto.png', null, 'media/foto.png'],
    ['Diana/media/foto.png', 'Diana', 'Diana/media/foto.png'],
    ['/vault-media/Diana/media/foto.png', 'Diana', 'Diana/media/foto.png'],
    ['/vault-media/media/foto.png', 'Diana', 'media/foto.png'],
    ['file:///D:/Documentos/Oddinote/media/foto.png', 'Diana', 'media/foto.png'],
    // An absolute path is always read as the old shared-pile one: new things are
    // never saved as absolute, and from the text you can't tell a project
    // folder from the vault's name.
    ['file:///D:/Documentos/Oddinote/Diana/media/foto.png', 'Diana', 'media/foto.png'],
    ['file:///D:/Mis%20Juegos/Oddinote/media/foto%20uno.png', null, 'media/foto uno.png'],
  ];
  for (const [src, carpeta, sale] of casos) {
    check(`"${src.slice(0, 46)}" → ${sale}`, B.relativoEnBoveda(src, carpeta) === sale, String(B.relativoEnBoveda(src, carpeta)));
  }
  for (const nada of ['data:image/png;base64,AAA', 'https://ejemplo.com/f.png', '', null, undefined]) {
    check(`no hay archivo para ${JSON.stringify(nada)}`, B.relativoEnBoveda(nada, 'Diana') === null);
  }
}

// ══════════════════════════════════════════════════════════
// And now against the real disk
// ══════════════════════════════════════════════════════════
//
// This part creates a fake vault in the system's temp folder, writes it,
// renames it and deletes it. It's the same thing the application does with
// people's notes, so it's tested with real files and not imitations.
{
  const os = require('os');
  const io = { fs, path, log: () => {} };
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'boveda-'));

  const proyecto = (id, nombre, canvasHijo) => ({ id, name: { es: nombre, en: nombre } });
  const datos = (proyectos, canvases) => ({ lang: 'es', theme: 'light', projects: proyectos, canvases: canvases || {} });

  // A project with a nested board, to check that the canvases inside travel with it.
  const canvases = {
    'p1': { items: [{ id: 'i1', type: 'board', canvasId: 'sub1' }] },
    'sub1': { items: [{ id: 'i2', type: 'note' }] },
    'p2': { items: [] },
    'suelto': { items: [] },   // nobody's: it must not end up in any project
  };
  const p1 = { id: 'p1', name: { es: 'Diana' } };
  const p2 = { id: 'p2', name: { es: 'Aurora Studio' } };

  // ── Primera escritura ──
  let hecho = B.escribeCarpetas(io, raiz, datos([p1, p2], canvases));
  check('escribe una carpeta por proyecto', hecho.escritos.length === 2, hecho.escritos.join(', '));
  check('la carpeta se llama como el proyecto', fs.existsSync(path.join(raiz, 'Diana', 'project.json')));
  check('y la del otro también', fs.existsSync(path.join(raiz, 'Aurora Studio', 'project.json')));

  const guardado = JSON.parse(fs.readFileSync(path.join(raiz, 'Diana', 'project.json'), 'utf-8'));
  check('el json lleva su proyecto', guardado.project && guardado.project.id === 'p1');
  check('y sus lienzos, incluido el tablero anidado',
    !!guardado.canvases.p1 && !!guardado.canvases.sub1, Object.keys(guardado.canvases).join(','));
  check('y NO los de otro proyecto', !guardado.canvases.p2 && !guardado.canvases.suelto);
  check('el idioma y el tema viajan como meta', guardado.meta && guardado.meta.lang === 'es');

  // ── A rename moves the folder with everything inside ──
  fs.mkdirSync(path.join(raiz, 'Diana', 'media'), { recursive: true });
  fs.writeFileSync(path.join(raiz, 'Diana', 'media', 'foto.png'), 'x');

  const p1b = { id: 'p1', name: { es: 'Diana la buena' } };
  hecho = B.escribeCarpetas(io, raiz, datos([p1b, p2], canvases));
  check('renombrar el proyecto renombra su carpeta', hecho.renombrados.length === 1, JSON.stringify(hecho.renombrados));
  check('la carpeta vieja ya no está', !fs.existsSync(path.join(raiz, 'Diana')));
  check('la imagen viajó con ella', fs.existsSync(path.join(raiz, 'Diana la buena', 'media', 'foto.png')));
  check('y no se dejó un json huérfano', fs.existsSync(path.join(raiz, 'Diana la buena', 'project.json')));

  // ── A deleted project takes its folder with it ──
  hecho = B.escribeCarpetas(io, raiz, datos([p2], canvases));
  check('se retira la carpeta del proyecto eliminado', hecho.retirados.length === 1, JSON.stringify(hecho.retirados));
  check('ya no está en el disco', !fs.existsSync(path.join(raiz, 'Diana la buena')));
  check('y el que sigue vivo no se toca', fs.existsSync(path.join(raiz, 'Aurora Studio', 'project.json')));

  // ── What isn't ours is NEVER touched ──
  fs.mkdirSync(path.join(raiz, 'Mis cosas'), { recursive: true });
  fs.writeFileSync(path.join(raiz, 'Mis cosas', 'apuntes.txt'), 'no me borres');
  fs.mkdirSync(path.join(raiz, 'media'), { recursive: true });
  fs.writeFileSync(path.join(raiz, 'media', 'vieja.png'), 'x');

  B.escribeCarpetas(io, raiz, datos([p2], canvases));
  check('una carpeta ajena sigue ahí', fs.existsSync(path.join(raiz, 'Mis cosas', 'apuntes.txt')));
  check('el montón de imágenes de antes sigue ahí', fs.existsSync(path.join(raiz, 'media', 'vieja.png')));

  // ── If the new name is taken, nothing is overwritten ──
  fs.mkdirSync(path.join(raiz, 'Ocupada'), { recursive: true });
  fs.writeFileSync(path.join(raiz, 'Ocupada', 'algo.txt'), 'mío');
  const p2b = { id: 'p2', name: { es: 'Ocupada' } };
  B.escribeCarpetas(io, raiz, datos([p2b], canvases));
  check('no se pisa una carpeta que ya existía', fs.readFileSync(path.join(raiz, 'Ocupada', 'algo.txt'), 'utf-8') === 'mío');

  // ── And what was written can be read back ──
  const leido = B.leeCarpetas(io, raiz);
  check('lo escrito se lee de vuelta', !!leido && leido.projects.length >= 1, leido ? String(leido.projects.length) : 'null');

  fs.rmSync(raiz, { recursive: true, force: true });
}

// ── A board that becomes a project with another's name ──
//
// The user's case: "New board" already existed, the converted board was also
// called that and, being first in the list, kept the clean name. The other's
// folder was renamed on save and the new project got a fresh empty one: its
// image came out blank. Now, when writing, each project pulls from another
// folder the files it uses and doesn't have.
{
  const io = { fs, path, log: () => {} };
  const os = require('os');
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'boveda-choque-'));
  const viejo = { id: 'pv', name: { es: 'New board' } };
  const origen = { id: 'po', name: { es: 'Origen' } };
  B.escribeCarpetas(io, raiz, { projects: [viejo, origen], canvases: {
    pv: { items: [] },
    po: { items: [{ id: 't', type: 'board', canvasId: 'b1' }] },
    b1: { items: [{ id: 'i1', type: 'image', src: 'media/foto_abc123.png' }] },
  } });
  fs.mkdirSync(path.join(raiz, 'Origen', 'media'), { recursive: true });
  fs.writeFileSync(path.join(raiz, 'Origen', 'media', 'foto_abc123.png'), 'png');
  // The board becomes a project: it comes out first and is named like the old one.
  const nuevo = { id: 'pn', name: { es: 'New board' } };
  const canvases2 = { pv: { items: [] }, po: { items: [] }, pn: { items: [{ id: 'i1', type: 'image', src: 'media/foto_abc123.png' }] } };
  const hecho = B.escribeCarpetas(io, raiz, { projects: [nuevo, viejo, origen], canvases: canvases2 });
  check('el proyecto nuevo se queda el nombre limpio', B.carpetasDeProyectos([nuevo, viejo, origen]).pn === 'New board');
  check('y su imagen está en SU carpeta', fs.existsSync(path.join(raiz, 'New board', 'media', 'foto_abc123.png')), JSON.stringify(hecho));
  check('se trajo una', hecho.traidos === 1, String(hecho.traidos));
  check('la del proyecto de origen sigue en su sitio', fs.existsSync(path.join(raiz, 'Origen', 'media', 'foto_abc123.png')));
  check('buscaMedio la encuentra en la carpeta de otro proyecto', B.buscaMedio(io, raiz, 'Nadie/media/foto_abc123.png') !== null);
  check('buscaMedio no se sale de la bóveda', B.buscaMedio(io, raiz, '../fuera/media/x.png') === null);
  check('una segunda escritura no copia nada más',
    B.escribeCarpetas(io, raiz, { projects: [nuevo, viejo, origen], canvases: canvases2 }).traidos === 0);
  const med = B.mediosDeLienzos({ c: { items: [
    { id: 'g', type: 'galeria', fotos: [{ id: 'f', src: 'media/galeria_f.webp' }] },
    { id: 'col', type: 'column', children: [{ id: 'h', src: 'media/hijo.png' }] },
    { id: 'x', src: 'media/../../malo.png' },
  ] } });
  check('cuenta las fotos de galería y los hijos de columna, y no lo que sube de carpeta',
    med.sort().join(',') === 'galeria_f.webp,hijo.png', med.join(','));
  fs.rmSync(raiz, { recursive: true, force: true });
}

// ── What the data bot found (17/10) ──
{
  const os = require('os');
  const io = { fs, path, log: () => {} };
  const p = (id, nombre) => ({ id, name: { es: nombre, en: nombre } });
  const datos = (proyectos, canvases) => ({ lang: 'es', projects: proyectos, canvases: canvases || {} });
  const nota = (id, texto) => ({ items: [{ id: 'n-' + id, type: 'note', text: texto }] });
  const textoDe = (raiz, carpeta, id) => JSON.parse(fs.readFileSync(path.join(raiz, carpeta, 'project.json'), 'utf-8')).canvases[id].items[0].text;
  const carpetasCon = (raiz) => B.carpetasConProyecto(io, raiz);

  // 1. Retiring doesn't delete: it goes to .retirados, with its json and images.
  {
    const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'boveda-retira-'));
    B.escribeCarpetas(io, raiz, datos([p('a', 'Uno'), p('b', 'Dos')], { a: nota('a', 'x'), b: nota('b', 'y') }));
    fs.mkdirSync(path.join(raiz, 'Dos', 'media'), { recursive: true });
    fs.writeFileSync(path.join(raiz, 'Dos', 'media', 'foto.png'), 'png');
    const hecho = B.escribeCarpetas(io, raiz, datos([p('a', 'Uno')], { a: nota('a', 'x') }));
    const ret = fs.readdirSync(path.join(raiz, B.RETIRADOS));
    check('un proyecto borrado se retira, no se borra', hecho.retirados.includes('Dos') && !fs.existsSync(path.join(raiz, 'Dos')) && ret.length === 1, ret.join(','));
    check('y en .retirados sigue su json y su imagen', fs.existsSync(path.join(raiz, B.RETIRADOS, ret[0], 'project.json')) && fs.existsSync(path.join(raiz, B.RETIRADOS, ret[0], 'media', 'foto.png')));
    check('.retirados no se lee como un proyecto', B.leeCarpetas(io, raiz).projects.length === 1);

    // 2. An empty list (a failed read) retires nothing.
    const vacio = B.escribeCarpetas(io, raiz, datos([], {}));
    check('una lista sin proyectos no retira ninguna carpeta', vacio.retirados.length === 0 && fs.existsSync(path.join(raiz, 'Uno', 'project.json')));
  }

  // 3. The bot's "twin": two «Doble», the one with the clean name is deleted,
  // the other is edited, and when reading one must come out, with the latest.
  {
    const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'boveda-gemelo-'));
    const A = p('proj-a8618', 'Doble'), Bp = p('proj-b0001', 'Doble');
    B.escribeCarpetas(io, raiz, datos([A], { [A.id]: nota('a', 'v1') }));
    // B is new and goes first in the list: it keeps the clean name.
    B.escribeCarpetas(io, raiz, datos([Bp, A], { [A.id]: nota('a', 'v1'), [Bp.id]: nota('b', 'B') }));
    const antes = carpetasCon(raiz).map(c => c.carpeta + '=' + c.id).sort().join(' | ');
    // B is deleted for good and A is edited.
    B.escribeCarpetas(io, raiz, datos([A], { [A.id]: nota('a', 'v3') }));
    const despues = carpetasCon(raiz);
    const deA = despues.filter(c => c.id === A.id);
    check('borrado el otro, el proyecto queda en UNA carpeta', deA.length === 1, despues.map(c => c.carpeta + '=' + c.id).join(' | ') + ' (antes: ' + antes + ')');
    check('y es la del nombre limpio', deA.length === 1 && deA[0].carpeta === 'Doble', deA.map(c => c.carpeta).join(','));
    const leido = B.leeCarpetas(io, raiz);
    check('al leer sale una vez y con lo último', leido.projects.length === 1 && leido.canvases[A.id].items[0].text === 'v3', leido.projects.length + ' · ' + (leido.canvases[A.id] && leido.canvases[A.id].items[0].text));
  }

  // 4. A vault that ALREADY has twins (from before this fix): when reading the
  // most recent folder wins, and the next write retires the old one.
  {
    const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'boveda-gemelos-viejos-'));
    const A = p('proj-zz77', 'Rico');
    const escribe = (carpeta, texto, cuando) => {
      fs.mkdirSync(path.join(raiz, carpeta), { recursive: true });
      const f = path.join(raiz, carpeta, 'project.json');
      fs.writeFileSync(f, JSON.stringify({ meta: {}, project: A, canvases: { [A.id]: nota('a', texto) } }));
      fs.utimesSync(f, cuando, cuando);
    };
    escribe('Rico', 'nuevo', new Date(Date.now() - 1000));
    escribe('CON-', 'viejo', new Date(Date.now() - 86400000));
    const leido = B.leeCarpetas(io, raiz);
    check('dos carpetas del mismo proyecto: se lee una, la más reciente', leido.projects.length === 1 && leido.canvases[A.id].items[0].text === 'nuevo', leido.projects.length + ' · ' + leido.canvases[A.id].items[0].text);
    B.escribeCarpetas(io, raiz, datos([A], leido.canvases));
    const quedan = carpetasCon(raiz).map(c => c.carpeta);
    check('y al guardar, la copia vieja se retira', quedan.length === 1 && quedan[0] === 'Rico' && fs.readdirSync(path.join(raiz, B.RETIRADOS)).length === 1, quedan.join(','));
  }

  // 4b. A save with an empty or incomplete folder map (the last-minute save on
  // close did it, with a map from the first render) retires no folder as an «old copy».
  {
    const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'boveda-mapa-vacio-'));
    const ps = [p('a1', 'Uno'), p('b2', 'Dos'), p('c3', 'Tres')];
    const cs = { a1: nota('a1', 'x'), b2: nota('b2', 'y'), c3: nota('c3', 'z') };
    B.escribeCarpetas(io, raiz, datos(ps, cs));
    const vacio = B.escribeCarpetas(io, raiz, datos(ps, cs), {});
    const medio = B.escribeCarpetas(io, raiz, datos(ps, cs), { a1: 'Uno' });
    check('con el mapa vacío no se retira ninguna carpeta', vacio.retirados.length === 0 && carpetasCon(raiz).length === 3, vacio.retirados.join(','));
    check('con el mapa a medias tampoco', medio.retirados.length === 0 && carpetasCon(raiz).length === 3, medio.retirados.join(','));
  }

  // 5. What's in .retirados older than 30 days is deleted; recent stuff isn't.
  {
    const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'boveda-limpia-'));
    const dir = path.join(raiz, B.RETIRADOS);
    fs.mkdirSync(path.join(dir, 'viejo'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'nuevo'), { recursive: true });
    const hace40 = new Date(Date.now() - 40 * 86400000);
    fs.utimesSync(path.join(dir, 'viejo'), hace40, hace40);
    const n = B.limpiaRetirados(io, raiz);
    check('.retirados: se borra lo de más de 30 días y se queda lo reciente', n === 1 && !fs.existsSync(path.join(dir, 'viejo')) && fs.existsSync(path.join(dir, 'nuevo')));
  }
  // 6. Only what changes is written: a second identical save touches nothing,
  // one with a changed project writes only that one, changing only the view
  // rewrites none, and a project.json touched from outside is written again.
  {
    const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'boveda-iguales-'));
    const cv = { a: { items: [{ id: 'n1', type: 'note' }] }, b: { items: [] } };
    const pa = { id: 'a', name: { es: 'Alfa' } }, pb = { id: 'b', name: { es: 'Beta' } };
    const d = (canv, extra) => Object.assign({ lang: 'es', theme: 'light', projects: [pa, pb], canvases: canv }, extra || {});
    const h1 = B.escribeCarpetas(io, raiz, d(cv));
    const h2 = B.escribeCarpetas(io, raiz, d(cv));
    check('un guardado igual no reescribe ningún proyecto', h1.escritos.length === 2 && h2.escritos.length === 0 && h2.iguales.length === 2, JSON.stringify(h2));
    const h3 = B.escribeCarpetas(io, raiz, d(cv, { view: { kind: 'canvas', projectId: 'a' } }));
    check('cambiar solo la vista tampoco', h3.escritos.length === 0, JSON.stringify(h3));
    const cv2 = { a: { items: [{ id: 'n1', type: 'note', content: { es: 'hola' } }] }, b: { items: [] } };
    const h4 = B.escribeCarpetas(io, raiz, d(cv2));
    check('un proyecto cambiado se escribe, solo ese', h4.escritos.length === 1 && h4.escritos[0] === 'Alfa', JSON.stringify(h4));
    const leido = JSON.parse(fs.readFileSync(path.join(raiz, 'Alfa', 'project.json'), 'utf-8'));
    check('y lleva lo nuevo', leido.canvases.a.items[0].content && leido.canvases.a.items[0].content.es === 'hola');
    fs.writeFileSync(path.join(raiz, 'Beta', 'project.json'), '{"roto": true}');
    const h5 = B.escribeCarpetas(io, raiz, d(cv2));
    check('un project.json tocado por fuera se vuelve a escribir', h5.escritos.length === 1 && h5.escritos[0] === 'Beta', JSON.stringify(h5));
  }
}

// ── Sorting the media (18/10) ──
//
// The user's case: every image uploaded to Drive ended up twice on disk
// (the project's, which the node forgot, and another downloaded from Drive to
// the shared 'media'), and «Abrir la carpeta» led to the general folder.
{
  const os = require('os');
  const io = { fs, path, log: () => {} };
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'boveda-ordena-'));
  const pon = (rel, contenido, haceMs) => {
    const r = path.join(raiz, rel);
    fs.mkdirSync(path.dirname(r), { recursive: true });
    fs.writeFileSync(r, contenido);
    if (haceMs) { const t = new Date(Date.now() - haceMs); fs.utimesSync(r, t, t); }
  };
  const DIA = 86400000;
  const h16 = (c) => c.repeat(16);
  const pA = { id: 'pa', name: { es: 'Cliclone' } };
  const pB = { id: 'pb', name: { es: 'Diana' } };
  const canvases = {
    pa: { items: [
      // The image uploaded to Drive: its copy on this machine is the one downloaded to the shared pile.
      { id: 'it-1', type: 'image', src: 'https://lh3.googleusercontent.com/d/x1', srcLocal: 'media/cloud_it-1_' + h16('a') + '.png' },
      // A regular image, stored in the project's folder.
      { id: 'it-2', type: 'image', src: 'media/media_it-2_' + h16('b') + '.png' },
      // One used by both projects, in the shared pile.
      { id: 'it-3', type: 'image', src: 'media/compartida.png' },
      // A Drive one that forgot its copy: the file carries its id.
      { id: 'it-4', type: 'image', src: 'https://lh3.googleusercontent.com/d/x4' },
      // A replaced one: it has its copy, and the old version carries its id.
      { id: 'it-7', type: 'image', src: 'https://lh3.googleusercontent.com/d/x7', srcLocal: 'media/cloud_it-7_' + h16('7') + '.png' },
      // One that only has the Drive version, with its original kept separately.
      { id: 'it-8', type: 'image', src: 'https://lh3.googleusercontent.com/d/x8', srcLocal: 'media/cloud_it-8_' + h16('8') + '.png' },
      // One with its original, and another old original from before it was replaced.
      { id: 'it-9', type: 'image', src: 'media/media_it-9_' + h16('9') + '.png' },
      // An older kind, with the full path and a space in the name.
      { id: 'it-5', type: 'image', src: 'file:///D:/Odinote/media/con%20espacio.png' },
    ] },
    pb: { items: [{ id: 'it-6', type: 'image', src: 'media/compartida.png' }] },
  };
  const datos = { lang: 'es', projects: [pA, pB], canvases };
  B.escribeCarpetas(io, raiz, datos);
  pon('media/cloud_it-1_' + h16('a') + '.png', 'FOTO-1', 2 * DIA);
  pon('Cliclone/media/media_it-1_' + h16('c') + '.png', 'FOTO-1', 2 * DIA);   // the forgotten twin
  pon('Cliclone/media/media_it-2_' + h16('b') + '.png', 'FOTO-2', 2 * DIA);
  pon('media/compartida.png', 'COMPARTIDA', 2 * DIA);
  pon('media/cloud_it-4_' + h16('d') + '.png', 'FOTO-4', 2 * DIA);
  pon('media/con espacio.png', 'FOTO-5', 2 * DIA);
  pon('media/de_un_nodo_borrado.mp4', 'VIDEO-VIEJO', 2 * DIA);
  pon('Cliclone/media/cloud_it-7_' + h16('7') + '.png', 'FOTO-7-NUEVA', 2 * DIA);
  pon('media/cloud_it-7_' + h16('8') + '.png', 'FOTO-7-VIEJA', 2 * DIA);
  pon('Cliclone/media/cloud_it-8_' + h16('8') + '.png', 'FOTO-8-DE-DRIVE', 2 * DIA);
  pon('Cliclone/media/media_it-8_' + h16('f') + '.png', 'FOTO-8-ORIGINAL-GRANDE', 2 * DIA);
  pon('Cliclone/media/media_it-9_' + h16('9') + '.png', 'FOTO-9', 2 * DIA);
  pon('Cliclone/media/media_it-9_' + h16('0') + '.png', 'FOTO-9-VIEJA', 2 * DIA);
  pon('Cliclone/media/cloud_it-99_' + h16('e') + '.png', 'NODO-BORRADO', 2 * DIA);
  pon('media/recien_pegada.png', 'NUEVA', 60 * 1000);
  pon('Mis cosas/media/ajeno.png', 'NO-ES-NUESTRO', 2 * DIA);

  const hecho = B.ordenaMedios(io, raiz, datos, B.carpetasDeProyectos(datos.projects));
  const esta = (rel) => fs.existsSync(path.join(raiz, rel));
  check('la copia de Drive se muda a la carpeta de su proyecto',
    esta('Cliclone/media/cloud_it-1_' + h16('a') + '.png') && !esta('media/cloud_it-1_' + h16('a') + '.png'), JSON.stringify(hecho));
  check('y su gemela olvidada (mismo contenido) se aparta', !esta('Cliclone/media/media_it-1_' + h16('c') + '.png'));
  check('la imagen de siempre no se toca', esta('Cliclone/media/media_it-2_' + h16('b') + '.png'));
  check('la que usan dos proyectos se queda en el montón', esta('media/compartida.png'));
  check('la de Drive que olvidó su copia NO se aparta (su nodo no tiene otra)', esta('media/cloud_it-4_' + h16('d') + '.png'));
  check('una ruta entera con el nombre codificado cuenta como usada',
    esta('Cliclone/media/con espacio.png') || esta('media/con espacio.png'));
  check('lo de un nodo borrado se aparta', !esta('media/de_un_nodo_borrado.mp4') && !esta('Cliclone/media/cloud_it-99_' + h16('e') + '.png'));
  check('la versión vieja de una imagen cambiada se aparta, la nueva no',
    !esta('media/cloud_it-7_' + h16('8') + '.png') && esta('Cliclone/media/cloud_it-7_' + h16('7') + '.png'));
  check('el ORIGINAL de una imagen que solo tiene la versión de Drive se queda',
    esta('Cliclone/media/media_it-8_' + h16('f') + '.png'));
  check('un original viejo de una imagen que ya tiene su original se aparta',
    !esta('Cliclone/media/media_it-9_' + h16('0') + '.png') && esta('Cliclone/media/media_it-9_' + h16('9') + '.png'));
  check('lo recién pegado se queda aunque nadie lo nombre todavía', esta('media/recien_pegada.png'));
  check('lo de una carpeta ajena no se toca', esta('Mis cosas/media/ajeno.png'));
  check('cuenta lo que hizo', hecho.movidos >= 1 && hecho.apartados === 5 && hecho.repetidos === 1 && hecho.bytes > 0, JSON.stringify(hecho));
  const lotes = fs.readdirSync(path.join(raiz, B.RETIRADOS)).filter(n => n.indexOf(B.SIN_USAR) === 0);
  check('lo apartado va a .retirados, en un lote con su LEEME', lotes.length === 1 && esta(path.join(B.RETIRADOS, lotes[0], 'LEEME.txt')));
  check('y conserva dónde estaba', esta(path.join(B.RETIRADOS, lotes[0], 'media', 'de_un_nodo_borrado.mp4')));

  // A second pass doesn't move or set aside anything else.
  const otra = B.ordenaMedios(io, raiz, datos, B.carpetasDeProyectos(datos.projects));
  check('una segunda pasada no hace nada', otra.movidos === 0 && otra.apartados === 0, JSON.stringify(otra));

  // If a note asks again for something set aside, it goes back to its place.
  const vuelta = B.rescataRetirado(io, raiz, 'Cliclone/media/cloud_it-99_' + h16('e') + '.png');
  check('lo apartado que se vuelve a pedir vuelve a su carpeta',
    !!vuelta && esta('Cliclone/media/cloud_it-99_' + h16('e') + '.png'), String(vuelta));
  check('rescataRetirado no se sale de la bóveda', B.rescataRetirado(io, raiz, '../media/x.png') === null);
  check('y lo que nunca existió sigue sin estar', B.rescataRetirado(io, raiz, 'media/nunca.png') === null);

  // With no projects (a failed read) nothing is set aside.
  pon('media/otro_huerfano.png', 'H', 2 * DIA);
  const nada = B.ordenaMedios(io, raiz, { projects: [], canvases: {} });
  check('con la lista vacía no se aparta nada', nada.apartados === 0 && esta('media/otro_huerfano.png'));
  // And if a vault json names it, even if the app doesn't use it, it stays.
  fs.mkdirSync(path.join(raiz, 'projects', 'viejo'), { recursive: true });
  fs.writeFileSync(path.join(raiz, 'projects', 'viejo', 'project.json'), '{"src":"media/otro_huerfano.png"}');
  B.ordenaMedios(io, raiz, datos, B.carpetasDeProyectos(datos.projects));
  check('lo que nombra cualquier json de la bóveda se queda', esta('media/otro_huerfano.png'));
  fs.rmSync(raiz, { recursive: true, force: true });
}

// ── Boards inside a column ──
// Their canvas wasn't written to the project folder, and they came back empty.
{
  const os = require('os');
  const lienzos = () => ({ p1: { items: [{ id: 'c', type: 'column', children: [{ id: 'b', type: 'board', canvasId: 'b1' }] }] }, b1: { items: [{ id: 'n', type: 'note' }, { id: 't', type: 'board', canvasId: 'b2' }] }, b2: { items: [] } });
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'odi-col-'));
  const io = { fs, path, log() {} };
  const datos = { projects: [{ id: 'p1', name: 'Uno' }], canvases: lienzos() };
  B.escribeCarpetas(io, raiz, datos, B.carpetasDeProyectos(datos.projects));
  const vuelta = B.leeCarpetas(io, raiz).canvases;
  check('el tablero de una columna se guarda y se vuelve a leer', !!vuelta.b1 && vuelta.b1.items.length === 2 && !!vuelta.b2);
  fs.rmSync(raiz, { recursive: true, force: true });
  const roto = { p1: lienzos().p1 };
  check('y si faltaba, se recupera de odinote.json con lo de dentro', B.rescataLienzos(roto, lienzos()) === 2 && !!roto.b1 && !!roto.b2);
  const entero = lienzos();
  check('sin pisar lo que ya está', B.rescataLienzos(entero, { b1: { items: [] } }) === 0 && entero.b1.items.length === 2);
  const sin = require(path.join(__dirname, '..', 'src', 'drive.js')).collectProjectCanvases(lienzos(), 'p1');
  const nube = require(path.join(__dirname, '..', 'src', 'nube.js')).soloDelProyecto(lienzos(), 'p1');
  const vista = require(path.join(__dirname, '..', 'src', 'vista.js')).prepara(lienzos(), 'p1').lienzos;
  const busca = require(path.join(__dirname, '..', 'src', 'search.js')).walkProject(lienzos(), 'p1', 'Uno', 'es').map(p => p.canvasId);
  check('va también a Drive, a la sesión en vivo, al enlace para ver y a la búsqueda',
    [Object.keys(sin), Object.keys(nube), Object.keys(vista), busca].every(l => l.join() === 'p1,b1,b2'));
}

console.log('');
console.log(fallos === 0 ? 'Todo en orden.' : fallos + ' fallo(s).');
process.exit(fallos === 0 ? 0 : 1);
