'use strict';
// Marble Maze (5 Dec, psionic001: "a 3js board tilt that has a rolling marble, and I have to get it through a maze to drop
// it into the goal hole at the end ... Keep physics real, let me feel little ball impacts with walls as haptic taps").
// A wooden tilt board (my own layout). Knob A tilts it left/right, knob B away/towards you, like the two knobs on
// the side of a real tilt maze. Real physics in metres: a 12 mm steel ball rolls with (5/7) g sin(tilt), a little
// rolling friction, bounces off the walls (restitution 0.35) and drops into a hole once its centre is well over it
// (a fast ball skips across). Feel: every wall hit is a tap on the knob for that direction (harder the faster), the
// ball's weight leans each knob towards the low side, the ball rumbles as it rolls, a drop thuds.
(() => {
  const G = window.HKG; if (!G) return;
  const { TAU, d2r, r2d, clamp, COL, text } = G;
  const BW = 0.28, BD = 0.22, T = 0.006, WH = 0.012, BR = 0.006, HR = 0.0085, GR = 0.0095, g0 = 9.81;
  // walls: [x0, z0, x1, z1] rectangles in board metres (x right, z towards you)
  const hw = (x0, x1, z) => [x0, z - T / 2, x1, z + T / 2], vw = (x, z0, z1) => [x - T / 2, z0, x + T / 2, z1];
  const WALLS = [
    [-BW / 2, -BD / 2, BW / 2, -BD / 2 + T], [-BW / 2, BD / 2 - T, BW / 2, BD / 2],          // outer frame
    [-BW / 2, -BD / 2, -BW / 2 + T, BD / 2], [BW / 2 - T, -BD / 2, BW / 2, BD / 2],
    hw(-0.14, 0.088, -0.05), hw(-0.088, 0.14, 0.0), hw(-0.14, 0.088, 0.05),               // the switch-backs
    vw(-0.03, -0.11, -0.075), vw(0.035, -0.05, -0.026), vw(-0.025, 0.0, 0.024),           // posts to get round
    vw(0.045, 0.076, 0.11), vw(0.088, 0.0, 0.024)];
  const HOLES = {
    easy: [[-0.066, -0.068], [0.07, -0.032], [-0.06, 0.03], [0.02, 0.09]],
    hard: [[-0.066, -0.068], [0.07, -0.032], [-0.06, 0.03], [0.02, 0.09], [0.115, -0.088], [0.0, -0.018],
           [-0.115, -0.022], [0.04, 0.034], [-0.085, 0.084], [0.116, 0.072], [0.06, -0.09], [-0.01, 0.068]] };
  const START = [-0.118, -0.083], GOAL = [-0.118, 0.083];

  // ---------- three.js view (loaded on first use; a flat 2-D view is drawn until then or if it fails) ----------
  let THREE = null, R3 = null, loading = false, failed = false;
  function load3() {
    if (loading || THREE || failed) return; loading = true;
    import('../vendor/three/three.module.min.js').then(m => { THREE = m; }).catch(e => { console.warn('Marble Maze: 3-D view unavailable', e); failed = true; });
  }
  function boardTexture(holes) {
    const c = document.createElement('canvas'), S = 1400; c.width = S; c.height = Math.round(S * BD / BW);
    const x = c.getContext('2d'), k = S / BW, P = (u, v) => [(u + BW / 2) * k, (v + BD / 2) * k];
    const grd = x.createLinearGradient(0, 0, S, c.height); grd.addColorStop(0, '#d8b98a'); grd.addColorStop(1, '#c9a26c');
    x.fillStyle = grd; x.fillRect(0, 0, S, c.height);
    for (let i = 0; i < 160; i++) {                                    // wood grain
      x.strokeStyle = `rgba(120,80,40,${0.05 + 0.08 * Math.random()})`; x.lineWidth = 1 + Math.random() * 2;
      const y = Math.random() * c.height; x.beginPath(); x.moveTo(0, y);
      for (let u = 0; u <= S; u += 40) x.lineTo(u, y + 6 * Math.sin(u / 90 + i));
      x.stroke();
    }
    x.strokeStyle = 'rgba(60,40,20,.55)'; x.lineWidth = 4; x.setLineDash([14, 10]);   // a guide line along the route
    const route = [START, [-0.045, -0.08], [-0.03, -0.062], [-0.012, -0.08], [0.112, -0.08], [0.112, -0.03], [0.05, -0.03],
      [0.035, -0.014], [0.02, -0.03], [-0.112, -0.03], [-0.112, 0.022], [-0.04, 0.022], [-0.025, 0.036], [-0.01, 0.022],
      [0.072, 0.022], [0.088, 0.036], [0.112, 0.03], [0.112, 0.08], [0.06, 0.08], [0.045, 0.064], [0.03, 0.08], GOAL];
    x.beginPath(); route.forEach((p, i) => { const q = P(p[0], p[1]); i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1]); }); x.stroke(); x.setLineDash([]);
    for (const h of holes) {
      const q = P(h[0], h[1]), rg = x.createRadialGradient(q[0], q[1], 0, q[0], q[1], HR * k);
      rg.addColorStop(0, '#000'); rg.addColorStop(0.75, '#100a05'); rg.addColorStop(1, '#5b3d1e');
      x.fillStyle = rg; x.beginPath(); x.arc(q[0], q[1], HR * k, 0, TAU); x.fill();
      x.fillStyle = '#7f1d1d'; x.font = 'bold 22px Segoe UI'; x.textAlign = 'center';
    }
    holes.forEach((h, i) => { const q = P(h[0], h[1]); x.fillStyle = 'rgba(80,20,20,.7)'; x.fillText(String(i + 1), q[0] + HR * k + 12, q[1] - HR * k); });
    const q = P(GOAL[0], GOAL[1]);
    x.fillStyle = '#000'; x.beginPath(); x.arc(q[0], q[1], GR * k, 0, TAU); x.fill();
    x.strokeStyle = '#16a34a'; x.lineWidth = 8; x.beginPath(); x.arc(q[0], q[1], GR * k + 8, 0, TAU); x.stroke();
    x.fillStyle = '#166534'; x.font = 'bold 30px Segoe UI'; x.fillText('GOAL', q[0] + 70, q[1] + 10);
    const sq = P(START[0], START[1]); x.fillStyle = 'rgba(30,64,175,.6)'; x.fillText('START', sq[0] + 72, sq[1] + 10);
    return c;
  }
  function build3(set) {
    const T3 = THREE, canvas = document.createElement('canvas');
    const renderer = new T3.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, alpha: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    const scene = new T3.Scene();
    const cam = new T3.PerspectiveCamera(38, 1.6, 0.01, 5);
    cam.position.set(0, 0.4, 0.27); cam.lookAt(0, -0.025, 0.004);
    scene.add(new T3.HemisphereLight(0xfff4e0, 0x403020, 1.1));
    const sun = new T3.DirectionalLight(0xffffff, 2.2); sun.position.set(-0.3, 0.6, 0.2); scene.add(sun);
    const tilt = new T3.Group(); scene.add(tilt);
    const tex = new T3.CanvasTexture(boardTexture(HOLES[set])); tex.colorSpace = T3.SRGBColorSpace; tex.anisotropy = 8;
    const wood = new T3.MeshStandardMaterial({ color: 0xb8875a, roughness: 0.75 });
    const top = new T3.Mesh(new T3.PlaneGeometry(BW, BD), new T3.MeshStandardMaterial({ map: tex, roughness: 0.8 }));
    top.rotation.x = -Math.PI / 2; tilt.add(top);
    const base = new T3.Mesh(new T3.BoxGeometry(BW, 0.012, BD), wood); base.position.y = -0.0061; tilt.add(base);
    const wallM = new T3.MeshStandardMaterial({ color: 0x9a6a3a, roughness: 0.6 });
    for (const w of WALLS) {
      const m = new T3.Mesh(new T3.BoxGeometry(w[2] - w[0], WH, w[3] - w[1]), wallM);
      m.position.set((w[0] + w[2]) / 2, WH / 2, (w[1] + w[3]) / 2); tilt.add(m);
    }
    const ball = new T3.Mesh(new T3.SphereGeometry(BR, 32, 20), new T3.MeshStandardMaterial({ color: 0xdfe6ee, metalness: 0.85, roughness: 0.18 }));
    tilt.add(ball);
    // the outer box the board sits in (does not tilt)
    const box = new T3.Mesh(new T3.BoxGeometry(BW + 0.05, 0.03, BD + 0.05), new T3.MeshStandardMaterial({ color: 0x6b4426, roughness: 0.7 }));
    box.position.y = -0.03; scene.add(box);
    const env = new T3.PMREMGenerator(renderer);                     // soft reflections for the steel ball
    const es = new T3.Scene(); es.background = new T3.Color(0x8899aa);
    const l1 = new T3.Mesh(new T3.SphereGeometry(1, 8, 8), new T3.MeshBasicMaterial({ color: 0xffffff, side: T3.BackSide }));
    es.add(l1); scene.environment = env.fromScene(es, 0.04).texture;
    return { renderer, scene, cam, tilt, ball, set, canvas };
  }

  G.register({
    idx: 3, name: 'Marble Maze', sub: '3-D tilt board: steer the ball home', knobs: ['tilt left / right', 'tilt away / towards'],
    icon: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h11M10 15h11M8 3v3"/><circle cx="17.5" cy="6" r="1.5"/><circle cx="6" cy="18" r="1.6" fill="currentColor"/>',
    desc: 'A wooden tilt maze. Knob A tilts the board left and right, knob B away from you and back. Roll the steel ball from START along the dotted line into the green GOAL hole without dropping it into any of the other holes. Real physics: a 12 mm steel ball, real gravity, bounces off the walls. You feel every wall hit as a tap, the ball’s weight leaning the board, and the ball rumbling as it rolls.',
    params: [
      { k: 'holes', label: 'Holes', type: 'choice', options: [{ v: 0, label: 'Easy (4)' }, { v: 1, label: 'Hard (12)' }], def: 0, restart: true },
      { k: 'turn', label: 'Knob turn for full tilt', min: 30, max: 270, step: 5, def: 110, unit: '°' },
      { k: 'tilt', label: 'Board tilt at full turn', min: 1, max: 8, step: 0.5, def: 3.5, unit: '°' },
      { k: 'taps', label: 'Wall hit taps', min: 0, max: 100, step: 1, def: 70, unit: '%' },
      { k: 'weight', label: 'Ball weight feel', min: 0, max: 100, step: 1, def: 40, unit: '%' },
      { k: 'roll', label: 'Rolling rumble', min: 0, max: 100, step: 1, def: 35, unit: '%' },
      { k: 'stiff', label: 'Knob stiffness', min: 0, max: 100, step: 1, def: 30, unit: '%' }],
    actions: [{ label: 'Ball back to start', fn: s => { s.ball = { x: START[0], z: START[1], vx: 0, vz: 0, y: 0, drop: 0 }; } }],
    create(P) {
      load3();
      return { ball: { x: START[0], z: START[1], vx: 0, vz: 0, y: 0, drop: 0 }, t: 0, falls: 0, run: 'go', set: P.holes ? 'hard' : 'easy',
               spin: [0, 0], roll: 0, tx: 0, tz: 0 };
    },
    step(s, dt, io) {
      const P = io.P, b = s.ball, span = d2r(P.turn), mt = d2r(P.tilt);
      s.tx = clamp(io.a / span, -1, 1) * mt; s.tz = clamp(-io.b / span, -1, 1) * mt;        // B clockwise = away
      if (s.run === 'done') return;
      if (s.run === 'go') s.t += dt;
      if (b.drop) {                                                   // falling into a hole
        b.drop += dt; b.y -= 0.2 * dt + 4 * b.drop * dt;
        if (b.drop > 1.1) {
          if (s.run === 'won') { s.run = 'done'; return; }
          Object.assign(b, { x: START[0], z: START[1], vx: 0, vz: 0, y: 0, drop: 0 });
        }
        return;
      }
      const holes = HOLES[s.set], ax = (5 / 7) * g0 * Math.sin(s.tx), az = (5 / 7) * g0 * Math.sin(s.tz);
      const n = Math.max(1, Math.ceil(dt / 0.001)), h = dt / n;
      let hitA = 0, hitB = 0, dirA = 1, dirB = 1;
      const pits = holes.map(q => [q[0], q[1], HR, false]).concat([[GOAL[0], GOAL[1], GR, true]]);
      for (let i = 0; i < n; i++) {
        let fx = ax, fz = az;
        // rim of a hole: once the ball's centre is over the hole it starts to tip in (pulled to the centre)
        for (const [hx, hz, r, goal] of pits) {
          const dx = b.x - hx, dz = b.z - hz, d = Math.hypot(dx, dz);
          if (d < r) {
            const pull = g0 * 0.6 * (r - d) / BR;
            fx -= pull * dx / (d || 1); fz -= pull * dz / (d || 1);
            if (d < 0.45 * r) {
              b.drop = 1e-6; b.vx = 0; b.vz = 0; b.x = hx; b.z = hz;
              if (goal) { s.run = 'won'; G.tap('A', 0.8, 60, 1); G.tap('B', 0.8, 60, 1); }
              else { s.falls++; G.buzz('A', 0.2, 35, 180); G.buzz('B', 0.2, 35, 180); G.tap('B', 0.7, 50, -1); }
              break;
            }
          }
        }
        if (b.drop) break;
        const sp = Math.hypot(b.vx, b.vz), rf = 0.035;                 // rolling friction (m/s²)
        if (sp > 1e-4) { fx -= rf * b.vx / sp; fz -= rf * b.vz / sp; }
        b.vx += fx * h; b.vz += fz * h;
        if (sp < 0.002 && Math.hypot(ax, az) < rf) { b.vx = 0; b.vz = 0; }
        b.x += b.vx * h; b.z += b.vz * h;
        for (const w of WALLS) {                                       // ball against a wall (box): push out, bounce
          const cx = clamp(b.x, w[0], w[2]), cz = clamp(b.z, w[1], w[3]), dx = b.x - cx, dz = b.z - cz, d = Math.hypot(dx, dz);
          if (d < BR && d > 1e-9) {
            const nx = dx / d, nz = dz / d, vn = b.vx * nx + b.vz * nz;
            b.x = cx + nx * BR; b.z = cz + nz * BR;
            if (vn < 0) {
              b.vx -= 1.35 * vn * nx; b.vz -= 1.35 * vn * nz;
              const vA = Math.abs(vn * nx), vB = Math.abs(vn * nz);
              if (vA > hitA) { hitA = vA; dirA = nx < 0 ? 1 : -1; }
              if (vB > hitB) { hitB = vB; dirB = nz < 0 ? -1 : 1; }
            }
          } else if (d <= 1e-9) { b.x = clamp(b.x, -BW / 2 + T + BR, BW / 2 - T - BR); b.z = clamp(b.z, -BD / 2 + T + BR, BD / 2 - T - BR); }
        }
      }
      const tp = P.taps / 100;
      if (hitA > 0.012 && tp > 0) G.tap('A', clamp(hitA / 0.3, 0.12, 1) * tp, 85, dirA);
      if (hitB > 0.012 && tp > 0) G.tap('B', clamp(hitB / 0.3, 0.12, 1) * tp, 85, dirB);
      s.roll = Math.hypot(b.vx, b.vz);
      s.spin[0] += b.vz / BR * dt; s.spin[1] -= b.vx / BR * dt;
    },
    draw(g, r, s, io) {
      const W = r.w - 16, H = r.h - 76, L = r.x + 8, top = r.y + 6, b = s.ball;
      if (THREE && !failed) {
        try {
          if (!R3 || R3.set !== s.set) { if (R3) R3.renderer.dispose(); R3 = build3(s.set); }
          const dpr = Math.min(2, window.devicePixelRatio || 1);
          if (R3.canvas.width !== Math.round(W * dpr) || R3.canvas.height !== Math.round(H * dpr)) { R3.renderer.setSize(W, H, false); R3.cam.aspect = W / H; R3.cam.updateProjectionMatrix(); }
          R3.tilt.rotation.set(s.tz, 0, -s.tx, 'XZY');
          R3.ball.position.set(b.x, BR + b.y, b.z);
          R3.ball.visible = b.y > -0.03;
          R3.ball.rotation.set(s.spin[0], 0, s.spin[1]);
          R3.renderer.render(R3.scene, R3.cam);
          g.drawImage(R3.canvas, L, top, W, H);
        } catch (e) { console.warn('Marble Maze 3-D failed, using the flat view', e); failed = true; }
      }
      if (!THREE || failed) {                                         // flat top view
        const k = Math.min(W / BW, H / BD) * 0.9, ox = L + W / 2, oy = top + H / 2, X = u => ox + u * k, Y = v => oy + v * k;
        g.fillStyle = '#c9a26c'; g.fillRect(X(-BW / 2), Y(-BD / 2), BW * k, BD * k);
        g.fillStyle = '#000'; for (const h of HOLES[s.set]) { g.beginPath(); g.arc(X(h[0]), Y(h[1]), HR * k, 0, TAU); g.fill(); }
        g.strokeStyle = '#16a34a'; g.lineWidth = 3; g.beginPath(); g.arc(X(GOAL[0]), Y(GOAL[1]), GR * k, 0, TAU); g.fill(); g.stroke();
        g.fillStyle = '#7c4a22'; for (const w of WALLS) g.fillRect(X(w[0]), Y(w[1]), (w[2] - w[0]) * k, (w[3] - w[1]) * k);
        if (b.y > -0.01) { g.fillStyle = '#e5e7eb'; g.beginPath(); g.arc(X(b.x), Y(b.z), BR * k, 0, TAU); g.fill(); }
        if (!failed) text(g, 'Loading 3-D view…', L + W / 2, top + 16, 12, COL.dim);
      }
      text(g, `Time ${s.t.toFixed(1)} s`, L + 14, top + 18, 14, '#e6ecf8', 'left', 700);
      text(g, `Drops ${s.falls}`, L + 14, top + 38, 14, s.falls ? COL.amber : COL.green, 'left', 700);
      text(g, `Tilt ${r2d(s.tx).toFixed(1)}° / ${r2d(s.tz).toFixed(1)}°`, L + W - 14, top + 18, 12, COL.dim, 'right', 700);
      if (s.run === 'done' || s.run === 'won' && b.drop > 0.5)
        G.banner(g, r, `Home in ${s.t.toFixed(1)} s, ${s.falls} drop${s.falls === 1 ? '' : 's'}`, 'New game to play again', COL.green);
    },
    feel(s, io) {
      const P = io.P, b = s.ball, span = d2r(P.turn), st = P.stiff / 100, wt = 0.1 * P.weight / 100;
      const A = { lo: -span, hi: span, wk: 0.8, f: 0.03 + 0.05 * st, c: 0.08 + 0.3 * st };
      const B = Object.assign({}, A);
      if (!b.drop && s.run === 'go') {
        A.bias = clamp(b.x / (BW / 2), -1, 1) * wt;                    // the ball's weight leans the board to its side
        B.bias = clamp(-b.z / (BD / 2), -1, 1) * wt;
        const rm = clamp(s.roll / 0.25, 0, 1) * 0.6 * P.roll / 100;
        if (rm > 0.02) { A.rum = B.rum = Math.round(rm * 50) / 50; A.rumHz = B.rumHz = Math.round(60 + 240 * clamp(s.roll / 0.4, 0, 1)); }
      }
      return [A, B];
    },
  });
})();
