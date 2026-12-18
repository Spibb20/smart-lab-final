// Dependency-free WebGL digital twin; world units are illustrative, not physical measurements.
const add = (a, b) => a.map((x, i) => x + b[i]),
  sub = (a, b) => a.map((x, i) => x - b[i]),
  scale = (a, s) => a.map((x) => x * s),
  dot = (a, b) => a.reduce((n, x, i) => n + x * b[i], 0),
  cross = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ],
  norm = (a) => scale(a, 1 / (Math.hypot(...a) || 1));
const mul = (a, b) => {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++)
      for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
};
const look = (eye, target) => {
  let z = norm(sub(eye, target)),
    x = norm(cross([0, 1, 0], z)),
    y = cross(z, x);
  return new Float32Array([
    x[0],
    y[0],
    z[0],
    0,
    x[1],
    y[1],
    z[1],
    0,
    x[2],
    y[2],
    z[2],
    0,
    -dot(x, eye),
    -dot(y, eye),
    -dot(z, eye),
    1,
  ]);
};
const ortho = (w, h) =>
  new Float32Array([1 / w, 0, 0, 0, 0, 1 / h, 0, 0, 0, 0, -2 / 80, 0, 0, 0, -1, 1]);
const model = (p, s, a = 0) => {
  let c = Math.cos(a),
    d = Math.sin(a);
  return new Float32Array([
    c * s[0],
    0,
    -d * s[0],
    0,
    0,
    s[1],
    0,
    0,
    d * s[2],
    0,
    c * s[2],
    0,
    ...p,
    1,
  ]);
};
const color = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const rot = (p, a) => [
  p[0] * Math.cos(a) + p[2] * Math.sin(a),
  p[1],
  -p[0] * Math.sin(a) + p[2] * Math.cos(a),
];
// Row by row from the teaching wall; PC2, PC3 and PC5 have physical LEDs.
const PC_ORDER = [3, 4, 1, 5, 2, 6];
const coords = [
  [1.25, -2.75],
  [3.65, -2.75],
  [1.25, -0.15],
  [3.65, -0.15],
  [1.25, 2.45],
  [3.65, 2.45],
];
export function createScene(canvas, labels) {
  const gl = canvas.getContext('webgl', { antialias: true, alpha: true });
  const ctx = gl ? null : canvas.getContext('2d');
  if (!gl && !ctx) throw Error('3D canvas unavailable');
  let un = {};
  const faces = [
    [
      [1, 0, 0],
      [
        [0.5, -0.5, -0.5],
        [0.5, 0.5, -0.5],
        [0.5, 0.5, 0.5],
        [0.5, -0.5, 0.5],
      ],
    ],
    [
      [-1, 0, 0],
      [
        [-0.5, -0.5, 0.5],
        [-0.5, 0.5, 0.5],
        [-0.5, 0.5, -0.5],
        [-0.5, -0.5, -0.5],
      ],
    ],
    [
      [0, 1, 0],
      [
        [-0.5, 0.5, -0.5],
        [-0.5, 0.5, 0.5],
        [0.5, 0.5, 0.5],
        [0.5, 0.5, -0.5],
      ],
    ],
    [
      [0, -1, 0],
      [
        [-0.5, -0.5, 0.5],
        [-0.5, -0.5, -0.5],
        [0.5, -0.5, -0.5],
        [0.5, -0.5, 0.5],
      ],
    ],
    [
      [0, 0, 1],
      [
        [-0.5, -0.5, 0.5],
        [0.5, -0.5, 0.5],
        [0.5, 0.5, 0.5],
        [-0.5, 0.5, 0.5],
      ],
    ],
    [
      [0, 0, -1],
      [
        [0.5, -0.5, -0.5],
        [-0.5, -0.5, -0.5],
        [-0.5, 0.5, -0.5],
        [0.5, 0.5, -0.5],
      ],
    ],
  ];
  if (gl) {
    const shader = (t, s) => {
      let sh = gl.createShader(t);
      gl.shaderSource(sh, s);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(sh));
      return sh;
    };
    const prog = gl.createProgram();
    gl.attachShader(
      prog,
      shader(
        gl.VERTEX_SHADER,
        `attribute vec3 aPos,aNormal;uniform mat4 uVP,uModel;uniform vec3 uSize;varying vec3 vN,vW;void main(){vec4 p=uModel*vec4(aPos,1.);vW=p.xyz;vN=normalize(mat3(uModel)*(aNormal/uSize));gl_Position=uVP*p;}`,
      ),
    );
    gl.attachShader(
      prog,
      shader(
        gl.FRAGMENT_SHADER,
        `precision mediump float;uniform vec3 uColor;uniform float uGlow;varying vec3 vN,vW;void main(){float d=max(dot(normalize(vN),normalize(vec3(-.6,1.,.7))),0.);float b=.55+.44*d;vec3 c=mix(uColor*b,uColor,uGlow);gl_FragColor=vec4(c,1.);}`,
      ),
    );
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    const vertices = [];
    for (const [n, vs] of faces) for (const i of [0, 1, 2, 0, 2, 3]) vertices.push(...vs[i], ...n);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.STATIC_DRAW);
    for (const [name, offset] of [
      ['aPos', 0],
      ['aNormal', 12],
    ]) {
      const loc = gl.getAttribLocation(prog, name);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 24, offset);
    }
    for (const n of ['uVP', 'uModel', 'uSize', 'uColor', 'uGlow'])
      un[n] = gl.getUniformLocation(prog, n);
    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(0, 0, 0, 0);
  }
  let state = { pcs: Array(6).fill(null), door: null, motion: null, rfid: null },
    view = { az: -0.2, el: 0.93, zoom: 1, target: [0, 0.35, 0] },
    drag = null,
    doorAngle = 0;
  let objects = [];
  const fixed = [];
  const box = (p, s, c, a = 0, g = 0) => objects.push({ p, s, c: color(c), a, g });
  const wood = '#d9ae79',
    metal = '#535c69',
    dark = '#202c3b',
    chair = '#626f80',
    white = '#e0dfd7';
  // Floor slabs and alternating planks.
  box([0, -0.21, 0], [10.5, 0.38, 10.5], '#61554c');
  for (let i = 0; i < 26; i++)
    for (let j = 0; j < 4; j++) {
      let x = -5.04 + i * 0.4,
        z = -3.84 + j * 2.56;
      let cols = ['#c99e72', '#bb926b', '#d0a77e', '#c4a17d', '#bd956c'];
      box([x, -0.006, z], [0.393, 0.06, 2.55], cols[(i * 7 + j * 3) % 5]);
    }
  const floorCount = objects.length;
  // Cutaway walls; low side walls preserve the view from every angle.
  box([0, 1.55, -5.19], [10.5, 3.15, 0.18], white);
  box([-5.18, 0.68, 0], [0.18, 1.4, 10.3], white);
  box([5.18, 0.68, 0], [0.18, 1.4, 10.3], white);
  for (const [x, w] of [
    [-2.92, 4.55],
    [3.05, 4.3],
  ])
    box([x, 0.32, 5.18], [w, 0.65, 0.18], white);
  for (const x of [-5.18, 5.18]) box([x, 0.1, 0], [0.19, 0.16, 10.3], '#8b9298');
  box([0, 0.1, -5.06], [10.3, 0.16, 0.08], '#8b9298');
  // Teaching wall and black display.
  box([-2.56, 2.15, -5.04], [3.5, 1.43, 0.12], '#9a7149');
  box([-2.56, 2.15, -4.96], [3.31, 1.24, 0.06], '#23644f');
  box([1.15, 2.18, -5.02], [2.75, 1.36, 0.14], dark);
  box([1.15, 2.18, -4.93], [2.52, 1.12, 0.035], '#151e2a');
  box([-2.4, 2.95, -4.99], [3.4, 0.06, 0.14], '#ffdfad', 0, 1);
  box([1.5, 2.95, -4.99], [2.7, 0.06, 0.14], '#ffdfad', 0, 1);
  function desk(x, z, w = 1.85, d = 1.02) {
    box([x, 0.97, z], [w, 0.14, d], wood);
    for (const a of [-1, 1])
      for (const b of [-1, 1])
        box([x + a * (w / 2 - 0.12), 0.49, z + b * (d / 2 - 0.11)], [0.095, 0.9, 0.095], metal);
    box([x, 0.77, z - 0.39], [w - 0.25, 0.23, 0.065], '#a78059');
  }
  function seat(x, z) {
    box([x, 0.52, z], [0.65, 0.13, 0.6], chair);
    box([x, 0.91, z + 0.29], [0.66, 0.67, 0.11], chair);
    box([x, 0.27, z], [0.095, 0.48, 0.095], metal);
    box([x, 0.075, z], [0.76, 0.09, 0.095], metal);
    box([x, 0.075, z], [0.095, 0.09, 0.72], metal);
  }
  function monitor(x, z) {
    box([x, 1.09, z - 0.25], [0.5, 0.07, 0.32], dark);
    box([x, 1.28, z - 0.25], [0.095, 0.34, 0.1], metal);
    box([x, 1.6, z - 0.25], [1.02, 0.66, 0.12], dark);
    box([x, 1.075, z + 0.23], [0.8, 0.045, 0.28], '#343b45');
    box([x + 0.52, 1.075, z + 0.2], [0.16, 0.07, 0.25], '#343b45');
  }
  coords.forEach(([x, z]) => {
    desk(x, z);
    seat(x, z + 0.89);
    monitor(x, z);
  });
  desk(-2.55, -3.45, 2.65, 1.35);
  seat(-2.55, -2.35);
  box([-2.7, 1.06, -3.51], [0.72, 0.05, 0.5], dark);
  box([-2.7, 1.31, -3.75], [0.72, 0.48, 0.055], dark);
  box([-1.72, 1.09, -3.42], [0.34, 0.09, 0.47], '#49796f');
  // Cupboard, shelves and books.
  box([4.02, 1.4, -4.57], [1.62, 2.75, 0.85], '#ddd9cf');
  box([4.02, 1.86, -4.1], [1.39, 1.62, 0.06], '#8b9b9e');
  for (let k = 0; k < 3; k++) {
    let y = 1.23 + k * 0.52;
    box([4.02, y, -4.08], [1.4, 0.07, 0.12], white);
    for (let j = 0; j < 6; j++)
      box(
        [3.44 + j * 0.19, y + 0.19, -4.01],
        [0.13, 0.31 + (j % 2) * 0.07, 0.11],
        ['#628fa7', '#d1a44e', '#8b6158', '#5d8471', '#c6c0a5', '#697b9d'][j],
      );
  }
  for (const x of [3.66, 4.38]) {
    box([x, 0.55, -4.1], [0.69, 0.89, 0.06], '#c7c7bd');
    box([x + (x < 4 ? 0.23 : -0.23), 0.61, -4.055], [0.045, 0.2, 0.045], dark);
  }
  // Concealed electronics enclosure (no breadboard or cables exposed).
  box([-4.27, 0.42, 1.4], [1.27, 0.8, 2.15], '#465568');
  box([-4.27, 0.85, 1.4], [1.31, 0.09, 2.18], '#728293');
  for (let i = 0; i < 6; i++) box([-4.27, 0.9, 0.67 + i * 0.15], [0.75, 0.018, 0.045], '#3b4859');
  box([-3.61, 0.6, 1.83], [0.035, 0.12, 0.12], '#7196be');
  // PIR and ultrasonic housings, RFID reader at entrance.
  box([-4.17, 1.07, 0.52], [0.38, 0.35, 0.4], '#d9e2e6');
  box([-4.17, 1.29, 0.52], [0.25, 0.11, 0.25], '#f2eee0');
  box([-0.99, 0.7, 5.05], [0.56, 0.76, 0.12], dark);
  box([-0.99, 0.79, 4.97], [0.37, 0.39, 0.045], '#274a78');
  box([-0.99, 0.46, 4.97], [0.24, 0.055, 0.05], '#6488a7');
  box([1.1, 0.6, 4.92], [0.47, 0.23, 0.16], '#38697a');
  for (const x of [0.98, 1.22]) box([x, 0.6, 4.81], [0.14, 0.14, 0.08], '#d3dbe1');
  // Door frame with opening, door leaf is dynamic.
  for (const x of [-0.49, 0.93]) box([x, 1.11, 5.1], [0.11, 2.22, 0.15], '#ab8c68');
  function plant(x, z) {
    box([x, 0.19, z], [0.48, 0.38, 0.48], '#a9ada9');
    box([x, 0.48, z], [0.07, 0.45, 0.07], '#6b7950');
    for (let i = 0; i < 6; i++) {
      let a = (i * Math.PI) / 3;
      box(
        [x + Math.cos(a) * 0.17, 0.66 + (i % 2) * 0.13, z + Math.sin(a) * 0.17],
        [0.32, 0.13, 0.19],
        i % 2 ? '#477b55' : '#68965c',
        a,
      );
    }
  }
  plant(-4.35, -4.25);
  plant(4.45, 4.42);
  fixed.push(...objects);
  const markers = [
    ['board', [-2.56, 2.48, -4.86]],
    ...coords.map(([x, z], i) => [`pc${PC_ORDER[i]}`, [x, 2.16, z]]),
    ['rfid', [-0.99, 1.12, 4.95]],
    ['pir', [-4.17, 1.62, 0.52]],
    ['door', [0.45, 2.42, 5.1]],
  ].map(([id, p]) => {
    let el = document.createElement('span');
    el.className = 'tag';
    labels.append(el);
    return { id, p, el };
  });
  const labelText = () => ({
    board: ['ICSI 405', 'blue'],
    ...Object.fromEntries(
      PC_ORDER.map((n) => {
        const v = state.pcs[n - 1] ?? null;
        return [`pc${n}`, [`PC${n} · ${v === null ? '—' : v ? 'ON' : 'OFF'}`, v ? 'on' : '']];
      }),
    ),
    rfid: [
      `RFID · ${state.rfid === null ? '—' : state.rfid ? 'READY' : 'ERROR'}`,
      state.rfid ? 'blue' : '',
    ],
    pir: [
      state.motion === null ? 'PIR · —' : state.motion ? 'MOTION' : 'PIR · CLEAR',
      state.motion ? 'warn' : '',
    ],
    door: [
      `DOOR · ${state.door === null ? '—' : state.door ? 'OPEN' : 'CLOSED'}`,
      state.door ? 'on' : '',
    ],
  });
  function draw() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight,
      dpr = Math.min(devicePixelRatio, 2);
    if (!w || !h) {
      requestAnimationFrame(draw);
      return;
    }
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    if (gl) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    } else {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    let e = view.el,
      a = view.az,
      eye = add(view.target, [
        20 * Math.sin(a) * Math.cos(e),
        20 * Math.sin(e),
        20 * Math.cos(a) * Math.cos(e),
      ]);
    let hh = Math.max(7.05, 7.0 / (w / h)) / view.zoom;
    const vp = mul(ortho((hh * w) / h, hh), look(eye, view.target));
    if (gl) gl.uniformMatrix4fv(un.uVP, false, vp);
    objects = [];
    coords.forEach(([x, z], i) => {
      const n = PC_ORDER[i] - 1;
      const on = state.pcs[n] === true;
      box([x, 1.6, z - 0.179], [0.92, 0.55, 0.02], on ? '#278edc' : '#101722', 0, on ? 1 : 0);
      if (on) {
        box([x - 0.2, 1.66, z - 0.163], [0.44, 0.09, 0.014], '#7de4f6', 0, 1);
        box([x + 0.16, 1.49, z - 0.163], [0.46, 0.05, 0.014], '#46bde9', 0, 1);
        box([x, 1.36, z - 0.163], [0.88, 0.045, 0.014], '#164674', 0, 1);
        box([x, 0.99, z + 0.52], [1.64, 0.055, 0.025], '#4ce9a5', 0, 1);
      }
    });
    doorAngle += ((state.door === true ? Math.PI / 2 : 0) - doorAngle) * 0.1;
    const hinge = [-0.43, 0, 5.08];
    const part = (p, s, c, g = 0) => box(add(hinge, rot(p, doorAngle)), s, c, doorAngle, g);
    part([0.65, 1.08, 0], [1.3, 2.13, 0.09], '#a9794e');
    part([0.65, 1.45, -0.055], [0.7, 0.8, 0.025], '#92a9b0');
    part([1.14, 0.95, -0.075], [0.15, 0.055, 0.06], '#e7c68a');
    if (state.rfid === true) box([-0.99, 0.46, 4.94], [0.24, 0.055, 0.025], '#49e8aa', 0, 1);
    if (state.motion === true) box([-4.17, 1.34, 0.52], [0.21, 0.045, 0.21], '#ffb75b', 0, 1);
    if (gl) {
      for (const o of [...fixed, ...objects]) {
        gl.uniformMatrix4fv(un.uModel, false, model(o.p, o.s, o.a));
        gl.uniform3fv(un.uSize, o.s);
        gl.uniform3fv(un.uColor, o.c);
        gl.uniform1f(un.uGlow, o.g);
        gl.drawArrays(gl.TRIANGLES, 0, 36);
      }
    } else {
      const polys = [];
      const project = ([x, y, z]) => [
        ((vp[0] * x + vp[4] * y + vp[8] * z + vp[12] + 1) * canvas.width) / 2,
        ((1 - vp[1] * x - vp[5] * y - vp[9] * z - vp[13]) * canvas.height) / 2,
      ];
      const toward = norm(sub(eye, view.target));
      for (const [oi, o] of [...fixed, ...objects].entries())
        for (const [n, vs] of faces) {
          const normal = rot(n, o.a);
          if (dot(normal, toward) <= 0) continue;
          const points = vs.map((v) =>
            add(
              o.p,
              rot(
                v.map((x, i) => x * o.s[i]),
                o.a,
              ),
            ),
          );
          const depth = points.reduce((sum, p) => sum + dot(p, toward), 0) / 4;
          const light = 0.55 + 0.44 * Math.max(0, dot(normal, norm([-0.6, 1, 0.7])));
          const shade = light * (1 - o.g) + o.g;
          polys.push({
            points: points.map(project),
            depth: depth + (oi === 0 ? -200 : oi < floorCount ? -100 : 0),
            c: `rgb(${o.c.map((v) => Math.round(v * shade * 255)).join(',')})`,
          });
        }
      polys.sort((a, b) => a.depth - b.depth);
      for (const q of polys) {
        ctx.beginPath();
        q.points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.closePath();
        ctx.fillStyle = q.c;
        ctx.fill();
        ctx.strokeStyle = q.c;
        ctx.lineWidth = 0.6;
        ctx.stroke();
      }
    }
    const texts = labelText();
    for (const m of markers) {
      let [x, y, z] = m.p;
      let px = vp[0] * x + vp[4] * y + vp[8] * z + vp[12],
        py = vp[1] * x + vp[5] * y + vp[9] * z + vp[13];
      m.el.style.left = `${(px + 1) * 50}%`;
      m.el.style.top = `${(1 - py) * 50}%`;
      m.el.textContent = texts[m.id][0];
      m.el.className = 'tag ' + texts[m.id][1];
    }
    requestAnimationFrame(draw);
  }
  canvas.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y: e.clientY, pan: e.shiftKey || e.button === 2 };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    let dx = e.clientX - drag.x,
      dy = e.clientY - drag.y;
    if (drag.pan) {
      let k = 0.018 / view.zoom;
      view.target = add(view.target, [
        -dx * k * Math.cos(view.az),
        dy * k,
        dx * k * Math.sin(view.az),
      ]);
    } else {
      view.az -= dx * 0.009;
      view.el = Math.max(0.23, Math.min(1.55, view.el + dy * 0.008));
    }
    drag.x = e.clientX;
    drag.y = e.clientY;
  });
  for (const evt of ['pointerup', 'pointercancel', 'lostpointercapture'])
    canvas.addEventListener(evt, () => (drag = null));
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      view.zoom = Math.max(0.55, Math.min(2.4, view.zoom * Math.exp(-e.deltaY * 0.001)));
    },
    { passive: false },
  );
  requestAnimationFrame(draw);
  return {
    setState: (s) => (state = s),
    reset: () => (view = { az: -0.2, el: 0.93, zoom: 1, target: [0, 0.35, 0] }),
    top: () => (view = { az: 0, el: 1.55, zoom: 1, target: [0, 0.35, 0] }),
  };
}
