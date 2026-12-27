// The same card in several places, and parent/child cards.
//   node scripts/test-tarjetas.js
const T = require('../src/tarjetas.js');
let fallos = 0;
const check = (n, ok, extra) => { console.log(`${ok ? 'OK   ' : 'FALLA'} ${n}${extra ? ' — ' + extra : ''}`); if (!ok) fallos++; };
const cambia = (cs, cid, id, p) => ({ ...cs, [cid]: { ...cs[cid], items: cs[cid].items.map(i => i.id === id ? { ...i, ...p } : i) } });
const base = {
  p: { items: [
    { id: 'a', type: 'note', x: 0, y: 0, w: 100, h: 50, espejo: 'e1', content: { en: 'Ana' }, color: 'white' },
    { id: 'b', type: 'note', x: 500, y: 0, w: 200, h: 90, espejo: 'e1', content: { en: 'Ana' }, color: 'white' },
    { id: 'z', type: 'note', x: 9, y: 9, content: { en: 'other' } },
    { id: 'col', type: 'column', children: [{ id: 'c', type: 'note', espejo: 'e1', content: { en: 'Ana' }, color: 'white' }] },
  ] },
  q: { items: [{ id: 'd', type: 'note', espejo: 'e1', content: { en: 'Ana' }, color: 'white' }] },
  r: { items: [{ id: 'k', type: 'note', espejo: 'e2', content: { en: 'K' } }] },
};
{
  const n = T.iguala(base, cambia(base, 'p', 'a', { content: { en: 'Ana B' }, color: 'yellow', x: 40, w: 300, _editing: true }));
  const b = n.p.items[1], c = n.p.items[3].children[0], d = n.q.items[0];
  check('lo escrito en una llega a las demás', [b, c, d].every(i => i.content.en === 'Ana B' && i.color === 'yellow'));
  check('cada una conserva su sitio y su tamaño', b.x === 500 && b.w === 200 && b.h === 90 && !('_editing' in b));
  check('las que no son la misma tarjeta no se tocan', n.p.items[2] === base.p.items[2] && n.r === base.r);
  const m = cambia(base, 'p', 'a', { x: 77 });
  check('mover una no toca nada más', T.iguala(base, m) === m);
  const e = T.iguala(base, { ...base, q: { items: [{ ...d, content: { en: 'desde q' } }] } });
  check('también desde otro tablero', e.p.items[0].content.en === 'desde q');
  const hijo = { ...base, p: { items: base.p.items.map(i => i.id === 'col' ? { ...i, children: [{ ...i.children[0], content: { en: 'col' } }] } : i) } };
  check('y desde dentro de una columna', T.iguala(base, hijo).q.items[0].content.en === 'col');
}
{
  const con = cambia(cambia(base, 'p', 'a', { etiquetas: ['x'] }), 'p', 'b', { etiquetas: ['x'] });
  const sin = { ...con, p: { items: con.p.items.map(i => { if (i.id !== 'a') return i; const o = { ...i }; delete o.etiquetas; return o; }) } };
  check('quitar un campo lo quita en las demás', !('etiquetas' in T.iguala(con, sin).p.items[1]));
  const borra = { ...base, p: { items: base.p.items.slice(1) } };
  check('borrar una deja las otras', T.iguala(base, borra) === borra && T.apariciones(borra, 'e1').length === 3);
  const dos = cambia(cambia(base, 'p', 'a', { color: 'x1' }), 'p', 'b', { color: 'x2' });
  const r = T.iguala(base, dos);
  check('dos cambios a la vez acaban iguales', new Set([r.p.items[0], r.p.items[1], r.q.items[0]].map(i => i.color)).size === 1);
  check('se cuentan todas las apariciones', T.apariciones(base, 'e1').length === 4);
}
{
  const o = T.otraAparicion({ id: 'a', x: 1, y: 1, w: 5, espejo: 'e', grupo: 'g', bloqueado: true, padre: 'p', _editing: true, content: {} }, 'n', 7, 8);
  check('otra aparición: sin grupo, candado, padre ni campos del momento', o.id === 'n' && o.x === 7 && o.espejo === 'e' && !o.grupo && !o.bloqueado && !o.padre && !o._editing);
  check('un tablero o una columna no se repiten', !T.puedeRepetirse({ type: 'board' }) && !T.puedeRepetirse({ type: 'column' }) && T.puedeRepetirse({ type: 'image' }));
}
{
  const its = [{ id: 'm' }, { id: 'h1', padre: 'm' }, { id: 'h2', padre: 'm' }, { id: 'n', padre: 'h1' }, { id: 's', padre: 'ya-no-existe' }];
  check('hijas y nietas', T.descendencia(its, 'm').map(r => r.de + '>' + r.a).join() === 'm>h1,m>h2,h1>n');
  check('el padre', T.padreDe(its, 'n').id === 'h1' && T.padreDe(its, 's') === null);
  check('no se puede ser hija de una descendiente', !T.puedeSerHija(its, 'n', 'm') && !T.puedeSerHija(its, 'm', 'm') && T.puedeSerHija(its, 'h2', 'n'));
  check('un círculo en los datos no cuelga', T.descendencia([{ id: 'a', padre: 'b' }, { id: 'b', padre: 'a' }], 'a').length === 1);
}
{
  const c = T.sueltaCopias([{ id: '1', espejo: 'e1' }, { id: '2', espejo: 'e1', padre: 'm' }, { id: '3', espejo: 'e9' }], { m: 'M2' });
  check('copiar dos iguales: iguales entre sí, no con las de antes', c[0].espejo === c[1].espejo && c[0].espejo !== 'e1');
  check('copiar una sola: independiente', !('espejo' in c[2]));
  check('la hija copiada con su padre sigue a la copia', c[1].padre === 'M2');
}
{
  const l = T.linea({ x: 0, y: 0, w: 100, h: 100 }, { x: 300, y: 0, w: 100, h: 100 });
  check('la línea va de borde a borde', l.x1 === 100 && l.x2 === 300 && l.y1 === 50);
  check('si se pisan no hay línea', T.linea({ x: 0, y: 0, w: 100, h: 100 }, { x: 50, y: 0, w: 100, h: 100 }) === null);
}
{
  const n = { x: 0, y: 0, w: 100, h: 50 };
  check('sin nada en medio se queda donde iba', JSON.stringify(T.hueco([], n)) === '{"x":0,"y":0}');
  check('con otra debajo, va al hueco más cercano', JSON.stringify(T.hueco([{ x: 50, y: 0, w: 300, h: 60 }], n)) === '{"x":0,"y":80}');
}
console.log(fallos ? `\n${fallos} fallos` : '\nTodo bien');
process.exit(fallos ? 1 : 0);
