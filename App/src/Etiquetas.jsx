// =====================================================
// Oddinote — etiquetas en los nodos, y filtrar por ellas.
//
// Pedido en GitHub (discusión de AmorPax, 12/12): poder dar propiedades a
// notas y documentos y luego ver juntos los que comparten una, porque en un
// lienzo grande las ideas de una misma categoría quedan repartidas.
//
// · Cada nodo lleva `etiquetas: ['personaje', 'idea']` (texto libre). Viaja
//   con el nodo como todo lo demás (bóveda, Drive, el enlace para ver).
// · Clic derecho en un nodo → «Etiquetas…»: esta ventana, con las del nodo y
//   las que ya hay en el proyecto para elegirlas de un toque.
// · El botón de la etiqueta junto al buscador del lienzo: lista las del
//   proyecto con cuántos nodos hay aquí y en qué otros tableros. Elegir una
//   deja a la vista solo los nodos que la llevan (los demás se apagan, como
//   con el buscador), y desde la lista se salta a otro tablero.
// · Las etiquetas se ven encima de cada nodo; un clic en una filtra por ella.
// =====================================================

// Un color fijo por etiqueta, para reconocerlas de un vistazo (siempre el
// mismo para el mismo nombre).
const COLORES_ETIQUETA = ['#90b968', '#e6544f', '#5b8fd6', '#d9a63a', '#9a6fc4', '#3fa89c', '#d97a9b', '#7d7a7d'];
function colorEtiqueta(t) {
  let h = 0;
  for (const c of String(t || '').toLowerCase()) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return COLORES_ETIQUETA[h % COLORES_ETIQUETA.length];
}
const limpiaEtiqueta = (t) => String(t || '').replace(/^#+/, '').replace(/\s+/g, ' ').trim().slice(0, 40);

// Todas las etiquetas del proyecto: cuántos nodos las llevan en cada tablero.
// `lienzos`: los del proyecto; `titulo(cid)`: el nombre de un tablero.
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

function ModalEtiquetas({ etiquetas, todas, onCambia, onClose }) {
  const [texto, setTexto] = React.useState('');
  const propias = (etiquetas || []).map(limpiaEtiqueta).filter(Boolean);
  const pon = (t) => {
    const k = limpiaEtiqueta(t);
    if (!k || propias.some(p => p.toLowerCase() === k.toLowerCase())) { setTexto(''); return; }
    onCambia([...propias, k]);
    setTexto('');
    window.playAudioTone && window.playAudioTone('click');
  };
  const quita = (t) => onCambia(propias.filter(p => p !== t));
  const sugeridas = (todas || []).map(e => e.etiqueta)
    .filter(t => !propias.some(p => p.toLowerCase() === t.toLowerCase()))
    .filter(t => !texto.trim() || t.toLowerCase().includes(limpiaEtiqueta(texto).toLowerCase()))
    .slice(0, 12);
  return ReactDOM.createPortal(
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal modal-etiquetas" onMouseDown={(e) => e.stopPropagation()} style={{ maxWidth: 420 }}>
        <h2>{window.t('Etiquetas', 'Tags')}</h2>
        <p>{window.t('Ponle etiquetas a este nodo para encontrarlo luego junto a los que comparten la misma.', 'Tag this node so you can find it later together with the ones that share a tag.')}</p>
        <div className="etiquetas-propias">
          {propias.length ? propias.map(t => <ChipEtiqueta key={t} t={t} onQuita={() => quita(t)}/>)
            : <span className="etiquetas-vacio">{window.t('Todavía no tiene etiquetas.', 'No tags yet.')}</span>}
        </div>
        <input
          className="etiquetas-campo"
          autoFocus
          value={texto}
          placeholder={window.t('Escribe una etiqueta y pulsa Intro', 'Type a tag and press Enter')}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); pon(texto); }
            else if (e.key === 'Escape') onClose();
            else if (e.key === 'Backspace' && !texto && propias.length) quita(propias[propias.length - 1]);
          }}
        />
        {sugeridas.length > 0 && (
          <>
            <div className="etiquetas-titulo">{window.t('Ya en el proyecto', 'Already in the project')}</div>
            <div className="etiquetas-sugeridas">
              {sugeridas.map(t => <ChipEtiqueta key={t} t={t} onClick={() => pon(t)}/>)}
            </div>
          </>
        )}
        <div className="modal-actions">
          <button type="button" className="btn btn-primary" onClick={onClose}>{window.t('Listo', 'Done')}</button>
        </div>
      </div>
    </div>,
    document.body
  );
}

// El menú del filtro, debajo del buscador del lienzo.
function MenuFiltroEtiquetas({ lista, actual, activa, onElige, onIr, onClose }) {
  // Se cierra al pulsar fuera. Sin la capa de siempre (crumb-path-scrim): el
  // buscador lleva un transform, y dentro de él una capa «fixed» no tapa la
  // pantalla sino solo el buscador.
  const cajaRef = React.useRef(null);
  React.useEffect(() => {
    const fuera = (e) => {
      if (cajaRef.current && !cajaRef.current.contains(e.target) && !(e.target.closest && e.target.closest('.mini-search-etiquetas'))) onClose();
    };
    window.addEventListener('mousedown', fuera, true);
    return () => window.removeEventListener('mousedown', fuera, true);
  }, []);
  return (
    <>
      <div ref={cajaRef} className="menu-etiquetas" onMouseDown={(e) => e.stopPropagation()}>
        <div className="crumb-path-title">{window.t('Filtrar por etiqueta', 'Filter by tag')}</div>
        {!lista.length && <p className="etiquetas-vacio" style={{ padding: '4px 10px 8px' }}>{window.t('Aún no hay etiquetas en este proyecto. Clic derecho en un nodo → Etiquetas…', 'No tags in this project yet. Right-click a node → Tags…')}</p>}
        {activa && (
          <button type="button" className="menu-etiquetas-fila quita" onClick={() => onElige(null)}>
            <span className="material-symbols-rounded">close</span>
            <span>{window.t('Quitar el filtro', 'Clear the filter')}</span>
          </button>
        )}
        {lista.map(e => {
          const aqui = e.por[actual] || 0;
          return (
            <div key={e.etiqueta} className={'menu-etiquetas-grupo' + (activa === e.etiqueta ? ' activa' : '')}>
              <button type="button" className="menu-etiquetas-fila" onClick={() => onElige(e.etiqueta)}>
                <ChipEtiqueta t={e.etiqueta} activa={activa === e.etiqueta}/>
                <span className="menu-etiquetas-cuenta">{window.t(`${aqui} aquí · ${e.total} en total`, `${aqui} here · ${e.total} in total`)}</span>
              </button>
              {activa === e.etiqueta && e.tableros.filter(tb => tb.cid !== actual).map(tb => (
                <button key={tb.cid} type="button" className="menu-etiquetas-tablero" onClick={() => onIr(tb.cid)}>
                  <span className="material-symbols-rounded">dashboard</span>
                  <span className="menu-etiquetas-nombre">{tb.titulo}</span>
                  <span className="menu-etiquetas-cuenta">{tb.n}</span>
                </button>
              ))}
            </div>
          );
        })}
      </div>
    </>
  );
}

window.OdiEtiquetas = { colorEtiqueta, limpiaEtiqueta, recuentoEtiquetas };
window.ChipEtiqueta = ChipEtiqueta;
window.ModalEtiquetas = ModalEtiquetas;
window.MenuFiltroEtiquetas = MenuFiltroEtiquetas;
