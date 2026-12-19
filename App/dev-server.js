// =====================================================
// Odinote — test server for the web version
//
//   npm run dev:web
//
// It serves the App folder as is, WITHOUT cache, listening on all network
// interfaces. That allows both ways of testing mobile without uploading
// anything to GitHub:
//
//   1. On the PC: open the local URL in Chrome/Brave and enable mobile
//      emulation with F12 → Ctrl+Shift+M.
//   2. On a real phone (the most reliable): connect it to the same wifi and
//      open the network URL printed at startup.
//
// Every request is logged with the device that made it, so you can see at a
// glance whether the browser is asking for the new files or serving an old
// copy from its cache.
// =====================================================

const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = __dirname;
const PORT = Number(process.env.PORT || 4173);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.jsx': 'text/babel; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  // These were missing, and the declared type decides whether the browser
  // RENDERS the file or sends it to download: without '.pdf' here, a PDF served
  // locally comes out blank just as it did in the .exe. This table is kept in
  // step with main.js's so testing in the browser resembles reality.
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.csv': 'text/plain; charset=utf-8',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.flac': 'audio/flac',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.odt': 'application/vnd.oasis.opendocument.text',
  '.ods': 'application/vnd.oasis.opendocument.spreadsheet',
  '.odp': 'application/vnd.oasis.opendocument.presentation',
};

// Short label for the log: telling mobile apart from PC matters.
function deviceOf(userAgent) {
  const ua = userAgent || '';
  if (/Android/i.test(ua)) return 'ANDROID';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS';
  if (/Mobile/i.test(ua)) return 'MÓVIL';
  return 'pc';
}

const server = http.createServer((req, res) => {
  // Diagnostics mailbox: the page sends here what happens on the phone
  // (gestures, JS errors) and it comes out on this console. A phone has no
  // devtools at hand, so without this the only possible information is "it
  // does not work". It only exists in this test server; on GitHub Pages none
  // of this exists.
  if (req.method === 'POST' && req.url === '/__log') {
    let body = '';
    req.on('data', c => { body += c; if (body.length > 64 * 1024) req.destroy(); });
    req.on('end', () => {
      const when = new Date().toTimeString().slice(0, 8);
      const tag = deviceOf(req.headers['user-agent']);
      try {
        const entries = JSON.parse(body);
        (Array.isArray(entries) ? entries : [entries]).forEach(m => {
          console.log(`${when} [${tag}] ${m.kind}: ${m.text}`);
        });
      } catch (e) {
        console.log(`${when} [${tag}] log ilegible: ${body.slice(0, 200)}`);
      }
      res.writeHead(204, { 'Access-Control-Allow-Origin': '*' });
      res.end();
    });
    return;
  }

  let rel = decodeURIComponent(req.url.split('?')[0]);
  if (rel === '/') rel = '/index.html';

  const file = path.join(ROOT, rel);
  // Nothing outside App/, even if the request carries ../
  if (!path.resolve(file).startsWith(path.resolve(ROOT))) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  fs.readFile(file, (err, buf) => {
    const tag = deviceOf(req.headers['user-agent']);
    const when = new Date().toTimeString().slice(0, 8);
    if (err) {
      console.log(`${when} [${tag}] 404 ${req.url}`);
      res.writeHead(404);
      return res.end('No encontrado: ' + rel);
    }
    console.log(`${when} [${tag}] 200 ${req.url}`);
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
      // Without this the phone's browser serves the old index.html from its cache
      // and it looks like the changes have not arrived.
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      'Pragma': 'no-cache',
      'Expires': '0',
    });
    res.end(buf);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  const nets = os.networkInterfaces();
  const lan = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) lan.push(net.address);
    }
  }
  console.log('');
  console.log('  Odinote web — servidor de pruebas');
  console.log('  ─────────────────────────────────');
  console.log(`  En este PC:   http://localhost:${PORT}`);
  lan.forEach(ip => console.log(`  En el móvil:  http://${ip}:${PORT}`));
  console.log('');
  console.log('  PC:    F12 → Ctrl+Shift+M para emular un móvil.');
  console.log('  Móvil: mismo wifi, abre la URL de arriba. Ctrl+C para parar.');
  console.log('');
});
