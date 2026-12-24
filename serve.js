// Tiny zero-dependency static server for local play.
//   node serve.js   ->   http://localhost:8765, or the next port up if another program has that one
// Sends no-store headers so edits show up on a plain reload.
const http = require('http');
const net = require('net');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 8765;
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

function handle(req, res) {
  let rel = decodeURIComponent(req.url.split('?')[0]);
  if (rel === '/') rel = '/index.html';
  const file = path.normalize(path.join(ROOT, rel));
  // Refuse anything that resolves outside the game folder.
  if (path.relative(ROOT, file).startsWith('..')) { res.writeHead(403); res.end('Forbidden'); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-store'
    });
    res.end(data);
  });
}

// Is anybody answering there already? Asking is safer than just trying to listen: Windows lets two
// programs share a port, and then it is anyone's guess which of them the browser ends up with.
function taken(port, then) {
  const s = net.connect({ port: port, host: '127.0.0.1' });
  const done = (yes) => { s.destroy(); then(yes); };
  s.setTimeout(400, () => done(false));
  s.on('connect', () => done(true)).on('error', () => done(false));
}

// Loopback only (never exposed to the LAN), on both IPv4 and IPv6 so "localhost" works either way.
function start(port, left) {
  const next = () => {
    if (left > 0) { start(port + 1, left - 1); return; }
    console.error('Port ' + port + ' is in use by another program. Set PORT to a free one and try again.');
    process.exit(1);
  };
  taken(port, (yes) => {
    if (yes) { next(); return; }
    http.createServer(handle).on('error', next).listen(port, '127.0.0.1', () => {
      http.createServer(handle).on('error', () => {}).listen(port, '::1');
      console.log('Bridge Brigade running at http://localhost:' + port);
      if (port !== PORT) console.log('(Port ' + PORT + ' is busy. The browser keeps a separate save for every port: Settings in the game has a code to carry yours over.)');
    });
  });
}
start(PORT, process.env.PORT ? 0 : 20);
