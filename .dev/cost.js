// Where does a frame's time go? Stop the game at a busy moment (__play(..., cond)), then __cost() draws
// that same moment over and over with one thing switched off at a time. The difference is what it costs.
// Test tab only.
(function () {
  'use strict';
  const W = BB.World, P = BB.Post, r = W.renderer, gl = r.getContext(), px = new Uint8Array(4);

  function once(tick) {
    const a = performance.now();
    if (tick) BB.tick(1 / 60); else W.render(0);
    const b = performance.now();                                    // up to here: this thread
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);       // blocks until the GPU is done
    return [b - a, performance.now() - a];
  }
  const half = function (a) { a.sort(function (x, y) { return x - y; }); return a[a.length >> 1]; };
  // the median over n rounds, each a few frames with the thing on and a few with it off: a GPU changes its
  // clock speed all the time, so only neighbours can be compared
  function versus(n, off) {
    const c = [[], []], t = [[], []];
    for (let i = 0; i < n; i++) {
      const back = i % 2 ? off() : null;
      once();
      for (let j = 0; j < 3; j++) { const q = once(); c[i % 2].push(q[0]); t[i % 2].push(q[1]); }
      if (back) back();
    }
    return [half(c[0]) - half(c[1]), half(t[0]) - half(t[1])];
  }
  function mid(n, tick) {
    const c = [], t = [];
    for (let i = 0; i < n; i++) { const q = once(tick); if (i > 2) { c.push(q[0]); t.push(q[1]); } }
    return [half(c), half(t)];
  }
  const f = function (v) { return +v.toFixed(2); };

  // name -> function that switches something off and returns how to switch it back on
  function switches() {
    const s = {}, sm = r.shadowMap, scene = W.scene;
    s.shadows = function () { sm.autoUpdate = false; return function () { sm.autoUpdate = true; }; };
    s.seaMirror = function () { const k = W.mirror; W.mirror = false; return function () { W.mirror = k; }; };
    s.deckMirror = function () { const k = W.deckMirror; W.deckMirror = false; return function () { W.deckMirror = k; }; };
    s.ao = function () { const k = P.aoOn; P.aoOn = false; return function () { P.aoOn = k; }; };
    s.rays = function () { const k = P.rays; P.rays = 0; return function () { P.rays = k; }; };
    s.streak = function () { const k = P.streak; P.streak = 0; return function () { P.streak = k; }; };
    s.dof = function () { const k = P.dof; P.dof = 0; return function () { P.dof = k; }; };
    s.crowds = function () { const v = BB.Crowd.all.map(function (q) { const k = q.mesh.visible; q.mesh.visible = false; return k; }); return function () { BB.Crowd.all.forEach(function (q, i) { q.mesh.visible = v[i]; }); }; };
    scene.children.forEach(function (o, i) {
      if (!o.visible || BB.Crowd.all.some(function (q) { return q.mesh === o; })) return;
      let n = 0; o.traverseVisible(function (m) { if (m.isMesh || m.isPoints || m.isLine) n++; });
      if (n) s[(o.name || o.type) + '#' + i + '(' + n + ')'] = function () { o.visible = false; return function () { o.visible = true; }; };
    });
    return s;
  }

  // all = false: only the big switches; n = rounds per measurement. Per line: ms saved on this thread, ms saved in total.
  window.__cost = function (n, all) {
    n = n || 25;
    const base = mid(n * 2), out = { base: base.map(f), tick: null, saves: [] }, s = switches();
    Object.keys(s).forEach(function (k) {
      if (!all && k.indexOf('#') > 0) return;
      const m = versus(n, s[k]);
      out.saves.push([k, f(m[0]), f(m[1])]);
    });
    out.saves.sort(function (a, b) { return b[2] - a[2]; });
    out.saves = out.saves.slice(0, 24).map(function (q) { return q.join(' '); });
    r.info.autoReset = false; r.info.reset(); W.render(0); out.calls = r.info.render.calls; out.tris = (r.info.render.triangles / 1e6).toFixed(2) + 'M'; r.info.autoReset = true;
    return out;
  };

  // The graphics card's own stopwatch: how long each pass of one frame takes on it, in the order they are
  // drawn, as [size of the target, ms]. The shadow map is timed on its own.
  window.__gpu = async function (frames) {
    const x = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    if (!x) return 'no timer on this machine';
    const all = [], was = r.render, sm = r.shadowMap, shadow = sm.render;
    let run = null, open = null;
    const start = function (name) { open = { name: name, q: gl.createQuery() }; run.push(open); gl.beginQuery(x.TIME_ELAPSED_EXT, open.q); };
    const stop = function () { gl.endQuery(x.TIME_ELAPSED_EXT); open = null; };
    r.render = function (s, c) {
      const t = r.getRenderTarget(), name = (s === W.scene ? 'scene ' : 'pass ') + (t ? t.width + 'x' + t.height : 'screen');
      start(name); was.call(r, s, c); stop();
    };
    sm.render = function (l, s, c) {
      const name = open.name, draws = sm.enabled && sm.autoUpdate && l.length;
      if (draws) { stop(); start('shadow map'); }
      shadow.call(sm, l, s, c);
      if (draws) { stop(); start(name); }
    };
    for (let i = 0; i < (frames || 12); i++) { run = []; W.render(0); all.push(run); gl.flush(); await new Promise(function (go) { setTimeout(go, 12); }); }
    r.render = was; sm.render = shadow;
    await new Promise(function (go) { setTimeout(go, 200); });
    const list = {}, order = [];
    all.slice(2).forEach(function (run) {
      const seen = {};
      run.forEach(function (o) {
        const ms = gl.getQueryParameter(o.q, gl.QUERY_RESULT_AVAILABLE) ? gl.getQueryParameter(o.q, gl.QUERY_RESULT) / 1e6 : 0;
        seen[o.name] = (seen[o.name] || 0) + ms;
        gl.deleteQuery(o.q);
      });
      Object.keys(seen).forEach(function (k) { if (!list[k]) { list[k] = []; order.push(k); } list[k].push(seen[k]); });
    });
    let sum = 0;
    const out = order.map(function (k) { const m = half(list[k]); sum += m; return k + ': ' + f(m); });
    out.push('together: ' + f(sum));
    return out;
  };

  // Plays on from where the game stands on the real frame clock, steered by the autopilot, and reports how
  // evenly the frames came: that is what a player feels. Needs the tab to be on screen.
  window.__race = function (ms, opts) {
    return new Promise(function (done) {
      const gaps = [], cpu = [], late = [], steer = window.__pilot(opts || { human: true }), t0 = performance.now();
      if (BB.Game.state === 'paused') BB.Game.state = 'playing';
      let last = 0;
      const go = function (now) {
        if (last) gaps.push(now - last);
        if (last && now - last > 25) late.push(Math.round(now - last) + 'ms at ' + BB.Game.time.toFixed(1) + 's d' + Math.round(BB.Game.squad.d) + ' (own ' + Math.round(cpu[cpu.length - 1]) + ')');
        const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
        last = now;
        const a = performance.now();
        steer(dt); BB.tick(dt);
        cpu.push(performance.now() - a);
        if (now - t0 < ms && BB.Game.state !== 'result') { window.__raf(go); return; }
        const g = gaps.slice(5).sort(function (x, y) { return x - y; }), c = cpu.slice(5).sort(function (x, y) { return x - y; });
        const at = function (l, k) { return f(l[Math.min(l.length - 1, Math.floor(l.length * k))]); };
        done({ fps: f(1000 * g.length / g.reduce(function (s, v) { return s + v; }, 0)), gap: [at(g, 0.5), at(g, 0.95), at(g, 0.99), at(g, 1)], cpu: [at(c, 0.5), at(c, 0.95), at(c, 0.99), at(c, 1)], late: late.length + '/' + g.length, when: late.slice(0, 14), foes: BB.Game.enemies.length, state: BB.Game.state });
      };
      window.__raf(go);
    });
  };
})();

// Plays whole levels frame by frame and lists every frame that took longer than `over` ms, with what was
// going on: the hunt for hitches. opts as for the autopilot.
window.__hitches = function (levels, over, opts, budget) {
  const G = BB.Game, R = BB.World.renderer, gl = R.getContext(), px = new Uint8Array(4), out = {}, t0 = performance.now();
  levels.forEach(function (lv) {
    const save = BB.Save.data; save.level = Math.max(save.level, lv); Object.assign(save.up, (opts && opts.up) || __up(lv));
    G.sel = lv; G.mode = 'campaign'; G.start();
    for (const id in (opts && opts.perks) || {}) for (let i = 0; i < opts.perks[id]; i++) G.takePerk(id, null);
    const steer = __pilot(Object.assign({ human: true }, opts)), late = [], all = [];
    let progs = R.info.programs.length;
    while (G.state !== 'result' && performance.now() - t0 < (budget || 38000)) {
      const a = performance.now(); steer(1 / 60); BB.tick(1 / 60);
      const b = performance.now(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const c = performance.now(), more = R.info.programs.length - progs;
      all.push(c - a);
      if (c - a > over || more) late.push(Math.round(c - a) + 'ms js' + Math.round(b - a) + ' t' + G.time.toFixed(1) + ' d' + Math.round(G.squad.d) + ' foes' + G.enemies.length + (more ? ' +' + more + ' ' + R.info.programs.slice(-more).map(function (p) { return p.name + (p.cacheKey.match(/lit\|\w*/) || [''])[0]; }).join() : '') + (G.boss.active ? ' boss ' + (G.boss.act ? G.boss.act.kind || G.boss.act.k || '' : '') : ''));
      progs = R.info.programs.length;
    }
    all.sort(function (x, y) { return x - y; });
    out['L' + lv] = { n: all.length, state: G.state, mid: all[all.length >> 1].toFixed(1), p99: all[Math.floor(all.length * 0.99)].toFixed(1), late: late };
  });
  return out;
};
