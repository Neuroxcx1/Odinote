// Tests for the calendar node.  node scripts/test-calendario.js
//
// The calendar was redone in 1.0.9 in the style of Google Calendar and lives
// in its own file (src/Calendario.jsx); dates are counted separately, in
// src/calendario-logica.js, and those have their tests in
// test-calendario-logica.js. Here the CHAINS are watched: a CSS variable
// that must get from the item to the right rule, a day key that two places
// must read the same way, and that the calendar stays hooked into the
// application (its script, the bar, the reminders). What breaks in something
// like this is a loose link nobody sees until the size stops moving.
const path = require('path');
const fs = require('fs');

let fallos = 0;
const check = (nombre, ok, extra) => {
  console.log(`${ok ? 'OK   ' : 'FALLA'} ${nombre}${extra ? ' — ' + extra : ''}`);
  if (!ok) fallos++;
};

const ruta = (...p) => path.join(__dirname, '..', ...p);
const cal = fs.readFileSync(ruta('src', 'Calendario.jsx'), 'utf-8');
const items = fs.readFileSync(ruta('src', 'items.jsx'), 'utf-8');
const css = fs.readFileSync(ruta('src', 'styles.css'), 'utf-8');
const ctx = fs.readFileSync(ruta('src', 'ContextSidebar.jsx'), 'utf-8');
const app = fs.readFileSync(ruta('src', 'app.jsx'), 'utf-8');
const html = fs.readFileSync(ruta('index.html'), 'utf-8');

// ── Hooked into the application ──
const iLogica = html.indexOf('src/calendario-logica.js');
const iCal = html.indexOf('src/Calendario.jsx');
const iColor = html.indexOf('src/ColorPicker.jsx');
check('index.html carga la lógica y el calendario', iLogica !== -1 && iCal !== -1);
check('la lógica antes que el calendario, que la usa al cargarse', iLogica < iCal);
check('y el calendario después del selector de color', iColor < iCal);
check('el nodo se pinta con el calendario nuevo', /case 'calendar': return window\.CalendarItem \?/.test(items));
check('y el viejo ya no está en items.jsx', !/function CalendarItem/.test(items));

// ── The node sets the variables ──
check('el nodo pasa el tamaño del texto (con su vista previa)', /'--cal-texto': `var\(--vista-escala, \$\{item\.textScale \|\| 1\}\)`/.test(cal));
check('la cabecera crece con el texto', /'--cal-cabecera': `calc\(\$\{item\.headScale \|\| 1\} \* var\(--cal-texto, 1\)\)`/.test(cal));
check('el color de los números solo se pone si lo han elegido',
  /\.\.\.\(item\.numberColor \? \{ '--cal-numero': item\.numberColor \} : null\)/.test(cal));

// ── Today and the chosen day ──
check('hoy se marca salvo que lo hayan quitado',
  /const claveHoy = item\.hoyMarcado === false \? null : claveDeHoy;/.test(cal));
// Both marks must look at THE SAME key. If one looked at today's without
// more, with the green removed today couldn't be chosen in red.
check('la casilla de hoy y la elegida miran la misma clave',
  /const esHoy = k === claveHoy;/.test(cal) && /const esSel = k === selectedKey && k !== claveHoy;/.test(cal));
check('un segundo clic en el día elegido lo suelta',
  /if \(k === selectedKey\) onUpdate\(\{ selectedDay: null, selectedYear: null, selectedMonth: null \}\)/.test(cal));

// ── The Google stuff ──
check('las cinco vistas', /const CAL_VISTAS = \['dia', 'semana', 'mes', 'anio', 'agenda'\];/.test(cal));
check('la vista elegida se guarda en el nodo', /onUpdate\(\{ vista: v \}\)/.test(cal));
// With one formatter stored per language and shape (creating one on every
// call was what weighed the most when panning a canvas with many calendars).
check('los nombres de días y meses los da el navegador en el idioma de la aplicación',
  /new Intl\.DateTimeFormat\(lang, opciones\)/.test(cal) && /calFormato\(lang, \{ weekday: forma \|\| 'short' \}\)/.test(cal) &&
  /calFormato\(lang, \{ month: forma \|\| 'long' \}\)/.test(cal));
check('el editor guarda según se escribe, sin botón de guardar', /onChange=\{\(e\) => cambia\(\{ text: e\.target\.value \}\)\}/.test(cal));
check('uno nuevo que se cierra sin título no se queda', /if \(ev && !CalL\.textoEvento\(ev, lang\)\.trim\(\)\)/.test(cal));
check('borrar uno que se repite pregunta: solo este, los siguientes o todos',
  /quita\('este'\)/.test(cal) && /quita\('siguientes'\)/.test(cal) && /quita\('todos'\)/.test(cal));
check('arrastrar uno que se repite mueve solo esa vez',
  /excepciones: \[\.\.\.\(e\.excepciones \|\| \[\]\), o\.clave\]/.test(cal));
check('soltar un arrastre no crea un evento en el hueco',
  (cal.match(/Date\.now\(\) - recienArrastrado\.current < 400/g) || []).length === 2);
check('la hora de ahora se mueve sola cada minuto', /setInterval\(\(\) => setAhora\(new Date\(\)\), 60000\)/.test(cal));
check('lo que no cabe se resume en "+N más"', /\+\$\{resto\} más/.test(cal));

// ── The photos and the color of each day ──
check('la foto de un día se encoge al ponerla', /function calFotoDelDia\(file\)/.test(cal) && /calFotoDelDia\(f\)\.then/.test(cal));
check('y se pinta pasando por resolveMediaSrc',
  /const fuenteFoto = \(v\) => \(window\.resolveMediaSrc \? window\.resolveMediaSrc\(v\) : v\);/.test(cal));
check('el color del día usa el selector de color de toda la aplicación',
  /onCambio=\{\(c\) => setDayColor\(k, c\)\}/.test(cal) && !/DAY_COLORS/.test(cal));

// ── The chain down to the CSS ──
//
// The rule is looked up by its selector AT THE START OF A LINE. Looking it up
// with a bare indexOf, the same name inside another longer selector gets
// caught first, and a rule that isn't the right one ends up being checked.
const regla = (sel) => {
  const i = css.indexOf('\n' + sel);
  if (i === -1) return null;
  return css.slice(i + 1, css.indexOf('}', i));
};
for (const sel of ['.cal-mb-titulo {', '.cal-mb-nav {', '.cal-mb-selector, .cal-mb-vistas {']) {
  const linea = regla(sel);
  check('crece con la cabecera: ' + sel.replace(' {', ''), !!linea && /var\(--cal-cabecera, 1\)/.test(linea));
}
for (const sel of ['.cal-mb-dow {', '.cal-mb-grid {', '.cal-mb-lista {', '.cal-horas {', '.cal-anio {', '.cal-agenda, .cal-agenda-vacia {']) {
  const linea = regla(sel);
  check('crece con el texto: ' + sel.replace(' {', ''), !!linea && /var\(--cal-texto, 1\)/.test(linea));
}
// Inside each part everything is in em: that way the part's variable moves
// the number, the events and the hours at once, without misplacing them.
for (const sel of ['.cal-mb-day {', '.cal-mb-event {', '.cal-horas-evento {']) {
  const linea = regla(sel);
  check('va en em, colgando de su parte: ' + sel.replace(' {', ''), !!linea && !/font-size:[^;]*px/.test(linea));
}
check('el color de los números sale de la variable, con el de siempre de reserva',
  /color: var\(--cal-numero, inherit\)/.test(css));
check('las líneas salen de la tinta del nodo, no de un gris fijo',
  /--cal-linea: color-mix\(in srgb, currentColor 13%, transparent\)/.test(css));
check('ya no quedan los estilos del calendario de antes',
  !/cal-mb-hint|cal-mb-dropdown|cal-mb-drop-item/.test(css));

// ── The node's bar ──
check('un solo tamaño: el del mes ya no tiene botón', !/tamanos\.mes/.test(ctx));
check('el calendario usa el mismo tamaño de texto que las notas',
  /\['note', 'comment', 'todo', 'calendar'\]\.includes\(item\.type\) \? 13\.5/.test(ctx));
check('hay panel de ajustes', /pane === 'calAjustes'/.test(ctx));
check('con la semana, los fines de semana, los números de semana y el reloj',
  /primerDia: d/.test(ctx) && /'finesDeSemana'/.test(ctx) && /'numSemana'/.test(ctx) && /'formato24'/.test(ctx));
check('y el .ics de ida y de vuelta', /CalLogica\.aICS\(/.test(ctx) && /CalLogica\.deICS\(/.test(ctx));
check('hay panel de color de los números del calendario', /pane === 'calNumeros'/.test(ctx));
check('y un interruptor para el verde de hoy', /hoyMarcado: item\.hoyMarcado === false/.test(ctx));
check('los dos colores de números se pueden devolver al de siempre',
  (ctx.match(/onUpdate\(\{ numberColor: null \}\)/g) || []).length === 2);

// ── The reminders ──
check('la aplicación mira los avisos cada medio minuto', /CalLogica\.avisosPendientes\(lienzosParaAvisosRef\.current/.test(app) && /setInterval\(mira, 30000\)/.test(app));
check('y apunta los ya avisados para no repetirlos', /'odinote\.avisos_dados'/.test(app));

// ── An event's title ──
// A { es, en } title (the example project's) rendered as is brought the node
// down with React error 31. Everything that reads it goes through textoEvento;
// reading `ev.text` bare in any view would break it again.
check('el calendario no lee el título del evento a pelo', !/\bev\.text\b/.test(cal),
  (cal.match(/.*\bev\.text\b.*/g) || []).map(l => l.trim()).join(' | '));
check('lo lee con textoEvento, en el idioma del nodo', (cal.match(/CalL\.textoEvento\([^)]*, lang\)/g) || []).length >= 5);
check('el aviso de la aplicación tampoco', /CalLogica\.textoEvento\(a\.ev, window\.currentLang\)/.test(app) && !/a\.ev\.text/.test(app));
check('y el .ics sale en el idioma de la aplicación', /CalLogica\.aICS\(.*, lang\);/.test(ctx));

console.log(fallos ? `\n${fallos} FALLOS` : '\nTodo en orden.');
process.exit(fallos ? 1 : 0);
