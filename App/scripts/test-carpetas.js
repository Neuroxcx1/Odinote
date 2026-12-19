// Home screen folders.  node scripts/test-carpetas.js
//
// A folder isn't stored in any master list: it exists because there are
// projects that say they are inside it (p.carpeta, the name as is).
// That is what makes grouping NOT touch syncing — the field travels inside
// the project like the name or the cover color — and it is also what has to
// be watched: that removing a folder doesn't take any project down with it,
// and that an empty folder (the only one that can't be deduced) keeps
// existing without inventing a second source of truth.
//
// The functions are extracted from Home.jsx itself, not copied here.
const path = require('path');
const fs = require('fs');

let fallos = 0;
const check = (nombre, ok, extra) => {
  console.log(`${ok ? 'OK   ' : 'FALLA'} ${nombre}${extra ? ' — ' + extra : ''}`);
  if (!ok) fallos++;
};

const ruta = (...p) => path.join(__dirname, '..', ...p);
const home = fs.readFileSync(ruta('src', 'Home.jsx'), 'utf-8');
const app = fs.readFileSync(ruta('src', 'app.jsx'), 'utf-8');

const m = home.match(/function carpetaDe\(p\) \{[\s\S]*?\r?\n(?=window\.carpetasVisibles)/);
check('se encuentran las funciones de carpetas en Home.jsx', !!m);
if (!m) { console.log('\n1 FALLOS'); process.exit(1); }
const { carpetaDe, carpetasVisibles, cuentaPorCarpeta, nombreLibreDeCarpeta } =
  new Function(m[0] + '\nreturn { carpetaDe, carpetasVisibles, cuentaPorCarpeta, nombreLibreDeCarpeta };')();

// ── A project's folder name ──
check('un proyecto sin carpeta no está en ninguna', carpetaDe({}) === '');
check('los espacios de los lados no cuentan', carpetaDe({ carpeta: '  Trabajo  ' }) === 'Trabajo');
check('una carpeta en blanco es no tener carpeta', carpetaDe({ carpeta: '   ' }) === '');
check('un null no revienta', carpetaDe({ carpeta: null }) === '');

// ── Which folders are shown ──
const proyectos = [
  { id: 'a', carpeta: 'Trabajo' },
  { id: 'b', carpeta: 'Trabajo' },
  { id: 'c', carpeta: 'Novela' },
  { id: 'd' },
  { id: 'e', carpeta: 'Vieja', deleted: true },
];
check('salen las carpetas que nombran los proyectos',
  carpetasVisibles(proyectos, []).join('|') === 'Novela|Trabajo',
  carpetasVisibles(proyectos, []).join('|'));
// A project in the trash can't keep a folder alive: otherwise a drawer would
// stay there that can be neither opened nor emptied.
check('un proyecto en la papelera no mantiene viva su carpeta',
  carpetasVisibles(proyectos, []).indexOf('Vieja') === -1);
check('las vacías de este equipo también salen',
  carpetasVisibles(proyectos, ['Pendiente']).join('|') === 'Novela|Pendiente|Trabajo');
check('una vacía que ya usa un proyecto no sale dos veces',
  carpetasVisibles(proyectos, ['Trabajo']).join('|') === 'Novela|Trabajo');
check('se ordenan como las ordenaría una persona',
  carpetasVisibles([{ id: 'x', carpeta: 'Zamora' }, { id: 'y', carpeta: 'Ávila' }], []).join('|') === 'Ávila|Zamora');
check('sin proyectos y sin vacías no hay carpetas', carpetasVisibles([], []).length === 0);
check('aguanta que no le pasen nada', carpetasVisibles(null, null).length === 0);

// ── How many are in each ──
const cuenta = cuentaPorCarpeta(proyectos);
check('cuenta los de cada carpeta', cuenta['Trabajo'] === 2 && cuenta['Novela'] === 1,
  JSON.stringify(cuenta));
check('no cuenta los de la papelera', cuenta['Vieja'] === undefined);
check('los sueltos no cuentan en ninguna', Object.keys(cuenta).length === 2);

// ── Names that don't overwrite each other ──
// Since the folder IS its name, two equal folders would be the same one and
// projects would get mixed without warning.
check('si el nombre está libre, se usa tal cual',
  nombreLibreDeCarpeta(['Trabajo'], 'Carpeta') === 'Carpeta');
check('si está cogido, se numera', nombreLibreDeCarpeta(['Carpeta'], 'Carpeta') === 'Carpeta 2');
check('y sigue numerando', nombreLibreDeCarpeta(['Carpeta', 'Carpeta 2'], 'Carpeta') === 'Carpeta 3');
check('da igual cómo esté escrito en mayúsculas',
  nombreLibreDeCarpeta(['CARPETA'], 'Carpeta') === 'Carpeta 2');

// ── What the application does with those names ──
// The folder and its color (carpetaColor), which goes with it; nothing else.
check('mover un proyecto solo le cambia la carpeta (y el color de la carpeta)',
  /const setProjectFolder = \(projectId, carpeta\) => \{[\s\S]{0,500}\{ \.\.\.x, carpeta: limpio \|\| null(, carpetaColor: color)? \}/.test(app));
check('renombrar una carpeta arrastra a todos sus proyectos',
  /const renameFolder = \([\s\S]{0,400}String\(x\.carpeta \|\| ''\)\.trim\(\) === de \? \{ \.\.\.x, carpeta: a \}/.test(app));
// The important thing about all this: removing the folder CAN'T delete a project.
check('quitar una carpeta solo vacía el campo, no borra nada',
  /const removeFolder = \([\s\S]{0,400}\{ \.\.\.x, carpeta: null(, carpetaColor: null)? \}/.test(app));
check('quitar una carpeta no filtra la lista de proyectos',
  !/const removeFolder = \([\s\S]{0,400}\.filter\(/.test(app));

// ── The screen ──
check('en "Todos" solo se enseñan los sueltos, y dentro de una, los suyos',
  /carpetaAbierta\r?\n\s*\? list\.filter\(p => carpetaDe\(p\) === carpetaAbierta\)\r?\n\s*: list\.filter\(p => !carpetaDe\(p\)\)/.test(home));
// Someone who types a name wants that project, not to be reminded which
// drawer it was left in: searching leaves the folders.
check('buscando no se agrupa', /if \(buscando\) \{[\s\S]{0,400}return list\.filter/.test(home));
check('favoritos y papelera se quedan planos',
  /if \(section === 'all'\) \{\r?\n\s*list = carpetaAbierta/.test(home));
check('las carpetas vacías se apuntan solo en este equipo',
  /const CARPETAS_VACIAS_KEY = 'odinote\.carpetas_vacias'/.test(home));
check('un proyecto creado dentro de una carpeta nace dentro de ella',
  /onCreate\(carpetaAbierta \? \{ \.\.\.p, carpeta: carpetaAbierta \} : p\)/.test(home));
check('cada tarjeta tiene su botón de mover',
  home.indexOf('drive_file_move') !== -1 && home.indexOf('onMoveClick();') !== -1);
check('y se ve en qué carpeta vive cuando sale fuera de ella',
  /className="ms-carpeta-chip"/.test(home));

// ── Putting projects into a folder that already has things outside ──
//
// Two ways, because one alone wasn't enough: dragging the card onto the
// folder, and a button inside the folder to bring several from outside.
// Inside an empty folder there is nothing to drag — what you want to put in
// is in the list you aren't looking at.
check('la tarjeta de un proyecto se puede arrastrar', home.indexOf('draggable={!isTrash}') !== -1);
check('y la carpeta recibe lo que le sueltes', home.indexOf('if (id && onSoltar) onSoltar(id);') !== -1);
check('la flecha de volver saca de la carpeta', home.indexOf("if (id) mueveACarpeta(id, '');") !== -1);
// On drop, React removes that card from the list and the dragend arrives when
// its element is no longer on the page: if the mark were only cleared there,
// it would stay set and all the folders would keep the dotted border forever.
// One for each place where you can drop —the folder, the back arrow and the
// take-out square— plus the card's own dragend. If another drop place appears
// and doesn't clear it, this count will give it away.
check('cada sitio donde se suelta limpia la marca de arrastrar',
  home.split("classList.remove('arrastrando-proyecto')").length - 1 === 4);
check('hay botón para añadir proyectos dentro de la carpeta', home.indexOf('Meter aquí proyectos que ya existen') !== -1);
check('la ventana solo ofrece los que están fuera',
  home.indexOf("projects.filter(p => !p.deleted && window.carpetaDe(p) !== carpeta)") !== -1);
check('varios de golpe se mueven en un solo cambio de estado',
  app.indexOf('const setProjectFolderMany = (ids, carpeta) =>') !== -1 && app.indexOf('cuales.has(x.id)') !== -1);
check('dentro de su propia carpeta la tarjeta no repite la chapa',
  home.indexOf('window.carpetaDe(project) !== dentroDe') !== -1);

// ── The empty folder can't vanish on its own ──
//
// When a project was put in, the folder left the empty list because it could
// already be deduced from it. When it was taken out, nobody put it back: the
// folder vanished with the last project to leave. A person creates it on
// purpose and only they should be able to remove it.
check('sacar el último proyecto vuelve a apuntar la carpeta como vacía',
  home.indexOf('const ajustaVacias = (entra, salen)') !== -1 &&
  home.indexOf('lista = [...lista, nombre];') !== -1);
check('se mira cuántos salen, no solo la cuenta de antes',
  home.indexOf('const carpetasQueDejan = (ids)') !== -1 &&
  home.indexOf('if ((cuentas[nombre] || 0) > salen[nombre]) continue;') !== -1);
check('mandar a la papelera el último tampoco se lleva la carpeta',
  home.indexOf('const borraProyecto = (projectId)') !== -1);
check('la carpeta solo se olvida cuando una persona la quita',
  home.indexOf('// This one is forgotten: a person is removing it on purpose.') !== -1);

// ── The take-out square ──
// The back arrow already accepted drops, but nobody can guess that: it's a
// navigation arrow. By putting a project in you learn that you can put one
// in; to take it out it had to be visible.
check('hay un sitio visible donde soltar para sacar', home.indexOf('function SacarDeCarpetaCard(') !== -1);
check('solo aparece dentro de una carpeta',
  home.indexOf("{section === 'all' && carpetaAbierta && (") !== -1);

console.log(fallos ? `\n${fallos} FALLOS` : '\nTodo en orden.');
process.exit(fallos ? 1 : 0);
