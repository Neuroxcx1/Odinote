// Tests for the to-do node with rich text.  node scripts/test-todo.js
//
// Tasks used to be saved as plain text and are now saved with formatting. What
// is checked here is the dangerous part: that opening a list written BEFORE
// loses nothing and distorts nothing. A task that said
// "arreglar x < y" must not end up interpreted as markup.
const path = require('path');
const fs = require('fs');

let fallos = 0;
const check = (nombre, ok, extra) => {
  console.log(`${ok ? 'OK   ' : 'FALLA'} ${nombre}${extra ? ' — ' + extra : ''}`);
  if (!ok) fallos++;
};

const items = fs.readFileSync(path.join(__dirname, '..', 'src', 'items.jsx'), 'utf-8');

// The real function is extracted from the code instead of copied here: if
// someday someone changes it, this test speaks for the one actually in use.
const m = items.match(/const ETIQUETAS_DE_FILA = (\/.*\/i);[\s\S]*?function htmlDeFila\(txt\) \{([\s\S]*?)\n\}/);
check('se encuentra htmlDeFila en items.jsx', !!m);
if (!m) { console.log('\n1 FALLOS'); process.exit(1); }

const htmlDeFila = new Function('txt',
  'const ETIQUETAS_DE_FILA = ' + m[1] + ';' + m[2]);

// ── Plain text as always: it is escaped, not interpreted ──
check('una tarea normal se queda igual',
  htmlDeFila('comprar pan') === 'comprar pan');
check('un "<" en la tarea NO se come el resto de la línea',
  htmlDeFila('arreglar x < y') === 'arreglar x &lt; y',
  htmlDeFila('arreglar x < y'));
check('mayor y menor a la vez',
  htmlDeFila('3 < 5 y 7 > 2') === '3 &lt; 5 y 7 &gt; 2');
check('un "&" no se convierte en otro carácter',
  htmlDeFila('pan & mantequilla') === 'pan &amp; mantequilla');
check('algo que parece una etiqueta pero no lo es',
  htmlDeFila('usar <clave> aquí') === 'usar &lt;clave&gt; aquí');

// ── Text that ALREADY has formatting: respected as is ──
[['<b>urgente</b> llamar', 'negrita'],
 ['ver <i>luego</i>', 'cursiva'],
 ['linea<br>otra', 'salto de linea'],
 ['<span style="color: red">rojo</span>', 'color'],
 ['<a class="odi-link" data-odi-node="x">enlace</a>', 'enlace a otro nodo'],
 ['<u>sub</u> y <s>tach</s>', 'subrayado y tachado']].forEach(([html, que]) => {
  check(`el formato ya guardado se respeta: ${que}`, htmlDeFila(html) === html);
});

// ── Odd inputs ──
check('vacío y nulo no rompen',
  htmlDeFila('') === '' && htmlDeFila(null) === '' && htmlDeFila(undefined) === '');
check('un número no revienta', htmlDeFila(42) === '42');

// ── The text is still readable for the search and the links ──
const S = require(path.join(__dirname, '..', 'src', 'search.js'));
const L = require(path.join(__dirname, '..', 'src', 'links.js'));
const todo = { id: 't1', type: 'todo', items: [
  { id: 'r1', text: { es: '<b>urgente</b> llamar al banco' } },
  { id: 'r2', text: { es: 'comprar ' + L.makeLinkHtml({ itemId: 'nodo9', canvasId: 'c', text: 'pintura' }) } },
] };
const texto = S.nodeText(todo, 'es', true);
check('el buscador ve el texto sin las etiquetas',
  texto.includes('urgente') && texto.includes('llamar al banco') && !texto.includes('<b>'),
  JSON.stringify(texto));
check('una tarea puede llevar un enlace a otro nodo',
  L.linksOf(todo).some(l => l.itemId === 'nodo9'));

console.log(fallos ? `\n${fallos} FALLOS` : '\nTodo correcto');
process.exit(fallos ? 1 : 0);
