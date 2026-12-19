// =====================================================
// Odinote — root app (Home <-> Canvas, theme, persistence)
// Using standard IndexedDB for unlimited local storage quota
// (essential for large audios and images) and 100% executable-friendly!
// =====================================================

// Firebase Initialization
const firebaseConfig = {
  apiKey: "AIzaSyBe-E7K19JD5OYQpyzS773rjuegR07Y1GU",
  authDomain: "odinote-firebase.firebaseapp.com",
  projectId: "odinote-firebase",
  storageBucket: "odinote-firebase.firebasestorage.app",
  messagingSenderId: "160850813780",
  appId: "1:160850813780:web:8e80553294301232ac5ec1",
  measurementId: "G-YT66TPQGQE"
};

// Colaboración en tiempo real por Firestore DESACTIVADA: la sincronización y las
// invitaciones funcionan 100% por Google Drive, así que no hay base de datos de
// Firebase que configurar ni que pueda generar cobros. Cambiar a true si algún
// día se reactiva (requiere crear la base de datos con reglas de seguridad).
const ENABLE_FIRESTORE_SYNC = false;
let firestoreDB = null;
if (typeof firebase !== 'undefined') {
  if (!firebase.apps.length) {
    firebase.initializeApp(firebaseConfig);
  }
  if (ENABLE_FIRESTORE_SYNC) {
    firestoreDB = firebase.firestore();
  }
}

const { useState: useStateApp, useEffect: useEffectApp } = React;

const STORE_KEY = 'odinote.state.v6';
window.ODINOTE_STORE_KEY = STORE_KEY;

// Clean up old versions in localStorage
try {
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith('odinote.state.') && k !== STORE_KEY) {
      localStorage.removeItem(k);
    }
  }
} catch {}

// Marcador de build: si la consola no muestra esta versión, el navegador está
// sirviendo JS cacheado (subir ?v= en index.html invalida la caché)
window.ODINOTE_BUILD = '1.2.4-266';
console.log('[ODINOTE] Código cargado: ' + window.ODINOTE_BUILD);

// Global shortcuts configuration
window.shortcuts = {
  undo: { key: 'z', ctrl: true, shift: false, alt: false, label: 'Ctrl + Z' },
  redo: { key: 'y', ctrl: true, shift: false, alt: false, label: 'Ctrl + Y' },
  duplicate: { key: 'd', ctrl: true, shift: false, alt: false, label: 'Ctrl + D' },
  selectAll: { key: 'a', ctrl: true, shift: false, alt: false, label: 'Ctrl + A' },
  search: { key: '/', ctrl: false, shift: false, alt: false, label: '/' },
  // Comentar líneas dentro de un bloque de código. El Ctrl+/ de toda la vida
  // exige Shift+7 en un teclado español, así que aquí manda Ctrl+7, que se
  // pulsa de un tirón. Es configurable, y el Ctrl+/ inglés se sigue admitiendo.
  commentCode: { key: '7', ctrl: true, shift: false, alt: false, label: 'Ctrl + 7' },
};

try {
  const savedShortcuts = localStorage.getItem('odinote.custom_shortcuts');
  if (savedShortcuts) {
    window.shortcuts = { ...window.shortcuts, ...JSON.parse(savedShortcuts) };
  }
} catch (e) {}

// IndexedDB Persistence Layer
const DB_NAME = 'OdinoteDB';
const DB_VERSION = 1;
const STORE_NAME = 'state';

function getDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = (e) => resolve(e.target.result);
    request.onerror = (e) => reject(e.target.error);
  });
}

// Campos del MOMENTO que no deben guardarse nunca.
//
// Son avisos de "esto está pasando ahora": que se abra el selector de
// archivos, que este nodo se está arrastrando, que aquel se está editando.
// Si se guardan, al abrir el proyecto la aplicación se cree que siguen
// pasando — y eso es lo que hacía que **cada vez que abrías un proyecto
// saliera el selector de archivos de Windows**: el nodo de archivo guardaba
// `_triggerFilePick: true` y al cargarlo se disparaba otra vez, sin que
// nadie hubiera pedido nada.
//
// La regla es la misma que ya usa la sincronización (App/src/sync.js): todo
// lo que empieza por guion bajo es del momento y no viaja ni se guarda.
function sinCamposDelMomento(estado) {
  if (!estado || !estado.canvases) return estado;
  let huboCambio = false;
  const canvases = {};
  for (const [cid, lienzo] of Object.entries(estado.canvases)) {
    if (!lienzo || !Array.isArray(lienzo.items)) { canvases[cid] = lienzo; continue; }
    const items = lienzo.items.map(item => {
      const sucios = Object.keys(item).filter(k => k.charAt(0) === '_');
      if (!sucios.length) return item;
      huboCambio = true;
      const limpio = {};
      Object.keys(item).forEach(k => { if (k.charAt(0) !== '_') limpio[k] = item[k]; });
      return limpio;
    });
    canvases[cid] = { ...lienzo, items };
  }
  return huboCambio ? { ...estado, canvases } : estado;
}
window.sinCamposDelMomento = sinCamposDelMomento;

function saveStateToDB(state) {
  state = sinCamposDelMomento(state);
  return getDB().then(db => {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(state, 'current');
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }).catch(err => {
    console.error('Failed to save state to IndexedDB:', err);
  });
}

function loadStateFromDB() {
  return getDB().then(db => {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get('current');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }).catch(err => {
    console.error('Failed to load state from IndexedDB:', err);
    return null;
  });
}

// Clean loaded canvases from ghost nodes (like the deleted title-1 node)
function cleanCanvases(canvases) {
  if (!canvases) return canvases;
  // Lo primero, quitar los campos del momento: los proyectos guardados ANTES
  // de este arreglo ya los llevan dentro, y sin esto seguirían sacando el
  // selector de archivos al abrirlos por muy bien que se guarde de ahora en
  // adelante.
  const limpio = sinCamposDelMomento({ canvases }).canvases;
  const next = { ...limpio };
  for (const [cid, canvas] of Object.entries(next)) {
    if (canvas) {
      let changed = false;
      let nextItems = canvas.items || [];
      let nextConnectors = canvas.connectors || [];
      
      const filteredItems = nextItems.filter(item => item.id !== 'title-1');
      if (filteredItems.length !== nextItems.length) {
        nextItems = filteredItems;
        changed = true;
      }
      
      const filteredConnectors = nextConnectors.filter(co => {
        const fromId = co.fromEnd?.itemId || co.from;
        const toId = co.toEnd?.itemId || co.to;
        return fromId !== 'title-1' && toId !== 'title-1';
      });
      if (filteredConnectors.length !== nextConnectors.length) {
        nextConnectors = filteredConnectors;
        changed = true;
      }
      
      if (changed) {
        next[cid] = { ...canvas, items: nextItems, connectors: nextConnectors };
      }
    }
  }
  return next;
}

// Lo prestado no se queda.
//
// Al entrar en la sesión de alguien, su proyecto se copia entero aquí para
// poder verlo — y hasta ahora se quedaba: en el menú para siempre y en el
// disco, con las notas y las imágenes de otra persona. Al abrir Odinote al día
// siguiente seguía ahí, muerto, sin forma de volver a entrar.
//
// Al terminar la sesión se limpia en caliente; esto es la red de seguridad
// para cuando el programa se cierra de golpe en mitad de una. Si vuelves a
// necesitarlo, pides el código otra vez: es de quien lo abrió, no tuyo.
function olvidaPrestados(state) {
  if (!state || !Array.isArray(state.projects)) return state;
  const prestados = state.projects.filter(p => p && p.invitado);
  if (!prestados.length) return state;

  const fuera = new Set();
  const canvases = state.canvases || {};
  const visita = (id) => {
    const c = canvases[id];
    if (!c || fuera.has(id)) return;
    fuera.add(id);
    (c.items || []).forEach(it => { if (it.canvasId) visita(it.canvasId); });
  };
  prestados.forEach(p => visita(p.id));

  const limpios = {};
  Object.keys(canvases).forEach(id => { if (!fuera.has(id)) limpios[id] = canvases[id]; });

  const proyectos = state.projects.filter(p => !(p && p.invitado));
  // Y si se cerró estando dentro del prestado, no se puede volver a abrir ahí.
  const vista = (state.view && fuera.has(state.view.projectId)) ? { name: 'home' } : state.view;
  return { ...state, projects: proyectos, canvases: limpios, view: vista };
}

// Migrate old templates for web version or vault
function migrateTemplates(state) {
  if (!state) return state;

  const currentVersion = 3;

  // Check if we need migration: version mismatch, or has old templates (not starting with 'proj-')
  const hasOldTemplates = state.projects && state.projects.some(p => !p.id.startsWith('proj-'));
  const needsMigration = state.templatesVersion !== currentVersion || hasOldTemplates;

  if (needsMigration) {
    console.log('Migrating templates to version', currentVersion);
    
    // 1. Filter projects
    let nextProjects = state.projects ? [...state.projects] : [];
    // Remove all template projects (anything not starting with proj-)
    nextProjects = nextProjects.filter(p => p.id.startsWith('proj-'));
    state.projects = nextProjects;

    // 2. Filter canvases
    if (state.canvases) {
      const nextCanvases = { ...state.canvases };
      // Delete all template canvases (anything not starting with proj- and not starting with b-)
      for (const cid of Object.keys(nextCanvases)) {
        if (!cid.startsWith('proj-') && !cid.startsWith('b-')) {
          delete nextCanvases[cid];
        }
      }
      state.canvases = nextCanvases;
    }
    state.templatesVersion = currentVersion;
  }
  return state;
}

// ── Cuál de las publicaciones de GitHub le toca al escritorio ──
//
// Antes se cogía la primera de la lista y punto. Eso valía mientras todas las
// publicaciones fueran del programa de Windows; desde que hay una versión para
// Android, en esa misma lista salen publicaciones que no son para este
// programa, y coger la primera rompe las dos direcciones:
//
//   · si la del móvil es la más reciente y su etiqueta no se lee como un número
//     mayor, el escritorio dice "estás al día" y TAPA una versión de Windows
//     que sí era nueva;
//   · y si se leyera como mayor, le ofrecería a alguien de Windows descargar un
//     archivo que su ordenador no puede instalar.
//
// Así que una publicación cuenta para el escritorio si trae algún archivo que
// no sea un APK. Se mira lo que lleva dentro y no cómo se llama la etiqueta,
// porque los nombres de las etiquetas los pone una persona a mano y acabarán
// siendo de diez formas distintas.
function eligePublicacionDeEscritorio(publicaciones) {
  if (!Array.isArray(publicaciones)) return null;
  const paraEscritorio = (r) =>
    Array.isArray(r && r.assets) && r.assets.some(a => a && !/\.apk$/i.test(a.name || ''));
  const estables = publicaciones.filter(r => r && !r.draft && !r.prerelease);
  return estables.find(paraEscritorio) || publicaciones.find(paraEscritorio) || null;
}

// Si el lienzo o el inicio fallan al pintarse, React quita TODO lo de debajo y
// la ventana se queda en blanco, sin un botón para salir (el bot de pruebas lo
// consiguió con un deshacer). Esto deja un aviso con salida. Lo guardado no se
// toca: el guardado va por su lado y ya tiene lo último que se escribió.
class VistaSegura extends React.Component {
  constructor(props) { super(props); this.state = { fallo: null }; }
  static getDerivedStateFromError(e) { return { fallo: e || true }; }
  componentDidCatch(e, info) { console.error('[Odinote] la vista no se pudo pintar:', e, info && info.componentStack); }
  render() {
    if (!this.state.fallo) return this.props.children;
    const boton = { padding: '9px 16px', borderRadius: 10, border: '1.5px solid var(--line, #1E1A1D)', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', fontSize: 14 };
    return (
      <div className="vista-segura" style={{ position: 'fixed', inset: 0, display: 'grid', placeItems: 'center', background: 'var(--bg, #F4F2EE)', color: 'var(--ink, #1E1A1D)', padding: 16 }}>
        <div style={{ maxWidth: 420, textAlign: 'center' }}>
          <div style={{ fontFamily: 'var(--font-display)', fontSize: 22, fontWeight: 800, marginBottom: 8 }}>{window.t('Algo falló al mostrar esto', 'Something went wrong showing this')}</div>
          <div style={{ fontSize: 14, lineHeight: 1.5, opacity: 0.8, marginBottom: 18 }}>{window.t('Tus notas siguen guardadas. Vuelve al inicio o recarga la ventana.', 'Your notes are still saved. Go back home or reload the window.')}</div>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button style={{ ...boton, background: 'var(--paper, #FFFFFF)', color: 'inherit' }} onClick={() => { this.setState({ fallo: null }); if (this.props.onHome) this.props.onHome(); }}>{window.t('Volver al inicio', 'Back to home')}</button>
            <button style={{ ...boton, background: 'var(--ink-3, #8E8A8E)', color: '#FFFFFF' }} onClick={() => location.reload()}>{window.t('Recargar', 'Reload')}</button>
          </div>
        </div>
      </div>
    );
  }
}

function App() {
  const [loading, setLoading]   = useStateApp(true);

  // ── El enlace para ver (src/vista.js) ──
  // Quien llega con #ver=… no entra en su Oddinote: ve el proyecto de otra
  // persona, en solo lectura, en un lienzo aparte que no se mezcla con lo suyo
  // ni se guarda en ningún sitio. Se sigue en vivo: si el dueño cambia algo,
  // aquí se ve al rato sin recargar.
  // { id, estado: 'cargando' | 'lista' | 'no-existe' | 'sin-conexion', datos }
  const [vista, setVista] = useStateApp(() => {
    const id = window.OdiVista && window.OdiVista.leeEnlace(location.href);
    return id ? { id, estado: 'cargando' } : null;
  });
  useEffectApp(() => {
    // Un enlace pegado en la barra con la app ya abierta solo cambia el #.
    const alCambiar = () => {
      const id = window.OdiVista && window.OdiVista.leeEnlace(location.href);
      setVista(v => (id ? (v && v.id === id ? v : { id, estado: 'cargando' }) : null));
    };
    window.addEventListener('hashchange', alCambiar);
    return () => window.removeEventListener('hashchange', alCambiar);
  }, []);
  const vistaId = vista && vista.id;
  useEffectApp(() => {
    if (!vistaId || !window.OdiVista) return;
    const deja = window.OdiVista.escucha(vistaId, (doc) => {
      const datos = window.OdiVista.paraPintar(doc);
      setVista(v => (v && v.id === vistaId ? (datos ? { id: vistaId, estado: 'lista', datos } : { id: vistaId, estado: 'no-existe' }) : v));
    }, (motivo) => {
      // Si ya se estaba viendo y se corta la conexión, se sigue viendo lo que
      // había: solo se avisa si no llegó nunca nada.
      setVista(v => (v && v.id === vistaId && v.estado !== 'lista' ? { id: vistaId, estado: motivo } : (v && v.id === vistaId && motivo === 'no-existe' ? { id: vistaId, estado: 'no-existe' } : v)));
    });
    return () => { try { deja && deja(); } catch (e) {} };
  }, [vistaId]);
  const salDeLaVista = () => {
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
    setVista(null);
  };
  useEffectApp(() => {
    if (!vista || vista.estado !== 'lista') return;
    const n = vista.datos.proyecto.name;
    const nombre = n && typeof n === 'object' ? (window.pickLang ? window.pickLang(n, window.currentLang) : (n.es || n.en)) : n;
    const antes = document.title;
    document.title = (nombre ? nombre + ' · ' : '') + 'Oddinote';
    return () => { document.title = antes; };
  }, [vista && vista.estado, vista && vista.datos]);

  const [view, setView]         = useStateApp({ kind: 'home' });
  // La primera vez, sin nada guardado: el idioma del sistema si es uno de los
  // once (antes siempre inglés, también en un teléfono en español). Lo guardado
  // lo pone después la carga de los datos (migrated.lang).
  const [lang, setLang]         = useStateApp(() => {
    try {
      const nav = String((navigator.languages && navigator.languages[0]) || navigator.language || '').toLowerCase().slice(0, 2);
      return ['es', 'en', 'fr', 'de', 'it', 'pt', 'zh', 'ja', 'ko', 'ar', 'ru'].includes(nav) ? nav : 'en';
    } catch (e) { return 'en'; }
  });
  const [theme, setTheme]       = useStateApp('light');
  const [projects, setProjects] = useStateApp(window.SAMPLE_PROJECTS);
  const [canvases, setCanvases] = useStateApp(JSON.parse(JSON.stringify(window.INITIAL_CANVASES)));
  const [vaultPath, setVaultPath] = useStateApp(null);
  const [updateAvailable, setUpdateAvailable] = useStateApp(false);
  const [checkingUpdates, setCheckingUpdates] = useStateApp(false);
  // Modal de actualización: { state:'available'|'uptodate'|'downloading'|'error', version, notes, assetUrl, assetName, progress }
  const [updateModal, setUpdateModal] = useStateApp(null);
  const [updateProgress, setUpdateProgress] = useStateApp(0);
  const [contextMenu, setContextMenu] = useStateApp(null);
  const [settingsOpen, setSettingsOpen] = useStateApp(false);
  // Dónde va la barra de nodos (Ajustes → Barra de nodos). Se guarda en este
  // equipo, no en los proyectos: es cosa de la pantalla de cada uno. La
  // aplica ya index.html antes de pintar; aquí solo se cambia.
  const [barraNodos, setBarraNodosEstado] = useStateApp(() => {
    try { const v = localStorage.getItem('odinote.barra_nodos'); return ['left', 'right', 'bottom'].includes(v) ? v : 'top'; } catch (e) { return 'top'; }
  });
  const ponBarraNodos = (sitio) => {
    setBarraNodosEstado(sitio);
    try { localStorage.setItem('odinote.barra_nodos', sitio); } catch (e) {}
    if (sitio === 'top') document.documentElement.removeAttribute('data-barra');
    else document.documentElement.setAttribute('data-barra', sitio);
    window.playAudioTone && window.playAudioTone('click');
  };
  // La escala de toda la aplicación (Ajustes → Tamaño de la interfaz). Aquí
  // para que la ventana de Ajustes se pinte compensada desde el primer cuadro.
  const [escalaUI, setEscalaUI] = useStateApp(1);
  const [arrastrandoEscala, setArrastrandoEscala] = useStateApp(false);
  React.useEffect(() => {
    const v = window.electronAPI && window.electronAPI.ventana;
    if (v && v.leeEscala) v.leeEscala().then(f => { if (f) setEscalaUI(f); }).catch(() => {});
  }, []);
  const [showTouchDiag, setShowTouchDiag] = useStateApp(false);
  // Explicación del atajo señalado. Va en un elemento aparte con posición fija
  // porque la lista de atajos está dentro de un contenedor con scroll, y ahí
  // un globo colgado de la fila lo recortaba el propio contenedor: se veía el
  // cursor de ayuda pero nunca el texto.
  const [shortcutTip, setShortcutTip] = useStateApp(null);
  const showTip = (e, texto) => {
    if (!texto) return;
    const r = e.currentTarget.getBoundingClientRect();
    setShortcutTip({ texto, top: r.bottom + 8, left: r.left, width: r.width });
  };
  // Buscador global. jumpTarget lleva al lienzo el destino elegido: la cadena
  // de tableros por la que bajar y el nodo que hay que resaltar al llegar.
  const [searchOpen, setSearchOpen] = useStateApp(false);
  const [searchMode, setSearchMode] = useStateApp('goto'); // 'goto' | 'link'
  const [jumpTarget, setJumpTarget] = useStateApp(null);
  const [graphOpen, setGraphOpen] = useStateApp(false);
  const [dictWords, setDictWords] = useStateApp([]);
  const [userProfile, setUserProfile] = useStateApp(() => {
    const savedProfile = localStorage.getItem('odinote.google_profile');
    return savedProfile ? JSON.parse(savedProfile) : null;
  });
  // Si esta cuenta ha invitado a un café. Arranca con lo que se supo la última
  // vez (ver `patrocinio.js`) para que la corona salga ya pintada en el primer
  // fotograma: consultarlo desde cero en cada arranque la haría aparecer medio
  // segundo tarde, y ese parpadeo se ve mas que la corona.
  const [esPatrocinador, setEsPatrocinador] = useStateApp(() => {
    try { return !!(window.Patrocinio && window.Patrocinio.activo()); } catch (err) { return false; }
  });
  const [coronaOpen, setCoronaOpen] = useStateApp(false);
  const [userModalOpen, setUserModalOpen] = useStateApp(false);
  const [loginError, setLoginError] = useStateApp(null);
  const [waitingForWebLogin, setWaitingForWebLogin] = useStateApp(false);
  const [localGuestOpen, setLocalGuestOpen] = useStateApp(false);
  // Al abrir otra vez la ventana de la cuenta, el error del intento anterior
  // ya no pinta nada: se veía como si acabara de fallar.
  useEffectApp(() => { if (userModalOpen && !waitingForWebLogin) setLoginError(null); }, [userModalOpen]);
  const [localGuestName, setLocalGuestName] = useStateApp('');
  const [localGuestAvatar, setLocalGuestAvatar] = useStateApp('🦊');
  const [customDialog, setCustomDialog] = useStateApp(null);
  
  const [toast, setToast] = useStateApp(null);
  const [isSyncingDrive, setIsSyncingDrive] = useStateApp(false);
  const lastGoogleDriveSyncTimeRef = React.useRef(0);
  // El último fallo de una subida a Drive ({ paso, status, reason }): la subida
  // devuelve null, y con esto el aviso puede decir por qué (OdiDriveFallos).
  const falloDriveRef = React.useRef(null);
  // true mientras el último cambio de canvases vino de una importación de Drive
  // (para no marcarlo como edición local y evitar guerras de re-subida)
  const driveImportRef = React.useRef(false);
  const lastSeenCanvasesRef = React.useRef(null);

  // Marcas de tiempo por proyecto para decidir la dirección de la sincronización:
  // drive_synced_at = versión de Drive que ya tenemos · local_edited_at = última edición local
  const getDriveSyncedAt = (pid) => parseInt(localStorage.getItem(`odinote.drive_synced_at_${pid}`) || '0', 10);
  const setDriveSyncedAtLS = (pid, ts) => localStorage.setItem(`odinote.drive_synced_at_${pid}`, String(ts));
  const getLocalEditedAt = (pid) => parseInt(localStorage.getItem(`odinote.local_edited_at_${pid}`) || '0', 10);
  const markLocalEditedAt = (pid) => localStorage.setItem(`odinote.local_edited_at_${pid}`, String(Date.now()));

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    window.playAudioTone && window.playAudioTone('click');
  };
  window.showToast = showToast;

  // ── Los avisos del calendario ──
  // Cada medio minuto se mira si algún evento de algún calendario tiene un aviso
  // que toca, en los lienzos de todos los proyectos (no solo el que está
  // abierto: un aviso que solo sonara con su calendario a la vista no avisaría
  // de nada). Suena, sale el aviso de la aplicación y, si el sistema deja, el
  // del sistema. Lo ya avisado se apunta en este equipo para no repetirlo al
  // volver a mirar, y se olvida a los tres días. Un aviso que se pasó con la
  // aplicación cerrada salta al abrirla si fue hace menos de cinco minutos; los
  // más viejos ya no sirven de nada.
  const lienzosParaAvisosRef = React.useRef(canvases);
  lienzosParaAvisosRef.current = canvases;
  useEffectApp(() => {
    if (!window.CalLogica) return;
    const LLAVE = 'odinote.avisos_dados';
    const mira = () => {
      let dados = {};
      try { dados = JSON.parse(localStorage.getItem(LLAVE) || '{}') || {}; } catch (e) {}
      const ahora = new Date();
      let cambio = false;
      for (const a of window.CalLogica.avisosPendientes(lienzosParaAvisosRef.current, ahora, 5 * 60000)) {
        if (dados[a.id]) continue;
        dados[a.id] = ahora.getTime();
        cambio = true;
        // Con un título { es, en } salía «⏰ [object Object]»: ver textoEvento.
        const titulo = window.CalLogica.textoEvento(a.ev, window.currentLang) || window.t('Evento', 'Event');
        const cuando = window.CalLogica.esDeDiaEntero(a.ev)
          ? window.t('Hoy', 'Today')
          : a.empieza.getHours() + ':' + String(a.empieza.getMinutes()).padStart(2, '0');
        setToast({ message: '⏰ ' + titulo + ' · ' + cuando + (a.ev.lugar ? ' · ' + a.ev.lugar : ''), type: 'success' });
        window.playAudioTone && window.playAudioTone('board_open');
        try {
          if (window.Notification && Notification.permission === 'granted') {
            new Notification(titulo, { body: cuando + (a.ev.lugar ? ' · ' + a.ev.lugar : ''), icon: 'Icon/Icon.png' });
          }
        } catch (e) {}
      }
      const tope = ahora.getTime() - 3 * 86400000;
      for (const k of Object.keys(dados)) if (dados[k] < tope) { delete dados[k]; cambio = true; }
      if (cambio) { try { localStorage.setItem(LLAVE, JSON.stringify(dados)); } catch (e) {} }
    };
    mira();
    const t = setInterval(mira, 30000);
    return () => clearInterval(t);
  }, []);

  // La corona cuelga de la cuenta: sin sesión de Google no hay a quién darle
  // los cosméticos, ni forma de comprobar una donación. Así que sin sesión el
  // botón no lleva a la ventana de la corona —donde solo se podría mirar— sino
  // a la de entrar, que es el paso que de verdad falta.
  const abreLaCorona = () => {
    if (!userProfile) { setUserModalOpen(true); return; }
    setCoronaOpen(true);
  };

  // ── La corona de quien ha invitado a un café ──
  //
  // Se espera a `onAuthStateChanged` en vez de consultar directamente porque
  // al arrancar la sesión de Firebase tarda un instante en restaurarse, y una
  // consulta lanzada antes de eso va sin correo y vuelve con un "no" que
  // apagaría la corona de alguien que sí ha pagado.
  useEffectApp(() => {
    if (!window.Patrocinio) return;

    if (!userProfile) {
      // Al cerrar sesión la corona se va con la cuenta, no se queda en el
      // equipo: si no, el siguiente que entrase en este ordenador la heredaría.
      setEsPatrocinador(false);
      window.Patrocinio.olvida();
      return;
    }

    if (typeof firebase === 'undefined' || !firebase.auth) return;

    let vivo = true;
    const suelta = firebase.auth().onAuthStateChanged(() => {
      window.Patrocinio.comprueba().then((si) => {
        if (!vivo) return;
        setEsPatrocinador(si);
        if (si && window.Patrocinio.esNuevo()) {
          window.Patrocinio.marcaAvisado();
          showToast(window.t(
            '👑 Gracias por el café. Tus cosméticos de patrocinador ya están activos.',
            '👑 Thanks for the coffee. Your supporter cosmetics are now active.'
          ));
        }
      });
    });

    return () => { vivo = false; suelta(); };
  }, [userProfile && userProfile.email]);

  // El cursor dorado se aplica desde la hoja de estilos colgando de este
  // atributo, para no tener que repetir la regla en cada componente.
  useEffectApp(() => {
    try { document.body.dataset.patrocinador = esPatrocinador ? '1' : '0'; } catch (err) {}
  }, [esPatrocinador]);

  // Y encima de ese dorado, el cursor que cada quien se haya montado en la
  // ventana de la corona. Se aplica al arrancar y cada vez que cambia si es
  // patrocinador; si deja de serlo se quita, sin borrar lo que tenia guardado
  // — si vuelve a apoyar, se encuentra su cursor donde lo dejo.
  useEffectApp(() => {
    if (!window.CursorOdinote) return;
    window.CursorOdinote.aplica(esPatrocinador ? window.CursorOdinote.lee() : null);
  }, [esPatrocinador]);

  React.useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => setToast(null), 3500);
      return () => clearTimeout(timer);
    }
  }, [toast]);

  // Definicion de metodos globales de Dialog para evitar alerts sincronos molestos en Electron
  React.useEffect(() => {
    window.customAlert = (msg) => {
      return new Promise((resolve) => {
        setCustomDialog({
          type: 'alert',
          message: String(msg),
          onAccept: () => {
            setCustomDialog(null);
            resolve(true);
          }
        });
      });
    };

    // Sobreescribir el alert nativo por defecto para evitar bloqueos
    window.alert = window.customAlert;

    window.customConfirm = (msg) => {
      return new Promise((resolve) => {
        setCustomDialog({
          type: 'confirm',
          message: msg,
          onAccept: () => {
            setCustomDialog(null);
            resolve(true);
          },
          onCancel: () => {
            setCustomDialog(null);
            resolve(false);
          }
        });
      });
    };

    // Escucha del inicio de sesion con Google completado en la ventana nativa
    if (window.electronAPI && window.electronAPI.onGoogleSigninCompleted) {
      const unsubscribe = window.electronAPI.onGoogleSigninCompleted((profile) => {
        if (window._odiEsperaLogin) { clearTimeout(window._odiEsperaLogin); window._odiEsperaLogin = null; }
        // Identificarse también ante Firebase, no solo ante Drive.
        //
        // El escritorio tiene su propio flujo de Google y terminaba con un
        // permiso para Drive y nada más: ante Firebase seguía siendo un
        // desconocido —una sesión anónima, sin correo—. Con el carnet firmado
        // que ahora pide main.js se cierra ese hueco, que es lo que permite a
        // las reglas del servidor comprobar si a esta persona la invitaron al
        // proyecto. La web ya lo tenía por entrar con Firebase directamente.
        identificaEnFirebase(profile.idToken);
        // El carnet no se guarda en el disco: caduca en una hora y no hace
        // falta para nada más.
        const { idToken, ...paraGuardar } = profile;
        setUserProfile(paraGuardar);
        localStorage.setItem('odinote.google_profile', JSON.stringify(paraGuardar));
        setWaitingForWebLogin(false);
        setUserModalOpen(false);
        showToast(window.t('¡Sesión iniciada con éxito mediante Google!', 'Successfully signed in with Google!'));
        avisaSiFaltaDrive(paraGuardar.accessToken);
      });
      return unsubscribe;
    }
  }, []);

  // Cambiar la sesión anónima de Firebase por la de verdad, usando el carnet
  // firmado que devuelve Google. Si algo falla no se rompe nada: Drive y las
  // sesiones en vivo por código siguen igual, y lo único que se queda fuera es
  // el modo instantáneo, que necesita saber quién eres para dejarte escribir.
  const identificaEnFirebase = async (idToken) => {
    if (!idToken || typeof firebase === 'undefined' || !firebase.auth) return false;
    try {
      const credencial = firebase.auth.GoogleAuthProvider.credential(idToken);
      await firebase.auth().signInWithCredential(credencial);
      // Queda escrito en el registro: sin esto, cuando falla la corona o el
      // modo instantáneo no hay forma de saber si el problema fue aquí.
      console.log('[FIREBASE] identificado como', (firebase.auth().currentUser || {}).email || '(sin correo)');
      return true;
    } catch (err) {
      console.warn('[FIREBASE] no se pudo identificar con el carnet de Google:', err && err.message);
      return false;
    }
  };

  // Comprueba que el token de Drive siga vivo (expira ~1 hora después del login).
  // Devuelve { ok, status, reason } para distinguir token caducado (401) de
  // API de Drive deshabilitada en Google Cloud (403) — causas y remedios distintos.
  const validateDriveToken = async (accessToken) => {
    try {
      const res = await fetch('https://www.googleapis.com/drive/v3/about?fields=user', {
        headers: { 'Authorization': `Bearer ${accessToken}` }
      });
      if (res.ok) return { ok: true };
      let reason = '';
      try {
        const data = await res.json();
        reason = (data.error && data.error.message) || '';
      } catch (e) {}
      return { ok: false, status: res.status, reason };
    } catch (err) {
      return { ok: false, status: 0, reason: 'network' };
    }
  };

  // Aviso (máx. 1 vez por minuto) de que Drive está bloqueado por configuración,
  // no por el token: reiniciar sesión aquí NO arregla nada, así que no la tocamos
  const notifyDriveBlocked = (check) => {
    const now = Date.now();
    if (now - (window._odiLastDriveBlockToast || 0) < 60000) return;
    window._odiLastDriveBlockToast = now;
    const reason = (check && check.reason) || '';
    const apiDisabled = reason.includes('disabled') || reason.includes('has not been used');
    if (window.OdiDriveFallos && window.OdiDriveFallos.esFaltaDePermiso(check)) {
      // El caso de quien entra por primera vez: ver window.OdiDriveFallos.
      showToast(window.OdiDriveFallos.explica(check), 'error');
    } else if (apiDisabled) {
      showToast(window.t(
        'La API de Google Drive está desactivada en tu proyecto de Google Cloud (odinote-firebase). Actívala en la consola de Google Cloud y vuelve a intentarlo.',
        'The Google Drive API is disabled in your Google Cloud project (odinote-firebase). Enable it in the Google Cloud console and try again.'
      ), 'error');
    } else if (check && check.status === 0) {
      showToast(window.t('Sin conexión con Google Drive. Se trabajará offline.', 'No connection to Google Drive. Working offline.'), 'error');
    } else {
      showToast(window.t(
        `Google Drive rechazó la conexión (error ${check ? check.status : '?'}). Revisa la configuración de tu proyecto de Google Cloud.`,
        `Google Drive refused the connection (error ${check ? check.status : '?'}). Check your Google Cloud project configuration.`
      ), 'error');
    }
  };

  // "Este proyecto está publicado en Drive" y "puedo hablar con Drive ahora
  // mismo" son dos cosas distintas, y antes se guardaban en la misma variable:
  // cuando el token caducaba (le pasa a la hora) se ponía isPublic:false a todo,
  // y eso se guardaba en disco. Al renovar la sesión no se recuperaba, porque la
  // importación se salta los proyectos sin cambios remotos — así que un proyecto
  // publicado hace semanas se quedaba marcado "Offline" para siempre aunque
  // siguiera perfectamente sincronizado en Drive.
  //
  // Ahora isPublic solo lo cambia el usuario al publicar o retirar un proyecto,
  // y que Drive esté alcanzable es este estado aparte, que no se persiste.
  const [driveReachable, setDriveReachable] = useStateApp(true);

  // Nada más entrar con Google: ¿dio permiso para Drive? Google pide la cuenta
  // y Drive a la vez, y Drive es una casilla que hay que MARCAR; quien no la
  // marca entra igual y todo lo de Drive le falla después sin explicación (le
  // pasó a un compañero del mantenedor en la web). Se pregunta a Drive y, si
  // dice que no hay permiso, se avisa ya. Ver window.OdiDriveFallos.
  const avisaSiFaltaDrive = (accessToken) => {
    const F = window.OdiDriveFallos;
    if (!F || !accessToken) return;
    F.compruebaDrive(accessToken).then((fallo) => {
      if (fallo && F.esFaltaDePermiso(fallo)) {
        console.warn('[DRIVE] Sesión sin permiso de Drive:', JSON.stringify(fallo));
        showToast(F.avisoSinPermiso(), 'error');
      }
    });
  };

  // Flujo de autenticación con Google, compartido entre el primer login y la
  // renovación del token de Drive (que caduca ~1 hora). En la renovación no se
  // fuerza el selector de cuenta, así el popup se resuelve casi solo.
  // Cada intento de entrar desde el teléfono lleva su número: si se cancela o
  // se empieza otro, lo que conteste el teléfono para el viejo se tira. Antes,
  // pulsar «Cancelar» solo cambiaba la pantalla, y si luego llegaba la sesión
  // se iniciaba igual.
  const intentoMovilRef = React.useRef(0);

  const startGoogleAuthFlow = (isRenewal) => {
    setLoginError(null);
    if (window.electronAPI && window.electronAPI.startGoogleLogin) {
      setWaitingForWebLogin(true);
      // Si Google falla en SU página (sin volver aquí), nadie nos avisa nunca y
      // la ventana se quedaba en "esperando" hasta que la cerraras. A los dos
      // minutos se corta y se dice qué mirar, en vez de dejarte colgado.
      if (window._odiEsperaLogin) clearTimeout(window._odiEsperaLogin);
      window._odiEsperaLogin = setTimeout(() => {
        setWaitingForWebLogin(false);
        setLoginError(window.t(
          'Google no respondió. Si en el navegador viste "Se ha producido un error", el problema está en la configuración del proyecto de Google Cloud, no en Oddinote: revisa la pantalla de consentimiento de OAuth. Prueba también en una ventana de incógnito.',
          'Google never answered. If the browser showed "Something went wrong", the problem is in the Google Cloud project setup, not in Oddinote: check the OAuth consent screen. Try an incognito window too.'
        ));
      }, 120000);
      window.electronAPI.startGoogleLogin()
        .catch((err) => {
          console.error('IPC startGoogleLogin error:', err);
          setWaitingForWebLogin(false);
          setLoginError(window.t(
            'No se pudo iniciar el flujo de Google. Asegúrate de estar en la aplicación de escritorio.',
            'Could not start Google flow. Please make sure you are in the desktop application.'
          ));
        });
    } else if (window.ODINOTE_PLATFORM === 'android') {
      // ── Entrar con Google desde el APK ──
      //
      // Google BLOQUEA su ventana de inicio de sesión dentro del navegador
      // incrustado de una app (comprobado en el teléfono: Firebase contestaba
      // auth/internal-error). Así que lo hace el teléfono por su cuenta, en su
      // navegador y con el mismo flujo que el escritorio: src/google-movil.js.
      const movil = window.odiGoogleMovil;
      if (!movil || !movil.disponible()) {
        setLoginError(window.t(
          // Solo pasa con un APK antiguo, sin el plugin. Las sesiones en vivo no
          // piden cuenta: decir lo contrario aquí contradecía al resto de ventanas.
          'Esta versión de la aplicación del móvil no trae el inicio de sesión con Google: instala la última. Todo lo demás sí va, tus notas se guardan en el teléfono y las sesiones en vivo funcionan sin cuenta, con su código.',
          'This version of the phone app cannot sign in with Google: install the latest one. Everything else works, your notes are saved on the phone, and live sessions work without an account, with their code.'
        ));
        return;
      }
      setWaitingForWebLogin(true);
      const intento = ++intentoMovilRef.current;
      movil.entrar()
        .then(async (r) => {
          if (intento !== intentoMovilRef.current) return;
          identificaEnFirebase(r.idToken);
          // El nombre y la foto, como hace main.js en el escritorio.
          let perfil = {};
          try {
            const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: 'Bearer ' + r.accessToken } });
            if (res.ok) perfil = await res.json();
          } catch (e) {}
          const userProfileData = {
            name: perfil.name || 'Google User',
            email: perfil.email || null,
            picture: perfil.picture || (perfil.name ? perfil.name.charAt(0) : 'G'),
            accessToken: r.accessToken,
          };
          setUserProfile(userProfileData);
          localStorage.setItem('odinote.google_profile', JSON.stringify(userProfileData));
          setWaitingForWebLogin(false);
          setUserModalOpen(false);
          showToast(isRenewal
            ? window.t('Acceso a Google Drive renovado.', 'Google Drive access renewed.')
            : window.t('¡Sesión iniciada con éxito mediante Google!', 'Successfully signed in with Google!'));
          avisaSiFaltaDrive(r.accessToken);
        })
        .catch((err) => {
          if (intento !== intentoMovilRef.current) return;
          setWaitingForWebLogin(false);
          const codigo = (err && err.code) || '';
          console.warn('[GOOGLE] el teléfono no pudo entrar:', codigo, err && err.message);
          const textos = {
            cancelado: window.t('Se cerró el inicio de sesión antes de terminar.', 'Sign-in was closed before it finished.'),
            tiempo: window.t('Google no volvió a tiempo. Vuelve a intentarlo.', 'Google did not come back in time. Try again.'),
            'sin-credenciales': window.t('Este APK se compiló sin las credenciales de Google, así que no puede entrar.', 'This APK was built without the Google credentials, so it cannot sign in.'),
            red: window.t('Sin conexión con Google. Si tienes internet, quita el ahorro de batería o de datos para Oddinote y vuelve a intentarlo.', 'No connection to Google. If you are online, turn off battery or data saving for Oddinote and try again.'),
            escucha: window.t('El teléfono no dejó a Oddinote esperar la vuelta de Google. Vuelve a intentarlo; si se repite, reinicia el teléfono.', 'The phone did not let Oddinote wait for Google to come back. Try again; if it keeps happening, restart the phone.'),
            navegador: window.t('No se pudo abrir el navegador del teléfono.', 'Could not open the phone browser.'),
          };
          // El detalle técnico va detrás, entre paréntesis: con «Sin conexión
          // con Google» a secas no había forma de saber qué falló en un
          // teléfono que no está aquí (sin DNS, internet cortado a la app,
          // un certificado…), y con él basta una captura.
          const detalle = (codigo === 'red' || codigo === 'escucha') && err && typeof err.message === 'string' && err.message
            ? ' (' + err.message + ')' : '';
          setLoginError((textos[codigo] ? textos[codigo] + detalle : null)
            || (/^google:access_denied/.test(codigo) ? window.t('No diste permiso en Google.', 'You did not grant permission in Google.') : null)
            // Un rechazo sin mensaje salía como «[object Object]».
            || (err && typeof err.message === 'string' && err.message)
            || window.t('No se pudo entrar con Google.', 'Could not sign in with Google.'));
        });
    } else {
      const provider = new firebase.auth.GoogleAuthProvider();
      if (!isRenewal) provider.setCustomParameters({ prompt: 'select_account' });
      provider.addScope('https://www.googleapis.com/auth/drive.file');
      firebase.auth().signInWithPopup(provider)
        .then((result) => {
          const user = result.user;
          const credential = result.credential;
          const userProfileData = {
            name: user.displayName || 'Google User',
            email: user.email,
            picture: user.photoURL || (user.displayName ? user.displayName.charAt(0) : 'G'),
            accessToken: credential ? credential.accessToken : null
          };
          setUserProfile(userProfileData);
          localStorage.setItem('odinote.google_profile', JSON.stringify(userProfileData));
          setUserModalOpen(false);
          showToast(isRenewal
            ? window.t('Acceso a Google Drive renovado.', 'Google Drive access renewed.')
            : window.t('¡Sesión iniciada con éxito mediante Google!', 'Successfully signed in with Google!'));
          avisaSiFaltaDrive(userProfileData.accessToken);
        })
        .catch((err) => {
          console.error('Auth web error:', err);
          // Firebase habla en inglés y en jerga. El caso que más se ve —abrir
          // Odinote por la dirección de red de otro equipo, para probar desde
          // el celular— soltaba un párrafo sobre "OAuth operations" y
          // "authorized domains" que asusta y no dice lo único que importa:
          // que las sesiones en vivo NO dependen de esto.
          const traducciones = {
            'auth/unauthorized-domain': window.t(
              'Iniciar sesión con Google no funciona desde esta dirección (' + location.hostname + '), porque Google solo lo permite desde los dominios oficiales. Las sesiones en vivo NO usan esto: puedes unirte con un código sin cuenta. Google solo hace falta para Google Drive.',
              'Signing in with Google does not work from this address (' + location.hostname + '), because Google only allows it from the official domains. Live sessions do NOT use it: you can join with a code and no account. Google is only needed for Google Drive.'
            ),
            'auth/popup-blocked': window.t(
              'El navegador bloqueó la ventana de Google. Permite las ventanas emergentes para este sitio y vuelve a intentarlo.',
              'The browser blocked the Google window. Allow pop-ups for this site and try again.'
            ),
            'auth/popup-closed-by-user': window.t(
              'Se cerró la ventana de Google antes de terminar.',
              'The Google window was closed before finishing.'
            ),
            'auth/network-request-failed': window.t(
              'Sin conexión con Google. Revisa tu internet.',
              'No connection to Google. Check your internet.'
            ),
          };
          setLoginError(traducciones[err.code] || err.message);
        });
    }
  };

  // ── Renovar el acceso a Drive sin molestar ──
  //
  // En el escritorio hay guardado en el propio equipo un token de refresco, así
  // que cuando el permiso de una hora caduca se pide otro y no se entera nadie.
  // Solo si eso falla —porque el usuario revocó el acceso, o porque nunca llegó
  // a guardarse— se le pide que vuelva a conectarse.
  // Quien guarda el token de refresco: el escritorio (main.js, por
  // window.electronAPI) o el teléfono (src/google-movil.js). Los dos tienen
  // la misma forma, así que lo de abajo no distingue.
  const apiGoogle = () => {
    const e = window.electronAPI;
    if (e && e.googleRefreshAccess) return e;
    return window.odiGoogleMovil || null;
  };

  const renuevaAccesoDrive = async () => {
    const api = apiGoogle();
    if (!api || !api.googleRefreshAccess) return null;
    try {
      const r = await api.googleRefreshAccess();
      if (!r || !r.ok || !r.accessToken) return null;
      // El refresco trae tambien un carnet firmado. Se aprovecha: el
      // escritorio solo se identificaba ante Firebase al iniciar sesion, y
      // ese carnet caduca en una hora y no se guarda en disco.
      if (r.idToken) identificaEnFirebase(r.idToken);
      setUserProfile(prev => {
        const next = { ...(prev || {}), accessToken: r.accessToken };
        localStorage.setItem('odinote.google_profile', JSON.stringify(next));
        return next;
      });
      return r.accessToken;
    } catch (e) {
      return null;
    }
  };

  // ── Recuperar la sesión de Firebase al arrancar (escritorio y teléfono) ──
  //
  // Este era el agujero: el perfil de Google se guarda en el disco, así que
  // al reabrir la aplicación parecía que seguías dentro. Ante Firebase no.
  // Allí no había nadie —o peor, una sesión anónima de haberte unido alguna
  // vez a una sala—, y todo lo que necesita saber quién eres se caía sin
  // decir por qué: la corona, la reclamación, el modo instantáneo.
  //
  // Se espera un poco antes de mirar porque Firebase restaura su propia
  // sesión al arrancar y tarda un instante; preguntar antes daría un falso
  // negativo y pediría un carnet que no hacía falta.
  useEffectApp(() => {
    if (!userProfile) return;
    const api = apiGoogle();
    if (!api || !api.googleRefreshAccess) return;

    let vivo = true;
    const espera = setTimeout(async () => {
      try {
        if (typeof firebase === 'undefined' || !firebase.auth) return;
        const actual = firebase.auth().currentUser;
        if (actual && !actual.isAnonymous) return;   // ya identificado
        console.log('[FIREBASE] al arrancar no hay sesión de Google; pidiendo carnet nuevo…');
        const r = await api.googleRefreshAccess();
        if (!vivo) return;
        if (!r || !r.ok) {
          console.warn('[FIREBASE] el refresco falló:', (r && r.reason) || 'sin respuesta');
          return;
        }
        if (!r.idToken) {
          // Google solo devuelve carnet en el refresco si el permiso guardado
          // se pidió con `openid`. Uno anterior a ese cambio no lo trae.
          console.warn('[FIREBASE] el refresco no trajo carnet: hay que volver a iniciar sesión una vez.');
          return;
        }
        await identificaEnFirebase(r.idToken);
      } catch (e) {}
    }, 2500);

    return () => { vivo = false; clearTimeout(espera); };
  }, [userProfile && userProfile.email]);

  // El token murió: primero se intenta renovar solo; si no se puede, se limpia
  // del perfil sin interrumpir con ventanas. El botón ↻ muestra un punto rojo y
  // un solo clic vuelve a conectar.
  const invalidateDriveSession = async () => {
    const nuevo = await renuevaAccesoDrive();
    if (nuevo) {
      setDriveReachable(true);
      return;
    }
    setUserProfile(prev => {
      if (!prev || !prev.accessToken) return prev;
      const next = { ...prev, accessToken: null };
      localStorage.setItem('odinote.google_profile', JSON.stringify(next));
      return next;
    });
    showToast(window.t('El acceso a Drive venció: presiona el botón ↻ para renovarlo con un clic.', 'Drive access expired: press the ↻ button to renew it with one click.'), 'error');
  };

  // Renovar ANTES de que caduque, no después. El permiso dura una hora; a los 50
  // minutos se pide otro. Así el usuario no llega a ver ni un fallo: sin esto,
  // la primera petición de cada hora fallaba y había que reintentarla.
  useEffectApp(() => {
    if (!userProfile || !userProfile.accessToken) return;
    const api = apiGoogle();
    if (!api || !api.googleRefreshAccess) return;
    const t = setInterval(() => { renuevaAccesoDrive(); }, 50 * 60 * 1000);
    return () => clearInterval(t);
  }, [userProfile && userProfile.accessToken]);

  // Al arrancar SIN perfil en la página pero con la llave de Google en el
  // disco: se recupera la sesión entera (main.js, google-recupera-sesion).
  // Pasaba al arrancar en otro puerto (otro origen, otro localStorage): la
  // sesión parecía cerrada aunque la llave seguía guardada.
  useEffectApp(() => {
    const api = window.electronAPI;
    if (userProfile || !api || !api.googleRecuperaSesion) return;
    let vivo = true;
    (async () => {
      try {
        const r = await api.googleRecuperaSesion();
        if (!vivo || !r || !r.ok) return;
        identificaEnFirebase(r.idToken);
        const paraGuardar = { name: r.name, email: r.email, picture: r.picture, accessToken: r.accessToken, puedeRenovar: r.puedeRenovar };
        setUserProfile(prev => prev || paraGuardar);
        localStorage.setItem('odinote.google_profile', JSON.stringify(paraGuardar));
        console.log('[GOOGLE] sesión recuperada al arrancar con la llave guardada');
      } catch (e) {}
    })();
    return () => { vivo = false; };
  // Solo al arrancar.
  // eslint-disable-next-line
  }, []);

  // Al arrancar, si hay un token de refresco guardado se recupera la sesión sola
  // aunque el permiso guardado en el navegador esté muerto.
  useEffectApp(() => {
    const api = apiGoogle();
    if (!api || !api.googleHasRefresh) return;
    const perfil = userProfile;
    if (!perfil || perfil.accessToken) return;   // ya hay permiso, o no hay sesión
    (async () => {
      const r = await api.googleHasRefresh();
      if (r && r.ok) await renuevaAccesoDrive();
    })();
    // Solo al arrancar y cuando el perfil pasa a quedarse sin permiso
  }, [userProfile && userProfile.email, userProfile && userProfile.accessToken]);

  // Al arrancar o tras iniciar sesión: validar token e importar los proyectos guardados en Drive.
  // Si Drive no funciona (token muerto, API deshabilitada o sin red), los puestos de trabajo
  // pasan a offline: mostrar "online" sin sincronización real sería mentir.
  useEffectApp(() => {
    if (!userProfile || !userProfile.accessToken) return;
    let cancelled = false;
    (async () => {
      const check = await validateDriveToken(userProfile.accessToken);
      if (cancelled) return;
      if (check.ok) {
        window._odiDriveBlocked = false;
        setDriveReachable(true);
        syncProjectsFromGoogleDrive(userProfile.accessToken);
        return;
      }
      if (check.status === 401) {
        invalidateDriveSession();
      } else {
        window._odiDriveBlocked = true;
        notifyDriveBlocked(check);
      }
      // Drive no responde: se marca la CONEXIÓN como caída, no los proyectos.
      // Siguen publicados; simplemente ahora mismo no se puede sincronizar.
      setDriveReachable(false);
    })();
    return () => { cancelled = true; };
  }, [userProfile && userProfile.accessToken]);

  // Re-importar desde Drive cuando la ventana recupera el foco (máx. 1 vez por minuto),
  // para que lo publicado desde el otro dispositivo (web <-> .exe) aparezca solo
  useEffectApp(() => {
    const onFocus = () => {
      if (!userProfile || !userProfile.accessToken) return;
      const now = Date.now();
      if (now - (window._odiLastDriveImport || 0) < 60000) return;
      window._odiLastDriveImport = now;
      syncProjectsFromGoogleDrive(userProfile.accessToken);
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [userProfile]);

  // Sin sesión iniciada no puede haber nada online: todos los puestos de trabajo
  // pasan a offline y se quedan así hasta que el usuario los vuelva a publicar
  useEffectApp(() => {
    if (loading) return;
    // Sin sesión no se puede sincronizar, pero los proyectos publicados siguen
    // publicados: al volver a entrar deben reaparecer como tales.
    if (!userProfile) setDriveReachable(false);
  }, [userProfile, loading]);

  const [sharingModalOpen, setSharingModalOpen] = useStateApp(false);
  const [activeSharingProjectId, setActiveSharingProjectId] = useStateApp(null);
  const [joiningModalOpen, setJoiningModalOpen] = useStateApp(false);
  const [inviteEmail, setInviteEmail] = useStateApp('');

  // ── Sesión en vivo ──
  // El mando lo tiene Canvas (window.__odiVivo), porque el lienzo es quien
  // sabe qué ha cambiado. Aquí solo está la ventana con el código.
  const [salaCodigo, setSalaCodigo] = useStateApp(null);
  const [salaOcupada, setSalaOcupada] = useStateApp(false);
  const [salaError, setSalaError] = useStateApp(null);
  // Quién hay dentro, y si esta máquina es la que abrió la sala (solo el
  // anfitrión reparte papeles y puede echar a alguien).
  const [salaGente, setSalaGente] = useStateApp([]);
  const [salaAnfitrion, setSalaAnfitrion] = useStateApp(false);
  // Papel con el que entrará el próximo. Se elige ANTES de dar el código:
  // es el único momento en que uno sabe a quién se lo va a dar.
  const [salaRolNuevos, setSalaRolNuevos] = useStateApp('editor');
  // En qué punto va el intento de entrar. Sin esto la única señal de vida
  // durante la espera era un botón gris, que en un móvil no se distingue de
  // una aplicación colgada.
  const [salaPaso, setSalaPaso] = useStateApp(null);

  // La lista de la sala vive en el lienzo. Mientras la ventana está abierta se
  // pregunta una vez por segundo: es lo que hace que al entrar alguien aparezca
  // solo, y que al cambiarle el papel se vea reflejado.
  useEffectApp(() => {
    if (!sharingModalOpen || !salaCodigo) return;
    const lee = () => {
      const v = window.__odiVivo;
      // Sin sala, la lista vacía de antes: con setSalaGente([]) cada segundo
      // era una lista NUEVA y la aplicación entera se volvía a pintar una vez
      // por segundo, para siempre, aunque nadie compartiera nada.
      if (!v || !v.activa()) { setSalaGente(prev => (prev.length ? [] : prev)); return; }
      setSalaGente(v.participantes() || []);
      setSalaAnfitrion(!!v.soyAnfitrion());
    };
    lee();
    const t = setInterval(lee, 1000);
    return () => clearInterval(t);
  }, [sharingModalOpen, salaCodigo]);

  // Copiar texto, también donde no hay portapapeles moderno.
  //
  // `navigator.clipboard` no existe si la página no viene por https, y el
  // servidor de pruebas del móvil va por http: ahí el botón de copiar el
  // código reventaba sin decir nada. El truco viejo del textarea invisible
  // funciona en todas partes y es exactamente para esto.
  const copiaAlPortapapeles = (texto) => {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(texto).catch(() => {});
      return;
    }
    try {
      const caja = document.createElement('textarea');
      caja.value = texto;
      caja.setAttribute('readonly', '');
      caja.style.position = 'fixed';
      caja.style.opacity = '0';
      document.body.appendChild(caja);
      caja.select();
      document.execCommand('copy');
      document.body.removeChild(caja);
    } catch (e) {}
  };

  // Si la sesión se acaba por su cuenta, esta ventana tiene que enterarse.
  //
  // Pasa de dos formas: al anfitrión le da a "terminar", o a uno le expulsan.
  // En los dos casos quien corta es el lienzo, y sin esto el botón de compartir
  // seguía enseñando un código muerto y ofreciendo salir de una sala en la que
  // ya no había nadie.
  useEffectApp(() => {
    if (!salaCodigo) return;
    const t = setInterval(() => {
      const v = window.__odiVivo;
      if (v && v.activa()) return;
      setSalaCodigo(null);
      setSalaGente([]);
      setSalaAnfitrion(false);
    }, 2000);
    return () => clearInterval(t);
  }, [salaCodigo]);

  // El anfitrión cambia el papel de alguien que ya está dentro.
  const cambiaRolEnSala = (uid, rol) => {
    if (!window.__odiVivo || !window.__odiVivo.ponRol(uid, rol)) return;
    setSalaGente(window.__odiVivo.participantes() || []);
    window.playAudioTone && window.playAudioTone('click');
  };

  const expulsaDeSala = (persona) => {
    window.customConfirm(window.t(
      `¿Sacar a ${persona.nombre} de la sesión? Dejará de ver el lienzo al instante. Podrá volver a entrar solo si le das un código nuevo.`,
      `Remove ${persona.nombre} from the session? They stop seeing the canvas at once, and can only come back if you give them a new code.`
    )).then((acepta) => {
      if (!acepta || !window.__odiVivo) return;
      Promise.resolve(window.__odiVivo.expulsa(persona.uid)).then(() => {
        setSalaGente(window.__odiVivo.participantes() || []);
        showToast(window.t(`${persona.nombre} ya no está en la sesión.`, `${persona.nombre} is no longer in the session.`));
      });
    });
  };
  // Copiar el código no merece una ventana que haya que cerrar: el propio
  // botón dice que lo hizo y se le olvida solo.
  const [codigoCopiado, setCodigoCopiado] = useStateApp(false);
  const codigoEntradaRef = React.useRef(null);

  const abreSalaEnVivo = async () => {
    if (!window.__odiVivo) {
      showToast(window.t('Abre un proyecto antes de empezar una sesión.', 'Open a project before starting a session.'), 'error');
      return;
    }
    // Compartir exige Drive, sin excepciones: si el proyecto no está subido,
    // quien entre vería la estructura y ni una sola imagen. La ventana ya lo
    // impide, pero el candado tiene que estar también aquí.
    const suyo = projects.find(p => p.id === activeSharingProjectId);
    if (!suyo || !suyo.isPublic || !userProfile || !userProfile.accessToken) {
      setSalaError(window.t(
        'Para compartir este escritorio antes hay que ponerlo online en tu Google Drive: es lo que hace que la otra persona vea las imágenes y no recuadros vacíos.',
        'To share this workspace you must first put it online in your Google Drive: that is what lets the other person see the images instead of empty frames.'
      ));
      return;
    }
    setSalaOcupada(true);
    setSalaError(null);
    try {
      const r = await window.__odiVivo.conecta({
        modo: 'abrir',
        nombre: (userProfile && userProfile.name) || 'Anfitrión',
        rol: salaRolNuevos,
      });
      setSalaCodigo(r.codigo);
      setSalaAnfitrion(true);
      setSalaGente(window.__odiVivo.participantes() || []);
      window.odiTrack && window.odiTrack('sala_abierta', {});
    } catch (err) {
      console.error('[SALA] no se pudo abrir', err);
      const porQue = {
        'sin-soporte': window.t('Este navegador no admite las sesiones en vivo.', 'This browser does not support live sessions.'),
        'bloqueador': window.t(
          'Tu navegador está bloqueando la conexión con Firebase, y es por ahí por donde los dos equipos se encuentran. Suele ser el bloqueador de anuncios (Opera y Brave lo traen de serie): desactívalo para este sitio y vuelve a intentarlo.',
          'Your browser is blocking the connection to Firebase, which is how the two machines find each other. It is usually the ad blocker (Opera and Brave ship one): turn it off for this site and try again.'
        ),
      };
      setSalaError(porQue[err.message] || window.t('No se pudo abrir la sala: ' + err.message, 'Could not open the room: ' + err.message));
      window.odiTrack && window.odiTrack('sala_abierta_fallo', { motivo: String(err.message).slice(0, 60) });
    } finally {
      setSalaOcupada(false);
    }
  };

  // Unirse desde el menú principal, donde todavía no hay ningún lienzo abierto.
  //
  // El mando de la sesión vive dentro del lienzo, así que antes hay que abrir
  // uno. Pedirle a la persona que "abra un proyecto primero" para poder entrar
  // al de otro no tiene ningún sentido: se abre solo. Se prefiere el último
  // que estuviera usando, y si no tiene ninguno se le crea uno para la ocasión.
  const abreLienzoParaUnirse = async () => {
    if (window.__odiVivo) return true;
    const candidato = projects.find(p => !p.deleted);
    if (candidato) {
      openProject(candidato.id);
    } else {
      const nuevo = {
        id: `proj-${Date.now()}`,
        name: { es: 'Sesión compartida', en: 'Shared session' },
        emoji: '🤝',
        cover: 'linear-gradient(135deg, #A8BEE4 0%, #D5E1F6 100%)',
        starred: false,
      };
      createProject(nuevo);
      openProject(nuevo.id);
    }
    // Esperar a que el lienzo se monte de verdad (los .jsx los traduce Babel
    // en el navegador y tarda un poco en un equipo lento).
    for (let i = 0; i < 40; i++) {
      await new Promise(r => setTimeout(r, 150));
      if (window.__odiVivo) return true;
    }
    return false;
  };

  const entraSalaEnVivo = async (codigo) => {
    if (!window.__odiVivo) {
      setSalaOcupada(true);
      const listo = await abreLienzoParaUnirse();
      setSalaOcupada(false);
      if (!listo) {
        showToast(window.t('No se pudo abrir un lienzo para la sesión.', 'Could not open a canvas for the session.'), 'error');
        return;
      }
    }
    setSalaOcupada(true);
    setSalaError(null);
    setSalaPaso('llamando');
    try {
      await window.__odiVivo.conecta({
        modo: 'entrar',
        codigo,
        nombre: (userProfile && userProfile.name) || 'Invitado',
        onProgreso: (paso) => setSalaPaso(paso),
      });
      setSalaCodigo(String(codigo).trim().toUpperCase());
      setSalaAnfitrion(false);
      setJoiningModalOpen(false);
      showToast(window.t('Conectado. Vas a ver el proyecto del anfitrión.', 'Connected. You will see the host\'s project.'));
      window.odiTrack && window.odiTrack('sala_unido', {});
    } catch (err) {
      console.error('[SALA] no se pudo entrar', err);
      const motivos = {
        'sala-no-existe': window.t('Ese código no corresponde a ninguna sesión abierta.', 'That code does not match any open session.'),
        'es-tu-propia-sala': window.t('Ese es tu propio código: dáselo a la otra persona.', 'That is your own code: give it to the other person.'),
        'sin-soporte': window.t('Este navegador no admite las sesiones en vivo.', 'This browser does not support live sessions.'),
        // El bloqueador de anuncios corta firestore.googleapis.com por venir de
        // un dominio de Google, y sin ese paso los dos equipos no pueden ni
        // decirse dónde están. Es la causa más común y la más difícil de
        // adivinar por tu cuenta.
        'bloqueador': window.t(
          'Tu navegador está bloqueando la conexión con Firebase, y es por ahí por donde los dos equipos se encuentran. Suele ser el bloqueador de anuncios (Opera y Brave lo traen de serie): desactívalo para este sitio y vuelve a intentarlo.',
          'Your browser is blocking the connection to Firebase, which is how the two machines find each other. It is usually the ad blocker (Opera and Brave ship one): turn it off for this site and try again.'
        ),
        // Los dos fallos de abajo eran antes el MISMO mensaje, y por eso no
        // servía para nada: uno es "no me ha oído" y el otro "me ha oído pero
        // no nos vemos". Se arreglan de formas distintas.
        'sin-respuesta': window.t(
          'El anfitrión no contestó. Comprueba con él que la ventana de compartir sigue abierta con ESE código: al terminar la sesión y empezar otra, el código cambia.',
          'The host did not answer. Check with them that the share window is still open with THAT code: ending a session and starting another changes the code.'
        ),
        'no-se-pudo-conectar': window.t(
          'El anfitrión sí contestó, pero los dos equipos no consiguieron verse. Suele ser la red: probad los dos en el mismo wifi, y si estáis en uno de invitados (los de hoteles y oficinas aíslan los aparatos entre sí), en otro.',
          'The host did answer, but the two machines could not reach each other. It is usually the network: try both on the same wi-fi, and if you are on a guest network (hotels and offices isolate devices from each other), on a different one.'
        ),
      };
      setSalaError(motivos[err.message] || window.t('No se pudo conectar: ' + err.message, 'Could not connect: ' + err.message));
      window.odiTrack && window.odiTrack('sala_unido_fallo', { motivo: String(err.message).slice(0, 60) });
    } finally {
      setSalaOcupada(false);
      setSalaPaso(null);
    }
  };

  const cierraSalaEnVivo = async () => {
    if (window.__odiVivo) await window.__odiVivo.desconecta();
    setSalaCodigo(null);
    setSalaError(null);
    setSalaGente([]);
    setSalaAnfitrion(false);
  };
  const [inviteBusy, setInviteBusy] = useStateApp(false);

  // ── El enlace para ver, del lado del dueño ──
  // Lo crea y lo quita la cuenta de Google con la que se entró (es la dueña en
  // el servidor: con otra no se podría cambiar ni quitar). Mientras exista, lo
  // que se cambia en el proyecto se vuelve a subir cada medio minuto como
  // mucho, solo si cambió algo: el plan gratuito de Firestore tiene un tope
  // diario de escrituras entre todo el mundo.
  const [vistaOcupada, setVistaOcupada] = useStateApp(false);
  const [vistaCopiada, setVistaCopiada] = useStateApp(false);
  const [vistaError, setVistaError] = useStateApp(null);
  const subidaVistaRef = React.useRef({});   // proyecto -> { firma, cuando }
  const cuentaFirebase = () => {
    try { const u = firebase.auth().currentUser; return u && !u.isAnonymous ? u : null; } catch (e) { return null; }
  };
  const firmaVista = (p, lienzos) => ({ n: p.name, e: p.emoji, l: lienzos });
  const explicaFalloVista = (err) => {
    const c = (err && (err.code || err.message)) || '';
    console.warn('[VISTA] no se pudo publicar:', c);
    if (/permission/.test(c)) return window.t(
      'El servidor no dejó guardar el enlace (permiso denegado). Si acabas de entrar con Google, vuelve a intentarlo en un momento.',
      'The server did not allow saving the link (permission denied). If you just signed in with Google, try again in a moment.');
    if (/unavailable|network|offline|sin-servidor/.test(c)) return window.t(
      'No hay conexión con el servidor. Vuelve a intentarlo cuando tengas internet.',
      'There is no connection to the server. Try again when you are online.');
    return window.t('No se pudo crear el enlace: ' + c, 'Could not create the link: ' + c);
  };
  const creaEnlaceVista = async (project) => {
    const V = window.OdiVista;
    if (!V || vistaOcupada) return;
    const yo = cuentaFirebase();
    if (!yo) {
      setVistaError(window.t('Entra con tu cuenta de Google para crear el enlace: será la que pueda cambiarlo o quitarlo.', 'Sign in with your Google account to create the link: it will be the one able to change or remove it.'));
      return;
    }
    const r = V.prepara(canvases, project.id);
    if (!r.cabe) {
      setVistaError(window.t('Este proyecto tiene demasiado texto para un enlace (más de 900 KB). Pásalo a varios proyectos o quita lo que no haga falta enseñar.', 'This project has too much text for a link (over 900 KB). Split it into several projects or remove what does not need showing.'));
      return;
    }
    const id = project.enlaceVista || V.idNuevo();
    setVistaOcupada(true);
    setVistaError(null);
    try {
      await V.publica(id, V.documento({ uid: yo.uid, proyecto: project, lienzos: r.lienzos, raiz: project.id }));
      subidaVistaRef.current[project.id] = { firma: firmaVista(project, r.lienzos), cuando: Date.now() };
      setProjects(prev => prev.map(p => p.id === project.id ? { ...p, enlaceVista: id } : p));
      window.playAudioTone && window.playAudioTone('click');
      window.odiTrack && window.odiTrack('vista_creada', {});
    } catch (err) {
      setVistaError(explicaFalloVista(err));
    } finally {
      setVistaOcupada(false);
    }
  };
  const quitaEnlaceVista = (project) => {
    const V = window.OdiVista;
    if (!V || !project.enlaceVista) return;
    window.customConfirm(window.t(
      '¿Quitar el enlace? Se borra del servidor y quien lo tenga ya no podrá abrirlo. Si luego creas otro, será un enlace distinto.',
      'Remove the link? It is deleted from the server and whoever has it can no longer open it. If you create another one later, it will be a different link.'
    )).then(async (acepta) => {
      if (!acepta) return;
      setVistaOcupada(true);
      setVistaError(null);
      try {
        await V.quita(project.enlaceVista);
      } catch (err) {
        // Ya no estaba en el servidor: para el caso, está quitado.
        if (!/not-found/.test((err && (err.code || err.message)) || '')) { setVistaError(explicaFalloVista(err)); setVistaOcupada(false); return; }
      }
      delete subidaVistaRef.current[project.id];
      setProjects(prev => prev.map(p => {
        if (p.id !== project.id) return p;
        const sin = {};
        Object.keys(p).forEach(k => { if (k !== 'enlaceVista') sin[k] = p[k]; });
        return sin;
      }));
      setVistaOcupada(false);
      window.playAudioTone && window.playAudioTone('click');
    });
  };
  // Al día: cada medio minuto, del proyecto abierto si tiene enlace, y una
  // vez más al salir de él.
  const lienzosParaVistaRef = React.useRef(canvases);
  lienzosParaVistaRef.current = canvases;
  const proyectosParaVistaRef = React.useRef(projects);
  proyectosParaVistaRef.current = projects;
  const enlaceAbierto = (() => {
    const p = view.kind === 'canvas' && projects.find(x => x.id === view.projectId);
    return p && p.enlaceVista ? p.enlaceVista : null;
  })();
  useEffectApp(() => {
    if (loading || !enlaceAbierto || !window.OdiVista) return;
    const pid = view.projectId;
    const V = window.OdiVista;
    // Nunca puede tumbar la app: corre también al SALIR del proyecto (abajo,
    // en la limpieza del efecto), y un error ahí dejaba la pantalla en negro
    // sin poder salir.
    const mira = () => { try { miraSinProteger(); } catch (err) { console.warn('[VISTA] no se pudo poner al día:', err && (err.code || err.message)); delete subidaVistaRef.current[pid]; } };
    const miraSinProteger = () => {
      const p = proyectosParaVistaRef.current.find(x => x.id === pid);
      const yo = cuentaFirebase();
      if (!p || p.enlaceVista !== enlaceAbierto || !yo) return;
      const r = V.prepara(lienzosParaVistaRef.current, pid);
      if (!r.cabe) return;
      const firma = firmaVista(p, r.lienzos);
      const antes = subidaVistaRef.current[pid];
      if (antes && !V.cambio(firma, antes.firma)) return;
      subidaVistaRef.current[pid] = { firma, cuando: Date.now() };
      V.publica(p.enlaceVista, V.documento({ uid: yo.uid, proyecto: p, lienzos: r.lienzos, raiz: pid }))
        .catch(err => { console.warn('[VISTA] no se pudo poner al día:', err && (err.code || err.message)); delete subidaVistaRef.current[pid]; });
    };
    const primero = setTimeout(mira, 4000);
    const cada = setInterval(mira, 30000);
    return () => { clearTimeout(primero); clearInterval(cada); mira(); };
  }, [loading, enlaceAbierto, view.projectId]);

  useEffectApp(() => {
    if (settingsOpen && window.electronAPI && window.electronAPI.getCustomDictionaryWords) {
      window.electronAPI.getCustomDictionaryWords().then(words => {
        setDictWords(words || []);
      });
    }
  }, [settingsOpen]);
  const [shState, setShState] = useStateApp(window.shortcuts || {});
  const [listeningKey, setListeningKey] = useStateApp(null); // 'undo' | 'redo' | etc.

  // Escape cierra la ventana que esté delante (Ajustes, la cuenta, compartir,
  // unirse, la corona, un aviso). Antes no lo hacía ninguna: había que buscar
  // la X o el botón del final. Va en captura y se queda el Escape para que el
  // lienzo no lo use además para soltar la selección por debajo de la ventana.
  // Si hay un panel de color abierto, el Escape es suyo (devuelve el color).
  useEffectApp(() => {
    const alPulsar = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented || listeningKey) return;
      if (document.querySelector('.panel-color')) return;
      let cerrada = true;
      if (customDialog) {
        if (customDialog.type === 'confirm' && customDialog.onCancel) customDialog.onCancel();
        else if (customDialog.onAccept) customDialog.onAccept();
      }
      else if (settingsOpen) setSettingsOpen(false);
      else if (coronaOpen) setCoronaOpen(false);
      else if (userModalOpen) setUserModalOpen(false);
      else if (sharingModalOpen) setSharingModalOpen(false);
      else if (joiningModalOpen) setJoiningModalOpen(false);
      else if (updateModal) setUpdateModal(null);
      else cerrada = false;
      if (cerrada) { e.preventDefault(); e.stopImmediatePropagation(); }
    };
    window.addEventListener('keydown', alPulsar, true);
    return () => window.removeEventListener('keydown', alPulsar, true);
  }, [customDialog, settingsOpen, coronaOpen, userModalOpen, sharingModalOpen, joiningModalOpen, updateModal, listeningKey]);

  useEffectApp(() => {
    if (!listeningKey) return;
    const handleCapture = (e) => {
      e.preventDefault();
      e.stopPropagation();
      
      const key = e.key.toLowerCase();
      // Ignorar teclas modificadoras solas
      if (['control', 'shift', 'alt', 'meta'].includes(key)) return;
      
      const ctrl = e.ctrlKey || e.metaKey;
      const shift = e.shiftKey;
      const alt = e.altKey;
      
      const parts = [];
      if (ctrl) parts.push(window.odiTecla ? window.odiTecla('Ctrl') : 'Ctrl');
      if (shift) parts.push('Shift');
      if (alt) parts.push('Alt');
      parts.push(e.key.toUpperCase());
      const label = parts.join(' + ');

      const updated = {
        ...shState,
        [listeningKey]: { key: e.key, ctrl, shift, alt, label }
      };
      
      setShState(updated);
      window.shortcuts = updated;
      localStorage.setItem('odinote.custom_shortcuts', JSON.stringify(updated));
      setListeningKey(null);
    };

    window.addEventListener('keydown', handleCapture, true);
    return () => window.removeEventListener('keydown', handleCapture, true);
  }, [listeningKey, shState]);

  const handleResetShortcuts = () => {
    const defaults = {
      undo: { key: 'z', ctrl: true, shift: false, alt: false, label: 'Ctrl + Z' },
      redo: { key: 'y', ctrl: true, shift: false, alt: false, label: 'Ctrl + Y' },
      duplicate: { key: 'd', ctrl: true, shift: false, alt: false, label: 'Ctrl + D' },
      selectAll: { key: 'a', ctrl: true, shift: false, alt: false, label: 'Ctrl + A' },
      search: { key: '/', ctrl: false, shift: false, alt: false, label: '/' },
      commentCode: { key: '7', ctrl: true, shift: false, alt: false, label: 'Ctrl + 7' },
    };
    setShState(defaults);
    window.shortcuts = defaults;
    localStorage.removeItem('odinote.custom_shortcuts');
  };
  const [volume, setVolume] = useStateApp(() => {
    const val = localStorage.getItem('odinote.volume');
    return val !== null ? parseFloat(val) : 0.5;
  });

  React.useEffect(() => {
    window.audioVolume = volume;
    window.isAudioMuted = (volume === 0);
    localStorage.setItem('odinote.volume', volume.toString());
  }, [volume]);

  const ignoreNextPersistRef = React.useRef(false);
  // Desde cuándo hay un guardado pendiente (ver el guardado automático).
  const guardadoPendienteDesdeRef = React.useRef(0);
  const isIncomingRemoteChangeRef = React.useRef(false);
  // Modo instantáneo. `acordado` es la última foto que quedó en común con el
  // servidor, la haya mandado yo o la haya recibido: comparando contra ella se
  // sabe si hay algo nuevo que subir, y un cambio que llega del otro lado no
  // rebota de vuelta hacia él para siempre.
  const acordadoNubeRef = React.useRef(null);
  const ultimaSubidaNubeRef = React.useRef(0);

  // La versión vive solo en package.json: scripts/marca-build.js la copia a
  // ODINOTE_BUILD ("1.2.0-212") en cada build. Escrita aquí a mano se
  // descuadraba, y entonces la campana de actualización no se apagaba nunca.
  const CURRENT_VERSION = String(window.ODINOTE_BUILD || '').split('-')[0];

  // Compara versiones semánticas "a.b.c": devuelve true si `latest` > `current`
  const isNewerVersion = (latest, current) => {
    const lp = latest.split('.').map(Number);
    const cp = current.split('.').map(Number);
    for (let i = 0; i < Math.max(lp.length, cp.length); i++) {
      const l = lp[i] || 0, c = cp[i] || 0;
      if (l > c) return true;
      if (l < c) return false;
    }
    return false;
  };

  // ── Las actualizaciones (src/actualizacion-logica.js y main.js) ──
  //
  // Cada publicación lleva escondido su número de build: así también avisa una
  // sustitución de la misma versión (lo pidió el usuario). En Windows, con
  // «Actualizar automáticamente» en Ajustes (encendido de fábrica) y la copia
  // instalada con el instalador, se descarga sola y se instala al cerrar,
  // con un aviso pequeño para reiniciar ya. Si no, la ventana de siempre. En
  // Android no se puede instalar sin Google Play: se avisa y se abre la
  // descarga del APK. La web no se actualiza: siempre es la última.
  const sistemaActualiza = () => window.ODINOTE_PLATFORM === 'android' ? 'android'
    : (window.electronAPI ? (window.odiEsMac ? 'mac' : 'windows') : null);
  const actualizaSola = () => { try { return localStorage.getItem('odinote.actualiza_sola') !== '0'; } catch (e) { return true; } };
  const [actualizacionLista, setActualizacionLista] = useStateApp(null);
  const descargandoSolaRef = React.useRef(false);
  const listaYaRef = React.useRef(false);   // el intervalo vería un estado viejo

  const checkUpdates = async (manual = false) => {
    if (checkingUpdates) return;
    let sistema = sistemaActualiza();
    if (!sistema) return;
    const A = window.OdiActualiza;
    if (manual) setCheckingUpdates(true);
    try {
      const info = (window.electronAPI && window.electronAPI.actualiza) ? await window.electronAPI.actualiza.info() : { instalada: false, prueba: false };
      // En Linux no hay instalador que ejecutar: se ofrece el AppImage y se
      // descarga como en el teléfono. (sistemaActualiza no lo distingue: solo
      // sabe que es el programa.)
      if (info.so === 'linux') sistema = 'linux';
      // La pre-release no da la lata sola: solo si se pregunta a mano.
      if (info.prueba && !manual) return;
      const res = await fetch('https://api.github.com/repos/Neuroxcx1/Odinote/releases');
      if (!res.ok) { if (manual) setUpdateModal({ state: 'error' }); return; }
      const data = await res.json();
      const queArchivo = sistema === 'android' || sistema === 'linux' ? sistema : 'windows';
      const pub = (A && A.eligePublicacion(data, queArchivo)) || eligePublicacionDeEscritorio(data);
      if (!pub || !A || !A.hayNueva(window.ODINOTE_BUILD, pub)) {
        setUpdateAvailable(false);
        if (manual) setUpdateModal({ state: 'uptodate', version: CURRENT_VERSION });
        return;
      }
      const version = A.versionDe(pub.tag_name);
      const build = A.marcaBuild(pub.body);
      const archivo = sistema === 'mac' ? null : A.archivoPara(pub, queArchivo);
      setUpdateAvailable(true);
      const notas = (pub.body || '').replace(A.MARCA, '').trim().slice(0, 600);
      // Windows instalado y con la opción encendida: en segundo plano.
      if (!manual && sistema === 'windows' && actualizaSola() && info.instalada && archivo && window.electronAPI.actualiza) {
        if (descargandoSolaRef.current || listaYaRef.current) return;
        descargandoSolaRef.current = true;
        const r = await window.electronAPI.actualiza.descarga(archivo.url, archivo.nombre, archivo.sha256);
        descargandoSolaRef.current = false;
        if (!r || !r.ok) { console.warn('[actualiza] la descarga en segundo plano falló:', r && r.error); return; }
        const q = await window.electronAPI.actualiza.instala(r.ruta, false);
        if (q && q.ok) { listaYaRef.current = true; setActualizacionLista({ version, build, ruta: r.ruta }); }
        return;
      }
      setUpdateModal({
        state: 'available',
        version: build ? `${version} (build ${build})` : version,
        notes: notas,
        assetUrl: archivo ? archivo.url : null,
        assetName: archivo ? archivo.nombre : null,
        sha256: archivo ? archivo.sha256 : null,
        // Android y Linux: se descarga el archivo y lo abre la persona.
        android: sistema === 'android' || sistema === 'linux',
      });
    } catch (err) {
      console.error('Failed to check for updates:', err);
      if (manual) setUpdateModal({ state: 'error' });
    } finally {
      if (manual) setCheckingUpdates(false);
    }
  };
  // Para el botón «Buscar ahora» de Ajustes, que vive en otro archivo.
  window.odiBuscaActualizacion = () => checkUpdates(true);

  // Al arrancar y luego cada tres horas: quien deja Oddinote abierto días
  // seguidos también se entera.
  useEffectApp(() => {
    if (!sistemaActualiza()) return;
    checkUpdates(false);
    const t = setInterval(() => checkUpdates(false), 3 * 60 * 60 * 1000);
    return () => clearInterval(t);
  }, []);

  // «Actualizar ahora» de la ventana: descarga con su barra y lo instala ya
  // (en Android, abre la descarga del APK).
  const runAutoUpdate = async () => {
    if (!updateModal) return;
    if (updateModal.android && updateModal.assetUrl) {
      window.open(updateModal.assetUrl, '_blank');
      setUpdateModal(null);
      return;
    }
    if (!updateModal.assetUrl || !window.electronAPI || !window.electronAPI.actualiza) {
      window.open('https://github.com/Neuroxcx1/Odinote/releases/latest', '_blank');
      return;
    }
    setUpdateProgress(0);
    setUpdateModal(m => ({ ...m, state: 'downloading' }));
    const r = await window.electronAPI.actualiza.descarga(updateModal.assetUrl, updateModal.assetName, updateModal.sha256, (pct) => setUpdateProgress(pct));
    if (!r || !r.ok) { setUpdateModal(m => ({ ...m, state: 'error' })); return; }
    const q = await window.electronAPI.actualiza.instala(r.ruta, true);
    if (!q || !q.ok) setUpdateModal(m => ({ ...m, state: 'error' }));
    // Si ok, main.js lanza el instalador y cierra la aplicación.
  };

  const handleUpdateClick = () => {
    if (updateModal) return; // ya abierto
    checkUpdates(true);
  };

  // Prevent Ctrl + Mousewheel zoom & Sanitize rich text paste in all contentEditables
  useEffectApp(() => {
    const handleWheel = (e) => {
      if (e.ctrlKey) {
        e.preventDefault();
      }
    };
    
    const handleGlobalPaste = (e) => {
      const activeEl = document.activeElement;
      if (activeEl && activeEl.isContentEditable) {
        if (activeEl.hasAttribute('data-paste-interceptor')) return;
        if (e.defaultPrevented) return;
        
        const text = ((e.clipboardData && e.clipboardData.getData('text/plain')) || '').trim();
        // If it's a single bare URL, let the local handlers process it (e.g. DocModal autolink)
        if (text && !/\s/.test(text) && /^(https?:\/\/|www\.)\S+$/i.test(text)) {
          return;
        }
        
        const html = e.clipboardData.getData('text/html');
        if (html) {
          e.preventDefault();
          const parser = new DOMParser();
          const doc = parser.parseFromString(html, 'text/html');
          
          const cleanNode = (node) => {
            if (node.nodeType === Node.ELEMENT_NODE) {
              const attrNames = Array.from(node.attributes).map(attr => attr.name);
              attrNames.forEach(name => {
                if (!['href', 'src', 'alt', 'target', 'checked', 'type'].includes(name)) {
                  node.removeAttribute(name);
                }
              });
              
              if (['style', 'script', 'meta', 'link'].includes(node.tagName.toLowerCase())) {
                node.remove();
                return;
              }
            }
            Array.from(node.childNodes).forEach(cleanNode);
          };
          
          cleanNode(doc.body);
          document.execCommand('insertHTML', false, doc.body.innerHTML);
        }
      }
    };

    window.addEventListener('wheel', handleWheel, { passive: false });
    document.addEventListener('paste', handleGlobalPaste, true);
    
    return () => {
      window.removeEventListener('wheel', handleWheel);
      document.removeEventListener('paste', handleGlobalPaste, true);
    };
  }, []);

  // Listen to IPC event for Electron custom context menu
  useEffectApp(() => {
    if (window.electronAPI && window.electronAPI.onShowContextMenu) {
      const unsub = window.electronAPI.onShowContextMenu((data) => {
        // La selección hay que guardarla AHORA: al abrirse el menú el foco se
        // va del editor y el rango se pierde, y sin él no se podría envolver el
        // texto elegido en un enlace.
        try {
          const sel = window.getSelection();
          savedSelectionRef.current = (sel && sel.rangeCount && !sel.isCollapsed)
            ? { range: sel.getRangeAt(0).cloneRange(), editor: sel.anchorNode && sel.anchorNode.parentElement }
            : null;
        } catch (e) { savedSelectionRef.current = null; }
        // Las sugerencias de Hunspell, reordenadas (src/corrector.js: «lienso»
        // daba liento antes que lienzo), y el error de gramática que haya
        // debajo del clic (src/escritura.js).
        let datos = data;
        try {
          if (datos && datos.misspelledWord && window.odiOrdenaSugerencias) {
            datos = { ...datos, dictionarySuggestions: window.odiOrdenaSugerencias(datos.misspelledWord, datos.dictionarySuggestions || []) };
          }
          const g = window.odiGramaticaEnMenu && window.odiGramaticaEnMenu();
          if (g) datos = { ...datos, gramatica: g };
        } catch (e) {}
        setContextMenu(datos);
      });
      
      const hideMenu = (e) => {
        if (e.target.closest('.custom-context-menu')) return;
        setContextMenu(null);
      };
      window.addEventListener('mousedown', hideMenu, true);
      window.addEventListener('contextmenu', hideMenu, true);
      return () => {
        unsub();
        window.removeEventListener('mousedown', hideMenu, true);
        window.removeEventListener('contextmenu', hideMenu, true);
      };
    }
  }, []);

  // Sync spellchecker languages dynamically when UI language changes
  useEffectApp(() => {
    if (window.electronAPI && window.electronAPI.setSpellcheckerLanguages) {
      let spellLangs = ['en-US', 'en'];
      if (lang === 'es') {
        spellLangs = ['es-ES', 'es-419', 'es'];
      } else if (lang === 'fr') {
        spellLangs = ['fr-FR', 'fr'];
      } else if (lang === 'de') {
        spellLangs = ['de-DE', 'de'];
      } else if (lang === 'it') {
        spellLangs = ['it-IT', 'it'];
      } else if (lang === 'pt') {
        spellLangs = ['pt-PT', 'pt-BR', 'pt'];
      } else if (lang === 'ru') {
        spellLangs = ['ru-RU', 'ru'];
      } else if (lang === 'ar') {
        spellLangs = [];
      } else if (lang === 'zh' || lang === 'ja' || lang === 'ko') {
        spellLangs = [];
      }
      window.electronAPI.setSpellcheckerLanguages(spellLangs);
    }
  }, [lang]);

  useEffectApp(() => {
    const initVault = async () => {
      let savedVault = null;
      if (window.electronAPI && window.electronAPI.getVaultPath) {
        savedVault = await window.electronAPI.getVaultPath();
      } else {
        savedVault = localStorage.getItem('odinote.vault_path');
      }

      if (savedVault) {
        setVaultPath(savedVault);
        window.electronAPI.readVault(savedVault).then(vaultState => {
          if (vaultState) {
            const migrated = olvidaPrestados(migrateTemplates(vaultState));
            ignoreNextPersistRef.current = true;
            if (migrated.view) setView(migrated.view);
            if (migrated.lang) setLang(migrated.lang);
            if (migrated.theme) setTheme(migrated.theme);
            if (migrated.projects) setProjects(migrated.projects);
            if (migrated.canvases) setCanvases(cleanCanvases(migrated.canvases));
          }
          setLoading(false);
        }).catch(() => {
          if (window.electronAPI && window.electronAPI.setVaultPath) {
            window.electronAPI.setVaultPath(null);
          }
          localStorage.removeItem('odinote.vault_path');
          setVaultPath(null);
          // load fallback from browser IndexedDB
          loadStateFromDB().then(dbState => {
            if (dbState) {
              const migrated = olvidaPrestados(migrateTemplates(dbState));
              ignoreNextPersistRef.current = true;
              if (migrated.view) setView(migrated.view);
              if (migrated.lang) setLang(migrated.lang);
              if (migrated.theme) setTheme(migrated.theme);
              if (migrated.projects) setProjects(migrated.projects);
              if (migrated.canvases) setCanvases(cleanCanvases(migrated.canvases));
            }
            setLoading(false);
          });
        });
      } else {
        loadStateFromDB().then(dbState => {
          if (dbState) {
            const migrated = olvidaPrestados(migrateTemplates(dbState));
            ignoreNextPersistRef.current = true;
            if (migrated.view) setView(migrated.view);
            if (migrated.lang) setLang(migrated.lang);
            if (migrated.theme) setTheme(migrated.theme);
            if (migrated.projects) setProjects(migrated.projects);
            if (migrated.canvases) setCanvases(cleanCanvases(migrated.canvases));
          } else {
            // Fallback / migration from localStorage
            try {
              const raw = localStorage.getItem(STORE_KEY);
              if (raw) {
                const localState = JSON.parse(raw);
                const migrated = olvidaPrestados(migrateTemplates(localState));
                ignoreNextPersistRef.current = true;
                if (migrated.view) setView(migrated.view);
                if (migrated.lang) setLang(migrated.lang);
                if (migrated.theme) setTheme(migrated.theme);
                if (migrated.projects) setProjects(migrated.projects);
                if (migrated.canvases) setCanvases(cleanCanvases(migrated.canvases));
                saveStateToDB(migrated);
              }
            } catch {}
          }
          setLoading(false);
        });
      }
    };
    initVault();
  }, []);


  // Keep the global language in sync SYNCHRONOUSLY during render so window.t() returns the
  // correct language on the very same render that `lang` changes (otherwise the old text
  // sticks until the next unrelated re-render — the "need to click the canvas" bug).
  window.currentLang = lang;

  // apply theme on body
  useEffectApp(() => {
    document.body.setAttribute('data-theme', theme);
    document.body.setAttribute('data-lang', lang);
    // Para el corrector, la voz del sistema y los buscadores: decía siempre en.
    document.documentElement.lang = lang;
    // El árabe se lee de derecha a izquierda: la interfaz entera se pone en
    // espejo (las barras, los menús y el orden de los botones). El lienzo no:
    // sus nodos van donde los dejas. Y el texto de cada nodo sigue su propia
    // dirección (ver unicode-bidi en styles.css).
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    window.currentLang = lang;
    // Persistir el tema para que el splash del próximo arranque combine sin destello
    try { localStorage.setItem('odinote.theme', theme); } catch (e) {}
    // Y para que el fondo de la ventana nativa de Electron también combine
    if (window.electronAPI && window.electronAPI.setWindowTheme) {
      window.electronAPI.setWindowTheme(theme);
    }
    // La barra de título es otra página: sus botones se nombran desde aquí.
    if (window.electronAPI && window.electronAPI.textosBarra) {
      window.electronAPI.textosBarra({
        minimizar: window.t('Minimizar', 'Minimize'), maximizar: window.t('Maximizar', 'Maximize'),
        restaurar: window.t('Restaurar', 'Restore'), cerrar: window.t('Cerrar', 'Close'),
      });
    }
  }, [theme, lang]);

  // Quitar la pantalla de carga una vez que la app montó y renderizó
  useEffectApp(() => {
    window.__hideSplash && window.__hideSplash();
  }, []);

  // ── La carpeta de cada proyecto dentro de la bóveda ──
  //
  // Se calcula del nombre del proyecto (ver boveda.js), y sin pasarle el idioma
  // a propósito: si dependiera del idioma de la interfaz, cambiar la aplicación
  // a inglés renombraría las carpetas de todo el mundo.
  const carpetasProyecto = React.useMemo(
    () => (window.Boveda ? window.Boveda.carpetasDeProyectos(projects) : {}),
    [projects]
  );

  // Y cuál es la del proyecto abierto, para que sus imágenes se busquen dentro
  // de ella. Va en window porque lo pregunta cada nodo al pintarse.
  React.useEffect(() => {
    window.odiCarpetaProyecto = (view && view.projectId && carpetasProyecto[view.projectId]) || null;
  }, [view && view.projectId, carpetasProyecto]);

  const savingMediaRef = React.useRef(new Set());

  const saveBase64MediaLocally = async (currentCanvases, activeVaultPath) => {
    if (!window.electronAPI || !activeVaultPath) return currentCanvases;
    
    let changed = false;
    const nextCanvases = JSON.parse(JSON.stringify(currentCanvases));
    const saves = [];

    // De qué proyecto es cada lienzo, para que su imagen caiga en la carpeta
    // correcta. Un tablero anidado cuenta como del proyecto que lo contiene.
    const carpetaPorCanvas = {};
    try {
      const reparte = window.OdiDrive && window.OdiDrive.collectProjectCanvases;
      (projects || []).forEach(p => {
        if (!p || !p.id || !reparte) return;
        const suyos = reparte(currentCanvases, p.id) || {};
        Object.keys(suyos).forEach(cid => { carpetaPorCanvas[cid] = carpetasProyecto[p.id] || null; });
      });
    } catch (err) {
      console.warn('[Oddinote] no se pudo repartir los lienzos por proyecto:', err);
    }

    for (const [cid, canvas] of Object.entries(nextCanvases)) {
      if (!canvas.items) continue;
      canvas.items.forEach(item => {
        if (item.src && item.src.startsWith('data:')) {
          // If already in progress of saving this specific item, skip it to avoid race conditions and duplicates
          if (savingMediaRef.current.has(item.id)) {
            return;
          }
          savingMediaRef.current.add(item.id);
          changed = true;
          const ext = item.fileType || (item.type === 'image' ? 'png' : item.type === 'audio' ? 'mp3' : 'dat');
          const rawName = item.name || `media_${item.id}.${ext}`;
          
          saves.push((async () => {
            try {
              const carpeta = carpetaPorCanvas[cid] || null;
              const relativePath = await window.electronAPI.saveMedia(activeVaultPath, rawName, item.src, carpeta);
              // Se guarda RELATIVO ('media/foto.png'), no absoluto. Así la bóveda
              // se puede mover de disco y un proyecto se puede renombrar —su
              // carpeta se mueve entera— sin reescribir una sola nota. Quien lo
              // pinta le pone delante la carpeta del proyecto.
              const absolutePath = relativePath.replace(/\\/g, '/');
              
              item.src = absolutePath;
              
              setCanvases(prev => {
                const c = prev[cid];
                if (!c || !c.items) return prev;
                return {
                  ...prev,
                  [cid]: {
                    ...c,
                    items: c.items.map(it => it.id === item.id ? { ...it, src: absolutePath } : it)
                  }
                };
              });
            } catch (err) {
              console.error('Failed to save file physically inside vault:', err);
            } finally {
              // Always clean up saving status so future updates can write if needed
              savingMediaRef.current.delete(item.id);
            }
          })());
        }
        // Las tarjetas de una columna con imagen (o audio, o archivo): igual que
        // un nodo suelto. Antes se quedaban como data: dentro del json. La
        // clave es columna::tarjeta, la misma que usan Drive y la caché.
        (Array.isArray(item.children) ? item.children : []).forEach(hijo => {
          if (!hijo || typeof hijo.src !== 'string' || !hijo.src.startsWith('data:')) return;
          const clave = `${item.id}::${hijo.id}`;
          if (savingMediaRef.current.has(clave)) return;
          savingMediaRef.current.add(clave);
          changed = true;
          const ext = hijo.fileType || (hijo.type === 'image' ? 'png' : hijo.type === 'audio' ? 'mp3' : 'dat');
          const nombre = hijo.name || `media_${hijo.id}.${ext}`;
          saves.push((async () => {
            try {
              const carpeta = carpetaPorCanvas[cid] || null;
              const ruta = String(await window.electronAPI.saveMedia(activeVaultPath, nombre, hijo.src, carpeta)).replace(/\\/g, '/');
              hijo.src = ruta;
              setCanvases(prev => {
                const c = prev[cid];
                if (!c || !c.items) return prev;
                return {
                  ...prev,
                  [cid]: {
                    ...c,
                    items: c.items.map(it => it.id === item.id && Array.isArray(it.children)
                      ? { ...it, children: it.children.map(h => h.id === hijo.id ? { ...h, src: ruta } : h) }
                      : it)
                  }
                };
              });
            } catch (err) {
              console.error('No se pudo guardar en la bóveda la imagen de una tarjeta de columna:', err);
            } finally {
              savingMediaRef.current.delete(clave);
            }
          })());
        });
        // Las fotos de una galería van dentro del nodo, cada una con su id: se
        // guardan una a una igual que la de un nodo de imagen, para que el
        // proyecto no lleve megas de fotos metidos en su json.
        (Array.isArray(item.fotos) ? item.fotos : []).forEach(foto => {
          if (!foto || typeof foto.src !== 'string' || !foto.src.startsWith('data:')) return;
          const clave = `${item.id}::${foto.id}`;
          if (savingMediaRef.current.has(clave)) return;
          savingMediaRef.current.add(clave);
          changed = true;
          const tipo = foto.fileType || (foto.src.match(/^data:image\/([a-z0-9+.-]+)/i) || [])[1] || 'png';
          const ext = String(tipo).toLowerCase().replace('jpeg', 'jpg').replace(/[^a-z0-9]/g, '') || 'png';
          saves.push((async () => {
            try {
              const carpeta = carpetaPorCanvas[cid] || null;
              const ruta = String(await window.electronAPI.saveMedia(activeVaultPath, `galeria_${foto.id}.${ext}`, foto.src, carpeta)).replace(/\\/g, '/');
              foto.src = ruta;
              setCanvases(prev => {
                const c = prev[cid];
                if (!c || !c.items) return prev;
                return {
                  ...prev,
                  [cid]: {
                    ...c,
                    items: c.items.map(it => it.id === item.id && Array.isArray(it.fotos)
                      ? { ...it, fotos: it.fotos.map(f => f.id === foto.id ? { ...f, src: ruta } : f) }
                      : it)
                  }
                };
              });
            } catch (err) {
              console.error('No se pudo guardar una foto de la galería en la bóveda:', err);
            } finally {
              savingMediaRef.current.delete(clave);
            }
          })());
        });
      });
    }

    if (changed) {
      await Promise.all(saves);
    }
    return nextCanvases;
  };

  // Nombre legible del proyecto: en el estado es un objeto { es, en }
  const projectNameString = (name) => {
    if (!name) return 'Proyecto';
    if (typeof name === 'string') return name;
    return name.es || name.en || Object.values(name)[0] || 'Proyecto';
  };

  // Recolecta solo los canvases del proyecto (raíz + boards anidados),
  // para no subir a Drive los datos de TODOS los demás proyectos
  const collectProjectCanvases = window.OdiDrive.collectProjectCanvases;

  // Sube el estado del proyecto a Drive. Devuelve el id de la carpeta del proyecto o null si falló.
  const uploadToGoogleDriveReal = async (project, canvasesData, accessToken) => {
    if (!accessToken || !project) return null;
    const projectId = project.id;
    const projectName = projectNameString(project.name);
    const safeName = projectName.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    setIsSyncingDrive(true);
    falloDriveRef.current = null;
    const F = window.OdiDriveFallos;
    // Apunta el fallo de un paso y devuelve null, para poder escribir
    // `if (!res.ok) return apunta(...)` donde antes había un `return null` mudo.
    const apunta = async (paso, res) => {
      if (F && res) falloDriveRef.current = await F.deRespuesta(paso, res);
      return null;
    };
    let pasoActual = '';
    try {
      const headers = {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      };
      const driveGet = async (url) => {
        const res = await fetch(url, { headers });
        if (res.status === 401) { await apunta(pasoActual, res); invalidateDriveSession(); return null; }
        if (res.status === 403) {
          await apunta(pasoActual, res);
          notifyDriveBlocked(falloDriveRef.current || { status: 403, reason: '' });
          return null;
        }
        return res;
      };

      // 1. Obtener o crear la carpeta "Odinote"
      pasoActual = window.t('buscar la carpeta Odinote', 'finding the Odinote folder');
      const searchRootUrl = `https://www.googleapis.com/drive/v3/files?q=name='Odinote' and mimeType='application/vnd.google-apps.folder' and trashed=false&fields=files(id)`;
      const searchRootRes = await driveGet(searchRootUrl);
      if (!searchRootRes) return null;
      if (!searchRootRes.ok) return apunta(pasoActual, searchRootRes);
      const searchRootData = await searchRootRes.json();
      let rootFolderId = '';

      if (searchRootData.files && searchRootData.files.length > 0) {
        rootFolderId = searchRootData.files[0].id;
      } else {
        const createRootRes = await fetch('https://www.googleapis.com/drive/v3/files', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            name: 'Odinote',
            mimeType: 'application/vnd.google-apps.folder'
          })
        });
        if (!createRootRes.ok) return apunta(window.t('crear la carpeta Odinote', 'creating the Odinote folder'), createRootRes);
        const createRootData = await createRootRes.json();
        rootFolderId = createRootData.id;
      }

      if (!rootFolderId) return null;

      // 2. Obtener o crear la carpeta del proyecto dentro de "Odinote".
      // Primero probamos el id guardado (sobrevive a renombres del proyecto).
      let projFolderId = '';
      const storedFolderId = localStorage.getItem(`odinote.gdrive_folder_${projectId}`);
      if (storedFolderId) {
        const checkRes = await driveGet(`https://www.googleapis.com/drive/v3/files/${storedFolderId}?fields=id,trashed`);
        if (checkRes && checkRes.ok) {
          const checkData = await checkRes.json();
          if (!checkData.trashed) projFolderId = checkData.id;
        }
      }

      if (!projFolderId) {
        pasoActual = window.t('buscar la carpeta del proyecto', 'finding the project folder');
        const searchProjFolderUrl = `https://www.googleapis.com/drive/v3/files?q=name='${encodeURIComponent(safeName)}' and '${rootFolderId}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false&fields=files(id)`;
        const searchProjFolderRes = await driveGet(searchProjFolderUrl);
        if (!searchProjFolderRes) return null;
        if (!searchProjFolderRes.ok) return apunta(pasoActual, searchProjFolderRes);
        const searchProjFolderData = await searchProjFolderRes.json();

        if (searchProjFolderData.files && searchProjFolderData.files.length > 0) {
          projFolderId = searchProjFolderData.files[0].id;
        } else {
          const createProjFolderRes = await fetch('https://www.googleapis.com/drive/v3/files', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              name: projectName,
              mimeType: 'application/vnd.google-apps.folder',
              parents: [rootFolderId]
            })
          });
          if (!createProjFolderRes.ok) return apunta(window.t('crear la carpeta del proyecto', 'creating the project folder'), createProjFolderRes);
          const createProjFolderData = await createProjFolderRes.json();
          projFolderId = createProjFolderData.id;
        }
      }

      if (!projFolderId) return null;

      // Guardar el ID de la carpeta del proyecto en localStorage para las subidas de imagenes
      localStorage.setItem(`odinote.gdrive_folder_${projectId}`, projFolderId);

      // 3. Buscar si ya existe "canvas_state.json" en esa carpeta
      pasoActual = window.t('buscar el archivo del proyecto', 'finding the project file');
      const searchFileUrl = `https://www.googleapis.com/drive/v3/files?q=name='canvas_state.json' and '${projFolderId}' in parents and trashed=false&fields=files(id)`;
      const fileSearchRes = await driveGet(searchFileUrl);
      if (!fileSearchRes) return null;
      if (!fileSearchRes.ok) return apunta(pasoActual, fileSearchRes);
      const fileSearchData = await fileSearchRes.json();
      let fileId = '';

      const syncedAtISO = new Date().toISOString();
      const projectDataContent = JSON.stringify({
        projectId,
        name: project.name,
        emoji: project.emoji || '🗒️',
        cover: project.cover || '',
        isPublic: !!project.isPublic,
        shareToken: project.shareToken || null,
        collaborators: project.collaborators || [],
        canvases: collectProjectCanvases(canvasesData, projectId),
        syncedAt: syncedAtISO
      });

      if (fileSearchData.files && fileSearchData.files.length > 0) {
        fileId = fileSearchData.files[0].id;
        // Actualizar canvas_state.json
        const updateUrl = `https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=media`;
        const updateRes = await fetch(updateUrl, {
          method: 'PATCH',
          headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Content-Type': 'application/json'
          },
          body: projectDataContent
        });
        if (!updateRes.ok) return apunta(window.t('guardar el archivo del proyecto', 'saving the project file'), updateRes);
      } else {
        // Crear canvas_state.json
        const boundary = '-------314159265358979323846';
        const delimiter = `\r\n--${boundary}\r\n`;
        const closeDelim = `\r\n--${boundary}--`;
        
        const metadata = {
          name: 'canvas_state.json',
          mimeType: 'application/json',
          parents: [projFolderId]
        };

        const multipartBody = 
          delimiter +
          'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
          JSON.stringify(metadata) +
          delimiter +
          'Content-Type: application/json\r\n\r\n' +
          projectDataContent +
          closeDelim;

        const createUrl = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart';
        const createRes = await fetch(createUrl, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Content-Type': `multipart/related; boundary=${boundary}`
          },
          body: multipartBody
        });
        if (!createRes.ok) return apunta(window.t('crear el archivo del proyecto', 'creating the project file'), createRes);
      }
      // Registrar qué versión quedó en Drive: es la referencia para saber si hay
      // cambios locales pendientes o si lo remoto trae algo más nuevo
      setDriveSyncedAtLS(projectId, Date.parse(syncedAtISO));
      return projFolderId;
    } catch (err) {
      console.error('Error synchronizing project file to Google Drive:', err);
      if (F) falloDriveRef.current = F.deExcepcion(pasoActual, err);
      return null;
    } finally {
      // Al registro (el del escritorio lo recoge): sin esto, de un fallo en
      // casa de otro no quedaba ni rastro.
      if (falloDriveRef.current) console.warn('[DRIVE] La subida falló:', JSON.stringify(falloDriveRef.current));
      setTimeout(() => setIsSyncingDrive(false), 800);
    }
  };

  // (La subida de medios vive ahora en window.OdiDrive.syncProjectMedia — src/drive.js —
  // con subida reanudable sin límite de tamaño y cubierta por tests.)

  // Aplica al estado las URLs de Drive que reemplazan a los medios locales.
  // Devuelve true si hubo algo que aplicar. Usado por el autosave y el botón ↻.
  const applyMediaReplacements = (replaced) => {
    if (!replaced || Object.keys(replaced).length === 0) return false;
    // La copia de la bóveda se queda como srcLocal: en este equipo sigue
    // cargando sin internet, y en otro esa ruta no existe y se usa la de la
    // nube. Antes solo lo hacían las fotos de la galería: una imagen, un
    // archivo o una tarjeta de columna olvidaban su archivo, y la caché local
    // bajaba otro igual al 'media' común (dos copias de cada una en el disco,
    // y «Abrir la carpeta» llevaba a la carpeta de Oddinote).
    const conCopiaLocal = (n, url) => {
      const local = typeof n.src === 'string' && (n.src.startsWith('media/') || n.src.startsWith('file:///')) ? n.src : n.srcLocal;
      return local ? { ...n, src: url, srcLocal: local } : { ...n, src: url };
    };
    setCanvases(prev => {
      const next = { ...prev };
      Object.keys(replaced).forEach(cid => {
        const canv = next[cid];
        if (!canv) return;
        next[cid] = {
          ...canv,
          items: (canv.items || []).map(it => {
            let updated = it;
            if (replaced[cid][it.id]) updated = conCopiaLocal(updated, replaced[cid][it.id]);
            if (updated.children && updated.children.some(ch => replaced[cid][`${it.id}::${ch.id}`])) {
              updated = {
                ...updated,
                children: updated.children.map(ch => replaced[cid][`${it.id}::${ch.id}`] ? conCopiaLocal(ch, replaced[cid][`${it.id}::${ch.id}`]) : ch)
              };
            }
            if (Array.isArray(updated.fotos) && updated.fotos.some(f => replaced[cid][`${it.id}::${f.id}`])) {
              updated = {
                ...updated,
                fotos: updated.fotos.map(f => replaced[cid][`${it.id}::${f.id}`] ? conCopiaLocal(f, replaced[cid][`${it.id}::${f.id}`]) : f)
              };
            }
            return updated;
          })
        };
      });
      return next;
    });
    // El próximo autosave debe subir el JSON con las URLs nuevas sin esperar el throttle
    lastGoogleDriveSyncTimeRef.current = 0;
    return true;
  };

  const syncProjectsFromGoogleDrive = async (accessToken) => {
    if (!accessToken) return;
    try {
      const headers = { 'Authorization': `Bearer ${accessToken}` };

      // 1. Buscar TODOS los canvas_state.json accesibles con UNA sola búsqueda.
      // Esto cubre tanto los proyectos de la carpeta Odinote propia como los
      // proyectos que otros usuarios COMPARTIERON contigo: las carpetas
      // compartidas no viven dentro de tu carpeta Odinote, así que la búsqueda
      // anterior (raíz → subcarpetas) jamás las encontraba y las invitaciones
      // no servían de nada.
      const searchUrl = `https://www.googleapis.com/drive/v3/files?q=name='canvas_state.json' and trashed=false&fields=files(id,parents)&pageSize=100`;
      const searchRes = await fetch(searchUrl, { headers });
      if (searchRes.status === 401) { invalidateDriveSession(); return; }
      if (!searchRes.ok) return;
      const searchData = await searchRes.json();
      if (!searchData.files || searchData.files.length === 0) return;

      let hasImportedAny = false;
      const importedProjects = [];
      const importedCanvases = {};
      const seenProjects = new Set();

      for (const file of searchData.files) {
        const folderId = (file.parents && file.parents[0]) || null;

        // 2. Descargar "canvas_state.json"
        const downloadUrl = `https://www.googleapis.com/drive/v3/files/${file.id}?alt=media`;
        const downloadRes = await fetch(downloadUrl, { headers });
        if (!downloadRes.ok) continue;
        const projJSON = await downloadRes.json();

        if (projJSON && projJSON.projectId) {
          const pid = projJSON.projectId;
          if (seenProjects.has(pid)) continue;
          seenProjects.add(pid);
          const remoteTs = Date.parse(projJSON.syncedAt || '') || 0;
          const lastSynced = getDriveSyncedAt(pid);
          const localEdited = getLocalEditedAt(pid);

          if (folderId) localStorage.setItem(`odinote.gdrive_folder_${pid}`, folderId);

          // Nada nuevo en Drive desde la última sincronización: no tocar lo local
          if (remoteTs && remoteTs <= lastSynced) {
            console.log(`[DRIVE] Import ${pid}: sin cambios remotos (remoto ${remoteTs} <= visto ${lastSynced})`);
            continue;
          }
          // Hay ediciones locales posteriores a lo que trae Drive: lo local manda
          // (se subirá en el próximo guardado o con el botón de sincronizar)
          if (localEdited > lastSynced && localEdited >= remoteTs) {
            console.log(`[DRIVE] Import ${pid}: lo local es más nuevo (local ${localEdited} >= remoto ${remoteTs}), no se pisa`);
            continue;
          }

          console.log(`[DRIVE] Import ${pid}: aplicando versión remota (remoto ${remoteTs} > visto ${lastSynced})`);
          hasImportedAny = true;
          setDriveSyncedAtLS(pid, remoteTs || Date.now());

          const projectMetaData = {
            id: projJSON.projectId,
            name: projJSON.name,
            emoji: projJSON.emoji || '🗒️',
            cover: projJSON.cover || 'var(--bg-card, #FFFFFF)',
            isPublic: projJSON.isPublic !== false,
            shareToken: projJSON.shareToken || null,
            collaborators: projJSON.collaborators || [],
            useGoogleDrive: true,
            items: Object.keys(projJSON.canvases || {}).length,
            updated: { en: 'Synced', es: 'Sincronizado' }
          };
          importedProjects.push(projectMetaData);

          Object.assign(importedCanvases, projJSON.canvases);
        }
      }

      if (hasImportedAny) {
        setProjects(prev => {
          const next = [...prev];
          importedProjects.forEach(ip => {
            const idx = next.findIndex(p => p.id === ip.id);
            if (idx !== -1) {
              // Conservamos lo local que Drive no conoce (favorito, papelera)
              next[idx] = { ...next[idx], ...ip, starred: next[idx].starred, deleted: next[idx].deleted };
            } else {
              next.push({ ...ip, starred: false });
            }
          });
          return next;
        });

        driveImportRef.current = true;
        // srcLocal no viaja a Drive (es de este equipo): sin conservarlo, cada
        // proyecto que llegaba de Drive volvía a bajar todas sus imágenes.
        // Se queda el de aquí si el nodo sigue apuntando a lo mismo.
        const conservaCopias = (antes, nuevo) => {
          if (!antes || !nuevo || !Array.isArray(nuevo.items)) return nuevo;
          const viejos = new Map((antes.items || []).map(i => [i.id, i]));
          const una = (v, n) => (v && !n.srcLocal && v.srcLocal && v.src === n.src) ? { ...n, srcLocal: v.srcLocal } : n;
          const lista = (vs, ns) => {
            if (!Array.isArray(ns) || !Array.isArray(vs)) return ns;
            const m = new Map(vs.map(x => [x.id, x]));
            return ns.map(x => una(m.get(x.id), x));
          };
          return {
            ...nuevo,
            items: nuevo.items.map(n => {
              const v = viejos.get(n.id);
              if (!v) return n;
              let out = una(v, n);
              if (Array.isArray(n.children)) out = { ...out, children: lista(v.children, n.children) };
              if (Array.isArray(n.fotos)) out = { ...out, fotos: lista(v.fotos, n.fotos) };
              return out;
            })
          };
        };
        setCanvases(prev => {
          const next = { ...prev };
          Object.keys(importedCanvases).forEach(cid => { next[cid] = conservaCopias(prev[cid], importedCanvases[cid]); });
          return next;
        });

        window.showToast && window.showToast(window.t('¡Proyectos sincronizados desde Google Drive!', 'Projects synchronized from Google Drive!'));
      }
    } catch (err) {
      console.error('Error auto-syncing projects from Google Drive:', err);
    }
  };

  // persist — debounced so IndexedDB/Vault writes don't run on every single keystroke/drag frame.
  useEffectApp(() => {
    if (loading) return;
    if (ignoreNextPersistRef.current) {
      ignoreNextPersistRef.current = false;
      return;
    }
    // Ahora mismo nadie enciende esta bandera: la encendía el escuchador de
    // Firestore que se quitó por peligroso. Se queda puesta a propósito, porque
    // es justo el freno que necesitará lo que venga a sustituirlo — un cambio
    // que llega de fuera no debe rebotar de vuelta como si fuera tuyo.
    if (isIncomingRemoteChangeRef.current) {
      isIncomingRemoteChangeRef.current = false;
      return;
    }
    // Se espera un momento de calma (400 ms), pero no para siempre: quien no
    // para de editar tampoco puede pasar más de 2 s sin que se guarde. Antes
    // cada cambio volvía a poner el reloj a cero y una ráfaga larga no llegaba
    // al disco hasta que se paraba (lo encontró un bot de pruebas).
    if (!guardadoPendienteDesdeRef.current) guardadoPendienteDesdeRef.current = Date.now();
    const esperaGuardado = Math.max(0, Math.min(400, 2000 - (Date.now() - guardadoPendienteDesdeRef.current)));
    const id = setTimeout(async () => {
      guardadoPendienteDesdeRef.current = 0;
      // 0. Marca de edición local: solo cuando los canvases realmente cambiaron
      // y el cambio no vino de una importación de Drive
      if (lastSeenCanvasesRef.current === null) {
        lastSeenCanvasesRef.current = canvases;
      } else if (canvases !== lastSeenCanvasesRef.current) {
        const wasImport = driveImportRef.current;
        driveImportRef.current = false;
        lastSeenCanvasesRef.current = canvases;
        if (!wasImport && view.projectId) markLocalEditedAt(view.projectId);
      }

      // 1. Guardado Local (IndexedDB / Vault) — aislado para que un fallo aquí
      // no impida que la sincronización con Drive (sección 3) se ejecute
      try {
        if (vaultPath && window.electronAPI) {
          const cleanCanvases = await saveBase64MediaLocally(canvases, vaultPath);
          window.electronAPI.writeVault(vaultPath, sinCamposDelMomento({ view, lang, theme, projects, canvases: cleanCanvases, templatesVersion: 3 }), carpetasProyecto);
        } else {
          saveStateToDB({ view, lang, theme, projects, canvases, templatesVersion: 3 });
        }
      } catch (err) {
        console.error('[SAVE] Local save failed:', err);
      }

      // 2. Aquí subía el proyecto a Firestore (colección `workspaces`).
      //
      // QUITADO, y no por limpieza: hacía dos cosas graves.
      //
      // Mandaba `canvases` ENTERO —todos tus proyectos, también los privados—
      // metido en un documento con el nombre de UNO solo, el que estuvieras
      // compartiendo. Cualquiera invitado a ese proyecto podía leer el resto
      // de tu trabajo. Compartir un tablero no puede significar entregar todo
      // lo demás.
      //
      // Y su pareja, el escuchador que había más abajo, hacía lo simétrico al
      // recibirlo: `setCanvases(data.canvases)`, o sea sustituir el estado
      // entero por lo que trajera el documento. Eso borra del disco todos los
      // proyectos que no vinieran dentro.
      //
      // Hoy las reglas de firestore.rules no dejan escribir fuera de `salas`,
      // así que esto fallaba en silencio; pero unas reglas viejas publicadas
      // en el servidor bastaban para armarlo. No se deja una cosa así apoyada
      // en que la puerta de al lado siga cerrada.
      //
      // Lo que viene a sustituirlo se diseña al revés: un documento POR
      // proyecto con solo los lienzos de ese proyecto, y al recibir se fusiona
      // con OdiSync (nodo a nodo, como las sesiones en vivo) en lugar de pisar.
      //
      // 2 bis. Modo instantáneo (apagado de fábrica, se enciende por proyecto).
      if (firestoreDB && window.OdiNube && view.projectId) {
        const activeProj = projects.find(p => p.id === view.projectId);
        const yo = firebase.auth().currentUser;
        if (activeProj && activeProj.sincroInstantanea && yo && userProfile) {
          const ahora = Date.now();
          const lienzos = window.OdiNube.soloDelProyecto(canvases, view.projectId);
          if (!window.OdiNube.cabe(lienzos)) {
            // Pasarse del mega no da un aviso suave: da un error que tira la
            // subida entera. Mejor decirlo una vez y seguir guardando en Drive.
            const ultimo = window._odiAvisoTope || 0;
            if (ahora - ultimo > 300000) {
              window._odiAvisoTope = ahora;
              showToast(window.t(
                'Este proyecto es demasiado grande para la sincronización instantánea. Se sigue guardando en tu Drive.',
                'This project is too large for instant sync. It is still being saved to your Drive.'
              ), 'error');
            }
          } else if (window.OdiNube.hayQueSubir(lienzos, acordadoNubeRef.current) &&
                     ahora - ultimaSubidaNubeRef.current > 2000) {
            // Espaciado a dos segundos: el plan gratuito son 20.000 escrituras
            // al día entre todo el mundo, y arrastrar un nodo genera cambios a
            // sesenta por segundo. Sin este freno se agota la cuota en minutos.
            ultimaSubidaNubeRef.current = ahora;
            const acordado = lienzos;
            firestoreDB.collection('proyectos').doc(view.projectId).set({
              dueno: yo.uid,
              correos: window.OdiNube.correosDe(activeProj, userProfile.email),
              raiz: view.projectId,
              lienzos,
              porUid: yo.uid,
              actualizadoEn: firebase.firestore.FieldValue.serverTimestamp(),
              version: 1,
            }, { merge: true })
              .then(() => { acordadoNubeRef.current = acordado; })
              .catch(err => console.warn('[NUBE] no se pudo subir:', err && err.message));
          }
        }
      }

      // 3. Sincronización real con Google Drive si está habilitado
      if (userProfile && view.projectId) {
        const activeProj = projects.find(p => p.id === view.projectId);
        if (activeProj && !(activeProj.isPublic || activeProj.isRemote || activeProj.useGoogleDrive)) {
          console.log(`[DRIVE] ${view.projectId} está Offline: no se sincroniza (ponlo Online para subirlo)`);
        }
        if (activeProj && (activeProj.isPublic || activeProj.isRemote || activeProj.useGoogleDrive)) {
          if (!userProfile.accessToken) {
            console.log('[DRIVE] Sin token de Drive: pulsa ↻ para renovarlo');
            const lastAlert = window.lastDriveScopeAlertTime || 0;
            const now = Date.now();
            // Aviso espaciado (5 min) para no ser molesto: el punto rojo del botón ↻
            // ya indica el estado de forma permanente y silenciosa
            if (now - lastAlert > 300000) {
              window.lastDriveScopeAlertTime = now;
              showToast(window.t('El acceso a Drive venció: presiona ↻ para renovarlo con un clic.', 'Drive access expired: press ↻ to renew it with one click.'), 'error');
            }
            return;
          }
          const now = Date.now();

          // 3.0 Primera sincronización: crear las carpetas en Drive antes de subir medios
          if (!localStorage.getItem(`odinote.gdrive_folder_${view.projectId}`)) {
            lastGoogleDriveSyncTimeRef.current = now;
            const createdFolder = await uploadToGoogleDriveReal(activeProj, canvases, userProfile.accessToken);
            if (!createdFolder) return;
          }

          // 3.1 Escaneo y subida de medios locales (base64 o archivos del Vault) a Drive.
          // Toda la lógica vive en window.OdiDrive (src/drive.js), cubierta por tests
          // con la API simulada. Usa subida reanudable: el multipart anterior tenía
          // un límite de 5 MB y fallaba en silencio con imágenes grandes.
          // Guardia contra escaneos simultáneos (subirían los mismos archivos dos veces)
          if (window._odiMediaScanBusy) return;
          window._odiMediaScanBusy = true;
          try {
          setIsSyncingDrive(true);
          const mediaResult = await window.OdiDrive.syncProjectMedia({
            canvases,
            projectId: view.projectId,
            folderId: localStorage.getItem(`odinote.gdrive_folder_${view.projectId}`),
            accessToken: userProfile.accessToken,
            resolveSrc: window.resolveMediaSrc,
            log: (m) => console.log('[DRIVE] ' + m)
          });
          if (mediaResult.authError === 401) { invalidateDriveSession(); return; }
          if (mediaResult.authError === 403) { notifyDriveBlocked({ status: 403, reason: '' }); return; }
          if (mediaResult.attempted > mediaResult.uploaded) {
            console.warn(`[DRIVE] ${mediaResult.attempted - mediaResult.uploaded} medios no se pudieron subir (ver líneas anteriores)`);
          }
          if (applyMediaReplacements(mediaResult.replaced)) {
            showToast(window.t('Imágenes y archivos del proyecto subidos a Google Drive.', 'Project images and files uploaded to Google Drive.'));
            return;
          }
          } finally {
            window._odiMediaScanBusy = false;
            setTimeout(() => setIsSyncingDrive(false), 800);
          }

          // 3.2 Sincronización del archivo JSON del proyecto a Google Drive,
          // solo si hay ediciones locales que Drive aún no tiene
          if (getLocalEditedAt(view.projectId) > getDriveSyncedAt(view.projectId) &&
              now - lastGoogleDriveSyncTimeRef.current > 10000) {
            lastGoogleDriveSyncTimeRef.current = now;
            console.log(`[DRIVE] Subiendo canvas_state.json de ${view.projectId} (ediciones locales pendientes)`);
            uploadToGoogleDriveReal(activeProj, canvases, userProfile.accessToken)
              .then(ok => console.log(`[DRIVE] canvas_state.json de ${view.projectId}: ${ok ? 'subido' : 'FALLO'}`));
          }
        }
      }
    }, esperaGuardado);
    return () => clearTimeout(id);
  }, [view, lang, theme, projects, canvases, loading, vaultPath]);

  // Aquí escuchaba Firestore para traer los cambios del otro en tiempo real.
  //
  // QUITADO junto con la escritura que lo alimentaba (ver el punto 2 del
  // guardado, más arriba). La línea del delito era esta:
  //
  //     if (data.canvases) setCanvases(cleanCanvases(data.canvases));
  //
  // `setCanvases` sustituye el estado ENTERO, y el estado entero son todos tus
  // proyectos. Aplicar ahí un documento que solo contiene los lienzos de UNO
  // borra todos los demás — y cuatrocientos milisegundos después el guardado
  // automático escribe ese estado vacío en el disco. Un solo mensaje del otro
  // lado y se acabó.
  //
  // No basta con colar un merge aquí: el problema es de forma. Lo que lo
  // sustituya tiene que (1) subir solo los lienzos del proyecto compartido y
  // (2) al recibir, calcular qué cambió respecto a la última versión vista y
  // aplicar SOLO eso, con OdiSync, igual que las sesiones en vivo. Así dos
  // personas tocando cosas distintas no se borran el trabajo, y lo que no
  // viene en el documento sencillamente no se toca.
  //
  // Eso es exactamente lo que hace lo de abajo, con la fusión en src/nube.js.
  useEffectApp(() => {
    if (!firestoreDB || !window.OdiNube || !view.projectId) return;
    const activeProj = projects.find(p => p.id === view.projectId);
    if (!activeProj || !activeProj.sincroInstantanea) return;
    const yo = firebase.auth().currentUser;
    if (!yo) return;

    const off = firestoreDB.collection('proyectos').doc(view.projectId).onSnapshot((doc) => {
      if (!doc.exists) return;
      const data = doc.data();
      if (!data || !data.lienzos) return;
      // Lo que acabo de mandar yo vuelve rebotado: no se aplica.
      if (data.porUid === yo.uid) { acordadoNubeRef.current = data.lienzos; return; }

      setCanvases(prev => {
        const r = window.OdiNube.fusiona({
          locales: prev,
          ultimoRemoto: acordadoNubeRef.current,
          remoto: data.lienzos,
          raiz: view.projectId,
        });
        // Se apunta la foto del otro lado ANTES de nada: es contra ella contra
        // la que se comparará la próxima, y también lo que evita que este
        // mismo cambio salga ahora de vuelta hacia quien lo mandó.
        acordadoNubeRef.current = data.lienzos;
        return r.cambio ? r.lienzos : prev;
      });
    }, (err) => {
      // Lo más probable es que las reglas no estén publicadas todavía.
      console.warn('[NUBE] no se pudo escuchar el proyecto:', err && err.message);
    });

    return () => off();
  }, [view.projectId, projects, userProfile]);

  // Al cerrar la ventana del escritorio: guardar lo último y avisar (main.js
  // espera este «listo» antes de cerrar). Lee el estado de una referencia
  // para no reenganchar el oyente en cada cambio.
  const paraCerrarRef = React.useRef(null);
  paraCerrarRef.current = { view, lang, theme, projects, canvases, vaultPath, loading, carpetas: carpetasProyecto };
  useEffectApp(() => {
    const api = window.electronAPI;
    if (!api || !api.alCerrar || !api.listoParaCerrar) return;
    return api.alCerrar(async () => {
      const e = paraCerrarRef.current || {};
      try {
        if (!e.loading && e.vaultPath) {
          // El mapa de carpetas de AHORA, no el del primer render: con uno viejo
          // los proyectos nuevos se quedaban sin carpeta.
          await api.writeVault(e.vaultPath, sinCamposDelMomento({ view: e.view, lang: e.lang, theme: e.theme, projects: e.projects, canvases: e.canvases, templatesVersion: 3 }), e.carpetas);
        } else if (!e.loading) {
          await saveStateToDB({ view: e.view, lang: e.lang, theme: e.theme, projects: e.projects, canvases: e.canvases, templatesVersion: 3 });
        }
      } catch (err) {
        console.error('[SAVE] al cerrar:', err);
      }
      api.listoParaCerrar();
    });
  }, []);

  // Flush immediately on tab close / window unload so no pending change is lost
  useEffectApp(() => {
    if (loading) return;
    const flush = () => {
      if (vaultPath && window.electronAPI) {
        window.electronAPI.writeVault(vaultPath, sinCamposDelMomento({ view, lang, theme, projects, canvases, templatesVersion: 3 }), carpetasProyecto);
      } else {
        saveStateToDB({ view, lang, theme, projects, canvases, templatesVersion: 3 });
      }
    };
    window.addEventListener('beforeunload', flush);
    return () => window.removeEventListener('beforeunload', flush);
  }, [view, lang, theme, projects, canvases, loading, vaultPath]);

  const openLocalVault = async () => {
    if (!window.electronAPI) return;
    const path = await window.electronAPI.selectFolder();
    if (!path) return;
    
    setLoading(true);
    if (window.electronAPI.setVaultPath) {
      await window.electronAPI.setVaultPath(path);
    }
    localStorage.setItem('odinote.vault_path', path);
    setVaultPath(path);
    
    try {
      const vaultState = await window.electronAPI.readVault(path);
      if (vaultState) {
        const migrated = olvidaPrestados(migrateTemplates(vaultState));
        ignoreNextPersistRef.current = true;
        if (migrated.view) setView(migrated.view);
        if (migrated.lang) setLang(migrated.lang);
        if (migrated.theme) setTheme(migrated.theme);
        if (migrated.projects) setProjects(migrated.projects);
        if (migrated.canvases) setCanvases(cleanCanvases(migrated.canvases));
      } else {
        // If empty / new folder, initialize it with the current active state
        await window.electronAPI.writeVault(path, sinCamposDelMomento({ view, lang, theme, projects, canvases, templatesVersion: 3 }));
      }
    } catch (err) {
      // Que no se quede elegida: con la bóveda puesta y la lectura fallida, el
      // guardado automático escribía encima el estado vacío de la app.
      if (window.electronAPI.setVaultPath) await window.electronAPI.setVaultPath(null);
      localStorage.removeItem('odinote.vault_path');
      setVaultPath(null);
      alert(window.t('No se pudo leer la boveda seleccionada.', 'Could not read the selected vault.'));
    } finally {
      setLoading(false);
    }
  };

  const closeLocalVault = () => {
    setLoading(true);
    if (window.electronAPI && window.electronAPI.setVaultPath) {
      window.electronAPI.setVaultPath(null);
    }
    localStorage.removeItem('odinote.vault_path');
    setVaultPath(null);
    
    // Reload original browser IndexedDB state
    loadStateFromDB().then(dbState => {
      if (dbState) {
        const migrated = olvidaPrestados(migrateTemplates(dbState));
        ignoreNextPersistRef.current = true;
        if (migrated.view) setView(migrated.view);
        if (migrated.lang) setLang(migrated.lang);
        if (migrated.theme) setTheme(migrated.theme);
        if (migrated.projects) setProjects(migrated.projects);
        if (migrated.canvases) setCanvases(cleanCanvases(migrated.canvases));
      } else {
        setProjects(window.SAMPLE_PROJECTS);
        setCanvases(JSON.parse(JSON.stringify(window.INITIAL_CANVASES)));
      }
      setLoading(false);
    });
  };

  const openProject = (projectId) => {
    setCanvases(prev => {
      if (prev[projectId]) return prev;
      const proj = projects.find(p => p.id === projectId);
      return {
        ...prev,
        [projectId]: {
          title: proj ? proj.name : { es: 'Sin título', en: 'Untitled' },
          items: [], connectors: [],
        },
      };
    });
    setView({ kind: 'canvas', projectId });
  };

  const goHome = () => setView({ kind: 'home' });

  // Ctrl/Cmd+K abre el buscador global desde cualquier pantalla, incluso
  // escribiendo dentro de una nota: es el atajo estándar y se espera que
  // funcione siempre.
  useEffectApp(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        setSearchMode('goto');
        setSearchOpen(v => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ───── Enlaces entre nodos: el disparador "[[" ─────
  // Al escribir "[[" dentro de cualquier texto (nota, documento, comentario o
  // leyenda) se abre el mismo buscador, pero para ELEGIR DESTINO en vez de
  // navegar. Es el gesto de Obsidian, y reaprovecha el buscador entero.
  const linkAnchorRef = React.useRef(null);
  const savedSelectionRef = React.useRef(null);
  useEffectApp(() => {
    const onInput = (e) => {
      const el = e.target;
      if (!el || !el.isContentEditable) return;
      const sel = window.getSelection();
      if (!sel || !sel.anchorNode || sel.anchorNode.nodeType !== 3) return;
      const offset = sel.anchorOffset;
      if (offset < 2) return;
      if (sel.anchorNode.textContent.slice(offset - 2, offset) !== '[[') return;
      // Se recuerda dónde estaba el cursor para poder sustituir los corchetes
      // por el enlace cuando el usuario elija destino.
      linkAnchorRef.current = { kind: 'brackets', editor: el, node: sel.anchorNode, offset };
      setSearchMode('link');
      setSearchOpen(true);
    };
    document.addEventListener('input', onInput, true);
    return () => document.removeEventListener('input', onInput, true);
  }, []);

  // Puerta para la barra de formato, que vive en otro componente.
  useEffectApp(() => {
    window.odiStartLinkFromSelection = (range) => {
      const container = range.commonAncestorContainer;
      const el = (container.nodeType === 1 ? container : container.parentElement);
      linkAnchorRef.current = { kind: 'selection', range, editor: el };
      setSearchMode('link');
      setSearchOpen(true);
    };
    return () => { window.odiStartLinkFromSelection = null; };
  }, []);

  // Sustituye los "[[" por el enlace al nodo elegido.
  const insertLinkTo = (hit) => {
    const anchor = linkAnchorRef.current;
    linkAnchorRef.current = null;
    savedSelectionRef.current = null;
    if (!anchor || !hit) return;

    let range, editor, label;

    if (anchor.kind === 'selection') {
      // Desde el menú contextual: se envuelve el texto ya seleccionado, así que
      // el enlace conserva las palabras que el usuario escribió.
      range = anchor.range;
      if (!range) return;
      editor = (range.commonAncestorContainer.nodeType === 1
        ? range.commonAncestorContainer
        : range.commonAncestorContainer.parentElement);
      editor = editor && editor.closest('[contenteditable="true"]');
      if (!editor) return;
      label = range.toString();
      range.deleteContents();
    } else {
      // Desde "[[": se quitan los corchetes y se pone el nombre del destino.
      const { node, offset } = anchor;
      editor = anchor.editor;
      if (!editor || !node || !node.isConnected) return;
      if (node.textContent.slice(offset - 2, offset) !== '[[') return;
      // El nombre del nodo desde el principio, no el extracto con contexto:
      // ese traía el texto de alrededor de la coincidencia y el enlace salía
      // empezado por la mitad de una palabra.
      label = (hit.label || hit.snippet || '').replace(/^…/, '').replace(/…$/, '').trim() || window.t('nodo', 'node');
      range = document.createRange();
      range.setStart(node, offset - 2);
      range.setEnd(node, offset);
      range.deleteContents();
    }

    const frag = range.createContextualFragment(
      window.OdiLinks.makeLinkHtml({ itemId: hit.itemId, canvasId: hit.canvasId, text: label }) +
      (anchor.kind === 'selection' ? '' : '&nbsp;')
    );
    range.insertNode(frag);

    // Cursor detrás del enlace, y avisar para que se guarde el cambio
    const sel = window.getSelection();
    sel.removeAllRanges();
    const after = document.createRange();
    after.selectNodeContents(editor);
    after.collapse(false);
    sel.addRange(after);
    editor.focus();
    editor.dispatchEvent(new Event('input', { bubbles: true }));
  };

  // Pulsar un enlace lleva a su nodo, igual que un resultado del buscador.
  useEffectApp(() => {
    const onClick = (e) => {
      const a = e.target && e.target.closest && e.target.closest('a.odi-link');
      if (!a) return;
      e.preventDefault();
      e.stopPropagation();
      const itemId = a.getAttribute(window.OdiLinks.NODE_ATTR);
      const canvasId = a.getAttribute(window.OdiLinks.CANVAS_ATTR);
      if (!itemId) return;
      // Se localiza el destino para saber su proyecto y por dónde bajar
      const target = window.OdiSearch.locate({ projects, canvases, itemId, canvasId, lang });
      if (target) goToSearchHit(target);
      else showToast(window.t('Ese nodo ya no existe.', 'That node no longer exists.'), 'error');
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [projects, canvases, lang]);

  // Ir a un resultado: abrir su proyecto y pasarle al lienzo por dónde bajar.
  // El nonce hace que dos saltos seguidos al MISMO nodo se distingan, para que
  // el segundo también resalte en vez de quedarse mudo.
  const goToSearchHit = (hit) => {
    if (!hit) return;
    setJumpTarget({ ...hit, nonce: Date.now() });
    setView(v => (v.kind === 'canvas' && v.projectId === hit.projectId)
      ? v
      : { kind: 'canvas', projectId: hit.projectId });
  };

  const createProject = (project) => {
    setProjects(p => [project, ...p]);
    setCanvases(prev => ({
      ...prev,
      [project.id]: { title: project.name, items: [], connectors: [] },
    }));
  };

  const renameProject = (projectId, newName, newEmoji, newCover) => {
    setProjects(p => p.map(x => x.id === projectId ? { ...x, name: { es: newName, en: newName }, emoji: newEmoji, cover: newCover } : x));
    setCanvases(prev => {
      if (!prev[projectId]) return prev;
      return {
        ...prev,
        [projectId]: {
          ...prev[projectId],
          title: { es: newName, en: newName }
        }
      };
    });
  };

  // Soft delete → moves the project to the Trash (recoverable). Canvas data is kept.
  const deleteProject = (projectId) => {
    setProjects(p => p.map(x => x.id === projectId ? { ...x, deleted: true, starred: false } : x));
  };

  const restoreProject = (projectId) => {
    setProjects(p => p.map(x => x.id === projectId ? { ...x, deleted: false } : x));
  };

  // ── Carpetas de la pantalla de inicio ──
  //
  // Una carpeta no es un objeto que se guarde en ninguna parte: es el nombre
  // que lleva escrito el propio proyecto. Por eso agrupar no toca ni la
  // sincronización, ni Google Drive, ni dónde vive ningún archivo — el campo
  // viaja dentro del proyecto como el nombre o el color de la portada.
  // El color de una carpeta va igual: en cada proyecto de dentro
  // (carpetaColor). Quien entra se lleva el de la carpeta; quien sale, ninguno.
  const colorDeLaCarpeta = (lista, nombre) => {
    if (!nombre) return null;
    const con = lista.find(x => String(x.carpeta || '').trim() === nombre && x.carpetaColor);
    return con ? con.carpetaColor : null;
  };
  const setProjectFolder = (projectId, carpeta) => {
    const limpio = String(carpeta || '').trim();
    setProjects(p => {
      const color = colorDeLaCarpeta(p, limpio);
      return p.map(x => x.id === projectId ? { ...x, carpeta: limpio || null, carpetaColor: color } : x);
    });
  };

  // Varios de golpe, en un solo cambio de estado: llamando al de arriba en
  // bucle se repintaba la pantalla entera una vez por proyecto.
  const setProjectFolderMany = (ids, carpeta) => {
    const limpio = String(carpeta || '').trim() || null;
    const cuales = new Set(ids || []);
    if (!cuales.size) return;
    setProjects(p => {
      const color = colorDeLaCarpeta(p, limpio);
      return p.map(x => (cuales.has(x.id) ? { ...x, carpeta: limpio, carpetaColor: color } : x));
    });
  };

  // Ponerle color a una carpeta es ponérselo a todos los proyectos de dentro.
  const colorFolder = (nombre, color) => {
    const de = String(nombre || '').trim();
    if (!de) return;
    setProjects(p => p.map(x => (String(x.carpeta || '').trim() === de ? { ...x, carpetaColor: color || null } : x)));
  };

  const renameFolder = (viejo, nuevo) => {
    const de = String(viejo || '').trim(), a = String(nuevo || '').trim();
    if (!de || !a || de === a) return;
    setProjects(p => p.map(x => (String(x.carpeta || '').trim() === de ? { ...x, carpeta: a } : x)));
  };

  // Quitar la carpeta NO borra ni un proyecto: vuelven a quedar sueltos.
  const removeFolder = (nombre) => {
    const de = String(nombre || '').trim();
    if (!de) return;
    setProjects(p => p.map(x => (String(x.carpeta || '').trim() === de ? { ...x, carpeta: null, carpetaColor: null } : x)));
  };

  const toggleStarProject = (projectId) => {
    setProjects(p => p.map(x => x.id === projectId ? { ...x, starred: !x.starred } : x));
  };

  const togglePublicProject = (projectId) => {
    if (!userProfile) {
      // Cerrar la de compartir antes de pedir la sesión: las dos ventanas
      // están al mismo nivel, así que la de iniciar sesión aparecía DETRÁS y
      // parecía que el botón no hacía nada.
      setSharingModalOpen(false);
      setUserModalOpen(true);
      return;
    }
    const target = projects.find(x => x.id === projectId);
    if (!target) return;

    // Poner offline siempre está permitido
    if (target.isPublic) {
      setProjects(p => p.map(x => x.id === projectId ? { ...x, isPublic: false, shareToken: null } : x));
      return;
    }

    // Poner online: primero se sube a Drive y SOLO si la subida fue real se marca
    // como online. Un puesto "online" sin datos en la nube sería falso.
    if (!userProfile.accessToken) {
      showToast(window.t('Google Drive no está autorizado, el proyecto se queda offline. Cierra e inicia sesión de nuevo.', 'Google Drive is not authorized, the project stays offline. Sign out and sign in again.'), 'error');
      return;
    }
    // Poner online ES guardarlo en tu Drive. Eran dos interruptores separados y
    // eso no tenía sentido: sin Drive, un invitado ve la estructura pero no las
    // imágenes ni los audios, porque esos archivos no salen de tu disco. Ahora
    // es una sola decisión, con la advertencia delante y no escondida.
    const aviso = window.t(
      'Al poner este proyecto online se guarda en TU Google Drive, en la carpeta "Odinote".\n\n' +
      '· Las imágenes y audios ocupan espacio de tus 15 GB gratuitos de Google.\n' +
      '· Es lo que permite que quien invites vea las imágenes, y no solo los recuadros.\n' +
      '· Puedes ponerlo offline cuando quieras: se deja de subir y lo que ya está sigue en tu Drive.\n\n' +
      '¿Seguimos?',
      'Putting this project online saves it in YOUR Google Drive, in the "Odinote" folder.\n\n' +
      '· Images and audio take space from your 15 GB of free Google storage.\n' +
      '· It is what lets the people you invite see the images, not just empty frames.\n' +
      '· You can take it offline whenever you like: nothing more is uploaded and what is there stays in your Drive.\n\n' +
      'Go ahead?'
    );
    window.customConfirm(aviso).then((acepta) => {
      if (!acepta) return;
      ponOnlineDeVerdad(projectId, target);
    });
  };

  const ponOnlineDeVerdad = (projectId, target) => {
    const nextToken = `odi-tok-${Math.random().toString(36).substr(2, 9)}-${Math.random().toString(36).substr(2, 9)}`;
    showToast(window.t('Subiendo el proyecto a Google Drive...', 'Uploading the project to Google Drive...'));
    uploadToGoogleDriveReal({ ...target, isPublic: true, shareToken: nextToken }, canvases, userProfile.accessToken)
      .then(folderId => {
        // Cuántos lo consiguen y cuántos no. Sin esto, que alguien no pueda
        // poner su espacio online solo se sabe si se molesta en escribir a
        // GitHub — y casi nadie lo hace.
        window.odiTrack && window.odiTrack('poner_online', { resultado: folderId ? 'ok' : 'fallo' });
        if (folderId) {
          // Online y Drive van juntos: es lo que se acaba de aceptar.
          setProjects(p => p.map(x => x.id === projectId ? { ...x, isPublic: true, useGoogleDrive: true, shareToken: nextToken } : x));
          showToast(window.t(`"${projectNameString(target.name)}" ya está online, guardado en tu Google Drive (carpeta Odinote).`, `"${projectNameString(target.name)}" is now online, saved to your Google Drive (Odinote folder).`));
        } else {
          // Con el porqué (OdiDriveFallos): el aviso de siempre no dejaba saber
          // si faltaba el permiso, caducó la sesión o no había conexión.
          const F = window.OdiDriveFallos;
          showToast(F ? F.explica(falloDriveRef.current)
            : window.t('No se pudo subir a Google Drive: el proyecto se queda offline.', 'Could not upload to Google Drive: the project stays offline.'), 'error');
        }
      });
  };

  // Sincronización manual con Drive: sube el proyecto activo (si está online)
  // y luego baja lo que haya nuevo en la nube. Es el botón de "refrescar".
  const manualDriveRefresh = async () => {
    if (!userProfile) {
      setUserModalOpen(true);
      return;
    }
    if (!userProfile.accessToken) {
      // Renovación directa: pulsar ↻ sin token válido lanza el flujo de Google
      // al instante (sin selector de cuenta), en vez de solo mostrar un aviso
      showToast(window.t('Renovando el acceso a Google Drive...', 'Renewing Google Drive access...'));
      startGoogleAuthFlow(true);
      return;
    }
    showToast(window.t('Sincronizando con Google Drive...', 'Syncing with Google Drive...'));
    setIsSyncingDrive(true);
    try {
      // 1. Bajar primero lo que haya nuevo en Drive (la importación ya compara
      // marcas de tiempo, así que nunca pisa ediciones locales más recientes)
      await syncProjectsFromGoogleDrive(userProfile.accessToken);

      // 2. Si estamos dentro de un proyecto online, subir también sus medios
      // locales (imágenes/audio) — es la sincronización completa garantizada
      let uploadedMedia = 0;
      let mediaReplaced = false;
      if (view.projectId) {
        const activeProj = projects.find(p => p.id === view.projectId);
        if (activeProj && (activeProj.isPublic || activeProj.useGoogleDrive)) {
          let folderId = localStorage.getItem(`odinote.gdrive_folder_${view.projectId}`);
          if (!folderId) {
            folderId = await uploadToGoogleDriveReal(activeProj, canvases, userProfile.accessToken);
          }
          if (folderId && !window._odiMediaScanBusy) {
            window._odiMediaScanBusy = true;
            try {
              const mediaResult = await window.OdiDrive.syncProjectMedia({
                canvases,
                projectId: view.projectId,
                folderId,
                accessToken: userProfile.accessToken,
                resolveSrc: window.resolveMediaSrc,
                log: (m) => console.log('[DRIVE] ' + m)
              });
              if (mediaResult.authError === 401) { invalidateDriveSession(); return; }
              if (mediaResult.authError === 403) { notifyDriveBlocked({ status: 403, reason: '' }); return; }
              uploadedMedia = mediaResult.uploaded;
              mediaReplaced = applyMediaReplacements(mediaResult.replaced);
              if (mediaResult.attempted > mediaResult.uploaded) {
                showToast(window.t(`${mediaResult.attempted - mediaResult.uploaded} archivos no se pudieron subir (detalles en la consola).`, `${mediaResult.attempted - mediaResult.uploaded} files could not be uploaded (details in console).`), 'error');
              }
            } finally {
              window._odiMediaScanBusy = false;
            }
          }
        } else if (activeProj) {
          console.log(`[DRIVE] ${view.projectId} está Offline: el botón de sincronizar no lo sube (ponlo Online primero)`);
        }
      }

      // 3. Subir TODOS los proyectos online que tengan cambios locales pendientes.
      // Si acabamos de reemplazar medios del proyecto actual, su JSON lo subirá el
      // autosave con el estado ya actualizado (el `canvases` de aquí sería el viejo).
      const onlineProjects = projects.filter(p => (p.isPublic || p.useGoogleDrive) && !p.deleted);
      for (const p of onlineProjects) {
        if (p.id === view.projectId && mediaReplaced) continue;
        if (getLocalEditedAt(p.id) > getDriveSyncedAt(p.id)) {
          await uploadToGoogleDriveReal(p, canvases, userProfile.accessToken);
        }
      }
      showToast(uploadedMedia > 0
        ? window.t(`Sincronización completada: ${uploadedMedia} archivos subidos a Drive.`, `Sync finished: ${uploadedMedia} files uploaded to Drive.`)
        : window.t('Sincronización con Google Drive completada.', 'Google Drive sync finished.'));
    } catch (err) {
      console.error('Manual Drive refresh failed:', err);
      showToast(window.t('La sincronización manual falló. Revisa tu conexión.', 'Manual sync failed. Check your connection.'), 'error');
    } finally {
      setTimeout(() => setIsSyncingDrive(false), 800);
    }
  };

  // Caché local de medios en el .exe: descarga a la bóveda (carpeta media/) los
  // medios alojados en la nube, para que el proyecto abra completo sin internet.
  // El src remoto se conserva (los demás dispositivos lo siguen usando); srcLocal
  // es el espejo local que la app de escritorio muestra con prioridad.
  useEffectApp(() => {
    if (!window.electronAPI || !window.electronAPI.downloadMediaToVault) return;
    if (!vaultPath || !view.projectId || loading) return;
    const t = setTimeout(async () => {
      if (window._odiLocalCacheBusy) return;
      window._odiLocalCacheBusy = true;
      try {
        const pages = collectProjectCanvases(canvases, view.projectId);
        const carpeta = carpetasProyecto[view.projectId] || null;
        const cached = {}; // { canvasId: { itemId | `${colId}::${childId}`: rutaLocal } }
        for (const cid of Object.keys(pages)) {
          for (const item of (pages[cid].items || [])) {
            const jobs = [[item.id, item]];
            (item.children || []).forEach(ch => jobs.push([`${item.id}::${ch.id}`, ch]));
            (Array.isArray(item.fotos) ? item.fotos : []).forEach(f => jobs.push([`${item.id}::${f.id}`, f]));
            for (const [key, node] of jobs) {
              if (!node.src || !/^https?:\/\//.test(node.src)) continue;
              // Con copia local ya no hay nada que traer… salvo que esa copia
              // sea de otro tipo que el archivo. Las que se guardaron antes de
              // arreglar la caché llevan `.png` aunque dentro haya un PDF, y
              // esas hay que volver a bajarlas o el nodo se queda para siempre
              // con una vista previa que no se puede pintar.
              //
              // Solo cuando se sabe de verdad de qué tipo es cada uno. Una
              // imagen de Drive no lleva nombre ni extensión, fileKind('') dice
              // 'other', y eso no casaba con el '.png' de su copia: la app
              // volvía a bajar las setenta imágenes de un proyecto cada cuatro
              // segundos, sin parar, mientras estaba abierto.
              if (node.srcLocal) {
                const extDe = (s) => { const m = String(s || '').match(/\.([a-z0-9]{1,5})$/i); return m ? m[1].toLowerCase() : ''; };
                const extNodo = String(node.fileType || '').toLowerCase().replace(/[^a-z0-9]/g, '') || extDe(node.name);
                const kLocal = window.fileKind && extDe(node.srcLocal) ? window.fileKind(extDe(node.srcLocal)) : null;
                const kNodo = window.fileKind && extNodo ? window.fileKind(extNodo) : null;
                if (!kLocal || !kNodo || kLocal === 'other' || kNodo === 'other' || kLocal === kNodo) continue;
              }
              try {
                // Se manda la extensión de verdad en el nombre. Sin ella, la
                // copia local se guardaba SIEMPRE como .png —daba igual que
                // fuera un PDF, un vídeo o un Word—, el servidor interno la
                // servía como imagen y la vista previa salía en blanco.
                const extNodo = (node.fileType || (node.name ? String(node.name).split('.').pop() : '') || '')
                  .toLowerCase().replace(/[^a-z0-9]/g, '');
                const nombreCache = extNodo ? `cloud_${node.id}.${extNodo}` : `cloud_${node.id}`;
                const localPath = await window.electronAPI.downloadMediaToVault(vaultPath, node.src, nombreCache, carpeta);
                if (localPath && localPath !== node.srcLocal) (cached[cid] = cached[cid] || {})[key] = localPath;
              } catch (err) {
                // Sin internet o URL rota: se reintentará en el próximo ciclo
              }
            }
          }
        }
        if (Object.keys(cached).length > 0) {
          console.log(`[CACHE] ${Object.values(cached).reduce((n, m) => n + Object.keys(m).length, 0)} medios de la nube copiados a la bóveda local`);
          setCanvases(prev => {
            const next = { ...prev };
            Object.keys(cached).forEach(cid => {
              const canv = next[cid];
              if (!canv) return;
              next[cid] = {
                ...canv,
                items: (canv.items || []).map(it => {
                  let updated = it;
                  if (cached[cid][it.id]) updated = { ...updated, srcLocal: cached[cid][it.id] };
                  if (updated.children && updated.children.some(ch => cached[cid][`${it.id}::${ch.id}`])) {
                    updated = {
                      ...updated,
                      children: updated.children.map(ch => cached[cid][`${it.id}::${ch.id}`] ? { ...ch, srcLocal: cached[cid][`${it.id}::${ch.id}`] } : ch)
                    };
                  }
                  if (Array.isArray(updated.fotos) && updated.fotos.some(f => cached[cid][`${it.id}::${f.id}`])) {
                    updated = {
                      ...updated,
                      fotos: updated.fotos.map(f => cached[cid][`${it.id}::${f.id}`] ? { ...f, srcLocal: cached[cid][`${it.id}::${f.id}`] } : f)
                    };
                  }
                  return updated;
                })
              };
            });
            return next;
          });
        }
      } finally {
        window._odiLocalCacheBusy = false;
      }
    }, 3000);
    return () => clearTimeout(t);
  }, [view.projectId, canvases, vaultPath, loading, carpetasProyecto]);

  // La bóveda apartó a .retirados lo repetido y lo que no usa ninguna nota
  // (Boveda.ordenaMedios, una vez por sesión): se dice, para que nadie se
  // encuentre una carpeta nueva sin saber de dónde sale.
  useEffectApp(() => {
    const api = window.electronAPI;
    if (!api || !api.alOrdenarBoveda) return;
    return api.alOrdenarBoveda((h) => {
      if (!h || !h.apartados) return;
      const mb = (h.bytes / 1048576).toFixed(h.bytes >= 10 * 1048576 ? 0 : 1);
      showToast(window.t(
        `Bóveda ordenada: ${h.apartados} archivos repetidos o sin usar (${mb} MB) apartados a .retirados. Se borran solos en 30 días.`,
        `Vault tidied: ${h.apartados} repeated or unused files (${mb} MB) moved to .retirados. They delete themselves in 30 days.`
      ));
    });
  }, []);

  // Invita a un colaborador compartiendo la carpeta del proyecto en Drive con su cuenta de Google.
  // Google le envía el correo de invitación; no hay IDs inventados de por medio.
  const inviteCollaboratorByGoogle = async (project, email) => {
    const clean = (email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      showToast(window.t('Introduce un correo de Google válido.', 'Enter a valid Google email.'), 'error');
      return false;
    }
    if (!userProfile || !userProfile.accessToken) {
      showToast(window.t('Inicia sesión con Google para poder invitar.', 'Sign in with Google to invite.'), 'error');
      return false;
    }
    if (userProfile.email && clean === userProfile.email.toLowerCase()) {
      showToast(window.t('Ese correo es el tuyo: ya eres el propietario.', 'That email is yours: you are already the owner.'), 'error');
      return false;
    }
    try {
      // Asegurar que el proyecto ya existe en Drive antes de compartir la carpeta
      let folderId = localStorage.getItem(`odinote.gdrive_folder_${project.id}`);
      if (!folderId) {
        folderId = await uploadToGoogleDriveReal(project, canvases, userProfile.accessToken);
      }
      if (!folderId) {
        showToast(window.OdiDriveFallos ? window.OdiDriveFallos.explica(falloDriveRef.current) : window.t('No se pudo preparar la carpeta del proyecto en Drive.', 'Could not prepare the project folder on Drive.'), 'error');
        return false;
      }
      const res = await fetch(`https://www.googleapis.com/drive/v3/files/${folderId}/permissions?sendNotificationEmail=true`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${userProfile.accessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ role: 'writer', type: 'user', emailAddress: clean })
      });
      if (res.status === 401) { invalidateDriveSession(); return false; }
      if (!res.ok) {
        showToast(window.t('Google rechazó la invitación. Verifica que el correo sea una cuenta de Google real.', 'Google rejected the invitation. Make sure the email is a real Google account.'), 'error');
        return false;
      }
      setProjects(prev => prev.map(p => {
        if (p.id !== project.id) return p;
        const list = p.collaborators || [];
        if (list.some(c => (c.email || c.id || '').toLowerCase() === clean)) return p;
        return { ...p, collaborators: [...list, { id: clean, email: clean, name: clean.split('@')[0], role: 'editor' }] };
      }));
      showToast(window.t(`Invitación enviada por Google Drive a ${clean}.`, `Invitation sent via Google Drive to ${clean}.`));
      return true;
    } catch (err) {
      console.error('Error inviting collaborator via Google Drive:', err);
      showToast(window.t('Error de red al enviar la invitación.', 'Network error while sending the invitation.'), 'error');
      return false;
    }
  };

  // Quita al colaborador de la lista y revoca su permiso en la carpeta de Drive
  const removeCollaboratorByGoogle = async (project, col) => {
    setProjects(prev => prev.map(p => {
      if (p.id !== project.id) return p;
      return { ...p, collaborators: (p.collaborators || []).filter(c => c.id !== col.id) };
    }));
    const email = (col.email || col.id || '').toLowerCase();
    const folderId = localStorage.getItem(`odinote.gdrive_folder_${project.id}`);
    if (!folderId || !userProfile || !userProfile.accessToken || !email.includes('@')) return;
    try {
      const headers = { 'Authorization': `Bearer ${userProfile.accessToken}` };
      const listRes = await fetch(`https://www.googleapis.com/drive/v3/files/${folderId}/permissions?fields=permissions(id,emailAddress)`, { headers });
      if (listRes.status === 401) { invalidateDriveSession(); return; }
      if (!listRes.ok) return;
      const listData = await listRes.json();
      const perm = (listData.permissions || []).find(pm => (pm.emailAddress || '').toLowerCase() === email);
      if (perm) {
        await fetch(`https://www.googleapis.com/drive/v3/files/${folderId}/permissions/${perm.id}`, { method: 'DELETE', headers });
      }
    } catch (err) {
      console.error('Error revoking Drive permission:', err);
    }
  };

  // Permanent delete → removes the project and its (nested) canvases for good.
  const purgeProject = (projectId) => {
    setProjects(p => p.filter(x => x.id !== projectId));
    setCanvases(prev => {
      const next = { ...prev };
      const toRemove = new Set([projectId]);
      let added = true;
      while (added) {
        added = false;
        Object.keys(next).forEach(k => {
          if (toRemove.has(k) && next[k]) {
            (next[k].items || []).forEach(it => {
              if (it.type === 'board' && it.canvasId && !toRemove.has(it.canvasId)) {
                toRemove.add(it.canvasId); added = true;
              }
            });
          }
        });
      }
      toRemove.forEach(k => delete next[k]);
      return next;
    });
  };

  const exportBackup = () => {
    const data = {
      app: 'Odinote',
      version: 1,
      exportedAt: new Date().toISOString(),
      state: { view, lang, theme, projects, canvases },
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `odinote-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const importBackup = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.onchange = () => {
      const file = input.files && input.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(reader.result);
          const state = parsed.state || parsed;
          if (!state.projects || !state.canvases) {
            alert(window.t('Este archivo no parece ser un respaldo valido de Oddinote.', 'This file does not look like a valid Oddinote backup.'));
            return;
          }
          // FUSIONAR, no reemplazar: un respaldo importado solía borrar TODOS los
          // proyectos existentes. Ahora se añaden/actualizan por id, conservando
          // todo lo que ya tenías. Los ids nuevos (p. ej. de una plantilla de
          // ejemplo) simplemente se agregan a la lista.
          setProjects(prev => {
            const byId = new Map(prev.map(p => [p.id, p]));
            state.projects.forEach(p => byId.set(p.id, p));
            return Array.from(byId.values());
          });
          setCanvases(prev => ({ ...prev, ...state.canvases }));
          showToast(window.t(
            `Se importaron ${state.projects.length} proyecto(s). Tus proyectos existentes se conservaron.`,
            `Imported ${state.projects.length} project(s). Your existing projects were kept.`
          ));
        } catch {
          alert(window.t('No se pudo importar el respaldo.', 'The backup could not be imported.'));
        }
      };
      reader.readAsText(file);
    };
    input.click();
  };

  // keep project meta item-count up to date — debounced (counts are only shown on Home,
  // so no need to recompute on every drag frame). Avoids a setProjects + re-render per change.
  useEffectApp(() => {
    const id = setTimeout(() => {
      setProjects(prev => {
        let changed = false;
        const next = prev.map(p => {
          const counted = new Set();
          let total = 0;
          const walk = (cid) => {
            if (counted.has(cid)) return;
            counted.add(cid);
            const can = canvases[cid];
            if (!can) return;
            total += (can.items || []).length;
            (can.items || []).forEach(it => { if (it.type === 'board' && it.canvasId) walk(it.canvasId); });
          };
          walk(p.id);
          if (p.items !== total) changed = true;
          return p.items === total ? p : { ...p, items: total };
        });
        return changed ? next : prev; // skip state update if nothing changed
      });
    }, 700);
    return () => clearTimeout(id);
  // eslint-disable-next-line
  }, [canvases]);

  if (loading) {
    return (
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        height: '100vh',
        background: 'var(--bg-main, #FAF8F6)',
        fontFamily: 'system-ui'
      }}>
        <div style={{
          width: 40,
          height: 40,
          border: '3px solid var(--line-soft, #E5E1DD)',
          borderTopColor: 'var(--wine, #7B2D26)',
          borderRadius: '50%',
          animation: 'spin 1s linear infinite'
        }} />
        <style>{`@keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }`}</style>
      </div>
    );
  }

  const handleSuggestion = (suggestion) => {
    if (window.electronAPI && window.electronAPI.replaceMisspelling) {
      window.electronAPI.replaceMisspelling(suggestion);
    }
    setContextMenu(null);
  };

  const handleAddToDictionary = () => {
    if (window.electronAPI && window.electronAPI.addToDictionary && contextMenu.misspelledWord) {
      window.electronAPI.addToDictionary(contextMenu.misspelledWord);
    }
    setContextMenu(null);
  };

  const handleCut = () => {
    try {
      document.execCommand('cut');
    } catch (err) {
      console.warn('Cut failed:', err);
    }
    setContextMenu(null);
  };

  const handleCopy = () => {
    try {
      document.execCommand('copy');
    } catch (err) {
      console.warn('Copy failed:', err);
    }
    setContextMenu(null);
  };

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      document.execCommand('insertText', false, text);
    } catch (err) {
      try {
        document.execCommand('paste');
      } catch (e) {
        console.warn('Paste failed:', e);
      }
    }
    setContextMenu(null);
  };

  let activeView = null;
  if (view.kind === 'home') {
    activeView = <window.Home
      lang={lang} setLang={setLang}
      theme={theme} setTheme={setTheme}
      projects={projects}
      canvases={canvases}
      onOpenProject={openProject}
      onCreate={createProject}
      onDelete={deleteProject}
      onRename={renameProject}
      onRestore={restoreProject}
      onPurge={purgeProject}
      onToggleStar={toggleStarProject}
      onExport={exportBackup}
      onImport={importBackup}
      vaultPath={vaultPath}
      onOpenVault={openLocalVault}
      onCloseVault={closeLocalVault}
      updateAvailable={updateAvailable}
      onUpdateClick={handleUpdateClick}
      onSettingsClick={() => setSettingsOpen(true)}
      userProfile={userProfile}
      esPatrocinador={esPatrocinador}
      onAbrirCorona={abreLaCorona}
      onUserClick={() => setUserModalOpen(true)}
      onJoinProjectClick={() => setJoiningModalOpen(true)}
      onTogglePublic={togglePublicProject}
      onSetFolder={setProjectFolder}
      onSetFolderMany={setProjectFolderMany}
      onRenameFolder={renameFolder}
      onDeleteFolder={removeFolder}
      onColorFolder={colorFolder}
      onManualSync={manualDriveRefresh}
      isSyncingDrive={isSyncingDrive}
      needsDriveAuth={!!(userProfile && !userProfile.accessToken)}
      driveReachable={driveReachable}
    />;
  } else {
    activeView = <window.Canvas
      key={view.projectId}
      projectId={view.projectId}
      /* El tablero concreto en el que estabas al cerrar, no solo el proyecto.
         Antes solo se guardaba projectId, asi que al abrir siempre caias en el
         lienzo raiz aunque hubieras cerrado tres tableros mas adentro. */
      initialTrail={view.trail}
      onTrailChange={(trail) => setView(v => {
        // El rastro siempre empieza por el proyecto: si no coincide, viene de
        // un Canvas que ya no es el visible y se descarta.
        if (v.kind !== 'canvas' || !trail || trail[0] !== v.projectId) return v;
        const igual = Array.isArray(v.trail) && v.trail.length === trail.length &&
          v.trail.every((x, i) => x === trail[i]);
        return igual ? v : { ...v, trail };
      })}
      jumpTarget={jumpTarget}
      onSearchClick={() => { setSearchMode("goto"); setSearchOpen(true); }}
      onGoToNode={goToSearchHit}
      onGraphClick={() => setGraphOpen(true)}
      isSyncingDrive={isSyncingDrive}
      lang={lang} setLang={setLang}
      theme={theme} setTheme={setTheme}
      onHome={goHome}
      canvasesIn={canvases}
      setCanvases={setCanvases}
      updateAvailable={updateAvailable}
      onUpdateClick={handleUpdateClick}
      volume={volume}
      onChangeVolume={setVolume}
      onSettingsClick={() => setSettingsOpen(true)}
      vaultPath={vaultPath}
      userProfile={userProfile}
      esPatrocinador={esPatrocinador}
      onAbrirCorona={abreLaCorona}
      onUserClick={() => setUserModalOpen(true)}
      projects={projects}
      setProjects={setProjects}
      // El error se borra al abrir: un "ese código no existe" de hace media
      // hora seguía ahí en rojo, debajo de unos botones que no tenían nada que
      // ver, como si acabara de fallar algo.
      onSharingClick={(pid) => { setActiveSharingProjectId(pid); setInviteEmail(''); setSalaError(null); setSharingModalOpen(true); }}
      onManualSync={manualDriveRefresh}
      needsDriveAuth={!!(userProfile && !userProfile.accessToken)}
      driveReachable={driveReachable}
    />;
  }

  // Quien llegó con un enlace para ver ve ESO, y no lo suyo, hasta que sale.
  if (vista) {
    if (vista.estado === 'lista') {
      activeView = <window.Canvas
        key={'vista-' + vista.id}
        soloVer
        projectId={vista.datos.raiz}
        canvasesIn={vista.datos.lienzos}
        setCanvases={() => {}}
        projects={[vista.datos.proyecto]}
        setProjects={() => {}}
        lang={lang} setLang={setLang}
        theme={theme} setTheme={setTheme}
        onHome={salDeLaVista}
        volume={volume}
        onChangeVolume={setVolume}
        updateAvailable={false}
        onUpdateClick={() => {}}
        onSettingsClick={() => {}}
        userProfile={null}
      />;
    } else {
      const textos = {
        cargando: [window.t('Abriendo el enlace…', 'Opening the link…'), ''],
        'no-existe': [window.t('Este enlace ya no lleva a nada', 'This link no longer leads anywhere'),
          window.t('Quien lo compartió lo ha quitado, o no se copió entero. Pídele que te lo vuelva a mandar.', 'Whoever shared it has removed it, or it was not copied whole. Ask them to send it again.')],
        'sin-conexion': [window.t('No se pudo abrir el enlace', 'The link could not be opened'),
          window.t('No hay conexión con el servidor. Comprueba tu internet y vuelve a intentarlo.', 'There is no connection to the server. Check your internet and try again.')],
        'sin-servidor': [window.t('No se pudo abrir el enlace', 'The link could not be opened'),
          window.t('Este navegador no pudo cargar lo necesario. Prueba a recargar la página.', 'This browser could not load what is needed. Try reloading the page.')],
      }[vista.estado] || [window.t('No se pudo abrir el enlace', 'The link could not be opened'), ''];
      activeView = (
        <div className="vista-espera">
          <div className="vista-espera-tarjeta">
            <span className="material-symbols-rounded" style={vista.estado === 'cargando' ? { animation: 'spin 1.4s linear infinite' } : undefined}>
              {vista.estado === 'cargando' ? 'progress_activity' : 'link_off'}
            </span>
            <h2>{textos[0]}</h2>
            {textos[1] && <p>{textos[1]}</p>}
            {vista.estado !== 'cargando' && (
              <button onClick={salDeLaVista}>{window.t('Ir a Oddinote', 'Go to Oddinote')}</button>
            )}
          </div>
        </div>
      );
    }
  }

  return (
    <>
      <VistaSegura key={vista ? 'vista-' + vista.id : (view.kind === 'canvas' ? view.projectId : 'inicio')} onHome={vista ? salDeLaVista : goHome}>{activeView}</VistaSegura>
      <window.SearchPalette
        open={searchOpen}
        mode={searchMode}
        onClose={() => { setSearchOpen(false); linkAnchorRef.current = null; }}
        projects={projects}
        canvases={canvases}
        lang={lang}
        onGoTo={searchMode === 'link' ? insertLinkTo : goToSearchHit}
      />
      {shortcutTip && (
        <div
          className="odi-sh-tip"
          style={{ top: shortcutTip.top, left: shortcutTip.left, width: shortcutTip.width }}
        >
          {shortcutTip.texto}
        </div>
      )}
      <window.GraphView
        open={graphOpen}
        onClose={() => setGraphOpen(false)}
        projects={projects}
        canvases={canvases}
        projectId={view.projectId}
        lang={lang}
        onGoTo={(n) => goToSearchHit({
          projectId: view.projectId,
          canvasId: n.canvasId,
          trailIds: n.trailIds,
          itemId: n.id,
        })}
      />
      {contextMenu && (
        <div
          className="custom-context-menu"
          style={{
            position: 'fixed',
            top: contextMenu.y,
            left: contextMenu.x,
            zIndex: 9999,
          }}
          onContextMenu={(e) => e.preventDefault()}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <div className="custom-context-menu-wrapper">
            {/* Gramática (subrayado azul, src/escritura.js). */}
            {contextMenu.gramatica && (
              <>
                <div className="ctx-menu-header ctx-menu-gramatica">
                  <span className="material-symbols-rounded" style={{ fontSize: '14px' }}>spellcheck</span>
                  <span>{contextMenu.gramatica.motivo}</span>
                </div>
                <div className="ctx-menu-suggestions">
                  <button
                    className="ctx-menu-item suggestion-btn"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => { window.odiAplicaGramatica(contextMenu.gramatica); setContextMenu(null); }}
                  >
                    <strong>{contextMenu.gramatica.cambio}</strong>
                  </button>
                </div>
                <div className="ctx-menu-divider" />
              </>
            )}
            {contextMenu.misspelledWord && (
              <>
                <div className="ctx-menu-header">
                  <span className="material-symbols-rounded" style={{ fontSize: '14px', color: 'var(--wine)' }}>spellcheck</span>
                  <span>{window.t('Ortografía', 'Spelling')}</span>
                </div>
                <div className="ctx-menu-suggestions">
                  {contextMenu.dictionarySuggestions && contextMenu.dictionarySuggestions.length > 0 ? (
                    contextMenu.dictionarySuggestions.map((sug, idx) => (
                      <button
                        key={idx}
                        className="ctx-menu-item suggestion-btn"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => handleSuggestion(sug)}
                      >
                        <strong>{sug}</strong>
                      </button>
                    ))
                  ) : (
                    <div className="ctx-menu-no-suggestions">
                      <i>{window.t('Sin sugerencias', 'No suggestions')}</i>
                    </div>
                  )}
                </div>
                <button
                  className="ctx-menu-item"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={handleAddToDictionary}
                >
                  <span className="material-symbols-rounded">add_to_photos</span>
                  <span>{window.t('Añadir al diccionario', 'Add to dictionary')}</span>
                </button>
                {(contextMenu.isEditable || (contextMenu.selectionText && contextMenu.selectionText.trim() !== '')) && <div className="ctx-menu-divider" />}
              </>
            )}

            {contextMenu.isEditable && (
              <>
                <button className="ctx-menu-item" onMouseDown={(e) => e.preventDefault()} onClick={handleCut}>
                  <span className="material-symbols-rounded">content_cut</span>
                  <span>{window.t('Cortar', 'Cut')}</span>
                </button>
                <button className="ctx-menu-item" onMouseDown={(e) => e.preventDefault()} onClick={handleCopy}>
                  <span className="material-symbols-rounded">content_copy</span>
                  <span>{window.t('Copiar', 'Copy')}</span>
                </button>
                <button className="ctx-menu-item" onMouseDown={(e) => e.preventDefault()} onClick={handlePaste}>
                  <span className="material-symbols-rounded">content_paste</span>
                  <span>{window.t('Pegar', 'Paste')}</span>
                </button>
                {/* Enlazar el texto seleccionado con otro nodo. Es el mismo
                    enlace que se hace escribiendo "[[", pero a partir de algo
                    ya escrito, que es como suele surgir: relees una frase y te
                    das cuenta de que apunta a otra parte. */}
                {contextMenu.selectionText && contextMenu.selectionText.trim() !== '' && (
                  <>
                    <div className="ctx-menu-divider" />
                    <button
                      className="ctx-menu-item"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        linkAnchorRef.current = savedSelectionRef.current
                          ? { kind: 'selection', ...savedSelectionRef.current }
                          : null;
                        setContextMenu(null);
                        setSearchMode('link');
                        setSearchOpen(true);
                      }}
                    >
                      <span className="material-symbols-rounded">add_link</span>
                      <span>{window.t('Enlazar con un nodo…', 'Link to a node…')}</span>
                    </button>
                  </>
                )}
              </>
            )}

            {!contextMenu.isEditable && contextMenu.selectionText && contextMenu.selectionText.trim() !== '' && (
              <button className="ctx-menu-item" onMouseDown={(e) => e.preventDefault()} onClick={handleCopy}>
                <span className="material-symbols-rounded">content_copy</span>
                <span>{window.t('Copiar', 'Copy')}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {settingsOpen && (
        <div className="doc-modal-overlay" style={{ zIndex: 10000, display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'fixed', top: 0, left: 0, width: '100%', height: '100%', background: arrastrandoEscala ? 'rgba(0,0,0,0.06)' : 'rgba(0,0,0,0.45)', transition: 'background 200ms' }} onClick={() => setSettingsOpen(false)}>
          <div 
            className="doc-modal-window" 
            style={{ 
              // En el teléfono 680 px no caben: la X de cerrar se quedaba fuera
              // de la pantalla y solo se podía salir por el botón del final.
              width: 'min(680px, calc(100vw - 24px))',
              boxSizing: 'border-box',
              // 90vh de una página ya ampliada se quedan cortos: se compensa como el zoom.
              maxHeight: (90 * (escalaUI || 1)) + 'vh', 
              padding: '24px', 
              borderRadius: '16px', 
              background: 'var(--bg-card, #FFFFFF)', 
              border: '1.5px solid var(--line-soft, #E5E1DD)', 
              boxShadow: '0 8px 30px rgba(0,0,0,0.12)',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
              // La ventana de Ajustes no crece ni encoge con la escala: se
              // compensa, para que el fondo cambie y la barra no se escape del
              // ratón mientras se arrastra (ver AjusteEscala en Ventana.jsx).
              zoom: escalaUI && escalaUI !== 1 ? 1 / escalaUI : undefined,
            }} 
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', borderBottom: '1px solid var(--line-soft, #E5E1DD)', paddingBottom: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', minWidth: 0, color: 'var(--wine, #7B2D26)' }}>
                <span className="material-symbols-rounded" style={{ fontSize: '24px' }}>settings</span>
                <span style={{ fontWeight: '700', fontSize: '18px' }}>
                  {window.t('Ajustes de Oddinote', 'Oddinote Settings')}
                </span>
                {/* En el móvil no hay consola: sin esto es imposible saber si el
                    navegador está sirviendo el código nuevo o una copia vieja de
                    su caché, y un fallo ya arreglado parece seguir ahí. */}
                <button
                  className="odi-build-tag"
                  title={window.t('Toca para ver el último gesto táctil', 'Tap to see the last touch gesture')}
                  onClick={() => setShowTouchDiag(v => !v)}
                >
                  {CURRENT_VERSION} · {window.ODINOTE_BUILD} ·{' '}
                  {window.innerWidth}×{window.innerHeight} ·{' '}
                  {/* Cómo se ve la aplicación a sí misma. Si aquí no pone
                      "escritorio" dentro del programa instalado, es que el
                      puente con Electron no llegó y las estadísticas de esa
                      copia se están contando como si fuera la web. */}
                  {window.ODINOTE_PLATFORM || '?'} ·{' '}
                  {(window.odiIsTouch && window.odiIsTouch())
                    ? window.t('táctil', 'touch')
                    : window.t('SIN táctil', 'NO touch')}
                </button>
              </div>
              <button 
                className="icon-btn" 
                onClick={() => setSettingsOpen(false)}
                style={{ background: 'transparent', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
              >
                <span className="material-symbols-rounded" style={{ fontSize: '20px', color: 'var(--text-soft, #595459)' }}>close</span>
              </button>
            </div>

            {/* Qué pasó con el último gesto táctil. En un móvil no hay consola:
                sin esto, ante un "no puedo arrastrar" no hay forma de saber si
                el toque llegó siquiera, si el puente lo tomó, o si el navegador
                se quedó el gesto antes que la app. */}
            {showTouchDiag && (
              <div className="odi-touch-diag">
                <div className="odi-touch-diag-title">
                  {window.t('Último gesto táctil', 'Last touch gesture')}
                </div>
                <code>{window.odiTouchDiag || '—'}</code>
                <div className="odi-touch-diag-hint">
                  {window.t(
                    'Cierra Ajustes, intenta arrastrar un nodo y vuelve aquí para leerlo.',
                    'Close Settings, try dragging a node, then come back and read this.'
                  )}
                </div>
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', overflowY: 'auto' }}>
              {/* Tamaño de la interfaz: lo primero, porque quien lo necesita
                  (una pantalla 4K) lo busca nada más abrir los ajustes. */}
              {window.AjusteEscala && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ fontWeight: '600', fontSize: '14px', color: 'var(--wine, #7B2D26)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span className="material-symbols-rounded" style={{ fontSize: '18px' }}>zoom_in</span>
                    <span>{window.t('Tamaño de la interfaz', 'Interface size')}</span>
                  </div>
                  <p style={{ fontSize: '12.5px', color: 'var(--text-soft, #595459)', margin: 0, lineHeight: '1.5' }}>
                    {window.t(
                      'Agranda o encoge toda la aplicación: botones, letra y lienzo. Más grande en una pantalla 4K; más pequeño para que quepa más en una pantalla pequeña. Mira el fondo mientras mueves la barra.',
                      'Make the whole app bigger or smaller: buttons, text and canvas. Bigger on a 4K screen; smaller to fit more on a small screen. Watch the background while you move the slider.'
                    )}
                  </p>
                  <window.AjusteEscala onCambia={setEscalaUI} onArrastra={setArrastrandoEscala} />
                </div>
              )}

              {/* La barra de nodos, arriba, a un lado o abajo. En el teléfono no:
                  allí la barra tiene su propio sitio. */}
              {!(window.odiIsMobile && window.odiIsMobile()) && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ fontWeight: '600', fontSize: '14px', color: 'var(--wine, #7B2D26)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span className="material-symbols-rounded" style={{ fontSize: '18px' }}>space_dashboard</span>
                    <span>{window.t('Barra de nodos', 'Node bar')}</span>
                  </div>
                  <p style={{ fontSize: '12.5px', color: 'var(--text-soft, #595459)', margin: 0, lineHeight: '1.5' }}>
                    {window.t(
                      'Dónde va la barra con los nodos para crear: arriba, como siempre, a la izquierda, a la derecha o abajo. Se cambia al momento.',
                      'Where the bar with the nodes to create goes: at the top, as always, on the left, on the right or at the bottom. It changes right away.'
                    )}
                  </p>
                  <div className="barra-sitios" role="radiogroup" aria-label={window.t('Barra de nodos', 'Node bar')}>
                    {[
                      ['top', window.t('Arriba', 'Top'), 'arriba'],
                      ['left', window.t('Izquierda', 'Left'), 'izquierda'],
                      ['right', window.t('Derecha', 'Right'), 'derecha'],
                      ['bottom', window.t('Abajo', 'Bottom'), 'abajo'],
                    ].map(([sitio, nombre, dibujo]) => (
                      <button
                        key={sitio}
                        type="button"
                        role="radio"
                        aria-checked={barraNodos === sitio}
                        className={'barra-sitio' + (barraNodos === sitio ? ' activo' : '')}
                        onClick={() => ponBarraNodos(sitio)}
                      >
                        <span className={'barra-sitio-dibujo ' + dibujo} aria-hidden="true"/>
                        <span>{nombre}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* La cuadrícula del lienzo: el imán y su tamaño (discusión 12 de
                  GitHub). Solo aquí: el usuario no la quiso junto al zoom. */}
              {window.PanelCuadricula && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ fontWeight: '600', fontSize: '14px', color: 'var(--wine, #7B2D26)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span className="material-symbols-rounded" style={{ fontSize: '18px' }}>grid_4x4</span>
                    <span>{window.t('Cuadrícula del lienzo', 'Canvas grid')}</span>
                  </div>
                  <p style={{ fontSize: '12.5px', color: 'var(--text-soft, #595459)', margin: 0, lineHeight: '1.5' }}>
                    {window.t(
                      'Que los nodos caigan en los puntos del fondo al moverlos y al estirarlos, y cada cuánto van esos puntos. Se guarda en este equipo.',
                      'Make nodes land on the background points when you move and resize them, and choose how far apart those points are. Saved on this device.'
                    )}
                  </p>
                  <window.PanelCuadricula />
                </div>
              )}

              {/* El corrector (Ventana.jsx, AjusteCorrector): solo escritorio. */}
              {window.AjusteCorrector && window.odiDiccionario && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ fontWeight: '600', fontSize: '14px', color: 'var(--wine, #7B2D26)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span className="material-symbols-rounded" style={{ fontSize: '18px' }}>spellcheck</span>
                    <span>{window.t('Corrector', 'Spell checker')}</span>
                  </div>
                  <window.AjusteCorrector />
                </div>
              )}

              {/* Las actualizaciones (Ventana.jsx, AjusteActualizaSola). */}
              {window.AjusteActualizaSola && (window.electronAPI || window.ODINOTE_PLATFORM === 'android') && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ fontWeight: '600', fontSize: '14px', color: 'var(--wine, #7B2D26)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span className="material-symbols-rounded" style={{ fontSize: '18px' }}>sync</span>
                    <span>{window.t('Actualizaciones', 'Updates')}</span>
                  </div>
                  <window.AjusteActualizaSola />
                </div>
              )}

              {/* El minimapa del lienzo (src/Minimapa.jsx). */}
              {window.AjusteMinimapa && !(window.odiIsMobile && window.odiIsMobile()) && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ fontWeight: '600', fontSize: '14px', color: 'var(--wine, #7B2D26)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span className="material-symbols-rounded" style={{ fontSize: '18px' }}>map</span>
                    <span>{window.t('Minimapa', 'Minimap')}</span>
                  </div>
                  <window.AjusteMinimapa />
                </div>
              )}

              {/* Las estadísticas de uso: decir que se envían (Ventana.jsx,
                  TextoEstadisticas). Sin interruptor, a propósito. */}
              {window.TextoEstadisticas && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ fontWeight: '600', fontSize: '14px', color: 'var(--wine, #7B2D26)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span className="material-symbols-rounded" style={{ fontSize: '18px' }}>show_chart</span>
                    <span>Usage statistics</span>
                  </div>
                  <div className="ajuste-estadisticas">
                    <window.TextoEstadisticas />
                  </div>
                </div>
              )}

              {/* Sección Corrector Ortográfico */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ fontWeight: '600', fontSize: '14px', color: 'var(--wine, #7B2D26)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span className="material-symbols-rounded" style={{ fontSize: '18px' }}>spellcheck</span>
                  <span>{window.t('Corrector Ortográfico', 'Spellchecker Dictionary')}</span>
                </div>
                <p style={{ fontSize: '12.5px', color: 'var(--text-soft, #595459)', margin: 0, lineHeight: '1.5' }}>
                  {window.t(
                    'Las palabras que agregas al diccionario (haciendo clic derecho sobre una palabra subrayada en rojo) se guardan localmente en tu sistema en el archivo "Custom Dictionary.txt".',
                    'Words you add to the dictionary (by right-clicking a word underlined in red) are saved locally on your system in the "Custom Dictionary.txt" file.'
                  )}
                </p>
                <p style={{ fontSize: '12px', color: 'var(--text-soft, #595459)', margin: 0, lineHeight: '1.5', background: 'var(--bg-main, #FAF8F6)', padding: '10px', borderRadius: '8px', border: '1px dashed var(--line-soft, #E5E1DD)' }}>
                  <strong>{window.t('¿Cómo corregir errores?', 'How to remove a word?')}</strong><br/>
                  {window.t(
                    'Si agregaste una palabra por error y quieres que vuelva a aparecer como incorrecta, abre el archivo con el botón de abajo y elimina la línea de esa palabra.',
                    'If you added a word by mistake and want it to be marked as misspelled again, open the file using the button below and delete that word\'s line.'
                  )}
                </p>
                
                {window.electronAPI ? (
                  <>
                    <div style={{ display: 'flex', gap: '10px', marginTop: '4px' }}>
                      <button
                        className="ms-new-btn"
                        style={{ 
                          flex: 1, 
                          padding: '10px 12px', 
                          fontSize: '12.5px', 
                          background: 'var(--wine, #7B2D26)', 
                          color: 'white', 
                          border: 'none', 
                          borderRadius: '8px', 
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '6px',
                          fontWeight: '600'
                        }}
                        onClick={() => {
                          window.electronAPI.openCustomDictionary();
                        }}
                      >
                        <span className="material-symbols-rounded" style={{ fontSize: '18px' }}>edit_note</span>
                        <span>{window.t('Abrir Diccionario (.txt)', 'Open Dictionary (.txt)')}</span>
                      </button>
                      
                      <button
                        className="btn btn-ghost"
                        style={{ 
                          padding: '10px 12px', 
                          fontSize: '12.5px', 
                          background: 'transparent', 
                          color: 'var(--text, #1A1A1A)', 
                          border: '1.5px solid var(--line-soft, #E5E1DD)', 
                          borderRadius: '8px', 
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '6px'
                        }}
                        onClick={() => {
                          window.electronAPI.openUserDataFolder();
                        }}
                        title={window.t('Abrir carpeta del sistema', 'Open system folder')}
                      >
                        <span className="material-symbols-rounded" style={{ fontSize: '18px' }}>folder</span>
                      </button>
                    </div>

                    {dictWords.length > 0 && (() => {
                      const spanishPattern = /[áéíóúñüÁÉÍÓÚÑÜ]/i;
                      const esWords = dictWords.filter(w => spanishPattern.test(w));
                      const enWords = dictWords.filter(w => !spanishPattern.test(w));
                      
                      const renderWordList = (words) => (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '6px' }}>
                          {words.map(w => (
                            <div 
                              key={w} 
                              style={{ 
                                display: 'flex', 
                                alignItems: 'center', 
                                gap: '6px', 
                                background: 'var(--paper, #FFFFFF)', 
                                border: '1px solid var(--line-soft, rgba(89,84,89,0.22))', 
                                borderRadius: '4px', 
                                padding: '2px 6px',
                                fontSize: '11px',
                                color: 'var(--text, #1A1A1A)'
                              }}
                            >
                              <span>{w}</span>
                              <span 
                                className="material-symbols-rounded" 
                                style={{ fontSize: '13px', cursor: 'pointer', color: 'var(--wine, #E6544F)' }}
                                title={window.t('Eliminar', 'Delete')}
                                onClick={() => {
                                  window.electronAPI.removeWordFromDictionary(w).then(success => {
                                    if (success) {
                                      setDictWords(prev => prev.filter(x => x !== w));
                                    }
                                  });
                                }}
                              >
                                close
                              </span>
                            </div>
                          ))}
                        </div>
                      );

                      return (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '10px', padding: '12px', background: 'var(--bg-2, #E2E1E1)', borderRadius: '8px', maxHeight: '180px', overflowY: 'auto', border: '1px solid var(--line-soft, rgba(89,84,89,0.22))' }}>
                          {esWords.length > 0 && (
                            <div>
                              <div style={{ fontSize: '11px', fontWeight: '800', color: 'var(--wine, #E6544F)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{window.t('Español', 'Spanish')}</div>
                              {renderWordList(esWords)}
                            </div>
                          )}
                          {enWords.length > 0 && (
                            <div style={{ marginTop: esWords.length > 0 ? '10px' : '0' }}>
                              <div style={{ fontSize: '11px', fontWeight: '800', color: 'var(--wine, #E6544F)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{window.t('Inglés y Otros', 'English & Others')}</div>
                              {renderWordList(enWords)}
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </>
                ) : (
                   <p style={{ fontSize: '11px', color: 'var(--wine)', margin: 0, fontWeight: '500' }}>
                     {window.t(
                       'La edición directa del diccionario solo está disponible en la versión de escritorio.',
                       'Direct dictionary editing is only available in the desktop application.'
                     )}
                   </p>
                )}
              </div>

              {/* Sección Gestor de Atajos de Teclado */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', borderTop: '1px solid var(--line-soft, #E5E1DD)', paddingTop: '14px', marginTop: '4px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ fontWeight: '600', fontSize: '14px', color: 'var(--wine, #7B2D26)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span className="material-symbols-rounded" style={{ fontSize: '18px' }}>keyboard</span>
                    <span>{window.t('Atajos de Teclado', 'Keyboard Shortcuts')}</span>
                  </div>
                  <button
                    className="btn btn-ghost"
                    onClick={handleResetShortcuts}
                    style={{ 
                      padding: '4px 8px', 
                      fontSize: '11px', 
                      borderRadius: '6px', 
                      border: '1px solid var(--line-soft, #E5E1DD)', 
                      cursor: 'pointer',
                      background: 'transparent',
                      color: 'var(--text-soft, #595459)',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px'
                    }}
                  >
                    <span className="material-symbols-rounded" style={{ fontSize: '14px' }}>restore</span>
                    <span>{window.t('Restablecer', 'Reset')}</span>
                  </button>
                </div>
                
                <p style={{ fontSize: '12px', color: 'var(--text-soft, #595459)', margin: '0 0 4px 0', lineHeight: '1.4' }}>
                  {window.t(
                    'Haz clic sobre cualquiera de los atajos configurables para cambiar su combinación de teclas asignada.',
                    'Click on any of the configurable shortcuts to rebind its key combination.'
                  )}
                </p>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', maxHeight: '280px', overflowY: 'auto', paddingRight: '4px' }}>
                  {/* Atajos Configurables */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <div style={{ fontSize: '11px', fontWeight: '700', color: 'var(--wine, #7B2D26)', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '2px' }}>
                      {window.t('Personalizables', 'Configurable')}
                    </div>
                    {[
                      { id: 'undo', desc: window.t('Deshacer acción', 'Undo action'),
                        help: window.t('Deshace el último cambio. Los cambios seguidos se agrupan, para no tener que presionarlo veinte veces al borrar una frase.', 'Undoes the last change. Rapid edits are grouped, so deleting a sentence is one step, not twenty.') },
                      { id: 'redo', desc: window.t('Rehacer acción', 'Redo action'),
                        help: window.t('Vuelve a aplicar lo que acabas de deshacer.', 'Re-applies what you just undid.') },
                      { id: 'duplicate', desc: window.t('Duplicar nodo', 'Duplicate selected node'),
                        help: window.t('Crea una copia del nodo seleccionado justo al lado, con su contenido y su formato.', 'Creates a copy of the selected node beside it, keeping content and formatting.') },
                      { id: 'selectAll', desc: window.t('Seleccionar todo', 'Select all items'),
                        help: window.t('Selecciona todos los nodos y conectores del lienzo actual, no de todo el proyecto.', 'Selects every node and connector on the current canvas — not the whole project.') },
                      { id: 'search', desc: window.t('Enfocar buscador del lienzo', 'Focus search box'),
                        help: window.t('Pone el cursor en el buscador de ARRIBA, que atenúa lo que no coincide en este lienzo. Para buscar en todos los proyectos, usa Ctrl+K.', 'Focuses the search box above, which dims non-matching nodes on this canvas. To search every project, use Ctrl+K.') },
                      { id: 'commentCode', desc: window.t('Comentar líneas de código', 'Comment code lines'),
                        help: window.t('Dentro de un bloque de código, comenta o descomenta las líneas marcadas con la marca del lenguaje (//, #, --). Ctrl+/ también funciona, pero en un teclado español ese "/" pide Shift, así que por defecto es Ctrl+7.', 'Inside a code block, comments or uncomments the selected lines using that language\'s marker (//, #, --). Ctrl+/ also works, but on a Spanish keyboard that slash needs Shift, so the default here is Ctrl+7.') }
                    ].map((sh) => {
                      const cfg = shState[sh.id] || {};
                      const isListening = listeningKey === sh.id;
                      return (
                        <div key={sh.id} className="odi-sh-row" onMouseEnter={(e)=>showTip(e, sh.help)} onMouseLeave={()=>setShortcutTip(null)} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px', padding: '6px 8px', background: 'var(--bg-main, #FAF8F6)', borderRadius: '6px', border: '1.5px solid var(--line-soft, #E5E1DD)' }}>
                          <span style={{ color: 'var(--text, #1A1A1A)', fontWeight: '500' }}>{sh.desc}</span>
                          <button
                            onClick={() => setListeningKey(isListening ? null : sh.id)}
                            style={{
                              background: isListening ? 'var(--wine-l, #FBDFDD)' : 'var(--bg-card, #FFFFFF)',
                              color: isListening ? 'var(--wine, #E6544F)' : 'var(--text, #1A1A1A)',
                              border: isListening ? '1.5px solid var(--wine, #E6544F)' : '1.5px solid var(--line, #595459)',
                              borderRadius: '4px',
                              padding: '2px 6px',
                              fontSize: '10.5px',
                              fontWeight: '700',
                              cursor: 'pointer',
                              boxShadow: isListening ? 'none' : '1px 1px 0 var(--line, #595459)',
                              fontFamily: 'var(--font-mono, monospace)'
                            }}
                          >
                            {isListening ? window.t('Presiona las teclas...', 'Press keys...') : cfg.label || 'None'}
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  {/* Atajos Estáticos */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <div style={{ fontSize: '11px', fontWeight: '700', color: 'var(--wine, #7B2D26)', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '2px' }}>
                      {window.t('Fijos de Sistema', 'System Fixed')}
                    </div>
                    {[
                      { keys: ['Ctrl', 'K'], desc: window.t('Buscar en TODO', 'Search everything'), nuevo: true,
                        help: window.t('Busca en todos los proyectos y en todos los tableros anidados a la vez, y te lleva al resultado. Es la forma de encontrar algo que enterraste hace meses.', 'Searches every project and every nested board at once and takes you to the result. This is how you find something you buried months ago.') },
                      { keys: ['[', '['], desc: window.t('Enlazar con otro nodo', 'Link to another node'), nuevo: true,
                        help: window.t('Escribiendo dos corchetes dentro de cualquier texto se abre el buscador para elegir un nodo. La palabra queda enlazada y el nodo de destino mostrará que le apuntas desde aquí. También sale con clic derecho sobre texto seleccionado.', 'Typing two brackets inside any text opens the picker. The word becomes a link, and the target node will show it is referenced from here. Also available by right-clicking selected text.') },
                      { keys: ['Ctrl', 'C'], desc: window.t('Copiar nodos', 'Copy nodes'),
                        help: window.t('Copia los nodos seleccionados, con su contenido y su formato, listos para pegar en otro lienzo o proyecto.', 'Copies the selected nodes with their content and formatting, ready to paste into another canvas or project.') },
                      { keys: ['Ctrl', 'V'], desc: window.t('Pegar nodos / archivos', 'Paste nodes or files'),
                        help: window.t('Pega nodos copiados, y también imágenes o archivos del portapapeles: se convierten en nodos automáticamente.', 'Pastes copied nodes, and also images or files from the clipboard: they become nodes automatically.') },
                      { keys: ['Ctrl', 'X'], desc: window.t('Cortar nodos', 'Cut nodes'),
                        help: window.t('Copia y elimina en un paso, para mover nodos entre tableros.', 'Copies and deletes in one step, to move nodes between boards.') },
                      { keys: ['F12', 'Ctrl+Shift+I'], desc: window.t('Consola de depuración', 'Toggle DevTools'),
                        help: window.t('Abre las herramientas de desarrollo del navegador. Útil solo para diagnosticar fallos: si algo va mal, aquí aparece el motivo.', 'Opens the browser developer tools. Only useful for diagnosing problems: if something breaks, the reason shows up here.') },
                      { keys: ['Ctrl', window.t('Botón central', 'Middle button')], desc: window.t('Paneo de cámara global', 'Global camera panning'),
                        help: window.t('Mueve el lienzo arrastrando con la rueda presionada, sin tocar ningún nodo por el camino.', 'Moves the canvas by dragging with the wheel pressed, without touching any node along the way.') },
                      { keys: ['Shift', 'Click'], desc: window.t('Selección múltiple individual', 'Toggle item selection'),
                        help: window.t('Añade o quita un nodo de la selección sin perder los que ya tenías elegidos.', 'Adds or removes one node from the selection without losing the ones already picked.') },
                      { keys: ['Shift', window.t('Arrastrar', 'Drag')], desc: window.t('Seleccionar por recuadro', 'Box selection'),
                        help: window.t('Dibuja un rectángulo y selecciona todo lo que quede dentro, sumándolo a lo ya seleccionado.', 'Draws a rectangle and selects everything inside it, adding to the current selection.') },
                      { keys: ['Alt', window.t('Arrastrar', 'Drag')], desc: window.t('Desplazar lienzo (Paneo)', 'Pan the canvas'),
                        help: window.t('Mueve la vista arrastrando desde cualquier punto, incluso encima de un nodo, sin moverlo.', 'Moves the view by dragging from anywhere, even over a node, without moving it.') },
                      { keys: ['Ctrl', window.t('Rueda', 'Wheel')], desc: window.t('Acercar / Alejar (Zoom)', 'Zoom In / Out'),
                        help: window.t('Acerca o aleja manteniendo bajo el cursor el punto que estabas mirando.', 'Zooms in or out keeping the point under the cursor where it was.') },
                      { keys: ['↑', '↓', '←', '→'], desc: window.t('Mover nodo seleccionado', 'Move selected node'),
                        help: window.t('Desplaza el nodo elegido paso a paso, para ajustarlo con precisión cuando arrastrar se queda corto.', 'Nudges the selected node step by step, for precision that dragging cannot give.') },
                      { keys: [window.t('Doble clic', 'Double click')], desc: window.t('Editar texto / Renombrar', 'Edit text / Rename'),
                        help: window.t('Entra a editar el nodo. En pantallas táctiles NO se usa: ahí se edita con el botón "Editar" de la barra del nodo, porque dos toques seguidos son lo que uno hace al arrastrar.', 'Enters edit mode. NOT used on touch screens: there you edit with the "Edit" button on the node bar, since two quick taps is what dragging looks like.') },
                      { keys: [window.t('Clic derecho', 'Right click')], desc: window.t('Creación rápida / Opciones', 'Quick-create / Options'),
                        help: window.t('Sobre el lienzo vacío abre el menú de crear nodos. Sobre un texto seleccionado ofrece cortar, copiar, pegar y enlazar. Con el dedo equivale a dejar el dedo puesto.', 'On empty canvas it opens the create menu. On selected text it offers cut, copy, paste and link. With a finger, press and hold does the same.') },
                      { keys: ['Tab', 'Enter'], desc: window.t('Navegar y editar celdas (Tablas)', 'Navigate and edit cells (Tables)'),
                        help: window.t('Dentro de una tabla, Tab salta a la celda siguiente y Enter entra a editarla, como en una hoja de cálculo.', 'Inside a table, Tab moves to the next cell and Enter starts editing it, like a spreadsheet.') },
                      { keys: [window.t('Supr', 'Del'), 'Backspace'], desc: window.t('Eliminar elemento', 'Delete item'),
                        help: window.t('Borra los nodos o conectores seleccionados. Dentro de una celda de tabla borra su contenido en lugar del nodo entero.', 'Deletes the selected nodes or connectors. Inside a table cell it clears the cell instead of the whole node.') },
                      { keys: ['Esc'], desc: window.t('Limpiar selección / Cerrar', 'Clear selection / Close'),
                        help: window.t('Sale del modo edición, suelta la herramienta activa y cierra menús y ventanas.', 'Leaves edit mode, drops the active tool, and closes menus and dialogs.') }
                    ].map((sh, idx) => (
                      <div key={idx} className="odi-sh-row" onMouseEnter={(e)=>showTip(e, sh.help)} onMouseLeave={()=>setShortcutTip(null)} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px', padding: '6px 8px', background: 'var(--bg-main, #FAF8F6)', borderRadius: '6px', border: '1.5px solid var(--line-soft, #E5E1DD)' }}>
                        <span style={{ color: 'var(--text, #1A1A1A)', fontWeight: '500' }}>{sh.desc}</span>
                        <div style={{ display: 'flex', gap: '3px' }}>
                          {sh.keys.map((k, ki) => (
                            <kbd key={ki} style={{ 
                              background: 'var(--bg-card, #FFFFFF)', 
                              color: 'var(--text, #1A1A1A)', 
                              border: '1.5px solid var(--line, #595459)', 
                              borderRadius: '4px', 
                              padding: '1.5px 5px', 
                              fontSize: '10px', 
                              fontWeight: '700', 
                              boxShadow: '1px 1px 0 var(--line, #595459)',
                              fontFamily: 'var(--font-mono, monospace)',
                              margin: 0
                            }}>{window.odiTecla ? window.odiTecla(k) : k}</kbd>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
            
            <div style={{ display: 'flex', justifyContent: 'flex-end', borderTop: '1px solid var(--line-soft, #E5E1DD)', paddingTop: '12px', marginTop: '4px' }}>
              <button
                className="btn btn-ghost"
                onClick={() => setSettingsOpen(false)}
                style={{ 
                  padding: '8px 16px', 
                  fontSize: '13px', 
                  borderRadius: '8px', 
                  border: '1.5px solid var(--line-soft, #E5E1DD)', 
                  cursor: 'pointer',
                  background: 'transparent',
                  color: 'var(--text, #1A1A1A)'
                }}
              >
                {window.t('Cerrar', 'Close')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* User Profile Modal */}
      {/* User Profile Modal */}
      {coronaOpen && window.VentanaCorona && (
        <window.VentanaCorona
          esPatrocinador={esPatrocinador}
          onCerrar={() => setCoronaOpen(false)}
          onConcedida={() => setEsPatrocinador(true)}
        />
      )}

      {userModalOpen && (
        <div className="doc-modal-overlay" style={{ zIndex: 10000, display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'fixed', top: 0, left: 0, width: '100%', height: '100%', background: 'rgba(0,0,0,0.45)' }} onClick={() => setUserModalOpen(false)}>
          <div className="odi-dialog" style={{ width: '400px', background: 'var(--bg, #FAF9F6)', border: '1.5px solid var(--line, #595459)', padding: '24px', borderRadius: '12px', boxShadow: 'var(--pop-md)' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span className="material-symbols-rounded" style={{ fontSize: '24px', color: 'var(--olive, #6A8546)' }}>
                  {userProfile ? 'account_circle' : 'login'}
                </span>
                <h3 style={{ margin: 0, fontSize: '18px', fontWeight: '700', color: 'var(--ink, #1A1A1A)' }}>
                  {userProfile ? window.t('Perfil de Colaborador', 'Collaborator Profile') : window.t('Iniciar sesión', 'Sign In')}
                </h3>
              </div>
              <button className="icon-btn lift" onClick={() => setUserModalOpen(false)}>
                <span className="material-symbols-rounded">close</span>
              </button>
            </div>

            {!userProfile ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {!waitingForWebLogin ? (
                  <>
                    <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-soft, #595459)', lineHeight: '1.5' }}>
                      {/* Ya no es cierto que haga falta cuenta para colaborar:
                          las sesiones en vivo funcionan sin ninguna. Decir lo
                          contrario espantaba a quien solo quería entrar con un
                          código. Google hace falta únicamente para Drive. */}
                      {window.t(
                        'Google solo hace falta para guardar tus lienzos en tu Google Drive y llevarlos entre computadores. Para trabajar en vivo con alguien no necesitas cuenta: basta con el código de la sesión.',
                        'Google is only needed to keep your canvases in your own Google Drive and carry them between machines. Working live with someone needs no account at all: the session code is enough.'
                      )}
                    </p>

                    {loginError && (
                      <div style={{ padding: '10px 12px', background: 'rgba(230, 84, 79, 0.1)', border: '1.5px solid var(--wine, #E6544F)', borderRadius: '8px', fontSize: '12px', color: 'var(--wine, #E6544F)', fontWeight: '600' }}>
                        {loginError}
                      </div>
                    )}

                    <button
                      className="btn lift"
                      onClick={() => {
                        startGoogleAuthFlow(false);
                        window.playAudioTone && window.playAudioTone('click');
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '10px',
                        padding: '12px',
                        borderRadius: '8px',
                        border: '1.5px solid var(--line, #595459)',
                        background: '#FFFFFF',
                        color: '#1A1A1A',
                        fontWeight: '700',
                        fontSize: '13.5px',
                        cursor: 'pointer',
                        boxShadow: 'var(--pop-sm)'
                      }}
                    >
                      <svg width="18" height="18" viewBox="0 0 18 18">
                        <path fill="#4285F4" d="M17.64 9.2c0-.63-.06-1.25-.16-1.84H9v3.47h4.84c-.21 1.12-.84 2.07-1.79 2.7l2.8 2.17c1.64-1.51 2.59-3.74 2.59-6.5z"/>
                        <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.8-2.17c-.78.52-1.78.83-3.16.83-2.43 0-4.49-1.64-5.22-3.85H.91v2.24C2.4 15.82 5.5 18 9 18z"/>
                        <path fill="#FBBC05" d="M3.78 10.63c-.19-.57-.3-1.18-.3-1.8s.11-1.23.3-1.8V4.78H.91C.33 5.93 0 7.23 0 8.63s.33 2.7 1.01 3.85l2.77-2.22z"/>
                        <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58C13.47 1.09 11.43 0 9 0 5.5 0 2.4 2.18.91 5.16l2.87 2.24C4.51 5.22 6.57 3.58 9 3.58z"/>
                      </svg>
                      <span>{window.t('Iniciar sesión con Google', 'Sign in with Google')}</span>
                    </button>

                    {/* Aquí estaba también "Unirme a una sesión con un código".
                        Se puso pensando en quien abre la aplicación desde el
                        móvil, se encuentra con que Google no le deja pasar y lo
                        único que quería era entrar al lienzo de alguien. Pero
                        ese botón ya está fuera, en la barra de arriba, y ahí
                        sigue estando en el móvil —solo pierde el rótulo y se
                        queda el icono, ver .ms-join-top en styles.css—. Dos
                        botones iguales, uno encima del otro, no dan dos
                        caminos: dan la duda de si llevan al mismo sitio. El
                        párrafo de arriba ya explica que para trabajar en vivo
                        no hace falta cuenta. */}
                  </>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', alignItems: 'center', textAlign: 'center', padding: '10px 0' }}>
                    <div style={{ position: 'relative', width: '48px', height: '48px', display: 'grid', placeItems: 'center' }}>
                      <span className="material-symbols-rounded" style={{ fontSize: '32px', color: 'var(--olive, #6A8546)', animation: 'spin 2s linear infinite' }}>
                        progress_activity
                      </span>
                    </div>
                    <style>{`
                      @keyframes spin {
                        0% { transform: rotate(0deg); }
                        100% { transform: rotate(360deg); }
                      }
                    `}</style>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <span style={{ fontSize: '14px', fontWeight: '700', color: 'var(--ink, #1A1A1A)' }}>
                        {window.t('Esperando inicio de sesión...', 'Waiting for sign-in...')}
                      </span>
                      <span style={{ fontSize: '12px', color: 'var(--text-soft, #595459)', lineHeight: '1.4' }}>
                        {window.t(
                          'Hemos abierto una pestaña en tu navegador web de internet. Por favor, inicia sesión allí.',
                          'We opened a tab in your default web browser. Please sign in there.'
                        )}
                      </span>
                    </div>

                    <button
                      className="btn lift"
                      onClick={() => {
                        if (window.electronAPI && window.electronAPI.startGoogleLogin) {
                          window.electronAPI.startGoogleLogin();
                        } else if (window.ODINOTE_PLATFORM === 'android') {
                          // En el teléfono, un intento nuevo: el viejo se abandona.
                          startGoogleAuthFlow(false);
                        }
                      }}
                      style={{ padding: '8px 12px', fontSize: '12px', fontWeight: '700', borderRadius: '6px', border: '1.5px solid var(--line)', background: '#FFFFFF', color: '#1A1A1A', cursor: 'pointer' }}
                    >
                      {window.t('Abrir página de nuevo', 'Re-open page')}
                    </button>

                    <button
                      className="btn lift"
                      onClick={() => {
                        setWaitingForWebLogin(false);
                        // En el teléfono se corta de verdad la espera (deja de
                        // escuchar en 127.0.0.1) y lo que llegue luego se ignora.
                        intentoMovilRef.current++;
                        if (window.ODINOTE_PLATFORM === 'android' && window.odiGoogleMovil) window.odiGoogleMovil.cancelar();
                        window.playAudioTone && window.playAudioTone('click');
                      }}
                      style={{ marginTop: '8px', padding: '6px 14px', borderRadius: '6px', border: '1.5px solid var(--wine, #E6544F)', color: 'var(--wine, #E6544F)', background: 'transparent', fontWeight: '700', fontSize: '11.5px', cursor: 'pointer' }}
                    >
                      {window.t('Cancelar', 'Cancel')}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '14px', padding: '12px', background: 'var(--bg-card, #FFFFFF)', border: '1.5px solid var(--line-soft, #E5E1DD)', borderRadius: '8px' }}>
                  {userProfile.picture.startsWith('http') ? (
                    <img src={userProfile.picture} alt="Avatar" style={{ width: '40px', height: '40px', borderRadius: '50%', objectFit: 'cover' }} />
                  ) : (
                    <div style={{ width: '40px', height: '40px', borderRadius: '50%', background: 'var(--olive, #6A8546)', color: 'white', display: 'grid', placeItems: 'center', fontSize: '18px', fontWeight: '700' }}>
                      {userProfile.picture}
                    </div>
                  )}
                  <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
                    <span style={{ fontSize: '14px', fontWeight: '700', color: 'var(--ink, #1A1A1A)' }}>{userProfile.name}</span>
                    <span style={{ fontSize: '12px', color: 'var(--text-soft, #595459)' }}>{userProfile.email}</span>
                  </div>
                </div>

                {userProfile.accessToken ? (
                  <div style={{ padding: '10px 12px', background: 'rgba(144, 185, 104, 0.1)', border: '1.5px solid var(--brand-green, #90B968)', borderRadius: '8px', fontSize: '12.5px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span className="material-symbols-rounded" style={{ color: 'var(--brand-green, #90B968)', fontSize: '18px' }}>check_circle</span>
                    <span style={{ fontWeight: '600', color: 'var(--ink, #1A1A1A)' }}>
                      {window.t('Conectado mediante Google', 'Connected via Google')}
                    </span>
                  </div>
                ) : (
                  <div style={{ padding: '10px 12px', background: 'rgba(230, 84, 79, 0.08)', border: '1.5px solid var(--wine, #E6544F)', borderRadius: '8px', fontSize: '12.5px', display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <span className="material-symbols-rounded" style={{ color: 'var(--wine, #E6544F)', fontSize: '18px' }}>sync_problem</span>
                    <span style={{ fontWeight: '600', color: 'var(--ink, #1A1A1A)', flex: 1 }}>
                      {window.t('El acceso a Google Drive caducó (dura ~1 hora).', 'Google Drive access expired (lasts ~1 hour).')}
                    </span>
                    <button
                      className="btn lift"
                      onClick={() => { startGoogleAuthFlow(true); window.playAudioTone && window.playAudioTone('click'); }}
                      style={{ padding: '6px 12px', borderRadius: '6px', background: 'var(--olive, #6A8546)', color: 'white', border: 'none', fontWeight: '700', fontSize: '12px', cursor: 'pointer', flexShrink: 0 }}
                    >
                      {window.t('Renovar', 'Renew')}
                    </button>
                  </div>
                )}

                {/* Aqui estaba tambien el panel de reclamar una donacion, y
                    salia dos veces: una aqui y otra en la ventana de la
                    corona. Dos formularios iguales en dos sitios distintos no
                    dan mas oportunidades de encontrarlo, dan la duda de si son
                    lo mismo. Se queda donde vive la corona. */}

                <div style={{ borderTop: '1px solid var(--line-soft, #E5E1DD)', paddingTop: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <button
                    className="btn lift"
                    onClick={() => {
                      window.customConfirm(window.t('¿Seguro que quieres cerrar sesión? Tus lienzos dejarán de guardarse en tu Google Drive hasta que vuelvas a entrar. Las sesiones en vivo siguen funcionando sin cuenta.', 'Are you sure you want to sign out? Your canvases will stop saving to your Google Drive until you sign in again. Live sessions keep working without an account.'))
                        .then((accepted) => {
                          if (accepted) {
                            const g = apiGoogle();
                            if (g && g.googleSignOut) g.googleSignOut();
                            setUserProfile(null);
                            localStorage.removeItem('odinote.google_profile');
                            window.playAudioTone && window.playAudioTone('click');
                          }
                        });
                    }}
                    style={{
                      padding: '8px 14px',
                      borderRadius: '6px',
                      border: '1.5px solid var(--wine, #E6544F)',
                      color: 'var(--wine, #E6544F)',
                      background: 'transparent',
                      fontWeight: '700',
                      fontSize: '12px',
                      cursor: 'pointer'
                    }}
                  >
                    {window.t('Cerrar sesión', 'Sign out')}
                  </button>

                  <button
                    className="btn lift"
                    onClick={() => setUserModalOpen(false)}
                    style={{
                      padding: '8px 18px',
                      borderRadius: '6px',
                      background: 'var(--olive, #6A8546)',
                      color: 'white',
                      border: 'none',
                      fontWeight: '700',
                      fontSize: '12px',
                      cursor: 'pointer'
                    }}
                  >
                    {window.t('Aceptar', 'Accept')}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Canvas Sharing Modal */}
      {sharingModalOpen && (() => {
        const project = projects.find(p => p.id === activeSharingProjectId);
        if (!project) return null;
        // Los tres escalones para poder compartir, en orden. No son opcionales
        // y no se pueden saltar: sin Drive el proyecto no sale de este disco,
        // así que "compartirlo" sería enseñarle a otro una carpeta vacía.
        const conCuenta = !!userProfile;
        const conDrive = !!(userProfile && userProfile.accessToken);
        const enLinea = !!project.isPublic;
        // 'Online' es una marca guardada en el proyecto, pero sin cuenta de
        // Google detrás no significa NADA: no se puede subir, ni invitar, ni
        // abrir una sesión. Mostrarla igual producía una ventana que se
        // contradecía sola — arriba "1 · ONLINE EN TU DRIVE" y tres líneas más
        // abajo "inicia sesión con tu cuenta de Google" sin marcar.
        //
        // Así que todo lo que dependa de la cuenta se mira contra esto, no
        // contra la marca del proyecto.
        const operativo = conCuenta && conDrive && enLinea;
        const puedeCompartir = operativo;
        return (
          <div className="doc-modal-overlay" style={{ zIndex: 10000, display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'fixed', top: 0, left: 0, width: '100%', height: '100%', background: 'rgba(0,0,0,0.45)' }} onClick={() => setSharingModalOpen(false)}>
            <div className="odi-dialog" style={{ width: '480px', background: 'var(--bg, #FAF9F6)', border: '1.5px solid var(--line, #595459)', padding: '24px', borderRadius: '12px', boxShadow: 'var(--pop-md)' }} onClick={(e) => e.stopPropagation()}>
              
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span className="material-symbols-rounded" style={{ fontSize: '24px', color: 'var(--olive, #6A8546)' }}>share</span>
                  <h3 style={{ margin: 0, fontSize: '18px', fontWeight: '700', color: 'var(--ink, #1A1A1A)' }}>
                    {window.t('Colaboración en línea', 'Online Collaboration')}
                  </h3>
                </div>
                <button className="icon-btn lift" onClick={() => { setSharingModalOpen(false); }}>
                  <span className="material-symbols-rounded">close</span>
                </button>
              </div>

              {/* Esta ventana contesta a DOS preguntas muy distintas, y antes
                  las tenía revueltas: «quiero entrar donde me han invitado» y
                  «quiero abrir esto mío a los demás».

                  La primera no necesita nada de nada: ni cuenta de Google, ni
                  Drive, ni tener nada guardado. La segunda necesita Drive
                  obligatoriamente, porque es donde vive el proyecto en cuanto
                  deja de ser solo tuyo: sin él, quien entre ve los recuadros
                  pero no las imágenes ni los audios, que siguen en tu disco.

                  Por eso ya no hay un interruptor de Drive aparte. Encenderlo
                  y apagarlo por su cuenta dejaba estados que no significan
                  nada —"online sin nube"— y era la forma más rápida de que
                  compartir pareciera roto. Online y Drive son la misma
                  decisión, tomada una sola vez y en un solo sitio. */}

              {/* ── 1. Entrar donde me han invitado ──
                  Desaparece del todo si ya estás dentro de una sesión. Dejarlo
                  ahí apagado, diciendo "ya estás en una sesión", era una caja
                  entera de la ventana ocupada en contarte algo que ya sabías. */}
              {!salaCodigo && (
                <div style={{
                  border: '1.5px solid var(--line-soft, #D5D1CD)', borderRadius: '10px',
                  padding: '14px', marginBottom: '14px', background: 'var(--bg-card, #FFFFFF)',
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <span className="material-symbols-rounded" style={{ fontSize: 20, color: 'var(--text-soft)' }}>group_add</span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <strong style={{ fontSize: '13.5px' }}>{window.t('Entrar en la sesión de alguien', 'Join someone\'s session')}</strong>
                      <div style={{ fontSize: '11px', color: 'var(--text-soft)' }}>
                        {window.t('Solo el código de seis letras. Nada más.', 'Just the six-letter code. Nothing else.')}
                      </div>
                    </div>
                    <button
                      className="btn lift"
                      disabled={salaOcupada}
                      onClick={() => { setSalaError(null); setJoiningModalOpen(true); }}
                      style={{
                        padding: '8px 12px', borderRadius: '8px', flexShrink: 0,
                        background: 'transparent', color: 'var(--ink)',
                        border: '1.5px solid var(--olive, #6A8546)',
                        fontWeight: 700, fontSize: '12px', cursor: 'pointer',
                        opacity: salaOcupada ? 0.5 : 1,
                      }}
                    >
                      {window.t('Unirme', 'Join')}
                    </button>
                  </div>
                </div>
              )}

              {/* ── Guardar en Drive: una cosa por sí sola ──
                  Antes esto era "el paso 1" de compartir, y no lo es: guardar
                  tu proyecto en tu nube tiene valor aunque no se lo enseñes a
                  nadie nunca. Que además sea IMPRESCINDIBLE para compartir es
                  una consecuencia, no su motivo — y por eso se dice aquí, en
                  una línea, en vez de convertirlo en un escalón numerado. */}
              <div style={{
                border: '1.5px solid ' + (enLinea ? 'var(--brand-green, #90B968)' : 'var(--line-soft, #D5D1CD)'),
                borderRadius: '10px', padding: '14px', marginBottom: '14px',
                background: enLinea ? 'rgba(144, 185, 104, 0.08)' : 'var(--bg-card, #FFFFFF)',
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <span className="material-symbols-rounded" style={{ fontSize: 22, color: enLinea ? 'var(--brand-green, #90B968)' : 'var(--text-soft)' }}>
                    {enLinea ? 'cloud_done' : 'cloud_upload'}
                  </span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <strong style={{ fontSize: '13.5px' }}>
                      {window.t('Guardar en tu Google Drive', 'Save to your Google Drive')}
                    </strong>
                    <div style={{ fontSize: '11.5px', color: 'var(--text-soft)', lineHeight: 1.4 }}>
                      {enLinea
                        ? window.t('Se guarda en tu carpeta "Odinote". Ocupa espacio de tus 15 GB.', 'Saved in your "Odinote" folder. It uses space from your 15 GB.')
                        : window.t('Tus notas dejan de estar solo en este equipo. Se guardan en tu carpeta "Odinote" y ocupan espacio de tus 15 GB.', 'Your notes stop living only on this machine. They go to your "Odinote" folder and use space from your 15 GB.')}
                    </div>
                  </div>

                  {!conCuenta ? (
                    <button
                      className="btn lift"
                      onClick={() => { setSharingModalOpen(false); setUserModalOpen(true); }}
                      style={{ padding: '7px 12px', fontSize: '11.5px', fontWeight: 700, borderRadius: '7px', border: 'none', background: 'var(--olive, #6A8546)', color: 'white', cursor: 'pointer', flexShrink: 0 }}
                    >
                      {window.t('Iniciar sesión', 'Sign in')}
                    </button>
                  ) : !conDrive ? (
                    <button
                      className="btn lift"
                      onClick={() => { setSharingModalOpen(false); startGoogleAuthFlow(true); }}
                      style={{ padding: '7px 12px', fontSize: '11.5px', fontWeight: 700, borderRadius: '7px', border: 'none', background: 'var(--olive, #6A8546)', color: 'white', cursor: 'pointer', flexShrink: 0 }}
                    >
                      {window.t('Autorizar Drive', 'Authorise Drive')}
                    </button>
                  ) : !enLinea ? (
                    <button
                      className="btn lift"
                      onClick={() => { togglePublicProject(project.id); window.playAudioTone && window.playAudioTone('click'); }}
                      style={{ padding: '7px 12px', fontSize: '11.5px', fontWeight: 700, borderRadius: '7px', border: 'none', background: 'var(--olive, #6A8546)', color: 'white', cursor: 'pointer', flexShrink: 0 }}
                    >
                      {window.t('Guardar', 'Save')}
                    </button>
                  ) : (
                    <button
                      className="btn lift"
                      onClick={() => {
                        window.customConfirm(window.t(
                          '¿Dejar de guardarlo en tu Drive?\n\n· Lo que ya está subido se queda ahí.\n· Los colaboradores pierden el acceso.\n· Y no podrás compartirlo con nadie hasta que lo vuelvas a activar.',
                          'Stop saving it to your Drive?\n\n· What is already uploaded stays there.\n· Collaborators lose access.\n· And you will not be able to share it with anyone until you turn this back on.'
                        )).then((accepted) => {
                          if (!accepted) return;
                          if (salaCodigo) cierraSalaEnVivo();
                          togglePublicProject(project.id);
                          window.playAudioTone && window.playAudioTone('click');
                        });
                      }}
                      style={{ padding: '7px 12px', fontSize: '11.5px', fontWeight: 700, borderRadius: '7px', border: '1px solid var(--wine)', color: 'var(--wine)', background: 'transparent', cursor: 'pointer', flexShrink: 0 }}
                    >
                      {window.t('Quitar', 'Remove')}
                    </button>
                  )}
                </div>

                {!enLinea && (
                  <div style={{ marginTop: '10px', paddingTop: '10px', borderTop: '1px dashed var(--line-soft)', fontSize: '11px', color: 'var(--text-soft)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span className="material-symbols-rounded" style={{ fontSize: 15 }}>group</span>
                    <span>{window.t(
                      'Si además quieres compartirlo con alguien, esto hace falta sí o sí: es lo que permite que vean tus imágenes y no recuadros vacíos.',
                      'If you also want to share it with someone, this is required: it is what lets them see your images instead of empty frames.'
                    )}</span>
                  </div>
                )}

                {/* Un proyecto guardado con una versión vieja podía quedarse sin
                    la marca de Drive. Se arregla de un botón. */}
                {enLinea && !project.useGoogleDrive && (
                  <div style={{ marginTop: '10px', padding: '8px 10px', background: 'rgba(230, 84, 79, 0.06)', border: '1px solid var(--wine, #E6544F)', borderRadius: '7px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span className="material-symbols-rounded" style={{ color: 'var(--wine, #E6544F)', fontSize: '17px' }}>sync_problem</span>
                    <span style={{ flex: 1, fontSize: '11px', lineHeight: 1.35 }}>
                      {window.t('No se está subiendo a Drive: los invitados verían recuadros vacíos donde hay imágenes.', 'It is not uploading to Drive: guests would see empty frames where the images are.')}
                    </span>
                    <button
                      className="btn lift"
                      onClick={() => {
                        setProjects(prev => prev.map(p => p.id === project.id ? { ...p, useGoogleDrive: true } : p));
                        if (userProfile && userProfile.accessToken) {
                          uploadToGoogleDriveReal({ ...project, useGoogleDrive: true }, canvases, userProfile.accessToken)
                            .then(folderId => showToast(folderId
                              ? window.t('Proyecto sincronizado con tu Google Drive.', 'Project synced with your Google Drive.')
                              : (window.OdiDriveFallos ? window.OdiDriveFallos.explica(falloDriveRef.current) : window.t('No se pudo subir a Google Drive.', 'Could not upload to Google Drive.')), folderId ? 'success' : 'error'));
                        }
                        window.playAudioTone && window.playAudioTone('click');
                      }}
                      style={{ padding: '4px 9px', fontSize: '10.5px', fontWeight: 700, background: 'var(--olive)', color: 'white', border: 'none', borderRadius: '5px', cursor: 'pointer', flexShrink: 0 }}
                    >
                      {window.t('Arreglar', 'Fix')}
                    </button>
                  </div>
                )}
              </div>
              {/* ── Compartir: UN interruptor, y con él la sesión viva ──
                  Todo lo anterior fallaba por lo mismo: presentaba las piezas
                  sueltas y dejaba al usuario adivinar cuáles se necesitan entre
                  sí. Aquí hay una sola pregunta —¿lo comparto o no?— y en cuanto
                  se dice que sí, el código EXISTE. No hay un segundo botón de
                  "empezar sesión": compartir es tener la sesión abierta.

                  Y el papel de cada persona se decide donde está esa persona,
                  con sus botones al lado, no eligiendo a ciegas antes de que
                  llegue nadie. */}
              {operativo && (() => {
                // «Sin anfitrión» no funcionó nunca: se añadió en agosto con
                // Firestore apagado desde julio (ENABLE_FIRESTORE_SYNC), así
                // que el interruptor se encendía, cerraba la sesión con código
                // y no subía nada. Lo que prometía —verlo sin que estés— lo hace
                // ahora el enlace para ver. Los proyectos que lo tengan puesto
                // se tratan como si no.
                const sinAnfitrion = false;
                const compartiendo = !!salaCodigo || sinAnfitrion;

                const enciende = () => {
                  window.playAudioTone && window.playAudioTone('click');
                  if (!sinAnfitrion) abreSalaEnVivo();
                };
                const apaga = () => {
                  window.playAudioTone && window.playAudioTone('click');
                  if (salaCodigo) cierraSalaEnVivo();
                  if (sinAnfitrion) setProjects(prev => prev.map(p => p.id === project.id ? { ...p, sincroInstantanea: false } : p));
                };

                return (
                <div style={{
                  border: '1.5px solid ' + (compartiendo ? 'var(--brand-green, #90B968)' : 'var(--line-soft, #D5D1CD)'),
                  borderRadius: '10px', padding: '14px',
                  background: compartiendo ? 'rgba(144, 185, 104, 0.08)' : 'var(--bg-card, #FFFFFF)',
                }}>
                  {/* El interruptor */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <span className="material-symbols-rounded" style={{ fontSize: 22, color: compartiendo ? 'var(--brand-green, #90B968)' : 'var(--text-soft)' }}>
                      {compartiendo ? 'group' : 'group_off'}
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <strong style={{ fontSize: '13.5px' }}>{window.t('Compartir este proyecto', 'Share this project')}</strong>
                      <div style={{ fontSize: '11.5px', color: 'var(--text-soft)', lineHeight: 1.4 }}>
                        {compartiendo
                          ? window.t('Está abierto: quien tenga el código puede entrar.', 'It is open: anyone with the code can come in.')
                          : window.t('Ahora mismo no lo ve nadie más que tú.', 'Right now nobody but you can see it.')}
                      </div>
                    </div>
                    <button
                      className="btn lift"
                      disabled={salaOcupada}
                      onClick={compartiendo ? apaga : enciende}
                      style={{
                        padding: '7px 14px', fontSize: '11.5px', fontWeight: 700, borderRadius: '999px',
                        cursor: 'pointer', flexShrink: 0, opacity: salaOcupada ? 0.6 : 1,
                        border: '1.5px solid ' + (compartiendo ? 'var(--wine)' : 'var(--olive, #6A8546)'),
                        background: compartiendo ? 'transparent' : 'var(--olive, #6A8546)',
                        color: compartiendo ? 'var(--wine)' : 'white',
                      }}
                    >
                      {salaOcupada ? window.t('Abriendo…', 'Opening…')
                        : compartiendo ? window.t('Dejar de compartir', 'Stop sharing')
                        : window.t('Compartir', 'Share')}
                    </button>
                  </div>

                  {compartiendo && (
                    <>
                      {/* ── El código, que existe desde el momento en que se comparte ── */}
                      {!sinAnfitrion && salaCodigo && (
                        <div style={{ marginTop: '14px' }}>
                          <div style={{ fontSize: '10.5px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-soft)', marginBottom: '7px' }}>
                            {window.t('Dale este código a quien quieras', 'Give this code to whoever you want')}
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <code style={{
                              flex: 1, fontFamily: 'var(--font-mono, monospace)', fontSize: '20px', fontWeight: 800,
                              letterSpacing: '0.16em', textAlign: 'center', padding: '9px',
                              background: 'var(--bg-main, #E5E1DD)', borderRadius: '8px', color: 'var(--ink)',
                            }}>{salaCodigo}</code>
                            <button
                              className="btn"
                              onClick={() => {
                                copiaAlPortapapeles(salaCodigo);
                                window.playAudioTone && window.playAudioTone('click');
                                setCodigoCopiado(true);
                                setTimeout(() => setCodigoCopiado(false), 1800);
                              }}
                              style={{
                                display: 'flex', alignItems: 'center', gap: '5px', padding: '9px 12px', borderRadius: '8px',
                                border: '1.5px solid ' + (codigoCopiado ? 'var(--brand-green, #90B968)' : 'var(--line-soft)'),
                                color: codigoCopiado ? 'var(--brand-green, #90B968)' : 'inherit',
                                cursor: 'pointer', fontSize: '12px', fontWeight: 700,
                              }}
                            >
                              <span className="material-symbols-rounded" style={{ fontSize: 16 }}>{codigoCopiado ? 'check' : 'content_copy'}</span>
                              <span>{codigoCopiado ? window.t('Copiado', 'Copied') : window.t('Copiar', 'Copy')}</span>
                            </button>
                          </div>
                        </div>
                      )}

                      {/* ── Quién hay dentro, con sus permisos al lado ── */}
                      {!sinAnfitrion && salaCodigo && (
                        <div style={{ marginTop: '12px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '7px' }}>
                            <span style={{ fontSize: '10.5px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-soft)' }}>
                              {window.t('Dentro ahora', 'In right now')}
                            </span>
                            <span style={{ fontSize: '10.5px', color: 'var(--text-soft)' }}>
                              {salaGente.length <= 1
                                ? window.t('solo tú, de momento', 'just you, for now')
                                : window.t(`${salaGente.length} personas`, `${salaGente.length} people`)}
                            </span>
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', maxHeight: '160px', overflowY: 'auto' }}>
                            {salaGente.map(persona => {
                              const soyYo = window.__odiVivo && window.__odiVivo.miUid() === persona.uid;
                              const rol = persona.rol || 'editor';
                              return (
                                <div key={persona.uid} style={{ display: 'flex', alignItems: 'center', gap: '7px', padding: '6px 8px', borderRadius: '7px', background: 'var(--bg-card, #FFFFFF)', border: '1px solid var(--line-soft)' }}>
                                  <span style={{ width: '9px', height: '9px', borderRadius: '50%', flexShrink: 0, background: (persona.cosmetica && persona.cosmetica.cursor) || persona.color || 'var(--line)' }}/>
                                  <span style={{ flex: 1, fontSize: '11.5px', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    {persona.nombre}{soyYo && <span style={{ fontWeight: 500, color: 'var(--text-soft)' }}> {window.t('(tú)', '(you)')}</span>}
                                  </span>
                                  {persona.anfitrion ? (
                                    <span style={{ fontSize: '9.5px', padding: '2px 6px', background: 'var(--olive-l, #EAEFE2)', color: 'var(--olive)', borderRadius: '4px', fontWeight: 700 }}>
                                      {window.t('Anfitrión', 'Host')}
                                    </span>
                                  ) : salaAnfitrion ? (
                                    <>
                                      {/* Aquí es donde se decide el permiso: al lado de la
                                          persona a la que se le está dando, no a ciegas
                                          antes de que llegue nadie. */}
                                      <div style={{ display: 'flex', borderRadius: '999px', overflow: 'hidden', border: '1.5px solid var(--line-soft, #D5D1CD)', flexShrink: 0 }}>
                                        {[
                                          { id: 'editor', icono: 'edit', texto: window.t('Editor', 'Editor') },
                                          { id: 'lector', icono: 'visibility', texto: window.t('Lector', 'Reader') },
                                        ].map(op => (
                                          <button
                                            key={op.id}
                                            className="btn"
                                            onClick={() => { if (rol !== op.id) cambiaRolEnSala(persona.uid, op.id); }}
                                            style={{
                                              display: 'flex', alignItems: 'center', gap: '3px', padding: '2px 8px',
                                              border: 'none', cursor: 'pointer', fontSize: '10px', fontWeight: 700,
                                              background: rol === op.id ? 'var(--olive, #6A8546)' : 'transparent',
                                              color: rol === op.id ? '#FFFFFF' : 'var(--text-soft)',
                                            }}
                                          >
                                            <span className="material-symbols-rounded" style={{ fontSize: 12 }}>{op.icono}</span>
                                            <span>{op.texto}</span>
                                          </button>
                                        ))}
                                      </div>
                                      <button className="icon-btn danger" title={window.t('Sacar de la sesión', 'Remove from session')} onClick={() => expulsaDeSala(persona)} style={{ padding: '2px' }}>
                                        <span className="material-symbols-rounded" style={{ fontSize: 15 }}>person_remove</span>
                                      </button>
                                    </>
                                  ) : (
                                    <span style={{ fontSize: '9.5px', padding: '2px 6px', background: 'var(--bg-main, #E5E1DD)', color: 'var(--text-soft)', borderRadius: '4px', fontWeight: 700 }}>
                                      {rol === 'lector' ? window.t('Solo lectura', 'Read only') : window.t('Editor', 'Editor')}
                                    </span>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* ── Y por último, el acceso permanente por cuenta de Google ── */}
                      <div style={{ marginTop: '14px', paddingTop: '12px', borderTop: '1px solid var(--line-soft)' }}>
                        <div style={{ fontSize: '10.5px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-soft)', marginBottom: '7px' }}>
                          {window.t('Además, acceso permanente por Google', 'Also, permanent access by Google')}
                        </div>
                        <div style={{ display: 'flex', gap: '6px', marginBottom: '6px' }}>
                          <input
                            type="email"
                            value={inviteEmail}
                            onChange={(e) => setInviteEmail(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !inviteBusy) {
                                setInviteBusy(true);
                                inviteCollaboratorByGoogle(project, inviteEmail).then(ok => { setInviteBusy(false); if (ok) setInviteEmail(''); });
                              }
                            }}
                            placeholder={window.t('correo@gmail.com del invitado', 'guest email@gmail.com')}
                            style={{ flex: 1, padding: '7px 10px', fontSize: '12px', border: '1.5px solid var(--line-soft, #D5D1CD)', borderRadius: '6px', background: 'var(--bg-card, #FFFFFF)', color: 'var(--ink, #1A1A1A)' }}
                          />
                          <button
                            className="btn lift"
                            disabled={inviteBusy}
                            onClick={() => {
                              if (inviteBusy) return;
                              setInviteBusy(true);
                              inviteCollaboratorByGoogle(project, inviteEmail).then(ok => { setInviteBusy(false); if (ok) setInviteEmail(''); });
                              window.playAudioTone && window.playAudioTone('click');
                            }}
                            style={{ padding: '4px 10px', fontSize: '11px', background: 'var(--olive)', color: 'white', border: 'none', borderRadius: '6px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px', fontWeight: 700, opacity: inviteBusy ? 0.6 : 1 }}
                          >
                            <span className="material-symbols-rounded" style={{ fontSize: 13 }}>{inviteBusy ? 'hourglass_top' : 'person_add'}</span>
                            <span>{inviteBusy ? window.t('Invitando…', 'Inviting…') : window.t('Invitar', 'Invite')}</span>
                          </button>
                        </div>
                        <p style={{ margin: '0 0 8px 0', fontSize: '10.5px', color: 'var(--text-soft)', lineHeight: 1.4 }}>
                          {window.t(
                            'Esto no caduca con la sesión: se comparte la carpeta en tu Drive y esa cuenta entra siempre, hasta que se lo quites.',
                            'This does not expire with the session: the folder in your Drive is shared and that account can always get in, until you take it away.'
                          )}
                        </p>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', maxHeight: '120px', overflowY: 'auto' }}>
                          {(project.collaborators || []).map((col, cIdx) => (
                            <div key={cIdx} style={{ display: 'flex', alignItems: 'center', gap: '7px', padding: '6px 8px', borderRadius: '7px', background: 'var(--bg-card, #FFFFFF)', border: '1px solid var(--line-soft)' }}>
                              <div style={{ width: '20px', height: '20px', borderRadius: '50%', background: 'var(--line-soft, #D5D1CD)', color: 'var(--text-soft)', display: 'grid', placeItems: 'center', fontSize: '9.5px', fontWeight: 700, flexShrink: 0 }}>
                                {col.name.charAt(0).toUpperCase()}
                              </div>
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <div style={{ fontSize: '11.5px', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{col.name}</div>
                                <div style={{ fontSize: '9px', color: 'var(--text-soft)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{col.id}</div>
                              </div>
                              <button
                                className="icon-btn danger"
                                title={window.t('Quitarle el acceso', 'Remove their access')}
                                onClick={() => {
                                  window.customConfirm(window.t('¿Eliminar a este colaborador? También se revocará su acceso a la carpeta de Drive.', 'Remove this collaborator? Their access to the Drive folder will also be revoked.'))
                                    .then((accepted) => { if (accepted) { removeCollaboratorByGoogle(project, col); window.playAudioTone && window.playAudioTone('click'); } });
                                }}
                                style={{ padding: '2px', flexShrink: 0 }}
                              >
                                <span className="material-symbols-rounded" style={{ fontSize: 15 }}>delete</span>
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    </>
                  )}

                  {salaError && (
                    <p style={{ margin: '10px 0 0 0', fontSize: '11.5px', color: 'var(--wine, #E6544F)', lineHeight: 1.4 }}>{salaError}</p>
                  )}
                </div>
                );
              })()}

              {/* ── El enlace para ver ──
                  Aparte de la sesión en vivo, porque no la necesita: es para que
                  lo vea quien sea, cuando sea, sin cuenta ni código y aunque tú
                  tengas Oddinote cerrado. Ver src/vista.js. */}
              {operativo && window.OdiVista && (() => {
                const id = project.enlaceVista;
                const url = id ? window.OdiVista.enlace(id) : '';
                const sinSubir = window.OdiVista.prepara(canvases, project.id).sinSubir;
                return (
                  <div style={{
                    marginTop: '12px', borderRadius: '10px', padding: '14px',
                    border: '1.5px solid ' + (id ? 'var(--brand-green, #90B968)' : 'var(--line-soft, #D5D1CD)'),
                    background: id ? 'rgba(144, 185, 104, 0.08)' : 'var(--bg-card, #FFFFFF)',
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <span className="material-symbols-rounded" style={{ fontSize: 22, color: id ? 'var(--brand-green, #90B968)' : 'var(--text-soft)' }}>link</span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <strong style={{ fontSize: '13.5px' }}>{window.t('Enlace para ver', 'View-only link')}</strong>
                        <div style={{ fontSize: '11.5px', color: 'var(--text-soft)', lineHeight: 1.4 }}>
                          {id
                            ? window.t('Quien tenga el enlace lo abre en el navegador, sin cuenta ni código, aunque tú no estés. Puede moverse y entrar en los tableros, pero no cambiar nada.', 'Whoever has the link opens it in the browser, with no account or code, even when you are not around. They can move around and open the boards, but not change anything.')
                            : window.t('Para que alguien lo vea en el navegador sin cuenta ni código, aunque tú no estés conectado. Podrá moverse y entrar en los tableros, pero no cambiar nada.', 'So someone can see it in the browser with no account or code, even when you are offline. They can move around and open the boards, but not change anything.')}
                        </div>
                      </div>
                      <button
                        className="btn lift"
                        disabled={vistaOcupada}
                        onClick={() => (id ? quitaEnlaceVista(project) : creaEnlaceVista(project))}
                        style={{
                          padding: '7px 14px', fontSize: '11.5px', fontWeight: 700, borderRadius: '999px',
                          cursor: 'pointer', flexShrink: 0, opacity: vistaOcupada ? 0.6 : 1,
                          border: '1.5px solid ' + (id ? 'var(--wine)' : 'var(--olive, #6A8546)'),
                          background: id ? 'transparent' : 'var(--olive, #6A8546)',
                          color: id ? 'var(--wine)' : 'white',
                        }}
                      >
                        {vistaOcupada ? window.t('Un momento…', 'One moment…')
                          : id ? window.t('Quitar el enlace', 'Remove the link')
                          : window.t('Crear enlace', 'Create link')}
                      </button>
                    </div>

                    {id && (
                      <div style={{ marginTop: '12px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <input
                          readOnly
                          value={url}
                          onFocus={(e) => e.target.select()}
                          style={{
                            flex: 1, minWidth: 0, padding: '8px 10px', fontSize: '11.5px', fontFamily: 'var(--font-mono, monospace)',
                            border: '1.5px solid var(--line-soft, #D5D1CD)', borderRadius: '8px', background: 'var(--bg-main, #E5E1DD)', color: 'var(--ink)',
                          }}
                        />
                        <button
                          className="btn"
                          onClick={() => {
                            copiaAlPortapapeles(url);
                            window.playAudioTone && window.playAudioTone('click');
                            setVistaCopiada(true);
                            setTimeout(() => setVistaCopiada(false), 1800);
                          }}
                          style={{
                            display: 'flex', alignItems: 'center', gap: '5px', padding: '8px 12px', borderRadius: '8px', flexShrink: 0,
                            border: '1.5px solid ' + (vistaCopiada ? 'var(--brand-green, #90B968)' : 'var(--line-soft)'),
                            color: vistaCopiada ? 'var(--brand-green, #90B968)' : 'inherit',
                            cursor: 'pointer', fontSize: '12px', fontWeight: 700,
                          }}
                        >
                          <span className="material-symbols-rounded" style={{ fontSize: 16 }}>{vistaCopiada ? 'check' : 'content_copy'}</span>
                          <span>{vistaCopiada ? window.t('Copiado', 'Copied') : window.t('Copiar', 'Copy')}</span>
                        </button>
                      </div>
                    )}

                    <div style={{ marginTop: '8px', fontSize: '10.5px', color: 'var(--text-soft)', lineHeight: 1.4, display: 'flex', alignItems: 'flex-start', gap: '6px' }}>
                      <span className="material-symbols-rounded" style={{ fontSize: 14, marginTop: 1 }}>dns</span>
                      <span>{id
                        ? window.t('Se pone al día solo con lo que cambies, en menos de un minuto. Quitarlo lo borra del servidor y el enlace deja de abrir.', 'It keeps up with your changes by itself, within a minute. Removing it deletes it from the server and the link stops opening.')
                        : window.t('El texto y la posición de los nodos se copian al servidor de Oddinote para que se pueda abrir sin ti. Las imágenes siguen en tu Drive.', 'The text and position of the nodes are copied to Oddinote\'s server so it can be opened without you. Images stay in your Drive.')}
                      </span>
                    </div>

                    {sinSubir > 0 && (
                      <div style={{ marginTop: '8px', fontSize: '10.5px', color: 'var(--wine, #E6544F)', lineHeight: 1.4 }}>
                        {sinSubir === 1
                          ? window.t('1 archivo todavía no está en tu Drive: en el enlace saldría vacío hasta que se suba.', '1 file is not in your Drive yet: it would show empty in the link until it uploads.')
                          : window.t(`${sinSubir} archivos todavía no están en tu Drive: en el enlace saldrían vacíos hasta que se suban.`, `${sinSubir} files are not in your Drive yet: they would show empty in the link until they upload.`)}
                      </div>
                    )}
                    {vistaError && (
                      <p style={{ margin: '8px 0 0 0', fontSize: '11.5px', color: 'var(--wine, #E6544F)', lineHeight: 1.4 }}>{vistaError}</p>
                    )}
                  </div>
                );
              })()}
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '20px', borderTop: '1px solid var(--line-soft)', paddingTop: '12px' }}>
                <button
                  className="btn btn-ghost"
                  onClick={() => setSharingModalOpen(false)}
                  style={{
                    padding: '8px 16px',
                    borderRadius: '6px',
                    border: '1.5px solid var(--line-soft)',
                    fontWeight: '600',
                    fontSize: '13px',
                    cursor: 'pointer'
                  }}
                >
                  {window.t('Cerrar', 'Close')}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Canvas Joining Modal */}
      {joiningModalOpen && (() => {
        let tokenInputRef = React.createRef();
        // Al pulsar "Unirse", el teclado del móvil fuera.
        //
        // Ocupa media pantalla y tapa justo lo que hay que mirar mientras se
        // espera: en qué paso va la conexión y, si sale mal, el error. Se
        // quita quitándole el foco a la casilla; en el escritorio esto no se
        // nota porque no hay teclado que quitar.
        const intentaEntrar = () => {
          const casilla = tokenInputRef.current;
          const codigo = casilla && casilla.value.trim();
          if (!codigo || salaOcupada) return;
          if (casilla) casilla.blur();
          entraSalaEnVivo(codigo);
        };
        return (
          <div className="doc-modal-overlay" style={{ zIndex: 10000, display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'fixed', top: 0, left: 0, width: '100%', height: '100%', background: 'rgba(0,0,0,0.45)' }} onClick={() => setJoiningModalOpen(false)}>
            <div className="odi-dialog" style={{ width: '400px', background: 'var(--bg, #FAF9F6)', border: '1.5px solid var(--line, #595459)', padding: '24px', borderRadius: '12px', boxShadow: 'var(--pop-md)' }} onClick={(e) => e.stopPropagation()}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span className="material-symbols-rounded" style={{ fontSize: '24px', color: 'var(--olive, #6A8546)' }}>group_add</span>
                  <h3 style={{ margin: 0, fontSize: '18px', fontWeight: '700', color: 'var(--ink, #1A1A1A)' }}>
                    {window.t('Unirme a una sesión', 'Join a session')}
                  </h3>
                </div>
                <button className="icon-btn lift" onClick={() => setJoiningModalOpen(false)}>
                  <span className="material-symbols-rounded">close</span>
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div>
                  {/* Pedía el formato viejo (odi-tok-xxxx-xxxx), que ya no
                      existe: los códigos de sesión son seis letras. Quien
                      llegaba aquí con el código de un amigo no entendía qué
                      escribir. */}
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: '700', textTransform: 'uppercase', color: 'var(--text-soft, #595459)', marginBottom: '6px' }}>
                    {window.t('Código de la sesión (6 letras)', 'Session code (6 letters)')}
                  </label>
                  <input
                    ref={tokenInputRef}
                    type="text"
                    // En el móvil no se enfoca sola: abrir la ventana y que
                    // salte el teclado tapando el texto que explica de dónde
                    // sale el código es justo lo contrario de ayudar.
                    autoFocus={!(window.odiIsMobile && window.odiIsMobile())}
                    maxLength={8}
                    inputMode="text"
                    autoCapitalize="characters"
                    autoCorrect="off"
                    spellCheck={false}
                    placeholder="ABC123"
                    onInput={(e) => { e.target.value = e.target.value.toUpperCase(); }}
                    onKeyDown={(e) => { if (e.key === 'Enter') intentaEntrar(); }}
                    style={{
                      width: '100%',
                      padding: '12px',
                      fontSize: '22px',
                      fontWeight: 800,
                      letterSpacing: '0.18em',
                      textAlign: 'center',
                      fontFamily: 'var(--font-mono, monospace)',
                      borderRadius: '8px',
                      border: '1.5px solid var(--line-soft, #E5E1DD)',
                      background: 'var(--bg-card, #FFFFFF)',
                      color: 'var(--text, #1A1A1A)',
                      outline: 'none'
                    }}
                  />
                </div>

                <div style={{ padding: '12px', background: 'rgba(106, 133, 70, 0.08)', borderRadius: '8px', fontSize: '12px', color: 'var(--text-soft)', lineHeight: 1.45 }}>
                  {window.t(
                    'Pídele el código a quien abrió la sesión: lo ve en su botón de compartir. No necesitas cuenta de Google para entrar.',
                    'Ask whoever opened the session for the code: they see it under their share button. You need no Google account to join.'
                  )}
                </div>

                {/* En qué punto va la espera.
                    Antes aquí no había nada: se pulsaba "Unirse", el botón se
                    ponía gris, y durante veinticinco segundos la pantalla no
                    decía absolutamente nada. En un móvil eso no se distingue de
                    una aplicación colgada, así que la gente cerraba y volvía a
                    empezar — que además era lo peor que podía hacer. */}
                {salaOcupada && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: 'var(--text-soft)' }}>
                    <span className="material-symbols-rounded" style={{ fontSize: 17, animation: 'spin 1.5s linear infinite', color: 'var(--olive, #6A8546)' }}>progress_activity</span>
                    <span>
                      {salaPaso === 'enlazando'
                        ? window.t('Te ha contestado. Enlazando los dos equipos…', 'They answered. Linking the two machines…')
                        : salaPaso === 'esperando'
                          ? window.t('Buscando a la otra persona…', 'Looking for the other person…')
                          : window.t('Preparando la conexión…', 'Setting up the connection…')}
                    </span>
                  </div>
                )}

                {salaError && !salaOcupada && (
                  <p style={{ margin: 0, fontSize: '12px', color: 'var(--wine, #E6544F)', lineHeight: 1.4 }}>{salaError}</p>
                )}
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '20px', borderTop: '1px solid var(--line-soft)', paddingTop: '12px' }}>
                <button
                  className="btn btn-ghost"
                  onClick={() => setJoiningModalOpen(false)}
                  style={{ padding: '8px 16px', borderRadius: '6px', border: '1.5px solid var(--line-soft)', cursor: 'pointer' }}
                >
                  {window.t('Cancelar', 'Cancel')}
                </button>
                <button
                  className="btn btn-primary"
                  disabled={salaOcupada}
                  // Antes esto fabricaba un proyecto FALSO con tres notas de
                  // mentira y decía "conectado con éxito": Firestore estaba
                  // apagado y la rama de verdad nunca se ejecutaba. Ahora abre
                  // una conexión real con el equipo del anfitrión.
                  onClick={intentaEntrar}
                  style={{
                    padding: '8px 16px',
                    borderRadius: '6px',
                    background: 'var(--olive, #6A8546)',
                    color: 'white',
                    border: 'none',
                    fontWeight: '600',
                    fontSize: '13px',
                    cursor: salaOcupada ? 'default' : 'pointer',
                    opacity: salaOcupada ? 0.6 : 1
                  }}
                >
                  {salaOcupada ? window.t('Conectando…', 'Connecting…') : window.t('Unirse', 'Join')}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Custom Dialog / Alert / Confirm UI (No síncrono, no bloqueante, integrado en la UI) */}
      {customDialog && (
        <div 
          className="doc-modal-overlay" 
          style={{ 
            zIndex: 11000, 
            display: 'flex', 
            alignItems: 'center', 
            justifyContent: 'center', 
            position: 'fixed', 
            top: 0, 
            left: 0, 
            width: '100%', 
            height: '100%', 
            background: 'rgba(0,0,0,0.5)',
            backdropFilter: 'blur(2px)'
          }}
        >
          {/* Clase propia y no `doc-modal`: esa es la del editor de documentos,
              que ocupa la pantalla entera a propósito (width y height al 100%).
              El ancho lo pisaba el estilo de aquí, pero el alto no, y por eso
              un aviso de dos líneas salía como una columna de arriba abajo. */}
          <div
            className="odi-dialog"
            style={{
              width: '420px',
              background: 'var(--bg, #FAF9F6)',
              border: '2px solid var(--line, #595459)', 
              padding: '24px', 
              borderRadius: '12px', 
              boxShadow: 'var(--pop-md)',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <span 
                className="material-symbols-rounded" 
                style={{ 
                  fontSize: '26px', 
                  color: customDialog.type === 'confirm' ? 'var(--olive, #6A8546)' : 'var(--wine, #E6544F)' 
                }}
              >
                {customDialog.type === 'confirm' ? 'help' : 'info'}
              </span>
              <h4 style={{ margin: 0, fontSize: '16px', fontWeight: '700', color: 'var(--ink, #1A1A1A)' }}>
                {customDialog.type === 'confirm' ? window.t('Confirmación', 'Confirmation') : window.t('Notificación', 'Notification')}
              </h4>
            </div>

            <p style={{ margin: 0, fontSize: '13.5px', color: 'var(--ink, #1A1A1A)', lineHeight: '1.6', whiteSpace: 'pre-wrap' }}>
              {customDialog.message}
            </p>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', borderTop: '1px solid var(--line-soft, #E5E1DD)', paddingTop: '14px', marginTop: '4px' }}>
              {customDialog.type === 'confirm' && (
                <button
                  className="btn btn-ghost"
                  onClick={customDialog.onCancel}
                  style={{
                    padding: '8px 16px',
                    borderRadius: '6px',
                    border: '1.5px solid var(--line-soft, #E5E1DD)',
                    cursor: 'pointer',
                    fontSize: '12.5px',
                    fontWeight: '600',
                    background: 'transparent',
                    color: 'var(--text-soft, #595459)'
                  }}
                >
                  {window.t('Cancelar', 'Cancel')}
                </button>
              )}
              <button
                className="btn btn-primary"
                onClick={customDialog.onAccept}
                style={{
                  padding: '8px 18px',
                  borderRadius: '6px',
                  background: 'var(--olive, #6A8546)',
                  color: 'white',
                  border: 'none',
                  fontWeight: '600',
                  fontSize: '12.5px',
                  cursor: 'pointer'
                }}
              >
                {window.t('Aceptar', 'OK')}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Actualización descargada en segundo plano: se instala al cerrar. */}
      {actualizacionLista && (
        <div className="aviso-actualizacion" role="status">
          <span className="material-symbols-rounded" aria-hidden="true">rocket_launch</span>
          <div className="aviso-actualizacion-texto">
            <b>{window.t(`Oddinote ${actualizacionLista.version} está lista`, `Oddinote ${actualizacionLista.version} is ready`)}</b>
            <span>{window.t('Se instalará al cerrar Oddinote.', 'It will install when you close Oddinote.')}</span>
          </div>
          <button className="aviso-actualizacion-boton" onClick={() => window.electronAPI.actualiza.instala(actualizacionLista.ruta, true)}>
            {window.t('Reiniciar ahora', 'Restart now')}
          </button>
          <button className="aviso-actualizacion-cierra" title={window.t('Más tarde', 'Later')} onClick={() => setActualizacionLista(null)}>
            <span className="material-symbols-rounded">close</span>
          </button>
        </div>
      )}

      {updateModal && (
        <div className="doc-modal-overlay" style={{ zIndex: 10001, display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(3px)' }} onClick={() => { if (updateModal.state !== 'downloading') setUpdateModal(null); }}>
          <div style={{ width: '420px', maxWidth: '92vw', background: 'var(--paper, #FAF9F6)', border: '1.5px solid var(--line, #595459)', borderRadius: '14px', boxShadow: 'var(--pop-md)', overflow: 'hidden' }} onClick={(e) => e.stopPropagation()}>
            {/* Cabecera con gradiente de marca */}
            <div style={{ padding: '22px 24px', background: 'linear-gradient(135deg, var(--olive, #6A8546), var(--brand-green, #90B968))', color: 'white', display: 'flex', alignItems: 'center', gap: '12px' }}>
              <span className="material-symbols-rounded" style={{ fontSize: '30px' }}>
                {updateModal.state === 'uptodate' ? 'verified' : updateModal.state === 'error' ? 'error' : 'rocket_launch'}
              </span>
              <div>
                <div style={{ fontSize: '17px', fontWeight: '800', fontFamily: 'var(--font-display)' }}>
                  {updateModal.state === 'available' && window.t(`Oddinote v${updateModal.version} disponible`, `Oddinote v${updateModal.version} available`)}
                  {updateModal.state === 'downloading' && window.t('Descargando actualización…', 'Downloading update…')}
                  {updateModal.state === 'uptodate' && window.t('Todo al día', 'You are up to date')}
                  {updateModal.state === 'error' && window.t('No se pudo actualizar', 'Update failed')}
                </div>
                <div style={{ fontSize: '12px', opacity: 0.9 }}>
                  {window.t(`Versión actual: v${CURRENT_VERSION}`, `Current version: v${CURRENT_VERSION}`)}
                </div>
              </div>
            </div>

            <div style={{ padding: '20px 24px' }}>
              {updateModal.state === 'available' && (
                <>
                  <p style={{ margin: '0 0 12px 0', fontSize: '13.5px', color: 'var(--ink, #1A1A1A)' }}>
                    {updateModal.android
                      ? window.t('Se descargará el APK nuevo: ábrelo y pulsa Instalar. Tus notas se quedan como están.', 'The new APK will download: open it and tap Install. Your notes stay as they are.')
                      : updateModal.assetUrl
                      ? window.t('Se descargará e instalará automáticamente. La app se reiniciará al terminar.', 'It will download and install automatically. The app will restart when finished.')
                      : window.t('Abre la página de descargas para obtener la nueva versión.', 'Open the downloads page to get the new version.')}
                  </p>
                  {updateModal.notes && (
                    <div style={{ maxHeight: '140px', overflowY: 'auto', fontSize: '12px', color: 'var(--text-soft, #595459)', background: 'var(--bg-main, #ECEAE6)', border: '1px solid var(--line-soft, #E5E1DD)', borderRadius: '8px', padding: '10px 12px', whiteSpace: 'pre-wrap', marginBottom: '16px' }}>
                      {updateModal.notes}
                    </div>
                  )}
                  <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
                    <button onClick={() => setUpdateModal(null)} style={{ padding: '9px 16px', borderRadius: '8px', border: '1.5px solid var(--line-soft, #D5D1CD)', background: 'transparent', color: 'var(--ink)', fontWeight: '700', fontSize: '13px', cursor: 'pointer' }}>
                      {window.t('Más tarde', 'Later')}
                    </button>
                    <button onClick={runAutoUpdate} style={{ padding: '9px 18px', borderRadius: '8px', border: 'none', background: 'var(--olive, #6A8546)', color: 'white', fontWeight: '700', fontSize: '13px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span className="material-symbols-rounded" style={{ fontSize: '18px' }}>{updateModal.assetUrl ? 'download' : 'open_in_new'}</span>
                      {updateModal.assetUrl ? window.t('Actualizar ahora', 'Update now') : window.t('Abrir descargas', 'Open downloads')}
                    </button>
                  </div>
                </>
              )}

              {updateModal.state === 'downloading' && (
                <div>
                  <div style={{ height: '10px', borderRadius: '999px', background: 'var(--bg-main, #ECEAE6)', overflow: 'hidden', marginBottom: '10px' }}>
                    <div style={{ height: '100%', width: `${updateProgress}%`, background: 'var(--brand-green, #90B968)', transition: 'width 200ms' }}/>
                  </div>
                  <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-soft)', textAlign: 'center' }}>
                    {updateProgress}% · {window.t('No cierres la aplicación…', 'Do not close the app…')}
                  </p>
                </div>
              )}

              {(updateModal.state === 'uptodate' || updateModal.state === 'error') && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  <p style={{ margin: 0, fontSize: '13.5px', color: 'var(--ink, #1A1A1A)' }}>
                    {updateModal.state === 'uptodate'
                      ? window.t('Ya tienes la versión más reciente de Oddinote.', 'You already have the latest version of Oddinote.')
                      : window.t('Revisa tu conexión a internet e inténtalo de nuevo, o descarga manualmente desde GitHub.', 'Check your internet connection and try again, or download manually from GitHub.')}
                  </p>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                    {updateModal.state === 'error' && (
                      <button onClick={() => window.open('https://github.com/Neuroxcx1/Odinote/releases/latest', '_blank')} style={{ padding: '9px 16px', borderRadius: '8px', border: '1.5px solid var(--line-soft)', background: 'transparent', color: 'var(--ink)', fontWeight: '700', fontSize: '13px', cursor: 'pointer' }}>
                        {window.t('Abrir GitHub', 'Open GitHub')}
                      </button>
                    )}
                    <button onClick={() => setUpdateModal(null)} style={{ padding: '9px 18px', borderRadius: '8px', border: 'none', background: 'var(--olive, #6A8546)', color: 'white', fontWeight: '700', fontSize: '13px', cursor: 'pointer' }}>
                      {window.t('Entendido', 'Got it')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div
          style={{
            // Abajo a la derecha para no tapar la barra superior ni el lienzo
            position: 'fixed',
            bottom: '20px',
            right: '20px',
            maxWidth: 'min(380px, calc(100vw - 40px))',
            background: 'var(--paper, #FFFFFF)',
            border: toast.type === 'success' ? '2px solid var(--line, #595459)' : '2px solid var(--wine, #E6544F)',
            color: toast.type === 'success' ? 'var(--ink, #1A1A1A)' : 'var(--wine, #E6544F)',
            padding: '12px 24px',
            borderRadius: '12px',
            boxShadow: '4px 4px 0px var(--line, #595459)',
            zIndex: 99999,
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            fontWeight: '700',
            fontSize: '14px',
            pointerEvents: 'none',
            animation: 'toastSlideIn 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275) both'
          }}
        >
          <span className="material-symbols-rounded" style={{ fontSize: '20px', color: toast.type === 'success' ? 'var(--olive, #6A8546)' : 'var(--wine, #E6544F)' }}>
            {toast.type === 'success' ? 'check_circle' : 'warning'}
          </span>
          <span>{toast.message}</span>
          <style>{`
            @keyframes toastSlideIn {
              0% { transform: translateY(28px); opacity: 0; }
              100% { transform: translateY(0); opacity: 1; }
            }
          `}</style>
        </div>
      )}
    </>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App/>);
