// =====================================================
// Oddinote — the folder node
//
// Requested by users instead of the "milestone", which wasn't understood: a shortcut
// to a folder on the computer. It shows its name and how many files
// and folders it has. At rest it's closed; on hover the front part
// turns half transparent and the thumbnails of what was last touched
// inside —photos, PDFs, other folders— come out the top. Double click opens it
// in Explorer; double click on the NAME changes it, with the text bar
// of the other nodes (color, bold…) and the size in the node's bar.
//
// Reading the disk is only possible from the desktop app (see
// 'carpeta-leer' in main.js, which asks Windows for the thumbnails). On the web and
// on the phone the node says so instead of staying empty with no explanation.
//
// The node stores the path and the name; the thumbnails aren't stored, since they'd weigh down
// the project and go stale: they're read on paint, on returning to the
// window and on hover (at most every fifteen seconds).
// =====================================================

// Yellow, the yellow of the app's palette: a cardboard folder.
const CARPETA_COLOR = '#F7DA84';
const CARPETA_ICONOS = {
  carpeta: 'folder', imagen: 'image', pdf: 'picture_as_pdf', video: 'movie', audio: 'music_note',
  texto: 'description', hoja: 'table_chart', presentacion: 'slideshow', otro: 'draft',
};

function CarpetaItem({ item, lang, onUpdate }) {
  const api = window.electronAPI && window.electronAPI.carpetaLeer ? window.electronAPI : null;
  const [info, setInfo] = React.useState(null);
  const ultimaLectura = React.useRef(0);
  const rutaRef = React.useRef(item.ruta);
  rutaRef.current = item.ruta;
  const onUpdateRef = React.useRef(onUpdate);
  onUpdateRef.current = onUpdate;

  const lee = React.useCallback(async (forzar) => {
    const ruta = rutaRef.current;
    if (!api || !ruta) return;
    if (!forzar && Date.now() - ultimaLectura.current < 15000) return;
    ultimaLectura.current = Date.now();
    const r = await api.carpetaLeer(ruta);
    if (rutaRef.current !== ruta) return; // the folder changed while it was being read
    setInfo(r);
  }, []);

  const elige = React.useCallback(async () => {
    if (!api) return;
    const ruta = await api.carpetaElegir(rutaRef.current || undefined);
    if (!ruta) return;
    const nombre = ruta.split(/[\\/]/).filter(Boolean).pop() || ruta;
    onUpdateRef.current({ ruta, nombre });
  }, []);

  const abre = async () => {
    if (!api || !item.ruta) return;
    const r = await api.carpetaAbrir(item.ruta);
    if (!r || !r.ok) {
      window.showToast && window.showToast(window.t('Esa carpeta ya no está donde estaba.', 'That folder is no longer where it was.'), 'error');
      lee(true);
    }
  };

  React.useEffect(() => { setInfo(null); lee(true); }, [item.ruta]);
  // On returning to the app (from moving files in Explorer, for example)
  // it looks again, so the count and the thumbnails don't lie.
  React.useEffect(() => {
    const alVolver = () => lee(false);
    const pedido = (e) => { if (e.detail === item.id) { lee(true); } };
    const pedidoElegir = (e) => { if (e.detail === item.id) elige(); };
    window.addEventListener('focus', alVolver);
    window.addEventListener('odi-carpeta-leer', pedido);
    window.addEventListener('odi-carpeta-elegir', pedidoElegir);
    return () => {
      window.removeEventListener('focus', alVolver);
      window.removeEventListener('odi-carpeta-leer', pedido);
      window.removeEventListener('odi-carpeta-elegir', pedidoElegir);
    };
  }, [item.id]);

  const color = item.color
    ? (window.resolveStickyColor ? window.resolveStickyColor(item.color) : item.color)
    : CARPETA_COLOR;
  const muestras = info && info.ok ? info.muestras || [] : [];
  const perdida = info && !info.ok && info.motivo === 'no-esta';
  // The name shown: the one the user gave it, and if none, the real folder's.
  // Giving it another doesn't touch the disk: it's only what it's called
  // here on the canvas.
  const nombreReal = (info && info.ok && info.nombre) || item.nombre || window.t('Carpeta', 'Folder');
  const nombre = item.titulo && item.titulo.trim() ? item.titulo : nombreReal;
  // It's edited with the same flag as the clock's or the code block's
  // title (_editingTitle): with it, the canvas swaps the node's bar for the
  // text bar, which is where the name's color lives.
  const editandoNombre = item._editingTitle === true;
  const dejaDeEditar = () => onUpdate({ _editingTitle: false, titulo: item.titulo && item.titulo.trim() ? item.titulo : undefined });
  const tinta = item.textColor && item.textColor !== 'inherit' ? item.textColor : null;
  // The same fields that the text bar writes on the clock and on the code.
  const estiloNombre = {
    fontWeight: item.bold === false ? 500 : 800,
    fontStyle: item.italic ? 'italic' : 'normal',
    textDecoration: [item.underline ? 'underline' : '', item.strike ? 'line-through' : ''].filter(Boolean).join(' ') || 'none',
  };

  let pie = null;
  if (!api) pie = window.t('Solo en la aplicación de escritorio', 'Desktop app only');
  else if (!item.ruta) pie = null;
  else if (perdida) pie = window.t('No se encuentra', 'Not found');
  else if (info && info.ok) {
    const a = info.archivos, c = info.carpetas;
    // Each word separately: a phrase made only of blanks has nothing
    // to translate and came out in English in the other nine languages.
    const pa = a === 1 ? window.t('archivo', 'file') : window.t('archivos', 'files');
    const pc = c === 1 ? window.t('carpeta', 'folder') : window.t('carpetas', 'folders');
    pie = `${a} ${pa}, ${c} ${pc}`;
  }

  return (
    <div
      className={`carpeta ${!item.ruta ? 'vacia' : ''} ${perdida ? 'perdida' : ''} ${muestras.length ? 'con-muestras' : ''}`}
      style={{ '--carpeta': color, ...(tinta ? { '--carpeta-tinta': tinta } : null) }}
      onMouseEnter={() => lee(false)}
      onDoubleClick={(e) => { e.stopPropagation(); if (item.ruta) abre(); else elige(); }}
      title={item.ruta || ''}
    >
      <div className="carpeta-dibujo">
        <div className="carpeta-trasera"/>
        <div className="carpeta-hojas">
          {(muestras.length ? muestras : [null, null, null]).slice(0, 3).map((m, i) => (
            <div key={i} className={`carpeta-hoja h${i} ${m ? 'tipo-' + m.tipo : 'hueca'}`}>
              {m && m.miniatura
                ? <img src={m.miniatura} alt="" draggable={false}/>
                : m && (
                  <>
                    <span className="material-symbols-rounded">{CARPETA_ICONOS[m.tipo] || 'draft'}</span>
                    {/* The extension in small, like a file's label. */}
                    {m.tipo !== 'carpeta' && /\.[a-z0-9]{1,5}$/i.test(m.nombre) && (
                      <span className="carpeta-hoja-ext">{m.nombre.split('.').pop().toUpperCase()}</span>
                    )}
                  </>
                )}
            </div>
          ))}
        </div>
        <div className="carpeta-delantera">
          {!item.ruta && api && (
            <button
              className="carpeta-elegir"
              onClick={(e) => { e.stopPropagation(); elige(); }}
              onMouseDown={(e) => e.stopPropagation()}
            >
              <span className="material-symbols-rounded">folder_open</span>
              {window.t('Elegir carpeta', 'Choose folder')}
            </button>
          )}
          {perdida && api && (
            <button
              className="carpeta-elegir"
              onClick={(e) => { e.stopPropagation(); elige(); }}
              onMouseDown={(e) => e.stopPropagation()}
            >
              <span className="material-symbols-rounded">search</span>
              {window.t('Buscarla', 'Find it')}
            </button>
          )}
        </div>
      </div>
      {editandoNombre ? (
        // It's saved as you type: a field that only saves on exit loses
        // what was typed if it gets unmounted some other way (the titles trap).
        <input
          className="carpeta-nombre-campo"
          style={estiloNombre}
          autoFocus
          value={item.titulo != null ? item.titulo : nombreReal}
          onFocus={(e) => e.target.select()}
          onChange={(e) => onUpdate({ titulo: e.target.value })}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); dejaDeEditar(); }
          }}
          // Leaving the field ends it, unless going to the text bar or to
          // its color (the color code field, for example): that is
          // still editing the name.
          onBlur={(e) => {
            const a = e.relatedTarget;
            if (a && a.closest && a.closest('.text-format, .ctx-popout')) return;
            dejaDeEditar();
          }}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        />
      ) : (
        <div
          className="carpeta-nombre"
          style={estiloNombre}
          // Double click on the NAME edits it; on the drawing, it opens the folder.
          onDoubleClick={(e) => { e.stopPropagation(); onUpdate({ _editingTitle: true }); }}
          title={window.t('Doble clic para cambiar el nombre', 'Double-click to rename')}
        >{nombre}</div>
      )}
      {pie && <div className="carpeta-cuenta">{pie}</div>}
    </div>
  );
}

window.CarpetaItem = CarpetaItem;
