// =====================================================
// Oddinote — the title bar bridge (barra-titulo.html)
//
// The window has no Windows frame (see createWindow in main.js): the bar is
// drawn by barra-titulo.html, and this is the only thing that can ask the
// main process for: minimize, maximize, close, and finding out the window
// state and the theme.
// =====================================================
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('barra', {
  minimiza: () => ipcRenderer.send('ventana:minimiza'),
  maximiza: () => ipcRenderer.send('ventana:maximiza'),
  cierra: () => ipcRenderer.send('ventana:cierra'),
  estado: () => ipcRenderer.invoke('ventana:estado'),
  alCambiar: (cb) => ipcRenderer.on('ventana:estado', (event, est) => cb(est)),
  alTema: (cb) => ipcRenderer.on('barra:tema', (event, tema) => cb(tema)),
  alTextos: (cb) => ipcRenderer.on('barra:textos', (event, textos) => cb(textos)),
  textos: () => ipcRenderer.invoke('barra:pide-textos'),
});
