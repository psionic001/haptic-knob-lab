// Show/Hide button on a collapsible panel header (Safety, Drive link)
function setFold(btn, open) {
  btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  btn.classList.toggle('closed', !open);
  btn.querySelector('.fold-txt').textContent = open ? 'Hide' : 'Show';
  btn.title = open ? 'Click to collapse this panel' : 'Click to expand this panel';
}
'use strict';
/* Haptic Knob Lab - user interface and simulator loop */
(() => {
  const { springFullDeg, C, MODES, MODE_BY_ID, SING_PARAMS, SING_MODES, Controller, SimMotor, Pair, modeTorque,
          clamp, lerp, d2r, r2d, toRpm, fromRpm, TAU } = HK;

  const ctl = new Controller();
  const sim = new SimMotor();
  // v0.4.0 Two knob demo: knob B (its own Controller and simulated motor) and the Pair that links them
  const ctl2 = new Controller();
  const sim2 = new SimMotor();
  const pair = new Pair(ctl, ctl2);
  // Live link hooks. live.js fills these in when the live server is running; otherwise the
  // page is the simulator exactly as before.
  const bridge = { active: () => false, drive: () => false, send: () => {}, frame: null,
                   label: null, statusOverride: null, hint: null };
  const STORE = 'haptic-knob-lab-v1';
  // v0.6.0 Games (psionic001, 5 Dec): app/games/*.js fill these in (the game list, drawing, settings panel)
  const GAME = { items: [], draw: null, panel: null, desc: () => '', knobCentre: null, onSelect: null };
  const isGame = () => ctl.mode === 'pair' && ctl.params.pair.kind === 5;

  const COL = { teal: '#2dd4bf', violet: '#a78bfa', amber: '#f59e0b', red: '#ef4444', green: '#22c55e',
                blue: '#60a5fa', dim: '#8b98b8', line: '#22304f', text: '#e6ecf8' };

  const ICONS = {
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/><path d="M12 3v1.5M21 12h-1.5M12 21v-1.5M3 12h1.5"/>',
    metro: '<path d="M8 3h8l3.5 18h-15z"/><path d="M12 17l4-11"/><circle cx="14.6" cy="9.8" r="1.4"/><path d="M6 17h12"/>',
    free: '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 8 8"/><path d="M20 12l-2-3M20 12l2-3"/>',
    setpos: '<circle cx="12" cy="12" r="7"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/><circle cx="12" cy="12" r="1.5"/>',
    drag: '<path d="M3 8c3-2 6 2 9 0s6-2 9 0M3 13c3-2 6 2 9 0s6-2 9 0M3 18c3-2 6 2 9 0s6-2 9 0"/>',
    nonnewt: '<path d="M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z"/><path d="M9 15h6"/>',
    spring: '<path d="M3 12h3l2-6 3 12 3-12 3 12 2-6h2"/>',
    pid: '<path d="M3 19h18M3 5v14"/><path d="M5 16c3-10 5-10 7-4s4 5 9 0"/>',
    notch: '<circle cx="12" cy="12" r="5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/>',
    switch: '<circle cx="12" cy="12" r="5"/><path d="M12 12l3-3"/><circle cx="12" cy="3" r="1"/><circle cx="21" cy="12" r="1"/><circle cx="12" cy="21" r="1"/><circle cx="3" cy="12" r="1"/>',
    endstop: '<path d="M4 4v16M20 4v16M8 12h8"/><path d="M8 12l2-2M8 12l2 2M16 12l-2-2M16 12l-2 2"/>',
    ratchet: '<path d="M12 3l7.8 4.5v9L12 21l-7.8-4.5v-9z"/><circle cx="12" cy="12" r="3.5"/>',
    magnet: '<path d="M5 4v8a7 7 0 0 0 14 0V4"/><path d="M5 8h4M15 8h4M9 4v8a3 3 0 0 0 6 0V4"/>',
    texture: '<circle cx="6" cy="6" r="1.2"/><circle cx="12" cy="7" r="1.6"/><circle cx="18" cy="5" r="1"/><circle cx="7" cy="12" r="1.6"/><circle cx="13" cy="13" r="1"/><circle cx="18" cy="11" r="1.6"/><circle cx="5" cy="18" r="1"/><circle cx="11" cy="18" r="1.6"/><circle cx="17" cy="18" r="1.2"/>',
    choc: '<circle cx="12" cy="13" r="8"/><path d="M12 13V5M12 13l6.9 4M12 13l-6.9 4"/><path d="M10.5 1.5h3L12 5z"/>',
    flywheel: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2"/><path d="M12 3v7M12 14v7M3 12h7M14 12h7"/>',
    // 3 Dec: icons for the six modes that had none
    drone: '<rect x="10" y="10" width="4" height="4" rx="1"/><path d="M10 10L7 7M14 10l3-3M10 14l-3 3M14 14l3 3"/><circle cx="5.5" cy="5.5" r="2.5"/><circle cx="18.5" cy="5.5" r="2.5"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/>',
    menu: '<path d="M10 6h10M10 12h10M10 18h10"/><path d="M3 9.5l4 2.5-4 2.5z"/>',
    radio: '<rect x="3" y="8" width="18" height="12" rx="2"/><path d="M7 8l10-5"/><circle cx="15.5" cy="14" r="3"/><path d="M6.5 12h3.5M6.5 14.5h3.5M6.5 17h3.5"/>',
    bungee: '<path d="M3 4v16M21 4v16"/><path d="M3 9c3 9 15 9 18 0"/>',
    latch: '<rect x="3" y="3" width="11" height="18" rx="1"/><path d="M14 9h3l2 3-2 3h-3"/><circle cx="11" cy="12" r="1"/>',
    drawer: '<rect x="3" y="5" width="18" height="14" rx="1.5"/><path d="M3 12h18M10 8.5h4M10 15.5h4"/>',
    backlash: '<path d="M15.1 14.5 L16.5 15.2 L16.2 16.7 L14.6 16.7 L14.0 17.8 L14.8 19.1 L13.6 20.2 L12.4 19.3 L11.2 19.8 L11.0 21.3 L9.5 21.5 L9.0 20.1 L7.8 19.8 L6.7 20.9 L5.4 20.2 L5.8 18.7 L5.0 17.8 L3.5 18.1 L2.8 16.7 L4.0 15.7 L3.9 14.5 L2.5 13.8 L2.8 12.3 L4.4 12.3 L5.0 11.2 L4.2 9.9 L5.4 8.8 L6.6 9.7 L7.8 9.2 L8.0 7.7 L9.5 7.5 L10.0 8.9 L11.2 9.2 L12.3 8.1 L13.6 8.8 L13.2 10.3 L14.0 11.2 L15.5 10.9 L16.2 12.3 L15.0 13.3z"/><circle cx="9.5" cy="14.5" r="1.6"/><path d="M19.7 7.9 L19.0 9.0 L17.7 8.5 L17.9 7.2 L17.2 6.4 L15.9 6.5 L15.4 5.1 L16.6 4.5 L16.8 3.5 L15.9 2.5 L16.7 1.3 L17.9 1.8 L18.8 1.3 L19.0 0.0 L20.4 -0.1 L20.7 1.2"/>',
    safe: '<rect x="3" y="3" width="18" height="16" rx="2"/><circle cx="12" cy="11" r="4"/><path d="M12 7v1.5M12 11l2.2-1.5"/><path d="M6 19v2M18 19v2"/>',
    pair1: '<circle cx="6" cy="6" r="2.5"/><path d="M6 8.5V20M6 15h2.5M6 18h2.5"/><circle cx="18" cy="6" r="2.5"/><path d="M18 8.5V20M18 15h-2.5M18 18h-2.5"/>',
    pair2: '<path d="M6 12h12"/><path d="M2 12l4-3v6zM22 12l-4-3v6z"/><path d="M12 8.5v7"/>',
    pair3: '<path d="M3 20h8M7 20v-5l5-6 5 3"/><circle cx="7" cy="15" r="1.3"/><circle cx="12" cy="9" r="1.3"/><path d="M17 12l3.5 2M17 12l1.5-3.5"/>',
    pair4: '<rect x="2.5" y="4" width="19" height="15" rx="2"/><circle cx="8" cy="11.5" r="3"/><circle cx="16" cy="11.5" r="3"/><path d="M8 8.5v1.5M16 8.5v1.5M6 19v2M18 19v2"/>',
    pair: '<circle cx="6.5" cy="12" r="4.5"/><circle cx="17.5" cy="12" r="4.5"/><path d="M6.5 12V8.5M17.5 12V8.5M11 12h2"/>',
  };
  const LIMITABLE = new Set(['notch', 'switch', 'endstop', 'magnet', 'ratchet', 'texture', 'spring', 'menu', 'radio', 'bungee', 'safe']);
  const svg = id => `<svg viewBox="0 0 24 24">${ICONS[id]}</svg>`;

  // ---------------- Persistence ----------------
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(STORE) || 'null');
      if (!s) return;
      if (typeof s.capPct === 'number') ctl.setCap(s.capPct);
      if (typeof s.tripRpm === 'number') ctl.tripRpm = clamp(s.tripRpm, 100, 600);
      if (typeof s.selfRpm === 'number') ctl.selfRpm = s.selfRpm === 60 ? 120 : clamp(s.selfRpm, 20, 300);   // 60 was the old default
      if (s.params) for (const m of MODES) if (s.params[m.id]) for (const p of m.params) {
        const v = s.params[m.id][p.k];
        if (typeof v === 'number') ctl.params[m.id][p.k] = p.type === 'choice' ? v : clamp(v, p.min, p.max);
      }
      if (s.sing) for (const p of SING_PARAMS) if (typeof s.sing[p.k] === 'number') ctl.sing[p.k] = s.sing[p.k];
      if (s.mode && MODE_BY_ID[s.mode]) ctl.mode = s.mode;
    } catch (e) { /* ignore a damaged store */ }
  }
  let saveTimer = 0;
  function settingsPayload() {
    return { cmd: 'settings', capUnlock: !!ctl.capUnlocked, capPct: ctl.capPct, tripRpm: ctl.tripRpm, selfRpm: ctl.selfRpm, grip: gripObj.grip,
             params: ctl.params, sing: Object.assign({}, ctl.sing) };
  }
  let pushTimer = 0;
  function save() {
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => bridge.send(settingsPayload()), 60);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => localStorage.setItem(STORE, JSON.stringify({
      capPct: ctl.capPct, tripRpm: ctl.tripRpm, selfRpm: ctl.selfRpm, grip: gripObj.grip, params: ctl.params, mode: ctl.mode,
      sing: Object.fromEntries(SING_PARAMS.map(p => [p.k, ctl.sing[p.k]])),
    })), 300);
  }
  load();

  // ---------------- Controls ----------------
  const $ = id => document.getElementById(id);
  const fmtVal = (p, v) => p.type === 'choice' ? '' :
    (Number.isInteger(p.step) ? Math.round(v) : v.toFixed(p.step < 0.1 ? 2 : 1)) + (p.unit || '');

  function buildParam(host, p, obj, onChange, fill) {
    const wrap = document.createElement('div');
    wrap.className = 'param';
    if (p.type === 'choice') {
      wrap.innerHTML = `<div class="row"><label>${p.label}</label></div><div class="seg"></div>`;
      const seg = wrap.querySelector('.seg');
      for (const o of p.options) {
        const b = document.createElement('button');
        b.textContent = o.label;
        b.className = obj[p.k] === o.v ? 'on' : '';
        b.onclick = () => { obj[p.k] = o.v; [...seg.children].forEach(c => c.classList.remove('on')); b.classList.add('on'); onChange(); };
        seg.appendChild(b);
      }
    } else {
      wrap.innerHTML = `<div class="row"><label>${p.label}</label><span class="val"></span></div>
        <input type="range" min="${p.min}" max="${p.max}" step="${p.step}">`;
      const r = wrap.querySelector('input'), val = wrap.querySelector('.val');
      const show = () => {
        val.textContent = p.show ? p.show(+r.value) : fmtVal(p, +r.value);
        r.style.setProperty('--pct', ((r.value - p.min) / (p.max - p.min) * 100) + '%');
        if (fill) r.style.setProperty('--fill', fill);
      };
      r.value = obj[p.k];
      show();
      r.oninput = () => { obj[p.k] = +r.value; show(); onChange(); };
      r.addEventListener('keydown', e => { if (e.code === 'Space') { e.preventDefault(); doStop(); } });
    }
    host.appendChild(wrap);
  }

  // Mode list (3 Dec, psionic001: "Left menu should have One knob demo and 2 knob demo. Click 1 knob and it will
  // expand. Click 2 knob and it will collapse 1 knob and expand 2 knob"). The two-knob demos are menu items here,
  // not tabs on the right panel.
  const modeList = $('modeList');
  const PAIR_ITEMS = [
    { kind: 0, name: 'Linked shaft', sub: 'Turn one, the other follows' },
    { kind: 1, name: 'Two-key launch', sub: 'Both keys at once' },
    { kind: 2, name: 'Tug of war', sub: 'Pull against a friend' },
    { kind: 3, name: 'Remote surgery', sub: 'Feel what the robot touches' },
    { kind: 4, name: 'Two-person safe', sub: 'Two dials, one lock' }];
  const pairItemName = k => (PAIR_ITEMS.find(x => x.kind === k) || PAIR_ITEMS[0]).name;
  const groups = {};
  let groupsTouched = false;     // once the user opens/closes a group, mode changes never re-open one
  function makeGroup(key, title) {
    const head = document.createElement('button');
    head.className = 'mode-group'; head.dataset.group = key;
    head.innerHTML = `<span class="chev">▸</span><b>${title}</b>`;
    const body = document.createElement('div');
    body.className = 'mode-group-body';
    // 5 Dec (psionic001: "Make the parent menus ... all collapsible too even when on that parent category"): a click on
    // the open group closes it; a click on a closed one opens it and closes the others
    head.onclick = () => { groupsTouched = true; openGroup(groups[key].open ? null : key); };
    modeList.appendChild(head); modeList.appendChild(body);
    groups[key] = { head, body, open: false };
    return body;
  }
  function openGroup(key) {
    for (const [k, g] of Object.entries(groups)) {
      g.open = k === key;
      g.body.hidden = !g.open;
      g.head.classList.toggle('open', g.open);
      g.head.querySelector('.chev').textContent = g.open ? '▾' : '▸';
    }
  }
  const modeButton = (host, id, name, sub, n, onclick, kind, icon) => {
    const b = document.createElement('button');
    b.className = 'mode-btn';
    b.dataset.id = id;
    if (kind !== undefined) b.dataset.kind = kind;
    b.innerHTML = `<span class="ic">${svg(icon || id)}</span><span><b>${name}</b><span class="s">${sub}</span></span><span class="num">${n}</span>`;
    b.onclick = onclick;
    host.appendChild(b);
  };
  const oneBody = makeGroup('one', 'One knob demo'), twoBody = makeGroup('two', 'Two knob demo');
  const respBody = makeGroup('resp', 'Responsive');   // v0.5.0 (psionic001, 5 Dec): the knob moves to outside data
  MODES.filter(m => m.id !== 'pair' && m.group !== 'resp').forEach((m, i) => modeButton(oneBody, m.id, m.name, m.sub, i + 1, () => selectMode(m.id)));
  MODES.filter(m => m.group === 'resp').forEach((m, i) => modeButton(respBody, m.id, m.name, m.sub, i + 1, () => selectMode(m.id)));
  PAIR_ITEMS.forEach((it, i) => modeButton(twoBody, 'pair', it.name, it.sub, i + 1, () => {
    ctl.params.pair.kind = it.kind;
    if (ctl.mode === 'pair') { renderModePanel(); save(); } else selectMode('pair');
  }, it.kind, it.kind ? 'pair' + it.kind : 'pair'));

  // v0.6.0 Games (psionic001, 5 Dec): its own group, filled in by app/games/core.js (GAME.items)
  const gamesBody = makeGroup('games', 'Games');
  function selectGame(i) {
    ctl.params.pair.kind = 5; ctl.params.pair.game = i;
    if (GAME.onSelect) GAME.onSelect(i);
    if (ctl.mode === 'pair') { renderModePanel(); save(); } else selectMode('pair');
  }
  function buildGamesMenu() {
    gamesBody.innerHTML = '';
    GAME.items.forEach((it, i) => modeButton(gamesBody, 'pair', it.name, it.sub, i + 1, () => selectGame(it.idx), 'g' + it.idx,
      ICONS['game' + it.idx] ? 'game' + it.idx : 'pair'));
    renderModePanel();
  }

  // v0.5.0 Clock / Metronome: the simulator's time lined up with the PC clock (seconds of the day)
  const daySec = () => (Date.now() / 1000) % 86400;
  function syncClock() { ctl.setClock(daySec()); }

  function selectMode(id) {
    // v0.4.0: a live session is either one drive or the Two knob demo's two drives
    // (3 Dec) two drives connected: one-knob modes run on knob A (knob B gets no torque)
    if (bridge.active() && bridge.twoKnob && id === 'pair' && !bridge.twoKnob()) {
      flash('Two knob demo: Disconnect, then Start again (it needs two drives)');
      return;
    }
    if (bridge.active() && bridge.twoKnob && bridge.twoKnob() && id !== 'pair' && ctl.mode === 'pair')
      flash('Two drives connected: this mode runs on knob A; knob B has no torque');
    if (id !== 'pair' && ctl.mode === 'pair') { ctl2.stop(); sim2.hand.held = false; }
    ctl.setMode(id);
    syncClock();
    bridge.send({ cmd: 'mode', mode: id });
    history.length = 0;
    renderModePanel();
    save();
  }

  function renderModePanel() {
    const m = MODE_BY_ID[ctl.mode];
    const kindNow = ctl.params.pair.kind;
    const game = isGame(), gi = ctl.params.pair.game;
    const key = m.id !== 'pair' ? undefined : game ? 'g' + gi : String(kindNow);
    modeList.querySelectorAll('.mode-btn').forEach(b => b.classList.toggle('active', b.dataset.id === m.id
      && (b.dataset.kind === undefined || b.dataset.kind === key)));
    if (!groupsTouched && !Object.values(groups).some(g => g.open))
      openGroup(m.id === 'pair' ? (game ? 'games' : 'two') : m.group === 'resp' ? 'resp' : 'one');
    $('modeIcon').innerHTML = svg(game ? (ICONS['game' + gi] ? 'game' + gi : 'pair') : m.id === 'pair' && ctl.params.pair.kind ? 'pair' + ctl.params.pair.kind : m.id);
    $('modeName').textContent = game ? 'Games · ' + (HK.GAME_NAMES[gi] || '') : m.id === 'pair' ? 'Two knob demo · ' + pairItemName(kindNow) : m.name;
    $('modeDesc').textContent = game ? GAME.desc(gi) : m.desc;
    const host = $('modeParams'); host.innerHTML = '';
    const pv = ctl.params[m.id];
    for (const p of m.params) {
      if (p.for && !p.for.includes(pv.kind)) continue;     // v0.4.0: only the sliders of the chosen demo
      if (m.id === 'pair' && (p.k === 'kind' || p.k === 'game')) continue;   // (3 Dec) chosen in the left menu, not here
      buildParam(host, p, pv, p.k === 'kind' ? () => { save(); renderModePanel(); } : save);
    }
    if (!m.params.length) host.innerHTML = '<div class="note">No settings. Use this to feel the bare motor.</div>';
    if (game && GAME.panel) GAME.panel(host, gi);          // v0.6.0: the game's own settings and buttons
    const acts = $('modeActions'); acts.innerHTML = '';
    if (m.actions && m.actions.includes('set')) {
      const b = document.createElement('button'); b.className = 'btn btn-set';
      b.textContent = 'SET ZERO HERE';
      if (m.id === 'pair') {
        // v0.4.0 (psionic001, 2 Dec: "Zero both knobs needs to unlock both and allow turning to the set position,
        // then press to lock/sync them again"). First press: no torque on either knob. Second press: both zeros
        // where the knobs are now, linked again. The label follows the state (see pairZeroLabel).
        b.id = 'pairZeroBtn'; b.textContent = pairZeroLabel();
        b.onclick = () => {
          if (!pair.ps.free) {
            pair.setFree(true); bridge.send({ cmd: 'pairFree', on: true });
            flash('Unlocked: turn both knobs to their start, then press LOCK BOTH HERE');
          } else {
            pair.setZero(); bridge.send({ cmd: 'zero' }); flash('Locked: zero set on both knobs');
          }
          b.textContent = pairZeroLabel();
        };
      } else b.onclick = () => { ctl.setZero(); bridge.send({ cmd: 'zero' }); flash('Zero set'); };
      acts.appendChild(b);
    }
    if (m.actions && m.actions.includes('newNut')) {
      const b = document.createElement('button'); b.className = 'btn btn-ghost'; b.textContent = 'New nut';
      b.onclick = () => { ctl.newNut(); bridge.send({ cmd: 'newNut' }); flash('Fresh nut: tension back to the start'); };
      acts.appendChild(b);
    }
    if (m.actions && m.actions.includes('resetI')) {
      const b = document.createElement('button'); b.className = 'btn btn-ghost'; b.textContent = 'Reset I';
      b.onclick = () => { ctl.resetI(); bridge.send({ cmd: 'resetI' }); };
      acts.appendChild(b);
    }
    if (m.actions && m.actions.includes('lock')) {
      const b = document.createElement('button'); b.className = 'btn btn-ghost'; b.textContent = 'Lock (start again)';
      b.onclick = () => lockSafeNow();
      acts.appendChild(b);
    }
    // 5 Dec (psionic001: "sing should only appear for the modes it's available for"): the card is hidden elsewhere
    document.querySelector('.sing-card').style.display = SING_MODES.has(m.id) ? '' : 'none';
    $('singNA').hidden = !(SING_MODES.has(m.id) && ctl.spd && C.SPEED_MODES.includes(m.id));
    $('limitNote').hidden = !LIMITABLE.has(m.id);
    $('feelTitle').textContent = feelTitle(m.id);
  }

  // Sing panel
  for (const p of SING_PARAMS) buildParam($('singParams'), p, ctl.sing, save, COL.violet);
  $('singOn').onchange = e => { ctl.sing.on = e.target.checked; save(); if (e.target.checked && $('singAudio').checked) audioStart(); };
  $('singAudio').onchange = e => { if (e.target.checked) audioStart(); else audioStop(); };

  // Safety panel
  const capParam = { k: 'capPct', label: 'Torque cap', min: 0, max: C.HARD_CAP_PCT, step: 1, def: 5,   // max: 100 when unlocked
    show: v => `${v} %  ·  ${(v / 100 * C.RATED_NM).toFixed(2)} N·m` };
  const capObj = { capPct: ctl.capPct }, tripObj = { tripRpm: ctl.tripRpm }, selfObj = { selfRpm: ctl.selfRpm };
  const gripObj = { grip: 2 };
  try { const g0 = JSON.parse(localStorage.getItem(STORE) || '{}').grip; if ([0.8, 2, 6].includes(g0)) gripObj.grip = g0; } catch (e) {}
  sim.setGrip(gripObj.grip);
  function buildSafety() {
    const host = $('safetyParams'); host.innerHTML = '';
    capObj.capPct = ctl.capPct; tripObj.tripRpm = ctl.tripRpm; selfObj.selfRpm = ctl.selfRpm;
    capParam.max = ctl.capUnlocked ? C.FULL_CAP_PCT : C.HARD_CAP_PCT;
    buildParam(host, capParam, capObj, () => { ctl.setCap(capObj.capPct); save(); }, COL.amber);
    // v0.3.6 full-power unlock (psionic001 21 Nov). Never saved: every page load starts locked at 50 %.
    const ul = document.createElement('label'); ul.className = 'check full-power';
    ul.innerHTML = `<input type="checkbox" id="capUnlock" ${ctl.capUnlocked ? 'checked' : ''}> <b>Unlock full power (100 %)</b>`
      + (ctl.capUnlocked ? `<div class="full-power-note">FULL POWER ON. Up to ${C.RATED_NM.toFixed(2)} N·m in every mode.</div>` : '');
    host.appendChild(ul);
    const apply = on => { ctl.setCapUnlock(on); buildSafety(); save(); $('hardCap').textContent = hardCapText(); };
    ul.querySelector('input').onchange = e => {
      if (!e.target.checked) return apply(false);
      e.target.checked = false;                     // only ticked once the warning is accepted
      fullPowerWarning(() => apply(true));
    };
    buildParam(host, { k: 'tripRpm', label: 'Overspeed trip', min: 100, max: 600, step: 10, unit: ' rpm' },
      tripObj, () => { ctl.tripRpm = tripObj.tripRpm; save(); }, COL.amber);
    buildParam(host, { k: 'selfRpm', label: 'Motor-driven speed limit', min: 20, max: 300, step: 5, unit: ' rpm' },
      selfObj, () => { ctl.selfRpm = selfObj.selfRpm; save(); }, COL.amber);
    buildParam(host, { k: 'grip', label: 'Simulated hand grip', type: 'choice',
      options: [{ v: 0.8, label: 'Light' }, { v: 2, label: 'Normal' }, { v: 6, label: 'Firm' }] },
      gripObj, () => { sim.setGrip(gripObj.grip); save(); }, COL.amber);
  }
  buildSafety();
  // Used by the bring-up wizard: set limits AND the sliders that show them.
  function setSafety(v) {
    if (typeof v.capPct === 'number') ctl.setCap(v.capPct);
    if (typeof v.tripRpm === 'number') ctl.tripRpm = clamp(v.tripRpm, 100, 600);
    if (typeof v.selfRpm === 'number') ctl.selfRpm = clamp(v.selfRpm, 20, 300);
    buildSafety(); save();
  }
  // Collapsible safety panel (psionic001, 18 Nov: it was hard to find at the bottom of the column)
  const setSafetyOpen = open => {
    $('safetyBody').hidden = !open; setFold($('safetyChev'), open);
  };
  setSafetyOpen(true);   // always starts expanded (psionic001, 18 Nov)
  $('safetyToggle').onclick = () => setSafetyOpen($('safetyBody').hidden);
  // 3 Dec (psionic001: "Full power unlock should be universal ... a warning popup in the middle of screen for user to
  // accept the dangers"). An on-page box, not window.confirm: confirm froze the page, the worker lost contact with
  // the screen and switched the drives off (log 3 Dec 10:57:50), so ENABLE had to be pressed again.
  function fullPowerWarning(onAccept) {
    const ov = document.createElement('div'); ov.className = 'fp-overlay';
    ov.innerHTML = `<div class="fp-box" role="alertdialog" aria-modal="true" aria-labelledby="fpTitle">
        <h2 id="fpTitle">⚠ FULL POWER WARNING</h2>
        <p>This doubles the torque limit to <b>100 % of rated (${C.RATED_NM.toFixed(2)} N·m)</b>, in every mode.</p>
        <ul>
          <li>The knob can snap or spin out of your fingers hard enough to hurt.</li>
          <li>Clamp the motor down. Keep hair, sleeves, cables and loose parts clear of the knob.</li>
          <li>Hold the knob firmly and keep STOP (Space) and the mains switch within reach.</li>
          <li>Raise the cap a little at a time.</li>
          <li>Some modes (Spring, Set Position, Drag, Non-Newtonian, Notch, Radio Tuner, Gear Backlash) buzzed or
            shook above ${C.HARD_CAP_PCT} % in the simulator. If one does, press STOP and lower the cap.</li>
        </ul>
        <p class="fp-small">It locks again when you untick it or reload the page.</p>
        <label class="fp-accept"><input type="checkbox" id="fpOk"> I understand the dangers</label>
        <div class="fp-btns"><button class="btn btn-ghost" id="fpNo">Cancel</button>
          <button class="btn fp-yes" id="fpYes" disabled>Unlock full power</button></div>
      </div>`;
    document.body.appendChild(ov);
    const close = () => { ov.remove(); document.removeEventListener('keydown', esc, true); };
    const esc = e => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
    document.addEventListener('keydown', esc, true);
    ov.querySelector('#fpOk').onchange = e => { ov.querySelector('#fpYes').disabled = !e.target.checked; };
    ov.querySelector('#fpNo').onclick = close;
    ov.querySelector('#fpYes').onclick = () => { close(); onAccept(); };
    ov.querySelector('#fpNo').focus();
  }
  function FULL_NAMES() { return C.FULL_CAP_MODES.filter(id => id !== 'free').map(id => (MODE_BY_ID[id] || { name: id }).name).join(', '); }
  function hardCapText() {
    return ctl.capUnlocked ? C.FULL_CAP_PCT + ' % (' + C.RATED_NM.toFixed(2) + ' N·m) in every mode (UNLOCKED)'
      : C.HARD_CAP_PCT + ' % (' + (C.HARD_CAP_PCT / 100 * C.RATED_NM).toFixed(2) + ' N·m)';
  }
  $('hardCap').textContent = hardCapText();

  // Enable / stop
  let enProg = 0;                                   // 3 Dec: ENABLE progress wipe, eased (0-1)
  let enClickAt = -1e9;                             // 3 Dec: quick wipe for an ENABLE that needs no start-up (after STOP)
  function doStop() { ctl.stop(); bridge.send({ cmd: 'stop' }); }
  $('enableBtn').onclick = () => {
    enClickAt = performance.now();
    if (bridge.oneButton && bridge.oneButton()) return;      // v0.3.2: live, wizard done: one button does it all
    if (!bridge.active()) { syncClock(); ctl.enable(); } bridge.send({ cmd: 'enable' });
  };
  $('stopBtn').onclick = doStop;
  window.addEventListener('keydown', e => {
    if (e.code === 'Space') { e.preventDefault(); doStop(); }
  });
  window.addEventListener('keyup', e => { if (e.code === 'Space') e.preventDefault(); });   // stop Space also "clicking" a focused button

  // v0.3.1 Safe Dial: what to do next, and how far you've got
  function safeNumber() { return Math.round(((r2d(ctl.theta - ctl.zero) / 3.6) % 100 + 100) % 100) % 100; }
  function safeStageText() {
    const s = ctl.st;
    if (s.safeOpen) return 'OPEN! Click the middle of the dial to lock it again';
    if (s.safeStage === 1) return `LEFT: pass the 2nd number once, stop on it the 2nd time (passed ${s.safeVis || 0})`;
    if (s.safeStage === 2) return 'RIGHT until the 3rd number';
    const t = s.safeDir > 0 ? (s.safeRun || 0) / 100 : 0;
    return `RIGHT 3 or more full turns, stop on the 1st number (${t.toFixed(1)} turns)`;
  }
  // v0.3.1 (psionic001: the N.m figure flickered too fast to read): readouts are smoothed (0.25 s) and redrawn 8x a second
  const steadyVals = {};
  function steady(key, v) {
    const now = performance.now(), s = steadyVals[key] || (steadyVals[key] = { f: v, shown: v, t: 0, last: now });
    s.f += (v - s.f) * Math.min(1, (now - s.last) / 250); s.last = now;
    if (now - s.t > 125) { s.shown = s.f; s.t = now; }
    return s.shown;
  }
  let safeOpenAt = 0, safeWasOpen = false;
  let flashMsg = '', flashUntil = 0;
  function flash(t) { flashMsg = t; flashUntil = performance.now() + 1200; }

  // ---------------- Audio (simulator preview of Sing) ----------------
  let actx = null, osc = null, gain = null;
  function audioStart() {
    if (!actx) {
      actx = new (window.AudioContext || window.webkitAudioContext)();
      osc = actx.createOscillator(); gain = actx.createGain();
      gain.gain.value = 0; osc.connect(gain).connect(actx.destination); osc.start();
    }
    actx.resume();
  }
  function audioStop() { if (gain) gain.gain.setTargetAtTime(0, actx.currentTime, 0.02); }
  function audioUpdate() {
    if (!actx || !$('singAudio').checked) return;
    osc.type = ctl.sing.wave === 1 ? 'sawtooth' : 'sine';
    const cap = ctl.capNm();
    const amp = cap > 0 && ctl.state === 'active' ? ctl.singAmp / cap / C.SING_MAX_FRACTION : 0;
    const filt = 1 / Math.sqrt(1 + Math.pow((ctl.singHz || 1) / C.TORQUE_FILTER_HZ, 2));
    if (ctl.singHz > 0) osc.frequency.setTargetAtTime(ctl.singHz, actx.currentTime, 0.01);
    gain.gain.setTargetAtTime(0.25 * amp * filt * (ctl.sing.wave === 1 ? 0.5 : 1), actx.currentTime, 0.02);
  }

  // ---------------- Hand (mouse) ----------------
  const dial = $('dial');
  const hand = { down: false, lastA: 0, acc: 0, base: 0, target: 0, prevTarget: 0, w: 0 };
  function mouseAngle(e) {
    const r = dial.getBoundingClientRect();
    let cxp = ctl.mode === 'pair' ? r.left + r.width * (hand.knob ? 0.73 : 0.27) : r.left + r.width / 2, cyp = r.top + r.height / 2;
    if (isGame() && GAME.knobCentre) { const k = GAME.knobCentre(hand.knob, r.width, r.height); cxp = r.left + k[0]; cyp = r.top + k[1]; }
    const dx = e.clientX - cxp, dy = e.clientY - cyp;
    return Math.atan2(dx, -dy);   // clockwise from top
  }
  function lockSafeNow() { ctl.lockSafe(); bridge.send({ cmd: 'lock' }); flash('Safe locked: turn right to the 1st number'); }
  dial.addEventListener('pointerdown', e => {
    // v0.3.2 (psionic001: "just the button in the middle to lock"): Safe Dial, a click on the middle of the dial locks it
    if (ctl.mode === 'safe') {
      const r = dial.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
      if (Math.hypot(dx, dy) < 0.3 * Math.min(r.width, r.height) / 2) { lockSafeNow(); return; }
    }
    if (bridge.drive()) return;              // the real motor is turned by a real hand
    // v0.4.0 Two knob demo: the left half of the dial area is knob A, the right half knob B
    const r0 = dial.getBoundingClientRect();
    hand.knob = ctl.mode === 'pair' && e.clientX > r0.left + r0.width / 2 ? 1 : 0;
    const hc = hand.knob ? ctl2 : ctl, hs = hand.knob ? sim2 : sim;
    const shaft = bridge.active() ? hc.theta : hs.theta;
    dial.setPointerCapture(e.pointerId);
    hand.down = true; hand.lastA = mouseAngle(e); hand.acc = 0; hand.base = shaft;
    hand.target = hand.prevTarget = shaft; hand.w = 0;
    hs.hand.held = true; hs.hand.target = shaft; hs.hand.targetW = 0;
    dial.classList.add('grabbing');
  });
  dial.addEventListener('pointermove', e => {
    if (!hand.down) return;
    const a = mouseAngle(e);
    let d = a - hand.lastA; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU;
    hand.lastA = a; hand.acc += d; hand.target = hand.base + hand.acc;
  });
  const release = () => { hand.down = false; sim.hand.held = false; sim2.hand.held = false; dial.classList.remove('grabbing'); };
  dial.addEventListener('pointerup', release);
  dial.addEventListener('pointercancel', release);

  // ---------------- Simulation loop ----------------
  const SUB = 10;                 // physics steps per control cycle (10 kHz)
  let pending = 0;                // torque command waiting to be applied (one-cycle delay, like EtherCAT)
  let pending2 = 0;               // v0.4.0: knob B's
  let lastT = performance.now(), simAcc = 0;
  const history = [];
  let simTime = 0;

  function runSim(now) {
    let dtReal = Math.min(0.05, (now - lastT) / 1000); lastT = now;
    simAcc += dtReal;
    const ticks = Math.floor(simAcc / C.DT); simAcc -= ticks * C.DT;
    // smooth hand target across this frame's ticks
    const t0 = hand.prevTarget, t1 = hand.target;
    if (hand.down) { const wNew = (t1 - t0) / Math.max(dtReal, 1e-3); hand.w += 0.3 * (wNew - hand.w); }
    // A mouse can't feel force, so the simulated hand pushes just under the cap: a full-tension
    // wall always holds, weaker walls yield a little. (A real hand can push harder than 1.2 N·m.)
    sim.MAX_HAND = sim2.MAX_HAND = Math.max(0.06, 0.95 * ctl.capNm());
    const two = ctl.mode === 'pair', hs = two && hand.knob ? sim2 : sim;
    for (let i = 0; i < ticks; i++) {
      if (hand.down) { hs.hand.target = lerp(t0, t1, (i + 1) / ticks); hs.hand.targetW = hand.w; }
      const tau = sim.delay(pending / 1000 * C.RATED_NM);
      for (let s = 0; s < SUB; s++) sim.step(C.DT / SUB, tau);
      if (two) {                                   // v0.4.0 Two knob demo: both knobs, one Pair
        const tau2 = sim2.delay(pending2 / 1000 * C.RATED_NM);
        for (let s = 0; s < SUB; s++) sim2.step(C.DT / SUB, tau2);
        [pending, pending2] = pair.tick(sim.counts(), sim2.counts());
      } else pending = ctl.tick(sim.counts());
      simTime += C.DT;
    }
    hand.prevTarget = t1;
    if (!hand.down) { hand.target = hand.prevTarget = hs.theta; }

    // v0.5.0: the simulator can run a little slow; keep the Clock on the PC's time (it catches up gently)
    if ((ctl.mode === 'clock' || ctl.mode === 'metro') && Math.abs(((ctl.time + ctl.clockOff - daySec()) % 86400 + 86400 + 43200) % 86400 - 43200) > 0.3) syncClock();
    history.push({ t: simTime, ang: r2d(ctl.theta - ctl.zero), T: ctl.out, rpm: toRpm(ctl.w),
                   wv: toRpm(ctl.st.wv), pid: Object.assign({}, ctl.st.pid), tg: r2d(ctl.st.ftgt || 0),
                   angB: two ? r2d(ctl2.theta - ctl2.zero) : 0, TB: two ? ctl2.out : 0 });
    while (history.length && history[0].t < simTime - 8) history.shift();
  }

  // ---------------- Canvas helpers ----------------
  function fit(cv) {
    const dpr = window.devicePixelRatio || 1, r = cv.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { g, w: r.width, h: r.height };
  }
  function heat(f) {            // 0..1 -> green, amber, red
    f = clamp(f, 0, 1);
    if (f < 0.6) return COL.green;
    if (f < 0.9) return COL.amber;
    return COL.red;
  }
  function blend(c1, c2, t) {
    const a = parseInt(c1.slice(1), 16), b = parseInt(c2.slice(1), 16);
    const ch = s => Math.round(lerp((a >> s) & 255, (b >> s) & 255, t));
    return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
  }
  function heatSmooth(f) {
    f = clamp(f, 0, 1);
    return f < 0.6 ? blend(COL.green, COL.amber, f / 0.6) : blend(COL.amber, COL.red, (f - 0.6) / 0.4);
  }
  const P = (cx, cy, r, a) => [cx + r * Math.cos(a - Math.PI / 2), cy + r * Math.sin(a - Math.PI / 2)];
  function arc(g, cx, cy, r, a0, a1) { g.beginPath(); g.arc(cx, cy, r, a0 - Math.PI / 2, a1 - Math.PI / 2, a1 < a0); }

  // 5 Dec Chocolate Wheel: the winning sector is the one the flap's tip is in. Hanging straight that's the top
  // (world angle 0); bent by a peg, the tip lies just past that peg, in the sector the peg is pushing into.
  function chocWin(va, n) {
    const S = TAU / n, u = va - S * Math.round(va / S), s = ctl.st.flipS || 0;
    const x = s ? u + s * 1e-3 : 0;
    return Math.floor((((x - va) % TAU) + TAU) % TAU / S) % n;
  }
  // ---------------- Dial ----------------
  function drawDial() {
    const { g, w, h } = fit(dial);
    g.clearRect(0, 0, w, h);
    if (ctl.mode === 'pair') { if (isGame() && GAME.draw) GAME.draw(g, w, h); else drawPair(g, w, h); return; }
    const cx = w / 2, cy = h / 2 - 8, R = Math.min(w, h - 30) / 2 - 14;
    if (R < 60) return;
    const rel = ctl.theta - ctl.zero;
    const mode = ctl.mode, p = ctl.params[mode], cap = ctl.capNm();

    // face
    let grd = g.createRadialGradient(cx, cy - R * 0.3, R * 0.1, cx, cy, R);
    grd.addColorStop(0, '#1a2650'); grd.addColorStop(1, '#0a0f20');
    g.fillStyle = grd; g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.fill();
    g.strokeStyle = COL.line; g.lineWidth = 2; g.stroke();

    // v0.5.0 (5 Dec, psionic001): the Clock's dial reads in seconds, 0 at the top, unless 'Degrees' is picked
    const secDial = mode === 'clock' && !p.units;
    if (secDial) for (let s = 0; s < 60; s++) {
      const big = s % 5 === 0, a = d2r(s * 6);
      const [x1, y1] = P(cx, cy, R - 4, a), [x2, y2] = P(cx, cy, R - (big ? 16 : 9), a);
      g.strokeStyle = big ? '#5a6a92' : '#2c3a5e'; g.lineWidth = big ? 2 : 1;
      g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
      if (big) {
        const [tx, ty] = P(cx, cy, R - 30, a);
        g.fillStyle = '#6b7aa0'; g.font = '600 11px Segoe UI'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(String(s), tx, ty);
      }
    }
    // degree scale
    if (!secDial) for (let d = 0; d < 360; d += 5) {
      const big = d % 30 === 0, a = d2r(d);
      const [x1, y1] = P(cx, cy, R - 4, a), [x2, y2] = P(cx, cy, R - (big ? 16 : 9), a);
      g.strokeStyle = big ? '#5a6a92' : '#2c3a5e'; g.lineWidth = big ? 2 : 1;
      g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
      if (big) {
        const [tx, ty] = P(cx, cy, R - 30, a);
        g.fillStyle = '#6b7aa0'; g.font = '600 11px Segoe UI'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(d > 180 ? (d - 360) + '°' : d + '°', tx, ty);
      }
    }

    const band = R - 48;          // overlay radius
    // mode overlays
    if (mode === 'notch' || mode === 'ratchet') {
      const s = p.step;
      const n = Math.round(360 / s);
      g.strokeStyle = mode === 'notch' ? 'rgba(45,212,191,.75)' : 'rgba(96,165,250,.8)';
      g.lineWidth = s < 1.5 ? 1 : 2;
      for (let i = 0; i < n; i++) {
        const a = d2r(i * s);
        const [x1, y1] = P(cx, cy, band + 6, a), [x2, y2] = P(cx, cy, band - 6, a);
        g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
      }
      if (mode === 'ratchet') {
        g.strokeStyle = COL.blue; g.lineWidth = 3;
        const a0 = d2r(-25), a1 = d2r(25);
        arc(g, cx, cy, band - 22, p.dir > 0 ? a0 : a1, p.dir > 0 ? a1 : a0); g.stroke();
        const [ax, ay] = P(cx, cy, band - 22, p.dir > 0 ? a1 : a0);
        g.fillStyle = COL.blue; g.beginPath(); g.arc(ax, ay, 5, 0, TAU); g.fill();
      }
    }
    if (mode === 'switch') {
      const s = 360 / p.n, cur = Math.round(r2d(rel) / s);
      for (let i = 0; i < p.n; i++) {
        const a = d2r(i * s), [x, y] = P(cx, cy, band, a);
        const on = ((cur % p.n) + p.n) % p.n === i;
        g.fillStyle = on ? COL.teal : '#24406a';
        g.shadowColor = on ? COL.teal : 'transparent'; g.shadowBlur = on ? 14 : 0;
        g.beginPath(); g.arc(x, y, on ? 8 : 6, 0, TAU); g.fill();
      }
      g.shadowBlur = 0;
    }
    if (mode === 'endstop') {
      const Rr = d2r(p.range), cu = d2r(p.cushion);
      g.lineWidth = 12; g.lineCap = 'butt';
      g.strokeStyle = 'rgba(45,212,191,.18)'; arc(g, cx, cy, band, -Rr + cu, Rr - cu); g.stroke();
      for (const sgn of [1, -1]) {
        const steps = 12;
        for (let i = 0; i < steps; i++) {
          const f0 = i / steps, f1 = (i + 1) / steps;
          g.strokeStyle = heatSmooth(0.3 + 0.7 * f1);
          arc(g, cx, cy, band, sgn * (Rr - cu + cu * f0), sgn * (Rr - cu + cu * f1)); g.stroke();
        }
        if (p.range < 180) {
          g.strokeStyle = 'rgba(239,68,68,.25)';
          arc(g, cx, cy, band, sgn * Rr, sgn * Math.PI); g.stroke();
        }
        const [x1, y1] = P(cx, cy, band + 12, sgn * Rr), [x2, y2] = P(cx, cy, band - 12, sgn * Rr);
        g.strokeStyle = COL.red; g.lineWidth = 3; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
        g.lineWidth = 12;
      }
    }
    if (mode === 'magnet') {
      const Rr = d2r(p.range), reach = Math.min(d2r(p.reach), Rr);
      g.lineWidth = 12; g.lineCap = 'butt';
      for (const sgn of [1, -1]) {
        const steps = 14;
        for (let i = 0; i < steps; i++) {
          const f0 = i / steps, f1 = (i + 1) / steps;
          g.strokeStyle = heatSmooth(0.15 + 0.85 * Math.pow(f1, 2));
          arc(g, cx, cy, band, sgn * (Rr - reach + reach * f0), sgn * (Rr - reach + reach * f1)); g.stroke();
        }
        if (p.range < 180) {
          g.strokeStyle = 'rgba(239,68,68,.25)';
          arc(g, cx, cy, band, sgn * Rr, sgn * Math.PI); g.stroke();
        }
        // the magnet: red / grey U at the end line
        const [mx, my] = P(cx, cy, band, sgn * Rr);
        g.save(); g.translate(mx, my); g.rotate(sgn * Rr);
        g.fillStyle = COL.red; g.fillRect(-9, -14, 18, 10);
        g.fillStyle = '#c8d1e6'; g.fillRect(-9, 4, 18, 10);
        g.restore();
      }
      // middle deadband: the only place it may rest away from a magnet
      if (p.dead > 0) {
        const D = Math.min(d2r(p.dead), 0.8 * Rr);
        g.strokeStyle = 'rgba(52,211,153,.55)'; g.lineWidth = 12;
        arc(g, cx, cy, band, -D, D); g.stroke();
      }
    }
    if (mode === 'texture') {
      const gr = p.grain, n = Math.min(720, Math.round(360 / gr));
      g.strokeStyle = 'rgba(167,139,250,.6)'; g.lineWidth = 1.5;
      for (let i = 0; i < n; i++) {
        const deg = i * 360 / n, v = Math.abs(Math.sin(i * 12.9898) * 43758.5453 % 1);
        const a = d2r(deg), [x1, y1] = P(cx, cy, band - 4, a), [x2, y2] = P(cx, cy, band + 2 + v * 10 * p.rough / 100, a);
        g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
      }
    }
    if (mode === 'spring' || mode === 'pid') {
      const f = cap > 0 ? Math.abs(ctl.effT) / cap : 0;
      const a = clamp(rel, -TAU * 0.999, TAU * 0.999);
      g.lineWidth = 12; g.lineCap = 'round';
      g.strokeStyle = heatSmooth(f); g.shadowColor = heatSmooth(f); g.shadowBlur = 12;
      if (Math.abs(a) > 0.002) { arc(g, cx, cy, band, 0, a); g.stroke(); }
      g.shadowBlur = 0; g.lineCap = 'butt';
    }
    if (mode === 'flywheel') {
      const va = ctl.st.wvAngle === null || ctl.st.wvAngle === undefined ? rel : ctl.st.wvAngle;   // v0.3.1: the wheel IS the knob
      g.strokeStyle = 'rgba(96,165,250,.55)'; g.lineWidth = 3;
      g.beginPath(); g.arc(cx, cy, band, 0, TAU); g.stroke();
      for (let i = 0; i < 6; i++) {
        const a = va + i * TAU / 6, [x1, y1] = P(cx, cy, band - 10, a), [x2, y2] = P(cx, cy, band + 10, a);
        g.lineWidth = 6; g.strokeStyle = 'rgba(96,165,250,.8)';
        g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
      }
    }

    if (mode === 'choc') {                       // 5 Dec: Chocolate Wheel: sectors, pegs and the rubber flipper
      const va = ctl.st.wvAngle === null || ctl.st.wvAngle === undefined ? rel : ctl.st.wvAngle;
      const n = Math.max(1, Math.round(p.n)), S = TAU / n, rw = R - 6, Wf = d2r(C.CHOC_FLIP_DEG);
      const cols = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7', '#ec4899', '#14b8a6', '#eab308'];
      const win = chocWin(va, n);
      const still = Math.abs(toRpm(ctl.st.wv || 0)) < 0.5;
      for (let i = 0; i < n; i++) {
        const a0 = va + i * S;
        g.fillStyle = cols[i % cols.length] + (still && i === win ? 'ff' : '99');
        if (n % cols.length === 1 && i === n - 1) g.fillStyle = cols[1] + (still && i === win ? 'ff' : '99');  // no two alike side by side
        g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, rw, a0 - Math.PI / 2, a0 + S - Math.PI / 2); g.closePath(); g.fill();
        const [tx, ty] = P(cx, cy, rw * 0.72, a0 + S / 2);
        g.fillStyle = '#ffffff'; g.font = `800 ${Math.round(Math.min(20, rw * S * 0.28))}px Segoe UI`; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(String(i + 1), tx, ty);
      }
      for (let i = 0; i < n; i++) {                // pegs on the rim, between the sectors
        const [x, y] = P(cx, cy, rw - 7, va + i * S);
        g.fillStyle = '#e5e7eb'; g.beginPath(); g.arc(x, y, 4, 0, TAU); g.fill();
      }
      // the flap (5 Dec): a stiff rubber blade hanging from a post above the rim. It never changes length: a peg
      // pushing on it swings it aside about the post, the way the peg is going, and bows it a little.
      const u = va - S * Math.round(va / S), fs = ctl.st.flipS || 0;
      const [bx, by] = P(cx, cy, R + 12, 0), L = (R + 12) - (rw - 13);
      let beta = 0;                                             // swing of the blade (rad), + = clockwise
      if (fs && Math.abs(u) < Wf) {
        const [pxp] = P(cx, cy, rw - 7, u);                     // the peg it rests on (just past its far side)
        beta = Math.asin(clamp((pxp + fs * 5 - bx) / L, -0.95, 0.95));
      }
      const tx2 = bx + L * Math.sin(beta), ty2 = by + L * Math.cos(beta);
      const bow = 0.18 * L * Math.sin(beta);                    // rubber: bows against the push, length kept
      const qx = (bx + tx2) / 2 - bow * Math.cos(beta), qy = (by + ty2) / 2 + bow * Math.sin(beta);
      g.lineCap = 'round';
      g.strokeStyle = '#111827'; g.lineWidth = 10;
      g.beginPath(); g.moveTo(bx, by); g.quadraticCurveTo(qx, qy, tx2, ty2); g.stroke();
      g.strokeStyle = '#b91c1c'; g.lineWidth = 6;
      g.beginPath(); g.moveTo(bx, by); g.quadraticCurveTo(qx, qy, tx2, ty2); g.stroke();
      g.fillStyle = '#374151'; g.beginPath(); g.arc(bx, by, 5, 0, TAU); g.fill();   // the post
      g.lineCap = 'butt';
    }

    if (mode === 'menu') {
      const sp = d2r(p.step), n = Math.round(p.n), idx = ctl.st.menuIdx || 0;
      for (let i = 0; i < n; i++) {
        const [x, y] = P(cx, cy, band, i * sp), on = i === idx;
        g.fillStyle = on ? COL.teal : '#24406a'; g.shadowColor = on ? COL.teal : 'transparent'; g.shadowBlur = on ? 14 : 0;
        g.beginPath(); g.arc(x, y, on ? 7 : 5, 0, TAU); g.fill();
      }
      g.shadowBlur = 0;
      for (const a of [-sp / 2, (n - 1) * sp + sp / 2]) {
        const [x1, y1] = P(cx, cy, band + 12, a), [x2, y2] = P(cx, cy, band - 12, a);
        g.strokeStyle = COL.red; g.lineWidth = 3; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
      }
    }
    if (mode === 'radio') {
      // stations sit at fixed places on a multi-turn dial: show the ones within half a turn of the knob
      const sp = TAU / p.n, k0 = Math.round(rel / sp);
      for (let k = k0 - Math.ceil(p.n / 2); k <= k0 + Math.ceil(p.n / 2); k++) {
        const a = (k + 0.35 * HK.hash(k * 7.3 + 1.1)) * sp;
        if (Math.abs(a - rel) > Math.PI) continue;
        const on = k === ctl.st.station, [x, y] = P(cx, cy, band, a);
        g.fillStyle = on ? COL.amber : 'rgba(245,158,11,.35)'; g.beginPath(); g.arc(x, y, on ? 7 : 4, 0, TAU); g.fill();
      }
    }
    if (mode === 'bungee') {
      const S = d2r(p.slack), L = d2r(p.stretch);
      g.lineWidth = 12; g.lineCap = 'butt';
      g.strokeStyle = 'rgba(52,211,153,.35)'; arc(g, cx, cy, band, -S, S); g.stroke();
      for (const sgn of [1, -1]) {
        for (let i = 0; i < 12; i++) {
          g.strokeStyle = heatSmooth(Math.pow((i + 1) / 12, 2));
          arc(g, cx, cy, band, sgn * (S + L * i / 12), sgn * (S + L * (i + 1) / 12)); g.stroke();
        }
      }
    }
    if (mode === 'safe') {
      // numbers are printed on the knob and turn with it; read the number under the teal marker at the top
      const sp = TAU / 100;
      for (let k = 0; k < 100; k++) {
        const a = rel - k * sp, big = k % 10 === 0;
        const [x1, y1] = P(cx, cy, band + 8, a), [x2, y2] = P(cx, cy, band - (big ? 10 : 3), a);
        g.strokeStyle = big ? '#c8d1e6' : '#4a5a82'; g.lineWidth = big ? 2 : 1;
        g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
        if (big) {
          const [tx, ty] = P(cx, cy, band - 22, a);
          g.fillStyle = '#c8d1e6'; g.font = '600 11px Segoe UI'; g.textAlign = 'center'; g.textBaseline = 'middle';
          g.fillText(String(k), tx, ty);
        }
      }
    }
    if (mode === 'drone') {
      // side view: the drone's arm tilts by its body angle; the dashed line is where your hand holds it
      const body = ctl.st.db === null || ctl.st.db === undefined ? rel : ctl.st.db;
      const L = band - 10;
      g.save(); g.translate(cx, cy);
      g.strokeStyle = 'rgba(167,139,250,.6)'; g.setLineDash([5, 5]); g.lineWidth = 2;
      g.beginPath(); g.moveTo(-L * Math.cos(rel), -L * Math.sin(rel)); g.lineTo(L * Math.cos(rel), L * Math.sin(rel)); g.stroke();
      g.setLineDash([]);
      g.rotate(body);
      g.strokeStyle = ctl.st.crash ? COL.red : '#c8d1e6'; g.lineWidth = 6; g.lineCap = 'round';
      g.beginPath(); g.moveTo(-L, 0); g.lineTo(L, 0); g.stroke();
      const u = ctl.st.pid && ctl.st.pid.u || 0, tilt = clamp(u / HK.C.DRONE_U, -1, 1);
      for (const s of [-1, 1]) {           // props: brighter on the side pushing up harder
        const f = 0.5 + 0.5 * s * tilt;
        g.fillStyle = `rgba(45,212,191,${0.25 + 0.6 * f})`;
        g.beginPath(); g.ellipse(s * L, -10, 26, 5, 0, 0, TAU); g.fill();
        g.fillStyle = '#c8d1e6'; g.fillRect(s * L - 4, -10, 8, 10);
      }
      g.fillStyle = '#1a2650'; g.strokeStyle = '#c8d1e6'; g.lineWidth = 2;
      g.beginPath(); g.roundRect ? g.roundRect(-22, -12, 44, 24, 6) : g.rect(-22, -12, 44, 24); g.fill(); g.stroke();
      g.restore(); g.lineCap = 'butt';
    }

    if (mode === 'safe' && ctl.st.safeOpen) {
      // v0.3.1 unlock animation: bolts slide out, rings and sparks burst, then a steady green glow
      if (!safeWasOpen) safeOpenAt = performance.now();
      const t = (performance.now() - safeOpenAt) / 1000, ease = x => 1 - Math.pow(1 - Math.min(1, x), 3);
      g.save();
      for (let i = 0; i < 3; i++) {                      // shock rings
        const f = (t * 0.9 + i * 0.22) % 1.2;
        if (t < 2.4) {
          g.strokeStyle = `rgba(250,204,21,${Math.max(0, 0.7 - f * 0.6)})`; g.lineWidth = 6 - 4 * f;
          g.beginPath(); g.arc(cx, cy, R * 0.25 + f * R * 0.75, 0, TAU); g.stroke();
        }
      }
      for (let k = 0; k < 8; k++) {                      // eight bolts retracting
        const a = k * TAU / 8 + Math.PI / 8, r0 = R * 0.38 + ease(t / 0.8) * R * 0.28;
        const [x, y] = P(cx, cy, r0, a);
        g.save(); g.translate(x, y); g.rotate(a);
        g.fillStyle = '#c8d1e6'; g.strokeStyle = '#6b7aa0'; g.lineWidth = 2;
        g.fillRect(-7, -R * 0.12, 14, R * 0.24); g.strokeRect(-7, -R * 0.12, 14, R * 0.24);
        g.restore();
      }
      if (t < 1.6) {                                     // sparks
        for (let k = 0; k < 28; k++) {
          const a = k * 2.399, d = t * R * (0.6 + 0.4 * ((k * 37) % 10) / 10);
          const [x, y] = P(cx, cy, d, a);
          g.fillStyle = `rgba(253,224,71,${1 - t / 1.6})`;
          g.beginPath(); g.arc(x, y, 3, 0, TAU); g.fill();
        }
      }
      const glow = 0.5 + 0.5 * Math.sin(t * 3);
      g.strokeStyle = `rgba(34,197,94,${0.4 + 0.4 * glow})`; g.lineWidth = 10; g.shadowColor = '#22c55e'; g.shadowBlur = 20 + 10 * glow;
      g.beginPath(); g.arc(cx, cy, R - 6, 0, TAU); g.stroke();
      g.restore();
      if (t < 2.5) {
        g.fillStyle = `rgba(250,204,21,${Math.min(1, 2.5 - t)})`; g.font = `800 ${Math.round(R * 0.13)}px Segoe UI`;
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText('UNLOCKED', cx, cy - R * 0.75 - 8 * ease(t));
      }
    }
    safeWasOpen = mode === 'safe' && !!ctl.st.safeOpen;
    if (mode === 'backlash') {
      // v0.3.2 (psionic001: "traditional shaped gear teeth", "the teeth move through each other"): real spur-gear
      // proportions (stub teeth: addendum 0.8 m, dedendum 1 m, 20 deg straight flanks). Tooth thicknesses add up to the
      // pitch minus the play, so the teeth can only touch, never overlap: the gap you see IS the play.
      // The knob is the big gear; a ~30 deg slice of the load's gear (twice the size) meshes at the top right.
      const play = d2r(p.play), N = Math.max(10, Math.round(TAU / Math.max(d2r(12), play * 5))), pt = TAU / N;
      const Rg = band - 14, m = Rg * pt / Math.PI, Rs = 2 * Rg, ptS = pt / 2;
      const tTh = (pt - play) / 2;                       // each gear's tooth, in the big gear's pitch angle
      // v0.3.3 (psionic001: "the graphics should not overrun each other"): the load gear is drawn no further from the knob than
      // the play allows. The physics lets the knob press up to ~20 deg into the load (the honey spring's stretch); that
      // squeeze is not drawn as teeth passing through each other.
      const gaRaw = ctl.st.ga === null || ctl.st.ga === undefined ? rel : ctl.st.ga;
      const ga = rel - clamp(rel - gaRaw, -play / 2, play / 2);
      const c45 = Math.PI / 4, [lx, ly] = P(cx, cy, Rg + Rs, c45);
      const tanA = Math.tan(d2r(20)), ADD = 0.8, DED = 1.0;     // stub teeth: chunky, like a gearbox
      // outline radius at angle a of a gear (pitch radius R, tooth pitch pa, tooth centres at ph + k pa,
      // tooth thickness on the pitch circle hw2 as an arc length)
      const rAt = (a, R, pa, ph, hw2) => {
        let d = (a - ph) / pa; d = (d - Math.round(d)) * pa;            // angle to the nearest tooth centre
        return clamp(R + (hw2 / 2 - Math.abs(d) * R) / tanA, R - DED * m, R + ADD * m);
      };
      const gearShape = (gx, gy, R, pa, ph, hw2, a0, a1, rim) => {
        const n = Math.ceil((a1 - a0) / d2r(0.4));
        g.beginPath();
        for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n, [x, y] = P(gx, gy, rAt(a, R, pa, ph, hw2), a); i ? g.lineTo(x, y) : g.moveTo(x, y); }
        if (a1 - a0 >= TAU - 1e-9) { g.closePath(); const [x, y] = P(gx, gy, rim, 0); g.moveTo(x, y); g.arc(gx, gy, rim, -Math.PI / 2, -Math.PI / 2 - TAU, true); }
        else { for (let i = n; i >= 0; i--) { const a = a0 + (a1 - a0) * i / n, [x, y] = P(gx, gy, rim, a); g.lineTo(x, y); } }
        g.closePath();
      };
      // big gear (the knob): teeth at rel + k pt
      gearShape(cx, cy, Rg, pt, rel, tTh * Rg, 0, TAU, Rg - DED * m - 16);
      const gg = g.createRadialGradient(cx, cy, Rg - 2 * m - 16, cx, cy, Rg + m);
      gg.addColorStop(0, '#475569'); gg.addColorStop(1, '#cbd5e1');
      g.fillStyle = gg; g.fill('evenodd'); g.strokeStyle = '#0f172a'; g.lineWidth = 1.2; g.stroke();
      // load gear slice: its gaps line up with the big gear's teeth when rel = ga (the middle of the play).
      // Rolling: a big-gear angle x near the mesh maps to load angle PI + c45 - (Rg/Rs)(x - c45).
      const phS = Math.PI + c45 - (Rg / Rs) * (ga + pt / 2 - c45), span = Math.max(d2r(16), 1.6 * ptS);   // ~3 teeth
      gearShape(lx, ly, Rs, ptS, phS, tTh * Rg, Math.PI + c45 - span, Math.PI + c45 + span, Rs - DED * m - 22);
      const lg = g.createLinearGradient(...P(lx, ly, Rs - 2 * m - 22, Math.PI + c45), ...P(lx, ly, Rs + m, Math.PI + c45));
      lg.addColorStop(0, '#92400e'); lg.addColorStop(1, '#fbbf24');
      g.fillStyle = lg; g.fill(); g.strokeStyle = '#1c1917'; g.lineWidth = 1.2; g.stroke();
      const loose = Math.abs(r2d(rel - ga)) < r2d(play) / 2 - 0.3;
      g.fillStyle = loose ? COL.teal : COL.amber; g.font = '600 12px Segoe UI'; g.textAlign = 'center'; g.textBaseline = 'middle';
      const [tx, ty] = P(cx, cy, Rg + ADD * m + 16, -c45);
      g.fillText(loose ? 'in the play' : 'driving the load', tx, ty);
    }

    // zero marker
    {
      const [x, y] = P(cx, cy, R + 2, 0);
      g.fillStyle = COL.teal; g.beginPath();
      g.moveTo(x, y + 2); g.lineTo(x - 8, y - 10); g.lineTo(x + 8, y - 10); g.closePath(); g.fill();
    }

    // clock-spring coil (Spring and Learn PID): outer end fixed at zero, inner end on the knob.
    // Tighter as you wind, thicker for a stiffer spring, coloured by tension.
    if (mode === 'spring' || mode === 'pid') {
      const stiff = mode === 'spring' ? p.stiff : p.p;
      const f = cap > 0 ? Math.abs(ctl.effT) / cap : 0;
      const rIn = R * 0.42 + 8, rOut = band - 16;
      const BASE = 4;                                     // coils when unwound
      const sweep = Math.max(TAU * 0.6, TAU * BASE + rel); // total angle from outer to inner end
      const steps = Math.min(1600, Math.ceil(sweep / 0.04));
      g.lineWidth = 0.8 + 6 * stiff / 100;
      g.lineCap = 'round'; g.lineJoin = 'round';
      g.strokeStyle = heatSmooth(f); g.globalAlpha = 0.85;
      g.shadowColor = heatSmooth(f); g.shadowBlur = 6;
      g.beginPath();
      for (let i = 0; i <= steps; i++) {
        const t = i / steps, [x, y] = P(cx, cy, lerp(rOut, rIn, t), t * sweep);
        i ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.stroke(); g.globalAlpha = 1; g.shadowBlur = 0; g.lineCap = 'butt';
      // anchor pin at zero
      const [ax, ay] = P(cx, cy, rOut, 0);
      g.fillStyle = '#c8d1e6'; g.beginPath(); g.arc(ax, ay, 4 + 2 * stiff / 100, 0, TAU); g.fill();
    }

    // hex nut (Ratchet): turns only while it is being tightened; colour = how tight it is
    if (mode === 'ratchet') {
      const nr = band - 34, na = p.dir * (ctl.st.nut || 0);
      const tight = Math.min(1, (ctl.st.nut || 0) / (3 * TAU));
      const ng = g.createLinearGradient(cx - nr, cy - nr, cx + nr, cy + nr);
      ng.addColorStop(0, '#8a96b3'); ng.addColorStop(0.5, '#4b5675'); ng.addColorStop(1, '#2a3350');
      g.fillStyle = ng; g.beginPath();
      for (let i = 0; i < 6; i++) {
        const [x, y] = P(cx, cy, nr, na + i * TAU / 6 + TAU / 12);
        i ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.closePath(); g.fill();
      g.strokeStyle = heatSmooth(0.15 + 0.85 * tight); g.lineWidth = 3; g.stroke();
      g.fillStyle = COL.text; g.font = '600 13px system-ui, sans-serif'; g.textAlign = 'center';
      const [lx, ly] = P(cx, cy, nr + 0.0, Math.PI);
      g.fillText(`nut ${((ctl.st.nut || 0) / TAU).toFixed(2)} turns`, lx, ly + 18);
    }

    // knob (knurled)
    const kr = R * 0.42;
    grd = g.createRadialGradient(cx - kr * 0.3, cy - kr * 0.4, kr * 0.1, cx, cy, kr);
    grd.addColorStop(0, '#5b6888'); grd.addColorStop(0.7, '#2a3350'); grd.addColorStop(1, '#151b2e');
    g.fillStyle = grd; g.beginPath(); g.arc(cx, cy, kr, 0, TAU); g.fill();
    g.strokeStyle = '#0a0f1e'; g.lineWidth = 1.5;
    for (let i = 0; i < 60; i++) {
      const a = rel + i * TAU / 60, [x1, y1] = P(cx, cy, kr, a), [x2, y2] = P(cx, cy, kr - 7, a);
      g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
    }
    g.strokeStyle = '#3a4566'; g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, kr, 0, TAU); g.stroke();
    // pointer line on knob
    {
      const [x1, y1] = P(cx, cy, kr * 0.62, rel), [x2, y2] = P(cx, cy, kr - 10, rel);
      g.strokeStyle = COL.teal; g.lineWidth = 4; g.lineCap = 'round';
      g.shadowColor = COL.teal; g.shadowBlur = 10;
      g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); g.shadowBlur = 0; g.lineCap = 'butt';
    }
    // needle on the band
    {
      const [x, y] = P(cx, cy, band, rel);
      g.fillStyle = '#fff'; g.shadowColor = COL.teal; g.shadowBlur = 16;
      g.beginPath(); g.arc(x, y, 7, 0, TAU); g.fill(); g.shadowBlur = 0;
    }
    // hand ghost
    if (hand.down) {
      const ha = sim.hand.target - ctl.zero, [x, y] = P(cx, cy, band, ha);
      g.strokeStyle = 'rgba(167,139,250,.6)'; g.lineWidth = 3; g.setLineDash([4, 5]);
      arc(g, cx, cy, band, Math.min(rel, ha), Math.max(rel, ha)); g.stroke(); g.setLineDash([]);
      g.fillStyle = 'rgba(167,139,250,.9)'; g.beginPath(); g.arc(x, y, 9, 0, TAU); g.fill();
      g.fillStyle = '#1b1240'; g.font = '700 9px Segoe UI'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('✋', x, y + 1);
    }

    // centre readout
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const deg = r2d(rel);
    if (mode === 'safe') {                                   // v0.3.1: the dial number, big, in the middle
      g.fillStyle = ctl.st.safeOpen ? '#22c55e' : COL.text; g.font = `800 ${Math.round(kr * 0.5)}px Segoe UI`;
      g.fillText(ctl.st.safeOpen ? 'OPEN' : String(safeNumber()).padStart(2, '0'), cx, cy - kr * 0.08);
      g.fillStyle = COL.dim; g.font = `600 ${Math.round(kr * 0.12)}px Segoe UI`;
      g.fillText(ctl.st.safeOpen ? 'click here to lock' : ['1st number', '2nd number', '3rd number'][ctl.st.safeStage || 0], cx, cy + kr * 0.28);
    } else if (mode === 'choc') {                             // 5 Dec: the winning sector once it stops
      const va = ctl.st.wvAngle === null || ctl.st.wvAngle === undefined ? rel : ctl.st.wvAngle;
      const n = Math.max(1, Math.round(p.n)), S = TAU / n, rpm = toRpm(ctl.st.wv || 0);
      const win = chocWin(va, n);
      g.fillStyle = 'rgba(10,15,32,.85)'; g.beginPath(); g.arc(cx, cy, kr * 0.62, 0, TAU); g.fill();
      if (Math.abs(rpm) < 0.5) {
        g.fillStyle = COL.text; g.font = `800 ${Math.round(kr * 0.42)}px Segoe UI`;
        g.fillText(String(win + 1), cx, cy - kr * 0.06);
        g.fillStyle = COL.dim; g.font = `600 ${Math.round(kr * 0.12)}px Segoe UI`;
        g.fillText('wins', cx, cy + kr * 0.3);
      } else {
        g.fillStyle = COL.text; g.font = `800 ${Math.round(kr * 0.26)}px Segoe UI`;
        g.fillText(Math.abs(rpm).toFixed(0), cx, cy - kr * 0.08);
        g.fillStyle = COL.dim; g.font = `600 ${Math.round(kr * 0.12)}px Segoe UI`;
        g.fillText('rpm', cx, cy + kr * 0.2);
      }
    } else if (mode === 'flywheel') {                         // v0.3.3 (psionic001): the wheel's speed, 2 decimals, in the middle
      const rpm = (ctl.st.wv || 0) * 60 / TAU;
      g.fillStyle = COL.text; g.font = `800 ${Math.round(kr * 0.3)}px Segoe UI`;
      g.fillText((Math.abs(rpm) < 0.005 ? 0 : rpm).toFixed(2), cx, cy - kr * 0.16);
      g.fillStyle = COL.dim; g.font = `600 ${Math.round(kr * 0.13)}px Segoe UI`;
      g.fillText('rpm', cx, cy + kr * 0.08);
      g.font = `600 ${Math.round(kr * 0.12)}px Segoe UI`;
      g.fillText((deg >= 0 ? '+' : '') + deg.toFixed(1) + '°', cx, cy + kr * 0.27);
      const Tshow = steady('dialT', ctl.out);
      g.fillStyle = heatSmooth(cap > 0 ? Math.abs(Tshow) / cap : 0);
      g.font = `700 ${Math.round(kr * 0.14)}px Segoe UI`;
      g.fillText((Math.abs(Tshow) < 0.0005 ? 0 : Tshow).toFixed(3) + ' N·m', cx, cy + kr * 0.46);
    } else if (mode === 'clock') {                           // v0.5.0 (5 Dec, psionic001): the real time in the middle,
      const now = new Date(), hh = now.getHours();             // then where the knob (second hand) is
      const t = `${hh % 12 || 12}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')} ${hh < 12 ? 'AM' : 'PM'}`;
      g.fillStyle = COL.text; g.font = `700 ${Math.round(kr * 0.22)}px Segoe UI`;
      g.fillText(t, cx, cy - kr * 0.14);
      const sec = ((deg / 6) % 60 + 60) % 60;
      g.fillStyle = COL.dim; g.font = `600 ${Math.round(kr * 0.13)}px Segoe UI`;
      g.fillText(p.units ? 'knob ' + (deg >= 0 ? '+' : '') + deg.toFixed(1) + '°'
                         : 'knob at ' + (p.style === 1 ? sec.toFixed(1) : String(Math.round(sec) % 60)) + ' s', cx, cy + kr * 0.14);
      const Tshow = steady('dialT', ctl.out);
      g.fillStyle = heatSmooth(cap > 0 ? Math.abs(Tshow) / cap : 0);
      g.font = `700 ${Math.round(kr * 0.16)}px Segoe UI`;
      g.fillText((Math.abs(Tshow) < 0.0005 ? 0 : Tshow).toFixed(3) + ' N·m', cx, cy + kr * 0.42);
    } else {
      g.fillStyle = COL.text; g.font = `700 ${Math.round(kr * 0.34)}px Segoe UI`;
      g.fillText((deg >= 0 ? '+' : '') + deg.toFixed(1) + '°', cx, cy - kr * 0.12);
      g.fillStyle = COL.dim; g.font = `600 ${Math.round(kr * 0.13)}px Segoe UI`;
      const turns = Math.trunc(deg / 360);
      g.fillText(turns ? `${turns > 0 ? '+' : ''}${turns} turn${Math.abs(turns) > 1 ? 's' : ''}` : 'from zero', cx, cy + kr * 0.16);
      const Tshow = steady('dialT', ctl.out);
      g.fillStyle = heatSmooth(cap > 0 ? Math.abs(Tshow) / cap : 0);
      g.font = `700 ${Math.round(kr * 0.16)}px Segoe UI`;
      g.fillText((Math.abs(Tshow) < 0.0005 ? 0 : Tshow).toFixed(3) + ' N·m', cx, cy + kr * 0.42);
    }

    if (performance.now() < flashUntil) {
      g.fillStyle = COL.teal; g.font = '700 16px Segoe UI';
      g.fillText(flashMsg, cx, cy - kr - 18);
    }
  }

  // ---------------- v0.4.0 Two knob demo: two dials ----------------
  function pairZeroLabel() {
    const keys = ctl.params.pair.kind === 1;
    return pair.ps.free ? (keys ? '🔒 LOCK BOTH KEYS HERE' : '🔒 LOCK BOTH HERE')
                        : (keys ? '🔓 UNLOCK KEYS TO SET REST' : '🔓 UNLOCK BOTH TO SET ZERO');
  }
  const pairMsg = { fails: 0, launches: 0, failAt: -1e9, launchAt: -1e9, failTxt: '' };
  function drawPair(g, w, h) {
    const p = ctl.params.pair, ps = pair.ps, keys = p.kind === 1;
    const R = Math.min(w * 0.2, (h - 70) / 2), cy = h / 2 - 6;
    if (R < 40) return;
    const now = performance.now();
    if (ps.fails > pairMsg.fails) {
      pairMsg.failAt = now;
      pairMsg.failTxt = ps.dt >= 0 ? `keys ${ps.dt.toFixed(2)} s apart (limit ${p.window.toFixed(1)} s)` : 'the other key was not turned in time';
    }
    if (ps.launches > pairMsg.launches) pairMsg.launchAt = now;
    pairMsg.fails = ps.fails; pairMsg.launches = ps.launches;
    const zb = document.getElementById('pairZeroBtn');
    if (zb && zb.textContent !== pairZeroLabel()) zb.textContent = pairZeroLabel();
    const kind = p.kind, SP = 3.6;
    const names = kind === 2 ? ['PLAYER A', 'PLAYER B'] : kind === 3 ? ['A · YOUR HAND', 'B · THE ROBOT'] : ['KNOB A', 'KNOB B'];
    const knobs = [[ctl, w * 0.27, 'A', COL.teal, 0], [ctl2, w * 0.73, 'B', COL.violet, 1]];
    for (const [c, cx, name, col, k] of knobs) {
      const rel = c.theta - c.zero, cap = Math.max(c.capNm(), 1e-6);
      let grd = g.createRadialGradient(cx, cy - R * 0.3, R * 0.1, cx, cy, R);
      grd.addColorStop(0, '#1a2650'); grd.addColorStop(1, '#0a0f20');
      g.fillStyle = grd; g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.fill();
      g.strokeStyle = COL.line; g.lineWidth = 2; g.stroke();
      for (let d = 0; d < 360; d += 15) {
        const big = d % 90 === 0, a = d2r(d);
        const [x1, y1] = P(cx, cy, R - 3, a), [x2, y2] = P(cx, cy, R - (big ? 13 : 7), a);
        g.strokeStyle = big ? '#5a6a92' : '#2c3a5e'; g.lineWidth = big ? 2 : 1;
        g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
      }
      const band = R - 22;
      if (kind === 3 && k === 1) {                 // the obstacle only the robot can touch
        const W = d2r(p.wall), notch = p.obst === 2;
        g.lineWidth = 10; g.lineCap = 'butt';
        g.strokeStyle = notch ? 'rgba(45,212,191,.6)' : p.obst ? 'rgba(245,158,11,.55)' : 'rgba(239,68,68,.75)';
        if (notch) arc(g, cx, cy, band, W - d2r(6), W + d2r(6)); else arc(g, cx, cy, band, W, W + d2r(50));   // = SURG_ZONE_DEG
        g.stroke();
        g.fillStyle = COL.dim; g.font = '600 11px Segoe UI'; g.textAlign = 'center';
        const [lx, ly] = P(cx, cy, band - 20, W + d2r(notch ? 0 : 25));
        g.fillText(notch ? 'notch' : p.obst ? 'sponge' : 'wall', lx, ly);
      }
      if (keys) {                                  // the key's travel, click-in zone and stops
        const K0 = d2r(p.key);
        g.lineWidth = 10; g.lineCap = 'butt';
        g.strokeStyle = 'rgba(45,212,191,.18)'; arc(g, cx, cy, band, 0, 0.85 * K0); g.stroke();
        g.strokeStyle = 'rgba(245,158,11,.55)'; arc(g, cx, cy, band, 0.85 * K0, K0); g.stroke();
        for (const a of [K0, -d2r(3)]) {
          const [x1, y1] = P(cx, cy, band + 10, a), [x2, y2] = P(cx, cy, band - 10, a);
          g.strokeStyle = COL.red; g.lineWidth = 3; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
        }
        const inK = k ? ps.inB : ps.inA;
        if (inK || ps.phase === 'launch') {
          const [x, y] = P(cx, cy, band, K0);
          g.fillStyle = ps.phase === 'launch' ? COL.green : COL.amber;
          g.beginPath(); g.arc(x, y, 6, 0, TAU); g.fill();
        }
      }
      // torque this knob is giving, as an arc outside the face
      const T = steady('pairT' + k, c.out), f = clamp(Math.abs(T) / cap, 0, 1);
      if (f > 0.01) {
        g.strokeStyle = heatSmooth(f); g.lineWidth = 5; g.lineCap = 'round';
        arc(g, cx, cy, R + 7, rel, rel + Math.sign(T) * f * d2r(90)); g.stroke(); g.lineCap = 'butt';
      }
      // knob
      const kr = R * 0.45;
      grd = g.createRadialGradient(cx - kr * 0.3, cy - kr * 0.4, kr * 0.1, cx, cy, kr);
      grd.addColorStop(0, '#5b6888'); grd.addColorStop(0.7, '#2a3350'); grd.addColorStop(1, '#151b2e');
      g.fillStyle = grd; g.beginPath(); g.arc(cx, cy, kr, 0, TAU); g.fill();
      g.strokeStyle = '#0a0f1e'; g.lineWidth = 1.5;
      for (let i = 0; i < 48; i++) {
        const a = rel + i * TAU / 48, [x1, y1] = P(cx, cy, kr, a), [x2, y2] = P(cx, cy, kr - 6, a);
        g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
      }
      {
        const [x1, y1] = P(cx, cy, kr * 0.55, rel), [x2, y2] = P(cx, cy, kr - 8, rel);
        g.strokeStyle = col; g.lineWidth = 4; g.lineCap = 'round'; g.shadowColor = col; g.shadowBlur = 10;
        g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); g.shadowBlur = 0; g.lineCap = 'butt';
        const [x, y] = P(cx, cy, band, rel);
        g.fillStyle = '#fff'; g.shadowColor = col; g.shadowBlur = 14; g.beginPath(); g.arc(x, y, 6, 0, TAU); g.fill(); g.shadowBlur = 0;
      }
      if (hand.down && hand.knob === k) {
        const hs = k ? sim2 : sim, ha = hs.hand.target - c.zero, [x, y] = P(cx, cy, band, ha);
        g.fillStyle = 'rgba(167,139,250,.9)'; g.beginPath(); g.arc(x, y, 8, 0, TAU); g.fill();
        g.fillStyle = '#1b1240'; g.font = '700 9px Segoe UI'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('✋', x, y + 1);
      }
      g.textAlign = 'center'; g.textBaseline = 'middle';
      const deg = r2d(rel);
      g.fillStyle = COL.text; g.font = `700 ${Math.round(kr * 0.32)}px Segoe UI`;
      if (kind === 4) {                            // two-person safe: the number the dial is on
        const n = ((Math.round(deg / SP) % 100) + 100) % 100;
        g.fillText(String(n).padStart(2, '0'), cx, cy - kr * 0.05);
      } else g.fillText((deg >= 0 ? '+' : '') + deg.toFixed(0) + '°', cx, cy - kr * 0.05);
      g.fillStyle = heatSmooth(f); g.font = `700 ${Math.round(kr * 0.17)}px Segoe UI`;
      g.fillText((Math.abs(T) < 0.0005 ? 0 : T).toFixed(2) + ' N·m', cx, cy + kr * 0.32);
      g.fillStyle = col; g.font = '800 15px Segoe UI';
      g.fillText(names[k], cx, cy + R + 22);
    }
    // middle: how the two are linked, or the launch console
    const mx = w / 2;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const both = ctl.state === 'active' && ctl2.state === 'active';
    const centre = (big, small, colr, extra) => {
      g.fillStyle = colr; g.font = `800 ${Math.round(Math.min(26, w * 0.032))}px Segoe UI`;
      g.fillText(big, mx, cy - 12);
      g.fillStyle = COL.dim; g.font = '600 12px Segoe UI'; g.fillText(small, mx, cy + 12);
      if (extra) g.fillText(extra, mx, cy + 32);
    };
    if (ps.free) {
      centre('UNLOCKED', 'set both knobs, then', COL.amber, 'press LOCK BOTH HERE');
    } else if (kind === 2) {                       // tug of war: the rope
      const shake = p.tmode === 1;
      const L = shake ? 90 : Math.max(1, p.line), x = clamp(r2d(ps.rope || 0) / L, -1.2, 1.2), bw = Math.min(170, w * 0.2);
      let big = shake ? 'HANDSHAKE' : 'PULL!', small = shake ? 'Feel each other push' : 'Both turn clockwise', colr = COL.teal;
      if (!both) { big = '—'; small = ctl.state === 'disabled' ? 'Press ENABLE' : 'Turn a knob to start'; colr = COL.dim; }
      else if (ps.tug === 'won') { big = (ps.winner === 'A' ? 'PLAYER A' : 'PLAYER B') + ' WINS'; small = 'next round in a moment'; colr = COL.green; }
      g.fillStyle = colr; g.font = `800 ${Math.round(Math.min(24, w * 0.03))}px Segoe UI`; g.fillText(big, mx, cy - 34);
      g.fillStyle = '#22304f'; g.fillRect(mx - bw / 2, cy - 6, bw, 8);
      if (!shake) { g.fillStyle = COL.red; g.fillRect(mx - bw / 2 - 2, cy - 12, 3, 20); g.fillRect(mx + bw / 2 - 1, cy - 12, 3, 20); }
      g.fillStyle = '#fff'; g.beginPath(); g.arc(mx - x * bw / 2, cy - 2, 7, 0, TAU); g.fill();
      g.fillStyle = COL.dim; g.font = '600 12px Segoe UI';
      g.fillText(small, mx, cy + 22);
      const hc = p.hcap > 0 ? `handicap ${p.hcap} % helps ${p.hfor ? 'B' : 'A'}` : '';
      if (!shake) g.fillText(`A ${ps.winsA || 0} : ${ps.winsB || 0} B`, mx, cy + 42);
      if (hc) { g.fillStyle = COL.amber; g.fillText(hc, mx, cy + (shake ? 42 : 60)); }
    } else if (kind === 3) {                       // remote surgery
      const tw = r2d(ps.err || 0);
      centre(`${p.delay} ms delay`, p.delay ? 'each side sees the other late' : 'try 100-200 ms', p.delay > 60 ? COL.amber : COL.teal,
             `stretch ${tw.toFixed(0)}°`);
    } else if (kind === 4) {                       // two-person safe
      let big = 'A FIRST', small = 'A: find your number, rest there', colr = COL.teal;
      if (!both) { big = '—'; small = ctl.state === 'disabled' ? 'Press ENABLE' : 'Turn a knob to start'; colr = COL.dim; }
      else if (ps.sp === 'open') { big = 'OPEN!'; small = 'Locks again in a few seconds'; colr = COL.green; }
      else if (ps.rearm) { big = 'LOCKED'; small = 'turn A off its number'; colr = COL.amber; }
      else if (ps.sp === 'B') { big = 'NOW B'; small = 'B: find yours. A: hold still!'; colr = COL.amber; }
      centre(big, small, colr, `opened ${ps.opens || 0} · scrambled ${ps.scrambles || 0}`);
      if (p.geared) { g.fillStyle = COL.amber; g.font = '600 12px Segoe UI'; g.fillText('geared together: hold yours firm', mx, cy + 52); }
    } else if (!keys) {
      g.fillStyle = COL.text; g.font = '800 20px Segoe UI';
      g.fillText(`${p.ratio} : 1`, mx, cy - 26);
      g.fillStyle = COL.dim; g.font = '600 12px Segoe UI';
      g.fillText(p.reverse ? '⟲ reversed' : '⟳ same way', mx, cy - 4);
      const tw = r2d(ps.err || 0), fr = clamp(Math.abs(tw) / Math.max(1, p.slip), 0, 1);
      g.fillText('twist ' + tw.toFixed(0) + '°', mx, cy + 18);
      g.fillStyle = '#22304f'; g.fillRect(mx - 30, cy + 30, 60, 6);
      g.fillStyle = fr > 0.97 ? COL.red : heatSmooth(fr); g.fillRect(mx - 30, cy + 30, 60 * fr, 6);
      if (fr > 0.97) { g.fillStyle = COL.red; g.font = '700 11px Segoe UI'; g.fillText('slipping', mx, cy + 48); }
    } else {
      let big = 'READY', small = 'Turn both keys together', colr = COL.teal;
      if (!both) { big = '—'; small = ctl.state === 'disabled' ? 'Press ENABLE' : 'Turn a key to arm'; colr = COL.dim; }
      else if (ps.phase === 'launch' || now - pairMsg.launchAt < 2500) { big = 'LAUNCH!'; small = `keys ${ps.dt.toFixed(2)} s apart`; colr = COL.green; }
      else if (now - pairMsg.failAt < 2500) { big = 'FAILED'; small = pairMsg.failTxt; colr = COL.red; }
      else if (ps.phase === 'reset') { big = 'RESET'; small = 'Turn both keys back'; colr = COL.amber; }
      else if (ps.inA !== ps.inB) {
        const left = Math.max(0, p.window - (ctl.time - (ps.inA ? ps.tA : ps.tB)));
        big = 'KEY ' + (ps.inA ? 'B!' : 'A!'); small = left.toFixed(1) + ' s left'; colr = COL.amber;
      }
      g.fillStyle = colr; g.font = `800 ${Math.round(Math.min(30, w * 0.035))}px Segoe UI`;
      if (big === 'LAUNCH!' || big === 'FAILED') { g.shadowColor = colr; g.shadowBlur = 18; }
      g.fillText(big, mx, cy - 12); g.shadowBlur = 0;
      g.fillStyle = COL.dim; g.font = '600 12px Segoe UI';
      g.fillText(small, mx, cy + 14);
      g.fillText(`launches ${ps.launches} · fails ${ps.fails}`, mx, cy + 36);
    }
    if (performance.now() < flashUntil) {
      g.fillStyle = COL.teal; g.font = '700 16px Segoe UI'; g.textAlign = 'center';
      g.fillText(flashMsg, mx, 18);
    }
  }

  // ---------------- Torque bar ----------------
  function drawTorque() {
    const { g, w, h } = fit($('gTorque'));
    g.clearRect(0, 0, w, h);
    const cap = ctl.capNm(), Traw = steady('barT', ctl.out), T = Math.abs(Traw) < 0.0005 ? 0 : Traw, f = cap > 0 ? Math.abs(T) / cap : 0;
    g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    g.fillStyle = heatSmooth(f); g.font = '700 26px Segoe UI';
    g.fillText(T.toFixed(3), 0, 34);
    g.fillStyle = COL.dim; g.font = '600 12px Segoe UI';
    g.fillText('N·m   ' + (T / C.RATED_NM * 100).toFixed(1) + ' % rated', 0, 52);
    const y = h - 50, bh = 18, x0 = 4, x1 = w - 4, mid = (x0 + x1) / 2, half = (x1 - x0) / 2;
    g.fillStyle = '#0b1224'; roundRect(g, x0, y, x1 - x0, bh, 9); g.fill();
    // zones
    for (const sgn of [1, -1]) {
      g.fillStyle = 'rgba(245,158,11,.12)'; g.fillRect(mid + sgn * half * 0.6, y, sgn * half * 0.3, bh);
      g.fillStyle = 'rgba(239,68,68,.15)'; g.fillRect(mid + sgn * half * 0.9, y, sgn * half * 0.1 - sgn * 4, bh);
    }
    const len = clamp(cap > 0 ? T / cap : 0, -1, 1) * half;
    const lg = g.createLinearGradient(mid, 0, mid + (len || 1), 0);
    lg.addColorStop(0, COL.green); lg.addColorStop(1, heatSmooth(f));
    g.fillStyle = lg; g.shadowColor = heatSmooth(f); g.shadowBlur = 10;
    g.fillRect(Math.min(mid, mid + len), y + 3, Math.abs(len), bh - 6); g.shadowBlur = 0;
    g.fillStyle = '#fff'; g.fillRect(mid - 1, y - 4, 2, bh + 8);
    g.fillStyle = COL.dim; g.font = '600 11px Segoe UI'; g.textAlign = 'center';
    g.fillText('−' + cap.toFixed(2), x0 + 18, y + bh + 16);
    g.fillText('0', mid, y + bh + 16);
    g.fillText('+' + cap.toFixed(2), x1 - 18, y + bh + 16);
    g.fillText('cap ' + ctl.capPct + ' %', mid, y - 10);
  }
  function roundRect(g, x, y, w, h, r) {
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }

  // ---------------- Motor torque meter: the whole motor range ----------------
  // Scale = the motor's peak (8.36 N·m). Marks: rated (2.39 N·m = 100 %), the drive's ceiling
  // (6072h, 300 % on the bench drive), the app's hard cap (50 %). The teal band is the cap in use.
  const meter = { peakPos: 0, peakNeg: 0, knobMm: +(localStorage.getItem('hkl-knob-mm') || 50) };
  $('meterKnob').value = meter.knobMm;
  $('meterKnob').onchange = e => { meter.knobMm = clamp(+e.target.value || 50, 10, 300); localStorage.setItem('hkl-knob-mm', meter.knobMm); };
  $('meterReset').onclick = () => { meter.peakPos = meter.peakNeg = 0; };
  function drawMeter() {
    const { g, w, h } = fit($('gMeter'));
    g.clearRect(0, 0, w, h);
    const PEAK = C.PEAK_NM || 8.36, R = C.RATED_NM;
    const x0 = 10, x1 = w - 10, mid = (x0 + x1) / 2, half = (x1 - x0) / 2;
    const X = nm => mid + clamp(nm / PEAK, -1, 1) * half;
    const y = 30, bh = 22;
    g.fillStyle = '#0b1224'; roundRect(g, x0, y, x1 - x0, bh, 8); g.fill();
    // zones: beyond rated (amber), beyond drive ceiling (red)
    const ceil = 3 * R;
    for (const s of [1, -1]) {
      g.fillStyle = 'rgba(245,158,11,.10)'; g.fillRect(X(s * R), y, X(s * ceil) - X(s * R), bh);
      g.fillStyle = 'rgba(239,68,68,.16)'; g.fillRect(X(s * ceil), y, X(s * PEAK) - X(s * ceil), bh);
    }
    // cap band
    const cap = ctl.capNm();
    g.fillStyle = 'rgba(45,212,191,.22)'; g.fillRect(X(-cap), y, X(cap) - X(-cap), bh);
    // ticks + labels
    g.font = '600 10.5px Segoe UI'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    const tick = (nm, label, col) => {
      for (const s of nm ? [1, -1] : [1]) {
        const x = X(s * nm);
        g.fillStyle = col; g.fillRect(x - 1, y - 6, 2, bh + 12);
        if (label) g.fillText((s < 0 && nm ? '−' : '') + label, x, s > 0 ? y - 10 : y + bh + 18);
      }
    };
    tick(0, '0', '#fff');
    tick(C.HARD_CAP_PCT / 100 * R, 'app max ' + C.HARD_CAP_PCT + '%', 'rgba(45,212,191,.8)');
    tick(R, 'rated ' + R.toFixed(2), COL.amber);
    tick(ceil, 'drive 300%', COL.red);
    tick(PEAK, 'peak ' + PEAK.toFixed(2), '#7f1d1d');
    // bars: app command (teal, top half) and drive report (amber, bottom half)
    const cmd = ctl.out, drv = ctl.driveTqNm;
    g.fillStyle = COL.teal; g.shadowColor = COL.teal; g.shadowBlur = 8;
    g.fillRect(Math.min(mid, X(cmd)), y + 3, Math.abs(X(cmd) - mid), bh / 2 - 4);
    if (drv != null) {
      g.fillStyle = COL.amber; g.shadowColor = COL.amber;
      g.fillRect(Math.min(mid, X(drv)), y + bh / 2 + 1, Math.abs(X(drv) - mid), bh / 2 - 4);
      meter.peakPos = Math.max(meter.peakPos, drv); meter.peakNeg = Math.min(meter.peakNeg, drv);
    }
    g.shadowBlur = 0;
    for (const p of [meter.peakPos, meter.peakNeg]) if (p) { g.fillStyle = '#fff'; g.fillRect(X(p) - 1.5, y - 2, 3, bh + 4); }
    // readouts
    const pc = nm => (nm / R * 100).toFixed(1) + ' %';
    const txt = (id, t) => { const e = $(id); if (e.textContent !== t) e.textContent = t; };
    txt('mrCmd', cmd.toFixed(3) + ' N·m · ' + pc(cmd));
    txt('mrDrv', drv == null ? 'no drive (simulator)' : drv.toFixed(3) + ' N·m · ' + pc(drv));
    const pk = Math.max(meter.peakPos, -meter.peakNeg);
    txt('mrPeak', drv == null ? '–' : pk.toFixed(3) + ' N·m · ' + pc(pk));
    const ref = drv == null ? Math.abs(cmd) : Math.abs(drv), r = meter.knobMm / 2000;
    txt('mrRim', (ref / r).toFixed(0) + ' N ≈ ' + (ref / r / 9.81).toFixed(1) + ' kg pull');
  }

  // ---------------- Speed gauge ----------------
  function drawSpeed() {
    const { g, w, h } = fit($('gSpeed'));
    g.clearRect(0, 0, w, h);
    const cx = w / 2, cy = h * 0.62, r = Math.min(w / 2 - 8, h * 0.55);
    const max = ctl.tripRpm * 1.25, rpm = Math.abs(toRpm(ctl.w));
    const A0 = -2.2, A1 = 2.2, aOf = v => lerp(A0, A1, clamp(v / max, 0, 1));
    g.lineCap = 'round'; g.lineWidth = 10;
    g.strokeStyle = '#1d2947'; arc(g, cx, cy, r, A0, A1); g.stroke();
    g.strokeStyle = 'rgba(239,68,68,.35)'; arc(g, cx, cy, r, aOf(ctl.tripRpm), A1); g.stroke();
    const f = rpm / ctl.tripRpm;
    g.strokeStyle = f > 0.85 ? COL.red : f > 0.6 ? COL.amber : COL.blue;
    g.shadowColor = g.strokeStyle; g.shadowBlur = 10;
    if (rpm > 1.5) { arc(g, cx, cy, r, A0, aOf(rpm)); g.stroke(); }   // ignore encoder noise (±1 count ≈ ±0.5 rpm)
    g.shadowBlur = 0; g.lineCap = 'butt';
    const [tx1, ty1] = P(cx, cy, r + 9, aOf(ctl.tripRpm)), [tx2, ty2] = P(cx, cy, r - 9, aOf(ctl.tripRpm));
    g.strokeStyle = COL.red; g.lineWidth = 3; g.beginPath(); g.moveTo(tx1, ty1); g.lineTo(tx2, ty2); g.stroke();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = COL.text; g.font = '700 22px Segoe UI'; g.fillText(rpm > 1.5 ? Math.round(rpm) : 0, cx, cy - 4);
    g.fillStyle = COL.dim; g.font = '600 11px Segoe UI'; g.fillText('rpm', cx, cy + 14);
    g.fillStyle = COL.red; g.fillText('trip ' + ctl.tripRpm, cx, cy + r * 0.62 + 8);
  }

  // ---------------- Cap use ----------------
  function drawCap() {
    const { g, w, h } = fit($('gCap'));
    g.clearRect(0, 0, w, h);
    const cx = w / 2, cy = h / 2, r = Math.min(w, h) / 2 - 10, f = ctl.capUse;
    g.lineWidth = 10; g.strokeStyle = '#1d2947'; g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.stroke();
    g.strokeStyle = heatSmooth(f * 1.2); g.lineCap = 'round';
    if (f > 0.005) { arc(g, cx, cy, r, 0, f * TAU); g.stroke(); }
    g.lineCap = 'butt';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = COL.text; g.font = '700 20px Segoe UI'; g.fillText(Math.round(f * 100) + '%', cx, cy - 4);
    g.fillStyle = ctl.atCap ? COL.red : COL.dim; g.font = '600 10px Segoe UI';
    g.fillText(ctl.atCap ? 'AT CAP' : 'at cap', cx, cy + 14);
  }

  // ---------------- Feel panel ----------------
  function feelTitle(id) {
    return ({ spring: 'Angle trace (return to zero)', pid: 'PID trace · angle and P / I / D',
      flywheel: 'Flywheel · virtual wheel vs shaft', choc: 'Chocolate Wheel · wheel vs shaft', nonnewt: 'Feel curve · resistance vs speed',
      drag: 'Feel curve · resistance vs speed', setpos: 'Feel curve · resistance vs speed',
      notch: 'Detent landscape · ball = shaft, ✋ = your hand', switch: 'Detent landscape · ball = shaft, ✋ = your hand',
      endstop: 'Feel curve · torque vs angle', magnet: 'Feel curve · torque vs angle',
      ratchet: 'Feel curve · torque vs angle',
      texture: 'Texture landscape · ball = shaft, ✋ = your hand', free: 'Speed trace',
      drone: 'Drone trace · body angle, knob and P / I / D', menu: 'Feel curve · torque vs angle',
      radio: 'Feel curve · torque vs angle (stations pull you in)', bungee: 'Feel curve · torque vs angle',
      backlash: 'Feel curve · load resistance vs speed', safe: 'Feel curve · torque vs angle',
      pair: 'Angle trace · knob A (teal) and knob B (violet)',
      clock: 'Clock · how far the knob is from the right time', metro: 'Metronome · arm (white) and beat (teal)' })[id] || 'Feel';
  }

  function axes(g, x0, y0, x1, y1) {
    g.strokeStyle = '#1d2947'; g.lineWidth = 1;
    for (let i = 0; i <= 4; i++) { const y = lerp(y0, y1, i / 4); g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke(); }
    g.strokeStyle = '#33456e'; g.beginPath(); g.moveTo(x0, (y0 + y1) / 2); g.lineTo(x1, (y0 + y1) / 2); g.stroke();
  }
  function label(g, t, x, y, c, align) { g.fillStyle = c || COL.dim; g.font = '600 10.5px Segoe UI'; g.textAlign = align || 'left'; g.textBaseline = 'middle'; g.fillText(t, x, y); }

  function drawFeel() {
    const { g, w, h } = fit($('gFeel'));
    g.clearRect(0, 0, w, h);
    const x0 = 36, x1 = w - 8, y0 = 6, y1 = h - 18, ym = (y0 + y1) / 2;
    axes(g, x0, y0, x1, y1);
    const mode = ctl.mode, p = ctl.params[mode], cap = Math.max(ctl.capNm(), 1e-6);
    const yT = T => ym - clamp(T / cap, -1.05, 1.05) * (y1 - y0) / 2;

    const trace = (key, scale, color, width) => {
      if (history.length < 2) return;
      const tEnd = history[history.length - 1].t, span = 8;
      g.strokeStyle = color; g.lineWidth = width || 2; g.beginPath();
      history.forEach((s, i) => {
        const x = lerp(x0, x1, 1 - (tEnd - s.t) / span), y = ym - clamp(key(s) / scale, -1.05, 1.05) * (y1 - y0) / 2;
        i ? g.lineTo(x, y) : g.moveTo(x, y);
      });
      g.stroke();
    };

    if (mode === 'pair') {                          // v0.4.0: both knobs' angles
      const pp = ctl.params.pair, sc = pp.kind === 1 ? Math.max(30, pp.key * 1.15) : 360;
      trace(s => s.ang, sc, COL.teal, 2);
      trace(s => s.angB || 0, sc, COL.violet, 2);
      label(g, '+' + Math.round(sc) + '°', 2, y0 + 6); label(g, '−' + Math.round(sc) + '°', 2, y1 - 6);
      label(g, 'A', x1 - 40, y0 + 8, COL.teal); label(g, 'B', x1 - 20, y0 + 8, COL.violet);
      return;
    }

    if (mode === 'clock' || mode === 'metro') {      // v0.5.0 Responsive
      const wrapD = x => x - 360 * Math.floor((x + 180) / 360);
      g.strokeStyle = 'rgba(45,212,191,.5)'; g.setLineDash([5, 5]); g.beginPath(); g.moveTo(x0, ym); g.lineTo(x1, ym); g.stroke(); g.setLineDash([]);
      if (mode === 'clock') {
        trace(s => wrapD((s.ang || 0) - (s.tg || 0)), 12, '#ffffff', 2.5);       // 12 deg = 2 s of clock
        if (p.units) { label(g, '+12° ahead', 2, y0 + 6); label(g, '−12° behind', 2, y1 - 6); }
        else { label(g, '+2 s ahead', 2, y0 + 6); label(g, '−2 s behind', 2, y1 - 6); }
        label(g, 'on time', 2, ym, COL.teal);
        const sec = Math.floor(daySec() % 60);
        label(g, `second hand: ${sec} s past the minute`, x1, y0 + 8, COL.teal, 'right');
      } else {
        const sc = Math.max(10, p.swing * 1.3);
        trace(s => s.tg || 0, sc, COL.teal, 1.5);
        trace(s => s.ang, sc, '#ffffff', 2.5);
        label(g, '+' + Math.round(sc) + '°', 2, y0 + 6); label(g, '−' + Math.round(sc) + '°', 2, y1 - 6);
        label(g, `${p.bpm} bpm · ${Math.round(p.beats)} beats a bar`, x1, y0 + 8, COL.teal, 'right');
      }
      label(g, '8 s', x0, h - 6); label(g, 'now', x1, h - 6, COL.dim, 'right');
      return;
    }

    if (mode === 'spring' || mode === 'pid' || mode === 'free' || mode === 'flywheel' || mode === 'choc' || mode === 'drawer' || mode === 'drone') {
      if (mode === 'free') {
        const sc = Math.max(60, ctl.tripRpm);
        trace(s => s.rpm, sc, COL.blue, 2);
        label(g, '+' + sc, 2, y0 + 6); label(g, '−' + sc, 2, y1 - 6); label(g, 'rpm', 2, ym);
      } else if (mode === 'flywheel' || mode === 'choc' || mode === 'drawer') {
        const sc = Math.max(60, ctl.tripRpm);
        trace(s => s.wv, sc, COL.blue, 3);
        trace(s => s.rpm, sc, COL.teal, 1.5);
        label(g, '+' + sc + ' rpm', 2, y0 + 6); label(g, '−' + sc, 2, y1 - 6);
        const p2 = ctl.params[mode], r = (p2.dia || 0) / 2000, Jv = mode === 'drawer' ? p2.mass * HK.C.DRAWER_R * HK.C.DRAWER_R : 0.5 * p2.mass * r * r;
        const E = 0.5 * Jv * ctl.st.wv * ctl.st.wv;
        label(g, `wheel ${Math.round(toRpm(ctl.st.wv))} rpm · ${E.toFixed(2)} J · ${(Jv * 1e4).toFixed(1)}×10⁻⁴ kg·m²`, x1, y0 + 8, COL.blue, 'right');
        label(g, 'shaft', x1, y1 - 6, COL.teal, 'right');
      } else {
        const full = mode === 'spring' ? Math.min(springFullDeg(p.stiff), 720) : mode === 'drone' ? 60 : 90;
        const sc = Math.max(10, full * 1.2);
        g.strokeStyle = 'rgba(45,212,191,.5)'; g.setLineDash([5, 5]); g.beginPath(); g.moveTo(x0, ym); g.lineTo(x1, ym); g.stroke(); g.setLineDash([]);
        if (mode === 'pid') {
          trace(s => s.pid.p, cap, 'rgba(96,165,250,.8)', 1.5);
          trace(s => s.pid.i, cap, 'rgba(245,158,11,.9)', 1.5);
          trace(s => s.pid.d, cap, 'rgba(167,139,250,.9)', 1.5);
          label(g, 'P', x1 - 60, y0 + 8, COL.blue); label(g, 'I', x1 - 44, y0 + 8, COL.amber); label(g, 'D', x1 - 28, y0 + 8, COL.violet);
          label(g, 'angle', x1 - 100, y0 + 8, COL.text);
        }
        if (mode === 'drone') {
          const U = HK.C.DRONE_U;
          trace(s => s.pid.p || 0, U, 'rgba(96,165,250,.8)', 1.5);
          trace(s => s.pid.i || 0, U, 'rgba(245,158,11,.9)', 1.5);
          trace(s => s.pid.d || 0, U, 'rgba(167,139,250,.9)', 1.5);
          trace(s => r2d(s.pid.body || 0), sc, COL.teal, 2.5);
          label(g, 'P', x1 - 60, y0 + 8, COL.blue); label(g, 'I', x1 - 44, y0 + 8, COL.amber); label(g, 'D', x1 - 28, y0 + 8, COL.violet);
          label(g, 'drone', x1 - 150, y0 + 8, COL.teal); label(g, 'knob', x1 - 100, y0 + 8, COL.text);
          const B = HK.droneBody(p);
          label(g, `tilt ${Math.round(r2d(ctl.st.db || 0))}° · thrust/weight ${B.twr.toFixed(1)} · motor lag ${Math.round(B.tauM * 1000)} ms`, x0 + 4, y1 - 8, COL.dim);
        }
        trace(s => s.ang, sc, '#ffffff', 2.5);
        label(g, '+' + Math.round(sc) + '°', 2, y0 + 6); label(g, '−' + Math.round(sc) + '°', 2, y1 - 6); label(g, '0°', 2, ym, COL.teal);
      }
      label(g, '8 s', x0, h - 6); label(g, 'now', x1, h - 6, COL.dim, 'right');
      return;
    }

    // Detent landscape: valleys = resting places. Window follows your hand, so you see the
    // ball (shaft) stick in a valley while the hand pulls ahead, then hop over the hill.
    if (mode === 'notch' || mode === 'switch' || mode === 'texture') {
      const rel = r2d(ctl.theta - ctl.zero);
      const handRel = sim.hand.held ? r2d(sim.hand.target - ctl.zero) : rel;
      const unit = mode === 'notch' ? p.step : mode === 'switch' ? 360 / p.n : p.grain;
      const span = mode === 'switch' ? unit * 1.3 : unit * 5;     // half-width, degrees
      const c0 = handRel;
      const N = 300, E = new Array(N + 1);
      const Tat = dg => {
        const th = d2r(dg);
        if (mode === 'texture') return 0.5 * (modeTorque(mode, p, th, 1, 0, cap, null).T + modeTorque(mode, p, th, -1, 0, cap, null).T);
        return modeTorque(mode, p, th, 1e-9, 0, cap, null).T;
      };
      let e = 0, dA = d2r(2 * span / N);
      for (let i = 0; i <= N; i++) { const dg = c0 - span + 2 * span * i / N; if (i) e -= Tat(dg) * dA; E[i] = e; }
      let lo = Math.min(...E), hi = Math.max(...E); if (hi - lo < 1e-9) hi = lo + 1e-9;
      const yE = v => y1 - 6 - (v - lo) / (hi - lo) * (y1 - y0 - 22);
      const xA = dg => lerp(x0, x1, (dg - (c0 - span)) / (2 * span));
      // filled landscape
      const fill = g.createLinearGradient(0, y0, 0, y1);
      fill.addColorStop(0, 'rgba(45,212,191,.28)'); fill.addColorStop(1, 'rgba(45,212,191,.02)');
      g.beginPath(); g.moveTo(x0, y1);
      for (let i = 0; i <= N; i++) g.lineTo(lerp(x0, x1, i / N), yE(E[i]));
      g.lineTo(x1, y1); g.closePath(); g.fillStyle = fill; g.fill();
      g.strokeStyle = COL.teal; g.lineWidth = 2.5; g.beginPath();
      for (let i = 0; i <= N; i++) { const x = lerp(x0, x1, i / N), y = yE(E[i]); i ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.stroke();
      // hand marker and the "stretch" between hand and shaft
      const ib = clamp(Math.round((rel - (c0 - span)) / (2 * span) * N), 0, N);
      const bx = xA(rel), by = yE(E[ib]) - 8, hx = xA(handRel);
      if (sim.hand.held) {
        g.strokeStyle = 'rgba(167,139,250,.9)'; g.lineWidth = 2; g.setLineDash([3, 4]);
        g.beginPath(); g.moveTo(hx, y0 + 4); g.lineTo(hx, y1); g.stroke(); g.setLineDash([]);
        g.strokeStyle = 'rgba(167,139,250,.7)'; g.lineWidth = 3;
        g.beginPath(); g.moveTo(bx, by); g.lineTo(hx, by); g.stroke();
        label(g, '✋ hand', hx + 4, y0 + 10, COL.violet);
      }
      if (bx >= x0 - 8 && bx <= x1 + 8) {
        g.fillStyle = '#fff'; g.shadowColor = COL.teal; g.shadowBlur = 16;
        g.beginPath(); g.arc(clamp(bx, x0, x1), by, 7, 0, TAU); g.fill(); g.shadowBlur = 0;
      }
      label(g, (c0 - span).toFixed(1) + '°', x0, h - 6);
      label(g, (c0 + span).toFixed(1) + '°', x1, h - 6, COL.dim, 'right');
      label(g, 'valleys = resting places', (x0 + x1) / 2, h - 6, COL.dim, 'center');
      return;
    }

    // Curves: torque against speed or angle
    const bySpeed = mode === 'drag' || mode === 'nonnewt' || mode === 'setpos' || mode === 'backlash';
    if (mode === 'menu') label(g, `item ${(ctl.st.menuIdx || 0) + 1} of ${Math.round(p.n)}`, x1, y0 + 8, COL.teal, 'right');
    if (mode === 'radio') label(g, `station ${ctl.st.station || 0}`, x1, y0 + 8, COL.amber, 'right');
    if (mode === 'safe') {
      label(g, `number ${safeNumber()} · ${safeStageText()}`, x1, y0 + 8, ctl.st.safeOpen ? COL.green : COL.teal, 'right');
    }
    let xs = [], xNow, xLabel;
    if (bySpeed) {
      const R = ctl.tripRpm;
      for (let i = 0; i <= 200; i++) xs.push(lerp(-R, R, i / 200));
      xNow = toRpm(ctl.w); xLabel = v => Math.round(v) + ' rpm';
      g.strokeStyle = COL.teal; g.lineWidth = 2.5; g.beginPath();
      xs.forEach((v, i) => { const T = modeTorque(mode, p, 0, fromRpm(v), 0, cap, null).T, x = lerp(x0, x1, i / 200), y = yT(T); i ? g.lineTo(x, y) : g.moveTo(x, y); });
      g.stroke();
      if (mode === 'nonnewt' && p.shock > 0) {      // with a sharp flick
        g.strokeStyle = 'rgba(245,158,11,.7)'; g.setLineDash([4, 4]); g.beginPath();
        xs.forEach((v, i) => { const T = modeTorque(mode, p, 0, fromRpm(v), 600 * Math.sign(v), cap, null).T, x = lerp(x0, x1, i / 200), y = yT(T); i ? g.lineTo(x, y) : g.moveTo(x, y); });
        g.stroke(); g.setLineDash([]);
        label(g, 'with a sudden flick', x1, y0 + 8, COL.amber, 'right');
      }
      const xn = lerp(x0, x1, (clamp(xNow, -R, R) + R) / (2 * R));
      dot(g, xn, yT(ctl.effT));
      label(g, xLabel(-R), x0, h - 6); label(g, '0', (x0 + x1) / 2, h - 6, COL.dim, 'center'); label(g, xLabel(R), x1, h - 6, COL.dim, 'right');
    } else {
      const rel = r2d(ctl.theta - ctl.zero);
      let span;
      if (mode === 'endstop' || mode === 'magnet') span = p.range + 25;
      else if (mode === 'switch') span = 360 / p.n * 1.6;
      else if (mode === 'texture') span = Math.max(10, p.grain * 10);
      else if (mode === 'menu') span = (Math.round(p.n) - 1) * p.step / 2 + p.step * 1.5;
      else if (mode === 'radio') span = 360 / p.n * 1.5;
      else if (mode === 'bungee') span = p.slack + p.stretch * 1.3 + 5;
      else if (mode === 'latch') span = (p.out + p.push) / 2 + 12;
      else if (mode === 'safe') span = 3.6 * 4;
      else span = Math.max(4 * p.step, 6);
      const c0 = mode === 'latch' ? (p.push - p.out) / 2 : (mode === 'endstop' || mode === 'magnet' || mode === 'bungee') ? 0
        : mode === 'menu' ? (Math.round(p.n) - 1) * p.step / 2 : rel;
      const wDir = mode === 'ratchet' ? p.dir : 1;
      const curve = (wv, color, dash) => {
        g.strokeStyle = color; g.lineWidth = 2.5; g.setLineDash(dash || []); g.beginPath();
        for (let i = 0; i <= 300; i++) {
          const dg = c0 - span + 2 * span * i / 300;
          const T = modeTorque(mode, p, d2r(dg), wv, 0, cap, null).T;
          const x = lerp(x0, x1, i / 300), y = yT(T); i ? g.lineTo(x, y) : g.moveTo(x, y);
        }
        g.stroke(); g.setLineDash([]);
      };
      curve(wDir * 2, COL.teal);
      if (mode === 'ratchet') { curve(-wDir * 2, 'rgba(96,165,250,.8)', [5, 4]); label(g, 'tightening: the nut', x1, y0 + 8, COL.teal, 'right'); label(g, 'backing off: clicks (dashed)', x1, y0 + 22, COL.blue, 'right'); }
      const xn = lerp(x0, x1, (rel - (c0 - span)) / (2 * span));
      if (xn >= x0 && xn <= x1) dot(g, xn, yT(ctl.effT));
      label(g, (c0 - span).toFixed(1) + '°', x0, h - 6); label(g, (c0 + span).toFixed(1) + '°', x1, h - 6, COL.dim, 'right');
    }
    label(g, '+cap', 2, y0 + 6); label(g, '−cap', 2, y1 - 6); label(g, '0', 2, ym);
  }
  function dot(g, x, y) {
    g.fillStyle = '#fff'; g.shadowColor = COL.teal; g.shadowBlur = 14;
    g.beginPath(); g.arc(x, y, 6, 0, TAU); g.fill(); g.shadowBlur = 0;
  }

  // ---------------- Status ----------------
  function pill(cls, text, blink) { return `<span class="pill ${cls}${blink ? ' blink' : ''}"><i></i>${text}</span>`; }
  // Fixed slots: badges light up or dim, they never appear/disappear, so nothing on the page moves.
  // Flickery flags are held on for 0.7 s.
  const held = {};
  function latch(key, on) { const now = performance.now(); if (on) held[key] = now; return now - (held[key] || -1e9) < 700; }
  const slots = {};
  function setSlot(key, cls, text, on, blink) {
    let el = slots[key];
    if (!el) { el = document.createElement('span'); el.innerHTML = '<i></i><b></b>'; $('status').appendChild(el); slots[key] = el; }
    const c = `pill slot-${key} ${on ? cls : 'off'}${blink && on ? ' blink' : ''}`;
    if (el.className !== c) el.className = c;
    const b = el.querySelector('b'); if (b.textContent !== text) b.textContent = text;
  }
  // v0.3.1 (psionic001: the orange alerts vanish before you can read them): every alert stays in the top bar for 20 s
  let alertText = '', alertAt = -1e9, alertKey = '';
  // 3 Dec (psionic001: "allow show and hide of the status pills ... a little status link word with right arrow"):
  // folded by default, remembered; while folded, the dot on the toggle takes the colour of the most urgent badge
  const STATUS_OPEN = 'hkl-status-open';
  function setStatusOpen(open) {
    if (!$('statusToggle')) { $('status').hidden = false; return; }     // an old cached page without the toggle: just show them
    $('status').hidden = !open;
    $('statusToggle').setAttribute('aria-expanded', open ? 'true' : 'false');
    $('statusToggle').querySelector('.chev').textContent = open ? '▾' : '▸';
    localStorage.setItem(STATUS_OPEN, open ? '1' : '');
  }
  setStatusOpen(!!localStorage.getItem(STATUS_OPEN));
  if ($('statusToggle')) $('statusToggle').onclick = () => setStatusOpen($('status').hidden);
  function statusDot() {
    const lit = Object.values(slots).filter(el => !el.classList.contains('off'));
    const worst = ['red', 'amber', 'violet', 'green'].find(c => lit.some(el => el.classList.contains(c) && !el.classList.contains('slot-cap')))
      || (lit.some(el => el.classList.contains('slot-cap') && el.classList.contains('red')) ? 'red' : '');
    const d = $('statusToggle'); if (!d) return;
    const want = 'status-toggle' + (worst ? ' dot-' + worst : '');
    if (d.className !== want) d.className = want;
    const tip = lit.map(el => el.textContent.trim()).join('  ·  ');
    if (d.title !== tip) d.title = tip;
  }
  function drawStatus() {
    const st = ctl.state, act = st === 'active';
    const notice = ctl.time < ctl.noticeUntil ? ctl.notice : '';
    if (notice && notice + ctl.noticeUntil !== alertKey) { alertKey = notice + ctl.noticeUntil; alertText = notice; alertAt = performance.now(); }
    const alertAge = (performance.now() - alertAt) / 1000;
    setSlot('alert', 'amber', alertAge < 20 ? `${alertText} (${Math.round(alertAge)} s ago)` : 'No alerts', alertAge < 20, alertAge < 3);
    const [dc, dt, db] = act ? ['green', 'ACTIVE', false]
      : st === 'waiting' ? ['amber', notice ? 'ENABLED · torque cut, turn to resume' : 'ENABLED · turn the knob to start', true]
      : st === 'stopped' ? ['red', 'STOPPED · ' + ctl.stopReason, true]
      : ['grey', 'DISABLED · zero torque', false];
    const lab = bridge.label ? bridge.label() : null;
    setSlot('sim', lab ? lab[0] : 'teal', lab ? lab[1] : 'SIMULATOR', true);
    const ov = bridge.statusOverride ? bridge.statusOverride() : null;
    if (ov) setSlot('drive', ov[0], ov[1], true, ov[2]); else setSlot('drive', dc, dt, true, db);
    setSlot('cap', ctl.capUnlocked ? 'red' : 'amber', `Cap ${ctl.capEff()} %${ctl.capEff() < ctl.capPct ? ' (held, this mode)' : ''} · ${ctl.capNm().toFixed(2)} N·m${ctl.capUnlocked ? ' · FULL POWER' : ''}`, true);
    setSlot('loss', 'grey', `Copper ≈ ${ctl.copperW.toFixed(1)} W`, true);
    setSlot('limit', 'amber', 'Loop-rate limit', latch('limit', ctl.limited && act));
    setSlot('gov', 'amber', 'Speed-limited', latch('gov', ctl.governed && act));
    const singing = latch('sing', ctl.sing.on && ctl.singAmp > 0 && act);
    setSlot('sing', 'violet', ctl.singHz > 0 && singing ? `Sound ${Math.round(ctl.singHz)} Hz` : 'Sound', singing);
    statusDot();
    $('enableBtn').disabled = act || st === 'waiting' || (bridge.enableBlocked ? bridge.enableBlocked() : false);
    // 3 Dec: ENABLE shows it coming online: dark blue, wiped left to right with bright blue
    let pr = bridge.startProgress ? bridge.startProgress() : null;
    const eb = $('enableBtn'), sinceClick = performance.now() - enClickAt;
    // 3 Dec (psionic001: "we lost the button animation"): after STOP the drive is still connected, so ENABLE is
    // instant and the start-up wipe never ran. Give that a quick 0.6 s wipe ending in the ONLINE light blue.
    if (pr == null && sinceClick < 700) pr = Math.min(1, sinceClick / 450);
    eb.classList.toggle('live', act || st === 'waiting');
    { const t = act || st === 'waiting' ? 'ONLINE' : 'ENABLE'; if (eb.textContent !== t) eb.textContent = t; }   // 3 Dec (psionic001): ONLINE once the motor is live
    if (pr == null) {
      if (eb.classList.contains('starting')) { eb.classList.remove('starting'); enProg = 0; }
    } else {
      enProg += (pr - enProg) * 0.1;
      eb.classList.add('starting');
      eb.style.setProperty('--prog', (100 * enProg).toFixed(1) + '%');
    }
    $('limitNote').classList.toggle('lit', latch('limit', false));
    const bh = bridge.hint ? bridge.hint() : null;
    $('dialHint').textContent = alertAge < 20 ? 'ALERT: ' + alertText + (bh ? '  ·  ' + bh : '') : bh ? bh : notice && st === 'waiting' ? notice
      : st === 'disabled' ? 'Drive disabled. Press ENABLE, then turn the knob with the mouse.'
      : st === 'stopped' ? 'Stopped. Press ENABLE to start again.'
      : st === 'waiting' ? 'Enabled. No torque until you turn the knob by hand.'
      : 'Drag the knob with the mouse to turn it. Let go to release it.';
  }

  // ---------------- Main loop ----------------
  function frame(now) {
    if (bridge.active()) bridge.frame(now); else runSim(now);
    drawDial(); drawTorque(); drawSpeed(); drawCap(); drawFeel(); drawMeter(); drawStatus(); audioUpdate();
    const sum = `cap ${ctl.capPct} % · trip ${ctl.tripRpm} rpm`;
    if ($('safetySum').textContent !== sum) $('safetySum').textContent = sum;
    requestAnimationFrame(frame);
  }
  renderModePanel();
  requestAnimationFrame(frame);

  window.HKL = { ctl, sim, ctl2, sim2, pair, hand, history, bridge, settingsPayload, renderModePanel, flash, doStop, setSafety, selectMode, setSafetyOpen,
                 GAME, ICONS, COL, buildGamesMenu, selectGame, buildParam, save, isGame,
                 getGrip: () => gripObj.grip };   // used by live.js; also handy in the browser console
})();
