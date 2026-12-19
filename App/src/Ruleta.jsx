// =====================================================
// Oddinote — the roulette node
//
// The basics of the roulette that was requested, based on the one in a screenshot:
// without "people", with elements, and with the look of the application. When it spins
// it slows down like a real roulette wheel, a "tick" sounds each time a stud
// passes the arrow and, when it stops, a short prize sound, confetti and a
// banner with the one that came up.
//
// Redone on 17/10 twice. It seemed "too simple"; the first
// round, fairground style (thick ink, ring with bulbs), seemed uglier: it
// should be Apple style. Now it is a white plate with a soft shadow, the
// slices in soft colors separated by white lines, a small
// arrow, the button like iOS ones and the prize on a glass card.
// What spins (the slices and their names) goes in an SVG; what doesn't spin (the
// plate, the shine and the arrow) goes apart, still.
//
// With no elements a blank circle is shown that says so, with the button to
// add them right there. With one the wheel is already drawn, with that one and the gap
// of the second, which fills in as you type.
//
// What is stored in the node: the spin (item.giro) so it stays where it stopped, the
// last chosen (item.ultimo), the latest results (item.historial), whether
// the one that comes up is removed for the next (item.quitaGanador, for draws and
// turns) and how long the spin lasts (item.duracion). A removed element isn't
// deleted: it carries fuera: true and can be put back from the bar.
// =====================================================

// The colors each element is born with, in turn. The app's four
// first.
const RULETA_COLORES = ['#E6544F', '#F7DA84', '#90B968', '#3D5A80', '#955BA5', '#F2A65A', '#5BB5A2', '#E58FB0'];
// How long a spin lasts, according to what is chosen in the bar.
const RULETA_DURACIONES = { corta: 3000, normal: 5200, larga: 8500 };
// How far the slices reach; from there to the edge, the plate's white rim.
const RULETA_R = 92;
// How far from the center each name's center sits: halfway
// between the spin button (radius ~27) and the edge.
const RULETA_RADIO_TEXTO = 60;
// How many results are remembered.
const RULETA_HISTORIAL = 20;

// A single player for all the "ticks": a roulette sounds dozens of times
// per turn.
let ruletaAudio = null;
function ruletaSuena(tipo) {
  if (window.isAudioMuted) return;
  try {
    // The app's shared player (data.js), which suspends itself
    // on silence: a dedicated one stayed open forever.
    ruletaAudio = window.odiAudioCompartido ? window.odiAudioCompartido() : (ruletaAudio || new (window.AudioContext || window.webkitAudioContext)());
    const ctx = ruletaAudio;
    const k = (typeof window.audioVolume === 'number' ? window.audioVolume : 0.5) * 3.2;
    const ahora = ctx.currentTime;
    const tono = (desde, hasta, en, dur, g, onda) => {
      const o = ctx.createOscillator(), v = ctx.createGain();
      o.type = onda || 'triangle';
      o.connect(v); v.connect(ctx.destination);
      o.frequency.setValueAtTime(desde, ahora + en);
      if (hasta) o.frequency.exponentialRampToValueAtTime(hasta, ahora + en + dur);
      v.gain.setValueAtTime(Math.min(0.5, g * k), ahora + en);
      v.gain.exponentialRampToValueAtTime(0.0001, ahora + en + dur);
      o.start(ahora + en); o.stop(ahora + en + dur + 0.02);
    };
    if (tipo === 'tic') tono(1800, 900, 0, 0.03, 0.03, 'square');
    else if (tipo === 'premio') {
      // Do, mi, sol and high do, fast: a pocket fanfare.
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tono(f, null, i * 0.075, 0.34, 0.04));
      tono(1568, null, 0.3, 0.5, 0.025, 'sine');
    }
  } catch (e) {}
}

// ── The final confetti ──
// Requested: on stopping, a burst of confetti in the app's colors
// —green, red and white— and only little triangles, which are its
// other signature. Each one has the ink border of everything else, which also
// makes the white ones visible on the light canvas.
//
// It goes in an SVG over the wheel and in its same units (the wheel is 200),
// so it grows with it and moves with the canvas. It is animated by hand, frame
// by frame: they leave the center button in all directions, fall with a bit
// of gravity and air, spin and flatten like paper as they flip, and
// fade on their own. Then the SVG is removed.
const RULETA_CONFETI = ['#90B968', '#E6544F', '#FFFFFF'];
function ruletaConfeti(caja) {
  if (!caja) return;
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'ruleta-confeti');
  svg.setAttribute('viewBox', '-200 -200 400 400');
  const piezas = [];
  for (let i = 0; i < 96; i++) {
    const lado = 2.4 + Math.random() * 3.2;
    const p = document.createElementNS(NS, 'polygon');
    p.setAttribute('points', `0,${(-lado).toFixed(2)} ${(lado * 0.9).toFixed(2)},${(lado * 0.6).toFixed(2)} ${(-lado * 0.9).toFixed(2)},${(lado * 0.6).toFixed(2)}`);
    p.setAttribute('fill', RULETA_CONFETI[i % RULETA_CONFETI.length]);
    // With the Apple-style roulette, the border is no longer ink: a soft
    // rim, enough for the white ones to show on the light canvas.
    p.setAttribute('stroke', 'rgba(0,0,0,0.22)');
    p.setAttribute('stroke-width', '0.4');
    p.setAttribute('stroke-linejoin', 'round');
    svg.appendChild(p);
    const ang = Math.random() * Math.PI * 2;
    const vel = 120 + Math.random() * 190;
    const r0 = Math.random() * 12;
    piezas.push({
      el: p,
      x: Math.cos(ang) * r0, y: Math.sin(ang) * r0,
      vx: Math.cos(ang) * vel, vy: Math.sin(ang) * vel - 70,
      giro: Math.random() * 360, vg: (Math.random() - 0.5) * 820,
      volteo: 5 + Math.random() * 9,
      vida: 1.3 + Math.random() * 0.9,
    });
  }
  caja.appendChild(svg);
  // The confetti's time is the drawn one, not the clock's: on a slow
  // machine or with the window stalled, the triangles faded by
  // age before they had flown.
  let antes = performance.now();
  let t = 0;
  const paso = (ahora) => {
    const dt = Math.min(0.05, (ahora - antes) / 1000);
    antes = ahora;
    t += dt;
    let vivas = 0;
    for (const p of piezas) {
      if (t >= p.vida) { if (p.el.parentNode) p.el.remove(); continue; }
      vivas++;
      p.vx *= 1 - 1.5 * dt;
      p.vy = p.vy * (1 - 1.1 * dt) + 240 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.giro += p.vg * dt;
      const aplastado = Math.cos(t * p.volteo);
      const luz = Math.min(1, (p.vida - t) / 0.4);
      p.el.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) rotate(${p.giro.toFixed(0)}) scale(1 ${aplastado.toFixed(2)})`);
      p.el.setAttribute('opacity', luz.toFixed(2));
    }
    if (vivas) requestAnimationFrame(paso);
    else svg.remove();
  };
  requestAnimationFrame(paso);
}

// A slice's photo, shrunk (360 px on the long side, WebP) and INSIDE
// the element as a data: URL, like a project's cover. That way it doesn't
// go through the five places media of a node travels through (vault,
// Drive, replacements, cache and board to project): eight photos like this are a few
// hundred KB in the project. It is on purpose, not an oversight.
function ruletaEncogeFoto(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const k = Math.min(1, 360 / Math.max(img.naturalWidth, img.naturalHeight));
        const lienzo = document.createElement('canvas');
        lienzo.width = Math.max(1, Math.round(img.naturalWidth * k));
        lienzo.height = Math.max(1, Math.round(img.naturalHeight * k));
        lienzo.getContext('2d').drawImage(img, 0, 0, lienzo.width, lienzo.height);
        let src = lienzo.toDataURL('image/webp', 0.82);
        if (!/^data:image\/webp/.test(src)) src = lienzo.toDataURL('image/jpeg', 0.85);
        resolve(src);
      } catch (e) { resolve(null); }
      finally { URL.revokeObjectURL(url); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
    img.src = url;
  });
}
window.ruletaEncogeFoto = ruletaEncogeFoto;

// A point on the circumference, with 0 degrees at the TOP and turning clockwise.
function ruletaPunto(grados, radio) {
  const r = (grados - 90) * Math.PI / 180;
  return [Math.cos(r) * radio, Math.sin(r) * radio];
}

// The elements that are on the wheel: removed ones (fuera: true) stay
// in the list so they can be put back, but they don't spin.
function ruletaActivos(item) {
  return (Array.isArray(item.elementos) ? item.elementos : []).filter(e => e && !e.fuera);
}
window.ruletaActivos = ruletaActivos;

function RuletaItem({ item, lang, onUpdate }) {
  const elementos = Array.isArray(item.elementos) ? item.elementos : [];
  const activos = elementos.filter(e => !e.fuera);
  const n = activos.length;
  const [giro, setGiro] = React.useState(item.giro || 0);
  const [girando, setGirando] = React.useState(false);
  // Which names go upside down is decided with the spin AT REST: the one from before
  // a spin while it lasts, and the new one when it stops. Before it was decided without
  // counting the spin, and after a spin those on one side ended up on the
  // other, reversed. While it spins they aren't touched (they'd be seen flipping in jumps).
  // Up here and not next to the wheel: further down there is an early return (the empty
  // roulette) and a hook after it broke the node when adding elements.
  const reposoRef = React.useRef(giro);
  if (!girando) reposoRef.current = giro;
  const [ganador, setGanador] = React.useState(null);
  // The lights celebrate for a moment when the prize comes up.
  const [celebra, setCelebra] = React.useState(false);
  const [escribiendo, setEscribiendo] = React.useState(false);
  const [texto, setTexto] = React.useState('');
  // The last element added from the node itself: its slice enters with a
  // bounce from the center, so it is visible that what was typed arrived.
  const [recien, setRecien] = React.useState(null);
  // What was typed, also in a ref: on pressing Enter it is emptied AT ONCE, and the
  // "leave the field" that may arrive later doesn't add it again.
  const textoRef = React.useRef('');
  const ruedaRef = React.useRef(null);
  const flechaRef = React.useRef(null);
  // The arrow jumps a little when a stud hits it and returns with a bounce.
  // Before it trembled nonstop while the wheel spun, also just about to
  // stop. This way, when braking, the hits space out and the
  // arrow stops by itself. To the right because the wheel turns clockwise:
  // at the top, the slices go from left to right.
  const golpeFlecha = () => {
    const f = flechaRef.current;
    if (!f || !f.animate) return;
    f.animate([
      { transform: 'translateX(-50%) rotate(-16deg)' },
      { transform: 'translateX(-50%) rotate(0deg)' },
    ], { duration: 240, easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)' });
  };
  const animacion = React.useRef(null);
  // The node's latest state, for when the spin ends: the spin's closure was
  // created at the start, and whatever changed in between would be lost.
  const itemRef = React.useRef(item);
  itemRef.current = item;
  const idBase = 'ruleta-' + String(item.id).replace(/[^a-z0-9_-]/gi, '');

  const escribe = (v) => { textoRef.current = v; setTexto(v); };
  const anade = (t) => {
    const limpio = String(t || '').trim();
    if (!limpio) return;
    const actuales = Array.isArray(itemRef.current.elementos) ? itemRef.current.elementos : [];
    const id = `el-${Date.now()}-${Math.floor(Math.random() * 9999)}`;
    // With other elements, the one chosen before no longer means anything: it is dropped.
    onUpdate({ ultimo: null, elementos: [...actuales, {
      id,
      texto: limpio,
      color: RULETA_COLORES[actuales.length % RULETA_COLORES.length],
    }] });
    setRecien(id);
    window.playAudioTone && window.playAudioTone('create');
  };

  // While there is only one, the wheel is drawn with that one and the gap of
  // the second. Before, it stayed a blank circle with changing text,
  // and typing the first seemed to have done nothing.
  const lista = n === 1
    ? [activos[0], { id: '__hueco', texto: texto.trim() || '?', hueco: true }]
    : activos;
  const m = lista.length;
  const paso = m ? 360 / m : 360;

  const gira = () => {
    if (n < 2 || girando) return;
    const it = itemRef.current;
    let todos = Array.isArray(it.elementos) ? it.elementos : [];
    // With «quitar al que sale», the previous spin's winner leaves the wheel
    // now, at the start of the next one: that way it was seen coming out before leaving.
    if (it.quitaGanador && it.ultimo && todos.some(e => e.id === it.ultimo && !e.fuera)) {
      if (todos.filter(e => !e.fuera).length <= 2) {
        window.showToast && window.showToast(window.t('Solo quedan dos: vuelve a meter los que salieron para seguir.', 'Only two left: put back the ones that came out to keep going.'));
        return;
      }
      todos = todos.map(e => e.id === it.ultimo ? { ...e, fuera: true } : e);
    }
    const enRueda = todos.filter(e => !e.fuera);
    const pasoTirada = 360 / enRueda.length;
    const elegido = Math.floor(Math.random() * enRueda.length);
    // Where the arrow has to end up inside the chosen slice: anywhere
    // except stuck to the edges, which would look like cheating.
    const dentro = (0.15 + Math.random() * 0.7) * pasoTirada;
    const objetivo = elegido * pasoTirada + dentro;
    const duracion = RULETA_DURACIONES[it.duracion] || RULETA_DURACIONES.normal;
    const vueltas = Math.max(3, Math.round(duracion / 1000)) + Math.floor(Math.random() * 3);
    const base = giro - (((giro % 360) + 360) % 360) + 360 * vueltas;
    const final = base + ((360 - objetivo) % 360);
    if (todos !== it.elementos) onUpdate({ elementos: todos, ultimo: null });
    setGanador(null);
    setCelebra(false);
    setGirando(true);
    setGiro(final);

    // A "tick" each time a stud passes the arrow. The spin the wheel really
    // has on screen is read (the browser does the transition) instead of
    // computing it, so it sounds exactly when it is seen passing.
    let ultima = null;
    const mira = () => {
      const el = ruedaRef.current;
      if (el) {
        const t = getComputedStyle(el).transform;
        const mm = /matrix\(([^,]+),\s*([^,]+)/.exec(t);
        if (mm) {
          const ang = Math.atan2(parseFloat(mm[2]), parseFloat(mm[1])) * 180 / Math.PI;
          const arriba = ((360 - ang) % 360 + 360) % 360;
          const porcion = Math.floor(arriba / pasoTirada);
          if (ultima !== null && porcion !== ultima) { ruletaSuena('tic'); golpeFlecha(); }
          ultima = porcion;
        }
      }
      animacion.current = requestAnimationFrame(mira);
    };
    cancelAnimationFrame(animacion.current);
    animacion.current = requestAnimationFrame(mira);

    setTimeout(() => {
      cancelAnimationFrame(animacion.current);
      setGirando(false);
      const gano = enRueda[elegido];
      setGanador(gano ? gano.id : null);
      setCelebra(true);
      setTimeout(() => setCelebra(false), 1800);
      ruletaSuena('premio');
      ruletaConfeti(ruedaRef.current && ruedaRef.current.parentElement);
      const antes = Array.isArray(itemRef.current.historial) ? itemRef.current.historial : [];
      const patch = { giro: ((final % 360) + 360) % 360, ultimo: gano ? gano.id : null };
      if (gano) patch.historial = [{ id: gano.id, texto: gano.texto, color: gano.color, t: Date.now() }, ...antes].slice(0, RULETA_HISTORIAL);
      onUpdate(patch);
      // The spin is left in what is saved: that way the next turn starts from the
      // same place and doesn't unwind the previous five turns backwards.
      setGiro(((final % 360) + 360) % 360);
    }, duracion);
  };
  React.useEffect(() => () => cancelAnimationFrame(animacion.current), []);
  // Same with the one that just came up, if the elements change.
  React.useEffect(() => { if (!girando) setGanador(null); }, [n]);
  // With two it can already spin: the add field goes away on its own.
  React.useEffect(() => { if (n >= 2) { setEscribiendo(false); escribe(''); } }, [n]);
  React.useEffect(() => {
    const pedido = (e) => { if (e.detail === item.id) gira(); };
    window.addEventListener('odi-ruleta-girar', pedido);
    return () => window.removeEventListener('odi-ruleta-girar', pedido);
  });

  const elegidoId = n >= 2 ? (ganador || (!girando ? item.ultimo : null)) : null;
  const elegido = activos.find(e => e.id === elegidoId);
  // Remove the one that came up, by hand, from its banner.
  const quitaElegido = (e) => {
    e.stopPropagation();
    if (!elegido) return;
    if (n <= 2) {
      window.showToast && window.showToast(window.t('Hacen falta al menos dos en la rueda.', 'The wheel needs at least two.'));
      return;
    }
    onUpdate({ ultimo: null, elementos: elementos.map(x => x.id === elegido.id ? { ...x, fuera: true } : x) });
    setGanador(null);
    window.playAudioTone && window.playAudioTone('delete');
  };

  // The add button or the field, for when elements are missing. It stands alone and
  // with its key so it stays THE SAME when going from zero to one: if it
  // were rebuilt, the cursor would be lost between the first and the second.
  const anadir = n < 2 && (
    <div className="ruleta-anadir" key="anadir">
      {escribiendo ? (
        <input
          className="ruleta-campo"
          autoFocus
          value={texto}
          placeholder={n === 0
            ? window.t('Escribe y pulsa Intro', 'Type and press Enter')
            : window.t('El segundo, y pulsa Intro', 'The second one, then Enter')}
          onChange={(e) => escribe(e.target.value)}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') { const t = textoRef.current; escribe(''); anade(t); }
            if (e.key === 'Escape') { escribe(''); setEscribiendo(false); }
          }}
          onBlur={() => { const t = textoRef.current; escribe(''); if (t.trim()) anade(t); setEscribiendo(false); }}
        />
      ) : (
        <button
          className="ruleta-boton"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => { e.stopPropagation(); setEscribiendo(true); }}
        >
          <span className="material-symbols-rounded">add</span>
          {n === 0 ? window.t('Añadir elemento', 'Add item') : window.t('Añadir otro', 'Add another')}
        </button>
      )}
    </div>
  );

  // What doesn't spin: the plate (white, with its soft shadow, underneath) and on top a
  // very faint shine that stays still while the wheel turns.
  const fondo = (
    <svg className="ruleta-fondo" viewBox="-100 -100 200 200" aria-hidden="true" key="fondo">
      <circle r="99" className="ruleta-plato"/>
    </svg>
  );
  const marco = (
    <svg className={`ruleta-marco ${celebra ? 'celebra' : ''}`} viewBox="-100 -100 200 200" aria-hidden="true" key="marco">
      <defs>
        <radialGradient id={`${idBase}-luz`} cx="0" cy={-RULETA_R * 0.35} r={RULETA_R * 1.1} gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.22"/>
          <stop offset="60%" stopColor="#FFFFFF" stopOpacity="0"/>
        </radialGradient>
      </defs>
      {n >= 1 && <circle r={RULETA_R} fill={`url(#${idBase}-luz)`}/>}
      <circle r={RULETA_R} className="ruleta-filo"/>
      <circle r="99" className="ruleta-plato-borde"/>
    </svg>
  );
  // The arrow: a small triangle with rounded tips, like iOS ones.
  const flecha = (
    <div className="ruleta-flecha" ref={flechaRef} key="flecha">
      <svg viewBox="0 0 24 26" aria-hidden="true">
        <path d="M4.2 2.5 H19.8 A2.6 2.6 0 0 1 22 6.4 L14.2 22.6 A2.5 2.5 0 0 1 9.8 22.6 L2 6.4 A2.6 2.6 0 0 1 4.2 2.5 Z" className="ruleta-flecha-cuerpo"/>
      </svg>
    </div>
  );

  // ── With no elements ──
  if (n === 0) {
    const fuera = elementos.length;
    return (
      <div className="ruleta cero">
        <div className="ruleta-rueda-caja">
          <div className="ruleta-vacia" key="vacia">
            <div className="ruleta-vacia-texto">
              {fuera
                ? window.t('Han salido todos. Vuelve a meterlos desde la barra.', 'They have all come out. Put them back from the bar.')
                : window.t('Añade al menos dos elementos para girar la ruleta.', 'Add at least two items to spin the wheel.')}
            </div>
          </div>
          {anadir}
        </div>
      </div>
    );
  }

  // ── The wheel ──
  const porciones = lista.map((el, i) => {
    const a0 = i * paso, a1 = (i + 1) * paso;
    const [x0, y0] = ruletaPunto(a0, RULETA_R);
    const [x1, y1] = ruletaPunto(a1, RULETA_R);
    const grande = a1 - a0 > 180 ? 1 : 0;
    const medio = (a0 + a1) / 2;
    // The element's color, softened (see ruletaSuave): vivid and dark ones at the
    // same time are tiring, and the black name has to be readable on all of them.
    const color = el.hueco ? null : ruletaSuave(el.color || RULETA_COLORES[i % RULETA_COLORES.length]);
    // The name runs along the radius, CENTERED in its slice and at the same
    // distance from the center in all of them (RULETA_RADIO_TEXTO). In the half that
    // ends up on the left on screen it is flipped so it isn't read upside
    // down.
    const giroTexto = medio - 90;
    const enPantalla = (((giroTexto + reposoRef.current) % 360) + 360) % 360;
    const volteado = enPantalla > 90 && enPantalla < 270;
    // Always dark, by design: choosing it by how dark each slice is
    // made some come out white and others black, and it looked random. With
    // the softened colors it is readable on all; over a photo it gets a halo.
    const oscura = false;
    // The one that came up moves out a little, as if emerging.
    const [sx, sy] = ruletaPunto(medio, 2.4);
    return { el, i, color, medio, volteado, giroTexto, oscura, sx, sy,
      d: `M0 0 L${x0.toFixed(3)} ${y0.toFixed(3)} A${RULETA_R} ${RULETA_R} 0 ${grande} 1 ${x1.toFixed(3)} ${y1.toFixed(3)} Z` };
  });
  const maxLetras = m <= 4 ? 16 : m <= 8 ? 12 : 9;
  // Each slice's font can't be taller than the slice's width
  // where the text starts (about 34 from the center): with 60 elements
  // they stacked on top of each other. Up to 24 it keeps its size.
  const letraPorcion = Math.min(8, Math.max(3, (2 * Math.PI * 34 / Math.max(1, m)) * 0.9));
  const conFotos = lista.some(el => el.imagen && !el.hueco);
  const hayElegido = !!(elegido && !girando);

  return (
    <div className={`ruleta ${n === 1 ? 'uno' : ''} ${girando ? 'girando' : ''} ${hayElegido ? 'con-elegido' : ''}`}>
      <div className="ruleta-rueda-caja">
        {fondo}
        <svg
          key="rueda"
          ref={ruedaRef}
          className="ruleta-rueda"
          viewBox="-100 -100 200 200"
          style={{
            transform: `rotate(${giro}deg)`,
            transition: girando ? `transform ${RULETA_DURACIONES[item.duracion] || RULETA_DURACIONES.normal}ms cubic-bezier(0.12, 0.72, 0.1, 1)` : 'none',
          }}
        >
          <defs>
            {/* The photos: each one cropped to its slice, and a common
                fade that leaves them whole at the edge (the widest part, where
                they shine most) and erases them toward the center, where the name goes. */}
            {conFotos && porciones.filter(p => p.el.imagen && !p.el.hueco).map(p => (
              <clipPath key={'c' + p.el.id} id={`${idBase}-recorte-${p.i}`}><path d={p.d}/></clipPath>
            ))}
            {conFotos && (
              <radialGradient id={`${idBase}-desvanece`} cx="0" cy="0" r={RULETA_R} gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0"/>
                <stop offset="32%" stopColor="#FFFFFF" stopOpacity="0.08"/>
                <stop offset="100%" stopColor="#FFFFFF" stopOpacity="1"/>
              </radialGradient>
            )}
            {conFotos && (
              <mask id={`${idBase}-mascara`} maskUnits="userSpaceOnUse" x="-100" y="-100" width="200" height="200">
                <rect x="-100" y="-100" width="200" height="200" fill={`url(#${idBase}-desvanece)`}/>
              </mask>
            )}
          </defs>
          {porciones.map(p => {
            const sale = hayElegido && p.el.id === elegido.id;
            return (
              <path
                key={p.el.id}
                d={p.d}
                fill={p.color || undefined}
                className={`ruleta-porcion ${p.el.hueco ? 'fantasma' : ''} ${p.el.id === recien ? 'nueva' : ''} ${hayElegido && !sale ? 'apagada' : ''} ${sale ? 'sale' : ''}`}
                style={sale ? { transform: `translate(${p.sx}px, ${p.sy}px)` } : undefined}
                onAnimationEnd={p.el.id === recien ? () => setRecien(null) : undefined}
              />
            );
          })}
          {/* On top of its color: the photo, rotated to face outward and
              covering its slice without distortion (like object-fit: cover). */}
          {conFotos && (
            <g mask={`url(#${idBase}-mascara)`} className="ruleta-fotos">
              {porciones.filter(p => p.el.imagen && !p.el.hueco).map(p => {
                const ancho = Math.min(RULETA_R * 2, 2 * RULETA_R * Math.sin(Math.min(paso, 180) / 2 * Math.PI / 180)) + 4;
                return (
                  <g key={'f' + p.el.id} clipPath={`url(#${idBase}-recorte-${p.i})`}
                    style={{ opacity: hayElegido && p.el.id !== elegido.id ? 0.35 : 1 }}>
                    <image href={p.el.imagen} x={-ancho / 2} y={-RULETA_R - 2} width={ancho} height={RULETA_R + 2}
                      preserveAspectRatio="xMidYMid slice" transform={`rotate(${p.medio})`}/>
                  </g>
                );
              })}
            </g>
          )}
          {/* A white line between slices, from the button to the edge: it separates
              them without painting anything on top (thinner when there are many). */}
          {n >= 2 && lista.map((el, i) => {
            const [x0, y0] = ruletaPunto(i * paso, 15);
            const [x, y] = ruletaPunto(i * paso, RULETA_R + 1);
            return <line key={'s' + el.id} x1={x0} y1={y0} x2={x} y2={y} className="ruleta-raya" style={m > 24 ? { strokeWidth: 0.8 } : undefined}/>;
          })}
          {porciones.map(p => (
            <text
              key={'n' + p.el.id}
              className={`ruleta-texto ${p.el.hueco ? 'fantasma' : ''} ${(p.el.imagen || p.oscura) ? 'con-halo' : ''}`}
              textAnchor="middle"
              dominantBaseline="central"
              style={{
                opacity: hayElegido && p.el.id !== elegido.id ? 0.35 : 1,
                // With CSS transform and not the attribute, so that on stopping those
                // that end up upside down flip by turning in place
                // (and when adding a slice, the others slide to theirs).
                transform: `rotate(${p.giroTexto}deg) translateX(${RULETA_RADIO_TEXTO}px) rotate(${p.volteado ? 180 : 0}deg)`,
                fontSize: letraPorcion < 8 ? letraPorcion + 'px' : undefined,
              }}
            >
              {p.el.texto.length > maxLetras ? p.el.texto.slice(0, maxLetras - 1) + '…' : p.el.texto}
            </text>
          ))}
        </svg>
        {marco}
        {flecha}
        <button
          key="centro"
          className={`ruleta-centro ${n < 2 ? 'espera' : ''}`}
          disabled={girando || n < 2}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => { e.stopPropagation(); gira(); }}
          title={n < 2 ? window.t('Falta uno más para poder girar', 'One more to be able to spin') : window.t('Girar la ruleta', 'Spin the wheel')}
        >
          {girando ? <span className="material-symbols-rounded ruleta-centro-gira">cached</span> : window.t('Girar', 'Spin')}
        </button>
        {hayElegido && (
          <div className={'ruleta-premio' + (elegido.texto.length > 22 ? ' largo' : '')} key={elegido.id + String(item.giro)}>
            <i className="ruleta-premio-color" style={{ background: ruletaSuave(elegido.color || RULETA_COLORES[0]) }}/>
            <span className="ruleta-premio-texto">
              <span className="ruleta-premio-eti">{window.t('Ha salido', 'The wheel says')}</span>
              <span className="ruleta-premio-nombre">{elegido.texto}</span>
            </span>
            {n > 2 && (
              <button className="ruleta-premio-quitar" onMouseDown={(e) => e.stopPropagation()} onClick={quitaElegido}
                title={window.t('Quitarlo de la rueda (se puede volver a meter desde la barra)', 'Take it off the wheel (it can be put back from the bar)')}>
                {window.t('Quitar', 'Remove')}
              </button>
            )}
          </div>
        )}
        {anadir}
      </div>
    </div>
  );
}

// How light a color is (0 black, 1 white).
function ruletaBrillo(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return 1;
  const v = parseInt(m[1], 16);
  return (0.299 * (v >> 16) + 0.587 * ((v >> 8) & 255) + 0.114 * (v & 255)) / 255;
}
// A slice's color, softened like Apple's: it is mixed with white just
// enough to make it light (brightness of at least 0.62) so the dark name
// reads on top; a yellow barely changes and a dark blue becomes a soft
// blue. What is stored doesn't change: it is only how it is painted.
const ruletaSuaves = {};
function ruletaSuave(hex) {
  if (ruletaSuaves[hex]) return ruletaSuaves[hex];
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return hex;
  const v = parseInt(m[1], 16);
  const r = v >> 16, g = (v >> 8) & 255, b = v & 255;
  let k = 0.12;
  const mezcla = (c, f) => Math.round(c + (255 - c) * f);
  while (k < 0.8 && (0.299 * mezcla(r, k) + 0.587 * mezcla(g, k) + 0.114 * mezcla(b, k)) / 255 < 0.62) k += 0.04;
  const sale = '#' + [mezcla(r, k), mezcla(g, k), mezcla(b, k)].map(c => c.toString(16).padStart(2, '0')).join('');
  ruletaSuaves[hex] = sale;
  return sale;
}
window.ruletaSuave = ruletaSuave;

window.RuletaItem = RuletaItem;
// The triangle confetti, for whoever celebrates something most (the progress
// node on reaching 100 %).
window.odiConfeti = ruletaConfeti;
