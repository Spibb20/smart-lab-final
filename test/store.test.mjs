import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, makeServer } from '../server.mjs';
const event = (seq, type, data) => ({ kind: 'event', seq, type, data });
const status = (seq, pcs = [false, false, false]) => ({
  kind: 'status',
  seq,
  uptime: 45,
  nfc: { ok: true },
  door: { open: false },
  pir: { ready: true, motion: false },
  wifi: { rssi: -50 },
  pcs,
});
test('ESP32 protocol, mapping, dedup and restart', () => {
  const s = createStore();
  s.ingest(event(1, 'boot', 'ESP32 started'));
  s.ingest(event(2, 'rfid', 'RC522 ready v0x92'));
  s.ingest(event(3, 'card', 'AB:CD'));
  s.ingest(event(4, 'door', 'open'));
  s.ingest(event(5, 'pc_on', 'PC1 on'));
  s.ingest(event(6, 'pc_on', 'PC2 on'));
  s.ingest(event(7, 'pc_on', 'PC3 on'));
  assert.deepEqual(s.state.pcs, [true, true, true, null, null, null]);
  assert.equal(s.state.door, true);
  s.ingest(event(7, 'pc_on', 'PC3 on'));
  assert.equal(s.state.events.length, 7);
  s.ingest(status(6));
  assert.equal(s.state.door, true);
  s.ingest(status(7, [true, false, true]));
  assert.deepEqual(s.state.pcs, [true, false, true, null, null, null]);
  assert.equal(s.state.door, false);
  s.ingest(event(1, 'boot', 'ESP32 started'));
  assert.equal(s.state.seq, 1);
  assert.deepEqual(s.state.pcs, [null, null, null, null, null, null]);
});
test('HTTP ingestion and SSE initial state', async () => {
  const server = makeServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    let r = await fetch(base + '/log', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(status(0, [true, false, false])),
    });
    assert.equal(r.status, 200);
    assert.deepEqual((await (await fetch(base + '/api/state')).json()).pcs, [
      true,
      false,
      false,
      null,
      null,
      null,
    ]);
    const ctrl = new AbortController();
    let stream = await fetch(base + '/api/stream', { signal: ctrl.signal });
    const chunk = await stream.body.getReader().read();
    assert.match(
      new TextDecoder().decode(chunk.value),
      /"pcs":\[true,false,false,null,null,null\]/,
    );
    ctrl.abort();
    r = await fetch(base + '/log', { method: 'POST', body: '{}' });
    assert.equal(r.status, 400);
    assert.equal((await fetch(base + '/')).status, 200);
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
});

test('all six PCs are independent and full status reconciles state', () => {
  const s = createStore();
  for (let i = 1; i <= 6; i++) s.ingest(event(i, 'pc_on', `PC${i} on`));
  assert.deepEqual(s.state.pcs, Array(6).fill(true));
  s.ingest(event(7, 'pc_off', 'PC6 off (room empty)'));
  assert.deepEqual(s.state.pcs, [true, true, true, true, true, false]);
  s.ingest(status(7, [false, true, false, true, false, true]));
  assert.deepEqual(s.state.pcs, [false, true, false, true, false, true]);
  assert.throws(() => s.ingest(status(8, [true, false, 1])));
  assert.throws(() => s.ingest(status(8, Array(7).fill(true))));
});
