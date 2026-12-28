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

// Real-time collaboration through Firestore DISABLED: sync and invitations
// work 100% through Google Drive, so there's no Firebase database to
// configure or that could generate charges. Change to true if it is ever
// reactivated (requires creating the database with security rules).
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

// Build marker: if the console doesn't show this version, the browser is
// serving cached JS (bumping ?v= in index.html invalidates the cache)
window.ODINOTE_BUILD = '1.2.4-272';
console.log('[ODINOTE] Código cargado: ' + window.ODINOTE_BUILD);

// Global shortcuts configuration
window.shortcuts = {
  undo: { key: 'z', ctrl: true, shift: false, alt: false, label: 'Ctrl + Z' },
  redo: { key: 'y', ctrl: true, shift: false, alt: false, label: 'Ctrl + Y' },
  duplicate: { key: 'd', ctrl: true, shift: false, alt: false, label: 'Ctrl + D' },
  selectAll: { key: 'a', ctrl: true, shift: false, alt: false, label: 'Ctrl + A' },
  search: { key: '/', ctrl: false, shift: false, alt: false, label: '/' },
  // Comment lines inside a code block. The classic Ctrl+/ requires Shift+7 on
  // a Spanish keyboard, so Ctrl+7 rules here, which is pressed in one go. It
  // is configurable, and the English Ctrl+/ is still accepted.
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

// MOMENT fields that must never be saved.
//
// They are notices of "this is happening right now": that the file picker is
// opening, that this node is being dragged, that one is being edited. If
// they are saved, when the project is opened the application believes they
// are still happening — and that is what made **the Windows file picker
// appear every time you opened a project**: the file node saved
// `_triggerFilePick: true` and on loading it fired again, with nobody
// having asked for anything.
//
// The rule is the same one sync already uses (App/src/sync.js): anything
// starting with an underscore is of the moment and neither travels nor is
// saved.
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
  // First, remove the moment fields: projects saved BEFORE this fix already
  // carry them, and without this they would keep opening the file picker
  // however well things are saved from now on.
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

// What is borrowed doesn't stay.
//
// When joining someone's session, their project is copied here in full so it
// can be viewed — and until now it stayed: in the menu forever and on disk,
// with another person's notes and images. When Odinote was opened the next
// day it was still there, dead, with no way to re-enter.
//
// When the session ends it is cleaned up on the spot; this is the safety net
// for when the program is closed abruptly in the middle of one. If you need
// it again, you ask for the code again: it belongs to whoever opened it, not
// to you.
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
    (c.items || []).forEach(it => {
      if (it.canvasId) visita(it.canvasId);
      (it.children || []).forEach(h => { if (h && h.canvasId) visita(h.canvasId); });
    });
  };
  prestados.forEach(p => visita(p.id));

  const limpios = {};
  Object.keys(canvases).forEach(id => { if (!fuera.has(id)) limpios[id] = canvases[id]; });

  const proyectos = state.projects.filter(p => !(p && p.invitado));
  // And if it was closed while inside the borrowed one, it can't be reopened there.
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

// ── Which GitHub release is the desktop's ──
//
// Before, the first one in the list was taken, period. That worked as long as
// all the releases were for the Windows program; since there is an Android
// version, that same list has releases that aren't for this program, and
// taking the first breaks both directions:
//
//   · if the mobile one is the newest and its tag isn't read as a greater
//     number, the desktop says "you're up to date" and HIDES a Windows version
//     that really was new;
//   · and if it were read as greater, it would offer someone on Windows a
//     download of a file their computer can't install.
//
// So a release counts for the desktop if it carries any file that isn't an
// APK. What it contains is checked, not what the tag is called, because tag
// names are set by hand by a person and will end up in ten different forms.
function eligePublicacionDeEscritorio(publicaciones) {
  if (!Array.isArray(publicaciones)) return null;
  const paraEscritorio = (r) =>
    Array.isArray(r && r.assets) && r.assets.some(a => a && !/\.apk$/i.test(a.name || ''));
  const estables = publicaciones.filter(r => r && !r.draft && !r.prerelease);
  return estables.find(paraEscritorio) || publicaciones.find(paraEscritorio) || null;
}

// If the canvas or the home screen fail to render, React removes EVERYTHING
// below and the window is left blank, without a button to get out (the test
// bot managed it with an undo). This leaves a notice with a way out. What is
// saved isn't touched: saving goes its own way and already has the latest
// thing written.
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

  // ── The view link (src/vista.js) ──
  // Whoever arrives with #ver=… doesn't enter their own Oddinote: they see
  // someone else's project, read-only, on a separate canvas that doesn't mix
  // with their own stuff or get saved anywhere. It is followed live: if the
  // owner changes something, it shows up here shortly without reloading.
  // { id, estado: 'cargando' | 'lista' | 'no-existe' | 'sin-conexion', datos }
  const [vista, setVista] = useStateApp(() => {
    const id = window.OdiVista && window.OdiVista.leeEnlace(location.href);
    return id ? { id, estado: 'cargando' } : null;
  });
  useEffectApp(() => {
    // A link pasted in the address bar with the app already open only changes the #.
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
      // If it was already being viewed and the connection drops, what was there
      // stays on screen: a notice only appears if nothing ever arrived.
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
  // The first time, with nothing saved: the system language if it is one of
  // the eleven (before, always English, even on a Spanish phone). What was
  // saved is set afterwards when the data loads (migrated.lang).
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
  // Update modal: { state:'available'|'uptodate'|'downloading'|'error', version, notes, assetUrl, assetName, progress }
  const [updateModal, setUpdateModal] = useStateApp(null);
  const [updateProgress, setUpdateProgress] = useStateApp(0);
  const [contextMenu, setContextMenu] = useStateApp(null);
  const [settingsOpen, setSettingsOpen] = useStateApp(false);
  // Where the node bar goes (Settings → Node bar). It is saved on this machine,
  // not in the projects: it's about each person's screen. index.html already
  // applies it before painting; here it is only changed.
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
  // The scale of the whole application (Settings → Interface size). Here so
  // the Settings window is painted compensated from the first frame.
  const [escalaUI, setEscalaUI] = useStateApp(1);
  const [arrastrandoEscala, setArrastrandoEscala] = useStateApp(false);
  React.useEffect(() => {
    const v = window.electronAPI && window.electronAPI.ventana;
    if (v && v.leeEscala) v.leeEscala().then(f => { if (f) setEscalaUI(f); }).catch(() => {});
  }, []);
  const [showTouchDiag, setShowTouchDiag] = useStateApp(false);
  // Explanation of the highlighted shortcut. It goes in a separate fixed-position
  // element because the shortcut list is inside a scrolling container, and
  // there a tooltip hanging off the row was clipped by the container itself:
  // you saw the help cursor but never the text.
  const [shortcutTip, setShortcutTip] = useStateApp(null);
  const showTip = (e, texto) => {
    if (!texto) return;
    const r = e.currentTarget.getBoundingClientRect();
    setShortcutTip({ texto, top: r.bottom + 8, left: r.left, width: r.width });
  };
  // Global search. jumpTarget takes the chosen destination to the canvas: the
  // chain of boards to descend through and the node to highlight on arrival.
  const [searchOpen, setSearchOpen] = useStateApp(false);
  const [searchMode, setSearchMode] = useStateApp('goto'); // 'goto' | 'link'
  const [jumpTarget, setJumpTarget] = useStateApp(null);
  const [graphOpen, setGraphOpen] = useStateApp(false);
  const [dictWords, setDictWords] = useStateApp([]);
  const [userProfile, setUserProfile] = useStateApp(() => {
    const savedProfile = localStorage.getItem('odinote.google_profile');
    return savedProfile ? JSON.parse(savedProfile) : null;
  });
  // Whether this account has bought a coffee. It starts with what was known
  // last time (see `patrocinio.js`) so the crown shows already painted on the
  // first frame: querying from scratch on every startup would make it appear
  // half a second late, and that flicker is more noticeable than the crown.
  const [esPatrocinador, setEsPatrocinador] = useStateApp(() => {
    try { return !!(window.Patrocinio && window.Patrocinio.activo()); } catch (err) { return false; }
  });
  const [coronaOpen, setCoronaOpen] = useStateApp(false);
  const [userModalOpen, setUserModalOpen] = useStateApp(false);
  const [loginError, setLoginError] = useStateApp(null);
  const [waitingForWebLogin, setWaitingForWebLogin] = useStateApp(false);
  const [localGuestOpen, setLocalGuestOpen] = useStateApp(false);
  // When the account window is opened again, the previous attempt's error no
  // longer paints anything: it looked as if it had just failed.
  useEffectApp(() => { if (userModalOpen && !waitingForWebLogin) setLoginError(null); }, [userModalOpen]);
  const [localGuestName, setLocalGuestName] = useStateApp('');
  const [localGuestAvatar, setLocalGuestAvatar] = useStateApp('🦊');
  const [customDialog, setCustomDialog] = useStateApp(null);
  
  const [toast, setToast] = useStateApp(null);
  const [isSyncingDrive, setIsSyncingDrive] = useStateApp(false);
  const lastGoogleDriveSyncTimeRef = React.useRef(0);
  // The last failure of a Drive upload ({ paso, status, reason }): the upload
  // returns null, and with this the notice can say why (OdiDriveFallos).
  const falloDriveRef = React.useRef(null);
  // true while the last change to canvases came from a Drive import (so it
  // isn't flagged as a local edit, avoiding re-upload wars)
  const driveImportRef = React.useRef(false);
  const lastSeenCanvasesRef = React.useRef(null);

  // Per-project timestamps to decide the sync direction:
  // drive_synced_at = Drive version we already have · local_edited_at = last local edit
  const getDriveSyncedAt = (pid) => parseInt(localStorage.getItem(`odinote.drive_synced_at_${pid}`) || '0', 10);
  const setDriveSyncedAtLS = (pid, ts) => localStorage.setItem(`odinote.drive_synced_at_${pid}`, String(ts));
  const getLocalEditedAt = (pid) => parseInt(localStorage.getItem(`odinote.local_edited_at_${pid}`) || '0', 10);
  const markLocalEditedAt = (pid) => localStorage.setItem(`odinote.local_edited_at_${pid}`, String(Date.now()));

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    window.playAudioTone && window.playAudioTone('click');
  };
  window.showToast = showToast;

  // ── Calendar reminders ──
  // Every half minute it checks whether any event in any calendar has a
  // reminder that is due, across the canvases of all projects (not just the
  // open one: a reminder that only rang with its calendar in view would warn
  // of nothing). It rings, the application's notice appears and, if the
  // system allows, the system's too. Whatever was already announced is noted
  // on this machine to avoid repeating it when checking again, and is
  // forgotten after three days. A reminder that went off while the application
  // was closed fires on opening if it was less than five minutes ago; older
  // ones are no use anymore.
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
        // With a { es, en } title it showed «⏰ [object Object]»: see textoEvento.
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

  // The crown hangs off the account: without a Google session there's nobody
  // to give the cosmetics to, nor a way to verify a donation. So without a
  // session the button doesn't lead to the crown window —where you could only
  // look— but to the sign-in one, which is the step that is really missing.
  const abreLaCorona = () => {
    if (!userProfile) { setUserModalOpen(true); return; }
    setCoronaOpen(true);
  };

  // ── The crown of whoever has bought a coffee ──
  //
  // It waits for `onAuthStateChanged` instead of querying directly because on
  // startup the Firebase session takes a moment to be restored, and a query
  // launched before that goes out without an email and comes back with a "no"
  // that would switch off the crown of someone who did pay.
  useEffectApp(() => {
    if (!window.Patrocinio) return;

    if (!userProfile) {
      // On sign-out the crown leaves with the account, it doesn't stay on the
      // machine: otherwise the next person to sign in on this computer would
      // inherit it.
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

  // The golden cursor is applied from the stylesheet hanging off this
  // attribute, so the rule doesn't have to be repeated in every component.
  useEffectApp(() => {
    try { document.body.dataset.patrocinador = esPatrocinador ? '1' : '0'; } catch (err) {}
  }, [esPatrocinador]);

  // And on top of that gold, the cursor each person has set up in the crown
  // window. It is applied at startup and whenever it changes if they are a
  // sponsor; if they stop being one it is removed, without erasing what they
  // had saved — if they support again, they find their cursor where they left it.
  useEffectApp(() => {
    if (!window.CursorOdinote) return;
    window.CursorOdinote.aplica(esPatrocinador ? window.CursorOdinote.lee() : null);
  }, [esPatrocinador]);

  React.useEffect(() => {
    if (toast) {
      // A long explanation can't be read in 3.5 s: it stays longer.
      const largo = String(toast.message || '').length;
      const timer = setTimeout(() => setToast(null), Math.min(12000, Math.max(3500, largo * 55)));
      return () => clearTimeout(timer);
    }
  }, [toast]);

  // Definition of global Dialog methods to avoid annoying synchronous alerts in Electron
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

    // Override the default native alert to avoid blocking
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

    // Listen for the completed Google sign-in in the native window
    if (window.electronAPI && window.electronAPI.onGoogleSigninCompleted) {
      const unsubscribe = window.electronAPI.onGoogleSigninCompleted((profile) => {
        if (window._odiEsperaLogin) { clearTimeout(window._odiEsperaLogin); window._odiEsperaLogin = null; }
        // Identify to Firebase as well, not just to Drive.
        //
        // The desktop has its own Google flow and used to end with a Drive
        // permission and nothing more: to Firebase it was still a stranger
        // —an anonymous session, with no email. With the signed ID token that
        // main.js now requests, that gap is closed, which is what lets the
        // server rules check whether this person was invited to the project.
        // The web already had it by signing in to Firebase directly.
        identificaEnFirebase(profile.idToken);
        // The token isn't saved to disk: it expires in an hour and isn't needed
        // for anything else.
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

  // Swap Firebase's anonymous session for the real one, using the signed ID
  // token Google returns. If something fails nothing breaks: Drive and the
  // live code sessions stay the same, and the only thing left out is the
  // instant mode, which needs to know who you are to let you write.
  const identificaEnFirebase = async (idToken) => {
    if (!idToken || typeof firebase === 'undefined' || !firebase.auth) return false;
    try {
      const credencial = firebase.auth.GoogleAuthProvider.credential(idToken);
      await firebase.auth().signInWithCredential(credencial);
      // It is written to the log: without this, when the crown or instant mode
      // fails there's no way to know whether the problem was here.
      console.log('[FIREBASE] identificado como', (firebase.auth().currentUser || {}).email || '(sin correo)');
      return true;
    } catch (err) {
      console.warn('[FIREBASE] no se pudo identificar con el carnet de Google:', err && err.message);
      return false;
    }
  };

  // Checks that the Drive token is still alive (it expires ~1 hour after login).
  // Returns { ok, status, reason } to tell an expired token (401) apart from
  // the Drive API being disabled in Google Cloud (403) — different causes and remedies.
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

  // Notice (max. once per minute) that Drive is blocked by configuration,
  // not by the token: restarting the session here fixes NOTHING, so we leave it alone
  const notifyDriveBlocked = (check) => {
    const now = Date.now();
    if (now - (window._odiLastDriveBlockToast || 0) < 60000) return;
    window._odiLastDriveBlockToast = now;
    const reason = (check && check.reason) || '';
    const apiDisabled = reason.includes('disabled') || reason.includes('has not been used');
    if (window.OdiDriveFallos && window.OdiDriveFallos.esFaltaDePermiso(check)) {
      // The case of someone signing in for the first time: see window.OdiDriveFallos.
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

  // "This project is published on Drive" and "I can talk to Drive right now"
  // are two different things, and they used to be stored in the same variable:
  // when the token expired (it does so after an hour) everything got
  // isPublic:false, and that was saved to disk. Renewing the session didn't
  // recover it, because the import skips projects with no remote changes — so
  // a project published weeks ago stayed marked "Offline" forever even though
  // it was perfectly synced on Drive.
  //
  // Now isPublic is only changed by the user when publishing or withdrawing a
  // project, and Drive being reachable is this separate state, which isn't persisted.
  const [driveReachable, setDriveReachable] = useStateApp(true);

  // Right after signing in with Google: did they grant Drive permission? Google
  // asks for the account and Drive at once, and Drive is a checkbox that has to
  // be TICKED; whoever doesn't tick it signs in anyway and everything Drive
  // fails afterwards with no explanation (it happened to one of the maintainer's
  // teammates on the web). Drive is asked and, if it says there's no
  // permission, a notice is shown right away. See window.OdiDriveFallos.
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

  // Google authentication flow, shared between the first login and the renewal
  // of the Drive token (which expires ~1 hour). On renewal the account picker
  // isn't forced, so the popup resolves almost on its own.
  // Each attempt to sign in from the phone carries its own number: if it is
  // canceled or another one starts, whatever the phone answers for the old one
  // is discarded. Before, pressing «Cancelar» only changed the screen, and if
  // the session arrived afterwards it started anyway.
  const intentoMovilRef = React.useRef(0);

  const startGoogleAuthFlow = (isRenewal) => {
    setLoginError(null);
    if (window.electronAPI && window.electronAPI.startGoogleLogin) {
      setWaitingForWebLogin(true);
      // If Google fails on ITS page (without coming back here), nobody ever tells
      // us and the window stayed on "waiting" until you closed it. After two
      // minutes it is cut off and says what to check, instead of leaving you hanging.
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
      // ── Sign in with Google from the APK ──
      //
      // Google BLOCKS its sign-in window inside an app's embedded browser
      // (verified on the phone: Firebase answered auth/internal-error). So the
      // phone does it on its own, in its browser and with the same flow as the
      // desktop: src/google-movil.js.
      const movil = window.odiGoogleMovil;
      if (!movil || !movil.disponible()) {
        setLoginError(window.t(
          // Only happens with an old APK, without the plugin. Live sessions don't ask
          // for an account: saying otherwise here contradicted the other windows.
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
          // The name and the photo, as main.js does on the desktop.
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
          // The technical detail goes after it, in parentheses: with just «Sin
          // conexión con Google» there was no way to know what failed on a phone
          // that isn't here (no DNS, internet cut off for the app, a
          // certificate…), and with it a screenshot is enough.
          const detalle = (codigo === 'red' || codigo === 'escucha') && err && typeof err.message === 'string' && err.message
            ? ' (' + err.message + ')' : '';
          setLoginError((textos[codigo] ? textos[codigo] + detalle : null)
            || (/^google:access_denied/.test(codigo) ? window.t('No diste permiso en Google.', 'You did not grant permission in Google.') : null)
            // A rejection without a message came out as «[object Object]».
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
          // Firebase speaks English and jargon. The most common case —opening Odinote
          // through another machine's network address, to test from the
          // phone— threw a paragraph about "OAuth operations" and "authorized
          // domains" that scares and doesn't say the only thing that matters:
          // that live sessions do NOT depend on this.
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

  // ── Renew Drive access without bothering anyone ──
  //
  // On the desktop a refresh token is stored on the machine itself, so when
  // the one-hour permission expires another is requested and nobody notices.
  // Only if that fails —because the user revoked access, or because it never
  // got saved— are they asked to connect again.
  // Whoever stores the refresh token: the desktop (main.js, through
  // window.electronAPI) or the phone (src/google-movil.js). Both have the
  // same shape, so the code below doesn't tell them apart.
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
      // The refresh also brings a signed ID token. It is used: the desktop only
      // identified itself to Firebase at sign-in, and that token expires in an
      // hour and isn't saved to disk.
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

  // ── Recover the Firebase session at startup (desktop and phone) ──
  //
  // This was the hole: the Google profile is saved on disk, so when the
  // application was reopened it looked as if you were still signed in. Not to
  // Firebase. There was nobody there —or worse, an anonymous session from
  // having joined a room once—, and everything that needs to know who you are
  // fell over without saying why: the crown, the claim, instant mode.
  //
  // It waits a bit before checking because Firebase restores its own session
  // at startup and takes a moment; asking earlier would give a false negative
  // and request a token that wasn't needed.
  useEffectApp(() => {
    if (!userProfile) return;
    const api = apiGoogle();
    if (!api || !api.googleRefreshAccess) return;

    let vivo = true;
    const espera = setTimeout(async () => {
      try {
        if (typeof firebase === 'undefined' || !firebase.auth) return;
        const actual = firebase.auth().currentUser;
        if (actual && !actual.isAnonymous) return;   // already identified
        console.log('[FIREBASE] al arrancar no hay sesión de Google; pidiendo carnet nuevo…');
        const r = await api.googleRefreshAccess();
        if (!vivo) return;
        if (!r || !r.ok) {
          console.warn('[FIREBASE] el refresco falló:', (r && r.reason) || 'sin respuesta');
          return;
        }
        if (!r.idToken) {
          // Google only returns an ID token on refresh if the saved permission was
          // requested with `openid`. One from before that change doesn't have it.
          console.warn('[FIREBASE] el refresco no trajo carnet: hay que volver a iniciar sesión una vez.');
          return;
        }
        await identificaEnFirebase(r.idToken);
      } catch (e) {}
    }, 2500);

    return () => { vivo = false; clearTimeout(espera); };
  }, [userProfile && userProfile.email]);

  // The token died: first it tries to renew on its own; if that can't be done,
  // it is cleared from the profile without interrupting with windows. The ↻
  // button shows a red dot and a single click reconnects.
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

  // Renew BEFORE it expires, not after. The permission lasts an hour; at 50
  // minutes another is requested. That way the user never sees a failure:
  // without this, the first request of every hour failed and had to be retried.
  useEffectApp(() => {
    if (!userProfile || !userProfile.accessToken) return;
    const api = apiGoogle();
    if (!api || !api.googleRefreshAccess) return;
    const t = setInterval(() => { renuevaAccesoDrive(); }, 50 * 60 * 1000);
    return () => clearInterval(t);
  }, [userProfile && userProfile.accessToken]);

  // On startup WITHOUT a profile on the page but with the Google key on disk:
  // the whole session is recovered (main.js, google-recupera-sesion). It
  // happened when starting on another port (another origin, another
  // localStorage): the session looked closed even though the key was still saved.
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

  // On startup, if a refresh token is saved the session is recovered on its own
  // even if the permission saved in the browser is dead.
  useEffectApp(() => {
    const api = apiGoogle();
    if (!api || !api.googleHasRefresh) return;
    const perfil = userProfile;
    if (!perfil || perfil.accessToken) return;   // there is already permission, or no session
    (async () => {
      const r = await api.googleHasRefresh();
      if (r && r.ok) await renuevaAccesoDrive();
    })();
    // Only at startup and when the profile is left without permission
  }, [userProfile && userProfile.email, userProfile && userProfile.accessToken]);

  // On startup or after signing in: validate the token and import the projects
  // saved in Drive. If Drive doesn't work (dead token, API disabled or no
  // network), the workspaces go offline: showing "online" without real sync
  // would be lying.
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
      // Drive doesn't respond: the CONNECTION is marked as down, not the projects.
      // They remain published; it's just that right now they can't be synced.
      setDriveReachable(false);
    })();
    return () => { cancelled = true; };
  }, [userProfile && userProfile.accessToken]);

  // Re-import from Drive when the window regains focus (max. once per minute),
  // so whatever was published from the other device (web <-> .exe) shows up on its own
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

  // Without a signed-in session nothing can be online: all workspaces go
  // offline and stay that way until the user publishes them again
  useEffectApp(() => {
    if (loading) return;
    // Without a session you can't sync, but published projects remain
    // published: when signing in again they must reappear as such.
    if (!userProfile) setDriveReachable(false);
  }, [userProfile, loading]);

  const [sharingModalOpen, setSharingModalOpen] = useStateApp(false);
  const [activeSharingProjectId, setActiveSharingProjectId] = useStateApp(null);
  const [joiningModalOpen, setJoiningModalOpen] = useStateApp(false);
  const [inviteEmail, setInviteEmail] = useStateApp('');

  // ── Live session ──
  // The controls belong to Canvas (window.__odiVivo), because the canvas is
  // what knows what has changed. Only the window with the code is here.
  const [salaCodigo, setSalaCodigo] = useStateApp(null);
  const [salaOcupada, setSalaOcupada] = useStateApp(false);
  const [salaError, setSalaError] = useStateApp(null);
  // Who is inside, and whether this machine is the one that opened the room
  // (only the host hands out roles and can kick someone out).
  const [salaGente, setSalaGente] = useStateApp([]);
  const [salaAnfitrion, setSalaAnfitrion] = useStateApp(false);
  // Role the next person will join with. It is chosen BEFORE giving the code:
  // it's the only moment when you know who you're giving it to.
  const [salaRolNuevos, setSalaRolNuevos] = useStateApp('editor');
  // How far the attempt to join has got. Without this the only sign of life
  // during the wait was a gray button, which on a phone can't be told apart
  // from a frozen application.
  const [salaPaso, setSalaPaso] = useStateApp(null);

  // The room's list lives in the canvas. While the window is open it is
  // polled once per second: that is what makes someone show up on their own
  // when they join, and a role change be reflected.
  useEffectApp(() => {
    if (!sharingModalOpen || !salaCodigo) return;
    const lee = () => {
      const v = window.__odiVivo;
      // Without a room, the same empty list as before: with setSalaGente([]) each
      // second was a NEW list and the whole application was repainted once per
      // second, forever, even though nobody was sharing anything.
      if (!v || !v.activa()) { setSalaGente(prev => (prev.length ? [] : prev)); return; }
      setSalaGente(v.participantes() || []);
      setSalaAnfitrion(!!v.soyAnfitrion());
    };
    lee();
    const t = setInterval(lee, 1000);
    return () => clearInterval(t);
  }, [sharingModalOpen, salaCodigo]);

  // Copy text, even where there is no modern clipboard.
  //
  // `navigator.clipboard` doesn't exist if the page doesn't come over https,
  // and the phone's test server goes over http: there the copy-code button
  // blew up without saying anything. The old invisible-textarea trick works
  // everywhere and is exactly for this.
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

  // If the session ends on its own, this window has to find out.
  //
  // It happens in two ways: the host hits "end", or someone is kicked out. In
  // both cases the one cutting it is the canvas, and without this the share
  // button kept showing a dead code and offering to leave a room where nobody
  // was left.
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

  // The host changes the role of someone who is already inside.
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
  // Copying the code doesn't deserve a window that has to be closed: the
  // button itself says it was done and forgets on its own.
  const [codigoCopiado, setCodigoCopiado] = useStateApp(false);
  const codigoEntradaRef = React.useRef(null);

  const abreSalaEnVivo = async () => {
    if (!window.__odiVivo) {
      showToast(window.t('Abre un proyecto antes de empezar una sesión.', 'Open a project before starting a session.'), 'error');
      return;
    }
    // Sharing requires Drive, no exceptions: if the project isn't uploaded,
    // whoever joins would see the structure and not a single image. The window
    // already prevents it, but the lock has to be here too.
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

  // Join from the main menu, where there is no open canvas yet.
  //
  // The session controls live inside the canvas, so one has to be opened
  // first. Asking the person to "open a project first" in order to enter
  // someone else's makes no sense: it opens on its own. The last one they were
  // using is preferred, and if they have none, one is created for the occasion.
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
    // Wait for the canvas to be truly mounted (the .jsx files are translated by
    // Babel in the browser and it takes a while on a slow machine).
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
        // The ad blocker cuts firestore.googleapis.com because it comes from a
        // Google domain, and without that step the two machines can't even tell
        // each other where they are. It's the most common cause and the hardest
        // to guess on your own.
        'bloqueador': window.t(
          'Tu navegador está bloqueando la conexión con Firebase, y es por ahí por donde los dos equipos se encuentran. Suele ser el bloqueador de anuncios (Opera y Brave lo traen de serie): desactívalo para este sitio y vuelve a intentarlo.',
          'Your browser is blocking the connection to Firebase, which is how the two machines find each other. It is usually the ad blocker (Opera and Brave ship one): turn it off for this site and try again.'
        ),
        // The two failures below used to be the SAME message, and so it was
        // useless: one is "it didn't hear me" and the other "it heard me but we
        // can't see each other". They are fixed in different ways.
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

  // ── The view link, on the owner's side ──
  // It is created and removed by the Google account that was used to sign in
  // (it is the owner on the server: with another one it couldn't be changed or
  // removed). While it exists, whatever changes in the project is uploaded
  // again at most every half minute, only if something changed: Firestore's
  // free plan has a daily write cap shared among everyone.
  const [vistaOcupada, setVistaOcupada] = useStateApp(false);
  const [vistaCopiada, setVistaCopiada] = useStateApp(false);
  const [vistaError, setVistaError] = useStateApp(null);
  const subidaVistaRef = React.useRef({});   // project -> { firma, cuando }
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
        // It was no longer on the server: for our purposes, it's removed.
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
  // Up to date: every half minute, for the open project if it has a link, and
  // once more when leaving it.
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
    // It must never bring the app down: it also runs when LEAVING the project
    // (below, in the effect cleanup), and an error there left the screen black
    // with no way out.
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

  // Escape closes the window in front (Settings, the account, share, join,
  // the crown, a notice). Before, none did: you had to look for the X or the
  // button at the end. It runs in capture and keeps the Escape so the canvas
  // doesn't also use it to drop the selection beneath the window. If a color
  // panel is open, the Escape is theirs (it returns the color).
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
  // Since when there has been a pending save (see autosave).
  const guardadoPendienteDesdeRef = React.useRef(0);
  const isIncomingRemoteChangeRef = React.useRef(false);
  // Instant mode. `acordado` is the last snapshot left in common with the
  // server, whether I sent it or received it: comparing against it tells
  // whether there is anything new to upload, and a change that arrives from the
  // other side doesn't bounce back to it forever.
  const acordadoNubeRef = React.useRef(null);
  const ultimaSubidaNubeRef = React.useRef(0);

  // The version lives only in package.json: scripts/marca-build.js copies it to
  // ODINOTE_BUILD ("1.2.0-212") on every build. Written here by hand it fell
  // out of sync, and then the update bell never turned off.
  const CURRENT_VERSION = String(window.ODINOTE_BUILD || '').split('-')[0];

  // Compares semantic versions "a.b.c": returns true if `latest` > `current`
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

  // ── Updates (src/actualizacion-logica.js and main.js) ──
  //
  // Each release carries its build number hidden inside: that way even a
  // replacement of the same version notifies (requested by users). On Windows,
  // with «Actualizar automáticamente» on in Settings (on by default) and the
  // copy installed with the installer, it downloads on its own and installs on
  // close, with a small notice to restart right away. Otherwise, the usual
  // window. On Android you can't install without Google Play: it notifies and
  // opens the APK download. The web doesn't update: it is always the latest.
  const sistemaActualiza = () => window.ODINOTE_PLATFORM === 'android' ? 'android'
    : (window.electronAPI ? (window.odiEsMac ? 'mac' : 'windows') : null);
  const actualizaSola = () => { try { return localStorage.getItem('odinote.actualiza_sola') !== '0'; } catch (e) { return true; } };
  const [actualizacionLista, setActualizacionLista] = useStateApp(null);
  const descargandoSolaRef = React.useRef(false);
  const listaYaRef = React.useRef(false);   // the interval would see an old state

  const checkUpdates = async (manual = false) => {
    if (checkingUpdates) return;
    let sistema = sistemaActualiza();
    if (!sistema) return;
    const A = window.OdiActualiza;
    if (manual) setCheckingUpdates(true);
    try {
      const info = (window.electronAPI && window.electronAPI.actualiza) ? await window.electronAPI.actualiza.info() : { instalada: false, prueba: false };
      // On Linux there is no installer to run: the AppImage is offered and
      // downloaded as on the phone. (sistemaActualiza doesn't tell it apart: it
      // only knows it is the program.)
      if (info.so === 'linux') sistema = 'linux';
      // The pre-release doesn't nag on its own: only if asked manually.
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
      // Installed Windows with the option on: in the background.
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
        // Android and Linux: the file is downloaded and the person opens it.
        android: sistema === 'android' || sistema === 'linux',
      });
    } catch (err) {
      console.error('Failed to check for updates:', err);
      if (manual) setUpdateModal({ state: 'error' });
    } finally {
      if (manual) setCheckingUpdates(false);
    }
  };
  // For the «Buscar ahora» button in Settings, which lives in another file.
  window.odiBuscaActualizacion = () => checkUpdates(true);

  // On startup and then every three hours: whoever leaves Oddinote open for
  // days in a row finds out too.
  useEffectApp(() => {
    if (!sistemaActualiza()) return;
    checkUpdates(false);
    const t = setInterval(() => checkUpdates(false), 3 * 60 * 60 * 1000);
    return () => clearInterval(t);
  }, []);

  // The window's «Actualizar ahora»: downloads with its bar and installs right
  // away (on Android, it opens the APK download).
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
    // If ok, main.js launches the installer and closes the application.
  };

  const handleUpdateClick = () => {
    if (updateModal) return; // already open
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
        // The selection has to be saved NOW: when the menu opens, focus leaves the
        // editor and the range is lost, and without it the chosen text couldn't
        // be wrapped in a link.
        try {
          const sel = window.getSelection();
          savedSelectionRef.current = (sel && sel.rangeCount && !sel.isCollapsed)
            ? { range: sel.getRangeAt(0).cloneRange(), editor: sel.anchorNode && sel.anchorNode.parentElement }
            : null;
        } catch (e) { savedSelectionRef.current = null; }
        // Hunspell's suggestions, reordered (src/corrector.js: «lienso» used to give
        // liento before lienzo), and the grammar error under the click, if any
        // (src/escritura.js).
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
    // For the spellchecker, the system voice and search engines: it always said en.
    document.documentElement.lang = lang;
    // Arabic is read right to left: the whole interface is mirrored (the bars,
    // the menus and the order of the buttons). The canvas isn't: its nodes go
    // where you leave them. And each node's text follows its own direction (see
    // unicode-bidi in styles.css).
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    window.currentLang = lang;
    // Persist the theme so the next startup's splash blends in without a flash
    try { localStorage.setItem('odinote.theme', theme); } catch (e) {}
    // And so the native Electron window's background blends in too
    if (window.electronAPI && window.electronAPI.setWindowTheme) {
      window.electronAPI.setWindowTheme(theme);
    }
    // The title bar is another page: its buttons are named from here.
    if (window.electronAPI && window.electronAPI.textosBarra) {
      window.electronAPI.textosBarra({
        minimizar: window.t('Minimizar', 'Minimize'), maximizar: window.t('Maximizar', 'Maximize'),
        restaurar: window.t('Restaurar', 'Restore'), cerrar: window.t('Cerrar', 'Close'),
      });
    }
  }, [theme, lang]);

  // Remove the loading screen once the app has mounted and rendered
  useEffectApp(() => {
    window.__hideSplash && window.__hideSplash();
  }, []);

  // ── Each project's folder inside the vault ──
  //
  // It is computed from the project name (see boveda.js), deliberately
  // without passing the language: if it depended on the interface language,
  // switching the application to English would rename everyone's folders.
  const carpetasProyecto = React.useMemo(
    () => (window.Boveda ? window.Boveda.carpetasDeProyectos(projects) : {}),
    [projects]
  );

  // And which one is the open project's, so its images are looked up inside
  // it. It goes on window because every node asks for it when painting.
  React.useEffect(() => {
    window.odiCarpetaProyecto = (view && view.projectId && carpetasProyecto[view.projectId]) || null;
  }, [view && view.projectId, carpetasProyecto]);

  const savingMediaRef = React.useRef(new Set());

  const saveBase64MediaLocally = async (currentCanvases, activeVaultPath) => {
    if (!window.electronAPI || !activeVaultPath) return currentCanvases;
    
    let changed = false;
    const nextCanvases = JSON.parse(JSON.stringify(currentCanvases));
    const saves = [];

    // Which project each canvas belongs to, so its image lands in the right
    // folder. A nested board counts as belonging to the project that contains it.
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
              // It is saved RELATIVE ('media/foto.png'), not absolute. That way the vault
              // can be moved to another disk and a project can be renamed —its
              // folder moves whole— without rewriting a single note. Whoever
              // paints it puts the project's folder in front.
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
        // The cards of a column with an image (or audio, or file): same as a loose
        // node. Before, they stayed as data: inside the json. The key is
        // columna::tarjeta, the same one Drive and the cache use.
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
        // The photos of a gallery go inside the node, each with its id: they are
        // saved one by one just like an image node's, so the project doesn't
        // carry megabytes of photos stuffed in its json.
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

  // Readable project name: in the state it is an { es, en } object
  const projectNameString = (name) => {
    if (!name) return 'Proyecto';
    if (typeof name === 'string') return name;
    return name.es || name.en || Object.values(name)[0] || 'Proyecto';
  };

  // Collects only the project's canvases (root + nested boards), so the data
  // of ALL the other projects isn't uploaded to Drive
  const collectProjectCanvases = window.OdiDrive.collectProjectCanvases;

  // Uploads the project's state to Drive. Returns the project folder's id, or null if it failed.
  const uploadToGoogleDriveReal = async (project, canvasesData, accessToken) => {
    if (!accessToken || !project) return null;
    const projectId = project.id;
    const projectName = projectNameString(project.name);
    const safeName = projectName.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    setIsSyncingDrive(true);
    falloDriveRef.current = null;
    const F = window.OdiDriveFallos;
    // Notes down a step's failure and returns null, so we can write
    // `if (!res.ok) return apunta(...)` where there used to be a silent `return null`.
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

      // 1. Get or create the "Odinote" folder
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

      // 2. Get or create the project's folder inside "Odinote".
      // We try the saved id first (it survives project renames).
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

      // Save the project folder's ID in localStorage for image uploads
      localStorage.setItem(`odinote.gdrive_folder_${projectId}`, projFolderId);

      // 3. Look for an existing "canvas_state.json" in that folder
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
      // Record which version ended up on Drive: it's the reference for knowing
      // whether there are pending local changes or the remote has something newer
      setDriveSyncedAtLS(projectId, Date.parse(syncedAtISO));
      return projFolderId;
    } catch (err) {
      console.error('Error synchronizing project file to Google Drive:', err);
      if (F) falloDriveRef.current = F.deExcepcion(pasoActual, err);
      return null;
    } finally {
      // To the log (the desktop one picks it up): without this, a failure at
      // someone else's place left no trace at all.
      if (falloDriveRef.current) console.warn('[DRIVE] La subida falló:', JSON.stringify(falloDriveRef.current));
      setTimeout(() => setIsSyncingDrive(false), 800);
    }
  };

  // (Media upload now lives in window.OdiDrive.syncProjectMedia — src/drive.js —
  // with resumable upload with no size limit and covered by tests.)

  // Applies to the state the Drive URLs that replace the local media.
  // Returns true if there was anything to apply. Used by autosave and the ↻ button.
  const applyMediaReplacements = (replaced) => {
    if (!replaced || Object.keys(replaced).length === 0) return false;
    // The vault copy stays as srcLocal: on this machine it keeps loading
    // without internet, and on another that path doesn't exist and the cloud
    // one is used. Before, only gallery photos did this: an image, a file or a
    // column card forgot its file, and the local cache downloaded an identical
    // one into the shared 'media' (two copies of each on disk, and «Abrir la
    // carpeta» led to Oddinote's folder).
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
    // The next autosave must upload the JSON with the new URLs without waiting for the throttle
    lastGoogleDriveSyncTimeRef.current = 0;
    return true;
  };

  // Returns how many projects it found on Drive (null if it couldn't look), so
  // the refresh button can say "your Drive has none" instead of "done".
  const syncProjectsFromGoogleDrive = async (accessToken) => {
    if (!accessToken) return null;
    try {
      const headers = { 'Authorization': `Bearer ${accessToken}` };

      // 1. Look for ALL the accessible canvas_state.json with a SINGLE search.
      // This covers both the projects in your own Odinote folder and the
      // projects other users SHARED with you: shared folders don't live inside
      // your Odinote folder, so the previous search (root → subfolders) never
      // found them and invitations were useless.
      const searchUrl = `https://www.googleapis.com/drive/v3/files?q=name='canvas_state.json' and trashed=false&fields=files(id,parents)&pageSize=100`;
      const searchRes = await fetch(searchUrl, { headers });
      if (searchRes.status === 401) { invalidateDriveSession(); return null; }
      if (!searchRes.ok) return null;
      const searchData = await searchRes.json();
      if (!searchData.files || searchData.files.length === 0) return { encontrados: 0 };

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

          // Nothing new on Drive since the last sync: don't touch the local data
          if (remoteTs && remoteTs <= lastSynced) {
            console.log(`[DRIVE] Import ${pid}: sin cambios remotos (remoto ${remoteTs} <= visto ${lastSynced})`);
            continue;
          }
          // There are local edits later than what Drive has: local wins
          // (it will be uploaded on the next save or with the sync button)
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
              // We keep the local data Drive doesn't know about (favorite, trash)
              next[idx] = { ...next[idx], ...ip, starred: next[idx].starred, deleted: next[idx].deleted };
            } else {
              next.push({ ...ip, starred: false });
            }
          });
          return next;
        });

        driveImportRef.current = true;
        // srcLocal doesn't travel to Drive (it belongs to this machine): without
        // keeping it, every project that arrived from Drive downloaded all its
        // images again. The local one stays if the node still points to the same thing.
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
      return { encontrados: seenProjects.size };
    } catch (err) {
      console.error('Error auto-syncing projects from Google Drive:', err);
      return null;
    }
  };

  // persist — debounced so IndexedDB/Vault writes don't run on every single keystroke/drag frame.
  useEffectApp(() => {
    if (loading) return;
    if (ignoreNextPersistRef.current) {
      ignoreNextPersistRef.current = false;
      return;
    }
    // Right now nobody turns this flag on: it was turned on by the Firestore
    // listener that was removed for being dangerous. It is left in place on
    // purpose, because it is exactly the brake whatever replaces it will need —
    // a change that arrives from outside must not bounce back as if it were yours.
    if (isIncomingRemoteChangeRef.current) {
      isIncomingRemoteChangeRef.current = false;
      return;
    }
    // It waits for a calm moment (400 ms), but not forever: whoever keeps
    // editing nonstop can't go more than 2 s without a save either. Before,
    // every change reset the clock to zero and a long burst didn't reach the
    // disk until it stopped (found by a test bot).
    if (!guardadoPendienteDesdeRef.current) guardadoPendienteDesdeRef.current = Date.now();
    const esperaGuardado = Math.max(0, Math.min(400, 2000 - (Date.now() - guardadoPendienteDesdeRef.current)));
    const id = setTimeout(async () => {
      guardadoPendienteDesdeRef.current = 0;
      // 0. Local edit marker: only when the canvases really changed
      // and the change didn't come from a Drive import
      if (lastSeenCanvasesRef.current === null) {
        lastSeenCanvasesRef.current = canvases;
      } else if (canvases !== lastSeenCanvasesRef.current) {
        const wasImport = driveImportRef.current;
        driveImportRef.current = false;
        lastSeenCanvasesRef.current = canvases;
        if (!wasImport && view.projectId) markLocalEditedAt(view.projectId);
      }

      // 1. Local save (IndexedDB / Vault) — isolated so a failure here doesn't
      // prevent the Drive sync (section 3) from running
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

      // 2. Here the project used to be uploaded to Firestore (`workspaces` collection).
      //
      // REMOVED, and not for tidiness: it did two serious things.
      //
      // It sent `canvases` WHOLE —all your projects, private ones too—
      // stuffed into a document named after just ONE, the one you were
      // sharing. Anyone invited to that project could read the rest of your
      // work. Sharing a board can't mean handing over everything else.
      //
      // And its partner, the listener further below, did the symmetric thing
      // on receiving it: `setCanvases(data.canvases)`, that is, replacing the
      // whole state with whatever the document carried. That wipes from disk
      // every project that didn't come inside.
      //
      // Today firestore.rules doesn't allow writing outside `salas`, so this
      // failed silently; but old rules published on the server were enough to
      // arm it. Something like this isn't left leaning on the door next to it
      // staying closed.
      //
      // What comes to replace it is designed the other way around: one
      // document PER project with only that project's canvases, and on receiving
      // it is merged with OdiSync (node by node, like live sessions) instead of overwritten.
      //
      // 2 bis. Instant mode (off by default, turned on per project).
      if (firestoreDB && window.OdiNube && view.projectId) {
        const activeProj = projects.find(p => p.id === view.projectId);
        const yo = firebase.auth().currentUser;
        if (activeProj && activeProj.sincroInstantanea && yo && userProfile) {
          const ahora = Date.now();
          const lienzos = window.OdiNube.soloDelProyecto(canvases, view.projectId);
          if (!window.OdiNube.cabe(lienzos)) {
            // Going over a megabyte doesn't give a soft warning: it gives an error
            // that throws away the whole upload. Better to say it once and keep
            // saving to Drive.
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
            // Spaced to two seconds: the free plan is 20,000 writes a day shared
            // among everyone, and dragging a node generates changes at sixty per
            // second. Without this brake the quota runs out in minutes.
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

      // 3. Real sync with Google Drive if enabled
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
            // Spaced notice (5 min) so it isn't annoying: the red dot on the ↻ button
            // already shows the state permanently and silently
            if (now - lastAlert > 300000) {
              window.lastDriveScopeAlertTime = now;
              showToast(window.t('El acceso a Drive venció: presiona ↻ para renovarlo con un clic.', 'Drive access expired: press ↻ to renew it with one click.'), 'error');
            }
            return;
          }
          const now = Date.now();

          // 3.0 First sync: create the folders on Drive before uploading media
          if (!localStorage.getItem(`odinote.gdrive_folder_${view.projectId}`)) {
            lastGoogleDriveSyncTimeRef.current = now;
            const createdFolder = await uploadToGoogleDriveReal(activeProj, canvases, userProfile.accessToken);
            if (!createdFolder) return;
          }

          // 3.1 Scan and upload of local media (base64 or Vault files) to Drive.
          // All the logic lives in window.OdiDrive (src/drive.js), covered by
          // tests with a simulated API. It uses resumable upload: the previous
          // multipart had a 5 MB limit and failed silently with large images.
          // Guard against simultaneous scans (they would upload the same files twice)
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

          // 3.2 Sync of the project's JSON file to Google Drive,
          // only if there are local edits Drive doesn't have yet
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

  // Here Firestore used to be listened to in order to bring in the other
  // person's changes in real time.
  //
  // REMOVED along with the write that fed it (see point 2 of the save,
  // above). The smoking gun was this line:
  //
  //     if (data.canvases) setCanvases(cleanCanvases(data.canvases));
  //
  // `setCanvases` replaces the WHOLE state, and the whole state is all your
  // projects. Applying there a document that only contains the canvases of
  // ONE wipes out all the others — and four hundred milliseconds later the
  // autosave writes that empty state to disk. A single message from the other
  // side and it was over.
  //
  // Slipping a merge in here is not enough: the problem is one of shape.
  // Whatever replaces it has to (1) upload only the shared project's canvases
  // and (2) on receiving, work out what changed relative to the last version
  // seen and apply ONLY that, with OdiSync, just like live sessions. That way
  // two people touching different things don't erase each other's work, and
  // whatever isn't in the document simply isn't touched.
  //
  // That is exactly what the code below does, with the merge in src/nube.js.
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
      // What I just sent comes back bounced: it is not applied.
      if (data.porUid === yo.uid) { acordadoNubeRef.current = data.lienzos; return; }

      setCanvases(prev => {
        const r = window.OdiNube.fusiona({
          locales: prev,
          ultimoRemoto: acordadoNubeRef.current,
          remoto: data.lienzos,
          raiz: view.projectId,
        });
        // The other side's snapshot is noted down BEFORE anything else: the next
        // one will be compared against it, and it also prevents this same change
        // from now going back out to whoever sent it.
        acordadoNubeRef.current = data.lienzos;
        return r.cambio ? r.lienzos : prev;
      });
    }, (err) => {
      // Most likely the rules haven't been published yet.
      console.warn('[NUBE] no se pudo escuchar el proyecto:', err && err.message);
    });

    return () => off();
  }, [view.projectId, projects, userProfile]);

  // When the desktop window closes: save the latest and notify (main.js waits
  // for this «listo» before closing). It reads the state from a reference so
  // the listener isn't re-attached on every change.
  const paraCerrarRef = React.useRef(null);
  paraCerrarRef.current = { view, lang, theme, projects, canvases, vaultPath, loading, carpetas: carpetasProyecto };
  useEffectApp(() => {
    const api = window.electronAPI;
    if (!api || !api.alCerrar || !api.listoParaCerrar) return;
    return api.alCerrar(async () => {
      const e = paraCerrarRef.current || {};
      try {
        if (!e.loading && e.vaultPath) {
          // The folder map as of NOW, not the first render's: with an old one new
          // projects were left without a folder.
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
      // Don't leave it selected: with the vault set and the read failed, autosave
      // wrote the app's empty state over it.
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

  // Ctrl/Cmd+K opens the global search from any screen, even while typing
  // inside a note: it is the standard shortcut and is expected to always work.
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

  // ───── Links between nodes: the "[[" trigger ─────
  // Typing "[[" inside any text (note, document, comment or caption) opens
  // the same search, but to PICK A DESTINATION instead of navigating. It is
  // Obsidian's gesture, and it reuses the whole search.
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
      // It remembers where the cursor was so the brackets can be replaced by the
      // link when the user picks a destination.
      linkAnchorRef.current = { kind: 'brackets', editor: el, node: sel.anchorNode, offset };
      setSearchMode('link');
      setSearchOpen(true);
    };
    document.addEventListener('input', onInput, true);
    return () => document.removeEventListener('input', onInput, true);
  }, []);

  // Door for the format bar, which lives in another component.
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

  // Replaces the "[[" with the link to the chosen node.
  const insertLinkTo = (hit) => {
    const anchor = linkAnchorRef.current;
    linkAnchorRef.current = null;
    savedSelectionRef.current = null;
    if (!anchor || !hit) return;

    let range, editor, label;

    if (anchor.kind === 'selection') {
      // From the context menu: the already-selected text is wrapped, so the link
      // keeps the words the user typed.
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
      // From "[[": the brackets are removed and the destination's name is put in.
      const { node, offset } = anchor;
      editor = anchor.editor;
      if (!editor || !node || !node.isConnected) return;
      if (node.textContent.slice(offset - 2, offset) !== '[[') return;
      // The node's name from the start, not the extract with context: that one
      // carried the text around the match and the link came out starting in
      // the middle of a word.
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

    // Cursor after the link, and notify so the change is saved
    const sel = window.getSelection();
    sel.removeAllRanges();
    const after = document.createRange();
    after.selectNodeContents(editor);
    after.collapse(false);
    sel.addRange(after);
    editor.focus();
    editor.dispatchEvent(new Event('input', { bubbles: true }));
  };

  // Clicking a link takes you to its node, just like a search result.
  useEffectApp(() => {
    const onClick = (e) => {
      const a = e.target && e.target.closest && e.target.closest('a.odi-link');
      if (!a) return;
      e.preventDefault();
      e.stopPropagation();
      const itemId = a.getAttribute(window.OdiLinks.NODE_ATTR);
      const canvasId = a.getAttribute(window.OdiLinks.CANVAS_ATTR);
      if (!itemId) return;
      // The destination is located to know its project and which way to descend
      const target = window.OdiSearch.locate({ projects, canvases, itemId, canvasId, lang });
      if (target) goToSearchHit(target);
      else showToast(window.t('Ese nodo ya no existe.', 'That node no longer exists.'), 'error');
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [projects, canvases, lang]);

  // Go to a result: open its project and tell the canvas which way to descend.
  // The nonce lets two consecutive jumps to the SAME node be told apart, so
  // the second one also highlights instead of staying silent.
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

  // ── Home screen folders ──
  //
  // A folder isn't an object saved anywhere: it is the name written on the
  // project itself. That's why grouping touches neither sync, nor Google
  // Drive, nor where any file lives — the field travels inside the project
  // like the name or the cover color.
  // A folder's color works the same way: on each project inside
  // (carpetaColor). Whoever goes in takes the folder's; whoever leaves, none.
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

  // Several at once, in a single state change: calling the one above in a loop
  // repainted the whole screen once per project.
  const setProjectFolderMany = (ids, carpeta) => {
    const limpio = String(carpeta || '').trim() || null;
    const cuales = new Set(ids || []);
    if (!cuales.size) return;
    setProjects(p => {
      const color = colorDeLaCarpeta(p, limpio);
      return p.map(x => (cuales.has(x.id) ? { ...x, carpeta: limpio, carpetaColor: color } : x));
    });
  };

  // Giving a folder a color means giving it to every project inside.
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

  // Removing the folder does NOT delete a single project: they go back to being loose.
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
      // Close the share one before asking for the session: the two windows are
      // at the same level, so the sign-in one appeared BEHIND and it looked
      // as if the button did nothing.
      setSharingModalOpen(false);
      setUserModalOpen(true);
      return;
    }
    const target = projects.find(x => x.id === projectId);
    if (!target) return;

    // Going offline is always allowed
    if (target.isPublic) {
      setProjects(p => p.map(x => x.id === projectId ? { ...x, isPublic: false, shareToken: null } : x));
      return;
    }

    // Going online: first it is uploaded to Drive and ONLY if the upload was
    // real is it marked as online. An "online" workspace with no data in the
    // cloud would be false.
    if (!userProfile.accessToken) {
      showToast(window.t('Google Drive no está autorizado, el proyecto se queda offline. Cierra e inicia sesión de nuevo.', 'Google Drive is not authorized, the project stays offline. Sign out and sign in again.'), 'error');
      return;
    }
    // Going online IS saving it to your Drive. They were two separate switches
    // and that made no sense: without Drive, a guest sees the structure but not
    // the images or audio, because those files don't leave your disk. Now it is
    // a single decision, with the warning up front and not hidden.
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
        // How many succeed and how many don't. Without this, that someone can't
        // put their space online is only known if they bother to write to
        // GitHub — and almost nobody does.
        window.odiTrack && window.odiTrack('poner_online', { resultado: folderId ? 'ok' : 'fallo' });
        if (folderId) {
          // Online and Drive go together: it is what was just accepted.
          setProjects(p => p.map(x => x.id === projectId ? { ...x, isPublic: true, useGoogleDrive: true, shareToken: nextToken } : x));
          showToast(window.t(`"${projectNameString(target.name)}" ya está online, guardado en tu Google Drive (carpeta Odinote).`, `"${projectNameString(target.name)}" is now online, saved to your Google Drive (Odinote folder).`));
        } else {
          // With the why (OdiDriveFallos): the usual notice didn't let you tell
          // whether the permission was missing, the session expired or there was
          // no connection.
          const F = window.OdiDriveFallos;
          showToast(F ? F.explica(falloDriveRef.current)
            : window.t('No se pudo subir a Google Drive: el proyecto se queda offline.', 'Could not upload to Google Drive: the project stays offline.'), 'error');
        }
      });
  };

  // Manual sync with Drive: uploads the active project (if online) and then
  // downloads whatever is new in the cloud. It is the "refresh" button.
  const manualDriveRefresh = async () => {
    if (!userProfile) {
      setUserModalOpen(true);
      return;
    }
    if (!userProfile.accessToken) {
      // Direct renewal: pressing ↻ without a valid token launches the Google flow
      // right away (without the account picker), instead of only showing a notice
      showToast(window.t('Renovando el acceso a Google Drive...', 'Renewing Google Drive access...'));
      startGoogleAuthFlow(true);
      return;
    }
    showToast(window.t('Sincronizando con Google Drive...', 'Syncing with Google Drive...'));
    setIsSyncingDrive(true);
    try {
      // 1. Download first whatever is new on Drive (the import already compares
      // timestamps, so it never overwrites more recent local edits)
      const enDrive = await syncProjectsFromGoogleDrive(userProfile.accessToken);

      // 2. If we are inside an online project, also upload its local media
      // (images/audio) — it is the guaranteed full sync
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

      // 3. Upload ALL the online projects that have pending local changes.
      // If we just replaced the current project's media, its JSON will be
      // uploaded by autosave with the already-updated state (the `canvases`
      // here would be the old one).
      const onlineProjects = projects.filter(p => (p.isPublic || p.useGoogleDrive) && !p.deleted);
      for (const p of onlineProjects) {
        if (p.id === view.projectId && mediaReplaced) continue;
        if (getLocalEditedAt(p.id) > getDriveSyncedAt(p.id)) {
          await uploadToGoogleDriveReal(p, canvases, userProfile.accessToken);
        }
      }
      // Only projects put Online travel through Drive. Saying just "finished"
      // when nothing went up or came down left people waiting for projects
      // that were never going to arrive (issue 20: signed in on the computer
      // and the phone, refresh said OK, the phone stayed empty).
      const sinSubir = projects.filter(p => !(p.isPublic || p.useGoogleDrive || p.isRemote) && !p.deleted).length;
      if (enDrive && enDrive.encontrados === 0 && onlineProjects.length === 0) {
        showToast(window.t(
          'Tu Google Drive todavía no tiene proyectos de Oddinote. Solo se suben los que están Online: en el aparato donde están, abre su menú y pulsa «Poner Online».',
          'Your Google Drive has no Oddinote projects yet. Only projects set to Online are uploaded: on the device that has them, open their menu and press «Put Online».'
        ), 'error');
      } else if (sinSubir > 0) {
        showToast(window.t(
          `Sincronizado. ${sinSubir} proyectos están Offline: no se suben a Drive ni salen en tus otros aparatos hasta que los pongas Online.`,
          `Synced. ${sinSubir} projects are Offline: they are not uploaded to Drive or shown on your other devices until you put them Online.`
        ));
      } else {
        showToast(uploadedMedia > 0
          ? window.t(`Sincronización completada: ${uploadedMedia} archivos subidos a Drive.`, `Sync finished: ${uploadedMedia} files uploaded to Drive.`)
          : window.t('Sincronización con Google Drive completada.', 'Google Drive sync finished.'));
      }
    } catch (err) {
      console.error('Manual Drive refresh failed:', err);
      showToast(window.t('La sincronización manual falló. Revisa tu conexión.', 'Manual sync failed. Check your connection.'), 'error');
    } finally {
      setTimeout(() => setIsSyncingDrive(false), 800);
    }
  };

  // Local media cache in the .exe: downloads to the vault (media/ folder) the
  // media hosted in the cloud, so the project opens complete without internet.
  // The remote src is kept (the other devices still use it); srcLocal is the
  // local mirror the desktop app shows with priority.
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
              // With a local copy there is nothing left to fetch… unless that copy
              // is of a different type than the file. Those saved before the
              // cache was fixed carry `.png` even if there's a PDF inside, and
              // those have to be downloaded again or the node is left forever
              // with a preview that can't be painted.
              //
              // Only when it is truly known what type each one is. A Drive
              // image carries no name or extension, fileKind('') says 'other',
              // and that didn't match the '.png' of its copy: the app
              // downloaded the seventy images of a project again every four
              // seconds, nonstop, while it was open.
              if (node.srcLocal) {
                const extDe = (s) => { const m = String(s || '').match(/\.([a-z0-9]{1,5})$/i); return m ? m[1].toLowerCase() : ''; };
                const extNodo = String(node.fileType || '').toLowerCase().replace(/[^a-z0-9]/g, '') || extDe(node.name);
                const kLocal = window.fileKind && extDe(node.srcLocal) ? window.fileKind(extDe(node.srcLocal)) : null;
                const kNodo = window.fileKind && extNodo ? window.fileKind(extNodo) : null;
                if (!kLocal || !kNodo || kLocal === 'other' || kNodo === 'other' || kLocal === kNodo) continue;
              }
              try {
                // The real extension is sent in the name. Without it, the local copy was
                // ALWAYS saved as .png —no matter whether it was a PDF, a video
                // or a Word file—, the internal server served it as an image and
                // the preview came out blank.
                const extNodo = (node.fileType || (node.name ? String(node.name).split('.').pop() : '') || '')
                  .toLowerCase().replace(/[^a-z0-9]/g, '');
                const nombreCache = extNodo ? `cloud_${node.id}.${extNodo}` : `cloud_${node.id}`;
                const localPath = await window.electronAPI.downloadMediaToVault(vaultPath, node.src, nombreCache, carpeta);
                if (localPath && localPath !== node.srcLocal) (cached[cid] = cached[cid] || {})[key] = localPath;
              } catch (err) {
                // No internet or broken URL: it will be retried on the next cycle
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

  // The vault moved to .retirados whatever was duplicated and whatever no note
  // uses (Boveda.ordenaMedios, once per session): it is announced, so nobody
  // finds a new folder without knowing where it comes from.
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

  // Invites a collaborator by sharing the project folder on Drive with their Google account.
  // Google sends them the invitation email; there are no made-up IDs involved.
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
      // Make sure the project already exists on Drive before sharing the folder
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

  // Removes the collaborator from the list and revokes their permission on the Drive folder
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
          // MERGE, don't replace: an imported backup used to delete ALL the existing
          // projects. Now they are added/updated by id, keeping everything you
          // already had. New ids (e.g. from a sample template) are simply added
          // to the list.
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
            (can.items || []).forEach(it => {
              if (it.type === 'board' && it.canvasId) walk(it.canvasId);
              (it.children || []).forEach(h => { if (h && h.canvasId) walk(h.canvasId); });
            });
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
      /* The specific board you were on when closing, not just the project.
                  Before, only projectId was saved, so on opening you always landed on
                  the root canvas even if you had closed three boards deeper. */
      initialTrail={view.trail}
      onTrailChange={(trail) => setView(v => {
        // The trail always starts with the project: if it doesn't match, it comes
        // from a Canvas that is no longer the visible one and is discarded.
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
      // The error is cleared on opening: a "that code doesn't exist" from half an
      // hour ago was still there in red, under some buttons that had nothing to
      // do with it, as if something had just failed.
      onSharingClick={(pid) => { setActiveSharingProjectId(pid); setInviteEmail(''); setSalaError(null); setSharingModalOpen(true); }}
      onManualSync={manualDriveRefresh}
      needsDriveAuth={!!(userProfile && !userProfile.accessToken)}
      driveReachable={driveReachable}
    />;
  }

  // Whoever arrived with a view link sees THAT, and not their own stuff, until they leave.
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
            {/* Grammar (blue underline, src/escritura.js). */}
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
                {/* Link the selected text to another node. It is the same link made by
                                        typing "[[", but from something already written, which is how it
                                        usually comes up: you reread a sentence and realize it points
                                        somewhere else. */}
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
              // On the phone 680 px don't fit: the close X was left off the screen and
              // the only way out was the button at the end.
              width: 'min(680px, calc(100vw - 24px))',
              boxSizing: 'border-box',
              // 90vh of an already-scaled page falls short: it is compensated like the zoom.
              maxHeight: (90 * (escalaUI || 1)) + 'vh', 
              padding: '24px', 
              borderRadius: '16px', 
              background: 'var(--bg-card, #FFFFFF)', 
              border: '1.5px solid var(--line-soft, #E5E1DD)', 
              boxShadow: '0 8px 30px rgba(0,0,0,0.12)',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
              // The Settings window doesn't grow or shrink with the scale: it is
              // compensated, so the background changes and the bar doesn't slip
              // away from the mouse while dragging (see AjusteEscala in Ventana.jsx).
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
                {/* On mobile there's no console: without this it's impossible to know
                                        whether the browser is serving the new code or an old copy from
                                        its cache, and an already-fixed bug seems to still be there. */}
                <button
                  className="odi-build-tag"
                  title={window.t('Toca para ver el último gesto táctil', 'Tap to see the last touch gesture')}
                  onClick={() => setShowTouchDiag(v => !v)}
                >
                  {CURRENT_VERSION} · {window.ODINOTE_BUILD} ·{' '}
                  {window.innerWidth}×{window.innerHeight} ·{' '}
                  {/* How the application sees itself. If it doesn't say "escritorio"
                                            here inside the installed program, the bridge with Electron
                                            didn't arrive and that copy's statistics are being counted as
                                            if it were the web. */}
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

            {/* What happened with the last touch gesture. On a phone there's no
                                console: without this, faced with a "I can't drag", there's no way
                                to know whether the touch even arrived, whether the bridge took it,
                                or whether the browser kept the gesture before the app did. */}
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
              {/* Interface size: first, because whoever needs it (a 4K screen) looks
                                    for it as soon as they open the settings. */}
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

              {/* The node bar, on top, on a side or at the bottom. Not on the phone:
                                    there the bar has its own place. */}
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

              {/* The canvas grid: snapping and its size (GitHub discussion 12). Only
                                    here: it wasn't wanted next to the zoom. */}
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

              {/* The spellchecker (Ventana.jsx, AjusteCorrector): desktop only. */}
              {window.AjusteCorrector && window.odiDiccionario && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ fontWeight: '600', fontSize: '14px', color: 'var(--wine, #7B2D26)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span className="material-symbols-rounded" style={{ fontSize: '18px' }}>spellcheck</span>
                    <span>{window.t('Corrector', 'Spell checker')}</span>
                  </div>
                  <window.AjusteCorrector />
                </div>
              )}

              {/* Updates (Ventana.jsx, AjusteActualizaSola). */}
              {window.AjusteActualizaSola && (window.electronAPI || window.ODINOTE_PLATFORM === 'android') && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ fontWeight: '600', fontSize: '14px', color: 'var(--wine, #7B2D26)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span className="material-symbols-rounded" style={{ fontSize: '18px' }}>sync</span>
                    <span>{window.t('Actualizaciones', 'Updates')}</span>
                  </div>
                  <window.AjusteActualizaSola />
                </div>
              )}

              {/* The canvas minimap (src/Minimapa.jsx). */}
              {window.AjusteMinimapa && !(window.odiIsMobile && window.odiIsMobile()) && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ fontWeight: '600', fontSize: '14px', color: 'var(--wine, #7B2D26)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span className="material-symbols-rounded" style={{ fontSize: '18px' }}>map</span>
                    <span>{window.t('Minimapa', 'Minimap')}</span>
                  </div>
                  <window.AjusteMinimapa />
                </div>
              )}

              {/* Usage statistics: say that they are sent (Ventana.jsx,
                                    TextoEstadisticas). No switch, on purpose. */}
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

              {/* Spellchecker section */}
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

              {/* Keyboard Shortcut Manager section */}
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

                  {/* Static Shortcuts */}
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
                      { keys: ['Ctrl', 'Shift', 'V'], desc: window.t('Pegar como la misma tarjeta', 'Paste as the same card'), nuevo: true,
                        help: window.t('Lo pegado no es una copia: es la misma tarjeta en otro sitio, y lo que cambies en una cambia en todas.', 'What you paste is not a copy: it is the same card in another place, and what you change in one changes in all.') },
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
                      {/* It is no longer true that an account is needed to collaborate:
                                                    live sessions work without one. Saying otherwise scared
                                                    off whoever only wanted to join with a code. Google is
                                                    needed only for Drive. */}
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

                    {/* "Join a session with a code" was also here. It was put in
                                                thinking of whoever opens the application from the phone,
                                                finds that Google won't let them through and all they
                                                wanted was to enter someone's canvas. But that button is
                                                already outside, in the top bar, and it is still there on
                                                the phone —it only loses the label and keeps the icon, see
                                                .ms-join-top in styles.css—. Two identical buttons, one on
                                                top of the other, don't give two paths: they raise the
                                                doubt of whether they lead to the same place. The
                                                paragraph above already explains that no account is
                                                needed to work live. */}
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
                          // On the phone, a new attempt: the old one is abandoned.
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
                        // On the phone the wait is really cut off (it stops listening on
                        // 127.0.0.1) and whatever arrives later is ignored.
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

                {/* The panel to claim a donation was also here, and it showed up
                                        twice: once here and once in the crown window. Two identical
                                        forms in two different places don't give more chances of
                                        finding it, they raise the doubt of whether they are the same
                                        thing. It stays where the crown lives. */}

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
        // The three steps to be able to share, in order. They aren't optional and
        // can't be skipped: without Drive the project doesn't leave this disk,
        // so "sharing it" would be showing someone else an empty folder.
        const conCuenta = !!userProfile;
        const conDrive = !!(userProfile && userProfile.accessToken);
        const enLinea = !!project.isPublic;
        // 'Online' is a flag saved in the project, but without a Google account
        // behind it it means NOTHING: you can't upload, invite, or open a
        // session. Showing it anyway produced a window that contradicted
        // itself — at the top "1 · ONLINE EN TU DRIVE" and three lines below
        // "inicia sesión con tu cuenta de Google" unchecked.
        //
        // So everything that depends on the account is checked against this,
        // not against the project's flag.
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

              {/* This window answers TWO very different questions, and before it
                                    had them mixed up: «I want to enter where I've been invited» and
                                    «I want to open something of mine to others».

                                    The first needs nothing at all: no Google account, no Drive, no
                                    saved anything. The second requires Drive, because that is where
                                    the project lives once it stops being only yours: without it,
                                    whoever enters sees the boxes but not the images or audio, which
                                    stay on your disk.

                                    That's why there is no separate Drive switch anymore. Turning it
                                    on and off on its own left states that mean nothing —"online
                                    without cloud"— and was the quickest way to make sharing look
                                    broken. Online and Drive are the same decision, made once and in
                                    one place. */}

              {/* ── 1. Enter where I've been invited ──
                                    It disappears entirely if you're already inside a session. Leaving
                                    it there turned off, saying "you're already in a session", was a
                                    whole box of the window busy telling you something you already knew. */}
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

              {/* ── Save to Drive: a thing on its own ──
                                    Before, this was "step 1" of sharing, and it isn't: saving your
                                    project in your cloud has value even if you never show it to
                                    anyone. That it is also ESSENTIAL for sharing is a consequence,
                                    not its reason — and that's why it is said here, in one line,
                                    instead of turning it into a numbered step. */}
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

                {/* A project saved with an old version could end up without the Drive
                                        flag. It is fixed with one button. */}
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
              {/* ── Share: ONE switch, and with it the live session ──
                                    Everything before failed for the same reason: it presented the
                                    pieces separately and left the user to guess which ones are
                                    needed together. Here there is a single question —do I share it
                                    or not?— and as soon as it is answered yes, the code EXISTS. There
                                    is no second "start session" button: sharing is having the session open.

                                    And each person's role is decided where that person is, with their
                                    buttons beside them, not by choosing blindly before anyone arrives. */}
              {operativo && (() => {
                // «Sin anfitrión» never worked: it was added in August with Firestore
                // turned off since July (ENABLE_FIRESTORE_SYNC), so the switch
                // turned on, closed the session with a code and uploaded nothing.
                // What it promised —viewing it without you being there— is now
                // done by the view link. Projects that have it set are treated
                // as if they didn't.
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
                  {/* The switch */}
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
                      {/* ── The code, which exists from the moment sharing starts ── */}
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

                      {/* ── Who is inside, with their permissions next to them ── */}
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
                                      {/* This is where the permission is
                                          decided: next to the person it is
                                          being given to, not blindly before
                                          anyone has arrived. */}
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

                      {/* ── And finally, permanent access by Google account ── */}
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

              {/* ── The view-only link ──

                  Separate from the live session, because it doesn't need
                  one: it is for anyone to see, whenever they want, with no
                  account or code, even if you have Oddinote closed. See
                  src/vista.js. */}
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
        // When "Unirse" is pressed, the mobile keyboard goes away.
        //
        // It takes up half the screen and covers exactly what needs to be seen while
        // waiting: which step the connection is at and, if it goes wrong, the error. It
        // is dismissed by blurring the input; on desktop this goes unnoticed because
        // there is no keyboard to dismiss.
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
                  {/* It asked for the old format (odi-tok-xxxx-xxxx), which
                      no longer exists: session codes are six letters. Anyone
                      arriving here with a friend's code didn't understand
                      what to type. */}
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: '700', textTransform: 'uppercase', color: 'var(--text-soft, #595459)', marginBottom: '6px' }}>
                    {window.t('Código de la sesión (6 letras)', 'Session code (6 letters)')}
                  </label>
                  <input
                    ref={tokenInputRef}
                    type="text"
                    // On mobile it doesn't focus itself: opening the window and having the
                    // keyboard pop up and cover the text that explains where the code comes
                    // from is the opposite of helping.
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

                {/* Where the wait currently stands. There used to be nothing
                    here: "Unirse" was pressed, the button turned gray, and
                    for twenty-five seconds the screen said absolutely
                    nothing. On a phone that is indistinguishable from a hung
                    app, so people closed it and started over — which was
                    also the worst thing they could do. */}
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
                  // This used to fabricate a FAKE project with three made-up notes and say
                  // "connected successfully": Firestore was switched off and the real branch
                  // never ran. Now it opens a real connection to the host's machine.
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

      {/* Custom Dialog / Alert / Confirm UI (Non-synchronous, non-blocking, integrated into the UI) */}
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
          {/* Its own class and not `doc-modal`: that one belongs to the
              document editor, which takes up the whole screen on purpose
              (width and height at 100%). The width was overridden by the
              style here, but the height was not, and that is why a two-line
              notice came out as a column running top to bottom. */}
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
      {/* Update downloaded in the background: it is installed on close. */}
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
            {/* Header with brand gradient */}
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
            // Bottom right so it doesn't cover the top bar or the canvas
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
