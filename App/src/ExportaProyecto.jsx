// =====================================================
// Oddinote — exportar varios tableros de un proyecto en UN PDF.
//
// Pedido el 2/12: exportar tablero por tablero para mandárselos a alguien era
// poco práctico. Esta ventana lista todos los tableros del proyecto (con su
// sangría, como están anidados), todos marcados de entrada, y saca un PDF con
// una página por tablero (src/exporta.js, OdiExporta.varios).
//
// Los tableros que no están abiertos no existen en la página: cada uno se
// monta un momento detrás de la aplicación (ContenidoParaExportar, con los
// mismos nodos y flechas que el lienzo), se pinta y se quita.
// Se abre desde «Editar proyecto» en el inicio y desde el clic derecho del lienzo.
// =====================================================

// Un tablero tal cual, sin cámara ni nada que editar: solo para pintarlo.
function ContenidoParaExportar({ lienzo, canvases, lang, theme }) {
  const items = (lienzo && lienzo.items) || [];
  const callbacks = React.useMemo(() => ({ getNestedItems: (c) => (canvases[c] && canvases[c].items) || [] }), [canvases]);
  return (
    <div className={'canvas-wrap canvas-bg-' + ((lienzo && lienzo.bgColor) || 'default')} style={{ position: 'absolute', inset: 0 }}>
      <div className="canvas-surface" style={{ left: 0, top: 0 }}>
        <div className="canvas-content">
          <svg className="connectors" width="10" height="10" style={{ overflow: 'visible' }}>
            <g>
              {(lienzo.connectors || []).map(conn => (
                <window.Connector key={conn.id} layer="lines" conn={conn} items={items}
                  selected={false} selectedIds={[]} onSelect={() => {}} onUpdate={() => {}}
                  onDragNodes={() => {}} onDragNodesEnd={() => {}} panZoom={{ scale: 1 }}
                  screenToCanvas={() => ({ x: 0, y: 0 })} theme={theme}/>
              ))}
            </g>
          </svg>
          {items.map(item => {
            const def = window.defaultDims ? window.defaultDims(item.type) : { w: 200, h: 120 };
            const crudo = Math.min((item.w || def.w) / def.w, (item.h || def.h) / def.h);
            const nodeScale = item.type === 'column' ? 1 : 1 + (Math.min(2.25, Math.max(1, crudo)) - 1) * 0.5;
            return (
              <div key={item.id} className={`item ${item.type === 'frame' ? 'item-frame' : ''}`}
                style={{
                  left: item.x, top: item.y,
                  width: item.w !== undefined ? item.w : def.w,
                  height: item.h !== undefined ? item.h : def.h,
                  transform: item.rot ? `rotate(${item.rot}deg)` : undefined,
                  '--node-scale': nodeScale, '--text-scale': item.textScale || 1,
                  zIndex: item.type === 'frame' ? 1 : 2,
                }}>
                <window.NodeErrorBoundary>
                  <window.ItemRenderer item={item} lang={lang} editing={false} callbacks={callbacks} tema={theme}
                    lienzos={item.type === 'board' ? canvases[item.canvasId] : (item.type === 'progreso' ? canvases : undefined)}/>
                </window.NodeErrorBoundary>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// Los tableros del proyecto en orden de lectura: el proyecto, y cada tablero
// seguido de los suyos (también los que van dentro de una columna).
function tablerosDelProyecto(projectId, canvases, lang, nombreProyecto) {
  const out = [];
  const visto = new Set();
  const visita = (cid, nivel, titulo) => {
    const c = canvases[cid];
    if (!c || visto.has(cid)) return;
    visto.add(cid);
    out.push({ id: cid, nivel, titulo: titulo || window.pickLang(c.title, lang) || window.t('Tablero', 'Board'), nodos: (c.items || []).length });
    (c.items || []).forEach(it => {
      const hijos = [it, ...(it.children || [])];
      hijos.forEach(h => {
        if (h && h.canvasId && canvases[h.canvasId]) {
          const t = String(window.pickLang(h.content, lang) || '').replace(/<[^>]*>/g, '').trim();
          visita(h.canvasId, nivel + 1, t || null);
        }
      });
    });
  };
  visita(projectId, 0, nombreProyecto);
  return out;
}

function ModalExportaProyecto({ projectId, canvases, lang, theme, nombreProyecto, onClose }) {
  const lista = React.useMemo(() => tablerosDelProyecto(projectId, canvases, lang, nombreProyecto), [projectId, canvases, lang, nombreProyecto]);
  const [elegidos, setElegidos] = React.useState(() => new Set(lista.filter(t => t.nodos > 0).map(t => t.id)));
  const [avance, setAvance] = React.useState(null);   // { i, n, titulo }
  const cambia = (id) => setElegidos(prev => { const s = new Set(prev); if (s.has(id)) s.delete(id); else s.add(id); return s; });

  const exporta = async () => {
    const paginas = lista.filter(t => elegidos.has(t.id)).map(t => ({
      titulo: t.titulo,
      prepara: async () => {
        const caja = document.createElement('div');
        // Detrás de la aplicación, en 0,0 (html2canvas no pinta lo de fuera de la pantalla).
        caja.style.cssText = 'position:fixed;left:0;top:0;width:10px;height:10px;overflow:hidden;z-index:-2000;pointer-events:none;';
        document.body.appendChild(caja);
        const raiz = ReactDOM.createRoot(caja);
        raiz.render(<ContenidoParaExportar lienzo={canvases[t.id]} canvases={canvases} lang={lang} theme={theme}/>);
        // Dos fotogramas para que React lo pinte, y un poco para las imágenes.
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        await new Promise(r => setTimeout(r, 350));
        return { wrap: caja.firstElementChild, items: canvases[t.id].items || [], quita: () => { raiz.unmount(); caja.remove(); } };
      },
    }));
    if (!paginas.length) return;
    setAvance({ i: 0, n: paginas.length, titulo: '' });
    try {
      const r = await window.OdiExporta.varios({ paginas, titulo: nombreProyecto || window.t('Proyecto', 'Project'), alAvanzar: (i, n, titulo) => setAvance({ i, n, titulo }) });
      window.playAudioTone && window.playAudioTone('create');
      window.showToast && window.showToast(window.t(`PDF listo: ${r.paginas} páginas.`, `PDF ready: ${r.paginas} pages.`));
      onClose();
    } catch (e) {
      console.warn('[Odinote] no se pudo exportar el proyecto:', e);
      window.showToast && window.showToast(e && e.message === 'vacio'
        ? window.t('Los tableros elegidos están vacíos: no hay nada que exportar.', 'The chosen boards are empty: there is nothing to export.')
        : window.t('No se pudo exportar el proyecto.', 'The project could not be exported.'), 'error');
      setAvance(null);
    }
  };

  const n = elegidos.size;
  return ReactDOM.createPortal(
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !avance) onClose(); }}>
      <div className="modal exporta-proyecto" onMouseDown={(e) => e.stopPropagation()} style={{ maxWidth: 460 }}>
        <h2>{window.t('Exportar el proyecto en PDF', 'Export the project as PDF')}</h2>
        <p>{window.t('Elige los tableros: cada uno será una página del mismo PDF, entero, en el orden en que están anidados.', 'Choose the boards: each one becomes a page of the same PDF, whole, in the order they are nested.')}</p>
        <div className="exporta-proyecto-atajos">
          <button type="button" className="btn btn-ghost" disabled={!!avance} onClick={() => setElegidos(new Set(lista.map(t => t.id)))}>{window.t('Todos', 'All')}</button>
          <button type="button" className="btn btn-ghost" disabled={!!avance} onClick={() => setElegidos(new Set())}>{window.t('Ninguno', 'None')}</button>
        </div>
        <div className="exporta-proyecto-lista">
          {lista.map(t => (
            <label key={t.id} className="exporta-proyecto-fila" style={{ paddingLeft: 8 + Math.min(t.nivel, 6) * 16 }}>
              <input type="checkbox" checked={elegidos.has(t.id)} disabled={!!avance} onChange={() => cambia(t.id)}/>
              <span className="material-symbols-rounded">{t.nivel === 0 ? 'home' : 'dashboard'}</span>
              <span className="exporta-proyecto-nombre">{t.titulo}</span>
              <span className="exporta-proyecto-cuenta">{t.nodos}</span>
            </label>
          ))}
        </div>
        {avance && (
          <p className="exporta-proyecto-avance">
            {window.t(`Exportando ${avance.i + 1} de ${avance.n}…`, `Exporting ${avance.i + 1} of ${avance.n}…`)} {avance.titulo}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" disabled={!!avance} onClick={onClose}>{window.t('Cancelar', 'Cancel')}</button>
          <button type="button" className="btn btn-primary" disabled={!n || !!avance} onClick={exporta} style={{ opacity: n && !avance ? 1 : 0.5 }}>
            {window.t(`Exportar PDF (${n})`, `Export PDF (${n})`)}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
window.ModalExportaProyecto = ModalExportaProyecto;
window.odiTablerosDelProyecto = tablerosDelProyecto;
