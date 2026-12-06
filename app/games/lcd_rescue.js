'use strict';
// Sky Drop Rescue (6 Dec v0.6.3): a two-button handheld LCD game, an original design. Parachutists leave a
// helicopter and drift down one of three lanes (each a different length, swaying left and right). Row the rescue
// boat between the three catch spots to pick each one up as they reach the water. Knob A = LEFT, knob B = RIGHT
// (a short twist either way is one press). Three misses and the game is over. It speeds up as the score grows.
(() => {
  const G = window.HKG; if (!G || !G.lcd) return;
  const { TAU, clamp } = G, L = G.lcd;
  const BOAT = [32, 52, 72], STEPS = [5, 6, 7];
  const lanePos = (lane, k) => {                         // step k of lane: from the helicopter down to the water
    const n = STEPS[lane], u = k / (n - 1), x0 = 12 + 14 * lane, y0 = 17, x1 = BOAT[lane], y1 = 52;
    return [x0 + (x1 - x0) * u + (k % 2 ? 2 : -2) * (1 - u * 0.5), y0 + (y1 - y0) * u];
  };
  G.register({
    idx: 15, name: 'Sky Drop Rescue', sub: 'Handheld LCD: catch the jumpers', knobs: ['LEFT button (twist)', 'RIGHT button (twist)'],
    icon: '<path d="M6 9a6 6 0 0 1 12 0z"/><path d="M6 9l6 6 6-6M12 15v3"/><path d="M4 21h16l-2-2H6z"/>',
    desc: 'A handheld LCD game. Parachutists jump from the helicopter and drift down three lanes. Move the rescue boat under each one as it reaches the water. The knobs are buttons: give knob A a short twist (either way) to move left, knob B to move right. You feel a click on each press and the knob springs back. Three misses and it is game over; it gets faster as you score.',
    params: L.COMMON.slice(),
    create() { return { t: 0, acc: 0, pos: 1, js: [], score: 0, miss: 0, run: 'play', splash: [], wait: 1 }; },
    step(s, dt, io) {
      const P = io.P, b = L.buttons(s, io);
      if (s.run !== 'play') return;
      s.t += dt;
      if (b.A && s.pos > 0) { s.pos--; L.beep(P.sound, 660, 30); }
      if (b.B && s.pos < 2) { s.pos++; L.beep(P.sound, 660, 30); }
      s.acc += dt; const T = L.tickLen(P, s.score);
      if (s.acc < T) return;
      s.acc -= T;
      s.splash = s.splash.filter(x => --x.n > 0);
      for (const j of s.js) j.k++;
      for (const j of s.js) if (j.k >= STEPS[j.lane] - 1) {
        j.done = true;
        if (s.pos === j.lane) { s.score++; L.beep(P.sound, 1320, 60); G.tap('A', 0.3, 60, 1); G.tap('B', 0.3, 60, 1); }
        else { s.miss++; s.splash.push({ lane: j.lane, n: 3 }); L.beep(P.sound, 220, 250); G.buzz('A', 0.12, 40, 250); G.buzz('B', 0.12, 40, 250); }
      }
      s.js = s.js.filter(j => !j.done);
      if (s.miss >= 3) { s.run = 'over'; return; }
      // a new jumper now and then: never two on the same step, more often as the score grows
      if (--s.wait <= 0) {
        const lane = Math.floor(Math.random() * 3);
        if (!s.js.some(j => j.k === 0)) { s.js.push({ lane, k: 0 }); L.beep(P.sound, 990, 20); }
        s.wait = Math.max(1, 3 - Math.floor(s.score / 15)) + (Math.random() < 0.4 ? 1 : 0);
      }
    },
    draw(g, r, s, io) {
      const P = L.panel(g, r);
      // helicopter (always lit), water line, ghost and lit jumpers, ghost and lit boats
      L.sprite(g, P, 10, 9, true, gg => { gg.fillRect(-6, -1, 10, 4); gg.fillRect(4, 0, 7, 1.2); gg.fillRect(-8, -3, 16, 0.8); gg.fillRect(-0.5, -3, 1, 2); gg.fillRect(-4, 3, 7, 0.8); });
      for (let x = 2; x < 98; x += 6) L.sprite(g, P, x, 60, true, gg => { gg.beginPath(); gg.arc(1.5, 0, 1.5, Math.PI, TAU); gg.stroke(); }, 1);
      for (let lane = 0; lane < 3; lane++) for (let k = 1; k < STEPS[lane] - 1; k++) {
        const [x, y] = lanePos(lane, k), on = s.js.some(j => j.lane === lane && j.k === k);
        L.sprite(g, P, x, y, on, gg => { gg.beginPath(); gg.arc(0, -9.5, 3.6, Math.PI, TAU); gg.fill(); gg.fillRect(-3.4, -9.6, 0.4, 3); gg.fillRect(3, -9.6, 0.4, 3); L.person(gg, true); }, 0.75);
      }
      for (let i = 0; i < 3; i++) {
        L.sprite(g, P, BOAT[i], 57, i === s.pos, gg => { gg.beginPath(); gg.moveTo(-7, -2); gg.lineTo(7, -2); gg.lineTo(5, 1.5); gg.lineTo(-5, 1.5); gg.closePath(); gg.fill(); gg.save(); gg.translate(0, -3); L.person(gg, false); gg.restore(); }, 0.9);
        L.sprite(g, P, BOAT[i], 52, s.splash.some(x => x.lane === i), gg => { for (const a of [-1, 0, 1]) { gg.beginPath(); gg.arc(a * 2.5, 0, 1, 0, TAU); gg.fill(); } }, 1);
      }
      L.number(g, P, s.score, 96, 4, 7, 3);
      L.lives(g, P, s.miss, 72, 20);
      L.text(g, P, 'GAME OVER', 50, 34, 6, s.run === 'over');
      if (s.run === 'over') G.banner(g, r, `Game over: ${s.score} rescued`, 'New game to play again', G.COL.amber);
    },
    feel(s) { return L.feel(s); },
  });
})();
