// Test-only autopilot, loaded into the page from the console. Not part of the game.
//   __auto(level, {up, loot, sloppy, mode, perks, cmd})  plays one run headlessly (no rendering) and returns a summary
//   __rate(levels, upFn, n, extra)   win rate over n headless runs per level
//   __until(level, cond, opts)       fast-forwards headlessly, then freezes the game so it can be looked at
//   __play(level, cond, opts)        the same, drawing every frame: exact cosmetics, plus frame timings
//   __live(true|false)               steers the real, rendered game through synthetic mouse events
(function () {
  // The test tab shares localStorage with any tab a person is really playing in. It only ever
  // works on its in-memory copy of the save: nothing it does is written back.
  BB.Save.save = function () {};
  BB.Save.reset = function () {};
  // A test tab is also silent. Runs happen in the background, often many times a minute, and
  // nobody wants that playing over their music. With init() switched off no audio device is ever
  // opened, so every sound call returns straight away.
  BB.Audio.setSfx(false);
  BB.Audio.setMusic(false);
  if (!BB.Audio.wake) BB.Audio.wake = BB.Audio.init;        // the real one; .dev/listen.js can start it on a silent device
  BB.Audio.init = function () {};
  if (!document.getElementById('test-badge')) {   // say so on screen, in case a person wanders into this tab
    const badge = document.createElement('div');
    badge.id = 'test-badge';
    badge.textContent = 'TEST TAB - progress here is not saved';
    badge.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:99;padding:5px 9px;border-radius:6px;background:#ffd23f;color:#1a1a1a;font:800 11px/1 system-ui,sans-serif;pointer-events:none;opacity:.9';
    document.body.appendChild(badge);
  }

  const LIKE = { boom: 9, tesla: 9, rocket: 8, crit: 6, fire: 6, pierce: 5, rico: 6, gate: 5, medic: 5, over: 12, drone: 7, blade: 6, orbital: 8, mech: 8, flame: 7, dome: 6, wind: 7, pact: 8, rage: 5, ice: 6, coin: 2 };
  // how much of the squad would be caught by h if the squad stood at x
  function risk(G, h, x) {
    const s = G.squad, w = s.hw;
    if (h.kind === 'wave') return Math.max(0, Math.abs(x - h.x) + w * 0.9 - h.gap) * 0.6;
    if (h.r) { const gap = Math.abs(x - h.x) - h.r - w * 0.85; return Math.abs(h.d - s.d) > h.r + s.hd + 6 ? 0 : Math.max(0, -gap); }
    return Math.max(0, Math.min(x + w, h.x1) - Math.max(x - w, h.x0));
  }
  function steer(G, opts, st, t, dt) {
    const s = G.squad;
    let tx = null, row = null;

    const door = G.drafts[G.draftIdx];
    if (door && door.opts && door.d - s.d < 22) {
      if (st.door !== door) {
        st.door = door;
        let best = -1;
        door.opts.forEach(function (id, i) { const v = opts.sloppy ? Math.random() : opts.human ? (LIKE[id] || 4) * 0.4 + Math.random() * 8 : (opts.want ? opts.want.indexOf(id) >= 0 ? 50 : 0 : 0) + (BB.PERKS[id].tier === 3 ? 20 : LIKE[id] || 4) + (G.run.perks[id] || 0) + Math.random() * 3; if (v > best) { best = v; st.lane = i; } });
      }
      return [-3.8, 0, 3.8][st.lane];
    }
    if (G.run.sp >= 1 && !(opts.noSpecial) && (G.enemies.length > 12 || (G.boss.active && G.boss.rise >= 1)) && (!opts.sloppy || Math.random() < dt * 0.5) && (!opts.human || Math.random() < dt * 0.9)) G.special();

    for (let i = G.gateIdx; i < G.gates.length; i++) {
      const g = G.gates[i];
      if (g.used) continue;
      if (g.d - s.d > 34) break;
      if (!row) row = [g]; else if (Math.abs(g.d - row[0].d) < 0.01) row.push(g); else break;
    }
    const val = function (g) { return g.op === 'mul' ? s.count * g.value : s.count + g.value; };
    let lootLane = false;
    if (row) {
      if (row[0].slim) {
        if (opts.loot) { lootLane = true; tx = -Math.sign((row[0].x0 + row[0].x1) / 2) * 3; }
        else tx = (row[0].x0 + row[0].x1) / 2;
      } else {
        if (st.rowKey !== row[0].d) { st.rowKey = row[0].d; st.rowWrong = !!opts.sloppy && Math.random() < 0.25 || !!opts.human && Math.random() < 0.1; }
        const shoot = row.filter(function (g) { return g.shootable; })[0];
        let best = row[0];
        row.forEach(function (g) { if (st.rowWrong ? val(g) < val(best) : val(g) > val(best)) best = g; });
        if (shoot && row[0].d - s.d > 7 && !opts.sloppy && !(opts.human && st.rowKey % 3 < 1)) best = shoot;
        if (row[0].d - s.d < 20 || shoot) tx = (best.x0 + best.x1) / 2;
      }
    }
    if (tx === null || lootLane) {
      let target = null, bd = 1e9;
      const okSide = function (x) { return !s.side || Math.sign(x) === s.side; };
      for (let i = G.crateIdx; i < G.crates.length; i++) {
        const c = G.crates[i], r = c.d - s.d;
        if (!c.dead && c.reward === 'kaiju' && r > 0 && r < 48) target = c.x;
      }
      for (const e of G.enemies) if (e.gold && target === null) target = e.x;
      if (target === null && !opts.sloppy) for (const e of G.enemies) {
        const r = e.d - s.d;
        if (e.type === 2 && r > 0 && r < 46 && r < bd && okSide(e.x)) { bd = r; target = e.x; }
      }
      if (target === null) for (const e of G.enemies) {
        const r = e.d - s.d;
        if (r > 0 && r < 46 && r < bd && okSide(e.x)) { bd = r; target = e.x; }
      }
      if (target === null || bd > 30) for (let i = G.crateIdx; i < G.crates.length; i++) {
        const c = G.crates[i], r = c.d - s.d;
        if (!c.dead && r > 0 && r < 46 && okSide(c.x)) { target = c.x; break; }
      }
      if (G.boss.active && !G.boss.dead && (target === null || bd > 9)) target = G.boss.x;
      if (target !== null) tx = target; else if (tx === null) tx = s.x;
    }

    // whatever is about to hit: stand where it does least, but not further away than needed
    const near = G.hazards.filter(function (h) { return !h.done && (h.kind === 'wave' ? h.d - s.d < 40 : h.warn - h.t < (opts.sloppy ? 0.9 : opts.human ? 1.15 : 1.5) && h.t >= (h.wait || 0)); });
    if (near.length) {
      let best = tx, score = 1e9;
      for (let x = -5.4 + s.hw; x <= 5.4 - s.hw + 0.01; x += 0.3) {
        let v = Math.abs(x - s.x) * 0.03 + Math.abs(x - tx) * 0.02;
        near.forEach(function (h) { v += risk(G, h, x) * (h.warn - h.t < 0.8 ? 3 : 1.5); });
        if (v < score) { score = v; best = x; }
      }
      tx = best;
    }
    if (opts.sloppy) {            // slow reactions + wobbly aim
      st.held -= dt;
      if (st.held <= 0) { st.held = 0.3; st.heldTx = tx + Math.sin(t * 1.3) * 1.4; }
      tx = st.heldTx;
    }
    if (opts.human) {             // a quarter of a second late, and never quite on the spot
      st.held -= dt;
      if (st.held <= 0) { st.held = 0.25; st.heldTx = st.next === undefined ? tx : st.next; st.next = tx + Math.sin(t * 1.7) * 0.7 + (Math.random() - 0.5) * 0.6; }
      tx = st.heldTx;
    }
    for (let i = G.crateIdx; i < G.crates.length; i++) {   // don't walk into barrels
      const c = G.crates[i], r = c.d - s.d;
      if (c.dead || r < -1 || r > 6 + s.hd) continue;
      const need = s.hw * 0.85 + c.r + 0.5;
      if (Math.abs(c.x - tx) < need) {
        const dir = (s.x - c.x) >= 0 ? 1 : -1;
        let alt = c.x + dir * need;
        if (Math.abs(alt) > 5.6 - s.hw) alt = c.x - dir * need;
        tx = alt;
      }
    }
    return tx;
  }
  const fresh = function () { return { held: 0, heldTx: 0, rowKey: -1, rowWrong: false, door: null, lane: 1 }; };
  const busy = function (G) { return G.state === 'playing' || G.state === 'ending' || G.state === 'wipe'; };

  // A real mouse hovering over the page puts the game in follow-the-cursor mode, which would
  // overrule the steering below on every rendered frame. A synthetic touch drag switches that off.
  function handsOff() {
    const c = document.getElementById('c'), o = { pointerType: 'touch', clientX: 5, clientY: 5, bubbles: true };
    c.dispatchEvent(new PointerEvent('pointerdown', o));
    c.dispatchEvent(new PointerEvent('pointermove', o));
    c.dispatchEvent(new PointerEvent('pointerup', o));
  }

  // Starts a run on a borrowed save and gives back a function that puts the save as it was.
  function begin(level, opts) {
    const G = BB.Game, save = BB.Save.data, keep = JSON.stringify(save);
    save.level = Math.max(level, save.level);
    save.tips.doors = 1; save.runs = 5;
    if (opts.up) Object.assign(save.up, opts.up);
    if (opts.cmd) save.cmd = opts.cmd;
    if (opts.skin) save.skin = opts.skin;
    if (opts.xp) save.xp = opts.xp;
    G.sel = level;
    G.mode = opts.mode || 'campaign';
    G.start();
    for (const id in opts.perks || {}) for (let i = 0; i < opts.perks[id]; i++) G.takePerk(id, null);
    if (opts.squad) { BB.Game.addSquad ? BB.Game.addSquad(opts.squad) : null; }
    if (opts.sp) G.run.sp = 1;
    return function () { const o = JSON.parse(keep); for (const k in o) save[k] = o[k]; };
  }

  window.__auto = function (level, opts) {
    opts = opts || {};
    const G = BB.Game, back = begin(level, opts);
    const dt = 1 / 60, ev = [], st = fresh();
    let t = 0, lastCount = G.squad.count, hits = 0;
    while (busy(G) && t < (opts.max || 600)) {
      const s = G.squad;
      s.tx = steer(G, opts, st, t, dt);
      G.update(dt);
      t += dt;
      if (s.count !== lastCount) { ev.push(t.toFixed(1) + 's d' + Math.round(s.d) + ' ' + lastCount + '>' + s.count); if (s.count < lastCount) hits++; lastCount = s.count; }
    }
    const r = {
      level: level, result: G.run.result, state: G.state, t: +t.toFixed(1), d: Math.round(G.squad.d), len: Math.round(G.level.length), stage: G.run.stage, metres: G.metres(),
      count: G.squad.count, peak: G.run.peak, kills: G.run.kills, coins: Math.floor(G.run.coins), perks: G.run.perks, special: G.run.tally.special || 0, dodges: G.run.tally.dodges || 0,
      bossHp: Math.round(G.boss.hp) + '/' + G.boss.maxHp, boss: G.boss.active, keep: +(G.squad.count / Math.max(1, G.run.peak)).toFixed(2), combo: G.run.bestCombo, buffs: [G.run.rateMul.toFixed(2), G.run.dmgMul.toFixed(2), G.run.multi],
      ev: ev.length > 60 ? ev.slice(0, 30).concat(['...'], ev.slice(-25)) : ev, plan: G.level.plan
    };
    back();
    return r;
  };

  window.__rate = function (levels, upFn, n, extra) {
    const out = [];
    for (const lv of levels) {
      let wins = 0, frac = 0, coins = 0, tt = 0, surv = 0, sp = 0, dg = 0;
      const keeps = [];
      const where = [];
      for (let i = 0; i < n; i++) {
        const r = __auto(lv, Object.assign({ up: upFn(lv) }, extra || {}));
        if (r.result === 'win') { wins++; surv += r.count; keeps.push(r.keep); } else where.push(r.boss ? 'boss ' + r.bossHp : r.d + '/' + r.len);
        frac += r.d / r.len; coins += r.coins; tt += r.t; sp += r.special; dg += r.dodges;
      }
      out.push('L' + lv + ' wins ' + wins + '/' + n + ' prog ' + Math.round(frac / n * 100) + '% coins ' + Math.round(coins / n) +
        ' t ' + Math.round(tt / n) + 's sp ' + (sp / n).toFixed(1) + ' dodge ' + (dg / n).toFixed(1) + (wins ? ' surv ' + Math.round(surv / wins) + ' keep ' + keeps.join('/') : '') + (where.length ? ' diedAt ' + where.join(', ') : ''));
    }
    return out.join('\n');
  };
  // A whole career from an empty save: play, spend the money, try again after a loss. Returns one line
  // per run. This is the loop a person lives through, so it is what the difficulty is tuned on.
  window.__career = function (runs, opts) {
    opts = Object.assign({ human: true }, opts || {});
    const G = BB.Game, save = BB.Save.data, keep = JSON.stringify(save), out = [], tries = {};
    Object.assign(save, JSON.parse(JSON.stringify(BB.Save.blank ? BB.Save.blank() : save)));
    save.level = opts.from || 1; save.coins = 0; save.xp = 0; save.runs = 0; save.stars = {}; save.tips = { doors: 1 };
    for (const k in save.up) save.up[k] = opts.up ? opts.up[k] || 0 : 0;
    G.mode = 'campaign';
    for (let n = 0; n < runs; n++) {
      G.state = 'menu'; G.sel = save.level; G.mode = 'campaign';
      const lv = save.level, up0 = Object.assign({}, save.up);
      tries[lv] = (tries[lv] || 0) + 1;
      G.start();
      const dt = 1 / 60, st = fresh();
      let t = 0, bossAt = 0, fight = 0, peak = 0, low = 1, hot = 0, last = G.squad.count, late = 0, hits = 0;
      while (busy(G) && t < 300) {
        G.squad.tx = steer(G, opts, st, t, dt);
        G.update(dt); t += dt;
        const c = G.squad.count;
        if (G.boss.active && !bossAt) bossAt = t;
        if (G.boss.active && !G.boss.dead && G.cine <= 0) fight += dt;
        if (c < last) { hits += last - c; if (G.squad.d > G.level.length * 0.45) late += last - c; }
        last = c; peak = Math.max(peak, c);
        if (G.run.tier > 0) hot += dt;
      }
      const win = G.run.result === 'win', gained = Math.floor(G.run.coins);
      out.push('#' + (n + 1) + ' L' + lv + (win ? ' WIN  ' : ' lose ') + Math.round(t) + 's peak ' + peak + ' left ' + G.squad.count + ' lost ' + hits + '(' + late + ' late) boss ' + Math.round(fight) + 's' + (win ? '' : ' at ' + Math.round(G.squad.d / G.level.length * 100) + '%' + (bossAt ? ' boss hp ' + Math.round(G.boss.hp / G.boss.maxHp * 100) + '%' : '')) + ' hot ' + Math.round(hot / t * 100) + '% combo ' + G.run.bestCombo + ' +' + gained + 'c up ' + [up0.squad, up0.dmg, up0.rate, up0.armor].join('/'));
      if (win && save.level === lv) save.level = lv + 1;
      // spends like a person: whatever is cheapest, recruits and firepower first
      for (let guard = 0; guard < 40; guard++) {
        let best = null, bc = 1e9;
        BB.UPGRADES.forEach(function (u) { if (u.id === 'income') return; const c = BB.upgradeCost(u, save.up[u.id]) * (u.id === 'armor' ? 1.4 : u.id === 'rate' ? 1.1 : 1); if (save.up[u.id] < u.max && c < bc) { bc = c; best = u; } });
        if (!best || BB.upgradeCost(best, save.up[best.id]) > save.coins) break;
        save.coins -= BB.upgradeCost(best, save.up[best.id]); save.up[best.id]++;
      }
    }
    const r = { runs: out, level: save.level, tries: Object.keys(tries).map(function (k) { return 'L' + k + ':' + tries[k]; }).join(' '), up: Object.assign({}, save.up), xp: save.xp, rank: BB.rankOf(save.xp) };
    const o = JSON.parse(keep); for (const k in o) save[k] = o[k];
    return r;
  };
  window.__exp = function (l) { return { squad: Math.round(0.6 * (l - 1)), dmg: Math.round(0.8 * (l - 1)), rate: Math.round(0.4 * (l - 1)), armor: 0, income: 0 }; };
  window.__zero = function () { return { squad: 0, dmg: 0, rate: 0, armor: 0, income: 0 }; };

  // Fast-forward a level headlessly until cond(G) is true, then freeze it so it can be looked at.
  window.__until = function (level, cond, opts) {
    opts = opts || {};
    const G = BB.Game, back = begin(level, opts), dt = 1 / 60, st = fresh();
    let t = 0;
    while (busy(G) && t < (opts.max || 400) && !cond(G, t)) { if (G.state === 'playing') G.squad.tx = steer(G, opts, st, t, dt); G.update(dt); t += dt; }
    const hit = G.state === 'playing';
    if (hit) G.state = 'paused';
    back();
    BB.World.shot('play', null, 0);
    BB.World.snapCamera(G.squad.x, -G.squad.d);
    for (let i = 0; i < 4; i++) BB.tick(0);   // force fresh frames even if the tab is being throttled
    return { reached: hit, t: +t.toFixed(1), d: Math.round(G.squad.d), count: G.squad.count, enemies: G.enemies.length, state: G.state };
  };

  // Like __until, but every step runs the whole frame (simulation + drawing), so cosmetic animation
  // ends up exactly as a player would see it. readPixels after each frame makes the timing include
  // the GPU's work, which gives a true per-frame cost even when the tab's own frame clock is throttled.
  // opts.from: a condition; frames before it are simulated without being drawn (much faster)
  window.__play = function (level, cond, opts) {
    opts = opts || {};
    const G = BB.Game, back = begin(level, opts);
    if (!opts.hands) handsOff();
    const r = BB.World.renderer, gl = r.getContext(), dt = 1 / 60, st = fresh(), px = new Uint8Array(4);
    r.info.autoReset = false;
    let t = 0, frames = 0, worst = 0, calls = 0, tris = 0, draw = !opts.from, spent = 0;
    // the stop condition only counts once a few frames have been drawn, or there would be nothing to look at
    while (busy(G) && t < (opts.max || 400) && !((!opts.from || frames > 10) && cond(G, t))) {
      if (G.state === 'playing') G.squad.tx = steer(G, opts, st, t, dt);
      if (opts.immortal && G.boss.active && !G.boss.dead && G.cine <= 0) G.boss.hp = G.boss.maxHp * (opts.immortal === true ? 1 : opts.immortal);
      if (!draw && opts.from(G, t)) { draw = true; BB.World.shot('play', null, 0); BB.World.snapCamera(G.squad.x, -G.squad.d); }
      if (draw) {
        const f0 = performance.now();
        r.info.reset();
        BB.tick(dt);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);   // blocks until the GPU has really finished the frame
        const ms = performance.now() - f0;
        spent += ms;
        if (frames > 3) worst = Math.max(worst, ms);
        calls = Math.max(calls, r.info.render.calls);
        tris = Math.max(tris, r.info.render.triangles);
        frames++;
      } else G.update(dt);
      t += dt;
    }
    r.info.autoReset = true;
    const was = G.state;
    if (was === 'playing' && !opts.run) G.state = 'paused';
    back();
    return { state: was, t: +t.toFixed(1), d: Math.round(G.squad.d), count: G.squad.count, enemies: G.enemies.length,
      msPerFrame: +(spent / Math.max(1, frames)).toFixed(2), worstMs: +worst.toFixed(1), maxDrawCalls: calls, maxTriangles: tris, frames: frames };
  };

  // A pilot for loops that live elsewhere (cost.js): call it once per frame before BB.tick.
  window.__pilot = function (opts) {
    const st = fresh(); let t = 0;
    handsOff();
    return function (dt) { t += dt; if (BB.Game.state === 'playing') BB.Game.squad.tx = steer(BB.Game, opts, st, t, dt); };
  };

  // Real-time play driven by a timer, for when the browser holds back the frame clock of a tab nobody
  // is looking at. Call __freeze() first. Runs until __clock(false).
  let clockId = 0;
  window.__clock = function (on, opts) {
    clearTimeout(clockId);
    if (!on) return 'stopped';
    const st = fresh(), m = window.__ticks = { n: 0, worst: 0, spent: 0 };
    let last = performance.now(), t = 0;
    if (!(opts && opts.hands)) handsOff();           // hands: true = nobody steers, for trying the real keys and buttons
    (function step() {
      const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000), G = BB.Game;
      last = now; t += dt;
      if (G.state === 'playing' && !(opts && opts.hands)) G.squad.tx = steer(G, opts || {}, st, t, dt);
      BB.tick(dt);
      const ms = performance.now() - now;
      m.n++; m.spent += ms; m.worst = Math.max(m.worst, ms);
      clockId = setTimeout(step, Math.max(0, 15 - ms));
    })();
    return 'running';
  };

  // Real-time play through the genuine input path: works out where the mouse would have to be
  // for the squad to go to the chosen x, and dispatches that as a pointermove.
  let liveId = 0;
  window.__live = function (on, opts) {
    cancelAnimationFrame(liveId);
    if (!on) return 'off';
    const st = fresh(), a = { x: 0, y: 0 }, b = { x: 0, y: 0 };
    let t = 0;
    (function loop() {
      liveId = requestAnimationFrame(loop);
      const G = BB.Game;
      if (G.state !== 'playing') return;
      t += 1 / 60;
      const tx = steer(G, opts || {}, st, t, 1 / 60);
      BB.World.project(-6, 0, -G.squad.d, a);
      BB.World.project(6, 0, -G.squad.d, b);
      const px = a.x + (tx + 6) / 12 * (b.x - a.x);
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: px, clientY: innerHeight * 0.7, pointerType: 'mouse', bubbles: true }));
    })();
    return 'on';
  };
})();
