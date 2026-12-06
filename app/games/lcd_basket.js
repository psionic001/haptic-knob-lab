'use strict';
// Ball Basket (6 Dec v0.6.3, psionic001: "catch (when basket is full I need to rush to the side to dump the basket of
// balls or they overflow)"): a two-button handheld LCD game, an original design. Balls roll down four chutes.
// Catch them in your basket; it holds five. Points only count once you empty the basket into a bin at either
// edge, so run to the side when it is full: a ball landing in a full basket overflows (a miss), and so does a
// dropped ball. Knob A = LEFT, knob B = RIGHT (a short twist either way is one press). Three misses: game over.
(() => {
  const G = window.HKG; if (!G || !G.lcd) return;
  const { TAU, clamp } = G, L = G.lcd;
  const XS = [8, 27, 43, 59, 75, 92], ROWS = 5, CAP = 5, Y0 = 14, DY = 7.5;      // basket spots: 0 and 5 are the bins
  G.register({
    idx: 17, name: 'Ball Basket', sub: 'Handheld LCD: catch, then dump', knobs: ['LEFT button (twist)', 'RIGHT button (twist)'],
    icon: '<circle cx="9" cy="5" r="1.5"/><circle cx="15" cy="9" r="1.5"/><path d="M6 14h12l-2 6H8z"/><path d="M2 20v-5M22 20v-5"/>',
    desc: 'A handheld LCD game. Balls roll down four chutes: catch them in your basket. It holds five, and the points only count when you empty it into a bin at either side, so rush to the edge when it is full. A ball landing in a full basket overflows, and a dropped ball is lost: three misses and it is game over. The knobs are buttons: a short twist of knob A (either way) moves left, knob B moves right; you feel a click and the knob springs back.',
    params: L.COMMON.slice(),
    create() { return { t: 0, acc: 0, pos: 2, n: 0, bs: [], score: 0, miss: 0, run: 'play', spill: 0, dumpT: 0, wait: 1 }; },
    step(s, dt, io) {
      const P = io.P, b = L.buttons(s, io);
      if (s.run !== 'play') return;
      s.t += dt; s.dumpT = Math.max(0, s.dumpT - dt);
      if (b.A && s.pos > 0) { s.pos--; L.beep(P.sound, 660, 30); }
      if (b.B && s.pos < 5) { s.pos++; L.beep(P.sound, 660, 30); }
      if ((s.pos === 0 || s.pos === 5) && s.n > 0) {          // tip the basket into the bin: the balls score now
        s.score += s.n + (s.n === CAP ? 2 : 0); s.n = 0; s.dumpT = 0.5; s.dumpAt = s.pos;
        L.beep(P.sound, 1568, 120); G.tap('A', 0.35, 60, 1); G.tap('B', 0.35, 60, 1);
      }
      s.acc += dt; const T = L.tickLen(P, s.score) * 0.9;
      if (s.acc < T) return;
      s.acc -= T;
      s.spill = Math.max(0, s.spill - 1);
      for (const ball of s.bs) {
        ball.k++;
        if (ball.k >= ROWS) {
          ball.done = true;
          if (s.pos === ball.col + 1 && s.n < CAP) { s.n++; L.beep(P.sound, 1046, 40); G.tap(ball.col < 2 ? 'A' : 'B', 0.2, 60, -1); }
          else { s.miss++; s.spill = 2; s.spillAt = ball.col + 1; L.beep(P.sound, 196, 300); G.buzz('A', 0.12, 40, 250); G.buzz('B', 0.12, 40, 250); }
        }
      }
      s.bs = s.bs.filter(x => !x.done);
      if (s.miss >= 3) { s.run = 'over'; return; }
      if (--s.wait <= 0) {
        if (!s.bs.some(x => x.k === 0)) s.bs.push({ col: Math.floor(Math.random() * 4), k: 0 });
        s.wait = Math.max(1, 3 - Math.floor(s.score / 20)) + (Math.random() < 0.35 ? 1 : 0);
      }
    },
    draw(g, r, s) {
      const P = L.panel(g, r);
      // chutes with ghost and lit balls, the bins at each side, and a basket at every spot (one lit)
      for (let c = 0; c < 4; c++) {
        L.sprite(g, P, XS[c + 1], Y0 - 6, true, gg => { gg.fillRect(-4, 0, 8, 1); });
        for (let k = 0; k < ROWS; k++) L.sprite(g, P, XS[c + 1] + (k % 2 ? 1.5 : -1.5), Y0 + k * DY, s.bs.some(x => x.col === c && x.k === k), gg => { gg.beginPath(); gg.arc(0, 0, 2.1, 0, TAU); gg.fill(); });
      }
      for (const i of [0, 5]) {
        L.sprite(g, P, XS[i], 60, true, gg => { gg.fillRect(-5, -6, 1, 7); gg.fillRect(4, -6, 1, 7); gg.fillRect(-5, 0, 10, 1); });
        L.sprite(g, P, XS[i], 49, s.dumpT > 0 && s.dumpAt === i, gg => { for (const a of [-2, 0, 2]) { gg.beginPath(); gg.arc(a, a === 0 ? -2 : 0, 1.4, 0, TAU); gg.fill(); } });
      }
      for (let i = 0; i < 6; i++) {
        const on = i === s.pos;
        L.sprite(g, P, XS[i], 58, on, gg => {
          gg.save(); gg.translate(0, 3); L.person(gg, true); gg.restore();
          gg.beginPath(); gg.moveTo(-5, -9); gg.lineTo(5, -9); gg.lineTo(3.5, -5); gg.lineTo(-3.5, -5); gg.closePath(); gg.fill();
        }, 0.9);
        if (i > 0 && i < 5) L.sprite(g, P, XS[i], 46, s.spill > 0 && s.spillAt === i, gg => { for (const a of [-3, 0, 3]) { gg.beginPath(); gg.arc(a, Math.abs(a) * 0.6, 1.2, 0, TAU); gg.fill(); } });
      }
      // the balls in the basket (five segments along the bottom edge) and FULL at the top, so you know when to run
      for (let i = 0; i < CAP; i++) L.sprite(g, P, 38 + i * 6, 66, i < s.n, gg => { gg.beginPath(); gg.arc(0, 0, 1.8, 0, TAU); gg.fill(); });
      L.text(g, P, 'FULL - DUMP!', 50, 3.5, 4, s.n >= CAP);
      L.number(g, P, s.score, 96, 2, 6, 3);
      L.lives(g, P, s.miss, 5, 5);
      L.text(g, P, 'GAME OVER', 50, 30, 6, s.run === 'over');
      if (s.run === 'over') G.banner(g, r, `Game over: ${s.score} points`, 'New game to play again', G.COL.amber);
    },
    feel(s) { return L.feel(s); },
  });
})();
