// =====================================================
// Oddinote — tags on nodes, and filtering by them.
//
// Requested on GitHub (AmorPax's discussion, 12/12): being able to give properties to
// notes and documents and then see together those that share one, because on a
// large canvas ideas from the same category end up scattered.
//
// · Each node carries `etiquetas: ['personaje', 'idea']` (free text). It travels
//   with the node like everything else (vault, Drive, the view link).
// · "Tags" on the node's bar (also right click → Tags… and
//   Ctrl+Shift+E): PanelEtiquetas, with the node's and the project's.
// · The tag button next to the canvas search: lists the project's
//   tags with how many nodes there are here and on which other boards. Picking one
//   leaves in view only the nodes that carry it (the rest are dimmed, as
//   with the search), and from the list you jump to another board.
// · Tags are shown above each node; a click on one filters by it.
// =====================================================

// A fixed color per tag, to recognize them at a glance (always the
// same one for the same name).
const COLORES_ETIQUETA = ['#90b968', '#e6544f', '#5b8fd6', '#d9a63a', '#9a6fc4', '#3fa89c', '#d97a9b', '#7d7a7d'];
function colorEtiqueta(t) {
  let h = 0;
  for (const c of String(t || '').toLowerCase()) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return COLORES_ETIQUETA[h % COLORES_ETIQUETA.length];
}
const limpiaEtiqueta = (t) => String(t || '').replace(/^#+/, '').replace(/\s+/g, ' ').trim().slice(0, 40);

// All the project's tags: how many nodes carry them on each board.
// `lienzos`: the project's; `titulo(cid)`: a board's name.
function recuentoEtiquetas(lienzos, titulo) {
  const mapa = new Map();
  Object.keys(lienzos || {}).forEach(cid => {
    const c = lienzos[cid];
    const visita = (it) => {
      (it && it.etiquetas || []).forEach(t => {
        const k = limpiaEtiqueta(t);
        if (!k) return;
        if (!mapa.has(k)) mapa.set(k, { etiqueta: k, total: 0, por: {} });
        const e = mapa.get(k);
        e.total++;
        e.por[cid] = (e.por[cid] || 0) + 1;
      });
      (it && it.children || []).forEach(visita);
    };
    (c && c.items || []).forEach(visita);
  });
  return [...mapa.values()]
    .map(e => ({ ...e, tableros: Object.keys(e.por).map(cid => ({ cid, n: e.por[cid], titulo: titulo ? titulo(cid) : cid })) }))
    .sort((a, b) => b.total - a.total || a.etiqueta.localeCompare(b.etiqueta));
}

function ChipEtiqueta({ t, onQuita, onClick, activa }) {
  return (
    <span className={'chip-etiqueta' + (activa ? ' activa' : '')} style={{ '--etiqueta': colorEtiqueta(t) }} onClick={onClick}>
      <i/>{t}
      {onQuita && (
        <button type="button" onClick={(e) => { e.stopPropagation(); onQuita(); }} title={window.t('Quitar', 'Remove')}>
          <span className="material-symbols-rounded">close</span>
        </button>
      )}
    </span>
  );
}

// The tags panel on the node's bar (16/12, after "it's not at all
// intuitive": the previous window appeared in the middle of the screen, covering
// everything, and you had to guess it existed). Now it works like the other panels of
// the left bar and like Notion's properties: a
// field with the tags inside and, below, the list to choose one that already
// exists or create a new one. Up/down arrows and Enter to choose.
function PanelEtiquetas({ etiquetas, todas, onCambia }) {
  const [texto, setTexto] = React.useState('');
  const [marcada, setMarcada] = React.useState(0);
  const campoRef = React.useRef(null);
  // Cursor to the field, to type right away. Twice: the canvas's invisible
  // paste field takes focus at 50 ms and used to take it away.
  React.useEffect(() => {
    const pon = () => { const c = campoRef.current; if (c && document.activeElement !== c) c.focus(); };
    const t1 = setTimeout(pon, 30), t2 = setTimeout(pon, 160);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, []);
  const propias = (etiquetas || []).map(limpiaEtiqueta).filter(Boolean);
  const tiene = (t) => propias.some(p => p.toLowerCase() === t.toLowerCase());
  const buscado = limpiaEtiqueta(texto);
  const opciones = (todas || [])
    .filter(e => !tiene(e.etiqueta))
    .filter(e => !buscado || e.etiqueta.toLowerCase().includes(buscado.toLowerCase()))
    .slice(0, 8)
    .map(e => ({ etiqueta: e.etiqueta, total: e.total }));
  const existe = buscado && (todas || []).some(e => e.etiqueta.toLowerCase() === buscado.toLowerCase());
  if (buscado && !existe && !tiene(buscado)) opciones.push({ etiqueta: buscado, nueva: true });
  const pon = (t) => {
    const k = limpiaEtiqueta(t);
    setTexto(''); setMarcada(0);
    if (!k || tiene(k)) return;
    onCambia([...propias, k]);
    window.playAudioTone && window.playAudioTone('click');
  };
  const quita = (t) => onCambia(propias.filter(p => p !== t));
  return (
    <div className="ctx-popout panel-etiquetas" onMouseDown={(e) => e.stopPropagation()}>
      <div className="ctx-pop-section">
        <div className="ctx-pop-title">{window.t('Etiquetas', 'Tags')}</div>
        <div className="etq-campo" onMouseDown={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); campoRef.current && campoRef.current.focus(); } }}>
          {propias.map(t => <ChipEtiqueta key={t} t={t} onQuita={() => quita(t)}/>)}
          <input
            ref={campoRef}
            value={texto}
            placeholder={propias.length ? '' : window.t('Busca o crea una…', 'Search or create one…')}
            onChange={(e) => { setTexto(e.target.value); setMarcada(0); }}
            onKeyDown={(e) => {
              // So that no key reaches the canvas (Backspace would delete the node).
              e.stopPropagation();
              if (e.key === 'ArrowDown') { e.preventDefault(); setMarcada(m => Math.min(opciones.length - 1, m + 1)); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setMarcada(m => Math.max(0, m - 1)); }
              else if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); if (opciones[marcada]) pon(opciones[marcada].etiqueta); else pon(texto); }
              else if (e.key === 'Backspace' && !texto && propias.length) quita(propias[propias.length - 1]);
              else if (e.key === 'Escape') e.currentTarget.blur();
            }}
          />
        </div>
        <div className="etq-lista">
          <div className="etq-lista-titulo">
            {buscado ? window.t('Elige una o créala', 'Pick one or create it')
              : opciones.length ? window.t('Las del proyecto', 'In this project') : ''}
          </div>
          {opciones.map((o, k) => (
            <button key={(o.nueva ? '+' : '') + o.etiqueta} type="button"
              className={'etq-opcion' + (k === marcada ? ' marcada' : '')}
              onMouseEnter={() => setMarcada(k)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pon(o.etiqueta)}>
              {o.nueva ? (
                <>
                  <span className="material-symbols-rounded">add</span>
                  <span className="etq-opcion-texto">{window.t('Crear', 'Create')}</span>
                  <ChipEtiqueta t={o.etiqueta}/>
                </>
              ) : (
                <>
                  <ChipEtiqueta t={o.etiqueta}/>
                  <span className="etq-opcion-cuenta">{o.total}</span>
                </>
              )}
            </button>
          ))}
          {!opciones.length && !buscado && (
            <div className="etq-vacio">{propias.length
              ? window.t('No hay más etiquetas en el proyecto. Escribe para crear otra.', 'No other tags in the project. Type to create another.')
              : window.t('Escribe un nombre (por ejemplo «personaje» o «pendiente») y pulsa Intro.', 'Type a name (for example “character” or “to do”) and press Enter.')}</div>
          )}
        </div>
      </div>
      <div className="ctx-pop-section etq-pie">
        <span className="material-symbols-rounded">label</span>
        <span>{window.t('Para ver juntos los nodos con una etiqueta, pulsa «Etiquetas» arriba, junto al buscador, o haz clic en la etiqueta encima del nodo.', 'To see the nodes with a tag together, press “Tags” at the top next to the search box, or click the tag above the node.')}</span>
      </div>
    </div>
  );
}

// The filter menu, below the canvas search. Checkboxes (17/12): several
// can be ticked and the menu doesn't close on ticking; the nodes that
// carry ANY of the ticked ones are shown.
function MenuFiltroEtiquetas({ lista, actual, activas, onAlterna, onLimpia, onIr, onClose }) {
  // It closes when clicking outside. Without the usual layer (crumb-path-scrim): the
  // search has a transform, and inside it a "fixed" layer doesn't cover the
  // screen but only the search.
  const cajaRef = React.useRef(null);
  React.useEffect(() => {
    const fuera = (e) => {
      if (cajaRef.current && !cajaRef.current.contains(e.target) && !(e.target.closest && e.target.closest('.mini-search-etiquetas'))) onClose();
    };
    window.addEventListener('mousedown', fuera, true);
    return () => window.removeEventListener('mousedown', fuera, true);
  }, []);
  const marcadas = activas || [];
  return (
    <div ref={cajaRef} className="menu-etiquetas" onMouseDown={(e) => e.stopPropagation()}>
      <div className="menu-etiquetas-cabeza">
        <span className="crumb-path-title">{window.t('Filtrar por etiquetas', 'Filter by tags')}</span>
        {marcadas.length > 0 && (
          <button type="button" className="menu-etiquetas-limpia" onClick={onLimpia}>{window.t('Quitar todas', 'Clear all')}</button>
        )}
      </div>
      {!lista.length && <p className="etiquetas-vacio" style={{ padding: '4px 10px 8px' }}>{window.t('Aún no hay etiquetas. Elige un nodo y pulsa «Etiquetas» en su barra de la izquierda.', 'No tags yet. Select a node and press “Tags” in its bar on the left.')}</p>}
      {lista.map(e => {
        const aqui = e.por[actual] || 0;
        const on = marcadas.includes(e.etiqueta);
        const fuera = e.tableros.filter(tb => tb.cid !== actual);
        return (
          <div key={e.etiqueta} className={'menu-etiquetas-grupo' + (on ? ' activa' : '')}>
            <button type="button" role="checkbox" aria-checked={on} className="menu-etiquetas-fila" onClick={() => onAlterna(e.etiqueta)}>
              <span className={'menu-etiquetas-casilla' + (on ? ' on' : '')}>
                {on && <span className="material-symbols-rounded">check</span>}
              </span>
              <ChipEtiqueta t={e.etiqueta}/>
              <span className="menu-etiquetas-cuenta">{window.t(`${aqui} aquí`, `${aqui} here`)}</span>
            </button>
            {on && fuera.map(tb => (
              <button key={tb.cid} type="button" className="menu-etiquetas-tablero" onClick={() => onIr(tb.cid)}>
                <span className="material-symbols-rounded">dashboard</span>
                <span className="menu-etiquetas-nombre">{tb.titulo}</span>
                <span className="menu-etiquetas-cuenta">{tb.n}</span>
              </button>
            ))}
          </div>
        );
      })}
      {marcadas.length > 1 && (
        <p className="menu-etiquetas-nota">{window.t('Se ven los nodos que llevan cualquiera de las marcadas.', 'Nodes with any of the ticked tags are shown.')}</p>
      )}
    </div>
  );
}

window.OdiEtiquetas = { colorEtiqueta, limpiaEtiqueta, recuentoEtiquetas };
window.ChipEtiqueta = ChipEtiqueta;
window.PanelEtiquetas = PanelEtiquetas;
window.MenuFiltroEtiquetas = MenuFiltroEtiquetas;
