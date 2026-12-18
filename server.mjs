import http from 'node:http';
import { readFile, appendFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 5173);
const clients = new Set();
const types = new Set([
  'boot',
  'rfid',
  'door',
  'motion',
  'card',
  'enter',
  'exit',
  'pc_on',
  'pc_off',
  'denied',
]);
const NUM_PCS = 6;
const blank = () => ({
  door: null,
  rfid: null,
  pirReady: null,
  motion: null,
  pcs: Array(NUM_PCS).fill(null),
  rssi: null,
  uptime: null,
  lastSeen: null,
  lastCard: null,
  lastAccess: null,
  seq: 0,
  events: [],
  session: 0,
});
export function createStore() {
  let state = blank();
  let lastEvent = null;
  return {
    get state() {
      return state;
    },
    ingest(p, now = Date.now()) {
      if (!p || !Number.isSafeInteger(p.seq) || p.seq < 0) throw Error('Invalid seq');
      if (p.kind === 'event') {
        if (!types.has(p.type) || typeof p.data !== 'string' || p.data.length > 500)
          throw Error('Invalid event');
        const boot = p.type === 'boot' && p.seq === 1;
        if (boot) {
          if (lastEvent?.seq === 1 && lastEvent?.type === 'boot' && state.seq === 1) {
            state.lastSeen = now;
            return null;
          }
          const prev = state;
          state = blank();
          state.events = prev.events;
          state.session = prev.session + 1;
        } else if (p.seq <= state.seq) {
          state.lastSeen = now;
          return null;
        }
        state.seq = p.seq;
        state.lastSeen = now;
        const e = { seq: p.seq, type: p.type, data: p.data, at: now, session: state.session };
        lastEvent = e;
        switch (p.type) {
          case 'rfid':
            state.rfid = p.data.startsWith('RC522 ready');
            break;
          case 'door':
            if (['open', 'closed'].includes(p.data)) state.door = p.data === 'open';
            break;
          case 'motion':
            state.pirReady = true;
            state.motion = p.data === 'detected';
            break;
          case 'card':
            state.lastCard = { uid: p.data, at: now };
            state.lastAccess = null;
            break;
          case 'enter':
          case 'exit':
            state.lastAccess = { ok: true, message: p.data, at: now };
            break;
          case 'denied':
            state.lastAccess = { ok: false, message: p.data, at: now };
            break;
          case 'pc_on':
          case 'pc_off': {
            const n = Number(p.data.match(/^PC(\d+)\b/)?.[1]);
            if (n >= 1 && n <= NUM_PCS) state.pcs[n - 1] = p.type === 'pc_on';
            break;
          }
        }
        state.events = [e, ...state.events].slice(0, 150);
        return e;
      }
      if (p.kind === 'status') {
        if (
          !Array.isArray(p.pcs) ||
          p.pcs.length < 1 ||
          p.pcs.length > NUM_PCS ||
          p.pcs.some((x) => typeof x !== 'boolean') ||
          typeof p.door?.open !== 'boolean' ||
          typeof p.nfc?.ok !== 'boolean' ||
          typeof p.pir?.ready !== 'boolean' ||
          typeof p.pir?.motion !== 'boolean'
        )
          throw Error('Invalid status');
        state.lastSeen = now;
        if (p.seq < state.seq) return null;
        Object.assign(state, {
          seq: p.seq,
          door: p.door.open,
          rfid: p.nfc.ok,
          pirReady: p.pir.ready,
          motion: p.pir.ready ? p.pir.motion : null,
          pcs: Array.from({ length: NUM_PCS }, (_, i) => p.pcs[i] ?? null),
          rssi: Number.isFinite(p.wifi?.rssi) ? p.wifi.rssi : null,
          uptime: Number.isFinite(p.uptime) ? p.uptime : null,
        });
        return null;
      }
      throw Error('Unknown kind');
    },
  };
}
export function makeServer() {
  const store = createStore();
  const stream = () => `data: ${JSON.stringify(store.state)}\n\n`;
  function broadcast() {
    for (const c of clientsForServer) if (!c.destroyed) c.write(stream());
  }
  const clientsForServer = new Set();
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const json = (code, data) => {
      res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(data));
    };
    if (req.method === 'POST' && url.pathname === '/log') {
      try {
        let body = '';
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 16384) {
            json(413, { error: 'Too large' });
            return;
          }
        }
        const event = store.ingest(JSON.parse(body));
        broadcast();
        if (event) {
          mkdir(path.join(root, 'data'), { recursive: true })
            .then(() =>
              appendFile(path.join(root, 'data', 'events.jsonl'), JSON.stringify(event) + '\n'),
            )
            .catch((e) => console.error('Log write:', e.message));
        }
        json(200, { ok: true, seq: store.state.seq });
      } catch (e) {
        json(400, { error: e.message });
      }
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/state') {
      json(200, store.state);
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/stream') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      res.write(stream());
      clientsForServer.add(res);
      res.on('close', () => clientsForServer.delete(res));
      return;
    }
    if (req.method !== 'GET') {
      json(405, { error: 'Method not allowed' });
      return;
    }
    const files = {
      '/': 'index.html',
      '/style.css': 'style.css',
      '/app.js': 'app.js',
      '/scene.js': 'scene.js',
    };
    const f = files[url.pathname];
    if (!f) {
      json(404, { error: 'Not found' });
      return;
    }
    try {
      const data = await readFile(path.join(root, 'public', f));
      res.writeHead(200, {
        'Content-Type': f.endsWith('.html')
          ? 'text/html; charset=utf-8'
          : f.endsWith('.css')
            ? 'text/css; charset=utf-8'
            : 'text/javascript; charset=utf-8',
      });
      res.end(data);
    } catch {
      json(500, { error: 'Missing file' });
    }
  });
  const timer = setInterval(() => {
    for (const c of clientsForServer) c.write(': heartbeat\n\n');
  }, 15000);
  timer.unref();
  server.on('close', () => {
    clearInterval(timer);
    for (const c of clientsForServer) c.end();
  });
  return server;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  makeServer().listen(port, '0.0.0.0', () =>
    console.log(`Smart Lab: http://localhost:${port} | ESP32 POST /log`),
  );
