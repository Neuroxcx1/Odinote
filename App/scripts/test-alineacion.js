// The align and spacing guides.  node scripts/test-alineacion.js
//
// What was missed (2/12): centering inside a frame, seeing all the guides
// that match, and equal spacing also showing up with nodes that aren't right
// next to each other.
const path = require('path');
const A = require(path.join(__dirname, '..', 'src', 'alineacion.js'));

let fallos = 0;
const check = (nombre, ok, extra) => {
  console.log(`${ok ? 'OK   ' : 'FALLA'} ${nombre}${extra ? ' — ' + extra : ''}`);
  if (!ok) fallos++;
};
const caja = (x, y, w = 100, h = 100, type = 'note') => ({ x, y, w, h, type });

// ── Centering inside a frame ──
{
  const marco = caja(0, 0, 1000, 600, 'frame');
  const r = A.calcula({ x: 447, y: 100, w: 100, h: 50, otros: [marco], umbral: 8 });
  check('se centra en horizontal dentro de un marco', r.x === 450, 'x=' + r.x);
  check('y sale su guía', r.guiasX.some(g => g.x === 500));
}
// ── Several guides at once ──
{
  const otros = [caja(0, 0), caja(0, 300), caja(500, 0)];
  const r = A.calcula({ x: 3, y: 600, w: 100, h: 100, otros: [...otros], umbral: 8 });
  check('se pega al borde izquierdo común', r.x === 0, 'x=' + r.x);
  const guia = r.guiasX.find(g => g.x === 0);
  check('una sola guía que llega a los dos nodos alineados', guia && guia.y1 === 0 && guia.y2 === 700, JSON.stringify(guia));
  check('también la guía del borde derecho', r.guiasX.some(g => g.x === 100));
}
// ── Equal spacing with one neighbor and a gap from another row ──
{
  // Two nodes on top 60 apart; the dragged one goes to the right of a node
  // below and stays 60 from it even though there is no third one in its row.
  const otros = [caja(0, 0), caja(160, 0), caja(0, 400)];
  const r = A.calcula({ x: 155, y: 400, w: 100, h: 100, otros, umbral: 8 });
  check('copia una separación de otra fila', r.x === 160, 'x=' + r.x);
  check('marca la separación propia y la de referencia', r.espacios.filter(e => e.horizontal && e.w === 60).length >= 2, JSON.stringify(r.espacios));
}
// ── Vertical spacing, above two ──
{
  const otros = [caja(0, 300), caja(0, 480)];   // separated by 80
  const r = A.calcula({ x: 0, y: 125, w: 100, h: 100, otros, umbral: 8 });
  check('espaciado igual en vertical, por encima de dos', r.y === 120, 'y=' + r.y);
}
// ── Exactly in the middle of two ──
{
  const otros = [caja(0, 0), caja(400, 0)];
  const r = A.calcula({ x: 196, y: 0, w: 100, h: 100, otros, umbral: 8 });
  check('se centra entre dos vecinos (huecos de 100 y 100)', r.x === 200, 'x=' + r.x);
}
// ── Far from everything: it doesn't move ──
{
  const r = A.calcula({ x: 1234, y: 987, w: 100, h: 100, otros: [caja(0, 0)], umbral: 8 });
  check('sin nada cerca no se pega', r.x === 1234 && r.y === 987 && !r.guiasX.length && !r.espacios.length);
}
// ── The threshold rules ──
{
  const r = A.calcula({ x: 20, y: 500, w: 100, h: 100, otros: [caja(0, 0)], umbral: 8 });
  check('a 20 de distancia con umbral 8 no se pega', r.x === 20);
  const r2 = A.calcula({ x: 20, y: 500, w: 100, h: 100, otros: [caja(0, 0)], umbral: 30 });
  check('con umbral 30 (poco zoom) sí', r2.x === 0);
}

console.log(fallos ? `\n${fallos} FALLAN` : '\nTodo bien');
process.exit(fallos ? 1 : 0);
