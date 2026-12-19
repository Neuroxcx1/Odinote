const { contextBridge, ipcRenderer, webFrame } = require('electron');

// Chromium's spell-checker dictionary (Hunspell), for src/escritura.js:
// knowing whether a word is right and asking it for suggestions, which are
// then reordered (src/corrector.js). It is separate from electronAPI so it is
// clear that it only reads the dictionary.
contextBridge.exposeInMainWorld('odiDiccionario', {
  mal: (palabra) => { try { return webFrame.isWordMisspelled(String(palabra)); } catch (e) { return false; } },
  sugiere: (palabra) => { try { return webFrame.getWordSuggestions(String(palabra)); } catch (e) { return []; } },
});

contextBridge.exposeInMainWorld('electronAPI', {
  selectFolder: () => ipcRenderer.invoke('select-folder'),
  readVault: (folderPath) => ipcRenderer.invoke('read-vault', folderPath),
  // `carpetas` is the map project-id → folder name. The app computes it (see
  // boveda.js) so the disk and the screen agree on what each project's folder
  // is called.
  writeVault: (folderPath, data, carpetas) => ipcRenderer.invoke('write-vault', { folderPath, data, carpetas }),
  saveMedia: (folderPath, fileName, base64Data, carpeta) => ipcRenderer.invoke('save-media', { folderPath, fileName, base64Data, carpeta }),
  getVaultPath: () => ipcRenderer.invoke('get-vault-path'),
  setVaultPath: (vaultPath) => ipcRenderer.invoke('set-vault-path', vaultPath),
  onShowContextMenu: (callback) => {
    const listener = (event, data) => callback(data);
    ipcRenderer.on('show-context-menu', listener);
    return () => ipcRenderer.removeListener('show-context-menu', listener);
  },
  replaceMisspelling: (suggestion) => ipcRenderer.invoke('replace-misspelling', suggestion),
  addToDictionary: (word) => ipcRenderer.invoke('add-to-dictionary', word),
  setSpellcheckerLanguages: (langs) => ipcRenderer.invoke('set-spellchecker-languages', langs),
  openCustomDictionary: () => ipcRenderer.invoke('open-custom-dictionary'),
  openUserDataFolder: () => ipcRenderer.invoke('open-user-data-folder'),
  // Show in the file explorer the file a node came from. Returns
  // { ok, motivo }: 'no-esta' when the path no longer exists, which is normal
  // when someone moves or deletes the original months later.
  mostrarEnCarpeta: (datos) => ipcRenderer.invoke('mostrar-en-carpeta', datos),
  // The folder node: pick it, read what it holds (how many files and the
  // thumbnails of the latest ones) and open it in Explorer.
  carpetaElegir: (desde) => ipcRenderer.invoke('carpeta-elegir', desde),
  carpetaLeer: (ruta) => ipcRenderer.invoke('carpeta-leer', ruta),
  carpetaAbrir: (ruta) => ipcRenderer.invoke('carpeta-abrir', ruta),
  // The bytes of a PNG to the system clipboard («Copiar imagen»).
  copiaImagen: (bytes) => ipcRenderer.invoke('imagen:copiar', bytes),
  // Copy a board's images to the folder of the project it turns into.
  fetchImageBase64: (url) => ipcRenderer.invoke('fetch-image-base64', url),
  // carpeta: the project's folder inside the vault; without it, goes to the shared 'media'.
  downloadMediaToVault: (folderPath, url, fileName, carpeta) => ipcRenderer.invoke('download-media-to-vault', { folderPath, url, fileName, carpeta }),
  getCustomDictionaryWords: () => ipcRenderer.invoke('get-custom-dictionary-words'),
  removeWordFromDictionary: (word) => ipcRenderer.invoke('remove-word-from-dictionary', word),
  setWindowTheme: (theme) => ipcRenderer.invoke('set-window-theme', theme),
  startGoogleLogin: () => ipcRenderer.invoke('start-google-login'),
  // Renew Drive access without bothering the user, and tell whether it can be done.
  googleRefreshAccess: () => ipcRenderer.invoke('google-refresh-access'),
  capturarLienzo: (recorte) => ipcRenderer.invoke('capturar-lienzo', recorte),
  // The title bar button names, in the app's language.
  textosBarra: (textos) => ipcRenderer.send('barra:textos', textos),
  googleHasRefresh: () => ipcRenderer.invoke('google-has-refresh'),
  // The whole session, with the disk key (in case the page lost the profile).
  googleRecuperaSesion: () => ipcRenderer.invoke('google-recupera-sesion'),
  googleSignOut: () => ipcRenderer.invoke('google-sign-out'),
  // Download the release installer and run it (auto-update).
  // onProgress receives the downloaded percentage (0-100).
  downloadAndRunUpdate: (url, fileName, onProgress) => {
    if (onProgress) {
      const listener = (event, pct) => onProgress(pct);
      ipcRenderer.on('update-download-progress', listener);
    }
    return ipcRenderer.invoke('download-and-run-update', { url, fileName });
  },
  // Title, author and cover of a YouTube, Spotify, SoundCloud or CodePen link
  // (main.js, enlace:oembed).
  oembed: (url) => ipcRenderer.invoke('enlace:oembed', url),
  // Actualizarse sola (main.js, «Actualizarse sola»).
  actualiza: {
    info: () => ipcRenderer.invoke('actualiza:info'),
    descarga: (url, nombre, sha256, alProgreso) => {
      const oyente = (e, pct) => { try { alProgreso && alProgreso(pct); } catch (err) {} };
      ipcRenderer.on('actualiza:progreso', oyente);
      return ipcRenderer.invoke('actualiza:descarga', { url, nombre, sha256 })
        .finally(() => ipcRenderer.removeListener('actualiza:progreso', oyente));
    },
    instala: (ruta, ahora) => ipcRenderer.invoke('actualiza:instala', { ruta, ahora: !!ahora }),
  },
  // The window: "always on top" without borders (the pin at the top left, see
  // src/Ventana.jsx) and moving it while pinned, since it no longer has a
  // title bar to grab it by.
  ventana: {
    fija: (si) => ipcRenderer.invoke('ventana:fija', !!si),
    opacidad: (v) => ipcRenderer.invoke('ventana:opacidad', v),
    estado: () => ipcRenderer.invoke('ventana:estado'),
    alCambiar: (cb) => {
      const f = (event, est) => cb(est);
      ipcRenderer.on('ventana:estado', f);
      return () => ipcRenderer.removeListener('ventana:estado', f);
    },
    arrastra: (que) => ipcRenderer.send('ventana:arrastra', que),
    // The scale of the whole app (Settings). guardar=false while the slider is
    // being dragged; true when it's released.
    escala: (f, guardar) => ipcRenderer.invoke('ventana:escala', f, !!guardar),
    leeEscala: () => ipcRenderer.invoke('ventana:escala-lee'),
  },
  // When the window closes: the app saves the latest changes and notifies (main.js).
  alCerrar: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('app-cerrando', listener);
    return () => ipcRenderer.removeListener('app-cerrando', listener);
  },
  listoParaCerrar: () => ipcRenderer.invoke('listo-para-cerrar'),
  // The vault set aside duplicate or unused files (Boveda.ordenaMedios).
  alOrdenarBoveda: (callback) => {
    const listener = (event, hecho) => callback(hecho);
    ipcRenderer.on('boveda-ordenada', listener);
    return () => ipcRenderer.removeListener('boveda-ordenada', listener);
  },
  onGoogleSigninCompleted: (callback) => {
    const listener = (event, profile) => callback(profile);
    ipcRenderer.on('google-signin-completed', listener);
    return () => ipcRenderer.removeListener('google-signin-completed', listener);
  }
});
