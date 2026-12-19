// =====================================================
// Odinote — the sponsor crown
//
// Hand-drawn and not taken from the icon font on purpose: the
// icon file that ships with the app is a trimmed subset, and if "crown" were not
// inside it, the word "crown" would appear written out in the button's
// corner. An SVG always shows, weighs four lines and also lets us pick the
// exact gold, which is precisely what matters here.
//
// There are two ways to render it:
//
//   · `<window.Corona />` — the bare drawing, to drop in anywhere.
//   · `<window.CoronaBoton />` — the gold button on the bar, which is what
//     someone who has bought a coffee sees.
//
// Who wears it is decided in `patrocinio.js`.
// =====================================================

window.Corona = function Corona({ size = 16, className = '', title, insignia = false, apagada = false }) {
  // As a badge it sticks to another button's corner (absolute position);
  // standalone it behaves like a normal element and whoever uses it places it.
  const clases = ['corona-dibujo', insignia ? 'corona-patrocinador' : '', className]
    .filter(Boolean).join(' ');
  const texto = title || window.t('Patrocinador de Oddinote', 'Oddinote supporter');
  // Two gradients with distinct names: if they shared an id, the first one
  // painted would win over the other and the dimmed crown would come out gold.
  const idTinta = apagada ? 'odi-corona-gris' : 'odi-corona-oro';
  const tintas = apagada
    ? { alto: '#B9B4B0', medio: '#8E8A8E', bajo: '#6E6A6E', borde: '#4A474A', piedra: '#E6E3E0' }
    : { alto: '#F6D65C', medio: '#E0A82E', bajo: '#C1841B', borde: '#7A5310', piedra: '#FFF3C4' };

  return (
    <span className={clases} title={texto} aria-label={texto} style={{ width: size, height: size }}>
      <svg viewBox="0 0 24 24" width={size} height={size} fill="none" aria-hidden="true">
        <defs>
          <linearGradient id={idTinta} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={tintas.alto} />
            <stop offset="55%" stopColor={tintas.medio} />
            <stop offset="100%" stopColor={tintas.bajo} />
          </linearGradient>
        </defs>
        {/* Body: the three peaks and the base, in a single piece so the
            border runs all the way around and no seams show between parts. */}
        <path
          d="M3 8.5 L7 12.5 L12 4.5 L17 12.5 L21 8.5 L19.4 18.5 L4.6 18.5 Z"
          fill={'url(#' + idTinta + ')'}
          stroke={tintas.borde}
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
        {/* The three stones. Dots, not circles with a border: at this size a
            border turns them into smudges. */}
        <circle cx="7" cy="12.2" r="1.15" fill={tintas.piedra} />
        <circle cx="12" cy="9.3" r="1.15" fill={tintas.piedra} />
        <circle cx="17" cy="12.2" r="1.15" fill={tintas.piedra} />
      </svg>
    </span>
  );
};

// The button shown on the bar. Only someone who has the crown gets it painted, so
// there is nothing to show anyone else or explain: whoever sees it, paid for it.
//
// That it is a button and not a badge stuck to the profile is deliberate: a
// three-pixel mark in a corner goes unnoticed, and what is bought here is
// precisely being noticed. The glow breathes slowly instead of blinking —
// blinking on a toolbar gets tiring after ten minutes.
//
// It opens the window in both states, and this is the important part: with the crown
// on, it used to only show a thank-you notice and that was it. A
// button that says thanks and does nothing else is broken — you press it once, read the
// message and never touch it again, so whoever had paid never got to
// the place where the cursor is changed, which is exactly what they had paid for.
// The thanks are still there, inside the window, where they don't get in the way.
window.CoronaBoton = function CoronaBoton({ activo = false, onAbrir, size = 19 }) {
  const cosmeticos = window.t(
    'Tus cosméticos de patrocinador: elige tu cursor',
    'Your supporter cosmetics: choose your cursor'
  );
  const invita = window.t(
    'Apoya Oddinote y consigue la corona y el cursor dorado',
    'Support Oddinote and get the crown and the golden cursor'
  );
  const texto = activo ? cosmeticos : invita;

  return (
    <button
      className={'icon-btn lift corona-btn' + (activo ? '' : ' apagada')}
      title={texto}
      aria-label={texto}
      onClick={() => {
        window.playAudioTone && window.playAudioTone('click');
        // When on it leads to the workshop —the cursor— and when off to what you get
        // and to the panel for claiming a donation already made. It is the same window:
        // it knows which of the two faces to show.
        onAbrir && onAbrir();
      }}
    >
      <window.Corona size={size} title={texto} apagada={!activo} />
    </button>
  );
};

// ── "I donated and don't see my crown" ──
//
// On Ko-fi you pay with your PayPal or card email, and very often it
// isn't the Google one: an old Hotmail, a school-days Yahoo. That person
// has paid, sees nothing, and the program can't guess it on its own.
//
// Here they say which email they paid with and the server checks whether that donation exists and
// is unclaimed. It is collapsed because whoever doesn't need it shouldn't be
// bothered, and whoever does need it will look for it.
//
// ── Two things that used to be wrong ──
//
// It isn't shown without a Google session. The server requires an identifier
// signed by Google, so without a session this panel only served to send
// someone to a form that was going to reject them through no fault of their own
// —and with a message about "verifying your identity" that didn't explain
// what to do—. If there is no session, there is nothing here: sign in first.
//
// And the amount is no longer requested. It was asked for as proof that the donation was yours,
// but three days later nobody remembers whether it was 3 or 5, the receipt is lost, and
// Ko-fi charges in the payer's currency. That proof mostly shut out
// real donors. Now the email is enough, and it is checked on its own as soon as
// it is typed: one more button was one more step to get to the same place.
window.PanelReclamo = function PanelReclamo({ onConcedida }) {
  const { useState, useEffect, useRef } = React;
  const P = window.Patrocinio;

  // Is there a Google session? We ask on mount and keep listening: someone
  // who signs in with their account while this window is open sees the panel appear without
  // having to close it and come back.
  const [haySesion, setHaySesion] = useState(() => !!(P && P.haySesion && P.haySesion()));
  useEffect(() => {
    if (!P || !P.vigilaSesion) return;
    return P.vigilaSesion(setHaySesion);
  }, []);

  const [abierto, setAbierto] = useState(false);
  const [correo, setCorreo] = useState('');
  const [esperando, setEsperando] = useState(false);
  const [tardando, setTardando] = useState(false);
  const [aviso, setAviso] = useState(null);

  // What has already been asked, so the same question isn't repeated on every key
  // touched afterwards. And one request in flight at a time: since it fires on its own,
  // without this an email typed slowly would go out three times.
  const contestados = useRef({});
  const enCurso = useRef(false);
  const reloj = useRef(null);
  const relojLento = useRef(null);

  // One message per reason. The server's doesn't distinguish between "doesn't exist"
  // and "already belongs to someone else" in every case, on purpose —saying so would be a way
  // of finding out who has donated—, so here we explain what the person
  // can do.
  const MENSAJES = {
    'ya-reclamado': window.t(
      'Esa donación ya está vinculada a otra cuenta.',
      'That donation is already linked to another account.'),
    'es-el-mismo': window.t(
      'Ese es el correo con el que ya has entrado. Si hubiera una donación a su nombre, ya tendrías la corona.',
      'That is the email you signed in with. If there were a donation under it, you would already have the crown.'),
    // This message used to come out as 'you need to sign in' to someone who
    // was looking at 'Connected via Google' two centimeters above, which
    // is absurd. It isn't that they haven't signed in: it's that the Firebase
    // session, which is a different thing, has been lost. Now it says what is happening and
    // what to do.
    'sin-sesion': window.t(
      'Oddinote no consigue identificarte ante Google en este momento. Cierra sesión aquí abajo, vuelve a entrar y prueba otra vez.',
      'Oddinote cannot verify your Google identity right now. Sign out below, sign back in and try again.'),
    'correo-invalido': window.t('Ese correo no parece un correo.', 'That does not look like an email.'),
    // Someone using the program would never see this: it only appears if the server
    // function predates the version that stopped asking for the amount. It
    // says what is happening instead of a 'something failed' that leads nowhere.
    'importe-invalido': window.t(
      'El servidor todavía pide el importe. Falta desplegar la versión nueva de la función.',
      'The server still asks for the amount. The new function version has not been deployed yet.'),
    'no-cuadra': window.t(
      'No encontramos ninguna donación con ese correo. Míralo otra vez. Si acabas de pagar, espera un minuto.',
      'We could not find any donation with that email. Check it again. If you just paid, wait a minute.'),
    'demasiadas': window.t(
      'Demasiados intentos seguidos. Espera un minuto.',
      'Too many attempts in a row. Wait a minute.'),
    'sin-conexion': window.t('Sin conexión.', 'No connection.'),
    'error': window.t('Algo falló. Inténtalo más tarde.', 'Something went wrong. Try again later.'),
  };

  // Deliberately loose: nobody's email is validated here, it only decides
  // when it is worth asking the server. Someone typing "ana@" hasn't
  // finished yet.
  const pareceCorreo = (c) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(c || '').trim());

  const comprueba = (valor, insistiendo) => {
    const c = String(valor || '').trim().toLowerCase();
    if (!P || !pareceCorreo(c) || enCurso.current) return;
    if (!insistiendo && contestados.current[c]) return;

    contestados.current[c] = true;
    enCurso.current = true;
    setEsperando(true);
    setAviso(null);
    setTardando(false);

    // The notice that it is taking a while. The wait can reach twenty seconds
    // when the server function has been off for a while and has to start up,
    // and a frozen screen for twenty seconds looks like a broken screen.
    clearTimeout(relojLento.current);
    relojLento.current = setTimeout(() => setTardando(true), 6000);

    P.reclama(c).then((r) => {
      clearTimeout(relojLento.current);
      enCurso.current = false;
      setEsperando(false);
      setTardando(false);
      if (r.ok) {
        setAviso({ bien: true, texto: window.t('¡Listo! Tu corona ya está activa.', 'Done! Your crown is active.') });
        onConcedida && onConcedida();
        return;
      }
      setAviso({
        bien: false,
        texto: MENSAJES[r.motivo] || MENSAJES.error,
        // Asking again only makes sense when the answer can
        // change: the donation that hasn't arrived yet, the network that failed. That
        // a donation belongs to someone else won't change by insisting.
        seArregla: r.motivo === 'no-cuadra' || r.motivo === 'sin-conexion' ||
                   r.motivo === 'demasiadas' || r.motivo === 'error',
      });
    });
  };

  // It checks on its own, shortly after you stop typing. Nine hundred
  // milliseconds: less and it fires in the middle of a slowly typed email, more and
  // it looks like it does nothing.
  useEffect(() => {
    clearTimeout(reloj.current);
    const c = correo.trim().toLowerCase();
    if (!abierto || !pareceCorreo(c) || contestados.current[c]) return;
    reloj.current = setTimeout(() => comprueba(c), 900);
    return () => clearTimeout(reloj.current);
  }, [correo, abierto]);

  useEffect(() => () => { clearTimeout(reloj.current); clearTimeout(relojLento.current); }, []);

  // Without a Google session there is no panel. See the comment above.
  if (!haySesion) return null;

  if (!abierto) {
    return (
      <button
        onClick={() => { setAbierto(true); window.playAudioTone && window.playAudioTone('click'); }}
        style={{
          display: 'flex', alignItems: 'center', gap: '7px',
          background: 'rgba(224, 168, 46, 0.10)', cursor: 'pointer',
          border: '1.5px solid rgba(224, 168, 46, 0.55)', borderRadius: '8px',
          padding: '9px 12px', fontSize: '12.5px', fontWeight: 600,
          color: 'var(--ink, #1A1A1A)', textAlign: 'left', width: '100%',
        }}
      >
        <window.Corona size={15} apagada title="" />
        {window.t('¿Donaste y no ves tu corona?', 'Donated and cannot see your crown?')}
      </button>
    );
  }

  const campo = {
    padding: '9px 10px', borderRadius: '6px', fontSize: '13px', width: '100%',
    border: '1.5px solid var(--line-soft, #E5E1DD)', background: 'var(--paper, #FFF)',
    color: 'var(--ink, #1A1A1A)',
  };

  return (
    <div style={{
      display: 'flex', flexDirection: 'column', gap: '9px', padding: '12px',
      borderRadius: '8px', border: '1.5px solid var(--line-soft, #E5E1DD)',
      background: 'rgba(224, 168, 46, 0.07)',
    }}>
      <div style={{ fontSize: '12.5px', color: 'var(--ink-3, #595459)', lineHeight: 1.45 }}>
        {window.t(
          'Si pagaste con un correo distinto al de tu Google, escríbelo aquí. Se comprueba solo.',
          'If you paid with an email other than your Google one, type it here. It checks itself.')}
      </div>

      <input
        type="email"
        value={correo}
        autoFocus
        onChange={(e) => { setCorreo(e.target.value); setAviso(null); }}
        onKeyDown={(e) => { if (e.key === 'Enter') { clearTimeout(reloj.current); comprueba(correo, true); } }}
        placeholder={window.t('Correo con el que pagaste', 'Email you paid with')}
        style={campo}
      />

      {esperando && (
        <div style={{
          display: 'flex', alignItems: 'center', gap: '8px',
          fontSize: '12.5px', color: 'var(--ink-3, #595459)', lineHeight: 1.45,
        }}>
          <span className="material-symbols-rounded corona-girando" style={{ fontSize: 16 }}>progress_activity</span>
          <span>
            {tardando
              ? window.t('Está tardando más de lo normal. Sigue en marcha.', 'This is taking longer than usual. Still going.')
              : window.t('Comprobando…', 'Checking…')}
          </span>
        </div>
      )}

      {!esperando && aviso && (
        <div style={{
          fontSize: '12.5px', lineHeight: 1.45, padding: '8px 10px', borderRadius: '6px',
          color: 'var(--ink, #1A1A1A)',
          background: aviso.bien ? 'rgba(144, 185, 104, 0.16)' : 'rgba(230, 84, 79, 0.10)',
          border: '1.5px solid ' + (aviso.bien ? 'var(--brand-green, #90B968)' : 'var(--wine, #E6544F)'),
        }}>
          {aviso.texto}
          {aviso.seArregla && (
            <button
              onClick={() => comprueba(correo, true)}
              style={{
                display: 'block', marginTop: '6px', padding: 0, border: 'none', background: 'none',
                color: 'var(--olive, #6A8546)', fontWeight: 700, fontSize: '12.5px', cursor: 'pointer',
              }}
            >
              {window.t('Probar otra vez', 'Try again')}
            </button>
          )}
        </div>
      )}
    </div>
  );
};

// ── The crown window ──
//
// It has its own and doesn't share the profile's, which is where it used to be. It is not
// a tidiness quirk: in the profile's, the crown was one more paragraph between the
// email and the sign-out button, and what a donation buys is
// precisely being noticed.
//
// Whoever has no crown sees what you get and how. Whoever has it sees the
// workshop: this is where the cursor is changed, which is what really makes the program
// look a bit like you.
window.VentanaCorona = function VentanaCorona({ esPatrocinador, onCerrar, onConcedida }) {
  const { useState, useEffect, useRef } = React;
  const C = window.CursorOdinote;

  const [cfg, setCfg] = useState(() => (C && C.lee()) || { modo: 'color', color: '#E0A82E', imagen: null });
  const [aviso, setAviso] = useState(null);
  // If something is saved, "The usual" has work to do; if not, it has none and
  // is disabled. A button that can't do anything and still lets itself be pressed is
  // the fastest way for someone to believe the application isn't responding.
  const [hayGuardado, setHayGuardado] = useState(() => !!(C && C.lee()));
  // The save button's acknowledgment, which lasts as long as it takes to read.
  const [recienGuardado, setRecienGuardado] = useState(false);

  // It is applied while being touched, not on save. A cursor can't be
  // chosen blind: you have to see it move to know whether it gets in the way.
  useEffect(() => {
    if (!C || !esPatrocinador) return;
    C.aplica(cfg);
  }, [cfg, esPatrocinador]);

  // And on close what is saved wins, not what was being tried out. Without
  // this, someone wandering around the color wheel and closing without saving was left
  // with the last shade the mouse brushed until the application restarted, without
  // ever having said yes.
  const esPatro = useRef(esPatrocinador);
  esPatro.current = esPatrocinador;
  useEffect(() => () => {
    if (!C) return;
    C.aplica(esPatro.current ? C.lee() : null);
  }, []);

  // The acknowledgment goes on the button itself and not in a notice below: the hand is on the
  // button and so are the eyes, so that is where to answer.
  const guardar = () => {
    C && C.guarda(cfg);
    setHayGuardado(true);
    setRecienGuardado(true);
    window.playAudioTone && window.playAudioTone('click');
    setTimeout(() => setRecienGuardado(false), 1800);
  };

  const restablecer = () => {
    const limpio = { modo: 'color', color: '#E0A82E', imagen: null };
    setCfg(limpio);
    C && C.guarda(null);
    C && C.aplica(null);
    setHayGuardado(false);
    window.playAudioTone && window.playAudioTone('click');
    setAviso(window.t('Cursor de siempre restablecido.', 'Default cursor restored.'));
    setTimeout(() => setAviso(null), 2200);
  };

  const subirImagen = (e) => {
    const archivo = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!archivo || !C) return;
    C.preparaImagen(archivo)
      .then(img => setCfg({ ...cfg, modo: 'imagen', imagen: img }))
      .catch(() => setAviso(window.t(
        'Ese archivo no se pudo usar. Prueba con un PNG o un JPG.',
        'That file could not be used. Try a PNG or a JPG.')));
  };

  return (
    <div
      className="modal-backdrop"
      onClick={(e) => { if (e.target === e.currentTarget) onCerrar(); }}
      style={{
        position: 'fixed', inset: 0, zIndex: 9000, display: 'grid', placeItems: 'center',
        background: 'rgba(0,0,0,0.45)', padding: '20px',
      }}
    >
      <div className="corona-taller">
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <window.Corona size={34} apagada={!esPatrocinador} title="" />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: '16px', lineHeight: 1.2 }}>
              {esPatrocinador
                ? window.t('Tus cosméticos', 'Your cosmetics')
                : window.t('Apoya Oddinote', 'Support Oddinote')}
            </div>
            <div style={{ fontSize: '12px', color: 'var(--ink-3, #595459)', marginTop: '2px' }}>
              {esPatrocinador
                ? window.t('Gracias por invitar a un café.', 'Thanks for the coffee.')
                : window.t('Un café, y el programa se parece un poco más a ti.', 'One coffee, and the app looks a little more like you.')}
            </div>
          </div>
          <button
            className="icon-btn lift"
            onClick={onCerrar}
            title={window.t('Cerrar', 'Close')}
            style={{ width: '32px', height: '32px', flexShrink: 0 }}
          >
            <span className="material-symbols-rounded" style={{ fontSize: 18 }}>close</span>
          </button>
        </div>

        <hr className="corona-hilo" />

        {esPatrocinador ? (
          <>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div className="corona-rotulo">
                {window.t('Tu cursor', 'Your cursor')}
              </div>

              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  className={'corona-pestana' + (cfg.modo === 'color' ? ' activa' : '')}
                  onClick={() => setCfg({ ...cfg, modo: 'color' })}
                >
                  {window.t('Un color', 'A colour')}
                </button>
                <button
                  className={'corona-pestana' + (cfg.modo === 'imagen' ? ' activa' : '')}
                  onClick={() => setCfg({ ...cfg, modo: 'imagen' })}
                >
                  {window.t('Una imagen', 'An image')}
                </button>
              </div>

              {cfg.modo === 'color' ? (
                <window.SelectorColor
                  valor={cfg.color || '#E0A82E'}
                  colores={window.COLORES_ODINOTE_CURSOR}
                  compacto
                  acento="linear-gradient(180deg, #F6D65C 0%, #E0A82E 55%, #C1841B 100%)"
                  acentoTexto="#3E2C05"
                  onCambio={(c) => setCfg({ ...cfg, color: c })}
                />
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <label className="corona-imagen">
                    <span className="material-symbols-rounded" style={{ fontSize: 18 }}>add_photo_alternate</span>
                    {cfg.imagen ? window.t('Cambiar la imagen', 'Change the image') : window.t('Elegir una imagen', 'Choose an image')}
                    <input type="file" accept="image/*" onChange={subirImagen} style={{ display: 'none' }} />
                  </label>
                  <div style={{ fontSize: '11px', color: 'var(--ink-3, #595459)', lineHeight: 1.4 }}>
                    {window.t(
                      'Se recorta a 40 píxeles. Los navegadores ignoran los cursores más grandes, así que no se puede hacer otra cosa.',
                      'It is cropped to 40 pixels. Browsers ignore larger cursors, so there is no way around it.')}
                  </div>
                </div>
              )}

              {/* There used to be a zone to "try" the cursor. It was no use:
                  the chosen cursor is applied to the whole window as soon as it
                  is touched, so it is already being tried everywhere. A box
                  that asks you to do what you're already doing just takes up space. */}
            </div>

            {aviso && (
              <div style={{
                fontSize: '12.5px', padding: '8px 10px', borderRadius: '7px',
                background: 'rgba(144, 185, 104, 0.16)',
                border: '1.5px solid var(--brand-green, #90B968)',
              }}>{aviso}</div>
            )}

            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                className={'corona-guardar' + (recienGuardado ? ' hecho' : '')}
                onClick={guardar}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '7px' }}
              >
                {recienGuardado && (
                  <span className="material-symbols-rounded" style={{ fontSize: 18 }}>check_circle</span>
                )}
                {recienGuardado ? window.t('Guardado', 'Saved') : window.t('Guardar', 'Save')}
              </button>
              <button
                className="corona-normal"
                onClick={restablecer}
                disabled={!hayGuardado}
                title={hayGuardado
                  ? window.t('Volver al cursor de siempre', 'Back to the usual cursor')
                  : window.t('Ya llevas el cursor de siempre', 'You already have the usual cursor')}
              >
                <span className="material-symbols-rounded" style={{ fontSize: 17 }}>undo</span>
                {window.t('El de siempre', 'Default one')}
              </button>
            </div>
          </>
        ) : (
          <>
            <div style={{
              display: 'flex', flexDirection: 'column', gap: '9px',
              padding: '14px', borderRadius: '10px',
              background: 'rgba(224, 168, 46, 0.08)',
              border: '1.5px solid rgba(224, 168, 46, 0.45)',
            }}>
              {[
                window.t('La corona dorada, en tu barra.', 'The gold crown, in your toolbar.'),
                window.t('El cursor en el color que elijas.', 'The cursor in the colour you choose.'),
                window.t('O con una imagen tuya.', 'Or with an image of your own.'),
              ].map((t, i) => (
                <div key={i} style={{ display: 'flex', gap: '9px', alignItems: 'flex-start', fontSize: '13px' }}>
                  <span className="material-symbols-rounded" style={{ fontSize: 17, color: '#C9962A' }}>check</span>
                  <span>{t}</span>
                </div>
              ))}
              <div style={{ fontSize: '11.5px', color: 'var(--ink-3, #595459)', lineHeight: 1.45, marginTop: '2px' }}>
                {window.t(
                  'Nada de Oddinote está detrás de esto: la aplicación entera es gratis y lo seguirá siendo. Esto son adornos.',
                  'None of Oddinote is behind this: the whole app is free and will stay that way. These are ornaments.')}
              </div>
            </div>

            <button
              className="btn lift"
              onClick={() => window.open('https://ko-fi.com/neuroxcx', '_blank', 'noopener,noreferrer')}
              style={{
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
                padding: '11px', borderRadius: '8px', border: 'none', cursor: 'pointer',
                background: 'var(--wine, #7B2D26)', color: '#FFF', fontWeight: 700, fontSize: '13px',
              }}
            >
              <span className="material-symbols-rounded" style={{ fontSize: 18 }}>coffee</span>
              {window.t('Invitar a un café', 'Buy a coffee')}
            </button>

            <window.PanelReclamo onConcedida={onConcedida} />
          </>
        )}
      </div>
    </div>
  );
};
