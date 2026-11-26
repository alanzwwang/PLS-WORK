/*
  Thanksgiving Trivia Showdown: game web server
  - Serves the game page (public/index.html)
  - Relays game messages between the host and players over WebSockets (no outside services)
  - Checks the host ID on the server, so nobody else can create a game
  - Saves each game's final results to data/results.json

  Start:  npm install   (first time only)
          npm start
*/
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const PORT = Number(process.env.PORT) || 3000;
// SHA-256 of "tgtrivia:" + host ID. Default host ID is 9355BWL.
// To use a different ID run:  node hash.js YOURNEWID   and set HOST_HASH to the result.
const HOST_HASH = (process.env.HOST_HASH || '').trim() || '98ef7fab42416a5352a1ceeb1b371112a2c0dbc0a2fad8dc4ec363250d282e32';
const HOST_PREFIX = 'tgtrivia-2026-';          // connection names that belong to a host
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const RESULTS_FILE = path.join(DATA_DIR, 'results.json');

const isHostKey = k => typeof k === 'string' && k.length <= 40 &&
  crypto.createHash('sha256').update('tgtrivia:' + k.trim().toUpperCase()).digest('hex') === HOST_HASH;

function lanUrls() {
  const urls = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family === 'IPv4' && !a.internal) urls.push(`http://${a.address}:${PORT}`);
    }
  }
  return urls;
}

/* ---------------- HTTP: static files + small API ---------------- */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

function readBody(req, limit, cb) {
  let size = 0; const chunks = [];
  req.on('data', c => { size += c.length; if (size > limit) { req.destroy(); return; } chunks.push(c); });
  req.on('end', () => cb(Buffer.concat(chunks).toString('utf8')));
}
function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');

  if (url.pathname === '/api/info' && req.method === 'GET') return json(res, 200, { urls: lanUrls() });

  if (url.pathname === '/api/results') {
    if (req.method === 'POST') {
      return readBody(req, 200 * 1024, body => {
        let d; try { d = JSON.parse(body); } catch (e) { return json(res, 400, { error: 'bad json' }); }
        if (!isHostKey(d.hostKey)) return json(res, 403, { error: 'host only' });
        const list = Array.isArray(d.list) ? d.list.slice(0, 100).map(p => ({
          name: String(p.name || '').slice(0, 20), score: Number(p.score) || 0, banned: !!p.dq })) : [];
        let all = [];
        try { all = JSON.parse(fs.readFileSync(RESULTS_FILE, 'utf8')); } catch (e) {}
        all.push({ at: new Date().toISOString(), code: String(d.code || '').slice(0, 10), players: list });
        fs.mkdirSync(DATA_DIR, { recursive: true });
        fs.writeFileSync(RESULTS_FILE, JSON.stringify(all, null, 2));
        json(res, 200, { ok: true });
      });
    }
    if (req.method === 'GET') {   // http://<server>/api/results?key=HOSTID
      if (!isHostKey(url.searchParams.get('key'))) return json(res, 403, { error: 'host only' });
      let all = []; try { all = JSON.parse(fs.readFileSync(RESULTS_FILE, 'utf8')); } catch (e) {}
      return json(res, 200, all);
    }
    return json(res, 405, { error: 'method not allowed' });
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
  let p; try { p = decodeURIComponent(url.pathname); } catch (e) { res.writeHead(400); return res.end(); }
  if (p === '/') p = '/index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, p));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
    res.end(req.method === 'HEAD' ? undefined : buf);
  });
});

/* ---------------- WebSocket relay ----------------
   Each browser registers a connection name. Hosts register "tgtrivia-2026-<CODE>" and must
   prove the host ID. Players get a random name and "connect" to the host's name; after that,
   the server passes messages back and forth between the two. */
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 256 * 1024 });
const peers = new Map();   // name -> socket
const conns = new Map();   // connId -> { a, b }

const send = (ws, o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };
function dropConn(id) { const c = conns.get(id); if (!c) return; c.a.conns.delete(id); c.b.conns.delete(id); conns.delete(id); }

wss.on('connection', ws => {
  ws.id = null; ws.conns = new Set(); ws.alive = true; ws.msgs = 0;
  ws.on('pong', () => { ws.alive = true; });
  ws.on('message', raw => {
    if (++ws.msgs > 200) return;           // simple flood guard (reset every second below)
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    if (!m || typeof m !== 'object') return;
    switch (m.op) {
      case 'register': {
        if (ws.id) return;
        let id = typeof m.id === 'string' ? m.id.slice(0, 64) : null;
        if (id) {
          if (!/^[A-Za-z0-9-]+$/.test(id)) return send(ws, { op: 'error', type: 'invalid-id' });
          if (id.startsWith(HOST_PREFIX) && !isHostKey(m.hostKey)) return send(ws, { op: 'error', type: 'unauthorized' });
          if (peers.has(id)) return send(ws, { op: 'error', type: 'unavailable-id' });
        } else {
          do { id = 'p-' + crypto.randomBytes(8).toString('hex'); } while (peers.has(id));
        }
        ws.id = id; peers.set(id, ws);
        return send(ws, { op: 'open', id });
      }
      case 'connect': {
        if (!ws.id || typeof m.connId !== 'string' || m.connId.length > 64 || conns.has(m.connId)) return;
        const target = peers.get(m.to);
        if (!target || target === ws) return send(ws, { op: 'error', type: 'peer-unavailable', connId: m.connId });
        conns.set(m.connId, { a: ws, b: target }); ws.conns.add(m.connId); target.conns.add(m.connId);
        send(target, { op: 'incoming', from: ws.id, connId: m.connId });
        return send(ws, { op: 'conn-open', connId: m.connId });
      }
      case 'data': {
        const c = conns.get(m.connId); if (!c) return;
        const other = c.a === ws ? c.b : c.b === ws ? c.a : null;
        return other && send(other, { op: 'data', connId: m.connId, data: m.data });
      }
      case 'close': {
        const c = conns.get(m.connId); if (!c || (c.a !== ws && c.b !== ws)) return;
        const other = c.a === ws ? c.b : c.a; dropConn(m.connId);
        return send(other, { op: 'close', connId: m.connId });
      }
    }
  });
  ws.on('close', () => {
    for (const id of [...ws.conns]) {
      const c = conns.get(id); if (!c) continue;
      const other = c.a === ws ? c.b : c.a; dropConn(id); send(other, { op: 'close', connId: id });
    }
    if (ws.id && peers.get(ws.id) === ws) peers.delete(ws.id);
  });
});
setInterval(() => wss.clients.forEach(ws => { ws.msgs = 0; }), 1000);
setInterval(() => wss.clients.forEach(ws => {     // drop dead connections
  if (!ws.alive) return ws.terminate();
  ws.alive = false; try { ws.ping(); } catch (e) {}
}), 15000);

server.listen(PORT, () => {
  console.log('\n🦃  Thanksgiving Trivia server is running!\n');
  console.log(`   On this computer:     http://localhost:${PORT}`);
  const urls = lanUrls();
  if (urls.length) { console.log('   On phones/laptops on the same Wi-Fi:'); urls.forEach(u => console.log('     ' + u)); }
  console.log('\n   Host: click "Host login" in the bottom-left corner.');
  console.log('   Press Ctrl+C to stop the server.\n');
});
