const { app, BrowserWindow, BrowserView, ipcMain, dialog, shell, Menu, nativeImage, screen } = require('electron');
app.commandLine.appendSwitch('disable-features', 'WinUseBrowserSpellChecker');
const path = require('path');
// Is this the test version (dist/pre-release-*, Odinote-pre.exe)?
const ES_PRUEBA = /odinote-pre/i.test(path.basename(process.execPath));
const fs = require('fs');
// What each project's folder is called and where each file lands. It lives
// apart because it is the only part of the vault that can be tested without
// Electron: node scripts/test-boveda.js
const Boveda = require('./boveda.js');
const http = require('http');

let mainWindow;
// The application goes in its own view, below the title bar that the window
// draws (barra-titulo.html). See createWindow.
let vistaApp = null;
// "Always on top": no title bar or borders, like PureRef.
let ventanaFijada = false;
const ALTO_BARRA = 32;
let serverInstance;

// The application content (not the title bar's).
let cierreListo = false;
let esperandoCierre = false;
ipcMain.handle('listo-para-cerrar', () => {
  logToFile('Cerrar: la app ya guardó; se cierra');
  cierreListo = true;
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close();
  return true;
});

// On a Mac the window carries the usual traffic-light buttons (on the left,
// drawn by the system) instead of the Windows ones that barra-titulo.html
// draws. It could not be tested on a real Mac.
const ES_MAC = process.platform === 'darwin';

function appWC() {
  if (vistaApp && !vistaApp.webContents.isDestroyed()) return vistaApp.webContents;
  return mainWindow ? mainWindow.webContents : null;
}

// The application view takes everything except the title bar strip; pinned
// (or fullscreen) it takes everything, and so the window ends up with no bar
// or borders. The bar is a separate page, and not a strip inside the
// application, on purpose: the application positions many things counting from
// the top edge of the window, and a strip inside would have thrown them off.
function colocaVistas() {
  if (!mainWindow || !vistaApp) return;
  const [w, h] = mainWindow.getContentSize();
  // The title bar grows with the application scale (see aplicaEscala).
  const arriba = (ventanaFijada || mainWindow.isFullScreen()) ? 0 : Math.round(ALTO_BARRA * escalaApp);
  vistaApp.setBounds({ x: 0, y: arriba, width: w, height: Math.max(0, h - arriba) });
}

function estadoVentana() {
  if (!mainWindow) return {};
  return {
    maximizada: mainWindow.isMaximized(),
    fijada: ventanaFijada,
    enfocada: mainWindow.isFocused(),
    pantallaCompleta: mainWindow.isFullScreen(),
    opacidad: mainWindow.getOpacity(),
  };
}
// To the title bar and to the application, which draws the pin button.
function mandaEstadoVentana() {
  const est = estadoVentana();
  try { if (mainWindow) mainWindow.webContents.send('ventana:estado', est); } catch (e) {}
  try { if (vistaApp) vistaApp.webContents.send('ventana:estado', est); } catch (e) {}
}
let activeVaultPath = '';

// Setup a logging path in the app's persistent user data directory
const logPath = path.join(app.getPath('userData'), 'odinote-debug.log');

// The debug log (odinote-debug.log) is local and is deleted on every
// startup, but people paste it WHOLE into public GitHub issues when asking
// for help. An email there ends up published by the user themselves. That is
// why everything that comes in (also what arrives from the renderer console)
// goes through here and emails are reduced to «j***@gmail.com»: enough to know
// there is an account and of what kind, without saying which.
function tapaCorreos(texto) {
  return String(texto).replace(
    /([A-Za-z0-9])[A-Za-z0-9._%+-]*@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})/g,
    '$1***@$2'
  );
}

function logToFile(msg) {
  msg = tapaCorreos(msg);
  const line = `[${new Date().toISOString()}] ${msg}\n`;
  try {
    fs.appendFileSync(logPath, line, 'utf-8');
  } catch (e) {
    // Fail silently if write fails
  }
  console.log(msg);
}

// Clear the log on startup
try {
  fs.writeFileSync(logPath, `=== ODINOTE STARTUP DEBUG LOG ===\nDate: ${new Date().toString()}\nUser Data Path: ${app.getPath('userData')}\n\n`, 'utf-8');
} catch (e) {}

function createWindow() {
  logToFile('Initializing BrowserWindow...');

  const template = [
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectall' }
      ]
    },
    {
      label: 'View',
      submenu: [
        {
          label: 'Toggle Developer Tools',
          accelerator: 'F12',
          click: (item, focusedWindow) => {
            if (appWC()) appWC().toggleDevTools();
          }
        },
        {
          label: 'Toggle Developer Tools (CmdOrCtrl+Shift+I)',
          accelerator: 'CmdOrCtrl+Shift+I',
          click: (item, focusedWindow) => {
            if (appWC()) appWC().toggleDevTools();
          }
        }
      ]
    }
  ];
  // On Mac the first menu is the application's (Oddinote › About, Quit…)
  // and the Window one is needed; without Edit, Cmd+C and Cmd+V do nothing
  // in text fields.
  if (ES_MAC) {
    template.unshift({ role: 'appMenu' });
    template.push({ role: 'windowMenu' });
  }
  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
  
  // backgroundColor avoids Electron's white flash before the HTML loads
  // (it matches the splash background). show:false + ready-to-show makes the
  // window appear only when something is already painted, not blank.
  const savedTheme = (() => {
    try {
      const configPath = path.join(app.getPath('userData'), 'window-theme.txt');
      if (fs.existsSync(configPath)) return fs.readFileSync(configPath, 'utf-8').trim();
    } catch (e) {}
    return 'light';
  })();

  const fondoVentana = savedTheme === 'dark' ? '#232123' : '#F4F3EF';
  // Without the Windows frame. A frame cannot be removed or added while the
  // window is open, and the "always on top" mode has to end up borderless
  // (like PureRef) without reloading the application. So the title bar is
  // drawn by the window itself (barra-titulo.html, just like the Windows one:
  // icon, name, minimize, maximize and close; dragging it, double click and
  // snapping to the screen edges work as usual) and the application goes in a
  // view below. The borders for resizing and the shadow are still provided by
  // Windows.
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 700,
    icon: path.join(__dirname, 'Icon/Icon.ico'),
    title: 'Oddinote',
    show: false,
    // On Mac, the system bar hidden but with its traffic lights on top of
    // ours (which leaves room for them on the left); on Windows, no frame.
    ...(ES_MAC ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 12, y: 9 } } : { frame: false }),
    backgroundColor: fondoVentana,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'barra-preload.js')
    }
  });

  vistaApp = new BrowserView({
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: false,
      // Without this Chromium has nothing to render a PDF with inside an
      // <iframe> (neither in the file node preview nor in the large viewer): it
      // treats it as a download nobody intercepted, and Electron ends up showing
      // its native "Save as" dialog instead — that is what looked like "the file
      // browser opens again".
      plugins: true,
      preload: path.join(__dirname, 'preload.js')
    }
  });
  vistaApp.setBackgroundColor(fondoVentana);
  mainWindow.setBrowserView(vistaApp);
  // The saved scale, as soon as each page loads (Chromium forgets it when
  // navigating).
  escalaApp = leeEscalaGuardada();
  vistaApp.webContents.on('did-finish-load', aplicaEscala);
  // A fullscreen video (the player button or its double click): the view is a
  // BrowserView and Electron does not put the window in fullscreen for it;
  // without this, the video only filled the view's area. If the window already
  // was (F11), on leaving the video it stays as it was.
  let completaPorVideo = false;
  vistaApp.webContents.on('enter-html-full-screen', () => {
    if (!mainWindow || mainWindow.isFullScreen()) return;
    completaPorVideo = true;
    mainWindow.setFullScreen(true);
  });
  vistaApp.webContents.on('leave-html-full-screen', () => {
    if (mainWindow && completaPorVideo) mainWindow.setFullScreen(false);
    completaPorVideo = false;
  });
  mainWindow.webContents.on('did-finish-load', aplicaEscala);
  colocaVistas();
  mainWindow.loadFile(path.join(__dirname, 'barra-titulo.html'), { query: { tema: savedTheme === 'dark' ? 'dark' : 'light', mac: ES_MAC ? '1' : '' } });

  ['resize', 'maximize', 'unmaximize', 'restore', 'enter-full-screen', 'leave-full-screen', 'show'].forEach(ev => {
    mainWindow.on(ev, () => { colocaVistas(); mandaEstadoVentana(); });
  });
  mainWindow.on('blur', () => { paraArrastre(); mandaEstadoVentana(); });
  // On returning to the window, the keyboard belongs to the application and not the bar.
  mainWindow.on('focus', () => {
    try { if (vistaApp) vistaApp.webContents.focus(); } catch (e) {}
    mandaEstadoVentana();
  });

  mainWindow.once('ready-to-show', () => {
    // Only for the automatic tests (--pruebas-fuera-de-pantalla): the window
    // opens off the monitor and without taking focus. That way it keeps
    // painting —minimized it does not paint and the tests hang— and it does
    // not show up in front of whoever is using the computer. Nobody else uses it.
    if (process.argv.includes('--pruebas-fuera-de-pantalla')) {
      mainWindow.setPosition(-4000, 40);
      mainWindow.showInactive();
      return;
    }
    mainWindow.show();
  });

  // The cache is NO longer emptied at startup. That was added when the code
  // had no version marker and the old Canvas.jsx came out; now every file
  // goes with its ?v=NNN (marca-build.js) and the server says what can be
  // kept. Emptying it forced reading and compiling all the code again on every
  // launch (Chromium keeps the compiled code next to the cache).
  const { session } = require('electron');
  if (session.defaultSession) {
    try {
      session.defaultSession.setUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36");
    } catch(e) {}
  }

  if (session.defaultSession) {
    try {
      session.defaultSession.setSpellCheckerLanguages([
        'es-ES', 'es-419', 'es',
        'fr-FR', 'fr',
        'de-DE', 'de',
        'en-US', 'en-GB', 'en',
        'it-IT', 'it',
        'pt-PT', 'pt-BR', 'pt',
        'ru-RU', 'ru'
      ]);
    } catch (err) {
      logToFile(`Error setting initial spellchecker languages: ${err.message}`);
    }
  }

  // Hide default menu bar
  mainWindow.setMenuBarVisibility(false);

  // Redirect renderer console messages to main log
  appWC().on('console-message', (event, level, message, line, sourceId) => {
    logToFile(`[RENDERER CONSOLE] [Level ${level}] ${message} (at ${sourceId}:${line})`);
  });

  // Handle spellcheck suggestions and custom HTML context menu
  appWC().on('context-menu', (event, params) => {
    event.preventDefault();
    appWC().send('show-context-menu', {
      x: params.x,
      y: params.y,
      misspelledWord: params.misspelledWord,
      dictionarySuggestions: params.dictionarySuggestions,
      isEditable: params.isEditable,
      selectionText: params.selectionText
    });
  });

  // Open external links in default browser instead of new Electron windows
  appWC().setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http:') || url.startsWith('https:')) {
      shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });

  appWC().on('will-navigate', (event, url) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      const localPrefix = 'http://127.0.0.1:';
      if (!url.startsWith(localPrefix)) {
        event.preventDefault();
        shell.openExternal(url);
      }
    }
  });

  // Start internal static HTTP server
  logToFile('Starting local HTTP server...');
  serverInstance = http.createServer((req, res) => {
    let rawPath = req.url.split('?')[0];
    if (rawPath === '/' || !rawPath) {
      rawPath = '/index.html';
    }

    const decodedPath = decodeURIComponent(rawPath);
    // The type declared here decides whether the browser RENDERS the file or
    // sends it to download. A .pdf missing from this table came out as
    // 'application/octet-stream' — that is, "a heap of bytes" — and then
    // Chromium did not render it in the file node's <iframe>: it treated it
    // as a download, and Electron ended up showing its "Save as" window. It
    // looked like a blank preview plus a file browser that appeared by
    // itself. The types of the other media that may be in the vault are
    // included too, for the same reason.
    const mimeTypes = {
      '.html': 'text/html; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.js': 'application/javascript; charset=utf-8',
      // PDF.js ships as .mjs modules: without their type, the browser does not load them.
      '.mjs': 'application/javascript; charset=utf-8',
      '.jsx': 'application/javascript; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.gif': 'image/gif',
      '.webp': 'image/webp',
      '.bmp': 'image/bmp',
      '.svg': 'image/svg+xml',
      '.ico': 'image/x-icon',
      '.woff': 'font/woff',
      '.woff2': 'font/woff2',
      '.ttf': 'font/ttf',
      '.pdf': 'application/pdf',
      '.txt': 'text/plain; charset=utf-8',
      '.md': 'text/plain; charset=utf-8',
      '.csv': 'text/plain; charset=utf-8',
      '.log': 'text/plain; charset=utf-8',
      '.xml': 'text/xml; charset=utf-8',
      '.yml': 'text/plain; charset=utf-8',
      '.yaml': 'text/plain; charset=utf-8',
      '.mp3': 'audio/mpeg',
      '.wav': 'audio/wav',
      '.ogg': 'audio/ogg',
      '.m4a': 'audio/mp4',
      '.flac': 'audio/flac',
      '.mp4': 'video/mp4',
      '.webm': 'video/webm',
      '.mov': 'video/quicktime',
      '.mkv': 'video/x-matroska',
      '.doc': 'application/msword',
      '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      '.xls': 'application/vnd.ms-excel',
      '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      '.ppt': 'application/vnd.ms-powerpoint',
      '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      '.odt': 'application/vnd.oasis.opendocument.text',
      '.ods': 'application/vnd.oasis.opendocument.spreadsheet',
      '.odp': 'application/vnd.oasis.opendocument.presentation',
      '.rtf': 'application/rtf',
      '.zip': 'application/zip'
    };

    if (decodedPath.startsWith('/vault-media/')) {
      if (!activeVaultPath) {
        logToFile(`HTTP Server: No active vault path when requesting: ${decodedPath}`);
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('404 No Active Vault');
        return;
      }
      const relativePart = decodedPath.replace('/vault-media/', ''); // p. ej. Diana/media/foto.png
      let filePath = path.join(activeVaultPath, relativePart);

      // If it is not there, try the usual heap (a vault with history has this
      // month's stuff inside the project and that of months ago in the common
      // 'media') and, failing that, the folder of another project: that of a
      // board just turned into a project does not have its images yet (they are
      // copied to it on save). No image should break because the house moved.
      // See Boveda.buscaMedio.
      if (!fs.existsSync(filePath)) {
        const encontrada = Boveda.buscaMedio({ fs, path }, activeVaultPath, relativePart)
          // And if it was set aside because nobody used it (Boveda.ordenaMedios), it comes back.
          || Boveda.rescataRetirado(IO, activeVaultPath, relativePart);
        if (encontrada) filePath = encontrada;
      }
      const ext = path.extname(filePath).toLowerCase();

      logToFile(`HTTP Request (Vault): ${req.method} ${req.url} -> Resolved: ${filePath}`);

      // In chunks (Range → 206) and streamed, not read whole: a video or an audio
      // needs to request chunks to jump to a point. Without this, the player
      // bar did not allow going back or forward (reported: «the seeking does not
      // work»), and a large video was loaded whole into memory before starting.
      fs.stat(filePath, (errStat, st) => {
        if (errStat || !st.isFile()) {
          logToFile(`[404] Vault file not found: ${filePath} (${errStat ? errStat.message : 'no es un archivo'})`);
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('404 Not Found in Vault');
          return;
        }
        const tipo = mimeTypes[ext] || 'application/octet-stream';
        const rango = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
        if (rango && (rango[1] || rango[2])) {
          let ini = rango[1] ? parseInt(rango[1], 10) : st.size - parseInt(rango[2], 10);
          let fin = rango[1] && rango[2] ? parseInt(rango[2], 10) : st.size - 1;
          ini = Math.max(0, ini); fin = Math.min(st.size - 1, fin);
          if (ini > fin || ini >= st.size) {
            res.writeHead(416, { 'Content-Range': `bytes */${st.size}` });
            res.end();
            return;
          }
          res.writeHead(206, { 'Content-Type': tipo, 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${ini}-${fin}/${st.size}`, 'Content-Length': fin - ini + 1 });
          fs.createReadStream(filePath, { start: ini, end: fin }).on('error', () => res.destroy()).pipe(res);
          return;
        }
        res.writeHead(200, { 'Content-Type': tipo, 'Accept-Ranges': 'bytes', 'Content-Length': st.size });
        fs.createReadStream(filePath).on('error', () => res.destroy()).pipe(res);
      });
      return;
    }

    const filePath = path.join(__dirname, decodedPath);
    const ext = path.extname(filePath).toLowerCase();

    // What carries ?v=NNN never changes under that marker: it is kept forever.
    // The rest (index.html, lib/) is kept but asked about every time, and if it
    // did not change (same size and date fingerprint) it answers 304 without
    // sending it. That way a startup does not read or compile all the code again.
    // The vault images (above) are excluded: they can change without a new name.
    fs.stat(filePath, (errStat, st) => {
      const huella = st ? '"' + st.size.toString(36) + '-' + Math.round(st.mtimeMs).toString(36) + '"' : null;
      const cabeceras = { 'Content-Type': mimeTypes[ext] || 'application/octet-stream' };
      if (huella) {
        cabeceras['ETag'] = huella;
        cabeceras['Cache-Control'] = /[?&]v=/.test(req.url) ? 'max-age=31536000, immutable' : 'no-cache';
        if (req.headers['if-none-match'] === huella) {
          res.writeHead(304, cabeceras);
          res.end();
          return;
        }
      }
      logToFile(`HTTP Request: ${req.method} ${req.url} -> Resolved: ${filePath}`);
      fs.readFile(filePath, (err, content) => {
        if (err) {
          logToFile(`[404] File not found or failed to read: ${filePath} (${err.message})`);
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('404 Not Found');
        } else {
          res.writeHead(200, cabeceras);
          res.end(content);
        }
      });
    });
  });

  // FIXED port: localStorage/IndexedDB live per origin (127.0.0.1:port).
  // With the previous random port, every startup got an empty origin:
  // the Google session, the Drive ids and the local state were lost.
  // The test version (Odinote-pre.exe) uses ANOTHER port: if it took 38471
  // while open, the daily one started on a random one and lost the Google
  // session (its profile lives in that origin's localStorage).
  const FIXED_PORT = ES_PRUEBA ? 38472 : 38471;
  serverInstance.on('listening', () => {
    const port = serverInstance.address().port;
    logToFile(`Static server running at: http://127.0.0.1:${port}`);
    appWC().loadURL(`http://127.0.0.1:${port}/index.html`);
  });
  serverInstance.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      logToFile(`Port ${FIXED_PORT} busy (another Odinote running?), falling back to a random port — session/local data won't persist this run`);
      serverInstance.listen(0, '127.0.0.1');
    } else {
      logToFile(`Static server error: ${err.message}`);
    }
  });
  serverInstance.listen(FIXED_PORT, '127.0.0.1');

  // ── Closing without losing the latest ──
  // Saving waits for a calm moment, and when closing with the X what was done
  // in that moment was lost: the page's notice arrived, but the app closed
  // before the save reached the disk (a bot measured it: what happened 100 ms
  // before closing was not saved). Now the app is asked to save, its «done»
  // is awaited and then it closes. Three seconds at most: a hung app cannot
  // prevent closing.
  mainWindow.on('close', (e) => {
    if (cierreListo) return;
    const wc = appWC();
    if (!wc || wc.isDestroyed()) return;
    e.preventDefault();
    if (esperandoCierre) return;
    esperandoCierre = true;
    logToFile('Cerrar: se pide a la app que guarde lo último');
    wc.send('app-cerrando');
    setTimeout(() => {
      if (cierreListo) return;
      logToFile('Cerrar: la app no contestó en 3 s; se cierra igual');
      cierreListo = true;
      try { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close(); } catch (err) {}
    }, 3000);
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// IPC Handlers
const configPath = path.join(app.getPath('userData'), 'config.json');

ipcMain.handle('get-vault-path', async () => {
  logToFile('IPC Call: get-vault-path');
  try {
    if (fs.existsSync(configPath)) {
      const content = fs.readFileSync(configPath, 'utf-8');
      const config = JSON.parse(content);
      logToFile(`IPC get-vault-path: Found vault path in config: ${config.vaultPath}`);
      return config.vaultPath || null;
    }
  } catch (err) {
    logToFile(`IPC get-vault-path ERROR: ${err.message}`);
  }
  return null;
});

ipcMain.handle('set-vault-path', async (event, vaultPath) => {
  logToFile(`IPC Call: set-vault-path to ${vaultPath}`);
  try {
    let config = {};
    if (fs.existsSync(configPath)) {
      try {
        config = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
      } catch (e) {}
    }
    config.vaultPath = vaultPath;
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2), 'utf-8');
    logToFile(`IPC set-vault-path: Saved successfully to config.json.`);
    return true;
  } catch (err) {
    logToFile(`IPC set-vault-path ERROR: ${err.message}`);
    throw err;
  }
});

ipcMain.handle('select-folder', async () => {
  logToFile('IPC Call: select-folder');
  const result = await dialog.showOpenDialog({
    properties: ['openDirectory', 'createDirectory']
  });
  if (result.canceled) {
    logToFile('IPC select-folder: Canceled');
    return null;
  }
  
  let selectedPath = result.filePaths[0];
  
  // 1. If the selected folder already contains "odinote.json", load it directly to preserve saves
  const hasExistingVault = fs.existsSync(path.join(selectedPath, 'odinote.json'));
  
  if (!hasExistingVault) {
    const baseName = path.basename(selectedPath).toLowerCase();
    // 2. Only isolate inside "Odinote" subfolder if the folder base name is not already "odinote"
    if (baseName !== 'odinote') {
      const subPath = path.join(selectedPath, 'Odinote');
      try {
        if (!fs.existsSync(subPath)) {
          fs.mkdirSync(subPath, { recursive: true });
          logToFile(`IPC select-folder: Created subfolder: ${subPath}`);
        }
        selectedPath = subPath;
      } catch (e) {
        logToFile(`IPC select-folder ERROR creating subfolder: ${e.message}`);
      }
    }
  } else {
    logToFile(`IPC select-folder: Existing vault detected in selected path: ${selectedPath}`);
  }
  
  logToFile(`IPC select-folder: Selected Final Path: ${selectedPath}`);
  return selectedPath;
});

// ─────────────────────────────────────────────────────────────
// Local vault: one file per project
//
// Before, EVERYTHING lived in a single odinote.json. With a single file, a
// power cut mid-write or one corrupt line took all the projects down at once,
// and there was no way to back up or restore a single one.
// Now each project is also saved in projects/<id>/project.json.
//
// odinote.json is STILL written just as always, on purpose: it is the safety
// net. If the per-project layout ended up incomplete for whatever reason,
// reading detects it and goes back to it without losing anything.
// ─────────────────────────────────────────────────────────────

// Canvases that belong to a project: its root plus the nested boards,
// reached by following the canvasId of each "board" node.
function canvasesOfProject(allCanvases, rootId) {
  const out = {};
  const visit = (id) => {
    const c = allCanvases[id];
    if (!c || out[id]) return;
    out[id] = c;
    (c.items || []).forEach(it => {
      if (it.canvasId) visit(it.canvasId);
      (it.children || []).forEach(h => { if (h && h.canvasId) visit(h.canvasId); });
    });
  };
  visit(rootId);
  return out;
}

// The whole split into folders lives in boveda.js, which can be tested against
// a real folder without starting Electron: node scripts/test-boveda.js
const IO = { fs: fs, path: path, log: logToFile };

ipcMain.handle('read-vault', async (event, folderPath) => {
  logToFile(`IPC Call: read-vault at ${folderPath}`);
  activeVaultPath = folderPath;
  const filePath = path.join(folderPath, 'odinote.json');
  try {
    const porCarpetas = Boveda.leeCarpetas(IO, folderPath);
    let split = null;
    try { split = Boveda.leeRepartoAnterior(IO, folderPath); } catch (e) { logToFile(`read-vault: projects/ ilegible (${e.message}), se ignora`); }
    // odinote.json is the safety net, not the only source: if it is cut off
    // (a blackout mid-write), it is ignored and the folders rule, which were
    // fine. Before, that failure brought down the whole read, the app was left
    // with no vault, and when reopened it saved an empty list.
    let legacy = null;
    if (fs.existsSync(filePath)) {
      try { legacy = JSON.parse(fs.readFileSync(filePath, 'utf-8')); }
      catch (e) { logToFile(`read-vault: odinote.json ilegible (${e.message}); se usan las carpetas de los proyectos`); }
    }

    // Whoever brings MORE projects wins. It is not an ordering whim: if a
    // layout was left half-done by a mid-write cut, choosing it would mean
    // silently losing projects, which is the only unacceptable thing here.
    // Among equals the new layout rules, which is the one being written.
    const candidatos = [
      { nombre: 'carpetas por proyecto', datos: porCarpetas },
      { nombre: 'projects/ (reparto anterior)', datos: split },
      { nombre: 'odinote.json', datos: legacy },
    ].filter(c => c.datos && Array.isArray(c.datos.projects) && c.datos.projects.length);

    if (!candidatos.length) {
      logToFile('IPC read-vault: no hay nada que leer todavía.');
      return legacy || null;
    }

    let elegido = candidatos[0];
    for (const c of candidatos) {
      if (c.datos.projects.length > elegido.datos.projects.length) elegido = c;
    }
    logToFile(`IPC read-vault: se usa ${elegido.nombre} (${elegido.datos.projects.length} proyectos)`);
    // The view, language and theme come from odinote.json, which is written
    // whenever something changes. Each project.json carries a copy, but it is
    // only rewritten when ITS project changes: the one from the last one read
    // could be old (opening in another project, or with yesterday's theme).
    if (legacy && elegido.datos !== legacy) {
      Object.keys(legacy).forEach(k => {
        if (k !== 'projects' && k !== 'canvases') elegido.datos[k] = legacy[k];
      });
    }
    // Builds up to 270 did not write to the project folder the canvas of a
    // board that is inside a column, but odinote.json did carry it. If it is
    // still there, it is brought back instead of opening the board empty.
    if (legacy && elegido.datos !== legacy && legacy.canvases) {
      const n = Boveda.rescataLienzos(elegido.datos.canvases, legacy.canvases);
      if (n) logToFile(`read-vault: ${n} tableros de columnas recuperados de odinote.json`);
    }
    // The media cleanup, also if nothing ends up being saved in this session
    // (just looking does not save): with what was read, which is what the app
    // has. If a save happens before it runs, that one is used, which is newer.
    if (!ultimoGuardado || ultimoGuardado.folderPath !== folderPath) ultimoGuardado = { folderPath, data: elegido.datos, carpetas: null };
    programaOrdenaMedios(folderPath);
    return elegido.datos;
  } catch (err) {
    logToFile(`IPC read-vault ERROR: ${err.message}`);
    throw err;
  }
});

// The last thing written to odinote.json (see write-vault).
let ultimoOdinote = null;

// ── Tidying the vault media (Boveda.ordenaMedios) ──
// Once per session, 20 s after reading the vault (or after the first save):
// not right away, so it does not delay opening, and with the data of the LAST
// save, which is what the app has at that moment. It reads and moves files
// synchronously, but only compares the contents of those of the same size: in
// the user's vault (845 files) it takes less than a second.
let ultimoGuardado = null;
let medioOrdenado = null;
function programaOrdenaMedios(folderPath) {
  if (medioOrdenado === folderPath) return;
  medioOrdenado = folderPath;
  setTimeout(() => {
    const u = ultimoGuardado;
    if (!u || u.folderPath !== folderPath || activeVaultPath !== folderPath) { medioOrdenado = null; return; }
    try {
      const t0 = Date.now();
      const h = Boveda.ordenaMedios(IO, folderPath, u.data, u.carpetas);
      logToFile(`ordena-medios: ${h.movidos} mudados a la carpeta de su proyecto, ${h.apartados} apartados a ${Boveda.RETIRADOS} ` +
        `(${(h.bytes / 1048576).toFixed(1)} MB, ${h.repetidos} eran copias) en ${Date.now() - t0} ms`);
      if (h.apartados && appWC()) appWC().send('boveda-ordenada', h);
    } catch (err) {
      logToFile(`ordena-medios falló: ${err.message}`);
    }
  }, 20000);
}
ipcMain.handle('write-vault', async (event, { folderPath, data, carpetas }) => {
  logToFile(`IPC Call: write-vault at ${folderPath}`);
  activeVaultPath = folderPath;
  const filePath = path.join(folderPath, 'odinote.json');
  try {
    // 1. The usual complete file. It is written FIRST and no matter what:
    // it is the backup the read falls back on if the split goes wrong. To a
    // temporary file and then renamed, like project.json: if it is cut
    // halfway, the previous one stays intact.
    // If it is the same as the last one written (and the file is still that
    // one), it is not written again: it is 650 KB in a normal vault, and the
    // save fires often for things that change nothing.
    const texto = JSON.stringify(data, null, 2);
    let igual = false;
    try {
      const st = fs.statSync(filePath);
      igual = !!(ultimoOdinote && ultimoOdinote.ruta === filePath && ultimoOdinote.texto === texto &&
        st.size === ultimoOdinote.size && st.mtimeMs === ultimoOdinote.mtimeMs);
    } catch (e) { igual = false; }
    if (!igual) {
      const tmp = filePath + '.tmp';
      fs.writeFileSync(tmp, texto, 'utf-8');
      fs.renameSync(tmp, filePath);
      try { const st = fs.statSync(filePath); ultimoOdinote = { ruta: filePath, texto, size: st.size, mtimeMs: st.mtimeMs }; } catch (e) { ultimoOdinote = null; }
    }

    // 2. And in addition, one folder per project, with its name.
    try {
      const hecho = Boveda.escribeCarpetas(IO, folderPath, data, carpetas);
      ultimoGuardado = { folderPath, data, carpetas };
      programaOrdenaMedios(folderPath);
      logToFile(`write-vault: ${hecho.escritos.length} carpetas escritas (${(hecho.iguales || []).length} sin cambios), ` +
        `${hecho.renombrados.length} renombradas, ${hecho.retirados.length} retiradas` +
        (hecho.traidos ? `, ${hecho.traidos} archivos traídos de otra carpeta` : ''));
    } catch (splitErr) {
      // The split is an improvement, not a requirement: if it fails, odinote.json
      // is already written and the app keeps working exactly as before.
      logToFile(`write-vault: el reparto por carpetas falló (${splitErr.message}); odinote.json sí se guardó`);
    }

    logToFile(`IPC write-vault: Saved successfully.`);
    return true;
  } catch (err) {
    logToFile(`IPC write-vault ERROR: ${err.message}`);
    throw err;
  }
});

ipcMain.handle('save-media', async (event, { folderPath, fileName, base64Data, carpeta }) => {
  logToFile(`IPC Call: save-media at ${folderPath} with name: ${fileName} (proyecto: ${carpeta || 'sin carpeta'})`);
  // Each project saves its own stuff in its folder. Without a folder —an old
  // version calling, or an unidentified project— it falls back to the usual
  // heap, which keeps working.
  const mediaDir = carpeta ? path.join(folderPath, carpeta, 'media') : path.join(folderPath, 'media');
  try {
    if (!fs.existsSync(mediaDir)) {
      fs.mkdirSync(mediaDir, { recursive: true });
    }

    // Convert base64 to binary buffer and generate content-based hash
    const base64Content = base64Data.split(',')[1] || base64Data;
    const buffer = Buffer.from(base64Content, 'base64');
    
    const crypto = require('crypto');
    const hash = crypto.createHash('sha256').update(base64Content).digest('hex').slice(0, 16);

    const fileExt = path.extname(fileName) || '.png';
    const baseName = path.basename(fileName, fileExt).replace(/[^a-zA-Z0-9._-]/g, '_');
    const finalName = `${baseName}_${hash}${fileExt}`;
    const destPath = path.join(mediaDir, finalName);

    // De-duplication check: if file already exists, reuse it and skip writing
    if (fs.existsSync(destPath)) {
      logToFile(`IPC save-media: ya estaba, se reutiliza: media/${finalName}`);
      return `media/${finalName}`;
    }

    fs.writeFileSync(destPath, buffer);
    logToFile(`IPC save-media: guardado en ${carpeta ? carpeta + '/' : ''}media/${finalName}`);
    // Returned RELATIVE to the project folder, not absolute: that way the whole
    // vault can be moved to another disk, or a project renamed, without having
    // to rewrite a single note.
    return `media/${finalName}`;
  } catch (err) {
    logToFile(`IPC save-media ERROR: ${err.message}`);
    throw err;
  }
});

ipcMain.handle('replace-misspelling', async (event, suggestion) => {
  if (mainWindow) {
    appWC().replaceMisspelling(suggestion);
  }
  return true;
});

ipcMain.handle('add-to-dictionary', async (event, word) => {
  if (appWC() && appWC().session) {
    appWC().session.addWordToSpellCheckerDictionary(word);
  }
  return true;
});

ipcMain.handle('set-spellchecker-languages', async (event, langs) => {
  const { session } = require('electron');
  if (session.defaultSession) {
    try {
      session.defaultSession.setSpellCheckerLanguages(langs);
      logToFile(`Spellchecker languages set to: ${langs.join(', ')}`);
      return true;
    } catch (err) {
      logToFile(`Error setting spellchecker languages: ${err.message}`);
    }
  }
  return false;
});

ipcMain.handle('open-custom-dictionary', async () => {
  logToFile('IPC Call: open-custom-dictionary');
  const dictPath = path.join(app.getPath('userData'), 'Custom Dictionary.txt');
  try {
    if (!fs.existsSync(dictPath)) {
      fs.writeFileSync(dictPath, '', 'utf-8');
    }
    await shell.openPath(dictPath);
    return true;
  } catch (err) {
    logToFile(`IPC open-custom-dictionary ERROR: ${err.message}`);
    return false;
  }
});

const writeDictionaryGrouped = (dictPath, words) => {
  const spanishPattern = /[áéíóúñüÁÉÍÓÚÑÜ]/i;
  const esWords = Array.from(new Set(words.filter(w => spanishPattern.test(w) && !w.startsWith('[') && !w.includes('checksum')))).sort();
  const enWords = Array.from(new Set(words.filter(w => !spanishPattern.test(w) && !w.startsWith('[') && !w.includes('checksum')))).sort();
  
  let newContent = '';
  if (esWords.length > 0) {
    newContent += '[spanish]\n' + esWords.join('\n') + '\n\n';
  }
  if (enWords.length > 0) {
    newContent += '[english]\n' + enWords.join('\n') + '\n\n';
  }
  newContent += 'checksum_v1 = 7535b60698ebf565ca21f40b422470c8\n';
  fs.writeFileSync(dictPath, newContent, 'utf-8');
};

ipcMain.handle('get-custom-dictionary-words', async () => {
  logToFile('IPC Call: get-custom-dictionary-words');
  const dictPath = path.join(app.getPath('userData'), 'Custom Dictionary.txt');
  try {
    if (fs.existsSync(dictPath)) {
      const content = fs.readFileSync(dictPath, 'utf-8');
      const words = content.split('\n')
        .map(line => line.trim())
        .filter(line => line && !line.includes('checksum') && !line.startsWith('['));
      
      // Reorder and structure the physical file
      writeDictionaryGrouped(dictPath, words);
      return words;
    }
  } catch (err) {
    logToFile(`IPC get-custom-dictionary-words ERROR: ${err.message}`);
  }
  return [];
});

ipcMain.handle('remove-word-from-dictionary', async (event, word) => {
  logToFile(`IPC Call: remove-word-from-dictionary for word: ${word}`);
  const dictPath = path.join(app.getPath('userData'), 'Custom Dictionary.txt');
  try {
    if (fs.existsSync(dictPath)) {
      const content = fs.readFileSync(dictPath, 'utf-8');
      const words = content.split('\n')
        .map(line => line.trim())
        .filter(line => line && !line.includes('checksum') && !line.startsWith('[') && line !== word);
      
      writeDictionaryGrouped(dictPath, words);
      return true;
    }
  } catch (err) {
    logToFile(`IPC remove-word-from-dictionary ERROR: ${err.message}`);
  }
  return false;
});

// ── Showing a file in its folder ──
//
// Requested by the "Open the folder" button in the node bar. It checks that
// the file is still there before calling the system: `showItemInFolder` with a
// path that no longer exists does not fail, it simply does nothing, and then
// whoever pressed it does not know whether the application is broken or
// whether they moved the file last month.
//
// A node can have TWO places to look, and both must be tried:
//
//   1. The path the file came from, if it was recorded when adding it. It is
//      the good one: it leads to the person's folder, where the original is.
//   2. The vault copy. When there is a vault, the application takes the file
//      out of the note and writes it to `<vault>/media`, and the node ends up
//      pointing there with a `file:///` or with `media/whatever.png`. That is a
//      real file on disk, so it can be shown too.
//
// With the first one you reach the original; with the second, at least the
// copy. With no vault and no recorded path there is nothing to show: the file
// lives inside the note and does not exist as a file anywhere.
//
// It only opens folders; it does not read the file, copy it, or run it.
// The places where a node's file can be, in order of preference.
// All are tried because a real vault is a mix: what was added today in the
// project folder, and what is months old in the common heap.
function candidatasEnBoveda(src, carpeta) {
  if (!activeVaultPath) return [];
  const fuera = [];
  // The project folder, always first: also for a full path of the old kind
  // ('file:///…/Oddinote/media/x.png'), which points to the common heap even
  // if the file has already moved to its project (ordenaMedios).
  const nombre = typeof src === 'string' ? (src.match(/media\/([^/]+)$/i) || [])[1] : null;
  if (carpeta && nombre) {
    try { fuera.push(path.join(activeVaultPath, carpeta, 'media', decodeURIComponent(nombre))); }
    catch (e) { fuera.push(path.join(activeVaultPath, carpeta, 'media', nombre)); }
  }
  const relativa = Boveda.relativoEnBoveda(src, carpeta);
  if (relativa) fuera.push(path.join(activeVaultPath, relativa));
  // And always, the old heap: 'media/whatever.png'.
  const suelta = Boveda.relativoEnBoveda(src, null);
  if (suelta) fuera.push(path.join(activeVaultPath, suelta));
  return fuera;
}

function rutaDesdeSrc(src) {
  if (typeof src !== 'string' || !src.trim()) return null;
  if (src.startsWith('data:') || src.startsWith('http://') || src.startsWith('https://')) return null;

  let candidato = src;
  if (candidato.startsWith('file:///')) {
    try {
      candidato = decodeURIComponent(candidato.replace(/^file:\/\/\//, ''));
    } catch (e) {
      candidato = candidato.replace(/^file:\/\/\//, '');
    }
    return path.normalize(candidato);
  }
  // Paths relative to the vault: '/vault-media/media/x.png' and 'media/x.png'.
  const relativa = candidato.startsWith('/vault-media/')
    ? candidato.replace('/vault-media/', '')
    : (candidato.startsWith('media/') ? candidato : null);
  if (relativa && activeVaultPath) {
    try {
      return path.join(activeVaultPath, decodeURIComponent(relativa));
    } catch (e) {
      return path.join(activeVaultPath, relativa);
    }
  }
  // A Windows absolute path as is ('D:\\algo\\foto.png').
  if (/^[a-zA-Z]:[\\/]/.test(candidato)) return path.normalize(candidato);
  return null;
}

ipcMain.handle('mostrar-en-carpeta', async (event, datos) => {
  try {
    // Both the bare text of the first version and the current object are accepted.
    const peticion = typeof datos === 'string' ? { ruta: datos } : (datos || {});
    // In order: the copy that lives in the project folder, the one in the old
    // heap, and only at the end the place the file came from.
    //
    // The project folder goes FIRST on purpose. What is in the note is that
    // copy: if the original was moved, edited or deleted, what is seen on the
    // canvas is still the copy, so opening the downloads folder from three
    // months ago does not lead to what is being looked at. And for tidying the
    // vault —which is what this is used for— the place to reach is the
    // vault's.
    const candidatas = candidatasEnBoveda(peticion.src, peticion.carpeta)
      .concat([rutaDesdeSrc(peticion.src), peticion.ruta])
      .filter(r => typeof r === 'string' && r.trim());

    if (!candidatas.length) return { ok: false, motivo: 'sin-ruta' };

    for (const candidata of candidatas) {
      const limpia = path.normalize(candidata);
      if (fs.existsSync(limpia)) {
        logToFile(`mostrar-en-carpeta: ${limpia}`);
        shell.showItemInFolder(limpia);
        return { ok: true, ruta: limpia };
      }
    }
    // In another project's folder (an image copied from one to another), or
    // set aside because nobody used it: the same as the server does when painting it.
    const rel = activeVaultPath && Boveda.relativoEnBoveda(peticion.src, peticion.carpeta);
    const otra = rel && (Boveda.buscaMedio(IO, activeVaultPath, rel) || Boveda.rescataRetirado(IO, activeVaultPath, rel));
    if (otra) {
      logToFile(`mostrar-en-carpeta: ${otra}`);
      shell.showItemInFolder(otra);
      return { ok: true, ruta: otra };
    }
    logToFile(`mostrar-en-carpeta: ninguna existe -> ${candidatas.join(' | ')}`);
    return { ok: false, motivo: 'no-esta' };
  } catch (err) {
    logToFile(`mostrar-en-carpeta failed: ${err.message}`);
    return { ok: false, motivo: 'error' };
  }
});

// ── The folder node ──
// A shortcut to a folder on the computer that shows what is inside:
// how many files and folders, and thumbnails of the last ones touched,
// which peek out of the folder on hover. The thumbnails are made by Windows
// (the same as Explorer's), so they come out the same for a photo, a PDF, a
// video or a folder, without needing to know how to open each type here.
ipcMain.handle('carpeta-elegir', async (event, desde) => {
  // From the application view there is no "page window": the main one is used.
  const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender) || mainWindow, {
    properties: ['openDirectory'],
    defaultPath: typeof desde === 'string' && desde && fs.existsSync(desde) ? desde : undefined,
  });
  return r.canceled || !r.filePaths.length ? null : r.filePaths[0];
});

// What the system puts in every folder and nobody considers "their files".
const OCULTOS_CARPETA = new Set(['desktop.ini', 'thumbs.db', '.ds_store']);
function tipoDeArchivo(nombre, esCarpeta) {
  if (esCarpeta) return 'carpeta';
  const ext = path.extname(nombre).toLowerCase().slice(1);
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'heic', 'avif', 'tif', 'tiff'].includes(ext)) return 'imagen';
  if (ext === 'pdf') return 'pdf';
  if (['mp4', 'mov', 'mkv', 'webm', 'avi'].includes(ext)) return 'video';
  if (['mp3', 'wav', 'ogg', 'flac', 'm4a', 'aac'].includes(ext)) return 'audio';
  if (['doc', 'docx', 'odt', 'rtf', 'txt', 'md'].includes(ext)) return 'texto';
  if (['xls', 'xlsx', 'ods', 'csv'].includes(ext)) return 'hoja';
  if (['ppt', 'pptx', 'odp', 'key'].includes(ext)) return 'presentacion';
  return 'otro';
}
async function miniaturaDe(ruta, tipo) {
  try {
    const img = await nativeImage.createThumbnailFromPath(ruta, { width: 256, height: 256 });
    if (img && !img.isEmpty()) return img.toDataURL();
  } catch (e) { /* no system thumbnail: tried below */ }
  if (tipo === 'imagen') {
    try {
      const img = nativeImage.createFromPath(ruta);
      if (!img.isEmpty()) return img.resize({ width: 256 }).toDataURL();
    } catch (e) {}
  }
  return null;
}

ipcMain.handle('carpeta-leer', async (event, ruta) => {
  try {
    if (typeof ruta !== 'string' || !ruta) return { ok: false, motivo: 'sin-ruta' };
    const st = await fs.promises.stat(ruta).catch(() => null);
    if (!st || !st.isDirectory()) return { ok: false, motivo: 'no-esta' };
    const entradas = (await fs.promises.readdir(ruta, { withFileTypes: true }))
      .filter(e => !e.name.startsWith('.') && !OCULTOS_CARPETA.has(e.name.toLowerCase()));
    const carpetas = entradas.filter(e => e.isDirectory()).length;
    const archivos = entradas.length - carpetas;
    // The samples: what was touched last, which is what one recognizes. At most
    // two hundred entries are looked at: a downloads folder with thousands of
    // files cannot leave the node waiting.
    const conFecha = [];
    for (const e of entradas.slice(0, 200)) {
      const s = await fs.promises.stat(path.join(ruta, e.name)).catch(() => null);
      if (s) conFecha.push({ e, t: s.mtimeMs });
    }
    conFecha.sort((a, b) => b.t - a.t);
    const muestras = [];
    for (const { e } of conFecha.slice(0, 3)) {
      const completa = path.join(ruta, e.name);
      const tipo = tipoDeArchivo(e.name, e.isDirectory());
      muestras.push({ nombre: e.name, tipo, miniatura: await miniaturaDe(completa, tipo) });
    }
    return { ok: true, nombre: path.basename(ruta) || ruta, archivos, carpetas, muestras };
  } catch (err) {
    logToFile(`carpeta-leer failed: ${err.message}`);
    return { ok: false, motivo: 'error' };
  }
});

// "Copy image" of a node: it arrives already as PNG from the page. From here
// the window does not need focus nor to ask for permission, and Windows
// receives it as a real image (it pastes into Paint, Photoshop, WhatsApp…).
ipcMain.handle('imagen:copiar', async (event, bytes) => {
  try {
    const { clipboard } = require('electron');
    const img = nativeImage.createFromBuffer(Buffer.from(bytes));
    if (img.isEmpty()) return { ok: false, motivo: 'vacia' };
    clipboard.writeImage(img);
    return { ok: true };
  } catch (err) {
    logToFile(`imagen:copiar failed: ${err.message}`);
    return { ok: false, motivo: 'error' };
  }
});

ipcMain.handle('carpeta-abrir', async (event, ruta) => {
  if (typeof ruta !== 'string' || !ruta || !fs.existsSync(ruta)) return { ok: false, motivo: 'no-esta' };
  const error = await shell.openPath(ruta);
  return error ? { ok: false, motivo: error } : { ok: true };
});

ipcMain.handle('open-user-data-folder', async () => {
  logToFile('IPC Call: open-user-data-folder');
  try {
    await shell.openPath(app.getPath('userData'));
    return true;
  } catch (err) {
    logToFile(`IPC open-user-data-folder ERROR: ${err.message}`);
    return false;
  }
});

ipcMain.handle('fetch-image-base64', async (event, url) => {
  logToFile(`IPC Call: fetch-image-base64 for ${url}`);
  try {
    const { net } = require('electron');
    const response = await net.fetch(url);
    const buffer = await response.arrayBuffer();
    const contentType = response.headers.get('content-type') || 'image/png';
    const base64 = Buffer.from(buffer).toString('base64');
    return `data:${contentType};base64,${base64}`;
  } catch (err) {
    logToFile(`IPC fetch-image-base64 ERROR: ${err.message}`);
    throw err;
  }
});

ipcMain.handle('download-media-to-vault', async (event, { folderPath, url, fileName, carpeta }) => {
  logToFile(`IPC Call: download-media-to-vault from ${url} to vault ${folderPath} (proyecto: ${carpeta || 'sin carpeta'})`);
  try {
    const path = require('path');
    const fs = require('fs');
    const { net } = require('electron');
    
    // In the project folder, like what is saved with save-media. Before, it
    // always went to the common 'media': "Open the folder" led to Oddinote's
    // and not to the project's. Only a bare folder name: no going up a level
    // or full paths.
    const carpetaValida = typeof carpeta === 'string' && carpeta && !/[\\/]|\.\./.test(carpeta);
    const mediaDir = carpetaValida ? path.join(folderPath, carpeta, 'media') : path.join(folderPath, 'media');
    if (!fs.existsSync(mediaDir)) {
      fs.mkdirSync(mediaDir, { recursive: true });
    }
    
    // Download image using Electron native net API with a browser User-Agent
    const response = await net.fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      }
    });
    if (!response.ok) throw new Error(`HTTP status ${response.status}`);
    const arrayBuffer = await response.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    
    // Generate a unique hash of the content to avoid duplicates
    const crypto = require('crypto');
    const hash = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 16);
    
    // Which extension the local copy is saved with.
    //
    // This was written only for images: anything else ended up with `.png`
    // forced on it. A PDF brought from Drive was saved as `cloud_….png`, the
    // internal server served it as `image/png` and the viewer could not render
    // it: a blank preview, with the broken-image icon. Now, in this order: the
    // extension in the name (whoever asks knows what it is), then the type the
    // server declares, and finally the first bytes of the file itself.
    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    const EXT_POR_TIPO = {
      'application/pdf': '.pdf',
      'image/jpeg': '.jpg', 'image/jpg': '.jpg', 'image/png': '.png',
      'image/gif': '.gif', 'image/webp': '.webp', 'image/svg+xml': '.svg', 'image/bmp': '.bmp',
      'video/mp4': '.mp4', 'video/webm': '.webm', 'video/quicktime': '.mov',
      'audio/mpeg': '.mp3', 'audio/wav': '.wav', 'audio/ogg': '.ogg', 'audio/mp4': '.m4a', 'audio/flac': '.flac',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx',
      'application/vnd.oasis.opendocument.text': '.odt',
      'application/vnd.oasis.opendocument.spreadsheet': '.ods',
      'application/vnd.oasis.opendocument.presentation': '.odp',
      'application/zip': '.zip', 'text/plain': '.txt', 'text/csv': '.csv',
    };
    // The first bytes of the file, which do not lie even if the server does.
    const porLasPrimerasLetras = () => {
      const cabecera = buffer.slice(0, 12);
      const texto = cabecera.toString('latin1');
      if (texto.startsWith('%PDF')) return '.pdf';
      if (texto.startsWith('\x89PNG')) return '.png';
      if (texto.startsWith('GIF8')) return '.gif';
      if (cabecera[0] === 0xFF && cabecera[1] === 0xD8) return '.jpg';
      if (texto.startsWith('ID3') || (cabecera[0] === 0xFF && (cabecera[1] & 0xE0) === 0xE0)) return '.mp3';
      if (texto.slice(4, 8) === 'ftyp') return '.mp4';
      if (texto.startsWith('RIFF')) return '.wav';
      if (texto.startsWith('OggS')) return '.ogg';
      if (texto.startsWith('PK')) return '.zip';   // also docx/xlsx/pptx/odt
      return null;
    };
    let fileExt = path.extname(fileName || '');
    if (!fileExt) {
      const conocido = Object.keys(EXT_POR_TIPO).find(t => contentType.includes(t));
      fileExt = conocido ? EXT_POR_TIPO[conocido] : (porLasPrimerasLetras() || '.dat');
    }

    const baseName = path.basename(fileName, path.extname(fileName)).replace(/[^a-zA-Z0-9._-]/g, '_');
    const finalName = `${baseName}_${hash}${fileExt}`;
    const destPath = path.join(mediaDir, finalName);

    // Is there already a file with the same content? An image uploaded to Drive
    // has its original in the project folder under another name (media_…), and
    // writing this copy duplicated it: that is how a vault ended up with 269 MB
    // repeated. Only those of the same size are compared, which are few.
    const igualEn = (dir) => {
      let entradas;
      try { entradas = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return null; }
      for (const e of entradas) {
        if (!e.isFile() || e.name === finalName) continue;
        const r = path.join(dir, e.name);
        try { if (fs.statSync(r).size === buffer.length && fs.readFileSync(r).equals(buffer)) return e.name; } catch (err) {}
      }
      return null;
    };
    if (!fs.existsSync(destPath)) {
      const gemela = igualEn(mediaDir);
      if (gemela) {
        logToFile(`IPC download-media-to-vault: ya estaba como media/${gemela}`);
        return `media/${gemela}`;
      }
      // And if the twin is in the common heap, it moves to the project (with its
      // name): same file, a single copy, and in the folder where it belongs.
      if (carpetaValida) {
        const enMonton = igualEn(path.join(folderPath, 'media'));
        if (enMonton) {
          try {
            fs.renameSync(path.join(folderPath, 'media', enMonton), path.join(mediaDir, enMonton));
            logToFile(`IPC download-media-to-vault: media/${enMonton} se muda a "${carpeta}"`);
            return `media/${enMonton}`;
          } catch (e) {
            logToFile(`IPC download-media-to-vault: no se pudo mudar ${enMonton} (${e.message})`);
          }
        }
      }
    }
    
    if (!fs.existsSync(destPath)) {
      fs.writeFileSync(destPath, buffer);
      logToFile(`IPC download-media-to-vault: Saved successfully to media/${finalName}`);
    } else {
      logToFile(`IPC download-media-to-vault: Reuse existing: media/${finalName}`);
    }
    return `media/${finalName}`;
  } catch (err) {
    logToFile(`IPC download-media-to-vault ERROR: ${err.message}`);
    throw err;
  }
});

let authServer = null;
let authPort = 61234;
// One-time secret for the sign-in in progress. It is injected into the page
// we serve and required back when the profile is received: that way the only
// one that can hand us a session is the tab we opened ourselves.
let authNonce = null;

// =====================================================
// GOOGLE DRIVE ACCESS THAT DOES NOT EXPIRE EVERY HOUR
//
// Until now the session was opened with Firebase, which returns a one-hour
// Drive permission and NOTHING to renew it with: Firebase renews its own
// session, not Google's permission. That is why after an hour the application
// had to ask you to connect again, over and over.
//
// Here we talk directly to Google, asking for `access_type=offline`. Google
// then returns a REFRESH TOKEN: a slip with which a new permission can be
// requested when the one-hour one expires, without bothering anybody.
//
// That slip is saved ONLY on the user's machine, encrypted with Electron's
// `safeStorage` (which on Windows uses DPAPI, tied to their system account).
// There is no server, no database, and it does not pass through anywhere of
// ours.
//
// About the credentials, because there is a nuance that causes confusion:
//
// Google REQUIRES the "client secret" also in desktop clients, even when PKCE
// is used. Its documentation for installed applications says so, and without
// it the exchange fails with "client_secret is missing".
//
// However, it is hardly a secret: in a downloadable program that value
// travels inside the executable and anyone can extract it with a text editor.
// Google assumes this. What protects the flow is NOT that value but PKCE:
// each attempt is signed with a number made up on the spot that only this
// process knows, so a code stolen along the way is useless to anyone.
//
// Even so they are not written here, but in google-oauth.json, which does NOT
// go into the repository. Two reasons: GitHub's protection blocks the push as
// soon as it recognizes the pattern, and if the credentials ever have to be
// changed, they are changed without rewriting history. The file does go into
// the executable when packaging, so whoever downloads the program notices
// nothing.
//
// Whoever clones the repository to build it will have to create their own:
// it is explained in google-oauth.example.json and in the README.
// =====================================================
function leeCredenciales() {
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'google-oauth.json'), 'utf-8'));
    if (cfg && cfg.client_id && cfg.client_secret) return cfg;
    logToFile('google-oauth.json existe pero le faltan client_id o client_secret.');
  } catch (e) {
    logToFile('Sin google-oauth.json: la conexión con Google Drive queda desactivada.');
  }
  return null;
}

const CREDENCIALES = leeCredenciales();
const GOOGLE_CLIENT_ID = CREDENCIALES ? CREDENCIALES.client_id : null;
const GOOGLE_CLIENT_SECRET = CREDENCIALES ? CREDENCIALES.client_secret : null;
const GOOGLE_SCOPES = [
  // `openid` does not ask for a single permission more than are already asked:
  // what it does is make Google return, besides the Drive permission, a signed
  // ID CARD (id_token) that proves whose session this is.
  //
  // It is needed for instant mode. The server rules have to be able to check
  // that whoever writes to a project is someone invited to it, and for that
  // they need an email that cannot be forged from the program. The web version
  // already had it by signing in with Firebase; the desktop one, with its own
  // flow, identified itself only to Drive and to nobody else.
  'openid',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
].join(' ');

let pkceVerifier = null;   // the one-time value of the attempt in progress
let pkceState = null;      // to recognize that the response belongs to our attempt

function base64url(buf) {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function nuevoPkce() {
  const crypto = require('crypto');
  pkceVerifier = base64url(crypto.randomBytes(48));
  pkceState = base64url(crypto.randomBytes(18));
  const challenge = base64url(crypto.createHash('sha256').update(pkceVerifier).digest());
  return { challenge, state: pkceState };
}

// With `pedirPermisos` Google shows the permissions screen again; without
// it, only the account chooser. That screen came up ALWAYS and it bothered
// users ("if I already gave permissions once, do not ask every time"). Now it
// is only requested when it is really needed: the first time an account signs
// in on this machine (see the code exchange, below).
let pedirPermisosEnCurso = false;
function urlDeAutorizacion(pedirPermisos) {
  const { challenge, state } = nuevoPkce();
  pedirPermisosEnCurso = !!pedirPermisos;
  const params = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    redirect_uri: `http://127.0.0.1:${authPort}/oauth`,
    response_type: 'code',
    scope: GOOGLE_SCOPES,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
    // Without this Google gives no refresh token, which is exactly what we are after.
    access_type: 'offline',
    // Google only gives the refresh token the first time the permissions are
    // accepted, unless it is forced with 'consent'. Hence: choose the account
    // and, if the token does not arrive and we do not have one saved for that
    // account, repeat once with 'consent'.
    prompt: pedirPermisos ? 'consent' : 'select_account',
  });
  return 'https://accounts.google.com/o/oauth2/v2/auth?' + params.toString();
}

// Talks to Google to swap one slip for another. It works both for the first
// exchange (code → tokens) and for renewals (refresh → new permission).
function pideTokens(cuerpo) {
  return new Promise((resolve, reject) => {
    const https = require('https');
    const datos = new URLSearchParams(cuerpo).toString();
    const req = https.request({
      hostname: 'oauth2.googleapis.com',
      path: '/token',
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(datos),
      },
    }, (res) => {
      let out = '';
      res.on('data', c => { out += c; });
      res.on('end', () => {
        try {
          const json = JSON.parse(out);
          if (res.statusCode >= 400) return reject(new Error(json.error_description || json.error || `HTTP ${res.statusCode}`));
          resolve(json);
        } catch (e) { reject(new Error('Respuesta ilegible de Google')); }
      });
    });
    req.on('error', reject);
    req.write(datos);
    req.end();
  });
}

// ── Saving the refresh token on this machine, encrypted ──
function rutaRefresco() {
  return path.join(app.getPath('userData'), 'google-refresh.bin');
}

function guardaRefresco(token) {
  try {
    const { safeStorage } = require('electron');
    if (!token) return false;
    if (safeStorage.isEncryptionAvailable()) {
      fs.writeFileSync(rutaRefresco(), safeStorage.encryptString(token));
      logToFile('Token de refresco guardado (cifrado).');
      return true;
    }
    // Without encryption available it is NOT saved in plain text: we prefer that
    // it asks for the session again rather than leave the key written in a
    // readable file.
    logToFile('safeStorage no disponible: no se guarda el token de refresco.');
    return false;
  } catch (e) {
    logToFile(`Error guardando el token de refresco: ${e.message}`);
    return false;
  }
}

function leeRefresco() {
  try {
    const { safeStorage } = require('electron');
    const ruta = rutaRefresco();
    if (!fs.existsSync(ruta) || !safeStorage.isEncryptionAvailable()) return null;
    return safeStorage.decryptString(fs.readFileSync(ruta)) || null;
  } catch (e) {
    logToFile(`Error leyendo el token de refresco: ${e.message}`);
    return null;
  }
}

function borraRefresco() {
  try { fs.unlinkSync(rutaRefresco()); } catch (e) {}
}

// ── The key of each account that already gave permission on this machine ──
// Signing out removes the active key, but that account's stays here
// (encrypted the same way): that way, when signing in with it again, Google
// does not have to show the permissions again. A separate file so as not to
// touch the active key's, which is the one the rest of the program reads.
function rutaLlaves() {
  return path.join(app.getPath('userData'), 'google-cuentas.bin');
}
function leeLlaves() {
  try {
    const { safeStorage } = require('electron');
    if (!fs.existsSync(rutaLlaves()) || !safeStorage.isEncryptionAvailable()) return {};
    return JSON.parse(safeStorage.decryptString(fs.readFileSync(rutaLlaves()))) || {};
  } catch (e) { return {}; }
}
function guardaLlaves(llaves) {
  try {
    const { safeStorage } = require('electron');
    if (!safeStorage.isEncryptionAvailable()) return;
    fs.writeFileSync(rutaLlaves(), safeStorage.encryptString(JSON.stringify(llaves)));
  } catch (e) { logToFile(`No se pudieron guardar las llaves de las cuentas: ${e.message}`); }
}
function apuntaLlave(correo, token) {
  if (!correo || !token) return;
  const llaves = leeLlaves();
  llaves[String(correo).toLowerCase()] = token;
  guardaLlaves(llaves);
}
function olvidaLlave(token) {
  if (!token) return;
  const llaves = leeLlaves();
  let cambio = false;
  Object.keys(llaves).forEach(k => { if (llaves[k] === token) { delete llaves[k]; cambio = true; } });
  if (cambio) guardaLlaves(llaves);
}

// The person's data, to show their name and photo in the application.
// A network failure put in human terms. EACCES/EPERM when connecting is not a
// lack of internet: it is the firewall or antivirus denying THIS program the
// connection (it happened with Bitdefender, which blocked the installed copy
// after flagging a silent uninstall as suspicious). Without this, the screen
// said «connect EACCES 74.125.21.95:443» and nobody knew what to do.
function explicaFalloRed(err) {
  const codigo = (err && err.code) || '';
  const tecnico = err && err.message ? ` (${err.message})` : '';
  if (codigo === 'EACCES' || codigo === 'EPERM') {
    return 'Windows o tu antivirus no deja a Oddinote conectarse a internet. Permite Odinote.exe en el cortafuegos o en el antivirus y vuelve a intentarlo.' + tecnico;
  }
  if (codigo === 'ENOTFOUND' || codigo === 'EAI_AGAIN') {
    return 'No hay conexión a internet: no se encuentra Google. Comprueba la conexión y vuelve a intentarlo.' + tecnico;
  }
  if (codigo === 'ECONNRESET' || codigo === 'ETIMEDOUT' || codigo === 'ECONNREFUSED') {
    return 'La conexión con Google se cortó. Comprueba internet y vuelve a intentarlo.' + tecnico;
  }
  return (err && err.message) || 'Error desconocido';
}

function pidePerfil(accessToken) {
  return new Promise((resolve) => {
    const https = require('https');
    https.get({
      hostname: 'www.googleapis.com',
      path: '/oauth2/v3/userinfo',
      headers: { Authorization: 'Bearer ' + accessToken },
    }, (res) => {
      let out = '';
      res.on('data', c => { out += c; });
      res.on('end', () => {
        try { resolve(JSON.parse(out)); } catch (e) { resolve({}); }
      });
    }).on('error', () => resolve({}));
  });
}

function startAuthServer() {
  if (authServer) return;
  const http = require('http');
  const fs = require('fs');
  const path = require('path');

  authServer = http.createServer((req, res) => {
    // This server listens on 127.0.0.1 while the login lasts. Before, it
    // answered with `Access-Control-Allow-Origin: *`, so ANY web page open in
    // the browser could send it a fake profile —with an attacker's Drive
    // token— and the app would have synced the user's projects against the
    // wrong account. Now we only accept requests from our own origin and with
    // the right nonce.
    const origin = req.headers.origin;
    const allowedOrigins = [`http://localhost:${authPort}`, `http://127.0.0.1:${authPort}`];
    if (origin && !allowedOrigins.includes(origin)) {
      logToFile(`Auth server: origen rechazado (${origin})`);
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }

    if (req.method === 'POST' && req.url === '/auth-success') {
      let body = '';
      req.on('data', chunk => {
        body += chunk.toString();
        // A huge body can only be garbage: we cut it off to be safe.
        if (body.length > 64 * 1024) { req.destroy(); }
      });
      req.on('end', () => {
        try {
          const payload = JSON.parse(body);
          if (!authNonce || payload.nonce !== authNonce) {
            logToFile('Auth server: nonce inválido, perfil descartado');
            res.writeHead(401);
            res.end('Unauthorized');
            return;
          }
          authNonce = null; // one-time use
          const profile = {
            name: payload.name,
            email: payload.email,
            picture: payload.picture,
            accessToken: payload.accessToken,
          };
          logToFile('Received auth-success via POST (cuenta conectada)');
          if (mainWindow) {
            appWC().send('google-signin-completed', profile);
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true }));

          setTimeout(() => {
            if (authServer) {
              authServer.close();
              authServer = null;
            }
          }, 1000);
        } catch (err) {
          logToFile(`Error parsing auth POST body: ${err.message}`);
          res.writeHead(400);
          res.end('Bad Request');
        }
      });
    } else if (req.url.startsWith('/oauth')) {
      // Google sends the user back here after accepting. The one-time code
      // arrives, which is exchanged for the permission and —the important
      // part— for the refresh token. All of this happens on this machine; the
      // browser only brings the code and is shown a "you can close this now" page.
      const url = new URL(req.url, `http://127.0.0.1:${authPort}`);
      const code = url.searchParams.get('code');
      const estado = url.searchParams.get('state');
      const errorGoogle = url.searchParams.get('error');

      const cierra = (titulo, texto, ok) => {
        res.writeHead(ok ? 200 : 400, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html><meta charset="utf-8"><title>${titulo}</title>` +
          `<body style="font-family:system-ui;background:#14121F;color:#EDEAF6;display:grid;place-items:center;height:100vh;margin:0">` +
          `<div style="text-align:center;max-width:420px;padding:24px">` +
          `<div style="font-size:44px;margin-bottom:10px">${ok ? '✓' : '✕'}</div>` +
          `<h1 style="font-size:19px;margin:0 0 8px">${titulo}</h1>` +
          `<p style="opacity:.7;font-size:14px;margin:0">${texto}</p></div></body>`);
      };

      if (errorGoogle) {
        logToFile(`OAuth: Google devolvió error "${errorGoogle}"`);
        cierra('No se pudo conectar', 'Vuelve a Oddinote e inténtalo otra vez.', false);
        if (mainWindow) appWC().send('google-signin-failed', { error: errorGoogle });
        return;
      }
      if (!code || !estado || estado !== pkceState || !pkceVerifier) {
        // The response is not from the attempt we opened: it is discarded.
        logToFile('OAuth: respuesta descartada (estado o verificador que no cuadran)');
        cierra('Petición no válida', 'Vuelve a Oddinote y empieza la conexión de nuevo.', false);
        return;
      }

      const verificador = pkceVerifier;
      pkceVerifier = null; pkceState = null;   // one-time use

      pideTokens({
        client_id: GOOGLE_CLIENT_ID,
        client_secret: GOOGLE_CLIENT_SECRET,
        code,
        code_verifier: verificador,
        grant_type: 'authorization_code',
        redirect_uri: `http://127.0.0.1:${authPort}/oauth`,
      }).then(async (tok) => {
        const perfil = await pidePerfil(tok.access_token);
        // Without a refresh token (the account had already given permission
        // before): the one we saved for it is used. If there is none, it is
        // repeated ONCE asking for the permissions, which is the only thing that
        // makes Google give it again.
        let refresco = tok.refresh_token || null;
        if (!refresco) refresco = leeLlaves()[String(perfil.email || '').toLowerCase()] || null;
        if (!refresco && !pedirPermisosEnCurso) {
          logToFile('OAuth: la cuenta no trae token de refresco ni lo teníamos; se piden los permisos.');
          cierra('Un paso más', 'Google te pedirá una vez los permisos de Oddinote en esta pestaña nueva.', true);
          shell.openExternal(urlDeAutorizacion(true));
          return;
        }
        const guardado = guardaRefresco(refresco);
        if (guardado) apuntaLlave(perfil.email, refresco);
        logToFile(`OAuth: sesión iniciada (refresco ${guardado ? 'guardado' : 'NO guardado'})`);
        if (mainWindow) {
          appWC().send('google-signin-completed', {
            name: perfil.name || 'Google User',
            email: perfil.email || '',
            picture: perfil.picture || '',
            accessToken: tok.access_token,
            // The signed ID card, so the desktop can identify itself to Firebase
            // too (see `openid` above). If Google does not send it, no harm:
            // everything else keeps working the same and only instant mode is
            // left out.
            idToken: tok.id_token || null,
            // With this the application knows whether it can renew by itself or
            // will have to ask for the session again when it expires.
            puedeRenovar: guardado,
          });
        }
        cierra('Ya está', 'Puedes cerrar esta pestaña y volver a Oddinote.', true);
        setTimeout(() => { if (authServer) { authServer.close(); authServer = null; } }, 1500);
      }).catch((err) => {
        logToFile(`OAuth: fallo al canjear el código — ${err.code || ''} ${err.message}`);
        const explicado = explicaFalloRed(err);
        cierra('No se pudo completar', explicado, false);
        if (mainWindow) appWC().send('google-signin-failed', { error: explicado });
      });
    } else if (req.url.startsWith('/local-login.html') || req.url === '/' || req.url.startsWith('/?code=')) {
      const filePath = path.join(__dirname, 'local-login.html');
      fs.readFile(filePath, 'utf-8', (err, content) => {
        if (err) {
          res.writeHead(500);
          res.end('Error loading local-login.html');
        } else {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(content.replace('__ODINOTE_AUTH_NONCE__', authNonce || ''));
        }
      });
    } else {
      res.writeHead(404);
      res.end('Not Found');
    }
  });

  authServer.listen(authPort, '127.0.0.1', () => {
    logToFile(`Auth local server listening on http://127.0.0.1:${authPort}`);
  });

  authServer.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      authPort++;
      authServer.close();
      authServer = null;
      startAuthServer();
    } else {
      logToFile(`Auth server error: ${err.message}`);
    }
  });
}

// Saves the theme so the next startup paints the window background to match
// (avoids a light↔dark flash before the HTML loads).
ipcMain.handle('set-window-theme', async (event, theme) => {
  try {
    const configPath = path.join(app.getPath('userData'), 'window-theme.txt');
    fs.writeFileSync(configPath, theme === 'dark' ? 'dark' : 'light', 'utf-8');
  } catch (e) {}
  // The title bar is ours: it changes theme along with the application.
  try {
    const fondo = theme === 'dark' ? '#232123' : '#F4F3EF';
    if (mainWindow) { mainWindow.setBackgroundColor(fondo); mainWindow.webContents.send('barra:tema', theme === 'dark' ? 'dark' : 'light'); }
  } catch (e) {}
  return { ok: true };
});

// The names of the title bar buttons, in the application's language: the bar
// is another page and does not know what language the app is in. They are
// saved to also hand them over when the bar loads later.
let textosBarra = null;
ipcMain.on('barra:textos', (event, textos) => {
  if (!textos || typeof textos !== 'object') return;
  textosBarra = textos;
  try { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('barra:textos', textos); } catch (e) {}
});
ipcMain.handle('barra:pide-textos', () => textosBarra);

// ── The window: title bar buttons and "always on top" ──
// After pressing a bar button, the keyboard goes back to the application:
// otherwise Ctrl+Z or Del would go to the bar until clicking the canvas again.
const devuelveFoco = () => { try { if (vistaApp) vistaApp.webContents.focus(); } catch (e) {} };
ipcMain.on('ventana:minimiza', () => { if (mainWindow) mainWindow.minimize(); });
ipcMain.on('ventana:maximiza', () => {
  if (!mainWindow) return;
  if (mainWindow.isMaximized()) mainWindow.unmaximize(); else mainWindow.maximize();
  devuelveFoco();
});
ipcMain.on('ventana:cierra', () => { if (mainWindow) mainWindow.close(); });
ipcMain.handle('ventana:estado', () => estadoVentana());

// Pin: always on top of the other windows and with no bar or borders, and it
// is allowed to get small (to keep it as a reference in a corner, like
// PureRef). When released, the usual minimum size returns.
ipcMain.handle('ventana:fija', (event, si) => {
  if (!mainWindow) return {};
  ventanaFijada = !!si;
  mainWindow.setAlwaysOnTop(ventanaFijada, 'floating');
  // Pinned there is no title bar: on Mac, the traffic lights go too (otherwise
  // they would be left floating over the application).
  if (ES_MAC && mainWindow.setWindowButtonVisibility) mainWindow.setWindowButtonVisibility(!ventanaFijada);
  if (ventanaFijada) {
    mainWindow.setMinimumSize(360, 240);
  } else {
    // When released it is fully visible again: transparency belongs to the
    // pinned window (see ventana:opacidad).
    mainWindow.setOpacity(1);
    mainWindow.setMinimumSize(1024, 700);
    const [w, h] = mainWindow.getSize();
    if (!mainWindow.isMaximized() && (w < 1024 || h < 700)) mainWindow.setSize(Math.max(w, 1024), Math.max(h, 700));
  }
  colocaVistas();
  mandaEstadoVentana();
  logToFile('ventana: ' + (ventanaFijada ? 'fijada encima, sin bordes' : 'normal'));
  return estadoVentana();
});

// The pinned window's transparency, to put Oddinote on top of something
// else and keep seeing what is underneath, like in PureRef. Only with the
// window pinned, and never below 10%: an invisible window on top of
// everything could not be found.
ipcMain.handle('ventana:opacidad', (event, valor) => {
  if (!mainWindow) return 1;
  const v = Math.max(0.1, Math.min(1, Number(valor) || 1));
  mainWindow.setOpacity(ventanaFijada ? v : 1);
  return mainWindow.getOpacity();
});

// ── The application scale (Settings → Interface size) ──
// For whoever has a 4K screen and sees tiny buttons, or a 720 one and wants
// more to fit. It is Chromium's page zoom and not a change of sizes in the
// CSS: that way everything grows equally and the canvas math (where the
// mouse lands, the canvas zoom) keeps adding up by itself. It is also applied
// to the title bar, which is another page, and the view moves down with it.
// It is saved in config.json: localStorage will not do, because the scale is
// needed before the page loads (otherwise a jump would be seen at startup).
let escalaApp = 1;
const ESCALA_MIN = 0.5, ESCALA_MAX = 2;
function leeEscalaGuardada() {
  try {
    const c = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
    const f = Number(c.escala);
    return f >= ESCALA_MIN && f <= ESCALA_MAX ? f : 1;
  } catch (e) { return 1; }
}
function aplicaEscala() {
  try { if (vistaApp && !vistaApp.webContents.isDestroyed()) vistaApp.webContents.setZoomFactor(escalaApp); } catch (e) {}
  try { if (mainWindow && !mainWindow.webContents.isDestroyed()) mainWindow.webContents.setZoomFactor(escalaApp); } catch (e) {}
  colocaVistas();
}
ipcMain.handle('ventana:escala', (event, valor, guardar) => {
  const f = Math.round(Math.max(ESCALA_MIN, Math.min(ESCALA_MAX, Number(valor) || 1)) * 100) / 100;
  escalaApp = f;
  aplicaEscala();
  if (guardar) {
    try {
      let config = {};
      if (fs.existsSync(configPath)) { try { config = JSON.parse(fs.readFileSync(configPath, 'utf-8')); } catch (e) {} }
      config.escala = f;
      fs.writeFileSync(configPath, JSON.stringify(config, null, 2), 'utf-8');
      logToFile('escala de la aplicación: ' + Math.round(f * 100) + ' %');
    } catch (err) {
      logToFile('escala: no se pudo guardar: ' + err.message);
    }
  }
  return escalaApp;
});
ipcMain.handle('ventana:escala-lee', () => escalaApp);

// Moving the pinned window: without a title bar there is nothing to grab it
// by, so the application signals when an empty area of its top bar is pressed
// and here the pointer is followed until it is released. (Windows' drag
// regions, -webkit-app-region, do not work inside the view.)
let arrastreVentana = null;
function paraArrastre() {
  if (arrastreVentana) { clearInterval(arrastreVentana.reloj); arrastreVentana = null; }
}
ipcMain.on('ventana:arrastra', (event, que) => {
  if (!mainWindow) return;
  paraArrastre();
  if (que !== 'inicio') return;
  const c = screen.getCursorScreenPoint();
  const [x, y] = mainWindow.getPosition();
  const inicio = Date.now();
  arrastreVentana = {
    reloj: setInterval(() => {
      // In case the "release" never arrives, it does not stay stuck.
      if (!mainWindow || Date.now() - inicio > 120000) { paraArrastre(); return; }
      const p = screen.getCursorScreenPoint();
      mainWindow.setPosition(x + p.x - c.x, y + p.y - c.y);
    }, 10),
  };
});

ipcMain.handle('start-google-login', async () => {
  logToFile('IPC Call: start-google-login');
  // Without credentials nothing is opened: better to say it in plain words than
  // send the user to a Google page that will fail without explanation.
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) {
    return {
      ok: false,
      error: 'sin-credenciales',
      mensaje: 'Esta compilación no trae credenciales de Google (falta App/google-oauth.json), ' +
        'así que no puede conectarse a Drive. Si has compilado tú el programa, crea ese archivo ' +
        'siguiendo google-oauth.example.json.',
    };
  }
  authNonce = require('crypto').randomBytes(24).toString('hex');
  startAuthServer();
  // It goes straight to Google instead of through the Firebase page: that
  // detour was exactly what prevented getting the refresh token.
  shell.openExternal(urlDeAutorizacion(false));
  return { ok: true };
});

// Renew the Drive permission without bothering the user. The application
// calls here when Drive answers 401, and keeps working with the new permission.
ipcMain.handle('google-refresh-access', async () => {
  const refresco = leeRefresco();
  if (!refresco) return { ok: false, reason: 'sin-refresco' };
  try {
    const tok = await pideTokens({
      client_id: GOOGLE_CLIENT_ID,
      client_secret: GOOGLE_CLIENT_SECRET,
      refresh_token: refresco,
      grant_type: 'refresh_token',
    });
    logToFile('OAuth: permiso de Drive renovado en silencio.');
    // The signed ID card is returned too, not just the Drive permission.
    // Google includes it in the refresh because `openid` is among the
    // permissions, and it is the only thing with which the application can
    // identify itself to Firebase again at startup without asking anyone.
    return { ok: true, accessToken: tok.access_token, idToken: tok.id_token || null, expiresIn: tok.expires_in || 3600 };
  } catch (err) {
    logToFile(`OAuth: no se pudo renovar — ${err.message}`);
    // If Google says the slip is no longer valid (revoked, password changed, or
    // expired because the app is in test mode), it is discarded and a session
    // will be requested.
    if (/invalid_grant|expired|revoked/i.test(err.message)) { olvidaLlave(refresco); borraRefresco(); }
    return { ok: false, reason: err.message };
  }
});

// Is there a saved permission to renew with? The application asks this at
// startup, to know whether it can reconnect by itself.
ipcMain.handle('google-has-refresh', async () => ({ ok: !!leeRefresco() }));

// Recover the whole session (profile included) with the key saved on
// disk. The page's profile lives in its localStorage, which is tied to the
// port: if Oddinote started on another port (38471 taken by another open
// copy or by the test version), the page did not find the profile and it
// looked like the session had been closed, although the key was still
// here. Reported: «every time I open the application it signs me out of my
// account».
ipcMain.handle('google-recupera-sesion', async () => {
  const refresco = leeRefresco();
  if (!refresco || !GOOGLE_CLIENT_ID) return { ok: false, reason: 'sin-refresco' };
  try {
    const tok = await pideTokens({
      client_id: GOOGLE_CLIENT_ID,
      client_secret: GOOGLE_CLIENT_SECRET,
      refresh_token: refresco,
      grant_type: 'refresh_token',
    });
    const perfil = await pidePerfil(tok.access_token);
    if (!perfil || !perfil.email) return { ok: false, reason: 'sin-perfil' };
    logToFile('OAuth: sesión recuperada con la llave guardada.');
    return {
      ok: true,
      name: perfil.name || 'Google User', email: perfil.email, picture: perfil.picture || '',
      accessToken: tok.access_token, idToken: tok.id_token || null, puedeRenovar: true,
    };
  } catch (err) {
    logToFile(`OAuth: no se pudo recuperar la sesión — ${err.message}`);
    if (/invalid_grant|expired|revoked/i.test(err.message)) { olvidaLlave(refresco); borraRefresco(); }
    return { ok: false, reason: err.message };
  }
});

// ── Canvas photo ──
//
// The real window is captured and cropped to the piece the canvas occupies,
// instead of redrawing the content in a <canvas>. Redrawing forces dragging
// in a library that reinterprets the CSS on its own, and what comes out is
// never exactly what was on screen: shadows, typefaces and gradients come
// out approximate. Here what is saved is literally what was being seen,
// which is what is asked for when a capture is requested.
ipcMain.handle('capturar-lienzo', async (evt, recorte) => {
  try {
    if (!mainWindow) return { ok: false, motivo: 'sin-ventana' };

    // The numbers come from the browser in CSS pixels and capturePage wants
    // integers; half a pixel too much and Electron returns an empty image.
    const rect = {
      x: Math.max(0, Math.round(recorte.x)),
      y: Math.max(0, Math.round(recorte.y)),
      width: Math.max(1, Math.round(recorte.width)),
      height: Math.max(1, Math.round(recorte.height)),
    };

    const imagen = await appWC().capturePage(rect);
    if (imagen.isEmpty()) return { ok: false, motivo: 'vacia' };

    const sugerido = 'odinote-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.png';
    const destino = await dialog.showSaveDialog(mainWindow, {
      // The texts come from the renderer, in the application's language.
      title: (recorte && recorte.titulo) || 'Guardar la captura',
      defaultPath: path.join(app.getPath('pictures'), sugerido),
      filters: [{ name: (recorte && recorte.tipo) || 'Imagen PNG', extensions: ['png'] }],
    });
    if (destino.canceled || !destino.filePath) return { ok: false, motivo: 'cancelado' };

    fs.writeFileSync(destino.filePath, imagen.toPNG());
    logToFile('Captura del lienzo guardada en ' + destino.filePath);
    return { ok: true, ruta: destino.filePath };
  } catch (err) {
    logToFile('No se pudo capturar el lienzo: ' + err.message);
    return { ok: false, motivo: err.message };
  }
});

// Sign out: the slip on this machine is deleted.
ipcMain.handle('google-sign-out', async () => { borraRefresco(); return { ok: true }; });

// Downloads the installer (.exe) of the latest release and launches it, to
// update without the user having to go to GitHub. Returns { ok } or { ok:false, error }.
ipcMain.handle('download-and-run-update', async (event, { url, fileName }) => {
  logToFile(`IPC Call: download-and-run-update ${url}`);
  try {
    const path = require('path');
    const fs = require('fs');
    const os = require('os');
    const { net } = require('electron');

    const safeName = (fileName || 'Odinote-Setup.exe').replace(/[^a-zA-Z0-9._-]/g, '_');
    const destPath = path.join(os.tmpdir(), safeName);

    const response = await net.fetch(url, { redirect: 'follow' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    // Streaming download so progress can be reported
    const total = Number(response.headers.get('content-length')) || 0;
    const reader = response.body.getReader();
    const chunks = [];
    let received = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      received += value.length;
      if (total && mainWindow) {
        appWC().send('update-download-progress', Math.round((received / total) * 100));
      }
    }
    fs.writeFileSync(destPath, Buffer.concat(chunks.map(c => Buffer.from(c))));
    logToFile(`Update installer saved to ${destPath}, launching...`);

    // Launch the installer and close the app so it can replace the files
    const opened = await shell.openPath(destPath);
    if (opened) throw new Error(opened); // openPath returns an error string if it fails
    setTimeout(() => app.quit(), 1200);
    return { ok: true };
  } catch (err) {
    logToFile(`download-and-run-update ERROR: ${err.message}`);
    return { ok: false, error: err.message };
  }
});


// ── Updating itself (1.2.2) ──
//
// Requested by users: that Oddinote update without going to GitHub. Since
// 1.2.2 Windows is distributed with an installer (Oddinote-Setup-….exe, NSIS
// from electron-builder, per user and without asking for administrator). The
// application checks GitHub (app.jsx, with src/actualizacion-logica.js), and
// here:
//   · actualiza:descarga downloads the installer to userData/actualizaciones
//     and checks its sha256 fingerprint against the one GitHub publishes: if
//     it does not match, it is discarded. Nothing that is not exactly what was
//     published is ever run.
//   · actualiza:instala launches it silently (/S) right away with
//     --force-run, which reopens Oddinote when done, or leaves it for when the
//     application is closed (will-quit, below). If this copy was not installed
//     with the installer (the old zip), the normal installer is opened: that
//     is how the switch to the new system happens in one go.
// The notes are not touched: they live in userData, outside the program folder.
let actualizacionPendiente = null;
const esInstalada = () => fs.existsSync(path.join(path.dirname(process.execPath), 'Uninstall Odinote.exe'));
// The pre-release and loose code do not update: they are for testing.
const esDePrueba = () => !app.isPackaged || /-pre/i.test(path.basename(process.execPath));

ipcMain.handle('actualiza:info', async () => ({ instalada: esInstalada(), prueba: esDePrueba(), so: process.platform }));

ipcMain.handle('actualiza:descarga', async (event, { url, nombre, sha256 }) => {
  try {
    if (!String(url).startsWith('https://github.com/Neuroxcx1/Odinote/releases/download/')) {
      throw new Error('dirección que no es de las publicaciones de Oddinote');
    }
    const { net } = require('electron');
    const crypto = require('crypto');
    const carpeta = path.join(app.getPath('userData'), 'actualizaciones');
    fs.mkdirSync(carpeta, { recursive: true });
    // What is left from earlier times is surplus: each installer weighs over a hundred megabytes.
    for (const f of fs.readdirSync(carpeta)) { try { fs.unlinkSync(path.join(carpeta, f)); } catch (e) {} }
    const destino = path.join(carpeta, String(nombre || 'Oddinote-Setup.exe').replace(/[^a-zA-Z0-9._-]/g, '_'));
    const resp = await net.fetch(url, { redirect: 'follow' });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const total = Number(resp.headers.get('content-length')) || 0;
    const huella = crypto.createHash('sha256');
    const salida = fs.createWriteStream(destino);
    const lector = resp.body.getReader();
    let recibido = 0, ultimo = -1;
    for (;;) {
      const { done, value } = await lector.read();
      if (done) break;
      const b = Buffer.from(value);
      huella.update(b);
      if (!salida.write(b)) await new Promise(r => salida.once('drain', r));
      recibido += b.length;
      const pct = total ? Math.round(recibido / total * 100) : 0;
      if (pct !== ultimo && mainWindow) { ultimo = pct; try { appWC().send('actualiza:progreso', pct); } catch (e) {} }
    }
    await new Promise((r, m) => salida.end(err => err ? m(err) : r()));
    const hecha = huella.digest('hex');
    if (sha256 && hecha !== String(sha256).toLowerCase()) {
      try { fs.unlinkSync(destino); } catch (e) {}
      throw new Error('la descarga no coincide con lo publicado (huella distinta)');
    }
    logToFile(`Actualización descargada: ${destino} (${recibido} bytes, huella ${sha256 ? 'comprobada' : 'sin comprobar'})`);
    return { ok: true, ruta: destino };
  } catch (err) {
    logToFile(`actualiza:descarga ERROR: ${err.message}`);
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('actualiza:instala', async (event, { ruta, ahora }) => {
  try {
    const carpeta = path.join(app.getPath('userData'), 'actualizaciones');
    if (!ruta || path.dirname(path.resolve(ruta)) !== path.resolve(carpeta) || !fs.existsSync(ruta)) throw new Error('instalador no encontrado');
    const { spawn } = require('child_process');
    if (!esInstalada()) {
      // The old zip: the normal installer, which is visible, and this copy is closed.
      logToFile('Actualización: esta copia no viene del instalador; se abre el instalador normal.');
      spawn(ruta, [], { detached: true, stdio: 'ignore' }).unref();
      setTimeout(() => app.quit(), 800);
      return { ok: true };
    }
    if (ahora) {
      logToFile('Actualización: se instala ya y se vuelve a abrir.');
      spawn(ruta, ['/S', '--updated', '--force-run'], { detached: true, stdio: 'ignore' }).unref();
      setTimeout(() => app.quit(), 500);
      return { ok: true };
    }
    actualizacionPendiente = ruta;
    logToFile('Actualización: lista; se instalará al cerrar Oddinote.');
    return { ok: true, alCerrar: true };
  } catch (err) {
    logToFile(`actualiza:instala ERROR: ${err.message}`);
    return { ok: false, error: err.message };
  }
});

// ── The data of a YouTube, Spotify, SoundCloud or CodePen link ──
// Title, author and cover (oEmbed) for the link node's card
// (src/EnlaceServicio.jsx). From here because several of those services do
// not let a page request them (CORS). Only for those four: it is not a
// passage to request any address from the program.
const PROVEEDORES_OEMBED = ['https://www.youtube.com/oembed?', 'https://open.spotify.com/oembed?', 'https://soundcloud.com/oembed?', 'https://codepen.io/api/oembed?'];
ipcMain.handle('enlace:oembed', async (event, url) => {
  try {
    if (!PROVEEDORES_OEMBED.some(p => String(url).startsWith(p))) return { ok: false, error: 'proveedor no permitido' };
    const { net } = require('electron');
    const r = await net.fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36', Accept: 'application/json' } });
    if (!r.ok) return { ok: false, error: 'HTTP ' + r.status };
    const j = await r.json();
    return { ok: true, datos: { title: j.title || '', author_name: j.author_name || '', thumbnail_url: j.thumbnail_url || '' } };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// On closing: if an update was left ready, it is installed silently. Without
// --force-run: the user closed the application and it should not be opened again.
app.on('will-quit', () => {
  if (!actualizacionPendiente) return;
  try {
    const { spawn } = require('child_process');
    spawn(actualizacionPendiente, ['/S', '--updated'], { detached: true, stdio: 'ignore' }).unref();
    logToFile('Actualización: instalándose al cerrar.');
  } catch (e) { logToFile(`Actualización al cerrar ERROR: ${e.message}`); }
  actualizacionPendiente = null;
});

// Only one Oddinote open at a time (the daily one): opening it again brings
// the one that was already there to the front, instead of starting a second
// copy that, without port 38471, came out without the Google session. The
// test version does not ask for it, so it can be open alongside the daily one.
if (!ES_PRUEBA && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    try {
      if (mainWindow) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
      }
    } catch (e) {}
  });
}

app.whenReady().then(() => {
  logToFile('App whenReady triggered.');
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  logToFile('App window-all-closed triggered.');
  if (serverInstance) {
    serverInstance.close();
  }
  // On Mac too: Oddinote is a single window with its local server, and
  // creating it again when clicking the Dock would duplicate everything that
  // is prepared on opening. Closing the window is quitting, as on Windows.
  app.quit();
});
