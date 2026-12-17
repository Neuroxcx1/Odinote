const { app, BrowserWindow, BrowserView, ipcMain, dialog, shell, Menu, nativeImage, screen } = require('electron');
app.commandLine.appendSwitch('disable-features', 'WinUseBrowserSpellChecker');
const path = require('path');
// ¿Es la versión de prueba (dist/pre-release-*, Odinote-pre.exe)?
const ES_PRUEBA = /odinote-pre/i.test(path.basename(process.execPath));
const fs = require('fs');
// Cómo se llama la carpeta de cada proyecto y dónde cae cada archivo. Vive
// aparte porque es lo único de la bóveda que se puede probar sin Electron:
// node scripts/test-boveda.js
const Boveda = require('./boveda.js');
const http = require('http');

let mainWindow;
// La aplicación va en una vista propia, debajo de la barra de título que pinta
// la ventana (barra-titulo.html). Ver createWindow.
let vistaApp = null;
// "Siempre encima": sin barra de título ni bordes, como PureRef.
let ventanaFijada = false;
const ALTO_BARRA = 32;
let serverInstance;

// El contenido de la aplicación (no el de la barra de título).
let cierreListo = false;
let esperandoCierre = false;
ipcMain.handle('listo-para-cerrar', () => {
  logToFile('Cerrar: la app ya guardó; se cierra');
  cierreListo = true;
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close();
  return true;
});

// En un Mac la ventana lleva los botones de semáforo de siempre (a la
// izquierda, dibujados por el sistema) en vez de los de Windows que pinta
// barra-titulo.html. No se ha podido probar en un Mac de verdad.
const ES_MAC = process.platform === 'darwin';

function appWC() {
  if (vistaApp && !vistaApp.webContents.isDestroyed()) return vistaApp.webContents;
  return mainWindow ? mainWindow.webContents : null;
}

// La vista de la aplicación ocupa todo menos la franja de la barra de título;
// fijada (o a pantalla completa) lo ocupa todo, y así la ventana queda sin
// barra ni bordes. La barra es una página aparte, y no una franja dentro de la
// aplicación, a propósito: la aplicación coloca muchas cosas contando desde el
// borde de arriba de la ventana, y una franja dentro las habría descuadrado.
function colocaVistas() {
  if (!mainWindow || !vistaApp) return;
  const [w, h] = mainWindow.getContentSize();
  // La barra de título crece con la escala de la aplicación (ver aplicaEscala).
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
// A la barra de título y a la aplicación, que pinta el botón de fijar.
function mandaEstadoVentana() {
  const est = estadoVentana();
  try { if (mainWindow) mainWindow.webContents.send('ventana:estado', est); } catch (e) {}
  try { if (vistaApp) vistaApp.webContents.send('ventana:estado', est); } catch (e) {}
}
let activeVaultPath = '';

// Setup a logging path in the app's persistent user data directory
const logPath = path.join(app.getPath('userData'), 'odinote-debug.log');

// El registro de depuración (odinote-debug.log) es local y se borra en cada
// arranque, pero la gente lo pega ENTERO en los issues públicos de GitHub al
// pedir ayuda. Un correo ahí acaba publicado por el propio usuario. Por eso
// todo lo que entra (también lo que llega de la consola del renderer) pasa por
// aquí y los correos se quedan en «j***@gmail.com»: basta para saber que hay
// una cuenta y de qué tipo, sin decir cuál.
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
  // En Mac el primer menú es el de la aplicación (Oddinote › Acerca de, Salir…)
  // y hace falta el de Ventana; sin el de Edición, Cmd+C y Cmd+V no hacen nada
  // en los campos de texto.
  if (ES_MAC) {
    template.unshift({ role: 'appMenu' });
    template.push({ role: 'windowMenu' });
  }
  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
  
  // backgroundColor evita el destello blanco de Electron antes de que cargue el
  // HTML (coincide con el fondo del splash). show:false + ready-to-show hace que
  // la ventana solo aparezca cuando ya hay algo pintado, no en blanco.
  const savedTheme = (() => {
    try {
      const configPath = path.join(app.getPath('userData'), 'window-theme.txt');
      if (fs.existsSync(configPath)) return fs.readFileSync(configPath, 'utf-8').trim();
    } catch (e) {}
    return 'light';
  })();

  const fondoVentana = savedTheme === 'dark' ? '#232123' : '#F4F3EF';
  // Sin el marco de Windows. Un marco no se puede quitar ni poner con la
  // ventana abierta, y el modo "siempre encima" tiene que quedar sin bordes
  // (como PureRef) sin recargar la aplicación. Así que la barra de título la
  // pinta la propia ventana (barra-titulo.html, igual que la de Windows: icono,
  // nombre, minimizar, maximizar y cerrar; arrastrarla, el doble clic y el
  // encaje a los bordes de la pantalla funcionan como siempre) y la aplicación
  // va en una vista debajo. Los bordes para cambiar el tamaño y la sombra los
  // sigue poniendo Windows.
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 700,
    icon: path.join(__dirname, 'Icon/Icon.ico'),
    title: 'Oddinote',
    show: false,
    // En Mac, la barra del sistema escondida pero con sus semáforos encima de
    // la nuestra (que les deja sitio a la izquierda); en Windows, sin marco.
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
      // Sin esto Chromium no tiene con qué pintar un PDF dentro de un
      // <iframe> (ni en la vista previa del nodo de archivo ni en el visor
      // grande): lo trata como una descarga que nadie interceptó, y Electron
      // termina mostrando su diálogo nativo de "Guardar como" en su lugar —
      // eso es lo que parecía "se abre el buscador de archivos otra vez".
      plugins: true,
      preload: path.join(__dirname, 'preload.js')
    }
  });
  vistaApp.setBackgroundColor(fondoVentana);
  mainWindow.setBrowserView(vistaApp);
  // La escala guardada, en cuanto cargue cada página (Chromium la olvida al
  // navegar).
  escalaApp = leeEscalaGuardada();
  vistaApp.webContents.on('did-finish-load', aplicaEscala);
  // Un vídeo a pantalla completa (el botón del reproductor o su doble clic):
  // la vista es una BrowserView y Electron no pone a pantalla completa la
  // ventana por ella; sin esto, el vídeo solo llenaba el hueco de la vista.
  // Si la ventana ya lo estaba (F11), al salir del vídeo se queda como estaba.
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
  // Al volver a la ventana, el teclado es de la aplicación y no de la barra.
  mainWindow.on('focus', () => {
    try { if (vistaApp) vistaApp.webContents.focus(); } catch (e) {}
    mandaEstadoVentana();
  });

  mainWindow.once('ready-to-show', () => {
    // Solo para las pruebas automáticas (--pruebas-fuera-de-pantalla): la
    // ventana se abre fuera del monitor y sin quitar el foco. Así se sigue
    // pintando —minimizada no pinta y las pruebas se quedan colgadas— y no le
    // aparece delante a quien está usando el ordenador. Nadie más la usa.
    if (process.argv.includes('--pruebas-fuera-de-pantalla')) {
      mainWindow.setPosition(-4000, 40);
      mainWindow.showInactive();
      return;
    }
    mainWindow.show();
  });

  // Ya NO se vacía la caché al arrancar. Se puso cuando el código no llevaba
  // marca de versión y salía el Canvas.jsx viejo; ahora cada archivo va con
  // su ?v=NNN (marca-build.js) y el servidor dice qué se puede guardar.
  // Vaciarla obligaba a leer y compilar otra vez todo el código en cada
  // apertura (Chromium guarda el código ya compilado junto a la caché).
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
    // El tipo que se declara aquí decide si el navegador PINTA el archivo o lo
    // manda a descargar. Un .pdf que faltaba en esta tabla salía como
    // 'application/octet-stream' — es decir, "un montón de bytes" — y entonces
    // Chromium no lo pintaba en el <iframe> del nodo de archivo: lo trataba
    // como una descarga, y Electron acababa sacando su ventana de "Guardar
    // como". Se veía como una vista previa en blanco más un buscador de
    // archivos que aparecía solo. Van también los tipos del resto de medios
    // que puede haber en la bóveda, por el mismo motivo.
    const mimeTypes = {
      '.html': 'text/html; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.js': 'application/javascript; charset=utf-8',
      // PDF.js va en módulos .mjs: sin su tipo, el navegador no los carga.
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

      // Si ahí no está, se prueba en el montón de siempre (una bóveda con
      // historia tiene lo de este mes dentro del proyecto y lo de hace meses en
      // el 'media' común) y, si tampoco, en la carpeta de otro proyecto: la de
      // un tablero recién convertido en proyecto todavía no tiene sus imágenes
      // (se le copian al guardar). Ninguna imagen debe romperse por haber
      // cambiado de sitio la casa. Ver Boveda.buscaMedio.
      if (!fs.existsSync(filePath)) {
        const encontrada = Boveda.buscaMedio({ fs, path }, activeVaultPath, relativePart)
          // Y si se apartó por no usarlo nadie (Boveda.ordenaMedios), vuelve.
          || Boveda.rescataRetirado(IO, activeVaultPath, relativePart);
        if (encontrada) filePath = encontrada;
      }
      const ext = path.extname(filePath).toLowerCase();

      logToFile(`HTTP Request (Vault): ${req.method} ${req.url} -> Resolved: ${filePath}`);

      // Por trozos (Range → 206) y en corriente, no leído entero: un vídeo o
      // un audio necesita pedir trozos para saltar a un punto. Sin esto, la
      // barra del reproductor no dejaba volver atrás ni adelantar (el
      // usuario: «lo de devolver no sirve»), y un vídeo grande se cargaba
      // entero en memoria antes de empezar.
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

    // Lo que lleva ?v=NNN no cambia nunca con esa marca: se guarda para
    // siempre. Lo demás (index.html, lib/) se guarda pero se pregunta cada vez,
    // y si no cambió (misma huella de tamaño y fecha) se contesta 304 sin
    // mandarlo. Así un arranque no vuelve a leer ni a compilar todo el código.
    // Las imágenes de la bóveda (arriba) no entran: pueden cambiar sin nombre nuevo.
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

  // Puerto FIJO: localStorage/IndexedDB viven por origen (127.0.0.1:puerto).
  // Con el puerto aleatorio anterior, cada arranque estrenaba un origen vacío:
  // se perdía la sesión de Google, los ids de Drive y el estado local.
  // La versión de prueba (Odinote-pre.exe) usa OTRO puerto: si cogía el 38471
  // estando abierta, la de diario arrancaba en uno al azar y perdía la sesión
  // de Google (su perfil vive en el localStorage de ese origen).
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

  // ── Cerrar sin perder lo último ──
  // El guardado espera un momento de calma, y al cerrar con la X lo hecho en
  // ese momento se perdía: el aviso de la página llegaba, pero la app se
  // cerraba antes de que el guardado llegara al disco (lo midió un bot: lo
  // de 100 ms antes de cerrar no se guardaba). Ahora se le pide a la app que
  // guarde, se espera su «listo» y entonces se cierra. Tres segundos como
  // mucho: una app colgada no puede impedir cerrar.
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
// Bóveda local: un archivo por proyecto
//
// Antes TODO vivía en un único odinote.json. Con un solo archivo, un corte de
// luz a media escritura o una línea corrupta se llevaba por delante todos los
// proyectos a la vez, y no había forma de respaldar o restaurar uno suelto.
// Ahora cada proyecto se guarda además en projects/<id>/project.json.
//
// odinote.json se SIGUE escribiendo igual que siempre, a propósito: es la red
// de seguridad. Si el reparto por proyecto quedara incompleto por lo que sea,
// la lectura lo detecta y vuelve a él sin perder nada.
// ─────────────────────────────────────────────────────────────

// Canvases que pertenecen a un proyecto: su raíz más los tableros anidados,
// que se alcanzan siguiendo el canvasId de cada nodo "board".
function canvasesOfProject(allCanvases, rootId) {
  const out = {};
  const visit = (id) => {
    const c = allCanvases[id];
    if (!c || out[id]) return;
    out[id] = c;
    (c.items || []).forEach(it => { if (it.canvasId) visit(it.canvasId); });
  };
  visit(rootId);
  return out;
}

// Todo el reparto en carpetas vive en boveda.js, que se puede probar contra una
// carpeta de verdad sin levantar Electron: node scripts/test-boveda.js
const IO = { fs: fs, path: path, log: logToFile };

ipcMain.handle('read-vault', async (event, folderPath) => {
  logToFile(`IPC Call: read-vault at ${folderPath}`);
  activeVaultPath = folderPath;
  const filePath = path.join(folderPath, 'odinote.json');
  try {
    const porCarpetas = Boveda.leeCarpetas(IO, folderPath);
    let split = null;
    try { split = Boveda.leeRepartoAnterior(IO, folderPath); } catch (e) { logToFile(`read-vault: projects/ ilegible (${e.message}), se ignora`); }
    // odinote.json es la red de seguridad, no la única fuente: si está cortado
    // (un apagón a media escritura), se ignora y mandan las carpetas, que
    // estaban bien. Antes ese fallo tumbaba la lectura entera, la app se
    // quedaba sin bóveda, y al volver a abrirla guardaba una lista vacía.
    let legacy = null;
    if (fs.existsSync(filePath)) {
      try { legacy = JSON.parse(fs.readFileSync(filePath, 'utf-8')); }
      catch (e) { logToFile(`read-vault: odinote.json ilegible (${e.message}); se usan las carpetas de los proyectos`); }
    }

    // Gana quien traiga MÁS proyectos. No es un capricho de orden: si un
    // reparto se quedó a medias por un corte a media escritura, elegirlo
    // significaría perder proyectos en silencio, que es lo único inaceptable
    // aquí. Entre iguales manda el reparto nuevo, que es el que se escribe.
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
    // La vista, el idioma y el tema salen de odinote.json, que se escribe
    // siempre que algo cambia. Cada project.json lleva una copia, pero solo se
    // reescribe cuando cambia SU proyecto: la del último leído podía ser vieja
    // (abrir en otro proyecto, o con el tema de ayer).
    if (legacy && elegido.datos !== legacy) {
      Object.keys(legacy).forEach(k => {
        if (k !== 'projects' && k !== 'canvases') elegido.datos[k] = legacy[k];
      });
    }
    // La limpieza de medios, también si en esta sesión no se llega a guardar
    // nada (solo mirar no guarda): con lo leído, que es lo que tiene la app.
    // Si antes de que salga hay un guardado, se usa ese, que es más nuevo.
    if (!ultimoGuardado || ultimoGuardado.folderPath !== folderPath) ultimoGuardado = { folderPath, data: elegido.datos, carpetas: null };
    programaOrdenaMedios(folderPath);
    return elegido.datos;
  } catch (err) {
    logToFile(`IPC read-vault ERROR: ${err.message}`);
    throw err;
  }
});

// Lo último escrito en odinote.json (ver write-vault).
let ultimoOdinote = null;

// ── Ordenar los medios de la bóveda (Boveda.ordenaMedios) ──
// Una vez por sesión, 20 s después de leer la bóveda (o del primer guardado):
// no al momento, para no retrasar la apertura, y con los datos del ÚLTIMO
// guardado, que son los que tiene la app en ese momento. Lee y mueve archivos de forma síncrona,
// pero solo compara el contenido de los que miden lo mismo: en la bóveda del
// usuario (845 archivos) es menos de un segundo.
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
    // 1. El archivo completo de siempre. Se escribe PRIMERO y pase lo que pase:
    // es el respaldo del que tira la lectura si el reparto sale mal. A un
    // temporal y luego se renombra, como project.json: si se corta a medias, el
    // de antes sigue entero.
    // Si es igual que lo último que se escribió (y el archivo sigue siendo
    // ese), no se vuelve a escribir: son 650 KB en una bóveda normal, y el
    // guardado salta a menudo por cosas que no cambian nada.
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

    // 2. Y además, una carpeta por proyecto, con su nombre.
    try {
      const hecho = Boveda.escribeCarpetas(IO, folderPath, data, carpetas);
      ultimoGuardado = { folderPath, data, carpetas };
      programaOrdenaMedios(folderPath);
      logToFile(`write-vault: ${hecho.escritos.length} carpetas escritas (${(hecho.iguales || []).length} sin cambios), ` +
        `${hecho.renombrados.length} renombradas, ${hecho.retirados.length} retiradas` +
        (hecho.traidos ? `, ${hecho.traidos} archivos traídos de otra carpeta` : ''));
    } catch (splitErr) {
      // El reparto es una mejora, no un requisito: si falla, odinote.json ya
      // está escrito y la app sigue funcionando exactamente como antes.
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
  // Cada proyecto guarda lo suyo en su carpeta. Sin carpeta —una versión vieja
  // llamando, o un proyecto sin identificar— se cae al montón de siempre, que
  // sigue funcionando.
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
    // Se devuelve RELATIVO a la carpeta del proyecto, no absoluto: así la
    // bóveda entera se puede mover de disco, o renombrar un proyecto, sin que
    // haya que reescribir una sola nota.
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
      
      // Re-ordenar y estructurar el archivo fisico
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

// ── Enseñar un archivo en su carpeta ──
//
// Lo pide el botón "Abrir la carpeta" de la barra del nodo. Se comprueba que el
// archivo siga ahí antes de llamar al sistema: `showItemInFolder` con una ruta
// que ya no existe no falla, simplemente no hace nada, y entonces quien lo pulsa
// no sabe si la aplicación está rota o si movió el archivo el mes pasado.
//
// Un nodo puede tener DOS sitios donde mirar, y hay que probar los dos:
//
//   1. La ruta de donde salió el archivo, si se apuntó al añadirlo. Es la buena:
//      lleva a la carpeta de la persona, donde está el original.
//   2. La copia de la bóveda. Cuando hay bóveda, la aplicación saca el archivo
//      de dentro de la nota y lo escribe en `<bóveda>/media`, y el nodo se queda
//      apuntando ahí con un `file:///` o con `media/loquesea.png`. Eso es un
//      archivo de verdad en el disco, así que también se puede enseñar.
//
// Con lo primero se llega al original; con lo segundo, al menos a la copia. Sin
// bóveda y sin ruta apuntada no hay nada que enseñar: el archivo vive dentro de
// la nota y no existe como archivo en ninguna parte.
//
// Solo abre carpetas; no lee el archivo, ni lo copia, ni lo ejecuta.
// Los sitios donde puede estar el archivo de un nodo, en orden de preferencia.
// Se prueban todos porque una bóveda de verdad tiene mezcla: lo añadido hoy en
// la carpeta del proyecto, y lo de hace meses en el montón común.
function candidatasEnBoveda(src, carpeta) {
  if (!activeVaultPath) return [];
  const fuera = [];
  // La carpeta del proyecto, la primera siempre: también para una ruta entera
  // de las de antes ('file:///…/Oddinote/media/x.png'), que apunta al montón
  // común aunque el archivo ya se haya mudado a su proyecto (ordenaMedios).
  const nombre = typeof src === 'string' ? (src.match(/media\/([^/]+)$/i) || [])[1] : null;
  if (carpeta && nombre) {
    try { fuera.push(path.join(activeVaultPath, carpeta, 'media', decodeURIComponent(nombre))); }
    catch (e) { fuera.push(path.join(activeVaultPath, carpeta, 'media', nombre)); }
  }
  const relativa = Boveda.relativoEnBoveda(src, carpeta);
  if (relativa) fuera.push(path.join(activeVaultPath, relativa));
  // Y siempre, el montón de antes: 'media/loquesea.png'.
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
  // Rutas relativas a la bóveda: '/vault-media/media/x.png' y 'media/x.png'.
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
  // Una ruta absoluta de Windows tal cual ('D:\\algo\\foto.png').
  if (/^[a-zA-Z]:[\\/]/.test(candidato)) return path.normalize(candidato);
  return null;
}

ipcMain.handle('mostrar-en-carpeta', async (event, datos) => {
  try {
    // Se admite el texto suelto de la primera versión y el objeto de ahora.
    const peticion = typeof datos === 'string' ? { ruta: datos } : (datos || {});
    // Por orden: la copia que vive en la carpeta del proyecto, la del montón
    // de antes, y solo al final el sitio de donde salió el archivo.
    //
    // La carpeta del proyecto va PRIMERO a propósito. Lo que hay en la nota es
    // esa copia: si el original se movió, se editó o se borró, lo que se ve en
    // el lienzo sigue siendo la copia, así que abrir la carpeta de descargas de
    // hace tres meses no lleva a lo que se está mirando. Y para ordenar la
    // bóveda —que es para lo que se usa esto— el sitio al que hay que llegar es
    // el de la bóveda.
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
    // En la carpeta de otro proyecto (una imagen copiada de uno a otro), o
    // apartada por no usarla nadie: lo mismo que hace el servidor al pintarla.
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

// ── El nodo de carpeta ──
// Un acceso directo a una carpeta del ordenador que enseña lo que hay dentro:
// cuántos archivos y carpetas, y las miniaturas de los últimos que se tocaron,
// que asoman por la carpeta al pasar el ratón. Las miniaturas las hace Windows
// (las mismas del Explorador), así que salen igual para una foto, un PDF, un
// vídeo o una carpeta, sin tener que saber abrir cada tipo aquí.
ipcMain.handle('carpeta-elegir', async (event, desde) => {
  // Desde la vista de la aplicación no hay "ventana de la página": se usa la principal.
  const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender) || mainWindow, {
    properties: ['openDirectory'],
    defaultPath: typeof desde === 'string' && desde && fs.existsSync(desde) ? desde : undefined,
  });
  return r.canceled || !r.filePaths.length ? null : r.filePaths[0];
});

// Lo que el sistema pone en cada carpeta y nadie considera "sus archivos".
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
  } catch (e) { /* sin miniatura del sistema: se intenta abajo */ }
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
    // Las muestras: lo último que se tocó, que es lo que uno reconoce. Se miran
    // como mucho doscientas entradas: una carpeta de descargas con miles de
    // archivos no puede dejar el nodo esperando.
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

// «Copiar imagen» de un nodo: llega ya en PNG desde la página. Desde aquí no
// hace falta que la ventana tenga el foco ni pedir permiso, y Windows la recibe
// como imagen de verdad (se pega en Paint, Photoshop, WhatsApp…).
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
    
    // En la carpeta del proyecto, como lo que se guarda con save-media. Antes
    // iba siempre al 'media' común: «Abrir la carpeta» llevaba a la de
    // Oddinote y no a la del proyecto. Solo un nombre de carpeta suelto: nada
    // de subir de nivel ni de rutas enteras.
    const carpetaValida = typeof carpeta === 'string' && carpeta && !/[\\/]|\.\./.test(carpeta);
    const mediaDir = carpetaValida ? path.join(folderPath, carpeta, 'media') : path.join(folderPath, 'media');
    if (!fs.existsSync(mediaDir)) {
      fs.mkdirSync(mediaDir, { recursive: true });
    }
    
    // Descargar imagen usando Electron native net API con User-Agent de navegador
    const response = await net.fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      }
    });
    if (!response.ok) throw new Error(`HTTP status ${response.status}`);
    const arrayBuffer = await response.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    
    // Generar un hash único del contenido para evitar duplicados
    const crypto = require('crypto');
    const hash = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 16);
    
    // Con qué extensión se guarda la copia local.
    //
    // Esto estaba escrito solo para imágenes: cualquier otra cosa acababa
    // con `.png` puesto a la fuerza. Un PDF traído de Drive se guardaba como
    // `cloud_….png`, el servidor interno lo servía como `image/png` y el
    // visor no podía pintarlo: vista previa en blanco, con el icono de imagen
    // rota. Ahora manda, por este orden: la extensión que venga en el nombre
    // (el que la pide sabe qué es), luego el tipo que declare el servidor, y
    // por último las primeras letras del propio archivo.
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
    // Las primeras letras del archivo, que no mienten aunque el servidor sí.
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
      if (texto.startsWith('PK')) return '.zip';   // también docx/xlsx/pptx/odt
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

    // ¿Ya hay un archivo con lo mismo dentro? Una imagen subida a Drive tiene
    // su original en la carpeta del proyecto con otro nombre (media_…), y
    // escribir esta copia la duplicaba: así acabó una bóveda con 269 MB
    // repetidos. Solo se comparan los que miden lo mismo, que son pocos.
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
      // Y si la gemela está en el montón común, se muda al proyecto (con su
      // nombre): mismo archivo, una sola copia, y en la carpeta que toca.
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
// Secreto de un solo uso para el inicio de sesión en curso. Se inyecta en la
// página que servimos y se exige de vuelta al recibir el perfil: así el único
// que puede entregarnos una sesión es la pestaña que abrimos nosotros.
let authNonce = null;

// =====================================================
// ACCESO A GOOGLE DRIVE QUE NO CADUCA CADA HORA
//
// Hasta ahora la sesión se abría con Firebase, que devuelve un permiso de Drive
// de una hora y NADA con lo que renovarlo: Firebase renueva su propia sesión,
// no el permiso de Google. Por eso al cabo de una hora la aplicación tenía que
// volver a pedir que te conectaras, una y otra vez.
//
// Aquí se habla directamente con Google, pidiendo `access_type=offline`. Google
// devuelve entonces un TOKEN DE REFRESCO: un papel con el que se puede pedir un
// permiso nuevo cuando el de una hora caduca, sin molestar a nadie.
//
// Ese papel se guarda SOLO en el equipo del usuario, cifrado con `safeStorage`
// de Electron (que en Windows usa DPAPI, atado a su cuenta del sistema). No hay
// servidor, no hay base de datos, y no pasa por ningún sitio nuestro.
//
// Sobre las credenciales, porque hay un matiz que confunde:
//
// Google EXIGE el "secreto de cliente" también en los clientes de escritorio,
// aunque se use PKCE. Lo dice su documentación del flujo para aplicaciones
// instaladas, y sin él el canje falla con "client_secret is missing".
//
// Ahora bien, de secreto tiene poco: en un programa que se descarga ese valor
// viaja dentro del ejecutable y cualquiera puede sacarlo con un editor de
// texto. Google lo asume. Lo que protege el flujo NO es ese valor, sino PKCE:
// cada intento se firma con un número inventado en el momento que solo conoce
// este proceso, así que un código robado por el camino no le sirve a nadie.
//
// Aun así no se escriben aquí, sino en google-oauth.json, que NO va al
// repositorio. Dos razones: la protección de GitHub bloquea la subida en
// cuanto reconoce el patrón, y si algún día hay que cambiar las credenciales
// se cambian sin reescribir el historial. El archivo sí entra en el ejecutable
// al empaquetar, así que quien descarga el programa no nota nada.
//
// Quien clone el repositorio para compilarlo tendrá que crear las suyas: está
// explicado en google-oauth.example.json y en el README.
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
  // `openid` no pide ni un permiso más de los que ya se piden: lo que hace es
  // que Google devuelva, además del permiso para Drive, un CARNET firmado
  // (id_token) que demuestra de quién es esta sesión.
  //
  // Hace falta para el modo instantáneo. Las reglas del servidor tienen que
  // poder comprobar que quien escribe en un proyecto es alguien invitado a él,
  // y para eso necesitan un correo que no se pueda falsear desde el programa.
  // La versión web ya lo tenía por entrar con Firebase; el escritorio, con su
  // flujo propio, se identificaba solo ante Drive y ante nadie más.
  'openid',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
].join(' ');

let pkceVerifier = null;   // el valor de un solo uso del intento en curso
let pkceState = null;      // para reconocer que la respuesta es de nuestro intento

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

// Con `pedirPermisos` Google enseña otra vez la pantalla de permisos; sin él,
// solo la de elegir cuenta. Esa pantalla salía SIEMPRE y al usuario le
// molestaba («si ya di permisos una vez, que no lo pida siempre»). Ahora solo
// se pide cuando de verdad hace falta: la primera vez que una cuenta entra en
// este equipo (ver el canje del código, más abajo).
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
    // Sin esto Google no da token de refresco, que es justo lo que buscamos.
    access_type: 'offline',
    // Google solo da el token de refresco la primera vez que se aceptan los
    // permisos, salvo que se le obligue con 'consent'. Por eso: elegir cuenta
    // y, si no llega el token y no lo tenemos guardado de esa cuenta, se
    // repite una vez con 'consent'.
    prompt: pedirPermisos ? 'consent' : 'select_account',
  });
  return 'https://accounts.google.com/o/oauth2/v2/auth?' + params.toString();
}

// Habla con Google para cambiar un papel por otro. Vale tanto para el primer
// canje (código → tokens) como para las renovaciones (refresco → permiso nuevo).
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

// ── Guardar el token de refresco en este equipo, cifrado ──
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
    // Sin cifrado disponible NO se guarda en claro: preferimos que vuelva a
    // pedir la sesión antes que dejar la llave escrita en un archivo legible.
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

// ── La llave de cada cuenta que ya dio permiso en este equipo ──
// Cerrar sesión quita la llave activa, pero la de esa cuenta se queda aquí
// (cifrada igual): así, al volver a entrar con ella, Google no tiene que
// enseñar otra vez los permisos. Un archivo aparte para no tocar el de la
// llave activa, que es el que lee el resto del programa.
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

// Datos de la persona, para enseñar su nombre y su foto en la aplicación.
// Un fallo de red dicho para personas. EACCES/EPERM al conectar no es falta
// de internet: es el cortafuegos o el antivirus negándole la conexión a ESTE
// programa (pasó con Bitdefender, que bloqueó la copia instalada tras marcar
// como sospechosa una desinstalación silenciosa). Sin esto, la pantalla decía
// «connect EACCES 74.125.21.95:443» y nadie sabía qué hacer.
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
    // Este servidor escucha en 127.0.0.1 mientras dura el login. Antes
    // respondía con `Access-Control-Allow-Origin: *`, así que CUALQUIER web
    // abierta en el navegador podía enviarle un perfil falso —con el token de
    // Drive de un atacante— y la app habría sincronizado los proyectos del
    // usuario contra la cuenta equivocada. Ahora solo aceptamos peticiones de
    // nuestro propio origen y con el nonce correcto.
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
        // Un cuerpo enorme solo puede ser basura: cortamos por lo sano.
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
          authNonce = null; // un solo uso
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
      // Google devuelve aquí al usuario tras aceptar. Llega el código de un solo
      // uso, que se cambia por el permiso y —lo importante— por el token de
      // refresco. Todo esto ocurre en este equipo; el navegador solo trae el
      // código y se le enseña una página de "ya puedes cerrar".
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
        // La respuesta no es del intento que abrimos nosotros: se descarta.
        logToFile('OAuth: respuesta descartada (estado o verificador que no cuadran)');
        cierra('Petición no válida', 'Vuelve a Oddinote y empieza la conexión de nuevo.', false);
        return;
      }

      const verificador = pkceVerifier;
      pkceVerifier = null; pkceState = null;   // un solo uso

      pideTokens({
        client_id: GOOGLE_CLIENT_ID,
        client_secret: GOOGLE_CLIENT_SECRET,
        code,
        code_verifier: verificador,
        grant_type: 'authorization_code',
        redirect_uri: `http://127.0.0.1:${authPort}/oauth`,
      }).then(async (tok) => {
        const perfil = await pidePerfil(tok.access_token);
        // Sin token de refresco (la cuenta ya había dado permiso antes): se usa
        // el que guardamos de ella. Si no lo hay, se repite UNA vez pidiendo
        // los permisos, que es lo único que hace a Google darlo otra vez.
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
            // El carnet firmado, para que el escritorio pueda identificarse
            // también ante Firebase (ver `openid` arriba). Si Google no lo
            // manda, no pasa nada: todo lo demás sigue funcionando igual y
            // solo se queda fuera el modo instantáneo.
            idToken: tok.id_token || null,
            // Con esto la aplicación sabe si puede renovar sola o si tendrá que
            // volver a pedir la sesión cuando caduque.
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

// Guarda el tema para que el próximo arranque pinte el fondo de la ventana acorde
// (evita destello claro↔oscuro antes de que cargue el HTML).
ipcMain.handle('set-window-theme', async (event, theme) => {
  try {
    const configPath = path.join(app.getPath('userData'), 'window-theme.txt');
    fs.writeFileSync(configPath, theme === 'dark' ? 'dark' : 'light', 'utf-8');
  } catch (e) {}
  // La barra de título es nuestra: cambia de tema con la aplicación.
  try {
    const fondo = theme === 'dark' ? '#232123' : '#F4F3EF';
    if (mainWindow) { mainWindow.setBackgroundColor(fondo); mainWindow.webContents.send('barra:tema', theme === 'dark' ? 'dark' : 'light'); }
  } catch (e) {}
  return { ok: true };
});

// Los nombres de los botones de la barra de título, en el idioma de la
// aplicación: la barra es otra página y no sabe en qué idioma va la app. Se
// guardan para dárselos también cuando la barra se carga después.
let textosBarra = null;
ipcMain.on('barra:textos', (event, textos) => {
  if (!textos || typeof textos !== 'object') return;
  textosBarra = textos;
  try { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('barra:textos', textos); } catch (e) {}
});
ipcMain.handle('barra:pide-textos', () => textosBarra);

// ── La ventana: botones de la barra de título y "siempre encima" ──
// Después de pulsar un botón de la barra, el teclado vuelve a la aplicación:
// si no, Ctrl+Z o Supr irían a la barra hasta pulsar otra vez en el lienzo.
const devuelveFoco = () => { try { if (vistaApp) vistaApp.webContents.focus(); } catch (e) {} };
ipcMain.on('ventana:minimiza', () => { if (mainWindow) mainWindow.minimize(); });
ipcMain.on('ventana:maximiza', () => {
  if (!mainWindow) return;
  if (mainWindow.isMaximized()) mainWindow.unmaximize(); else mainWindow.maximize();
  devuelveFoco();
});
ipcMain.on('ventana:cierra', () => { if (mainWindow) mainWindow.close(); });
ipcMain.handle('ventana:estado', () => estadoVentana());

// Fijar: siempre encima de las demás ventanas y sin barra ni bordes, y se
// deja hacer pequeña (para tenerla de referencia en una esquina, como PureRef).
// Al soltarla vuelve el tamaño mínimo de siempre.
ipcMain.handle('ventana:fija', (event, si) => {
  if (!mainWindow) return {};
  ventanaFijada = !!si;
  mainWindow.setAlwaysOnTop(ventanaFijada, 'floating');
  // Fijada no hay barra de título: en Mac, fuera también los semáforos (si no,
  // quedarían flotando encima de la aplicación).
  if (ES_MAC && mainWindow.setWindowButtonVisibility) mainWindow.setWindowButtonVisibility(!ventanaFijada);
  if (ventanaFijada) {
    mainWindow.setMinimumSize(360, 240);
  } else {
    // Al soltarla vuelve a verse entera: la transparencia es de la ventana
    // fijada (ver ventana:opacidad).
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

// La transparencia de la ventana fijada, para poner Oddinote encima de otra
// cosa y seguir viendo lo de debajo, como en PureRef. Solo con la ventana
// fijada, y nunca por debajo del 10 %: una ventana invisible encima de todo
// no habría manera de encontrarla.
ipcMain.handle('ventana:opacidad', (event, valor) => {
  if (!mainWindow) return 1;
  const v = Math.max(0.1, Math.min(1, Number(valor) || 1));
  mainWindow.setOpacity(ventanaFijada ? v : 1);
  return mainWindow.getOpacity();
});

// ── La escala de la aplicación (Ajustes → Tamaño de la interfaz) ──
// Para quien tiene una pantalla 4K y ve los botones diminutos, o una de 720 y
// quiere que quepa más. Es el zoom de la página de Chromium y no un cambio de
// tamaños en el CSS: así crece todo por igual y las cuentas del lienzo (dónde
// cae el ratón, el zoom del lienzo) siguen cuadrando solas. Se aplica también a
// la barra de título, que es otra página, y la vista baja con ella.
// Se guarda en config.json: el localStorage no vale, porque la escala hace
// falta antes de que cargue la página (si no, se vería un salto al arrancar).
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

// Mover la ventana fijada: sin barra de título no hay de dónde agarrarla, así
// que la aplicación avisa cuando se pulsa en una zona vacía de su barra de
// arriba y aquí se sigue al puntero hasta que se suelta. (Las zonas de
// arrastre de Windows, -webkit-app-region, no valen dentro de la vista.)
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
      // Por si el "soltar" no llegara nunca, no se queda enganchada.
      if (!mainWindow || Date.now() - inicio > 120000) { paraArrastre(); return; }
      const p = screen.getCursorScreenPoint();
      mainWindow.setPosition(x + p.x - c.x, y + p.y - c.y);
    }, 10),
  };
});

ipcMain.handle('start-google-login', async () => {
  logToFile('IPC Call: start-google-login');
  // Sin credenciales no se abre nada: más vale decirlo con todas las letras que
  // mandar al usuario a una página de Google que va a fallar sin explicación.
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
  // Se va directo a Google en vez de pasar por la página de Firebase: ese
  // rodeo era justo lo que impedía obtener el token de refresco.
  shell.openExternal(urlDeAutorizacion(false));
  return { ok: true };
});

// Renovar el permiso de Drive sin molestar al usuario. La aplicación llama aquí
// cuando Drive contesta 401, y sigue trabajando con el permiso nuevo.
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
    // Se devuelve tambien el carnet firmado, no solo el permiso de Drive.
    // Google lo incluye en el refresco porque entre los permisos va `openid`,
    // y es lo unico con lo que la aplicacion puede volver a identificarse ante
    // Firebase al arrancar sin pedirle nada a nadie.
    return { ok: true, accessToken: tok.access_token, idToken: tok.id_token || null, expiresIn: tok.expires_in || 3600 };
  } catch (err) {
    logToFile(`OAuth: no se pudo renovar — ${err.message}`);
    // Si Google dice que el papel ya no vale (revocado, contraseña cambiada, o
    // caducado por tener la app en modo de prueba), se tira y se pedirá sesión.
    if (/invalid_grant|expired|revoked/i.test(err.message)) { olvidaLlave(refresco); borraRefresco(); }
    return { ok: false, reason: err.message };
  }
});

// ¿Hay guardado un permiso con el que renovar? Lo pregunta la aplicación al
// arrancar, para saber si puede reconectarse sola.
ipcMain.handle('google-has-refresh', async () => ({ ok: !!leeRefresco() }));

// Recuperar la sesión entera (perfil incluido) con la llave guardada en el
// disco. El perfil de la página vive en su localStorage, que va atado al
// puerto: si Oddinote arrancaba en otro puerto (el 38471 ocupado por otra
// copia abierta o por la versión de prueba), la página no encontraba el
// perfil y parecía que se había cerrado la sesión, aunque la llave seguía
// aquí. El usuario: «siempre que abro la aplicación se me sale de mi cuenta».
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

// ── Foto del lienzo ──
//
// Se captura la ventana de verdad y se recorta al trozo que ocupa el lienzo, en
// vez de redibujar el contenido en un <canvas>. Redibujarlo obliga a arrastrar
// una libreria que reinterpreta el CSS por su cuenta, y lo que sale nunca es
// exactamente lo que habia en pantalla: las sombras, las tipografias y los
// degradados salen aproximados. Aqui lo que se guarda es literalmente lo que se
// estaba viendo, que es lo que se pide cuando se pide una captura.
ipcMain.handle('capturar-lienzo', async (evt, recorte) => {
  try {
    if (!mainWindow) return { ok: false, motivo: 'sin-ventana' };

    // Los numeros vienen del navegador en pixeles CSS y capturePage los quiere
    // enteros; medio pixel de mas y Electron devuelve una imagen vacia.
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
      // Los textos vienen del renderer, en el idioma de la aplicación.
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

// Cerrar sesión: se borra el papel de este equipo.
ipcMain.handle('google-sign-out', async () => { borraRefresco(); return { ok: true }; });

// Descarga el instalador (.exe) del último release y lo lanza, para actualizar
// sin que el usuario tenga que ir a GitHub. Devuelve { ok } o { ok:false, error }.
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

    // Descarga en streaming para poder informar el progreso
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

    // Lanzar el instalador y cerrar la app para que pueda reemplazar los archivos
    const opened = await shell.openPath(destPath);
    if (opened) throw new Error(opened); // openPath devuelve string de error si falla
    setTimeout(() => app.quit(), 1200);
    return { ok: true };
  } catch (err) {
    logToFile(`download-and-run-update ERROR: ${err.message}`);
    return { ok: false, error: err.message };
  }
});


// ── Actualizarse sola (1.2.2) ──
//
// Lo pidió el usuario: que Oddinote se actualice sin ir a GitHub. Desde la
// 1.2.2 Windows se reparte con un instalador (Oddinote-Setup-….exe, NSIS de
// electron-builder, por usuario y sin pedir administrador). La aplicación
// mira GitHub (app.jsx, con src/actualizacion-logica.js), y aquí:
//   · actualiza:descarga baja el instalador a userData/actualizaciones y
//     comprueba su huella sha256 con la que publica GitHub: si no cuadra, se
//     tira. Nunca se ejecuta algo que no sea exactamente lo publicado.
//   · actualiza:instala lo lanza en silencio (/S) al momento con
//     --force-run, que vuelve a abrir Oddinote al terminar, o lo deja para
//     cuando se cierre la aplicación (will-quit, abajo). Si esta copia no se
//     instaló con el instalador (el zip de antes), se abre el instalador
//     normal: así se pasa de una vez al sistema nuevo.
// Las notas no se tocan: viven en userData, fuera de la carpeta del programa.
let actualizacionPendiente = null;
const esInstalada = () => fs.existsSync(path.join(path.dirname(process.execPath), 'Uninstall Odinote.exe'));
// La pre-release y el código suelto no se actualizan: son para probar.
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
    // Lo de veces anteriores sobra: cada instalador pesa más de cien megas.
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
      // El zip de antes: el instalador normal, que se ve, y se cierra esta copia.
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

// ── Los datos de un enlace de YouTube, Spotify, SoundCloud o CodePen ──
// Título, autor y portada (oEmbed) para la tarjeta del nodo de enlace
// (src/EnlaceServicio.jsx). Desde aquí porque varios de esos servicios no
// dejan que una página se los pida (CORS). Solo a esos cuatro: no es un
// pasadizo para pedir cualquier dirección desde el programa.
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

// Al cerrar: si quedó una actualización lista, se instala en silencio. Sin
// --force-run: el usuario cerró la aplicación y no hay que abrírsela otra vez.
app.on('will-quit', () => {
  if (!actualizacionPendiente) return;
  try {
    const { spawn } = require('child_process');
    spawn(actualizacionPendiente, ['/S', '--updated'], { detached: true, stdio: 'ignore' }).unref();
    logToFile('Actualización: instalándose al cerrar.');
  } catch (e) { logToFile(`Actualización al cerrar ERROR: ${e.message}`); }
  actualizacionPendiente = null;
});

// Una sola Oddinote abierta a la vez (la de diario): abrirla otra vez trae al
// frente la que ya estaba, en vez de arrancar una segunda copia que, sin el
// puerto 38471, salía sin la sesión de Google. La versión de prueba no lo
// pide, para poder tenerla abierta junto a la de diario.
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
  // También en Mac: Oddinote es una sola ventana con su servidor local, y
  // volver a crearla al pulsar el Dock duplicaría todo lo que se prepara al
  // abrir. Cerrar la ventana es salir, como en Windows.
  app.quit();
});
