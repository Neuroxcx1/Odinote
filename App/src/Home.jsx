// =====================================================
// Odinote — Home v4 (Miro-style with sidebar)
// =====================================================
const { useState: useStateHome, useMemo: useMemoHome, useRef: useRefHome, useEffect: useEffectHome } = React;

// ──────────────── PROJECT FOLDERS ────────────────
//
// Grouping the projects on the home screen, which were all loose one after
// another. This belongs to this screen and nobody else: it does NOT touch
// syncing, Google Drive, or where each file lives.
//
// A folder is not an object saved in any master list: it exists because some
// projects say they are inside it (`p.carpeta`, the name as is). That has two
// advantages you can notice: it travels with the project on its own —it is
// inside it, so it shows up the same on another machine without writing a
// single line of sync code— and a "ghost" folder can't be left pointing at
// projects that no longer exist.
//
// The only case that can't be deduced from the projects is an EMPTY folder,
// which by definition has nobody naming it. Those are recorded separately and
// only on this machine: they are a drawer you just created and haven't filled
// yet, not information worth traveling.
const CARPETAS_VACIAS_KEY = 'odinote.carpetas_vacias';

// The home screen headline: [before the line break, before the highlight,
// the highlighted part, after].
const HERO_INICIO = {
  es: ['Tu mente, ordenada', 'en ', 'canvases anidados', '.'],
  en: ['Your mind, organized', 'as ', 'nested canvases', '.'],
  fr: ['Votre esprit, organisé', 'en ', 'canevas imbriqués', '.'],
  de: ['Dein Kopf, geordnet', 'in ', 'verschachtelten Leinwänden', '.'],
  it: ['La tua mente, ordinata', 'in ', 'tele annidate', '.'],
  pt: ['Sua mente, organizada', 'em ', 'telas aninhadas', '.'],
  zh: ['你的想法，', '整理成', '层层嵌套的画布', '。'],
  ja: ['頭の中を、', '', '入れ子のキャンバス', 'で整理。'],
  ko: ['생각을', '', '중첩 캔버스', '로 정리하세요.'],
  ar: ['أفكارك، مرتّبة', 'في ', 'لوحات متداخلة', '.'],
  ru: ['Ваши мысли — по полочкам', 'на ', 'вложенных холстах', '.'],
};

// The "how long ago" of a card: it is stored in the project itself as
// {es, en}. The two the app sets go through window.t to come out in the
// other nine languages; the rest, as always.
function textoActualizado(u, lang) {
  if (!u) return '';
  if (lang !== 'es' && lang !== 'en' && typeof u === 'object') {
    if (u.es === 'ahora') return window.t('ahora', 'just now');
    if (u.es === 'Sincronizado') return window.t('Sincronizado', 'Synced');
  }
  return window.pickLang(u, lang);
}

function leeCarpetasVacias() {
  try {
    const crudo = JSON.parse(localStorage.getItem(CARPETAS_VACIAS_KEY) || '[]');
    return Array.isArray(crudo) ? crudo.filter(x => typeof x === 'string' && x.trim()) : [];
  } catch (e) { return []; }
}

function guardaCarpetasVacias(nombres) {
  try { localStorage.setItem(CARPETAS_VACIAS_KEY, JSON.stringify(nombres)); } catch (e) {}
}

// The folder you were in. When you enter a project the home screen is
// unmounted, and on coming back you always landed at the root even if you were
// working inside a folder. This machine only, like the empty ones.
const CARPETA_ABIERTA_KEY = 'odinote.carpeta_abierta';
function leeCarpetaAbierta() {
  try { return localStorage.getItem(CARPETA_ABIERTA_KEY) || null; } catch (e) { return null; }
}
function guardaCarpetaAbierta(nombre) {
  try {
    if (nombre) localStorage.setItem(CARPETA_ABIERTA_KEY, nombre);
    else localStorage.removeItem(CARPETA_ABIERTA_KEY);
  } catch (e) {}
}

// A folder's color lives in its projects (carpetaColor, see app.jsx),
// which is what travels. An empty folder has no projects to store it in:
// its own is kept here, on this machine, until someone enters it.
const CARPETAS_COLORES_KEY = 'odinote.carpetas_colores';
function leeColoresDeVacias() {
  try {
    const o = JSON.parse(localStorage.getItem(CARPETAS_COLORES_KEY) || '{}');
    return o && typeof o === 'object' ? o : {};
  } catch (e) { return {}; }
}
function guardaColoresDeVacias(o) {
  try { localStorage.setItem(CARPETAS_COLORES_KEY, JSON.stringify(o)); } catch (e) {}
}

// A project's folder name, already clean. It is '' if it has none.
function carpetaDe(p) {
  return typeof p.carpeta === 'string' ? p.carpeta.trim() : '';
}

// All the folders to show: those named by live projects plus this machine's
// empty ones. Sorted the way a person would sort them
// (localeCompare, so "Ávila" doesn't end up after "Zamora").
function carpetasVisibles(projects, vacias) {
  const nombres = new Set();
  for (const n of vacias || []) if (String(n).trim()) nombres.add(String(n).trim());
  for (const p of projects || []) {
    if (p.deleted) continue;
    const c = carpetaDe(p);
    if (c) nombres.add(c);
  }
  return [...nombres].sort((a, b) => a.localeCompare(b));
}

// How many live projects are in each folder.
function cuentaPorCarpeta(projects) {
  const cuenta = {};
  for (const p of projects || []) {
    if (p.deleted) continue;
    const c = carpetaDe(p);
    if (c) cuenta[c] = (cuenta[c] || 0) + 1;
  }
  return cuenta;
}

// A free name for the new folder: "Carpeta", "Carpeta 2", "Carpeta 3"…
// Repeating a name is not a cosmetic detail: since the folder IS its name, two
// equal folders would be the same one and the projects would get mixed.
function nombreLibreDeCarpeta(existentes, base) {
  const usados = new Set((existentes || []).map(n => n.toLowerCase()));
  if (!usados.has(base.toLowerCase())) return base;
  for (let i = 2; i < 500; i++) {
    const intento = base + ' ' + i;
    if (!usados.has(intento.toLowerCase())) return intento;
  }
  return base + ' ' + Date.now();
}

window.carpetasVisibles = carpetasVisibles;
window.cuentaPorCarpeta = cuentaPorCarpeta;
window.nombreLibreDeCarpeta = nombreLibreDeCarpeta;
window.carpetaDe = carpetaDe;

function BrandMark() {
  // Original logo, shown without the black box (container background is transparent now)
  return (
    <img
      src="./Icon/Icon.png"
      alt="Oddinote"
      style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
    />
  );
}

const COVER_PRESETS = [
  'linear-gradient(135deg, #FFFFFF 0%, #E1DFE3 100%)',
  'linear-gradient(135deg, #F7DA84 0%, #E6544F 100%)',
  'linear-gradient(135deg, #90B968 0%, #595459 100%)',
  'linear-gradient(135deg, #E6544F 0%, #595459 100%)',
  'linear-gradient(135deg, #F7DA84 0%, #90B968 100%)',
  'linear-gradient(135deg, #595459 0%, #1A1A1A 100%)',
  'linear-gradient(135deg, #E1DFE3 0%, #595459 100%)',
  'linear-gradient(135deg, #90B968 0%, #F7DA84 100%)',
  'linear-gradient(135deg, #E6544F 0%, #F7DA84 100%)',
  'linear-gradient(135deg, #FFFFFF 0%, #90B968 100%)',
  'linear-gradient(135deg, #FFFFFF 0%, #E6544F 100%)',
  'linear-gradient(135deg, #FFFFFF 0%, #F7DA84 100%)',
];

// ── The cover, moving along a gradient ──
//
// The twelve above stay: they are pairs of colors already chosen. Below,
// a bar to slide along. Before there was a fixed-color picker, and for a
// cover that is not what you want: nobody looks for "#7B3FE4", they look for
// "a bit more purple than that", and that is done by dragging, not by choosing
// among four boxes and a system wheel that opens in another window.
//
// The hue is stored inside the gradient itself —in hsl, which can be read
// back— so no new field is needed in the project: the cover is still a
// single CSS string, like the twelve.
function portadaDeTono(tono) {
  const t = ((Math.round(tono) % 360) + 360) % 360;
  // The second color sits twenty degrees behind and much darker: a gradient
  // between two neighboring hues looks like depth; between two opposite ones,
  // a printing error.
  const sombra = (t + 340) % 360;
  return 'linear-gradient(135deg, hsl(' + t + ', 72%, 62%) 0%, hsl(' + sombra + ', 62%, 32%) 100%)';
}

function tonoDePortada(cover) {
  const m = /hsl\((\d+)/.exec(String(cover || ''));
  return m ? Number(m[1]) : null;
}

// ── A photo of your own as the cover ──
//
// Someone asked for it on GitHub: besides the gradients, being able to upload an image.
// The cover is still a CSS string (a background with the image inside), so
// it travels as before —in the project list, in its vault json
// and in Drive— with no new fields or separate files to lose along the way.
//
// That is why it is shrunk before saving: a 4 MB phone photo would weigh on
// all of those places at once, and the card where it shows is no wider than 300 px.
// At most 720x480, in WebP (it keeps a PNG's transparency and takes little
// space); if the browser can't do WebP, in JPEG.
const PORTADA_ANCHO_MAX = 720;
const PORTADA_ALTO_MAX = 480;
function portadaDeImagen(file) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\//.test(file.type || '')) { reject(new Error('no es una imagen')); return; }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const k = Math.min(1, PORTADA_ANCHO_MAX / img.naturalWidth, PORTADA_ALTO_MAX / img.naturalHeight);
        const w = Math.max(1, Math.round(img.naturalWidth * k));
        const h = Math.max(1, Math.round(img.naturalHeight * k));
        const lienzo = document.createElement('canvas');
        lienzo.width = w; lienzo.height = h;
        lienzo.getContext('2d').drawImage(img, 0, 0, w, h);
        let datos = lienzo.toDataURL('image/webp', 0.82);
        if (!/^data:image\/webp/.test(datos)) datos = lienzo.toDataURL('image/jpeg', 0.84);
        resolve('center / cover no-repeat url("' + datos + '")');
      } catch (e) { reject(e); }
      finally { URL.revokeObjectURL(url); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('no se pudo leer la imagen')); };
    img.src = url;
  });
}

// A cover is "yours" when it is none of the twelve. It doesn't matter how it
// was made: there are some from when a loose color was chosen, and those count too.
function esPortadaPropia(cover) {
  return !!cover && COVER_PRESETS.indexOf(cover) === -1;
}

function BarraDegradado({ tono, onCambio }) {
  const barra = useRefHome(null);

  const desdeX = (clientX) => {
    const r = barra.current.getBoundingClientRect();
    const p = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
    onCambio(Math.round(p * 360));
  };

  return (
    <div
      ref={barra}
      className="portada-barra"
      role="slider"
      tabIndex={0}
      aria-label={window.t('Color de la portada', 'Cover colour')}
      aria-valuemin={0}
      aria-valuemax={360}
      aria-valuenow={tono == null ? 0 : tono}
      // With pointer capture: it keeps dragging even if the mouse leaves
      // the bar, which is what everyone does when looking for a hue.
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); desdeX(e.clientX); }}
      onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) desdeX(e.clientX); }}
      onKeyDown={(e) => {
        const t = tono == null ? 0 : tono;
        if (e.key === 'ArrowLeft')  { e.preventDefault(); onCambio((t + 355) % 360); }
        if (e.key === 'ArrowRight') { e.preventDefault(); onCambio((t + 5) % 360); }
      }}
    >
      {tono != null && (
        <span className="portada-barra-tirador" style={{ left: (tono / 360 * 100) + '%' }} />
      )}
    </div>
  );
}

// The same field in both windows —create and edit—, written once:
// two copies of the same form always end up with one fixed and the other not.
function CampoPortada({ cover, onCambio }) {
  const propia = esPortadaPropia(cover);
  const archivo = useRefHome(null);
  const eligeImagen = (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    portadaDeImagen(f).then(onCambio).catch(() => {
      window.customAlert && window.customAlert(window.t(
        'Esa imagen no se ha podido abrir. Prueba con un PNG, JPG o WebP.',
        'That image could not be opened. Try a PNG, JPG or WebP.'));
    });
  };
  return (
    <div className="field">
      <label>{window.t('Portada', 'Cover')}</label>
      <div className="cover-row">
        {/* The first one, so it is visible: upload a photo of your own. */}
        <button
          className="cover-pick cover-subir"
          onClick={() => archivo.current && archivo.current.click()}
          title={window.t('Usar una imagen tuya', 'Use your own image')}
        >
          <span className="material-symbols-rounded">add_photo_alternate</span>
        </button>
        <input ref={archivo} type="file" accept="image/*" style={{ display: 'none' }} onChange={eligeImagen}/>
        {COVER_PRESETS.map(c => (
          <button
            key={c}
            className={`cover-pick ${cover === c ? 'active' : ''}`}
            style={{ background: c, border: '1.5px solid var(--line)' }}
            onClick={() => onCambio(c)}
          />
        ))}
        {/* The hand-made cover goes last, among the others and with its
            ring. Without it, moving along the bar was not visible anywhere:
            no box was marked, and the gradient that was going to result
            didn't appear until after the project was created. */}
        {propia && (
          <button
            className="cover-pick active"
            style={{ background: cover, border: '1.5px solid var(--line)' }}
            title={window.t('La tuya', 'Yours')}
            onClick={() => onCambio(cover)}
          />
        )}
      </div>
      <div style={{ marginTop: '10px' }}>
        <div style={{
          fontSize: '10px', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase',
          color: 'var(--ink-3, #8E8A8E)', marginBottom: '6px',
        }}>
          {window.t('O muévete por aquí', 'Or slide through here')}
        </div>
        <BarraDegradado tono={tonoDePortada(cover)} onCambio={(t) => onCambio(portadaDeTono(t))} />
      </div>
    </div>
  );
}

// A project without an icon, for whoever wants a clean cover. It is a word and
// not an empty field on purpose: when bringing a project from Drive, an empty icon
// is filled in with the default one, and the "no icon" would be lost along the way.
const SIN_ICONO = 'none';

// The old 3D ones ('icon:…') are Microsoft's Fluent Emoji (MIT). The '3d:…'
// ones are 3dicons by Vijay Verma, public domain (CC0), in two styles of the
// same set: flat color and gradient. See lib/project-icons/3dicons/ORIGEN.txt.
const EMOJI_PRESETS = [
  'icon:video_game', 'icon:crossed_swords', 'icon:rocket', 'icon:artist_palette',
  'icon:paintbrush', 'icon:puzzle_piece', 'icon:game_die', 'icon:world_map',
  'icon:open_book', 'icon:musical_notes', 'icon:movie_camera', 'icon:test_tube',
  'icon:light_bulb', 'icon:fire', 'icon:gem_stone', 'icon:trophy',
  '3d:rocket-color', '3d:bulb-color', '3d:notebook-color', '3d:pencil-color', '3d:paint-brush-color', '3d:color-palette-color',
  '3d:music-color', '3d:camera-color', '3d:video-camera-color', '3d:chess-color', '3d:puzzle-color', '3d:trophy-color',
  '3d:crown-color', '3d:star-color', '3d:heart-color', '3d:chart-color', '3d:money-bag-color', '3d:card-color',
  '3d:travel-color', '3d:map-pin-color', '3d:file-text-color', '3d:folder-color', '3d:computer-color', '3d:lab-color',
  '3d:gym-color', '3d:tea-cup-color', '3d:gift-color', '3d:key-color', '3d:magic-trick-color', '3d:fire-color',
  '3d:rocket-gradient', '3d:bulb-gradient', '3d:notebook-gradient', '3d:pencil-gradient', '3d:paint-brush-gradient', '3d:color-palette-gradient',
  '3d:music-gradient', '3d:camera-gradient', '3d:video-camera-gradient', '3d:chess-gradient', '3d:puzzle-gradient', '3d:trophy-gradient',
  '3d:crown-gradient', '3d:star-gradient', '3d:heart-gradient', '3d:chart-gradient', '3d:money-bag-gradient', '3d:card-gradient',
  '3d:travel-gradient', '3d:map-pin-gradient', '3d:file-text-gradient', '3d:folder-gradient', '3d:computer-gradient', '3d:lab-gradient',
  '3d:gym-gradient', '3d:tea-cup-gradient', '3d:gift-gradient', '3d:key-gradient', '3d:magic-trick-gradient', '3d:fire-gradient'
];

// Renders the project icon according to its format:
// 'icon:nombre' → Fluent Emoji PNG · '3d:nombre' → 3dicons PNG ·
// snake_case → interface icon (src/iconos) · anything else → text emoji
function renderProjectIcon(icon) {
  if (!icon || icon === SIN_ICONO) return null;
  if (icon && icon.startsWith('icon:')) {
    return <img className="project-icon-img" src={`lib/project-icons/${icon.slice(5)}_3d.png`} alt="" draggable={false}/>;
  }
  if (icon && icon.startsWith('3d:') && /^3d:[a-z-]+$/.test(icon)) {
    return <img className="project-icon-img" src={`lib/project-icons/3dicons/${icon.slice(3)}.png`} alt="" draggable={false}/>;
  }
  if (icon && /^[a-z0-9_]+$/.test(icon)) {
    return <span className="material-symbols-rounded">{icon}</span>;
  }
  return icon;
}
window.renderProjectIcon = renderProjectIcon;

// The same field in both windows, like the cover one.
function CampoIcono({ emoji, onCambio }) {
  return (
    <div className="field">
      <label>{window.t('Ícono', 'Icon')}</label>
      <div className="emoji-row">
        {EMOJI_PRESETS.map(e => (
          <button key={e} className={`emoji-pick ${emoji === e ? 'active' : ''}`} onClick={() => onCambio(e)}>{renderProjectIcon(e)}</button>
        ))}
        <button
          className={`emoji-pick sin-icono ${emoji === SIN_ICONO ? 'active' : ''}`}
          onClick={() => onCambio(SIN_ICONO)}
          title={window.t('Sin icono', 'No icon')}
        >
          <span className="material-symbols-rounded">block</span>
        </button>
      </div>
    </div>
  );
}

function Home({ lang, setLang, theme, setTheme, onOpenProject, projects, canvases, onCreate, onDelete, onRename, onRestore, onPurge, onToggleStar, onExport, onImport, vaultPath, onOpenVault, onCloseVault, updateAvailable, onUpdateClick, onSettingsClick, userProfile, esPatrocinador, onAbrirCorona, onUserClick, onJoinProjectClick, onTogglePublic, onManualSync, isSyncingDrive, needsDriveAuth, onSetFolder, onSetFolderMany, onRenameFolder, onDeleteFolder, onColorFolder }) {
  const t = window.TRANSLATIONS[lang];
  const [query, setQuery] = useStateHome('');
  const [modal, setModal] = useStateHome(false);
  const [section, setSection] = useStateHome('all');
  // The chosen view is remembered. Before it was loose state: just entering
  // a project and coming back meant finding the grid again, and whoever
  // prefers the list chose it again twenty times a day.
  const [viewMode, setViewMode] = useStateHome(() => {
    try { return localStorage.getItem('odinote.vista_proyectos') === 'list' ? 'list' : 'grid'; }
    catch (e) { return 'grid'; }
  });

  const cambiaVista = (modo) => {
    setViewMode(modo);
    try { localStorage.setItem('odinote.vista_proyectos', modo); } catch (e) {}
  };
  const [editProject, setEditProject] = useStateHome(null);
  // On mobile the sidebar (with "Nuevo espacio", trash, vault…) doesn't fit:
  // it opens as a drawer from the ☰ button. On desktop this isn't used.
  const [sideOpen, setSideOpen] = useStateHome(false);

  // ── Carpetas ──
  const [carpetaAbierta, setCarpetaAbiertaCruda] = useStateHome(leeCarpetaAbierta);
  const setCarpetaAbierta = (nombre) => { setCarpetaAbiertaCruda(nombre); guardaCarpetaAbierta(nombre); };
  const [carpetasVacias, setCarpetasVacias] = useStateHome(leeCarpetasVacias);
  const [coloresVacias, setColoresVacias] = useStateHome(leeColoresDeVacias);
  const [moviendo, setMoviendo] = useStateHome(null);      // project being moved
  const [nombrando, setNombrando] = useStateHome(null);    // { inicial } when creating or renaming
  const [anadiendo, setAnadiendo] = useStateHome(null);    // folder that several are being moved into

  const carpetas = useMemoHome(() => carpetasVisibles(projects, carpetasVacias), [projects, carpetasVacias]);
  const cuentas = useMemoHome(() => cuentaPorCarpeta(projects), [projects]);

  // If the remembered folder no longer exists (it was removed, or renamed on
  // another machine), go back to the root instead of showing an empty folder.
  useEffectHome(() => {
    if (carpetaAbierta && !carpetas.includes(carpetaAbierta)) setCarpetaAbierta(null);
  }, [carpetaAbierta, carpetas]);

  // Escape closes whichever home-screen window is open (new project,
  // edit, name or fill a folder, move to folder), as in app.jsx.
  // The cover's color panel, if open, keeps its own Escape.
  useEffectHome(() => {
    if (!modal && !editProject && !nombrando && !anadiendo && !moviendo) return;
    const alPulsar = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('.panel-color')) return;
      if (editProject) setEditProject(null);
      else if (modal) setModal(false);
      else if (nombrando) setNombrando(null);
      else if (anadiendo) setAnadiendo(null);
      else if (moviendo) setMoviendo(null);
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', alPulsar, true);
    return () => window.removeEventListener('keydown', alPulsar, true);
  }, [modal, editProject, nombrando, anadiendo, moviendo]);

  const colorDeCarpeta = (nombre) => {
    const con = projects.find(p => !p.deleted && carpetaDe(p) === nombre && p.carpetaColor);
    return (con && con.carpetaColor) || coloresVacias[nombre] || null;
  };
  const pintaCarpeta = (nombre, color) => {
    onColorFolder && onColorFolder(nombre, color);
    const siguiente = { ...coloresVacias };
    if (color) siguiente[nombre] = color; else delete siguiente[nombre];
    setColoresVacias(siguiente);
    guardaColoresDeVacias(siguiente);
  };

  // The list of empty ones is only for those nobody has inside yet.
  // As soon as a project names it, it is deduced on its own and must be dropped:
  // otherwise that list keeps growing with duplicate names that are no longer needed.
  const guardaVacias = (siguiente) => { setCarpetasVacias(siguiente); guardaCarpetasVacias(siguiente); };

  // Recomputes the list of empty ones in one go: the folder something enters
  // leaves it (it is already deduced on its own) and the ones left with nothing enter.
  //
  // The latter is what was missing: when the last project was taken out of a folder,
  // nobody recorded the folder again and it vanished along with it. A folder is
  // created by a person on purpose; letting it disappear on its own throws their work
  // away without warning. Now only whoever presses «quitar la carpeta» removes it.
  //
  // `salen` says how many projects leave each folder, because `cuentas` is
  // from before the change: taking two out of a folder that had two leaves it at
  // zero even though the count says two.
  const ajustaVacias = (entra, salen) => {
    let lista = carpetasVacias.filter(c => c !== entra);
    for (const nombre of Object.keys(salen || {})) {
      if (!nombre || nombre === entra) continue;
      if ((cuentas[nombre] || 0) > salen[nombre]) continue;   // there are still people inside
      lista = [...lista, nombre];
    }
    guardaVacias([...new Set(lista)]);
  };

  // Which folder each of those projects comes from.
  const carpetasQueDejan = (ids) => {
    const salen = {};
    for (const id of ids) {
      const p = projects.find(x => x.id === id);
      const c = p ? carpetaDe(p) : '';
      if (c) salen[c] = (salen[c] || 0) + 1;
    }
    return salen;
  };

  // An empty folder kept its color here (it had no projects to store it
  // in): as soon as the first one enters, the color moves to it and travels.
  const heredaColor = (nombre) => {
    const color = nombre && coloresVacias[nombre];
    if (!color) return;
    onColorFolder && onColorFolder(nombre, color);
    const siguiente = { ...coloresVacias };
    delete siguiente[nombre];
    setColoresVacias(siguiente);
    guardaColoresDeVacias(siguiente);
  };
  const mueveACarpeta = (projectId, nombre) => {
    const salen = carpetasQueDejan([projectId]);
    onSetFolder && onSetFolder(projectId, nombre);
    heredaColor(nombre);
    ajustaVacias(nombre, salen);
    window.playAudioTone && window.playAudioTone('click');
  };
  // Several at once, in a single state change: moving them one by one
  // repainted the screen once per project.
  const anadeACarpeta = (ids, nombre) => {
    const salen = carpetasQueDejan(ids);
    onSetFolderMany && onSetFolderMany(ids, nombre);
    heredaColor(nombre);
    ajustaVacias(nombre, salen);
    window.playAudioTone && window.playAudioTone('click');
  };
  // Sending a project to the trash must not take its folder down with it
  // either, and it is the same case: the last one inside leaves.
  const borraProyecto = (projectId) => {
    const salen = carpetasQueDejan([projectId]);
    onDelete(projectId);
    ajustaVacias(null, salen);
  };
  const creaCarpeta = (nombre) => {
    guardaVacias([...new Set([...carpetasVacias, nombre])]);
    window.playAudioTone && window.playAudioTone('click');
  };
  const renombraCarpeta = (viejo, nuevo) => {
    if (!nuevo || nuevo === viejo) return;
    onRenameFolder && onRenameFolder(viejo, nuevo);
    guardaVacias(carpetasVacias.map(c => (c === viejo ? nuevo : c)));
    if (coloresVacias[viejo]) {
      const siguiente = { ...coloresVacias, [nuevo]: coloresVacias[viejo] };
      delete siguiente[viejo];
      setColoresVacias(siguiente);
      guardaColoresDeVacias(siguiente);
    }
    if (carpetaAbierta === viejo) setCarpetaAbierta(nuevo);
  };
  // Removing the folder deletes nothing: its projects go back to being loose.
  const quitaCarpeta = (nombre) => {
    onDeleteFolder && onDeleteFolder(nombre);
    // This one is forgotten: a person is removing it on purpose.
    guardaVacias(carpetasVacias.filter(c => c !== nombre));
    if (coloresVacias[nombre]) {
      const siguiente = { ...coloresVacias };
      delete siguiente[nombre];
      setColoresVacias(siguiente);
      guardaColoresDeVacias(siguiente);
    }
    if (carpetaAbierta === nombre) setCarpetaAbierta(null);
    window.playAudioTone && window.playAudioTone('delete');
  };



  const buscando = !!query.trim();

  const filtered = useMemoHome(() => {
    let list = projects;
    if (section === 'starred') list = list.filter(p => p.starred);
    if (section === 'trash') list = list.filter(p => p.deleted);
    else list = list.filter(p => !p.deleted);
    if (buscando) {
      // While searching, NO grouping: whoever types a name wants that project,
      // not a reminder of which drawer they left it in.
      const q = query.toLowerCase();
      return list.filter(p => window.pickLang(p.name, lang).toLowerCase().includes(q));
    }
    // Without searching, in "Todos" the grid shows the folders and ONLY the loose
    // projects; inside a folder, its own. Favorites and trash stay flat:
    // there, what matters is the short list.
    if (section === 'all') {
      list = carpetaAbierta
        ? list.filter(p => carpetaDe(p) === carpetaAbierta)
        : list.filter(p => !carpetaDe(p));
    }
    return list;
  }, [query, lang, projects, section, carpetaAbierta, buscando]);

  const recents = projects.filter(p => !p.deleted).slice(0, 4);

  return (
    <div className={`miro-home ${sideOpen ? 'side-open' : ''}`} data-screen-label="Home">
      {sideOpen && <div className="ms-side-scrim" onClick={()=>setSideOpen(false)}/>}
      {/* Sidebar */}
      <aside className="ms-side" onClick={(e)=>{ if (e.target.closest('button, a')) setSideOpen(false); }}>
        {/* data-mueve-ventana: with the window pinned, dragging here moves it. */}
        <div className="ms-brand" data-mueve-ventana="">
          <div className="brand-mark"><BrandMark/></div>
          <span>Oddinote</span>
        </div>

        <button className="ms-new-btn" onClick={()=>setModal(true)}>
          <span className="material-symbols-rounded">add</span>
          <span>{t.new_project}</span>
        </button>

        <button className="ms-join-btn" onClick={onJoinProjectClick} style={{
          marginTop: '6px',
          width: '100%',
          height: '36px',
          background: 'none',
          border: '1.5px dashed var(--olive, #6A8546)',
          borderRadius: '8px',
          color: 'var(--olive, #6A8546)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '6px',
          fontSize: '12px',
          fontWeight: '700',
          cursor: 'pointer',
          transition: 'all 120ms'
        }}>
          {/* "Puesto de trabajo" was the old name of the Drive feature. Whoever
              wants to join with a friend's code didn't recognize it as the
              button they were looking for. */}
          <span className="material-symbols-rounded" style={{ fontSize: 18 }}>sensors</span>
          <span>{window.t('Unirme a una sesión', 'Join a session')}</span>
        </button>

        <nav className="ms-nav">
          <div className="ms-nav-label">{window.t('Espacios', 'Spaces')}</div>
          <button className={`ms-nav-item ${section==='all'?'active':''}`} onClick={()=>setSection('all')}>
            <span className="material-symbols-rounded">grid_view</span>
            <span>{window.t('Todos los proyectos', 'All projects')}</span>
            <span className="ms-nav-count">{projects.length}</span>
          </button>
          <button className={`ms-nav-item ${section==='recent'?'active':''}`} onClick={()=>setSection('recent')}>
            <span className="material-symbols-rounded">schedule</span>
            <span>{window.t('Recientes', 'Recent')}</span>
          </button>
          <button className={`ms-nav-item ${section==='starred'?'active':''}`} onClick={()=>setSection('starred')}>
            <span className="material-symbols-rounded">star</span>
            <span>{window.t('Favoritos', 'Favorites')}</span>
          </button>
          <button className={`ms-nav-item ${section==='trash'?'active':''}`} onClick={()=>setSection('trash')}>
            <span className="material-symbols-rounded">delete_outline</span>
            <span>{window.t('Papelera', 'Trash')}</span>
          </button>
        </nav>

        {/* Vault Controls */}
        {window.electronAPI ? (
          <div className="vault-sidebar-card" style={{ padding: '12px 16px', background: 'var(--bg-card, #FFFFFF)', borderRadius: '12px', border: '1.5px solid var(--line-soft, #E5E1DD)', display: 'flex', flexDirection: 'column', gap: '8px', margin: '16px 0 12px 0' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--wine, #7B2D26)' }}>
              <span className="material-symbols-rounded" style={{ fontSize: '20px' }}>folder_shared</span>
              <span style={{ fontWeight: '600', fontSize: '14px' }}>
                {window.t('Bóveda Local', 'Local Vault')}
              </span>
            </div>
            {vaultPath ? (
              <>
                <div style={{ fontSize: '11px', color: 'var(--text-soft, #595459)', wordBreak: 'break-all', fontFamily: 'monospace', background: 'var(--bg-main, #FAF8F6)', padding: '6px', borderRadius: '6px', border: '1px solid var(--line-soft, #E5E1DD)' }}>
                  {vaultPath}
                </div>
                {/* Open the vault folder in the file explorer: before, it could only
                    be disconnected, and to reach the files you had to
                    look up the path by hand. */}
                {window.electronAPI.carpetaAbrir && (
                  <button
                    className="btn btn-ghost"
                    style={{ width: '100%', padding: '6px 12px', fontSize: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', border: '1px solid var(--line-soft, #E5E1DD)', borderRadius: '6px', background: 'transparent', cursor: 'pointer', color: 'var(--text, #1A1A1A)' }}
                    onClick={() => {
                      window.playAudioTone && window.playAudioTone('click');
                      window.electronAPI.carpetaAbrir(vaultPath).then(r => {
                        if (r && r.ok === false) window.showToast && window.showToast(window.t('No se pudo abrir la carpeta.', 'The folder could not be opened.'), 'error');
                      });
                    }}
                  >
                    <span className="material-symbols-rounded" style={{ fontSize: '16px' }}>folder_open</span>
                    <span>{window.t('Abrir bóveda', 'Open vault')}</span>
                  </button>
                )}
                <button
                  className="btn btn-ghost"
                  style={{ width: '100%', padding: '6px 12px', fontSize: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', border: '1px solid var(--line-soft, #E5E1DD)', borderRadius: '6px', background: 'transparent', cursor: 'pointer', color: 'var(--text, #1A1A1A)' }}
                  onClick={onCloseVault}
                >
                  <span className="material-symbols-rounded" style={{ fontSize: '16px' }}>eject</span>
                  <span>{window.t('Desconectar Bóveda', 'Disconnect Vault')}</span>
                </button>
              </>
            ) : (
              <>
                <p style={{ fontSize: '11px', color: 'var(--text-soft, #595459)', margin: 0, lineHeight: '1.4' }}>
                  {window.t('Guarda todo directamente en carpetas de tu PC.', 'Save everything directly to folders on your PC.')}
                </p>
                <button
                  className="ms-new-btn"
                  style={{ width: '100%', padding: '8px 12px', fontSize: '13px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', marginTop: '4px', background: 'var(--wine, #7B2D26)', color: 'white', border: 'none', borderRadius: '6px', cursor: 'pointer' }}
                  onClick={onOpenVault}
                >
                  <span className="material-symbols-rounded" style={{ fontSize: '18px' }}>folder_open</span>
                  <span>{window.t('Abrir Carpeta', 'Open Folder')}</span>
                </button>
              </>
            )}
          </div>
        ) : (
          <div className="vault-sidebar-card disabled" style={{ padding: '12px 16px', background: 'var(--bg-card, #FFFFFF)', borderRadius: '12px', border: '1.5px solid var(--line-soft, #E5E1DD)', opacity: 0.7, display: 'flex', flexDirection: 'column', gap: '6px', margin: '16px 0 12px 0' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-soft, #595459)' }}>
              <span className="material-symbols-rounded" style={{ fontSize: '20px' }}>folder_shared</span>
              <span style={{ fontWeight: '600', fontSize: '14px' }}>
                {window.t('Bóveda Local', 'Local Vault')}
              </span>
            </div>
            <p style={{ fontSize: '11px', color: 'var(--text-soft, #595459)', margin: 0, lineHeight: '1.4' }}>
              {window.t('Disponible en la versión de escritorio para PC.', 'Available in the desktop version for PC.')}
            </p>
          </div>
        )}

        <div className="ms-side-spacer" data-mueve-ventana="" style={{ flex: 1 }}/>

        <div className="kofi-sidebar-card" style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '10px', background: 'var(--bg-card, #FFFFFF)', borderRadius: '12px', border: '1.5px solid var(--line-soft, #E5E1DD)', marginTop: '8px' }}>
          <div className="kofi-card-title" style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--wine, #7B2D26)', fontWeight: '600', fontSize: '14px' }}>
            <span className="material-symbols-rounded" style={{ fontSize: '20px' }}>favorite</span>
            <span style={{ fontWeight: '600', fontSize: '14px' }}>
              {window.t('Apoya Oddinote', 'Support Oddinote')}
            </span>
          </div>
          
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginTop: '2px' }}>
            <div style={{ width: '40px', height: '40px', borderRadius: '50%', overflow: 'hidden', border: '1.5px solid var(--wine, #7B2D26)', flexShrink: 0, background: '#fff', padding: '2px' }}>
              <img src="./Icon/Icon.png" style={{ width: '100%', height: '100%', objectFit: 'contain' }} alt="Avatar" />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <span style={{ fontWeight: '600', fontSize: '13px', color: 'var(--text, #1A1A1A)', lineHeight: '1.2' }}>Neuroxcx</span>
              <span style={{ fontSize: '11px', color: 'var(--text-soft, #595459)' }}>ko-fi.com/neuroxcx</span>
            </div>
          </div>

          <p style={{ fontSize: '11px', color: 'var(--text-soft, #595459)', margin: 0, lineHeight: '1.4' }}>
            {window.t('Oddinote es 100% gratuito. Si te ayuda en tus apuntes, considera hacernos una donación para apoyar el desarrollo independiente.', 'Oddinote is 100% free. If it helps you with your notes, consider supporting independent development.')}
          </p>

          {/* The email to donate with, said at the right moment:
              right before going to Ko-fi. The crown is lit by comparing the
              payment email with the session one, and on Ko-fi you pay with the
              PayPal one, which is often a different one. Saying it here avoids almost all
              later claims; for those that remain there is the panel
              in the profile window. */}
          {userProfile && userProfile.email && !esPatrocinador && (
            <div style={{ fontSize: '11px', lineHeight: 1.45, padding: '8px 10px', borderRadius: '6px', background: 'rgba(224, 168, 46, 0.12)', border: '1.5px solid rgba(224, 168, 46, 0.55)', color: 'var(--text, #1A1A1A)' }}>
              {window.t('Dona con este correo y tu corona se activa sola:', 'Donate with this email and your crown turns on by itself:')}
              <strong style={{ display: 'block', marginTop: '3px', wordBreak: 'break-all' }}>{userProfile.email}</strong>
            </div>
          )}

          <button
            className="ms-new-btn"
            style={{ width: '100%', padding: '8px 12px', fontSize: '13px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', background: 'var(--wine, #7B2D26)', color: 'white', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: '500', marginTop: '2px' }}
            onClick={() => window.open('https://ko-fi.com/neuroxcx', '_blank', 'noopener,noreferrer')}
          >
            <span className="material-symbols-rounded" style={{ fontSize: '18px' }}>coffee</span>
            <span>{window.t('Apoyar en Ko-fi', 'Support on Ko-fi')}</span>
          </button>
        </div>

      </aside>

      {/* Main */}
      <main className="ms-main">
        <header className="ms-top" data-mueve-ventana="">
          {/* Opens the sidebar as a drawer. Only visible on mobile. */}
          <button
            className="ms-side-toggle"
            onClick={()=>setSideOpen(true)}
            title={window.t('Menú', 'Menu')}
            aria-label={window.t('Menú', 'Menu')}
          >
            <span className="material-symbols-rounded">menu</span>
          </button>
          <div className="ms-search">
            <span className="material-symbols-rounded">search</span>
            <input
              placeholder={window.t('Buscar proyectos, tableros, notas…', 'Search projects, boards, notes…')}
              value={query}
              onChange={(e)=>setQuery(e.target.value)}
            />
          </div>
          <div className="ms-top-actions">
            {/* Join a session, at the top and with text.
                It was only in the sidebar and under the old name, and nobody
                found it: whoever arrives with a friend's code looks for it
                here, among the usual buttons. */}
            <button
              className="ms-join-top lift"
              title={window.t('Entrar al lienzo de alguien con su código', 'Enter someone\'s canvas with their code')}
              onClick={() => { onJoinProjectClick && onJoinProjectClick(); window.playAudioTone && window.playAudioTone('click'); }}
            >
              <span className="material-symbols-rounded">sensors</span>
              <span>{window.t('Unirme a una sesión', 'Join a session')}</span>
            </button>
            <button
              className="icon-btn lift"
              title={needsDriveAuth
                ? window.t('El acceso a Drive caducó: haz clic para renovarlo', 'Drive access expired: click to renew it')
                : window.t('Sincronizar con Google Drive ahora', 'Sync with Google Drive now')}
              onClick={() => { onManualSync && onManualSync(); window.playAudioTone && window.playAudioTone('click'); }}
              style={{ marginRight: 10, position: 'relative' }}
            >
              <span
                className="material-symbols-rounded"
                style={isSyncingDrive ? { animation: 'spin 1.5s linear infinite', color: 'var(--brand-green, #90B968)' } : (needsDriveAuth ? { color: 'var(--wine, #E6544F)' } : undefined)}
              >
                {needsDriveAuth ? 'sync_problem' : 'sync'}
              </span>
              {needsDriveAuth && (
                <span style={{ position: 'absolute', top: '4px', right: '4px', width: '7px', height: '7px', borderRadius: '50%', background: 'var(--wine, #E6544F)', border: '1.5px solid var(--paper)' }}/>
              )}
            </button>
            {window.electronAPI && (
              <button
                className={`icon-btn lift update-bell-btn ${updateAvailable ? 'has-update' : ''}`}
                style={{
                  color: updateAvailable ? 'var(--wine, #E6544F)' : 'var(--text-soft, #595459)',
                  marginRight: 10,
                  animation: updateAvailable ? 'pulse-bell 1.5s infinite alternate' : 'none'
                }}
                onClick={onUpdateClick}
                title={
                  updateAvailable
                    ? (window.t('¡Nueva actualización disponible! Haz clic para descargar de GitHub.', 'New update available! Click to download from GitHub.'))
                    : (window.t('Buscar actualizaciones', 'Check for updates'))
                }
              >
                <span className="material-symbols-rounded">
                  {updateAvailable ? 'notifications_active' : 'notifications'}
                </span>
              </button>
            )}
            <window.CoronaBoton activo={!!esPatrocinador} onAbrir={onAbrirCorona} />
            <button
              className={`icon-btn lift user-profile-btn ${userProfile ? 'has-name' : 'no-name'}`}
              title={userProfile ? `${window.t('Perfil de', 'Profile of')} ${userProfile.name}` : window.t('Iniciar sesión con Google (Requerido para colaborar)', 'Sign in with Google (Required to collaborate)')}
              onClick={() => { onUserClick && onUserClick(); window.playAudioTone && window.playAudioTone('click'); }}
              style={{ marginRight: '6px', position: 'relative' }}
            >
              <span className="material-symbols-rounded" style={{ color: userProfile ? 'var(--brand-green, #90B968)' : 'inherit' }}>person</span>
              {!userProfile && (
                <span style={{
                  position: 'absolute',
                  top: '4px',
                  right: '4px',
                  width: '6px',
                  height: '6px',
                  borderRadius: '50%',
                  background: 'var(--wine, #E6544F)',
                  border: '1.5px solid var(--paper)'
                }}/>
              )}
            </button>
            <button
              className="icon-btn lift settings-btn"
              title={window.t('Ajustes', 'Settings')}
              onClick={onSettingsClick}
              style={{ marginRight: '6px' }}
            >
              <span className="material-symbols-rounded">settings</span>
            </button>
            <button
              className="icon-btn lift"
              onClick={()=>setTheme(theme === 'dark' ? 'light' : 'dark')}
              title={theme === 'dark' ? window.t('Modo claro', 'Light mode') : window.t('Modo oscuro', 'Dark mode')}
            >
              <span className="material-symbols-rounded">{theme === 'dark' ? 'light_mode' : 'dark_mode'}</span>
            </button>
            <button className="icon-btn lift" onClick={onExport} title={window.t('Exportar respaldo JSON', 'Export JSON backup')}>
              <span className="material-symbols-rounded">download</span>
            </button>
            <button className="icon-btn lift" onClick={onImport} title={window.t('Importar respaldo JSON', 'Import JSON backup')}>
              <span className="material-symbols-rounded">upload</span>
            </button>
            <div
              className="lang-switch"
              title={
                {
                  es: 'Español',
                  en: 'English',
                  fr: 'Français',
                  de: 'Deutsch',
                  it: 'Italiano',
                  pt: 'Português',
                  zh: '中文 (Chinese)',
                  ja: '日本語 (Japanese)',
                  ko: '한국어 (Korean)',
                  ar: 'العربية (Arabic)',
                  ru: 'Русский (Russian)'
                }[lang] || ''
              }
              style={{ position: 'relative' }}
            >
              <span style={{ pointerEvents: 'none', position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--ink)', fontSize: '11.5px', fontWeight: '700' }}>
                {lang.toUpperCase()}
              </span>
              <select
                value={lang}
                onChange={(e)=>setLang(e.target.value)}
                className="lang-select"
                style={{ opacity: 0, cursor: 'pointer', position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', zIndex: 2 }}
              >
                <option value="es" title="Español">ES - Español</option>
                <option value="en" title="English">EN - English</option>
                <option value="fr" title="Français">FR - Français</option>
                <option value="de" title="Deutsch">DE - Deutsch</option>
                <option value="it" title="Italiano">IT - Italiano</option>
                <option value="pt" title="Português">PT - Português</option>
                <option value="zh" title="中文 (Chinese)">ZH - 中文 (Chinese)</option>
                <option value="ja" title="日本語 (Japanese)">JA - 日本語 (Japanese)</option>
                <option value="ko" title="한국어 (Korean)">KO - 한국어 (Korean)</option>
                <option value="ar" title="العربية (Arabic)">AR - العربية (Arabic)</option>
                <option value="ru" title="Русский (Russian)">RU - Русский (Russian)</option>
              </select>
            </div>
          </div>
          {/* The pin: always on top and borderless (desktop only).
              Far right, on the search bar's line:
              top left, next to the name, wasn't liked. Outside the
              button group so it can go to the far end. */}
          {window.BotonFijar && <window.BotonFijar/>}
        </header>

        {section === 'all' && !query && (
          <>
            <section className="ms-hero">
              <div className="ms-hero-text">
                <div className="ms-hero-eyebrow">
                  <span className="dot"/>
                  {window.t('Open source · gratis para siempre', 'Open source · free forever')}
                </div>
                <h1 className="ms-hero-title">
                  {(() => {
                    // Each language with its whole sentence and its highlighted piece: it
                    // can't be assembled from separately translated pieces, because in
                    // Japanese or Korean the word order is different.
                    const h = HERO_INICIO[lang] || HERO_INICIO.en;
                    return <>{h[0]}<br/>{h[1]}<span className="hero-mark">{h[2]}</span>{h[3]}</>;
                  })()}
                </h1>
                <p className="ms-hero-sub">{window.t('Pensado para game devs, escritores y creativos que no caben en una sola pantalla. Notas, imágenes, vínculos, tableros — todo en un canvas infinito.', "Built for game devs, writers and creatives who don't fit on one screen. Notes, images, links, boards — all on an infinite canvas.")}</p>
              </div>
              <div className="ms-hero-art">
                <div className="ms-art-card a" style={{background:'#F7DA84'}}>
                  <div className="ms-art-card-body">
                    <div className="ms-art-line w70"/>
                    <div className="ms-art-line w50"/>
                  </div>
                </div>
                <div className="ms-art-card b" style={{background:'#FFFFFF'}}>
                  <div className="ms-art-card-body">
                    <div className="ms-art-line w60"/>
                    <div className="ms-art-line w40"/>
                    <div className="ms-art-line w70"/>
                  </div>
                </div>
                <div className="ms-art-card c" style={{background:'#E8F0DA'}}>
                  <div className="ms-art-card-body">
                    <div className="ms-art-line w80"/>
                    <div className="ms-art-line w50"/>
                  </div>
                </div>
                <svg className="ms-art-line-svg" viewBox="0 0 300 200" preserveAspectRatio="none">
                  <path d="M 70 110 Q 150 50 230 120" stroke="#1A1A1A" strokeWidth="2" fill="none" strokeLinecap="round" strokeDasharray="3 5"/>
                  <circle cx="230" cy="120" r="4" fill="#1A1A1A"/>
                </svg>
              </div>
            </section>

            <section className="ms-section">
              <div className="ms-section-head">
                <h2>{window.t('Recientes', 'Recent')}</h2>
                <button className="ms-section-link">{window.t('Ver todos', 'View all')}</button>
              </div>
              <div className="ms-recent-row">
                {recents.map(p => (
                  <RecentCard key={p.id} project={p} lang={lang} t={t}
                    onOpen={()=>onOpenProject(p.id)}
                    onDelete={()=>onDelete(p.id)}
                    onRenameClick={setEditProject}
                    onToggleStar={()=>onToggleStar(p.id)}
                    onTogglePublic={()=>onTogglePublic(p.id)}
                  />
                ))}
              </div>
            </section>
          </>
        )}

        <section className="ms-section">
          <div className="ms-section-head">
            <h2>
              {section === 'recent' ? (window.t('Recientes', 'Recent')) :
               section === 'starred' ? (window.t('Favoritos', 'Favorites')) :
               section === 'trash' ? (window.t('Papelera', 'Trash')) :
               carpetaAbierta ? (
                 <span className="ms-carpeta-migas">
                   {/* It also takes out: dropping a project here returns it to the
                       list of loose ones. Going in had a gesture and going out didn't. */}
                   <button
                     onClick={()=>setCarpetaAbierta(null)}
                     title={window.t('Volver a todos (o suelta aquí un proyecto para sacarlo)', 'Back to all (or drop a project here to take it out)')}
                     onDragOver={(e)=>{ e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }}
                     onDrop={(e)=>{
                       e.preventDefault();
                       document.body.classList.remove('arrastrando-proyecto');
                       const id = e.dataTransfer.getData('text/plain');
                       if (id) mueveACarpeta(id, '');
                     }}
                   >
                     <span className="material-symbols-rounded">arrow_back</span>
                   </button>
                   <span className="material-symbols-rounded">folder</span>
                   {carpetaAbierta}
                 </span>
               ) :
               (window.t('Todos los proyectos', 'All projects'))}
            </h2>
            {section === 'all' && !carpetaAbierta && !buscando && (
              <button className="ms-carpeta-btn" onClick={()=>setNombrando({ inicial: '' })}
                title={window.t('Agrupar proyectos en una carpeta', 'Group projects into a folder')}>
                <span className="material-symbols-rounded">create_new_folder</span>
                <span>{window.t('Carpeta', 'Folder')}</span>
              </button>
            )}
            {/* Inside a folder, put in projects that already exist. Inside
                an empty one there is nothing to drag: what you want to put in
                is outside, in the list you aren't looking at. */}
            {section === 'all' && carpetaAbierta && (
              <button className="ms-carpeta-btn" onClick={()=>setAnadiendo(carpetaAbierta)}
                title={window.t('Meter aquí proyectos que ya existen', 'Bring existing projects in here')}>
                <span className="material-symbols-rounded">library_add</span>
                <span>{window.t('Añadir proyectos', 'Add projects')}</span>
              </button>
            )}
            <div className="ms-view-toggle">
              <button className={viewMode==='grid'?'active':''} onClick={()=>cambiaVista('grid')} title={window.t('Cuadrícula', 'Grid')}>
                <span className="material-symbols-rounded">grid_view</span>
              </button>
              <button className={viewMode==='list'?'active':''} onClick={()=>cambiaVista('list')} title={window.t('Lista', 'List')}>
                <span className="material-symbols-rounded">view_list</span>
              </button>
            </div>
          </div>
          <div className={`ms-grid ${viewMode==='list'?'ms-grid-list':''}`}>
            {section === 'all' && <NewProjectCard label={t.new_project} onClick={()=>setModal(true)} lang={lang}/>}
            {section === 'all' && !carpetaAbierta && !buscando && carpetas.map(c => (
              <FolderCard key={'carpeta-' + c} nombre={c} cuantos={cuentas[c] || 0} lang={lang}
                color={colorDeCarpeta(c)}
                onColor={(color) => pintaCarpeta(c, color)}
                portadas={projects.filter(p => !p.deleted && carpetaDe(p) === c).slice(0, 4).map(p => p.cover)}
                onOpen={()=>{ setCarpetaAbierta(c); window.playAudioTone && window.playAudioTone('board_open'); }}
                onRename={()=>setNombrando({ inicial: c })}
                onDelete={()=>quitaCarpeta(c)}
                onSoltar={(id)=>mueveACarpeta(id, c)}
              />
            ))}
             {filtered.map(p => (
              <ProjectCard key={p.id} project={p} lang={lang} t={t}
                isTrash={section==='trash'}
                onOpen={()=>onOpenProject(p.id)}
                onDelete={()=>borraProyecto(p.id)}
                onRenameClick={setEditProject}
                onRestore={()=>onRestore(p.id)}
                onPurge={()=>onPurge(p.id)}
                onToggleStar={()=>onToggleStar(p.id)}
                onTogglePublic={()=>onTogglePublic(p.id)}
                onMoveClick={()=>setMoviendo(p)}
                dentroDe={carpetaAbierta}
              />
            ))}
            {section === 'all' && carpetaAbierta && (
              <SacarDeCarpetaCard carpeta={carpetaAbierta} lang={lang} onSacar={(id)=>mueveACarpeta(id, '')}/>
            )}
            {section === 'all' && carpetaAbierta && filtered.length === 0 && (
              <div className="ms-empty-hint">{window.t('Esta carpeta está vacía. Métele proyectos arrastrándolos aquí, o con el botón «Añadir proyectos» de arriba.', 'This folder is empty. Drag projects in here, or use the «Add projects» button above.')}</div>
            )}
            {section==='trash' && filtered.length === 0 && (
              <div className="ms-empty-hint">{window.t('La papelera está vacía', 'Trash is empty')}</div>
            )}
          </div>
        </section>
      </main>

      {modal && (
        <NewProjectModal
          lang={lang}
          onClose={()=>setModal(false)}
          onCreate={(p)=>{ onCreate(carpetaAbierta ? { ...p, carpeta: carpetaAbierta } : p); setModal(false); onOpenProject(p.id); }}
        />
      )}
      {moviendo && (
        <MoverACarpetaModal
          project={projects.find(p => p.id === moviendo.id) || moviendo}
          carpetas={carpetas}
          lang={lang}
          onClose={()=>setMoviendo(null)}
          onElegir={(nombre)=>mueveACarpeta(moviendo.id, nombre)}
        />
      )}
      {anadiendo && (
        <AnadirACarpetaModal
          carpeta={anadiendo}
          projects={projects}
          lang={lang}
          onClose={()=>setAnadiendo(null)}
          onAnadir={(ids)=>anadeACarpeta(ids, anadiendo)}
        />
      )}
      {nombrando && (
        <NombrarCarpetaModal
          inicial={nombrando.inicial}
          carpetas={carpetas}
          lang={lang}
          onClose={()=>setNombrando(null)}
          onGuardar={(nombre)=>{ if (nombrando.inicial) renombraCarpeta(nombrando.inicial, nombre); else creaCarpeta(nombre); }}
        />
      )}
      {editProject && (
        <RenameProjectModal
          project={projects.find(p => p.id === editProject.id) || editProject}
          lang={lang}
          onClose={()=>setEditProject(null)}
          onSave={onRename}
          onTogglePublic={onTogglePublic}
          userProfile={userProfile}
          canvases={canvases}
          theme={theme}
        />
      )}
    </div>
  );
}

function RecentCard({ project, lang, t, onOpen, onDelete, onRenameClick, onToggleStar }) {
  const handleContextMenu = (e) => {
    e.preventDefault();
    onRenameClick && onRenameClick(project);
  };

  return (
    <div
      className="ms-recent-card"
      onClick={onOpen}
      onContextMenu={handleContextMenu}
      style={{ position: 'relative' }}
    >
      <div className="ms-recent-cover" style={{background: project.cover}}>
        <div className="ms-recent-emoji">{renderProjectIcon(project.emoji)}</div>
        <div className="ms-card-actions" onClick={(e)=>e.stopPropagation()}>
          <button className="ms-card-btn" title={window.t('Editar proyecto', 'Edit project')}
            onClick={(e)=>{ e.stopPropagation(); onRenameClick && onRenameClick(project); }}>
            <span className="material-symbols-rounded">edit</span>
          </button>
          <button className={`ms-card-btn star-btn ${project.starred?'on':''}`} title={window.t('Favorito', 'Star')}
            onClick={(e)=>{ e.stopPropagation(); onToggleStar && onToggleStar(); }}>
            <span className="material-symbols-rounded">{project.starred?'star':'star_border'}</span>
          </button>
          <button className="ms-card-btn danger" title={window.t('Mover a papelera', 'Move to trash')}
            onClick={(e)=>{ e.stopPropagation(); onDelete && onDelete(); }}>
            <span className="material-symbols-rounded">delete</span>
          </button>
        </div>
      </div>
      <div className="ms-recent-body">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
          <div className="ms-recent-title" style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {window.pickLang(project.name, lang)}
          </div>
          {(project.isPublic || project.isRemote) ? (
            <div
              className="odi-nube"
              style={{ display: 'flex', alignItems: 'center', gap: '4px', color: 'var(--olive, #6A8546)', flexShrink: 0, cursor: 'pointer' }}
              title={window.t('Proyecto Online - Clic para copiar token', 'Online Project - Click to copy token')}
              onClick={(e) => {
                e.stopPropagation();
                navigator.clipboard.writeText(project.shareToken || project.id);
                window.showToast && window.showToast(window.t('¡Token copiado al portapapeles!', 'Token copied to clipboard!'));
              }}
            >
              <span className="material-symbols-rounded" style={{ fontSize: '18px', fontVariationSettings: '"FILL" 1' }}>cloud</span>
              <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: 'var(--olive, #6A8546)', display: 'inline-block', boxShadow: '0 0 6px var(--olive, #6A8546)' }} />
            </div>
          ) : (
            <div className="odi-nube" style={{ display: 'flex', alignItems: 'center', color: 'var(--ink-3, #8E8A8E)', flexShrink: 0 }} title={window.t('Solo local', 'Local only')}>
              <span className="material-symbols-rounded" style={{ fontSize: '18px' }}>cloud_off</span>
            </div>
          )}
        </div>
        <div className="ms-recent-meta">
          <span>{project.items} {t.items_count}</span>
          <span className="dot"/>
          <span>{textoActualizado(project.updated, lang) || (window.t('recién', 'recent'))}</span>
        </div>
      </div>
    </div>
  );
}

function ProjectCard({ project, lang, t, onOpen, onDelete, onRenameClick, onRestore, onPurge, onToggleStar, isTrash, onMoveClick, dentroDe }) {
  const handleContextMenu = (e) => {
    if (isTrash) return;
    e.preventDefault();
    onRenameClick && onRenameClick(project);
  };

  return (
    <div
      /* A project you were invited to is marked in amber: it belongs to someone else,
         lives on their machine and disappears when they end the session. Without that signal
         it gets mistaken for your own and gives a scare when you can't find it later. */
      className={`ms-project-card ${project.invitado ? 'es-invitado' : ''}`}
      /* It is dragged onto a folder. The browser already tells dragging apart from
         clicking, so releasing without moving still opens the project. */
      draggable={!isTrash}
      onDragStart={(e)=>{
        e.dataTransfer.setData('text/plain', project.id);
        e.dataTransfer.effectAllowed = 'move';
        document.body.classList.add('arrastrando-proyecto');
      }}
      onDragEnd={()=>document.body.classList.remove('arrastrando-proyecto')}
      onClick={isTrash ? undefined : onOpen}
      onContextMenu={handleContextMenu}
      style={{position:'relative'}}
    >
      <div className="ms-project-cover" style={{ background: project.cover }}>
        <div className="ms-project-emoji">{renderProjectIcon(project.emoji)}</div>
        {project.invitado && (
          <div className="ms-invitado-chip" title={window.t('Es de otra persona: lo ves mientras dure su sesión', 'Someone else\'s: you see it while their session lasts')}>
            <span className="material-symbols-rounded">group</span>
            <span>{window.t('Invitado', 'Guest')}</span>
          </div>
        )}
        <div className="ms-card-actions" onClick={(e)=>e.stopPropagation()}>
          {isTrash ? (
            <>
              <button className="ms-card-btn" title={window.t('Restaurar', 'Restore')}
                onClick={(e)=>{ e.stopPropagation(); onRestore && onRestore(); }}>
                <span className="material-symbols-rounded">restore_from_trash</span>
              </button>
              <button className="ms-card-btn danger" title={window.t('Eliminar definitivamente', 'Delete forever')}
                onClick={(e)=>{
                  e.stopPropagation();
                  // This is the only thing on the home screen with no way back (found by a
                  // test bot: one click and the folder disappeared).
                  const nombre = window.pickLang(project.name, lang) || window.t('este proyecto', 'this project');
                  const pregunta = window.t(
                    `¿Eliminar «${nombre}» para siempre? Esto no se puede deshacer.`,
                    `Delete “${nombre}” forever? This cannot be undone.`
                  );
                  (window.customConfirm ? window.customConfirm(pregunta) : Promise.resolve(window.confirm(pregunta)))
                    .then((ok) => { if (ok && onPurge) onPurge(); });
                }}>
                <span className="material-symbols-rounded">delete_forever</span>
              </button>
            </>
          ) : (
            <>
              <button className="ms-card-btn" title={window.t('Editar proyecto', 'Edit project')}
                onClick={(e)=>{ e.stopPropagation(); onRenameClick && onRenameClick(project); }}>
                <span className="material-symbols-rounded">edit</span>
              </button>
              <button className={`ms-card-btn star-btn ${project.starred?'on':''}`} title={window.t('Favorito', 'Star')}
                onClick={(e)=>{ e.stopPropagation(); onToggleStar && onToggleStar(); }}>
                <span className="material-symbols-rounded">{project.starred?'star':'star_border'}</span>
              </button>
              {onMoveClick && (
                <button className="ms-card-btn" title={window.t('Mover a una carpeta', 'Move to a folder')}
                  onClick={(e)=>{ e.stopPropagation(); onMoveClick(); }}>
                  <span className="material-symbols-rounded">drive_file_move</span>
                </button>
              )}
              <button className="ms-card-btn danger" title={window.t('Mover a papelera', 'Move to trash')}
                onClick={(e)=>{ e.stopPropagation(); onDelete && onDelete(); }}>
                <span className="material-symbols-rounded">delete</span>
              </button>
            </>
          )}
        </div>
      </div>
      <div className="ms-project-body">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
          <div className="ms-project-title" style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {window.pickLang(project.name, lang)}
          </div>
          {(project.isPublic || project.isRemote) ? (
            <div
              className="odi-nube"
              style={{ display: 'flex', alignItems: 'center', gap: '4px', color: 'var(--olive, #6A8546)', flexShrink: 0, cursor: 'pointer' }}
              title={window.t('Proyecto Online - Clic para copiar token', 'Online Project - Click to copy token')}
              onClick={(e) => {
                e.stopPropagation();
                navigator.clipboard.writeText(project.shareToken || project.id);
                window.showToast && window.showToast(window.t('¡Token copiado al portapapeles!', 'Token copied to clipboard!'));
              }}
            >
              <span className="material-symbols-rounded" style={{ fontSize: '18px', fontVariationSettings: '"FILL" 1' }}>cloud</span>
              <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: 'var(--olive, #6A8546)', display: 'inline-block', boxShadow: '0 0 6px var(--olive, #6A8546)' }} />
            </div>
          ) : (
            <div className="odi-nube" style={{ display: 'flex', alignItems: 'center', color: 'var(--ink-3, #8E8A8E)', flexShrink: 0 }} title={window.t('Solo local', 'Local only')}>
              <span className="material-symbols-rounded" style={{ fontSize: '18px' }}>cloud_off</span>
            </div>
          )}
        </div>
        <div className="ms-project-meta">
          <span>{project.items} {t.items_count}</span>
          <span className="dot"/>
          <span>{textoActualizado(project.updated, lang) || (window.t('recién', 'recent'))}</span>
          {/* While searching and in Favorites the cards appear outside their folder;
              without this there was no way to know where each one lives. Inside
              that same folder it isn't shown: the breadcrumbs above already say it,
              and repeating it on every card is noise. */}
          {window.carpetaDe(project) && window.carpetaDe(project) !== dentroDe && (
            <span className="ms-carpeta-chip" title={window.t('Está en esta carpeta', 'It lives in this folder')}>
              <span className="material-symbols-rounded">folder</span>
              {window.carpetaDe(project)}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

// A folder in the grid. It opens with a click, like a project, and shows
// the cover colors of what it holds: at a glance you recognize the drawer
// without having to read the name.
function FolderCard({ nombre, cuantos, portadas, color, onColor, onOpen, onRename, onDelete, onSoltar, lang }) {
  // Only to paint the border while something is over it: without that signal you
  // can't tell whether you are about to drop it inside or next to it.
  const [encima, setEncima] = useStateHome(false);
  const [pintando, setPintando] = useStateHome(false);
  // The color tints the cover and the icon: that way each folder is recognized at a
  // glance, which was what was missing (they all looked the same).
  const tinte = color ? { '--carpeta-color': color } : undefined;
  return (
    <div
      className={`ms-project-card ms-folder-card${encima ? ' soltando' : ''}${color ? ' con-color' : ''}`}
      onClick={onOpen}
      onContextMenu={(e)=>{ e.preventDefault(); onRename && onRename(); }}
      onDragOver={(e)=>{ e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (!encima) setEncima(true); }}
      onDragLeave={()=>setEncima(false)}
      onDrop={(e)=>{
        e.preventDefault();
        setEncima(false);
        // Cleared here and not only in dragend: on drop, React removes that
        // card from the list and dragend arrives when its element is no longer
        // on the page, so it never runs.
        document.body.classList.remove('arrastrando-proyecto');
        const id = e.dataTransfer.getData('text/plain');
        if (id && onSoltar) onSoltar(id);
      }}
      style={{ position: 'relative', ...(tinte || {}) }}
    >
      <div className="ms-project-cover ms-folder-cover">
        <div className="ms-folder-peek">
          {portadas.length === 0
            ? <span className="material-symbols-rounded ms-folder-vacia">folder_open</span>
            : portadas.map((c, i) => <i key={i} style={{ background: c }}/>)}
        </div>
        <div className="ms-card-actions" onClick={(e)=>e.stopPropagation()}>
          <button className="ms-card-btn" title={window.t('Color de la carpeta', 'Folder colour')}
            onClick={(e)=>{ e.stopPropagation(); setPintando(v => !v); }}>
            <span className="material-symbols-rounded">palette</span>
          </button>
          <button className="ms-card-btn" title={window.t('Cambiar el nombre', 'Rename')}
            onClick={(e)=>{ e.stopPropagation(); onRename && onRename(); }}>
            <span className="material-symbols-rounded">edit</span>
          </button>
          {/* Removing the folder deletes NOTHING inside: its projects go back to
              being loose. That is why it doesn't carry the red of the buttons that do
              destroy something. */}
          <button className="ms-card-btn" title={window.t('Quitar la carpeta (los proyectos se quedan)', 'Remove the folder (projects stay)')}
            onClick={(e)=>{ e.stopPropagation(); onDelete && onDelete(); }}>
            <span className="material-symbols-rounded">folder_off</span>
          </button>
        </div>
      </div>
      <div className="ms-project-body">
        <div className="ms-project-title" style={{ display:'flex', alignItems:'center', gap:6 }}>
          <span className="material-symbols-rounded ms-folder-icono" style={{ fontSize:18, flexShrink:0 }}>folder</span>
          <span style={{ overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{nombre}</span>
        </div>
        <div className="ms-project-meta">
          <span>{cuantos} {cuantos === 1 ? window.t('proyecto', 'project') : window.t('proyectos', 'projects')}</span>
        </div>
      </div>
      {/* Over the whole card and in a single row: the cover and the card
          clip whatever sticks out, and on the cover alone the Done button
          ended up outside, so the click landed on the card and opened it. */}
      {pintando && (
        <div className="ms-folder-pintar" onClick={(e)=>e.stopPropagation()} onMouseDown={(e)=>e.stopPropagation()}>
          <div className="ms-folder-pintar-tit">{window.t('Color de la carpeta', 'Folder colour')}</div>
          <window.SelectorColor
            valor={color || ''}
            incluirTransparente
            compacto
            onCambio={(c) => { onColor && onColor(c === 'transparent' ? null : c); }}
          />
          <button className="ms-folder-pintar-listo" onClick={(e)=>{ e.stopPropagation(); setPintando(false); }}>
            {window.t('Listo', 'Done')}
          </button>
        </div>
      )}
    </div>
  );
}

// Where projects are dropped to take them out of the folder. It is painted like
// one more card because it is in the card grid, but with the dotted border
// that says "drop here, this doesn't open".
function SacarDeCarpetaCard({ carpeta, lang, onSacar }) {
  const [encima, setEncima] = useStateHome(false);
  return (
    <div
      className={`ms-project-card ms-sacar-card${encima ? ' soltando' : ''}`}
      onDragOver={(e)=>{ e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (!encima) setEncima(true); }}
      onDragLeave={()=>setEncima(false)}
      onDrop={(e)=>{
        e.preventDefault();
        setEncima(false);
        document.body.classList.remove('arrastrando-proyecto');
        const id = e.dataTransfer.getData('text/plain');
        if (id && onSacar) onSacar(id);
      }}
      title={window.t('Arrastra aquí un proyecto para sacarlo de la carpeta', 'Drag a project here to take it out of the folder')}
    >
      <div className="ms-sacar-cuerpo">
        <span className="material-symbols-rounded">move_up</span>
        <div className="ms-sacar-tit">{window.t('Sacar de la carpeta', 'Take out of the folder')}</div>
        <div className="ms-sacar-pie">{window.t('Suelta aquí un proyecto', 'Drop a project here')}</div>
      </div>
    </div>
  );
}

// Choose a folder for a project. A window and not a floating menu because the
// card can be anywhere in the grid —and in list view it is forty pixels
// tall—: a dropdown there goes off the screen on the last row.
function MoverACarpetaModal({ project, carpetas, lang, onClose, onElegir }) {
  const actual = window.carpetaDe(project);
  const [nueva, setNueva] = useStateHome('');
  const elige = (nombre) => { onElegir(nombre); onClose(); };
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e)=>e.stopPropagation()}>
        <h2>{window.t('Mover a una carpeta', 'Move to a folder')}</h2>
        <p>{window.pickLang(project.name, lang)}</p>

        <div className="ms-carpeta-lista">
          <button className={`ms-carpeta-op ${!actual ? 'active' : ''}`} onClick={()=>elige('')}>
            <span className="material-symbols-rounded">folder_off</span>
            <span>{window.t('Sin carpeta', 'No folder')}</span>
            {!actual && <span className="material-symbols-rounded tic">check</span>}
          </button>
          {carpetas.map(c => (
            <button key={c} className={`ms-carpeta-op ${actual === c ? 'active' : ''}`} onClick={()=>elige(c)}>
              <span className="material-symbols-rounded">folder</span>
              <span>{c}</span>
              {actual === c && <span className="material-symbols-rounded tic">check</span>}
            </button>
          ))}
        </div>

        {/* Create the folder right here: wanting to put a project in a
            folder that doesn't exist yet is exactly when the first one is created. */}
        <div className="field ms-carpeta-nueva">
          <label>{window.t('O una carpeta nueva', 'Or a new folder')}</label>
          <div className="ms-carpeta-nueva-fila">
            <input
              type="text"
              value={nueva}
              placeholder={window.t('Trabajo, Personal, Novela…', 'Work, Personal, Novel…')}
              onChange={(e)=>setNueva(e.target.value)}
              onKeyDown={(e)=>{ if (e.key === 'Enter' && nueva.trim()) elige(nueva.trim()); }}
            />
            <button className="btn btn-primary" disabled={!nueva.trim()}
              style={{opacity: nueva.trim() ? 1 : 0.5}}
              onClick={()=>{ if (nueva.trim()) elige(nueva.trim()); }}>
              {window.t('Crear y mover', 'Create & move')}
            </button>
          </div>
        </div>

        <div className="modal-actions">
          <button className="btn btn-ghost" onClick={onClose}>{window.t('Cancelar', 'Cancel')}</button>
        </div>
      </div>
    </div>
  );
}

// Put projects that already exist into the folder, several at once. It is needed
// even though they can be dragged: inside an empty folder there is nothing to
// drag —what you want to put in is outside, in the list you aren't looking at—
// and with twenty projects, dragging one by one is a punishment.
function AnadirACarpetaModal({ carpeta, projects, lang, onClose, onAnadir }) {
  const fuera = projects.filter(p => !p.deleted && window.carpetaDe(p) !== carpeta);
  const [elegidos, setElegidos] = useStateHome([]);
  const [busca, setBusca] = useStateHome('');
  const q = busca.trim().toLowerCase();
  const lista = q
    ? fuera.filter(p => window.pickLang(p.name, lang).toLowerCase().includes(q))
    : fuera;
  const alterna = (id) => setElegidos(prev => prev.indexOf(id) === -1 ? [...prev, id] : prev.filter(x => x !== id));

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e)=>e.stopPropagation()}>
        <h2>{window.t('Añadir a', 'Add to')} «{carpeta}»</h2>
        <p>{window.t('Marca los proyectos que quieras meter aquí. Los que ya estén en otra carpeta se cambian a esta.', 'Tick the projects you want in here. Any already in another folder move to this one.')}</p>

        {fuera.length === 0 ? (
          <p className="ms-carpeta-aviso">{window.t('No queda ningún proyecto fuera de esta carpeta.', 'No projects left outside this folder.')}</p>
        ) : (
          <>
            {/* The search box only appears when there are enough: with four
                projects it is just an extra field in the way. */}
            {fuera.length > 6 && (
              <div className="field">
                <input
                  type="text"
                  autoFocus
                  value={busca}
                  placeholder={window.t('Buscar entre tus proyectos…', 'Search your projects…')}
                  onChange={(e)=>setBusca(e.target.value)}
                />
              </div>
            )}
            <div className="ms-carpeta-lista">
              {lista.length === 0 && (
                <div className="ms-carpeta-op" style={{opacity:0.6, cursor:'default'}}>
                  <span className="material-symbols-rounded">search_off</span>
                  <span>{window.t('Nada con ese nombre', 'Nothing by that name')}</span>
                </div>
              )}
              {lista.map(p => {
                const marcado = elegidos.indexOf(p.id) !== -1;
                const suya = window.carpetaDe(p);
                return (
                  <button key={p.id} className={`ms-carpeta-op ${marcado ? 'active' : ''}`} onClick={()=>alterna(p.id)}>
                    <span className="material-symbols-rounded">{marcado ? 'check_box' : 'check_box_outline_blank'}</span>
                    <span className="ms-anadir-nombre">{window.pickLang(p.name, lang)}</span>
                    {/* If it is already in another one, say so: moving is not copying, and from
                        here you can't see where it comes from. */}
                    {suya && !marcado && (
                      <span className="ms-anadir-donde">
                        <span className="material-symbols-rounded">folder</span>{suya}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </>
        )}

        <div className="modal-actions">
          <button className="btn btn-ghost" onClick={onClose}>{window.t('Cancelar', 'Cancel')}</button>
          <button
            className="btn btn-primary"
            disabled={elegidos.length === 0}
            style={{opacity: elegidos.length ? 1 : 0.5}}
            onClick={()=>{ onAnadir(elegidos); onClose(); }}
          >
            {elegidos.length <= 1
              ? window.t('Añadir', 'Add')
              : window.t('Añadir ' + elegidos.length, 'Add ' + elegidos.length)}
          </button>
        </div>
      </div>
    </div>
  );
}

// Set or change a folder's name.
function NombrarCarpetaModal({ inicial, carpetas, lang, onClose, onGuardar }) {
  const [nombre, setNombre] = useStateHome(inicial || '');
  const limpio = nombre.trim();
  // Two folders with the same name would be the same folder —the name IS the
  // folder—, so the user is warned before saving is allowed.
  const repetido = !!limpio && limpio.toLowerCase() !== String(inicial || '').toLowerCase()
    && carpetas.some(c => c.toLowerCase() === limpio.toLowerCase());
  const guarda = () => { if (limpio && !repetido) { onGuardar(limpio); onClose(); } };
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e)=>e.stopPropagation()}>
        <h2>{inicial ? window.t('Cambiar el nombre', 'Rename folder') : window.t('Carpeta nueva', 'New folder')}</h2>
        <p>{window.t('Las carpetas solo agrupan la pantalla de inicio. No mueven ningún archivo ni cambian dónde se guarda nada.', 'Folders only group the home screen. They move no files and change nothing about where anything is stored.')}</p>
        <div className="field">
          <label>{window.t('Nombre', 'Name')}</label>
          <input
            type="text"
            autoFocus
            value={nombre}
            placeholder={window.t('Trabajo, Personal, Novela…', 'Work, Personal, Novel…')}
            onChange={(e)=>setNombre(e.target.value)}
            onKeyDown={(e)=>{ if (e.key === 'Enter') guarda(); }}
          />
        </div>
        {repetido && (
          <p className="ms-carpeta-aviso">{window.t('Ya hay una carpeta con ese nombre', 'There is already a folder with that name')}</p>
        )}
        <div className="modal-actions">
          <button className="btn btn-ghost" onClick={onClose}>{window.t('Cancelar', 'Cancel')}</button>
          <button className="btn btn-primary" disabled={!limpio || repetido}
            style={{opacity: (limpio && !repetido) ? 1 : 0.5}} onClick={guarda}>
            {window.t('Guardar', 'Save')}
          </button>
        </div>
      </div>
    </div>
  );
}

function NewProjectCard({ label, onClick, lang }) {
  return (
    // `position: relative` as on the real project cards, which have it
    // set. This was the only one without it, and that asymmetry is what left its
    // cover texture loose: without a positioned ancestor, what
    // should have covered 84x60 pixels stretched across the whole projects area.
    <div className="ms-project-card ms-new-project-card" onClick={onClick} style={{ position: 'relative' }}>
      <div className="ms-project-cover ms-new-cover">
        <div className="ms-new-plus">
          <span className="material-symbols-rounded">add</span>
        </div>
      </div>
      <div className="ms-project-body">
        <div className="ms-project-title">{label}</div>
        <div className="ms-project-meta">
          <span>{window.t('Canvas en blanco', 'Blank canvas')}</span>
        </div>
      </div>
    </div>
  );
}

function NewProjectModal({ lang, onClose, onCreate }) {
  const [name, setName]   = useStateHome('');
  const [emoji, setEmoji] = useStateHome(EMOJI_PRESETS[0]);
  const [cover, setCover] = useStateHome(COVER_PRESETS[0]);

  const submit = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const id = `proj-${Date.now()}-${Math.floor(Math.random()*9999)}`;
    onCreate({
      id,
      name: { es: trimmed, en: trimmed },
      emoji, cover,
      updated: { es: 'ahora', en: 'just now' },
      items: 0,
    });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e)=>e.stopPropagation()}>
        <h2>{window.t('Nuevo proyecto', 'New project')}</h2>
        <p>{window.t('Empieza con un canvas en blanco — luego añade tableros, notas, lo que necesites.', 'Start with a blank canvas — then add boards, notes, whatever you need.')}</p>

        <div className="field">
          <label>{window.t('Nombre', 'Name')}</label>
          <input
            autoFocus
            value={name}
            onChange={(e)=>setName(e.target.value)}
            onKeyDown={(e)=>{ if (e.key==='Enter') submit(); }}
            placeholder={window.t('Mi nuevo proyecto…', 'My new project…')}
          />
        </div>

        <CampoIcono emoji={emoji} onCambio={setEmoji} />

        <CampoPortada cover={cover} onCambio={setCover} />

        <div className="modal-actions">
          <button className="btn btn-ghost" onClick={onClose}>{window.t('Cancelar', 'Cancel')}</button>
          <button
            className="btn btn-primary"
            onClick={submit}
            disabled={!name.trim()}
            style={{opacity: name.trim() ? 1 : 0.5}}
          >
            {window.t('Crear proyecto', 'Create project')}
          </button>
        </div>
      </div>
    </div>
  );
}

function RenameProjectModal({ project, lang, onClose, onSave, onTogglePublic, userProfile, canvases, theme }) {
  // Export the whole project as a PDF (src/ExportaProyecto.jsx).
  const [exportando, setExportando] = useStateHome(false);
  const [name, setName]     = useStateHome(window.pickLang(project.name, lang));
  const [emoji, setEmoji]   = useStateHome(project.emoji || EMOJI_PRESETS[0]);
  const [cover, setCover]   = useStateHome(project.cover || COVER_PRESETS[0]);
  // Derived from the real project: setting Online is asynchronous (it uploads to Drive first),
  // so local state here went out of sync and showed "Offline" for online projects
  const isPublic = !!project.isPublic;

  const submit = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    onSave(project.id, trimmed, emoji, cover);
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e)=>e.stopPropagation()} style={{ maxWidth: '440px' }}>
        <h2>{window.t('Editar proyecto', 'Edit project')}</h2>
        <p>{window.t('Cambia el nombre, ícono, portada y disponibilidad en la nube de tu proyecto.', 'Change the name, icon, cover, and cloud availability of your project.')}</p>

        <div className="field">
          <label>{window.t('Nombre', 'Name')}</label>
          <input
            autoFocus
            value={name}
            onChange={(e)=>setName(e.target.value)}
            onKeyDown={(e)=>{ if (e.key==='Enter') submit(); }}
            placeholder={window.t('Nombre del proyecto…', 'Project name…')}
          />
        </div>

        <CampoIcono emoji={emoji} onCambio={setEmoji} />

        <CampoPortada cover={cover} onCambio={setCover} />

        {/* Cloud availability setting */}
        <div className="field" style={{ marginTop: '20px', borderTop: '1px solid var(--line-soft, #E5E1DD)', paddingTop: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', textAlign: 'left', flex: 1, paddingRight: '12px' }}>
              <span style={{ fontSize: '13px', fontWeight: '700', color: 'var(--ink, #1A1A1A)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span className="material-symbols-rounded" style={{ fontSize: '18px', color: isPublic ? 'var(--brand-green, #90B968)' : 'var(--text-soft, #595459)' }}>
                  {isPublic ? 'cloud' : 'cloud_off'}
                </span>
                {window.t('Disponibilidad del Proyecto', 'Project Availability')}
              </span>
              <span style={{ fontSize: '11px', color: 'var(--text-soft, #595459)', lineHeight: '1.4' }}>
                {isPublic 
                  ? window.t('Sincronizado en la nube (Online). Tus colaboradores pueden acceder.', 'Synced in the cloud (Online). Your collaborators can access.')
                  : window.t('Guardado solo localmente (Offline). Privado y seguro.', 'Saved locally only (Offline). Private and secure.')
                }
              </span>
            </div>
            
            <button
              className="btn"
              onClick={() => {
                if (isPublic) {
                  onTogglePublic && onTogglePublic(project.id);
                } else {
                  if (!userProfile) {
                    window.customAlert(window.t(
                      'Debes iniciar sesión con Google primero desde tu perfil (esquina superior derecha) antes de poner un proyecto Online.',
                      'You must sign in with Google first from your profile (top right corner) before putting a project Online.'
                    ));
                    return;
                  }
                  
                  const msg = window.t(
                    '¿Quieres poner este proyecto online? Se subirá a la nube y se vinculará con tu cuenta de Google Drive para imágenes y archivos pesados, consumiendo espacio de tu cuenta de Google.',
                    'Do you want to put this project online? It will be uploaded to the cloud and linked with your Google Drive account for images and large files, consuming space from your Google account.'
                  );
                  window.customConfirm(msg).then((accepted) => {
                    if (accepted) {
                      onTogglePublic && onTogglePublic(project.id);
                    }
                  });
                }
              }}
              style={{
                padding: '6px 12px',
                fontSize: '11.5px',
                fontWeight: '700',
                borderRadius: '6px',
                border: '1.5px solid var(--line)',
                background: isPublic ? 'rgba(144, 185, 104, 0.15)' : 'transparent',
                color: isPublic ? 'var(--brand-green, #6A8546)' : 'var(--ink, #1A1A1A)',
                cursor: 'pointer',
                flexShrink: 0
              }}
            >
              {isPublic ? window.t('Poner Offline', 'Put Offline') : window.t('Poner Online', 'Put Online')}
            </button>
          </div>
        </div>

        {/* Export the project: one PDF page per board. */}
        {window.ModalExportaProyecto && canvases && canvases[project.id] && (
          <button type="button" className="btn btn-ghost exporta-proyecto-abre" style={{ marginTop: '16px', width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }} onClick={() => setExportando(true)}>
            <span className="material-symbols-rounded" style={{ fontSize: '18px' }}>picture_as_pdf</span>
            <span>{window.t('Exportar el proyecto en PDF…', 'Export the project as PDF…')}</span>
          </button>
        )}
        {exportando && (
          <window.ModalExportaProyecto projectId={project.id} canvases={canvases} lang={lang} theme={theme}
            nombreProyecto={window.pickLang(project.name, lang)} onClose={() => setExportando(false)}/>
        )}

        <div className="modal-actions" style={{ marginTop: '20px' }}>
          <button className="btn btn-ghost" onClick={onClose}>{window.t('Cancelar', 'Cancel')}</button>
          <button
            className="btn btn-primary"
            onClick={submit}
            disabled={!name.trim()}
            style={{opacity: name.trim() ? 1 : 0.5}}
          >
            {window.t('Guardar cambios', 'Save changes')}
          </button>
        </div>
      </div>
    </div>
  );
}

window.Home = Home;
window.BrandMark = BrandMark;
