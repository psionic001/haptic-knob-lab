'use strict';
// Plank Walk (6 Dec v0.6.3): a two-button handheld LCD game, an original design. Walkers stroll along a footpath
// that has four gaps in it, never looking down. You hold one plank and can slide it between the four gaps:
// be under each walker's feet as they step over a gap. Knob A = LEFT, knob B = RIGHT (a short twist either way is
// one press). Each gap crossed scores a point; three walkers in the hole and the game is over.
(() => {
  const G = window.HKG; if (!G || !G.lcd) return;
  const { clamp } = G, L = G.lcd;
  const N = 21, GAPS = [4, 8, 12, 16], X = k => 4 + k * 4.6, PATH_Y = 44;
  G.register({
    idx: 16, name: 'Plank Walk', sub: 'Handheld LCD: plug the gaps', knobs: ['LEFT button (twist)', 'RIGHT button (twist)'],
    icon: '<path d="M2 15h4M10 15h4M18 15h4"/><path d="M6 17h4" stroke-width="3"/><circle cx="16" cy="8" r="1.5"/><path d="M16 10v3"/>',
    desc: 'A handheld LCD game. Walkers stroll along a footpath with four gaps in it. Slide your plank under each walker as they reach a gap. The knobs are buttons: a short twist of knob A (either way) moves the plank left, knob B moves it right; you feel a click and the knob springs back. Every gap crossed scores; three walkers in the hole and it is game over. It speeds up as you score.',
    params: L.COMMON.slice(),
    create() { return { t: 0, acc: 0, pos: 0, ws: [], score: 0, miss: 0, run: 'play', fall: [], wait: 1 }; },
    step(s, dt, io) {
      const P = io.P, b = L.buttons(s, io);
      if (s.run !== 'play') return;
      s.t += dt;
      if (b.A && s.pos > 0) { s.pos--; L.beep(P.sound, 660, 30); }
      if (b.B && s.pos < 3) { s.pos++; L.beep(P.sound, 660, 30); }
      s.acc += dt; const T = L.tickLen(P, s.score) * 0.85;
      if (s.acc < T) return;
      s.acc -= T;
      s.fall = s.fall.filter(f => --f.n > 0);
      for (const w of s.ws) {
        w.k++;
        const gi = GAPS.indexOf(w.k);
        if (gi >= 0) {
          if (gi === s.pos) { s.score++; L.beep(P.sound, 1320, 50); G.tap('A', 0.25, 60, 1); G.tap('B', 0.25, 60, 1); }
          else { w.gone = true; s.miss++; s.fall.push({ gap: gi, n: 3 }); L.beep(P.sound, 200, 300); G.buzz('A', 0.12, 40, 250); G.buzz('B', 0.12, 40, 250); }
        }
        if (w.k >= N - 1) w.gone = true;
      }
      s.ws = s.ws.filter(w => !w.gone);
      if (s.miss >= 3) { s.run = 'over'; return; }
      if (--s.wait <= 0) {                                   // a new walker, at least two steps behind the last
        if (!s.ws.some(w => w.k < 2 || w.k % 4 === 0)) s.ws.push({ k: 0 }); else s.wait = 1;   // never two walkers reaching gaps on the same step
        s.wait = Math.max(2, 5 - Math.floor(s.score / 12)) + Math.floor(Math.random() * 3);
      }
    },
    draw(g, r, s) {
      const P = L.panel(g, r);
      // the footpath: slabs everywhere except the four gaps; ghost and lit walkers on every step
      for (let k = 0; k < N; k++) if (!GAPS.includes(k)) L.sprite(g, P, X(k), PATH_Y, true, gg => gg.fillRect(-2.3, 0, 4.6, 1.6));
      for (let k = 0; k < N; k++) {
        if (GAPS.includes(k)) continue;
        L.sprite(g, P, X(k), PATH_Y - 0.3, s.ws.some(w => w.k === k), gg => L.person(gg, false), 0.8);
      }
      // the four planks (one lit: yours), the worker holding it, and the fall sprites in each gap
      GAPS.forEach((k, i) => {
        L.sprite(g, P, X(k), PATH_Y, i === s.pos, gg => { gg.fillRect(-2.6, 0, 5.2, 1.6); gg.fillRect(-0.5, 1.6, 1, 4); gg.save(); gg.translate(0, 13.5); L.person(gg, true); gg.restore(); });
        L.sprite(g, P, X(k), PATH_Y + 10, s.fall.some(f => f.gap === i), gg => { gg.save(); gg.rotate(Math.PI); L.person(gg, true); gg.restore(); }, 0.8);
      });
      L.number(g, P, s.score, 96, 4, 7, 3);
      L.lives(g, P, s.miss, 6, 6);
      L.text(g, P, 'GAME OVER', 50, 24, 6, s.run === 'over');
      if (s.run === 'over') G.banner(g, r, `Game over: ${s.score} gaps crossed`, 'New game to play again', G.COL.amber);
    },
    feel(s) { return L.feel(s); },
  });
})();
