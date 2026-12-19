// =====================================================
// Odinote — Text format sidebar v2
// Uses document.execCommand on the currently-focused contentEditable
// so formatting applies only to selected text.
// =====================================================

function TextFormatSidebar({ item, lang, onUpdate, onClose, variant }) {
  if (!item) return null;
  const isCaption = variant === 'caption'; // captions get only Color/H1/B/I/S/U (no lists, quote, code)
  const isBigTitle = item.type === 'bigtitle';
  const isFrame = item.type === 'frame';
  const isMap = item.type === 'map';
  // The code block carries its title separate from the body, like the frame
  // and the map: its color goes in item.titleColor and not inside the text.
  const isCode = item.type === 'code';
  // The clock carries its title in the top bar, like the code
  // block: in item.timerTitle, with the format as node properties.
  const isTimer = item.type === 'timer';
  // The folder name: plain text in its own field, with the format
  // as node properties and the color in item.textColor.
  const isCarpeta = item.type === 'carpeta';
  const isTodo = item.type === 'todo';
  const isBoard = item.type === 'board';
  // These types store the format as node properties instead of HTML, so
  // they must NEVER reach execCommand (findEditor would fall back to the first
  // note editor in the document and format somebody else's node).
  //
  // The to-do is NO LONGER in that list: its tasks are formatted text, so
  // bold and the rest apply to the selection as in a note. Before they
  // were properties of the whole row and that is why they tinted the entire line.
  // The board is treated like the big title: color/bold/italic are
  // properties of the whole NODE, not of the selection —a board footer with
  // two font sizes on two words would look bad—, but without alignment,
  // which means nothing there (it is an icon+text+counter bar, not a block).
  const isCustomPropType = isBigTitle || isFrame || isMap || isBoard || isCode || isTimer || isCarpeta;
  // Both store the color in the same field (item.textColor); frame and map
  // use their own (item.titleColor) because their title lives apart from the body.
  const usaTextColor = isBigTitle || isBoard || isCarpeta;

  // ── To-do: the format applies to the FOCUSED task; if none is
  // focused, it applies to all the node's tasks. ──
  const todoRows = isTodo ? (item.items || []) : [];
  const focusedTodoRowId = isTodo && window._focusedTodoRow && window._focusedTodoRow.todoId === item.id
    ? window._focusedTodoRow.rowId : null;
  const activeTodoRow = focusedTodoRowId
    ? todoRows.find(r => r.id === focusedTodoRowId)
    : todoRows[0];
  const applyTodoStyle = (patch) => {
    onUpdate({
      items: todoRows.map(r => (focusedTodoRowId ? r.id === focusedTodoRowId : true) ? { ...r, ...patch } : r)
    });
  };
  const toggleTodoStyle = (key) => applyTodoStyle({ [key]: !(activeTodoRow && activeTodoRow[key]) });
  const [active, setActive] = React.useState({});
  const [colorOpen, setColorOpen] = React.useState(false);
  // «Listo» of the color panel: closes the panel that contains it.
  React.useEffect(() => {
    const cierra = () => setColorOpen(false);
    window.addEventListener('odi-color-listo', cierra);
    return () => window.removeEventListener('odi-color-listo', cierra);
  }, []);



  // ── Which buttons show as on ──
  //
  // There are two kinds of node and they can't be read the same way:
  //
  //  · Title, frame and map store the format as node PROPERTIES. There
  //  the state is read from the props on every render and that's it. Before it was put
  //  in a state refreshed by a setInterval, and that interval kept
  //  the `item` of the render it was created in: removing bold from the title
  //  changed the text but the button stayed green forever, so it
  //  looked broken. (Only `align` was in the dependencies, which is why
  //  alignment was the only thing that responded.)
  //
  //  · Notes, comments and tasks are editable HTML: there the format depends
  //  on where the cursor is, and that can only be asked of the browser.
  //  That is why polling stays — but always calling the latest version.
  const propActive = React.useMemo(() => {
    if (item.type === 'bigtitle') {
      return {
        bold: item.bold !== false,
        italic: !!item.italic,
        strike: !!item.strike,
        underline: !!item.underline,
        alignLeft: (item.align || 'center') === 'left',
        alignCenter: (item.align || 'center') === 'center',
        alignRight: (item.align || 'center') === 'right',
        alignJustify: (item.align || 'center') === 'justify',
      };
    }
    // The board also stores its format as properties: its title is a plain
    // text field, not editable HTML, so B/I/S/U apply to the whole
    // title. It is read the same way as the big Title's.
    if (item.type === 'board' || item.type === 'carpeta') {
      return {
        bold: item.bold !== false,
        italic: !!item.italic,
        strike: !!item.strike,
        underline: !!item.underline,
      };
    }
    // The code block and the clock store ALL of their title's format
    // as node properties: bold and company, and also the
    // alignment. The alignment was already written to item.titleAlign but was not
    // read back, so its button never lit up even when
    // it was set.
    if (item.type === 'code' || item.type === 'timer') {
      return {
        bold: item.bold !== false,
        italic: !!item.italic,
        strike: !!item.strike,
        underline: !!item.underline,
        alignLeft: (item.titleAlign || 'left') === 'left',
        alignCenter: (item.titleAlign || 'left') === 'center',
        alignRight: (item.titleAlign || 'left') === 'right',
        alignJustify: (item.titleAlign || 'left') === 'justify',
      };
    }
    if (item.type === 'frame' || item.type === 'map') {
      return {
        alignLeft: (item.titleAlign || 'left') === 'left',
        alignCenter: (item.titleAlign || 'left') === 'center',
        alignRight: (item.titleAlign || 'left') === 'right',
        alignJustify: (item.titleAlign || 'left') === 'justify',
      };
    }
    return null;
  }, [item.type, item.bold, item.italic, item.strike, item.underline, item.align, item.titleAlign]);

  const refresh = () => {
    if (propActive) return; // read from the props, there is nothing to poll
    try {
      setActive({
        bold: document.queryCommandState('bold'),
        italic: document.queryCommandState('italic'),
        underline: document.queryCommandState('underline'),
        strike: document.queryCommandState('strikeThrough'),
        ul: document.queryCommandState('insertUnorderedList'),
        ol: document.queryCommandState('insertOrderedList'),
        alignLeft: document.queryCommandState('justifyLeft'),
        alignCenter: document.queryCommandState('justifyCenter'),
        alignRight: document.queryCommandState('justifyRight'),
        alignJustify: document.queryCommandState('justifyFull'),
      });
    } catch {}
  };

  // What is painted: the node's properties when there are any, and otherwise what
  // the browser says about the current selection.
  const shown = propActive || active;

  // The interval calls through a ref: that way it always runs the function of the
  // latest render and not the one that existed when the timer was mounted.
  const refreshRef = React.useRef(refresh);
  refreshRef.current = refresh;
  React.useEffect(() => {
    const iv = setInterval(() => refreshRef.current(), 250);
    return () => clearInterval(iv);
  }, []);

  // Helper: find the active contenteditable; if not focused, focus the note's editor
  const findEditor = () => {
    let el = document.activeElement;
    if (el && el.isContentEditable) return el;
    // fallback to first .note-edit.rich
    el = document.querySelector(isCaption ? '.rich-caption' : '.note-edit.rich');
    if (el) { el.focus(); return el; }
    return null;
  };

  const exec = (cmd, val) => {
    const ed = findEditor();
    if (!ed) return;
    if (cmd === 'formatBlock') {
      const cleanTag = val.replace(/[<>]/g, '').toLowerCase();
      const changed = window.changeBlockTag && window.changeBlockTag(ed, cleanTag);
      if (changed) {
        ed.dispatchEvent(new Event('input', { bubbles: true }));
        refresh();
        return;
      }
      document.execCommand('removeFormat', false, null);
    }
    document.execCommand(cmd, false, val);
    // notify the note to persist via input event
    ed.dispatchEvent(new Event('input', { bubbles: true }));
    refresh();
  };

  return (
    <>
    <div className="ctx-side text-format" onMouseDown={(e)=>e.preventDefault()}>
      <button className="ctx-close" onClick={onClose} title={window.t('Cerrar', 'Close')}>
        <span className="material-symbols-rounded">arrow_back</span>
      </button>

      <button
        className={`ctx-btn ${colorOpen ? 'active' : ''}`}
        onClick={()=>setColorOpen(o=>!o)}
        title={window.t('Color del texto (Ctrl+Mayús+K)', 'Text color (Ctrl+Shift+K)')}
      >
        <div className="ctx-letter" style={{
          fontWeight: 800,
          fontSize: 14,
          color: usaTextColor ? (item.textColor || '#1A1A1A') : ((isFrame || isMap || isCode || isTimer) ? (item.titleColor || '#1A1A1A') : '#E6544F'),
          background: isCustomPropType && (usaTextColor ? item.textColor : item.titleColor) && (usaTextColor ? item.textColor : item.titleColor) !== 'inherit' ? 'none' : 'linear-gradient(90deg, #1A1A1A, #E6544F, #90B968)',
          // 'none' is not a value these three accept: the browser ignored it and
          // kept the previous one. With a color chosen after opening the bar,
          // the A stayed transparent and the button came out empty.
          WebkitBackgroundClip: isCustomPropType && (usaTextColor ? item.textColor : item.titleColor) && (usaTextColor ? item.textColor : item.titleColor) !== 'inherit' ? 'border-box' : 'text',
          WebkitTextFillColor: isCustomPropType && (usaTextColor ? item.textColor : item.titleColor) && (usaTextColor ? item.textColor : item.titleColor) !== 'inherit' ? 'currentcolor' : 'transparent',
          backgroundClip: isCustomPropType && (usaTextColor ? item.textColor : item.titleColor) && (usaTextColor ? item.textColor : item.titleColor) !== 'inherit' ? 'border-box' : 'text',
        }}>
          {isCustomPropType && (usaTextColor ? item.textColor : item.titleColor) && (usaTextColor ? item.textColor : item.titleColor) !== 'inherit' ? <span style={{color: usaTextColor ? item.textColor : item.titleColor}}>A</span> : 'A'}
        </div>
        <span>{window.t('Color', 'Color')}</span>
      </button>

      {/* Blocks (titles, lists, quote, code): not in a task or in a
          caption. A task is ONE line; putting a list inside it means
          nothing and breaks the row. What does make sense —color, bold,
          italic, underline, strikethrough and linking— stays available. */}
      {!isCaption && !isTodo && !isCustomPropType && (
        <>
          <button className="ctx-btn" onClick={()=>exec('formatBlock', '<h1>')}>
            <div className="ctx-letter" style={{fontWeight: 800, fontSize: 14}}>H1</div>
            <span>{window.t('Título', 'Heading')}</span>
          </button>
          <button className="ctx-btn" onClick={()=>exec('formatBlock', '<h2>')}>
            <div className="ctx-letter" style={{fontWeight: 700, fontSize: 12}}>H2</div>
            <span>{window.t('Subtítulo', 'Subheading')}</span>
          </button>
          <button className="ctx-btn" onClick={()=>exec('formatBlock', '<p>')}>
            <span className="material-symbols-rounded">notes</span>
            <span>{window.t('Texto normal', 'Paragraph')}</span>
          </button>
        </>
      )}

      {(!isCustomPropType || isBigTitle || isBoard || isCode || isTimer || isCarpeta) && (
        <>
          {/* In the title and in tasks, B/I/S/U are property toggles
              (plain text); in notes they use execCommand per selection. */}
          <button className={`ctx-btn ${shown.bold ? 'active' : ''}`} onClick={()=> (isBigTitle || isBoard || isCode || isTimer || isCarpeta) ? onUpdate({ bold: item.bold === false }) : exec('bold')}>
            <div className="ctx-letter" style={{fontWeight: 800}}>B</div>
            <span>{window.t('Negrita', 'Bold')}</span>
          </button>

          <button className={`ctx-btn ${shown.italic ? 'active' : ''}`} onClick={()=> (isBigTitle || isBoard || isCode || isTimer || isCarpeta) ? onUpdate({ italic: !item.italic }) : exec('italic')}>
            <div className="ctx-letter" style={{fontStyle: 'italic', fontWeight: 700}}>I</div>
            <span>{window.t('Cursiva', 'Italic')}</span>
          </button>

          <button className={`ctx-btn ${shown.strike ? 'active' : ''}`} onClick={()=> (isBigTitle || isBoard || isCode || isTimer || isCarpeta) ? onUpdate({ strike: !item.strike }) : exec('strikeThrough')}>
            <div className="ctx-letter" style={{textDecoration: 'line-through', fontWeight: 700}}>S</div>
            <span>{window.t('Tachado', 'Strike')}</span>
          </button>

          <button className={`ctx-btn ${shown.underline ? 'active' : ''}`} onClick={()=> (isBigTitle || isBoard || isCode || isTimer || isCarpeta) ? onUpdate({ underline: !item.underline }) : exec('underline')}>
            <div className="ctx-letter" style={{textDecoration: 'underline', fontWeight: 700}}>U</div>
            <span>{window.t('Subrayado', 'Underline')}</span>
          </button>
        </>
      )}

      {/* Alignment: doesn't apply to tasks (and would avoid falling into execCommand) */}
      {!isTodo && !isBoard && !isCarpeta && (isCustomPropType || !isCaption) && (
        <>
          <div className="ctx-sep-h"/>

          <button
            className={`ctx-btn ${shown.alignLeft ? 'active' : ''}`}
            onClick={()=>{
              if (isBigTitle) {
                onUpdate({ align: 'left' });
              } else if (isFrame || isMap || isCode || isTimer) {
                onUpdate({ titleAlign: 'left' });
              } else {
                exec('justifyLeft');
              }
            }}
            title={window.t('Alinear a la izquierda', 'Align left')}
          >
            <span className="material-symbols-rounded">format_align_left</span>
            <span>{window.t('Izquierda', 'Left')}</span>
          </button>

          <button
            className={`ctx-btn ${shown.alignCenter ? 'active' : ''}`}
            onClick={()=>{
              if (isBigTitle) {
                onUpdate({ align: 'center' });
              } else if (isFrame || isMap || isCode || isTimer) {
                onUpdate({ titleAlign: 'center' });
              } else {
                exec('justifyCenter');
              }
            }}
            title={window.t('Centrar', 'Align center')}
          >
            <span className="material-symbols-rounded">format_align_center</span>
            <span>{window.t('Centrar', 'Center')}</span>
          </button>

          <button
            className={`ctx-btn ${shown.alignRight ? 'active' : ''}`}
            onClick={()=>{
              if (isBigTitle) {
                onUpdate({ align: 'right' });
              } else if (isFrame || isMap || isCode || isTimer) {
                onUpdate({ titleAlign: 'right' });
              } else {
                exec('justifyRight');
              }
            }}
            title={window.t('Alinear a la derecha', 'Align right')}
          >
            <span className="material-symbols-rounded">format_align_right</span>
            <span>{window.t('Derecha', 'Right')}</span>
          </button>

          <button
            className={`ctx-btn ${shown.alignJustify ? 'active' : ''}`}
            onClick={()=>{
              if (isBigTitle) {
                onUpdate({ align: 'justify' });
              } else if (isFrame || isMap || isCode || isTimer) {
                onUpdate({ titleAlign: 'justify' });
              } else {
                exec('justifyFull');
              }
            }}
            title={window.t('Justificar', 'Justify')}
          >
            <span className="material-symbols-rounded">format_align_justify</span>
            <span>{window.t('Justificar', 'Justify')}</span>
          </button>
        </>
      )}

      {!isCaption && !isTodo && !isCustomPropType && (
        <>
          <div className="ctx-sep-h"/>

          <button className={`ctx-btn ${shown.ul ? 'active' : ''}`} onClick={()=>exec('insertUnorderedList')}>
            <span className="material-symbols-rounded">format_list_bulleted</span>
            <span>{window.t('Lista', 'Bullets')}</span>
          </button>

          <button className={`ctx-btn ${shown.ol ? 'active' : ''}`} onClick={()=>exec('insertOrderedList')}>
            <span className="material-symbols-rounded">format_list_numbered</span>
            <span>{window.t('Numerada', 'Numbered')}</span>
          </button>

          {/* Quote and Code used to be here. Code didn't work —it wrapped the
              selection in <pre> and the highlighting ate the text when editing it
              again— and the quote was used as decoration. List and
              Numbered stay, which do what they say. For writing code there is the
              Document node. */}


        </>
      )}

      {/* Link to another node. OUTSIDE the block above on purpose: that one
          is closed for titles and captions because they use execCommand, which in
          those types would format another node. Linking doesn't use execCommand —it only
          wraps the selection—, so it can be in all texts. */}
      {/* The folder name is a plain text field: linking a piece of it
          means nothing there. */}
      {!isCarpeta && <div className="ctx-sep-h"/>}
      {!isCarpeta && <button
        className="ctx-btn"
        onClick={()=>{
          const sel = window.getSelection();
          if (!sel || sel.isCollapsed || !sel.rangeCount) {
            window.showToast && window.showToast(
              window.t('Selecciona antes el texto que quieres enlazar.', 'Select the text you want to link first.')
            );
            return;
          }
          window.odiStartLinkFromSelection && window.odiStartLinkFromSelection(sel.getRangeAt(0).cloneRange());
        }}
        title={window.t('Enlazar la selección con otro nodo', 'Link selection to another node')}
      >
        <span className="material-symbols-rounded">add_link</span>
        <span>{window.t('Enlazar', 'Link')}</span>
      </button>}
    </div>

    {colorOpen && (
      <div className="ctx-popout text-color-pop" onMouseDown={(e)=>e.preventDefault()}>
        <div className="ctx-pop-section">
          <div className="ctx-pop-title">{window.t('Color del texto', 'Text color')}</div>
          {/* Without `text-color-grid`: that class is a seven-column grid
              from when there were seven loose swatches here. Putting the whole
              selector inside it squeezed it into a thirty-pixel column and
              the panel came out vertical, stretched downward, when on all
              the other screens it is horizontal. */}
          <div>
            <window.SelectorColor
              entero
              valor={usaTextColor ? (item.textColor || '#1A1A1A') : ((isFrame || isMap || isCode || isTimer) ? (item.titleColor || '#1A1A1A') : '#1A1A1A')}
              onCambio={(c) => {
                if (usaTextColor) {
                  onUpdate({ textColor: c });
                } else if (isFrame || isMap || isCode || isTimer) {
                  onUpdate({ titleColor: c });
                } else {
                  exec('foreColor', c);
                }
                // It doesn't close on change: here only the big panel remains, and
                // people move it and look. Before, it closed with the colors of the
                // usual palette, and since the text's black is one of
                // them, the first touch of the hue ring (which with black text
                // still gives black) closed the panel without letting you choose. It
                // closes with «Listo» (odi-color-listo) or by clicking outside.
              }}
            />
          </div>
          <button
            className="btn"
            style={{marginTop: 8, width: '100%', justifyContent: 'center', fontSize: 11.5}}
            onClick={()=>{
              if (isTodo) {
                // In a task there are two formats to clear: that of what is
                // selected and the old properties of the whole row,
                // which otherwise would keep tinting the whole line.
                exec('removeFormat');
                applyTodoStyle({ color: null, bold: false, italic: false, underline: false, strike: false });
              } else if (usaTextColor) {
                onUpdate({ textColor: 'inherit' });
              } else if (isFrame || isMap || isCode || isTimer) {
                onUpdate({ titleColor: 'inherit' });
              } else {
                exec('removeFormat');
              }
              setColorOpen(false);
            }}
          >
            <span className="material-symbols-rounded" style={{fontSize:14}}>format_clear</span>
            {window.t('Limpiar formato', 'Clear formatting')}
          </button>
        </div>
      </div>
    )}
    </>
  );
}

window.TextFormatSidebar = TextFormatSidebar;
