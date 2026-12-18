import { createScene } from './scene.js';
const NUM_PCS = 6;
const PHYSICAL_PCS = new Set([2, 3, 5]);
//const PHYSICAL_PCS = new Set([1, 2, 3]);
const $ = (id) => document.getElementById(id);
const blank = () => ({
  pcs: Array(NUM_PCS).fill(null),
  door: null,
  rfid: null,
  pirReady: null,
  motion: null,
  rssi: null,
  uptime: null,
  lastSeen: null,
  lastCard: null,
  lastAccess: null,
  seq: 0,
  events: [],
});
let live = blank(),
  demo = blank(),
  mode = 'live',
  connected = false,
  doorTimer,
  motionTimer,
  offTimer;
let scene;
try {
  scene = createScene($('scene'), $('labels'));
} catch (e) {
  $('webgl-error').hidden = false;
  console.error(e);
}
const fmt = (t) => (t ? new Date(t).toLocaleTimeString('en-GB') : '—');
const safe = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const row = (name, value, cls = '') =>
  `<div class="statusrow"><span>${safe(name)}</span><span class="value ${cls}">${safe(value)}</span></div>`;
const val = (v, yes, no) => (v === null ? '—' : v ? yes : no);
const state = () => (mode === 'demo' ? demo : live);
const isFresh = () => connected && live.lastSeen && Date.now() - live.lastSeen < 8000;
function eventList(events) {
  return events.length
    ? events
        .map(
          (e) =>
            `<div class="event"><time>${fmt(e.at)}</time><b>${safe(e.type.toUpperCase())}</b><span>${safe(e.data)}</span></div>`,
        )
        .join('')
    : '<p class="muted">Үйлдэл бүртгэгдээгүй.</p>';
}
function render() {
  const s = state(),
    fresh = isFresh(),
    dem = mode === 'demo';
  $('clock').textContent = new Date().toLocaleString('en-GB');
  $('connection').className = 'pill ' + (dem ? 'demo' : fresh ? 'live' : '');
  $('connection').innerHTML =
    '<i></i> ' +
    (dem
      ? 'DEMO · simulation'
      : fresh
        ? 'ESP32 online'
        : !connected
          ? 'Backend disconnected'
          : s.lastSeen
            ? 'ESP32 offline'
            : 'ESP32 хүлээж байна');
  $('freshness').textContent = dem
    ? 'SIMULATED'
    : fresh
      ? 'LIVE'
      : s.lastSeen
        ? 'STALE'
        : 'NO DATA';
  $('scene-mode').textContent = dem
    ? 'DEMO SIMULATION'
    : fresh
      ? 'LIVE INPUT'
      : s.lastSeen
        ? 'LAST KNOWN STATE'
        : 'WAITING FOR ESP32';
  $('room-status').innerHTML =
    row('Хаалга', val(s.door, 'OPEN', 'CLOSED'), s.door ? 'on' : '') +
    row('RFID', val(s.rfid, 'READY', 'ERROR'), s.rfid ? 'on' : s.rfid === false ? 'warn' : '') +
    row(
      'PIR',
      s.pirReady === false ? 'WARMING UP' : val(s.motion, 'MOTION', 'CLEAR'),
      s.motion ? 'warn' : '',
    ) +
    row('Сүүлийн мэдээлэл', fmt(s.lastSeen));
  $('pc-count').textContent = s.pcs.every((x) => x === null)
    ? '— / 6'
    : `${s.pcs.filter((x) => x === true).length} / 6 ON`;
  $('pc-status').innerHTML = Array.from({ length: NUM_PCS }, (_, i) => {
    const v = s.pcs[i] ?? null;
    return `<div class="pcrow ${v ? 'on' : ''}"><i></i><b>PC${i + 1}</b><span class="value ${v ? 'on' : ''}">${val(v, 'ON', 'OFF')}</span></div>`;
  }).join('');
  $('access').innerHTML =
    row('Сүүлийн UID', s.lastCard?.uid || '—') +
    row(
      'Үр дүн',
      s.lastAccess ? (s.lastAccess.ok ? 'GRANTED' : 'DENIED') : '—',
      s.lastAccess ? (s.lastAccess.ok ? 'on' : 'warn') : '',
    ) +
    (s.lastAccess
      ? `<p class="muted">${safe(s.lastAccess.message)} · ${fmt(s.lastAccess.at)}</p>`
      : '');
  $('telemetry').innerHTML =
    row('Wi-Fi RSSI', s.rssi === null ? '—' : `${s.rssi} dBm`) +
    row('Uptime', s.uptime === null ? '—' : `${s.uptime} s`) +
    row('Event sequence', s.seq) +
    row('Transport', 'HTTP → SSE');
  $('recent').innerHTML = eventList(s.events.slice(0, 5));
  $('all-logs').innerHTML = eventList(s.events);
  $('device-detail').innerHTML =
    `<div class="detail-grid">${[['ESP32', 'Wi-Fi · POST /log', fresh || dem ? 'Active' : 'Waiting'], ['RC522 RFID', 'SPI · UID authentication', val(s.rfid, 'Ready', 'Error')], ['Servo door', 'GPIO 18 · 0° / 90°', val(s.door, 'Open', 'Closed')], ['PIR', 'GPIO 14 · motion', val(s.motion, 'Motion', 'Clear')], ['HC-SR04', 'GPIO 19 / 21 · inside exit', 'Distance not transmitted'], ...Array.from({ length: NUM_PCS }, (_, i) => [`PC${i + 1}`, PHYSICAL_PCS.has(i + 1) ? 'Physical LED + virtual PC' : 'Virtual PC only', val(s.pcs[i] ?? null, 'On', 'Off')]), ['OLED', 'I²C · GPIO 13 / 27', 'Display status not transmitted']].map(([name, desc, v]) => `<div class="detail-card"><h3>${name}</h3><p>${desc}</p><b>${safe(v)}</b></div>`).join('')}</div>`;
  scene?.setState(s);
}
const es = new EventSource('/api/stream');
es.onopen = () => {
  connected = true;
  render();
};
es.onmessage = (e) => {
  try {
    live = JSON.parse(e.data);
    connected = true;
    render();
  } catch (err) {
    console.error(err);
  }
};
es.onerror = () => {
  connected = false;
  render();
};
function demoEvent(type, data) {
  demo.lastSeen = Date.now();
  demo.events.unshift({ seq: ++demo.seq, type, data, at: demo.lastSeen });
  demo.events = demo.events.slice(0, 150);
}
function clearTimers() {
  clearTimeout(doorTimer);
  clearTimeout(motionTimer);
  clearTimeout(offTimer);
}
function initDemo() {
  clearTimers();
  demo = {
    ...blank(),
    pcs: Array(NUM_PCS).fill(false),
    door: false,
    rfid: true,
    pirReady: true,
    motion: false,
    lastSeen: Date.now(),
    rssi: -48,
    uptime: 0,
  };
  demoEvent('boot', 'Demo started');
  demoEvent('rfid', 'RC522 ready (simulated)');
}
function openDemoDoor() {
  clearTimeout(doorTimer);
  if (!demo.door) {
    demo.door = true;
    demoEvent('door', 'open');
  }
  doorTimer = setTimeout(() => {
    demo.door = false;
    demoEvent('door', 'closed');
    render();
  }, 3000);
}
function inactivity() {
  clearTimeout(offTimer);
  offTimer = setTimeout(() => {
    demo.pcs.forEach((on, i) => {
      if (on) {
        demo.pcs[i] = false;
        demoEvent('pc_off', `PC${i + 1} off (room empty)`);
      }
    });
    render();
  }, 60000);
}
$('mode').onclick = () => {
  mode = mode === 'live' ? 'demo' : 'live';
  if (mode === 'demo') initDemo();
  else clearTimers();
  $('mode').textContent = mode === 'demo' ? 'Live горим' : 'Demo горим';
  $('demo-controls').hidden = mode !== 'demo';
  $('demo-hint').textContent =
    mode === 'demo'
      ? 'Эдгээр товч бодит ESP32-д команд илгээхгүй.'
      : 'Demo горимоор төхөөрөмжгүй туршиж болно.';
  render();
};
$('demo-controls').onclick = (e) => {
  const action = e.target.dataset.demo;
  if (!action || mode !== 'demo') return;
  if (action === 'clear') {
    initDemo();
    render();
    return;
  }
  if (action === 'door') openDemoDoor();
  else if (action === 'motion') {
    demo.motion = true;
    demoEvent('motion', 'detected');
    clearTimeout(motionTimer);
    clearTimeout(offTimer);
    motionTimer = setTimeout(() => {
      demo.motion = false;
      demoEvent('motion', 'clear');
      inactivity();
      render();
    }, 5000);
  } else {
    const match = /^pc([1-6])$/.exec(action);
    const i = match ? Number(match[1]) - 1 : -1;
    const uid =
      i === 0 ? 'DEMO-CARD' : i === 1 ? 'DEMO-CHIP' : i >= 0 ? `DEMO-PC${i + 1}` : 'UNKNOWN';
    demo.lastCard = { uid, at: Date.now() };
    demoEvent('card', uid);
    if (i < 0) {
      demo.lastAccess = { ok: false, message: 'Unknown card', at: Date.now() };
      demoEvent('denied', 'Unknown card');
    } else {
      demo.pcs[i] = !demo.pcs[i];
      openDemoDoor();
      let on = demo.pcs[i];
      demo.lastAccess = {
        ok: true,
        message: `User ${i + 1} ${on ? 'entered' : 'exited'}`,
        at: Date.now(),
      };
      demoEvent(on ? 'enter' : 'exit', demo.lastAccess.message);
      demoEvent(on ? 'pc_on' : 'pc_off', `PC${i + 1} ${on ? 'on' : 'off'}`);
      if (!demo.motion) inactivity();
    }
  }
  render();
};
for (const b of document.querySelectorAll('.navbtn'))
  b.onclick = () => {
    for (const x of document.querySelectorAll('.navbtn')) x.classList.toggle('active', x === b);
    for (const p of document.querySelectorAll('.page')) p.hidden = p.id !== b.dataset.page;
    $('page-title').textContent = {
      dashboard: 'Live classroom',
      devices: 'Devices',
      logs: 'Event logs',
    }[b.dataset.page];
    document.querySelector('.view-actions').style.visibility =
      b.dataset.page === 'dashboard' ? 'visible' : 'hidden';
  };
$('reset').onclick = () => scene?.reset();
$('top').onclick = () => scene?.top();
$('download').onclick = () => {
  const quote = (x) => '"' + String(x).replaceAll('"', '""') + '"';
  const csv = [
    'seq,time,type,data',
    ...state().events.map((e) =>
      [e.seq, new Date(e.at).toISOString(), e.type, e.data].map(quote).join(','),
    ),
  ].join('\n');
  const url = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `smart-lab-${mode}-events.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
setInterval(() => {
  if (mode === 'demo') demo.uptime++;
  render();
}, 1000);
render();
