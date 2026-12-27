// =====================================================
// Oddinote — what is seen and pressed of related cards: the same card in
// several places and parent/child cards. The rules are in src/tarjetas.js.
//
// Three pieces:
//   RelacionesLineas  the lines and frames that light up when a card is chosen
//   RelacionesBarra   the little bar below that card: jump, see all, add
//   PanelRelaciones   the "Related" panel of the node's bar
// =====================================================

// The rects come from getNodeRect: a card inside a column counts too.
function odiParejas(items, id, espejo) {
  const T = window.OdiTarjetas;
  const familia = T.descendencia(items, id);
  const padre = T.padreDe(items, id);
  if (padre) familia.push({ de: padre.id, a: id });
  const iguales = [];
  if (espejo) items.forEach(i => {
    if (i.espejo === espejo && i.id !== id) iguales.push(i.id);
    (i.children || []).forEach(h => { if (h.espejo === espejo && h.id !== id) iguales.push(h.id); });
  });
  return { familia, iguales };
}

function RelacionesLineas({ items, id, espejo }) {
  const T = window.OdiTarjetas;
  const { familia, iguales } = odiParejas(items, id, espejo);
  if (!familia.length && !iguales.length) return null;
  const caja = (x) => window.getNodeRect(x, items);
  const trazos = [
    ...familia.map(r => ({ ...r, clase: 'familia' })),
    ...iguales.map(a => ({ de: id, a, clase: 'igual' })),
  ].map(r => {
    const a = caja(r.de), b = caja(r.a);
    const l = a && b && T.linea(a, b);
    return l && { ...r, l };
  }).filter(Boolean);
  const marcos = [...new Set([...familia.flatMap(r => [r.de, r.a]), ...iguales])].filter(x => x !== id);
  return (
    <>
      <svg className="relaciones" width="1" height="1" aria-hidden="true">
        {trazos.map(t => (
          <g key={t.de + '>' + t.a} className={'relacion-' + t.clase}>
            <line x1={t.l.x1} y1={t.l.y1} x2={t.l.x2} y2={t.l.y2}/>
            {t.clase === 'familia' && <circle cx={t.l.x2} cy={t.l.y2} r="4.5"/>}
          </g>
        ))}
      </svg>
      {marcos.map(x => {
        const r = caja(x);
        return r && <div key={x} className={'relacion-marco' + (iguales.includes(x) ? ' igual' : '')}
          style={{ left: r.x - 5, top: r.y - 5, width: r.w + 10, height: r.h + 10 }}/>;
      })}
    </>
  );
}

function RelacionesBarra({ info, estilo, acciones }) {
  if (info.veces < 2 && !info.hijas && !info.padre) return null;
  const Icono = ({ n }) => <span className="material-symbols-rounded">{n}</span>;
  return (
    <div className="seleccion-barra relaciones-barra" style={estilo}
      onMouseDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      {info.veces > 1 && (
        <button className="rel-siguiente" onClick={acciones.siguiente}
          title={window.t('Es la misma tarjeta en varios sitios: lo que cambies aquí cambia en todos. Pulsa para ir al siguiente.', 'This is the same card in several places: what you change here changes in all of them. Press to go to the next one.')}>
          <Icono n="filter_none"/>
          <span>{window.t(`Sitio ${info.puesto} de ${info.veces}`, `Place ${info.puesto} of ${info.veces}`)}</span>
          <Icono n="chevron_right"/>
        </button>
      )}
      {info.padre && (
        <button className="rel-padre" onClick={acciones.irAlPadre} title={window.t('Ir a su tarjeta padre', 'Go to its parent card')}>
          <Icono n="arrow_upward"/>
          <span className="rel-nombre">{info.padre}</span>
        </button>
      )}
      {info.padre && (
        <button className="rel-hermana" onClick={acciones.nuevaHermana} title={window.t('Otra hija del mismo padre', 'Another child of the same parent')}>
          <Icono n="add"/>
        </button>
      )}
      {info.hijas > 0 && (
        <button className="rel-ver" onClick={acciones.verFamilia} title={window.t('Ver toda la familia en pantalla', 'Fit the whole family on screen')}>
          <Icono n="account_tree"/>
          <span>{info.hijas === 1 ? window.t('1 hija', '1 child') : window.t(`${info.hijas} hijas`, `${info.hijas} children`)}</span>
        </button>
      )}
      {info.hijas > 0 && (
        <button className="rel-todas" onClick={acciones.eligeFamilia} title={window.t('Seleccionar la familia entera, para moverla junta', 'Select the whole family, to move it together')}>
          <Icono n="select_all"/>
        </button>
      )}
      {info.hijas > 0 && (
        <button className="rel-nueva" onClick={acciones.nuevaHija} title={window.t('Añadir una tarjeta hija', 'Add a child card')}>
          <Icono n="add"/>
        </button>
      )}
    </div>
  );
}

function PanelRelaciones({ item, info, acciones, enColumna }) {
  const Boton = ({ clase, icono, texto, onClick }) => (
    <button className={'rel-opcion ' + clase} onClick={onClick}>
      <span className="material-symbols-rounded">{icono}</span><span>{texto}</span>
    </button>
  );
  const seRepite = window.OdiTarjetas.puedeRepetirse(item);
  return (
    <div className="ctx-popout rel-panel" onMouseDown={(e) => e.stopPropagation()}>
      {seRepite && (
        <div className="ctx-pop-section">
          <div className="ctx-pop-title">{window.t('La misma tarjeta en varios sitios', 'The same card in several places')}</div>
          <p className="rel-nota">{info.veces > 1
            ? window.t(`Está en ${info.veces} sitios. Lo que cambies en uno cambia en todos.`, `It is in ${info.veces} places. What you change in one changes in all.`)
            : window.t('No es una copia: lo que cambies en una cambia en la otra.', 'Not a copy: what you change in one changes in the other.')}</p>
          {!enColumna && <Boton clase="repite" icono="filter_none" texto={window.t('Repetirla aquí al lado', 'Repeat it right here')} onClick={acciones.repite}/>}
          {info.veces > 1 && <Boton clase="sigue" icono="arrow_outward" texto={window.t('Ir al siguiente sitio', 'Go to the next place')} onClick={acciones.siguiente}/>}
          {info.veces > 1 && <Boton clase="separa" icono="link_off" texto={window.t('Separar esta de las demás', 'Detach this one from the rest')} onClick={acciones.separa}/>}
          {!enColumna && <Boton clase="lleva" icono="drive_file_move" texto={window.t('Ponerla también en otro tablero…', 'Put it in another board too…')} onClick={acciones.lleva}/>}
        </div>
      )}
      {!enColumna && (
        <div className="ctx-pop-section">
          <div className="ctx-pop-title">{window.t('Tarjetas padre e hijas', 'Parent and child cards')}</div>
          <p className="rel-nota">{window.t('Un objetivo y sus tareas, por ejemplo. Al elegir una se iluminan las demás.', 'A goal and its tasks, for example. Choosing one lights up the others.')}</p>
          <Boton clase="nueva" icono="add" texto={window.t('Nueva tarjeta hija', 'New child card')} onClick={acciones.nuevaHija}/>
          <Boton clase="elige" icono="ads_click" texto={window.t('Elegir hijas en el lienzo…', 'Pick children on the canvas…')} onClick={acciones.eligeHijas}/>
          <Boton clase="padre" icono="arrow_upward" texto={info.padre ? window.t('Cambiar su tarjeta padre…', 'Change its parent card…') : window.t('Elegir su tarjeta padre…', 'Pick its parent card…')} onClick={acciones.eligePadre}/>
          {info.padre && <Boton clase="suelta" icono="link_off" texto={window.t(`Quitar de «${info.padre}»`, `Remove from "${info.padre}"`)} onClick={acciones.suelta}/>}
        </div>
      )}
    </div>
  );
}

window.RelacionesLineas = RelacionesLineas;
window.RelacionesBarra = RelacionesBarra;
window.PanelRelaciones = PanelRelaciones;
