'use strict';
/* Haptic Knob Lab - live link panel.
   Only does anything when the page is served by live/server.py. Opened any other way
   (double-click, or the simulator server), this file finds no API and the page stays a simulator. */
(async () => {
  const H = window.HKL;
  if (!H) return;
  const { ctl, sim, hand, history, bridge } = H;
  const { r2d, toRpm, TAU } = HK;

  // ---- Is the live server there? ----
  try {
    const r = await fetch('/api/status', { cache: 'no-store' });
    if (!r.ok) return;
    await r.json();
  } catch (e) { return; }

  let st = null, serverOk = true, lastOk = performance.now(), wasConnected = false;
  const $ = id => document.getElementById(id);
  // v0.4.0: with "Two knob demo" chosen in the mode list, every connect asks for a TWO-drive session
  const post = m => {
    if (m && m.cmd === 'connect') m = Object.assign({}, m, { pair: H.ctl.mode === 'pair' });
    return fetch('/api/cmd', { method: 'POST', headers: { 'Content-Type': 'application/json' },
                               body: JSON.stringify(m) }).catch(() => {});
  };

  let bootSeen = '';
  async function poll() {
    try {
      const r = await fetch('/api/status', { cache: 'no-store' });
      if (!r.ok) throw new Error(r.status);
      st = await r.json(); serverOk = true; lastOk = performance.now();
      // the server was restarted (e.g. the .bat after an update): load the new page by itself, no Ctrl+F5
      if (st.boot) { if (!bootSeen) bootSeen = st.boot; else if (st.boot !== bootSeen) { location.reload(); return; } }
    } catch (e) { serverOk = false; }
    setTimeout(poll, serverOk ? 15 : 500);
  }
  poll();

  // Hidden tab, minimised window or closed page: stop at once (the server's 0.5 s heartbeat is the backup).
  const stopIfLive = why => {
    if (!st || !(st.state === 'active' || st.state === 'waiting' || (st.drive && st.drive.target === 'on'))) return;
    fetch('/api/cmd', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ cmd: 'stop', why }) }).catch(() => {});
  };
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopIfLive('App window hidden or minimised'); });
  window.addEventListener('pagehide', () => stopIfLive('App page closed'));

  const connected = () => serverOk && st && st.source && st.source !== 'none' && st.stage !== 'off';
  bridge.active = connected;
  bridge.drive = () => connected() && st.source === 'drive';
  bridge.send = m => { if (serverOk) post(m); };
  bridge.twoKnob = () => !!(st && st.twoKnob);

  const STAGE_NAME = { off: 'Not connected', look: '1 · Look', listen: '2 · Listen', 'feel-wait': '3 · Feel (starting)',
                       feel: '3 · Feel', 'back-wait': '3 → 2', starting: 'Starting' };
  bridge.label = () => {
    if (!serverOk) return ['red', 'SERVER LOST'];
    if (!connected()) return ['teal', 'SIMULATOR · live server ready'];
    const who = (st.source === 'fake' ? 'FAKE DRIVE' : 'A6 DRIVE') + (st.twoKnob ? 'S ×2' : '');
    return [st.source === 'fake' ? 'violet' : (st.stage === 'feel' ? 'red' : 'amber'), `${who} · stage ${STAGE_NAME[st.stage] || st.stage}`];
  };
  bridge.statusOverride = () => {
    if (!connected()) return null;
    if (st.stage === 'look') return ['grey', 'READ ONLY · drive cannot be enabled', false];
    if (st.stage === 'listen') {
      if (st.state === 'active') return ['violet', 'SHADOW · computing, nothing sent to the drive', false];
      if (st.state === 'waiting') return ['violet', 'SHADOW · turn the knob', true];
    }
    if (st.stage === 'feel' && st.drive.target === 'on' && st.drive.state !== 'Operation enabled')
      return ['amber', 'Switching the drive on… (' + st.drive.state + ')', true];
    return null;
  };
  bridge.hint = () => {
    if (!serverOk) return 'Lost contact with the live server. The drive stops by itself within 0.5 s.';
    if (!connected()) return null;
    const real = st.source === 'drive';
    const turn = real ? 'Turn the real knob by hand.' : 'Drag the knob with the mouse (fake drive).';
    const dcs = st.dirCheck || {};
    if (st.stage === 'look' && (dcs.running || !dcs.ok)) return 'DIRECTION CHECK: ' + dcText(dcs, false);
    if (st.stage === 'look' && dcs.justPassed) return 'Direction check passed ✓ (' + dcDirs(dcs) + ').';
    if (st.stage === 'look') return 'Stage 1, read only. ' + turn + ' The angle shown comes from the drive.';
    if (st.stage === 'listen') return 'Stage 2: the drive ignores all commands. ENABLE runs the maths in shadow so you can see what it would do. ' + turn;
    if (st.stage === 'feel' && st.state === 'disabled') return 'Stage 3: drive ready, power stage off. Press ENABLE, then ' + (real ? 'turn the knob.' : 'drag the knob.');
    if (st.stage === 'feel' && st.state === 'stopped') return 'Stopped: ' + st.stopReason;
    if (st.stage === 'feel') return (real ? 'Live drive: turn the real knob.' : 'Fake drive: drag the knob with the mouse.')
      + ' STOP or Space switches the power stage off.';
    return null;
  };

  // ---- Telemetry onto the screen model ----
  let lastHistT = -1, lastHandSend = 0, handWasDown = false;
  bridge.frame = now => {
    const s = st;
    if (!s) return;
    for (const k of ['theta', 'zero', 'w', 'out', 'outUnits', 'effT', 'state', 'stopReason', 'limited', 'governed',
                     'atCap', 'capUse', 'copperW', 'singHz', 'singAmp', 'time', 'notice', 'noticeUntil'])
      if (k in s) ctl[k] = s[k];
    if (s.st) Object.assign(ctl.st, s.st);
    ctl.driveTqNm = (s.drive && s.drive.state === 'Operation enabled') ? (s.drive.torquePct || 0) / 100 * HK.C.RATED_NM
      : (s.drive && s.drive.state ? 0 : null);
    if (s.stage === 'look') ctl.out = ctl.effT = 0;
    // v0.4.0 Two knob demo: knob B and the pair state
    if (s.twoKnob && s.b) {
      const c2 = H.ctl2;
      for (const k of ['theta', 'zero', 'w', 'out', 'outUnits', 'effT', 'state', 'stopReason', 'time', 'notice', 'noticeUntil', 'capPct'])
        if (k in s.b) c2[k] = s.b[k];
      if (s.stage === 'look') c2.out = c2.effT = 0;
      if (s.pair) Object.assign(H.pair.ps, s.pair);
      if (ctl.mode !== 'pair') { ctl.mode = 'pair'; H.renderModePanel(); }
    }
    // fake hand
    const hs = hand.knob ? H.sim2 : sim;
    if (s.source === 'fake') {
      if (hand.down) {
        const dt = Math.max(1e-3, (now - (lastHandSend || now - 16)) / 1000);
        if (now - lastHandSend >= 15) {
          const wNew = (hand.target - hand.prevTarget) / dt;
          hand.w += 0.3 * (wNew - hand.w);
          hand.prevTarget = hand.target;
          post({ cmd: 'hand', knob: hand.knob || 0, held: true, target: hand.target, w: hand.w });
          lastHandSend = now;
        }
        hs.hand.held = true; hs.hand.target = hand.target;
      } else {
        const hc = hand.knob ? H.ctl2 : ctl;
        if (handWasDown) post({ cmd: 'hand', knob: hand.knob || 0, held: false, target: hc.theta, w: 0 });
        hand.target = hand.prevTarget = hc.theta; hand.w = 0;
        sim.hand.held = false; H.sim2.hand.held = false;
      }
      handWasDown = hand.down;
    } else { sim.hand.held = false; hand.down = false; }
    if (s.time !== lastHistT) {
      lastHistT = s.time;
      history.push({ t: s.time, ang: r2d(ctl.theta - ctl.zero), T: ctl.out, rpm: toRpm(ctl.w),
                     wv: toRpm(ctl.st.wv), pid: Object.assign({}, ctl.st.pid),
                     angB: s.twoKnob ? r2d(H.ctl2.theta - H.ctl2.zero) : 0 });
      while (history.length && history[0].t < s.time - 8) history.shift();
    }
  };

  // ---- Panel ----
  const card = document.createElement('div');
  card.className = 'card live-card';
  card.innerHTML = `
    <div class="card-head">
      <span class="mode-icon live-icon"><svg viewBox="0 0 24 24"><path d="M4 12h4l2-5 4 10 2-5h4"/></svg></span>
      <h2>Drive link</h2><span class="chip" id="lkChip">offline</span>
      <button type="button" class="fold-btn" id="lkFold" aria-expanded="true"><span class="fold-arrow">▾</span><span class="fold-txt">Hide</span></button>
    </div>
    <div class="lk-alert" id="lkAlert" hidden></div>
    <div id="lkFoldBody">
    <div class="steps" id="lkSteps">
      <span data-s="look">1 Look</span><span data-s="listen">2 Listen</span><span data-s="feel">3 Feel</span>
    </div>
    <div class="lk-auto" id="lkAuto" hidden></div>
    <div id="lkBody"></div>
    <details class="lk-log" open><summary>Event log</summary><div id="lkLog"></div></details>
    </div>`;
  document.querySelector('.safety-card').after(card);   // safety first, then the drive link
  // Collapsible (psionic001, 18 Nov); always starts expanded. Drive alerts stay visible when collapsed.
  card.querySelector('.card-head').classList.add('fold-head');
  card.querySelector('.card-head').onclick = e => {
    const fb = document.getElementById('lkFoldBody');
    fb.hidden = !fb.hidden; setFold(document.getElementById('lkFold'), !fb.hidden);
  };

  const body = $('lkBody');
  let rendered = '';
  // The stage-3 bench checklist is remembered for the rest of the day (psionic001, 18 Nov): once ticked,
  // later connections today show it already ticked.
  const CK_KEY = 'hkl-checklist-day';
  const ckToday = () => { try { const v = JSON.parse(localStorage.getItem(CK_KEY) || 'null');
    return v && v.day === new Date().toDateString() ? v.time : ''; } catch (e) { return ''; } };
  const ckMark = () => localStorage.setItem(CK_KEY, JSON.stringify({ day: new Date().toDateString(),
    time: new Date().toTimeString().slice(0, 5) }));
  // Guided mode (psionic001, 18 Nov): new users get every stage and the checklist; after the bring-up wizard
  // it is off, and Start goes straight to stage 3, stopping wherever something isn't right.
  const GUIDED_KEY = 'hkl-guided';
  const guided = () => !localStorage.getItem(WZ_DONE) || localStorage.getItem(GUIDED_KEY) === '1';
  let auto = null;
  // C06.20 test (psionic001, 18 Nov): leave the drive's runaway protection as it is, changing nothing in the drive
  const RUN_KEY = 'hkl-leave-c0620';
  // v0.3: removed from the screen. Every Er06.0 trip happened with this ticked; the app now always switches
  // C06.20 off for the session (and puts it back on Disconnect). RUN_KEY kept so old settings are ignored.
  const leaveRun = () => false;
  const runBox = () => '';
  const runBoxOld = () => `<label class="check lk-guided"><input type="checkbox" class="lkRunLeave" ${leaveRun() ? 'checked' : ''}>
      Leave C06.20 runaway protection alone (test: change nothing in the drive; if Er06.0 trips, power cycle)</label>`;
  // v0.2.15 speed mode: Drag, Non-Newtonian and Learn PID's D use the drive's own speed loop
  const SPD_KEY = 'hkl-speed-loop', SPD_HZ_KEY = 'hkl-speed-hz';
  // v0.3: speed mode hidden. It needed drive-specific gains (psionic001: no strange per-drive settings) and tripped;
  // the software honey element now gives the same feel in torque mode. Engine code kept for later study.
  const spdOn = () => false;
  const spdHz = () => Math.min(50, Math.max(5, +(localStorage.getItem(SPD_HZ_KEY) || 25)));
  const spdBox = () => '';
  const spdBoxOld = () => `<label class="check lk-guided"><input type="checkbox" class="lkSpdOn" ${spdOn() ? 'checked' : ''}>
      Speed mode (experimental): Drag, Non-Newtonian and Learn PID's D use the drive's own speed loop.
      Changes C01.01 speed loop gain to <input type="number" class="lkSpdHz" min="5" max="50" step="5" value="${spdHz()}"
      style="width:4.5em"> Hz (5 to 50; this bench drive is set to 15) and C01.02 to 512 ms, which turns the speed loop's
      integral off, while the app runs (both put back on Disconnect). Stops by itself if the drive resists
      differently from what was asked.</label>`;
  // v0.3.6 torque-filter test (psionic001 21 Nov): C01.03 for this session only. Never remembered: each Connect starts at "yours".
  let tfHz = 0;
  const tfBox = () => (st && st.twoKnob) ? '' : `<label class="check lk-tf">Torque filter C01.03 for this session:
      <select class="lkTf">${[[0, 'leave as it is (112 Hz on the bench drive)'], [200, '200 Hz (factory default)'], [400, '400 Hz']]
        .map(([v, t]) => `<option value="${v}" ${v === tfHz ? 'selected' : ''}>${t}</option>`).join('')}</select>
      <span class="lk-tf-note">Written to the drive before stage 2 (recorded first) and put back on Disconnect. Press Disconnect
      before you power off, so the motor goes back to 112 Hz for the rig.</span></label>`;
  const listenMsg = () => ({ cmd: 'listen', leaveRunaway: leaveRun(), speedLoop: { on: spdOn(), hz: spdHz() }, torqueFilterHz: (st && st.twoKnob) ? null : (tfHz || null) });
  const autoMsg = (t) => { const e = $('lkAuto'); if (!e) return; e.textContent = t || ''; e.hidden = !t; };
  function autoStart(enable) { auto = { t0: Date.now(), sent: {}, seen: false, lookAt: 0, enable: !!enable }; autoMsg('Starting: connecting…'); focusLink(); }
  // v0.4.0 (psionic001, 2 Dec): after Start, fold the Safety panel away so the Drive link (and the direction
  // check at its top) is in view. The Safety summary line stays visible; click it to open the panel again.
  function focusLink() {
    if (H.setSafetyOpen) H.setSafetyOpen(false);
    const fb = $('lkFoldBody'); if (fb && fb.hidden) { fb.hidden = false; setFold($('lkFold'), true); }
    setTimeout(() => { const c = $('lkFold') && $('lkFold').closest('.card'); if (c) c.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, 50);
  }
  function autoStop(msg) { auto = null; autoMsg(msg || ''); if (msg) H.flash(msg); }
  function autoStep(stage) {
    if (!auto || !st) return;
    if (stage === 'off') {
      // v0.3.2 one button: a reconnect was asked for (the drive would not switch on): connect again
      if (auto.reconnect && st && st.stage === 'off') {
        auto.reconnect = false; auto.seen = false; auto.t0 = Date.now(); auto.sent = {}; auto.lookAt = 0;
        autoMsg('Starting: reconnecting…'); post({ cmd: 'connect', fake: !!auto.fake, ifname: auto.ifname || '' });
      } else if (auto.seen && !auto.reconnect) autoStop('Quick start stopped: disconnected.');
      return;
    }
    if (auto.reconnect) return;
    auto.seen = true;
    const d = st.drive || {}, u = st.units || {};
    // v0.3.2 one button: put the app's own drive-setting changes back and reset a drive fault on the way
    if (auto.enable && stage === 'look' && st.pending && st.pending.length) {
      if (!auto.sent.restore) { auto.sent.restore = Date.now(); autoMsg('Starting: putting drive settings back…'); post({ cmd: 'restoreSettings' }); return; }
      if (Date.now() - auto.sent.restore < 3000) return;
    }
    if (auto.enable && d.fault && (stage === 'feel' || stage === 'listen')) {
      if (!auto.sent.reset) { auto.sent.reset = Date.now(); autoMsg('Starting: resetting the drive fault…'); post({ cmd: 'faultReset' }); return; }
      if (Date.now() - auto.sent.reset < 1500) return;
    }
    const why = d.fault ? 'the drive reports a fault' + (d.faultText ? ' (' + d.faultText + ')' : '')
      : (st.pending && st.pending.length) ? 'drive settings need putting back'
      : st.alert ? st.alert : '';
    if (why) return autoStop(auto.enable ? 'Could not switch on: ' + why + (/power cycle/.test(why) ? '. Switch the drive off and on at the mains, then press ENABLE.' : '.')
                                         : 'Quick start paused: ' + why + '. Carry on with the stage buttons below.');
    if (Date.now() - auto.t0 > 20000) return autoStop('Quick start timed out. Carry on with the stage buttons below.');
    if (stage === 'look') {
      if (!auto.lookAt) auto.lookAt = Date.now();
      const dcs = st.dirCheck || {};
      if (!dcs.ok) {                       // v0.4.0: wait (no time-out) while the user does the direction check
        auto.t0 = Date.now();
        if (!dcs.running && !auto.sent.dc) { auto.sent.dc = 1; post({ cmd: 'dirCheck', action: 'start' }); }
        autoMsg('Waiting: direction check (see Drive link panel). Start carries on after it.');
        return;
      }
      if (!auto.sent.listen && Date.now() - auto.lookAt > 500) { auto.sent.listen = 1; autoMsg('Starting: 1 kHz link…'); post(listenMsg()); }
    } else if (stage === 'listen' && st.stage === 'listen') {
      if (!u.verified) { auto.t0 = Date.now(); autoMsg('Waiting: counts per turn not measured on this connection. Run the one-turn check below; Start carries on after it.'); return; }
      const L = st.link || {};
      autoMsg(`Starting: checking the link (${(L.healthyS || 0).toFixed(1)} s clean)…`);
      if (!(st.gates || []).length && !auto.sent.feel) { auto.sent.feel = 1; post({ cmd: 'feel', checklist: true }); }
    } else if (stage === 'feel' && st.stage === 'feel') {
      if (auto.enable) { autoStop(''); post({ cmd: 'enable' }); H.flash('Enabled: turn the knob.'); }
      else { autoStop(''); H.flash('Ready: stage 3. Press ENABLE, then turn the knob.'); }
    }
  }

  // v0.3.2 ONE BUTTON (psionic001, 19 Nov: "so many faults and so many clicks to re-enable"). Once the bring-up
  // wizard is done (and Guided mode is off), the big ENABLE button does whatever is needed: connect with the
  // saved adapter, stage 2, stage 3, put settings back, reset a drive fault, reconnect if the drive refused to
  // switch on, then enable. No torque still flows until the knob is turned.
  const oneButtonOn = () => !!localStorage.getItem(WZ_DONE) && !guided();
  bridge.oneButton = () => {
    if (!serverOk || !oneButtonOn()) return false;
    if (!connected()) {
      const a = localStorage.getItem('hkl-adapter');
      if (!a) { H.flash('Choose the EtherCAT adapter in the Drive link panel first'); return true; }
      autoStart(true); auto.ifname = a; post({ cmd: 'connect', fake: false, ifname: a }); return true;
    }
    if (st.stage === 'feel' && /did not enable|switched off by itself|left OP/.test(st.stopReason || '') && !(st.drive || {}).fault) {
      autoStart(true); auto.reconnect = true; auto.fake = st.source === 'fake'; auto.ifname = localStorage.getItem('hkl-adapter') || '';
      autoMsg('Starting: the drive would not switch on; reconnecting…'); post({ cmd: 'disconnect' }); return true;
    }
    if (st.stage === 'feel' && !(st.drive || {}).fault) return false;      // plain ENABLE
    autoStart(true); auto.seen = true; auto.fake = st.source === 'fake'; return true;
  };
  bridge.enableBlocked = () => connected() && !['listen', 'feel'].includes(st.stage) && !oneButtonOn();
  const btn = (id, text, cls) => `<button class="btn ${cls || 'btn-ghost'} lk-btn" id="${id}">${text}</button>`;
  const row = (k, id) => `<div class="kv"><span>${k}</span><b id="${id}">–</b></div>`;

  async function fillAdapters(id) {
    const sel = $(id || 'lkAdapter'); if (!sel) return;
    let list = [];
    try { list = await (await fetch('/api/adapters')).json(); } catch (e) { /* */ }
    const saved = localStorage.getItem('hkl-adapter') || '';
    sel.innerHTML = '<option value="">Choose the EtherCAT network adapter…</option>' +
      list.map(a => `<option value="${a.name}">${a.desc || a.name}</option>`).join('');
    if (saved && list.some(a => a.name === saved)) sel.value = saved;
  }

  function render(stage) {
    rendered = stage;
    const c = (st && st.source) || 'none';
    const two = !!(st && st.twoKnob);   // v0.4.0 Two knob demo session
    let h = '';
    if (stage === 'off' || stage === 'starting') {
      const guidedBox = `<label class="check lk-guided"><input type="checkbox" id="lkGuided" ${guided() ? 'checked' : ''}>
             Guided mode: every stage and the bench checklist, for new users</label>`;
      h = !localStorage.getItem(WZ_DONE) ? '' : !guided() ?
          `<p class="desc"><b>Start</b> connects and takes the drive to stage 3 (torque allowed) by itself. It stops and
             shows the stage if anything isn't right. No torque flows until you press ENABLE and turn the knob.
             Bench: motor clamped, knob clear, mains switch in reach, other EtherCAT programs closed.</p>
           <select id="lkAdapter" class="lk-select"></select>
           <div class="lk-row">${btn('lkQuick', 'Start', 'btn-feel')}${btn('lkFake', 'Fake drive (test)')}</div>
           ${guidedBox}${runBox()}${spdBox()}${tfBox()}<div class="lk-row">${btn('lkWizard', 'Bring-up wizard')}</div>` :
          `<p class="desc">Connects to the bench drive in three stages. Nothing is sent to the drive until you press Connect.
             Close any other EtherCAT program first: only one program can own the EtherCAT port.</p>
           <select id="lkAdapter" class="lk-select"></select>
           <div class="lk-row">${btn('lkConnect', 'Connect: stage 1', 'btn-set')}${btn('lkFake', 'Fake drive (test)')}</div>
           ${guidedBox}${runBox()}${spdBox()}<div class="lk-row">${btn('lkWizard', 'Bring-up wizard')}</div>`;
      if (!localStorage.getItem(WZ_DONE)) h = `<p class="desc">Connects to the bench drive in three stages. Nothing is sent to the drive until you press Connect.
             Close any other EtherCAT program first: only one program can own the EtherCAT port.</p>` +
           `<p class="desc"><b>First time on this PC:</b> the bring-up wizard takes you through each step.</p>
           <div class="lk-row">${btn('lkWizard', 'Start bring-up wizard', 'btn-set')}${btn('lkFake', 'Fake drive (test)')}</div>`;
    } else if (stage === 'look') {
      h = `${dcHTML('lk')}
           <p class="desc">Read only: mailbox reads of the position and settings. The drive cannot be enabled in this stage.</p>
           <div class="kvs">${row('Device', 'lkName')}${row('Drive state', 'lkDs')}${row('Fault', 'lkFault')}
             ${row('Position', 'lkPos')}${row('C06.20 runaway protection', 'lkRun')}${row('C13.05 sync mode', 'lkSync')}
             ${row('Max torque 6072h', 'lk6072')}${row('Gear ratio 6091h', 'lkGear')}${row('C01.03 torque filter', 'lkTfNow')}</div>
           ${unitsBlock()}${st && st.twoKnob ? knobBBlock() : ''}
           <div class="lk-row" id="lkPendRow" hidden>${btn('lkRestore', 'Put back drive settings', 'btn-feel')}</div>
           ${runBox()}${spdBox()}${tfBox()}
           <div class="lk-row">${btn('lkListen', 'Next: stage 2 (1 kHz link)', 'btn-set')}${btn('lkDisc', 'Disconnect')}</div>`;
    } else if (stage === 'listen') {
      h = `<p class="desc">1 kHz link running. In this stage the drive ignores every command, so no torque is possible.
             ENABLE runs the maths in shadow: turn the knob and the gauges show what it would send.</p>
           <div class="kvs">${row('Drive state', 'lkDs')}${row('Fault', 'lkFault')}${row('Loop timing (1 s)', 'lkJit')}
             ${row('Lost frames / stalls', 'lkLost')}${row('Healthy for', 'lkHealthy')}</div>
           ${unitsBlock()}
           ${recBlock()}
           <div class="gates" id="lkGates"></div>
           <div class="check-list">
             <b>Before stage 3, at the bench:</b>${ckToday() && !two ? `<div class="hint-s">Ticked earlier today (${ckToday()}). Untick anything that has changed.</div>` : ''}
             ${(two ? ['BOTH motors clamped in their brackets on the bench',     // v0.4.0: never pre-ticked for two knobs
                       'A small, round, smooth knob on each shaft, tight (no lever, arm, handle or key shape)',
                       'Cables, hair and clothing clear of both shafts', 'Other EtherCAT programs closed',
                       'Everyone at the bench can reach STOP or the mains switch',
                       'Cap 5 % and overspeed trip 150 rpm for the first run']
                    : ['Motor clamped in its bracket on the bench', 'Knurled knob fitted and tight (no lever)',
                'Cables and clothing clear of the shaft', 'Other EtherCAT programs closed', 'Mains switch within reach',
                'Cap 5 % and overspeed trip 150 rpm for the first run'])
               .map((t, i) => `<label class="check"><input type="checkbox" class="lkCk" data-i="${i}" ${ckToday() && !two ? 'checked' : ''}> ${t}</label>`).join('')}
           </div>
           <div class="lk-row">${btn('lkFeel', 'Stage 3: allow torque', 'btn-feel')}${btn('lkDisc', 'Disconnect')}</div>`;
    } else {
      h = `<p class="desc">Torque allowed. ENABLE switches the power stage on, but no torque flows until you turn the knob.
             STOP or Space switches it off.</p>
           <div class="kvs">${row('Drive state', 'lkDs')}${row('Drive torque', 'lkTq')}${row('Fault', 'lkFault')}
             ${row('Speed mode', 'lkSpd')}${row('Loop timing (1 s)', 'lkJit')}${row('Lost frames / stalls', 'lkLost')}</div>
           ${recBlock()}
           <div class="lk-row">${btn('lkReset', 'Fault reset')}${btn('lkBack', 'Back to stage 2')}${btn('lkDisc', 'Disconnect')}</div>`;
    }
    if (c === 'fake' && stage !== 'off') {
      h += `<div class="lk-row lk-tests"><span>Fake-drive safety tests:</span>
              ${btn('lkTFault', 'Drive fault')}${btn('lkTDrop', 'Lose frames')}${btn('lkTStall', 'PC stall')}</div>`;
    }
    body.innerHTML = h;
    const on = (id, f) => { const e = $(id); if (e) e.onclick = f; };
    on('lkConnect', () => {
      const a = $('lkAdapter').value;
      if (!a) { H.flash('Choose the adapter first'); return; }
      localStorage.setItem('hkl-adapter', a); focusLink();
      post({ cmd: 'connect', fake: false, ifname: a });
    });
    on('lkFake', () => { if (!guided() && localStorage.getItem(WZ_DONE)) autoStart(); else focusLink(); post({ cmd: 'connect', fake: true }); });
    on('lkQuick', () => {
      const a = $('lkAdapter').value;
      if (!a) { H.flash('Choose the adapter first'); return; }
      localStorage.setItem('hkl-adapter', a);
      autoStart();
      post({ cmd: 'connect', fake: false, ifname: a });
    });
    const gb = $('lkGuided');
    if (gb) gb.onchange = () => { localStorage.setItem(GUIDED_KEY, gb.checked ? '1' : '0'); render(rendered); };
    on('lkWizard', () => wzOpen(false));
    on('lkListen', () => {
      if (st && st.dirCheck && !st.dirCheck.ok) { H.flash('Do the direction check first'); return; }
      post(listenMsg());
    });
    document.querySelectorAll('.lkTf').forEach(b => b.onchange = () => {
      tfHz = +b.value || 0;
      document.querySelectorAll('.lkTf').forEach(x => x.value = String(tfHz));
    });
    document.querySelectorAll('.lkSpdOn').forEach(b => b.onchange = () => {
      localStorage.setItem(SPD_KEY, b.checked ? '1' : '0');
      document.querySelectorAll('.lkSpdOn').forEach(x => x.checked = b.checked);
    });
    document.querySelectorAll('.lkSpdHz').forEach(b => b.onchange = () => {
      localStorage.setItem(SPD_HZ_KEY, String(Math.min(300, Math.max(5, +b.value || 25))));
      document.querySelectorAll('.lkSpdHz').forEach(x => x.value = spdHz());
    });
    document.querySelectorAll('.lkRunLeave').forEach(b => b.onchange = () => {
      localStorage.setItem(RUN_KEY, b.checked ? '1' : '0');
      document.querySelectorAll('.lkRunLeave').forEach(x => x.checked = b.checked);
    });
    on('lkDisc', () => post({ cmd: 'disconnect' }));
    on('lkBack', () => post({ cmd: 'back' }));
    on('lkReset', () => post({ cmd: 'faultReset' }));
    on('lkMeasure', () => post({ cmd: 'measureStart' }));
    dcWire('lk');
    on('lkMeasureDone', () => post({ cmd: 'measureEnd', turns: +$('lkTurns').value || 1 }));
    on('lkFeel', () => {
      const all = [...document.querySelectorAll('.lkCk')].every(x => x.checked);
      if (!all) { H.flash('Tick every item on the checklist first'); return; }
      ckMark();
      post({ cmd: 'feel', checklist: true });
    });
    on('lkRestore', () => post({ cmd: 'restoreSettings' }));
    on('lkRec', () => post({ cmd: 'record', seconds: +$('lkRecS').value || 5 }));
    on('lkTFault', () => post({ cmd: 'test', what: 'fault' }));
    on('lkTDrop', () => post({ cmd: 'test', what: 'drop', n: 5 }));
    on('lkTStall', () => post({ cmd: 'test', what: 'stall', ms: 30 }));
    if ((stage === 'off' || stage === 'starting') && $('lkAdapter')) fillAdapters();
  }

  // v0.4.0 Two knob demo: drive 2 = knob B
  function knobBBlock() {
    return `<div class="units knob-b">
      <div class="kv"><span><b>Knob B</b> (drive 2)</span><b id="lkBName">–</b></div>
      ${row('Knob B state', 'lkBDs')}${row('Knob B fault', 'lkBFault')}${row('Knob B position', 'lkBPos')}
      ${row('Knob B C06.20', 'lkBRun')}
      <div class="hint-s">Knob A is drive 1, the first drive on the cable from the PC.</div>
    </div>`;
  }

  // v0.4.0 DIRECTION CHECK (psionic001, 2 Dec). The worker sets Normal/Reversed from the encoder while the user
  // turns each knob clockwise then anticlockwise, and refuses stage 2 until it has passed today for these drives.
  function dcHTML(p) {
    return `<div class="units dircheck">
      <div class="kv"><span>Direction check</span><b id="${p}DcState">–</b></div>
      <div class="dc-step" id="${p}DcStep"></div>
      <div class="dc-bar"><span id="${p}DcBar"></span></div>
      <div class="lk-row">${btn(p + 'DcStart', 'Check direction', 'btn-set')}</div>
    </div>`;
  }
  function dcWire(p) {
    const on = (id, f) => { const e = $(id); if (e) e.onclick = f; };
    on(p + 'DcStart', () => post({ cmd: 'dirCheck', action: 'start' }));
  }
  // What to do now, in words (also shown under the dials). The app decides the direction itself (psionic001,
  // 2 Dec: "auto detect this rather than human input"): clockwise sets it, anticlockwise confirms it.
  const dcName = (d, k) => d.n === 2 ? (k ? 'knob B' : 'knob A (drive 1, nearest the PC)') : 'the knob';
  const dcDirs = d => (d.reversed || []).slice(0, d.n || 1).map((r, k) => (d.n === 2 ? (k ? 'B ' : 'A ') : '') + (r ? 'Reversed' : 'Normal')).join(', ');
  function dcText(d, html) {
    const b = t => html ? `<b>${t}</b>` : t.toUpperCase();
    if (d.running && d.phase === 'cw') return `Look at the knob face and turn ${dcName(d, d.knob)} ${b('clockwise')} about a quarter turn.`;
    if (d.running && d.phase === 'ccw') return `Now turn ${dcName(d, d.knob)} ${b('anticlockwise')} about a quarter turn.`;
    return `Press Check direction${(d.n === 2 ? ' and turn each knob' : ' and turn the knob')} clockwise, then anticlockwise. Once a day; no torque.`;
  }
  function dcUpdate(p) {
    if (!$(p + 'DcState') || !st) return;
    const d = st.dirCheck || {};
    set(p + 'DcState', d.running ? 'turn the knob…' : d.ok ? '✓ checked today (' + dcDirs(d) + ')' : 'needed before stage 2', d.ok ? 'ok' : 'warn');
    let step = d.running || !d.ok ? dcText(d, true) : '';
    if (d.hint) step += `<div class="dc-hint">${d.hint}</div>`;
    const e = $(p + 'DcStep'); if (e && e.innerHTML !== step) e.innerHTML = step;
    const bar = $(p + 'DcBar'); if (bar) bar.style.width = (d.running ? Math.round((d.progress || 0) * 100) : d.ok ? 100 : 0) + '%';
    const box = $(p + 'DcStep') && $(p + 'DcStep').closest('.dircheck'); if (box) box.classList.toggle('dc-active', !d.ok || !!d.running);
    if ($(p + 'DcStart')) $(p + 'DcStart').textContent = d.running ? 'Start again' : d.ok ? 'Check again' : 'Check direction';
  }

  function recBlock() {
    return `<div class="lk-row lk-rec">${btn('lkRec', 'Record')}
        <label class="turns">seconds <input id="lkRecS" type="number" min="1" max="30" step="1" value="5"></label>
        <span class="hint-s" id="lkRecInfo"></span></div>`;
  }

  function unitsBlock() {
    return `<div class="units">
      <div class="kv"><span>Counts per turn</span><b id="lkUnits">–</b></div>
      <div class="lk-row" id="lkMeasRow">
        ${btn('lkMeasure', 'Start one-turn check')}
        <label class="turns">turns <input id="lkTurns" type="number" min="1" max="10" step="1" value="1"></label>
        ${btn('lkMeasureDone', 'Done')}
      </div>
      <div class="hint-s">Mark the knob, press Start, turn it exactly that many whole turns, press Done.</div>
    </div>`;
  }

  // v0.3.7 motor badge. The A6 reports its motor only as a number (U42.11, object 2042h:12h) and the manual has
  // no number-to-name table, so names are added here once a real drive's number has been read and checked.
  const MOTOR_CODES = {};   // e.g. { 1234: 'A6M80-750H2B1-M17' }, filled from bench reads
  const TESTED_MOTOR = 'A6M80-750H2B1-M17';
  function motorBadge(st, i) {
    const code = i['U42.11 motor model code'];
    const live = st.source === 'drive';
    let name = TESTED_MOTOR, src = 'The motor this app was tested on. Connect a drive to read what it reports.', warn = false;
    if (st.source === 'fake') src = 'Fake drive: it reports no motor model.';
    else if (live && code == null) src = 'The drive did not answer the motor model read (U42.11).';
    else if (live && MOTOR_CODES[code]) { name = MOTOR_CODES[code]; src = `Read from the drive: motor model code ${code} (U42.11).`; }
    else if (live) { name = TESTED_MOTOR + '?'; src = `The drive reports motor model code ${code} (U42.11), not yet matched to a name. Tested with ${TESTED_MOTOR}.`; warn = true; }
    set('motorName', name);
    set('mcMotor', name);
    set('mcSrc', src, 'mc-src' + (warn ? ' warn' : ''));
  }

  const set = (id, t, cls) => { const e = $(id); if (!e) return; if (e.textContent !== t) e.textContent = t; if (cls !== undefined) e.className = cls; };
  let lastLog = '';
  function update() {
    const stage = !serverOk ? 'off' : (st ? (st.stage === 'feel-wait' || st.stage === 'back-wait' ? 'feel' : st.stage) : 'off');
    if (stage !== rendered) render(stage);
    autoStep(stage);
    set('lkChip', !serverOk ? 'server lost' : !st || st.source === 'none' ? 'not connected' : st.source === 'fake' ? 'fake drive' : 'A6 drive',
        'chip ' + (!serverOk ? 'bad' : st && st.source === 'drive' ? 'live' : ''));
    [...$('lkSteps').children].forEach(e => e.className = e.dataset.s === stage ? 'on' : '');
    if (!st || !serverOk) return;
    const i = st.info || {}, d = st.drive || {}, L = st.link || {};
    set('lkName', String(i['Device name'] || '–'));
    motorBadge(st, i);
    const b = st.twoKnob && st.b ? st.b : null, bd = b ? b.drive || {} : {};
    set('lkDs', b ? `A: ${d.state || '–'} · B: ${bd.state || '–'}` : (d.state || '–'));
    set('lkFault', b ? (d.fault || bd.fault ? `A: ${d.fault ? d.faultText || 'yes' : 'none'} · B: ${bd.fault ? bd.faultText || 'yes' : 'none'}` : 'none')
                     : (d.fault ? (d.faultText || 'yes') : 'none'), (d.fault || bd.fault) ? 'bad' : '');
    if (b) {
      const bi = b.info || {};
      set('lkBName', String(bi['Device name'] || '–'));
      set('lkBDs', bd.state || '–');
      set('lkBFault', bd.fault ? (bd.faultText || 'yes') : 'none', bd.fault ? 'bad' : '');
      set('lkBPos', b.counts == null ? '–' : `${b.counts} counts · ${(r2d(b.theta - b.zero)).toFixed(1)}°`);
      const rb = bi['C06.20 runaway protection'];
      set('lkBRun', rb == null ? 'unread' : rb ? 'ON (may trip Er06.0)' : 'off', rb ? 'warn' : '');
    }
    set('lkPos', st.counts == null ? '–' : `${st.counts} counts · ${(r2d(st.theta - st.zero)).toFixed(1)}°`);
    const run = i['C06.20 runaway protection'];
    set('lkRun', run == null ? 'unread' : run ? 'ON (may trip Er06.0)' : 'off', run ? 'warn' : '');
    set('lkSync', i['C13.05 sync mode'] == null ? 'unread' : String(i['C13.05 sync mode']));
    set('lkTfNow', i['C01.03 torque filter (Hz)'] == null ? 'unread' : i['C01.03 torque filter (Hz)'] + ' Hz');
    set('lk6072', i['Max torque 6072 (0.1 % rated)'] == null ? 'unread' : (i['Max torque 6072 (0.1 % rated)'] / 10) + ' %');
    set('lkGear', `${i['Gear ratio 6091:1 (motor)'] ?? '?'} : ${i['Gear ratio 6091:2 (shaft)'] ?? '?'}`);
    const u = st.units || {};
    set('lkUnits', `${u.counts_per_rev} ${u.verified ? '✓ measured' : '(not yet measured)'}`, u.verified ? 'ok' : 'warn');
    if ($('lkMeasure')) $('lkMeasure').disabled = st.measuring;
    dcUpdate('lk');
    if ($('lkListen')) $('lkListen').classList.toggle('wz-locked', !!(st.dirCheck && !st.dirCheck.ok));
    if ($('lkMeasureDone')) $('lkMeasureDone').disabled = !st.measuring;
    const g = L.gaps || {};
    set('lkJit', g.n ? `max ${(g.max_us / 1000).toFixed(2)} ms · late ${g.over1_5ms}` : '–', g.max_us > 3000 ? 'warn' : '');
    set('lkLost', `${L.lost || 0} / ${L.stalls || 0}`, (L.lost || L.stalls) ? 'warn' : '');
    set('lkHealthy', L.healthyS ? L.healthyS.toFixed(1) + ' s' : '0 s');
    set('lkTq', b ? `A ${(d.torquePct || 0).toFixed(1)} % · B ${(bd.torquePct || 0).toFixed(1)} % rated`
                  : (d.torquePct || 0).toFixed(1) + ' % rated');
    const sl = st.speedLoop;
    set('lkSpd', !sl ? 'off (app torque only)' : `${sl.hz.toFixed(0)} Hz · ` + (st.csv
      ? `ACTIVE: damping ${(st.speedDamping || 0).toFixed(3)} N·m per rad/s, target ${(st.speedTargetRpm || 0).toFixed(1)} rpm`
      : 'on for Drag, Non-Newtonian, Learn PID'), st.csv ? 'ok' : '');
    const gates = $('lkGates');
    if (gates) {
      const t = (st.gates || []).map(x => '• ' + x).join('\n');
      if (gates.textContent !== t) gates.textContent = t;
      gates.hidden = !t;
    }
    if ($('lkReset')) $('lkReset').disabled = !d.fault;
    const al = $('lkAlert');
    if (al.textContent !== (st.alert || '')) al.textContent = st.alert || '';
    al.hidden = !st.alert;
    if ($('lkPendRow')) $('lkPendRow').hidden = !(st.pending && st.pending.length);
    if ($('lkRec')) $('lkRec').disabled = st.recording > 0;
    set('lkRecInfo', st.recording > 0 ? `recording… ${st.recording.toFixed(1)} s` : (st.recLast ? 'saved ' + st.recLast : 'saves every 1 ms cycle to live/recordings'));
    const logT = (st.events || []).slice(-14).reverse().map(e => `<div class="ev ${e.level}"><span>${e.t}</span> ${e.text.replace(/</g, '&lt;')}</div>`).join('');
    if (logT !== lastLog) { $('lkLog').innerHTML = logT; lastLog = logT; }
    // after (re)connecting, the server gets the screen's current settings
    const c = connected();
    if (c && !wasConnected) { post(H.settingsPayload()); post({ cmd: 'mode', mode: ctl.mode }); history.length = 0; }
    wasConnected = c;
  }

  // =============================================================================================
  // Bring-up wizard (psionic001, 18 Nov 2026): the bench procedure, one step at a time. Compulsory before
  // the first real-drive connection on this PC; optional after that ("Bring-up wizard" button).
  // Each step's Next unlocks only when the app itself confirms the step (stage, units, link health).
  // =============================================================================================
  const WZ_DONE = 'hkl-wizard-done';
  const wz = { open: false, i: 0, dir: false, fake: false, ticks: {} };
  const wzEl = document.createElement('div');
  wzEl.className = 'wizard'; wzEl.hidden = true;
  document.body.appendChild(wzEl);
  const wzDrive = () => st && st.source === (wz.fake ? 'fake' : 'drive');
  const WZ_STEPS = [
    { t: 'Before you start', body: () => `
        <p>This walks you through bringing one servo drive on line safely. Nothing is sent to the drive
           until step 2, and the motor can't produce torque until step 7.</p>
        ${['Motor clamped firmly in its bracket', 'Knurled knob fitted and tight (no lever or arm on the shaft)',
           'Cables, clothing and hair clear of the shaft', 'Mains switch (or RCD) for the drive within arm’s reach',
           'Exactly ONE drive on the EtherCAT cable (the app refuses more)',
           'Every other EtherCAT program closed, e.g. TwinCAT or vendor tools (only one program can own the port)']
          .map((x, k) => `<label class="check"><input type="checkbox" class="wzCk" data-k="${k}" ${wz.ticks[k] ? 'checked' : ''}> ${x}</label>`).join('')}`,
      ready: () => [0, 1, 2, 3, 4, 5].every(k => wz.ticks[k]) || 'Tick every item.' },
    { t: 'Connect: stage 1 (read only)', body: () => `
        <p>Choose the network adapter the drive is plugged into, then Connect. Stage 1 only reads: the drive
           can't be enabled.</p>
        <select id="wzAdapter" class="lk-select"></select>
        <div class="lk-row">${btn('wzConnect', 'Connect: stage 1', 'btn-set')}${btn('wzFake', 'Practise with the fake drive')}</div>
        <div class="wz-live" id="wzLive"></div>
        <div class="lk-row" id="wzPend" hidden>${btn('wzRestore', 'Put back drive settings', 'btn-feel')}</div>`,
      enter: () => fillAdapters('wzAdapter'),
      live: () => !st || st.stage === 'off' ? 'Not connected.' :
        `Connected to <b>${(st.info || {})['Device name'] || '?'}</b> (${st.source === 'fake' ? 'fake drive' : 'real drive'}), stage 1.`,
      ready: () => !(st && st.stage === 'look') ? 'Connect first.' :
        (st.pending && st.pending.length) ? 'Put back the drive settings an earlier session left changed.' : true },
    { t: 'Direction', body: () => `
        <p>The app works out which way the drive counts by itself. Press <b>Check direction</b>, then turn the knob
           clockwise, then anticlockwise, as the prompts say. No torque.</p>
        ${dcHTML('wz')}
        <div class="wz-live" id="wzLive"></div>`,
      live: () => st && st.counts != null ? `Dial: <b>${r2d(st.theta - st.zero).toFixed(1)}°</b> from where you connected.` : '–',
      ready: () => (st && st.dirCheck && st.dirCheck.ok) || 'Do the direction check.' },
    { t: 'Counts per turn', body: () => `
        <p>Put a pen mark on the knob. Press Start, turn exactly the number of whole turns shown, line the mark
           up again, then press Done. This proves the angle scale.</p>
        <div class="lk-row">${btn('wzMeas', 'Start')}<label class="turns">turns <input id="wzTurns" type="number" min="1" max="10" value="1"></label>${btn('wzMeasDone', 'Done')}</div>
        <div class="wz-live" id="wzLive"></div>`,
      live: () => { const u = (st && st.units) || {}; return `Counts per turn: <b>${u.counts_per_rev}</b> ${u.verified ? '✓ measured' : '(not yet measured)'}${st && st.measuring ? ' · measuring…' : ''}`; },
      ready: () => (st && st.units && st.units.verified) || 'Run the one-turn check.' },
    { t: 'Stage 2: the 1 kHz link', body: () => `
        <p>Stage 2 starts the 1 kHz exchange. The drive is in SAFE-OP and ignores every command, so the motor
           still can't move.</p>
        <p><b>One drive setting changes here:</b> C06.20 runaway protection is turned off while the app runs,
           because a hand turning the knob against the motor would otherwise trip Er06.0 (power cycle needed).
           This drive <b>stores</b> such settings, so the app first records your setting in a file and puts it
           back on Disconnect or when the window closes. If that ever fails you'll see a red banner.</p>
        <div class="lk-row">${btn('wzListen', 'Start stage 2', 'btn-set')}</div>
        <div class="wz-live" id="wzLive"></div>`,
      live: () => st && st.stage !== 'look' && st.stage !== 'off' ? 'Stage 2 running.' : 'Waiting for stage 2.',
      ready: () => (st && ['listen', 'feel', 'feel-wait'].includes(st.stage)) || 'Start stage 2.' },
    { t: 'Check the link, try shadow mode', body: () => `
        <p>Wait until the link has run cleanly for 3 seconds. Optionally press <b>ENABLE</b> now and turn the knob:
           the gauges show what the app <i>would</i> send, but the drive receives nothing (shadow mode).
           Press STOP afterwards.</p>
        <div class="wz-live" id="wzLive"></div>`,
      live: () => { const L = (st && st.link) || {}, g = (st && st.gates) || [];
        return `Healthy for <b>${(L.healthyS || 0).toFixed(1)} s</b> · lost frames ${L.lost || 0} · stalls ${L.stalls || 0}`
          + (g.length ? '<br>' + g.map(x => '• ' + x).join('<br>') : '<br>✓ ready for stage 3'); },
      ready: () => !st ? '–' : st.stage !== 'listen' ? true : ((st.gates || []).length ? 'Wait for a clean link.' :
        (st.state === 'active' || st.state === 'waiting') ? 'Press STOP first.' : true) },
    { t: 'Stage 3: first torque', body: () => `
        <p>For the first run the app sets a <b>5 % cap</b> (0.12 N·m) and a <b>150 rpm</b> overspeed trip, and
           selects <b>Free</b> (zero torque).</p>
        <div class="lk-row">${btn('wzFeel', 'Set first-run limits and allow torque', 'btn-feel')}</div>
        <p>Then press <b>ENABLE</b> (top right). Free sends zero torque: the knob should feel like the drive is off.
           Then pick <b>Drag</b> and turn the knob: you should feel a light, even resistance.
           STOP or Space switches the power stage off at any time.</p>
        <div class="wz-live" id="wzLive"></div>`,
      live: () => st ? `Stage: <b>${STAGE_NAME[st.stage] || st.stage}</b> · drive: ${(st.drive || {}).state || '–'}` : '–',
      ready: () => (st && st.stage === 'feel') || 'Allow torque first.' },
    { t: 'Done', body: () => `
        <p>The drive is on line. From now on Connect goes straight to stage 1; the wizard is under
           <b>Bring-up wizard</b> in the Drive link panel whenever you want it.</p>
        <p>Useful next: <b>Record</b> (Drive link panel) saves every 1 ms cycle for analysis. Disconnect puts the
           drive settings back.</p>`,
      ready: () => true },
  ];

  function wzOpen(fake) { wz.open = true; wz.i = 0; wz.dir = false; wz.fake = !!fake; wzRender(); }
  function wzClose() { wz.open = false; wzEl.hidden = true; }
  function wzRender() {
    const S = WZ_STEPS[wz.i];
    wzEl.hidden = false;
    wzEl.innerHTML = `
      <div class="wz-head"><span class="wz-step">Step ${wz.i + 1} of ${WZ_STEPS.length}</span>
        <h2>${S.t}</h2><button class="wz-x" id="wzX" title="Close the wizard">×</button></div>
      <div class="wz-bar"><span style="width:${(wz.i + 1) / WZ_STEPS.length * 100}%"></span></div>
      <div class="wz-body">${S.body()}</div>
      <div class="wz-foot"><span class="wz-why" id="wzWhy"></span>
        ${wz.i ? btn('wzBack', '◀ Back') : ''}${btn('wzNext', wz.i === WZ_STEPS.length - 1 ? 'Finish' : 'Next ▶', 'btn-set')}</div>`;
    const on = (id, f) => { const e = $(id); if (e) e.onclick = f; };
    on('wzX', wzClose);
    on('wzBack', () => { wz.i--; wzRender(); });
    on('wzNext', () => {
      const r = WZ_STEPS[wz.i].ready();
      if (r !== true) { H.flash(typeof r === 'string' ? r : 'Not yet'); return; }
      if (wz.i === WZ_STEPS.length - 1) { if (!wz.fake) localStorage.setItem(WZ_DONE, new Date().toISOString()); wzClose(); render(rendered); return; }
      wz.i++; wzRender();
    });
    document.querySelectorAll('.wzCk').forEach(c => c.onchange = () => { wz.ticks[c.dataset.k] = c.checked; });
    on('wzConnect', () => {
      const a = $('wzAdapter').value;
      if (!a) { H.flash('Choose the adapter first'); return; }
      localStorage.setItem('hkl-adapter', a); wz.fake = false;
      post({ cmd: 'connect', fake: false, ifname: a });
    });
    on('wzFake', () => { wz.fake = true; post({ cmd: 'connect', fake: true }); });
    on('wzRestore', () => post({ cmd: 'restoreSettings' }));
    dcWire('wz');
    on('wzMeas', () => post({ cmd: 'measureStart' }));
    on('wzMeasDone', () => post({ cmd: 'measureEnd', turns: +$('wzTurns').value || 1 }));
    on('wzListen', () => post({ cmd: 'listen' }));
    on('wzFeel', () => {
      H.setSafety({ capPct: 5, tripRpm: 150 });
      H.selectMode('free');
      post(H.settingsPayload());
      if (!wz.fake) ckMark();
      setTimeout(() => post({ cmd: 'feel', checklist: true }), 150);
    });
    if (S.enter) S.enter();
    wzUpdate();
  }
  function wzUpdate() {
    if (!wz.open) return;
    const S = WZ_STEPS[wz.i];
    const lv = $('wzLive');
    if (lv && S.live) { const h = S.live(); if (lv.innerHTML !== h) lv.innerHTML = h; }
    const r = S.ready();
    const why = $('wzWhy'); if (why) why.textContent = r === true ? '' : r;
    const nx = $('wzNext'); if (nx) nx.classList.toggle('wz-locked', r !== true);
    dcUpdate('wz');
    const pend = $('wzPend'); if (pend) pend.hidden = !(st && st.pending && st.pending.length);
    // if the session drops back to "not connected" mid-wizard, go back to the Connect step
    if (wz.i >= 2 && wz.i < WZ_STEPS.length - 1 && (!st || st.stage === 'off')) { wz.i = 1; wzRender(); }
  }

  setInterval(() => { update(); wzUpdate(); }, 100);
  update();
})();
