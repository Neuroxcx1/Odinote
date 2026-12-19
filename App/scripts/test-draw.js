// =====================================================
// Odinote — tests for src/draw.js (drawing node).
//
//   node scripts/test-draw.js
//
// The question that matters most here isn't whether the line looks pretty, but
// whether a hand-made stroke —which arrives with thousands of points— is saved
// in the project without bloating it. That, the thickness by pressure/speed
// and the eraser's accuracy can all be checked entirely without a browser.
// =====================================================

const path = require('path');
const OdiDraw = require(path.join(__dirname, '..', 'src', 'draw.js'));

let fallos = 0;
const check = (nombre, ok, extra) => {
  console.log(`${ok ? 'OK   ' : 'FALLA'} ${nombre}${extra ? ' — ' + extra : ''}`);
  if (!ok) fallos++;
};

// ── Simplification ──
{
  // A straight line with 500 intermediate points must end up with two.
  const recta = [];
  for (let i = 0; i <= 500; i++) recta.push([i, 0, 1]);
  const simple = OdiDraw.simplify(recta, 0.6);
  check('una recta larga se reduce a sus extremos', simple.length === 2, `${recta.length} → ${simple.length}`);

  // A real scribble: many points, a shape that must be kept.
  const garabato = [];
  for (let i = 0; i <= 2000; i++) {
    const t = i / 40;
    garabato.push([t * 3, Math.sin(t) * 50, 1]);
  }
  const reducido = OdiDraw.simplify(garabato, 0.6);
  check('un garabato pierde la mayoría de puntos', reducido.length < garabato.length / 10,
    `${garabato.length} → ${reducido.length}`);
  check('el garabato conserva sus extremos',
    reducido[0][0] === garabato[0][0] &&
    reducido[reducido.length - 1][0] === garabato[garabato.length - 1][0]);

  // The shape isn't wrecked: no original point ends up far from the short version.
  let peor = 0;
  const dist = (p, a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy;
    let t = len2 === 0 ? 0 : ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
  };
  garabato.forEach(p => {
    let d = Infinity;
    for (let i = 0; i < reducido.length - 1; i++) d = Math.min(d, dist(p, reducido[i], reducido[i + 1]));
    peor = Math.max(peor, d);
  });
  check('la forma simplificada no se aleja del trazo original', peor <= 0.7, `desvío máximo ${peor.toFixed(3)} px`);
}

// ── What ends up saved ──
{
  const pts = [];
  for (let i = 0; i <= 3000; i++) pts.push([i * 0.1 + Math.random() * 0.05, Math.sin(i / 30) * 20, 1]);
  const guardado = OdiDraw.finishStroke({ id: 's1', color: '#E6544F', width: 4, pts });
  const bytes = JSON.stringify(guardado).length;
  check('un trazo de 3000 puntos ocupa poco al guardarse', bytes < 12000, `${bytes} bytes`);
  check('las coordenadas guardadas van redondeadas',
    guardado.pts.every(p => String(p[0]).replace(/^-?\d+\.?/, '').length <= 1));

  const clic = OdiDraw.finishStroke({ id: 's2', color: '#000', width: 4, pts: [[10, 10, 1]] });
  check('un clic suelto se guarda como punto de tinta', clic && clic.pts.length === 2);

  check('un trazo vacío no se guarda', OdiDraw.finishStroke({ id: 's3', pts: [] }) === null);
}

// ── Grosor ──
{
  check('sin presión declarada se asume un trazo medio',
    Math.abs(OdiDraw.factorFromPressure(0) - OdiDraw.factorFromPressure(0.5)) < 0.0001);
  check('más presión, más grosor', OdiDraw.factorFromPressure(1) > OdiDraw.factorFromPressure(0.2));
  check('el grosor por presión nunca se sale del rango',
    OdiDraw.factorFromPressure(1) <= OdiDraw.MAX_F && OdiDraw.factorFromPressure(0.01) >= OdiDraw.MIN_F);

  check('ir despacio engorda la línea', OdiDraw.factorFromSpeed(0.05) > OdiDraw.factorFromSpeed(2));
  check('ir muy rápido no adelgaza hasta desaparecer', OdiDraw.factorFromSpeed(50) >= OdiDraw.MIN_F);

  // Uniform mode ignores everything else.
  const f = OdiDraw.factorFor('uniform', { x: 0, y: 0, t: 0, pressure: 1 }, null, null);
  check('el modo uniforme mantiene el grosor', f === 1);

  // With the mouse (pressure always 0.5) speed mode does tell them apart.
  const lento = OdiDraw.factorFor('speed', { x: 1, y: 0, t: 100, pressure: 0.5 }, { x: 0, y: 0, t: 0 }, null);
  const rapido = OdiDraw.factorFor('speed', { x: 60, y: 0, t: 100, pressure: 0.5 }, { x: 0, y: 0, t: 0 }, null);
  check('con ratón, la velocidad cambia el grosor', lento > rapido, `${lento.toFixed(2)} vs ${rapido.toFixed(2)}`);
}

// ── Estabilizador ──
{
  // A straight line with a tremor: the stabilizer must leave it much closer to
  // the ideal line than it arrived.
  const semilla = (() => { let s = 7; return () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648 - 0.5; })();
  const crudo = [];
  for (let i = 0; i <= 200; i++) crudo.push({ x: i, y: semilla() * 5 });

  const desvio = (lista) => lista.reduce((m, p) => Math.max(m, Math.abs(p.y)), 0);
  let sm = null;
  const suave = crudo.map(p => (sm = OdiDraw.stabilize(sm, p)));

  check('el estabilizador aplana el temblor de la mano',
    desvio(suave.slice(8)) < desvio(crudo) / 2,
    `de ±${desvio(crudo).toFixed(2)} px a ±${desvio(suave.slice(8)).toFixed(2)} px`);
  // It runs a few pixels behind: that's the price of smoothing, and in the
  // application the last point is pinned to the real pointer on lifting the finger.
  check('el retraso es de unos pocos píxeles, no se descuelga',
    Math.abs(suave[suave.length - 1].x - crudo[crudo.length - 1].x) < 4,
    `x final ${suave[suave.length - 1].x.toFixed(1)} vs ${crudo[crudo.length - 1].x}`);
  check('el primer punto es exactamente donde se pulsó',
    suave[0].x === crudo[0].x && suave[0].y === crudo[0].y);

  // A real turn MUST be followed: smoothing can't eat the shape.
  let sm2 = null;
  const esquina = [];
  for (let i = 0; i <= 30; i++) esquina.push({ x: i, y: 0 });
  for (let i = 1; i <= 30; i++) esquina.push({ x: 30, y: i });
  const trazado = esquina.map(p => (sm2 = OdiDraw.stabilize(sm2, p)));
  const fin = trazado[trazado.length - 1];
  check('un giro real se sigue: suavizar no se come la forma',
    Math.abs(fin.x - 30) < 1 && Math.abs(fin.y - 30) < 4,
    `acaba en (${fin.x.toFixed(1)}, ${fin.y.toFixed(1)}) y el puntero en (30, 30)`);
}

// ── The rope (the strong stabilizer, for the mouse) ──
{
  // A tremor that doesn't leave the radius doesn't move the pen.
  let pluma = OdiDraw.cuerda(null, { x: 0, y: 0 }, 10);
  const temblor = [{ x: 3, y: -4 }, { x: -6, y: 2 }, { x: 5, y: 5 }, { x: -2, y: -7 }];
  let quieta = true;
  for (const t of temblor) { const n = OdiDraw.cuerda(pluma, t, 10); if (n.x !== pluma.x || n.y !== pluma.y) quieta = false; pluma = n; }
  check('la cuerda: el temblor dentro del radio no mueve la pluma', quieta);
  // Once past the radius, the pen trails behind at the exact distance.
  pluma = OdiDraw.cuerda(pluma, { x: 50, y: 0 }, 10);
  check('la cuerda: al tirar, la pluma queda a un radio del puntero',
    Math.abs(pluma.x - 40) < 1e-9 && Math.abs(pluma.y) < 1e-9, `(${pluma.x}, ${pluma.y})`);
  // Without a radius, the pen is the pointer (stabilizer off).
  const libre = OdiDraw.cuerda({ x: 1, y: 1 }, { x: 7, y: 3 }, 0);
  check('la cuerda: con radio 0 va pegada al puntero', libre.x === 7 && libre.y === 3);
  // A long shaky line comes out much straighter with the rope.
  const semilla = (() => { let s = 11; return () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648 - 0.5; })();
  // As in the application: the rope and then the usual smoothing.
  const crudoC = []; for (let i = 0; i <= 300; i++) crudoC.push({ x: i, y: semilla() * 12 });
  const desvioDe = (l) => l.slice(20).reduce((m, p) => Math.max(m, Math.abs(p.y)), 0);
  const conRadio = (r) => { let pl = null, sm = null; return crudoC.map(c => { pl = OdiDraw.cuerda(pl, c, r); return (sm = OdiDraw.stabilize(sm, pl)); }); };
  const sinCuerda = desvioDe(conRadio(0)), medio = desvioDe(conRadio(10)), fuerte = desvioDe(conRadio(20));
  check('la cuerda: cada nivel tiembla menos que el anterior', fuerte < medio && medio < sinCuerda * 0.7,
    `±${desvioDe(crudoC).toFixed(1)} px de mano → sin cuerda ±${sinCuerda.toFixed(1)}, medio ±${medio.toFixed(1)}, fuerte ±${fuerte.toFixed(1)}`);
  check('la cuerda: cuatro niveles, el primero apagado', OdiDraw.CUERDA_PX.length === 4 && OdiDraw.CUERDA_PX[0] === 0);
}

// ── Trazado SVG ──
{
  const uniforme = { id: 'a', width: 4, pts: [[0, 0, 1], [10, 10, 1], [20, 0, 1]] };
  const g1 = OdiDraw.strokeGeometry(uniforme);
  check('un trazo de grosor constante se pinta como línea', g1.mode === 'line');
  check('la línea empieza en el primer punto', g1.d.startsWith('M 0 0'));

  const variable = { id: 'b', width: 6, pts: [[0, 0, 0.4], [10, 10, 1.1], [20, 0, 0.5]] };
  const g2 = OdiDraw.strokeGeometry(variable);
  check('un trazo de grosor variable se pinta como contorno relleno', g2.mode === 'fill');
  check('el contorno se cierra', g2.d.trim().endsWith('Z'));
  // What made a thick stroke look made of squares: the outline was drawn with
  // straight segments. Now it's all curves, without a single straight one.
  check('el contorno es todo curvas, sin segmentos rectos',
    (g2.d.match(/Q /g) || []).length >= 10 && !/ L /.test(g2.d),
    `${(g2.d.match(/Q /g) || []).length} curvas`);

  // The tips are capped round: the outline must extend past the last point,
  // not be cut off flat on it.
  const recta = { id: 'd', width: 10, pts: [[0, 0, 1], [100, 0, 1], [200, 0, 0.6]] };
  const nums = OdiDraw.ribbonPath(recta.pts, recta.width)
    .match(/-?\d+(\.\d+)?/g).map(Number);
  let maxX = -Infinity, minX = Infinity;
  for (let i = 0; i < nums.length; i += 2) { maxX = Math.max(maxX, nums[i]); minX = Math.min(minX, nums[i]); }
  check('la punta final sobresale, no se corta en seco', maxX > 200.5, `llega a x=${maxX.toFixed(1)}`);
  check('el arranque también va redondeado', minX < -0.5, `empieza en x=${minX.toFixed(1)}`);

  check('un trazo sin puntos no produce dibujo', OdiDraw.strokeGeometry({ id: 'c', pts: [] }) === null);
}

// ── Measurements and movement ──
{
  const strokes = [
    { id: 'a', width: 4, pts: [[10, 10, 1], [50, 30, 1]] },
    { id: 'b', width: 4, pts: [[-5, 60, 1], [20, 80, 1]] },
  ];
  const b = OdiDraw.strokesBounds(strokes);
  check('la caja envuelve todos los trazos', b.x <= -5 && b.y <= 10 && b.x + b.w >= 50 && b.y + b.h >= 80,
    `x=${b.x.toFixed(1)} y=${b.y.toFixed(1)} w=${b.w.toFixed(1)} h=${b.h.toFixed(1)}`);
  check('la caja deja sitio al grosor de la línea', b.x < -5 && b.y < 10);
  check('sin trazos no hay caja', OdiDraw.strokesBounds([]) === null);

  const movido = OdiDraw.translateStrokes(strokes, 100, -10);
  check('mover desplaza todos los puntos', movido[0].pts[0][0] === 110 && movido[0].pts[0][1] === 0);
  check('mover no toca el original', strokes[0].pts[0][0] === 10);
}

// ── Eraser / selection ──
{
  const strokes = [
    { id: 'fondo', width: 4, pts: [[0, 0, 1], [100, 0, 1]] },
    { id: 'encima', width: 4, pts: [[50, -20, 1], [50, 20, 1]] },
  ];
  check('acierta el trazo bajo el puntero', OdiDraw.hitTest(strokes, 20, 1, 2) === 'fondo');
  check('donde se cruzan, gana el de encima', OdiDraw.hitTest(strokes, 50, 0, 2) === 'encima');
  check('lejos de todo no acierta nada', OdiDraw.hitTest(strokes, 300, 300, 2) === null);
  check('el grosor de la línea cuenta para acertarla',
    OdiDraw.hitStroke({ id: 'x', width: 30, pts: [[0, 0, 1], [100, 0, 1]] }, 50, 12, 0));
}

// ── The real eraser ──
// A straight stroke stored with just two points: the eraser in the middle
// must split it in two, even though there is no stored point there.
{
  const raya = [{ id: 'r', color: '#000', width: 4, pts: [[0, 0, 1], [200, 0, 1]] }];
  const partida = OdiDraw.eraseArea(raya, 100, 0, 10);
  check('la goma en medio parte la raya en dos', partida.length === 2, String(partida.length));
  const izq = partida[0], der = partida[1];
  const finIzq = izq && izq.pts[izq.pts.length - 1][0];
  const iniDer = der && der.pts[0][0];
  check('el hueco queda donde pasó la goma', finIzq > 80 && finIzq < 92 && iniDer > 108 && iniDer < 120, `${finIzq} … ${iniDer}`);
  check('los trozos conservan color y grosor', izq.color === '#000' && der.width === 4);
  check('cada trozo es un trazo nuevo, con su id', izq.id !== der.id && izq.id !== 'r');
  check('los trozos salen simplificados (una raya sigue siendo pocos puntos)', izq.pts.length <= 3 && der.pts.length <= 3,
    `${izq.pts.length} y ${der.pts.length}`);
  check('lejos de todo no cambia nada (y es la misma lista)', OdiDraw.eraseArea(raya, 100, 80, 10) === raya);
  check('en una punta solo recorta, no parte', OdiDraw.eraseArea(raya, 0, 0, 10).length === 1);
  check('una goma que lo cubre todo lo borra entero', OdiDraw.eraseArea(raya, 100, 0, 150).length === 0);
  // The line's edge counts: a thick line is hit before its center.
  const gorda = [{ id: 'g', width: 30, pts: [[0, 0, 1], [200, 0, 1]] }];
  check('una línea gorda se borra al rozar su borde', OdiDraw.eraseArea(gorda, 100, 20, 8).length === 2);
  // The thickness that varied along the way is kept in the pieces.
  const variable = [{ id: 'v', width: 6, pts: [[0, 0, 0.5], [200, 0, 1.1]] }];
  const v = OdiDraw.eraseArea(variable, 100, 0, 5);
  const fv = v[1] && v[1].pts[0][2];
  check('el grosor variable se reparte en el corte', fv > 0.75 && fv < 0.9, String(fv));
}

console.log(fallos === 0 ? '\nTodo correcto.' : `\n${fallos} prueba(s) fallidas.`);
process.exit(fallos === 0 ? 0 : 1);
