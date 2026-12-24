// Test-only: sets up the pictures for the README. The dice are loaded, but how long a frame takes still has
// a say in how a run goes, so a moment can fail to come up: `met` says whether it did. studio.js tries again.
//   await __boot(true); await __shot('menu')   then take a screenshot of the page at 1280 x 720
(function () {
  'use strict';
  const nap = function (ms) { return new Promise(function (go) { setTimeout(go, ms); }); }, luck = Math.random;
  const near = function (g, a) { return g.enemies.filter(function (e) { return e.d - g.squad.d < a && !e.dead; }).length; };
  const clear = function (g) { return !g.level.gates.concat(g.drafts).some(function (q) { return Math.abs(q.d - g.squad.d) < 6; }); };      // no doorway in the way
  const ticks = function (n, pilot) { for (let i = 0; i < n; i++) { if (pilot) pilot(1 / 60); BB.tick(1 / 60); } };

  let had = 0, hurtAt = 0;
  const proud = function (g) { if (g.squad.count < had) hurtAt = g.time; had = g.squad.count; if (g.time < hurtAt) hurtAt = 0; return g.time - hurtAt > 1.6; };      // nobody lost just now

  // level, what to wait for, options for __play, seconds to play on by hand afterwards, seed
  let calm = 0;
  const SCENES = {
    horde:  [13, function (g) { return proud(g) && g.squad.count > 40 && near(g, 30) >= 22 && clear(g) && !g.drafts.some(function (q) { return q.open; }); }, { perks: { rocket: 2, fire: 1 }, noSpecial: true, from: function (g) { return near(g, 44) >= 22 && g.squad.count > 40; } }, 0.15, 36],
    beam:   [7, function (g) { return g.hazards.some(function (h) { return h.kind === 'beam' && h.t > h.warn + 0.12; }); }, { from: function (g) { return g.boss.active; }, perks: { drone: 1 }, immortal: 0.62, noSpecial: true }, 0, 5],
    lava:   [11, function (g) { calm = g.boss.active && g.cine <= 0 && !g.hazards.length ? calm + 1 : 0; return calm > 46; }, { from: function (g) { return g.boss.active; }, perks: { mech: 2, drone: 1 }, immortal: 0.7, noSpecial: true }, 0, 2],
    storm:  [9, function (g) { return g.squad.count > 30 && near(g, 24) >= 14; }, { from: function (g) { return g.squad.count > 30 && near(g, 46) >= 20; }, perks: { tesla: 2, rico: 1 }, noSpecial: true }, 0.3, 4],
    ice:    [5, function (g) { return near(g, 26) >= 22; }, { from: function (g) { return near(g, 44) >= 22; }, perks: { orbital: 2 } }, 0.6, 7],
    doors:  [3, function (g) { return g.drafts.some(function (q) { return q.open && q.d - g.squad.d < 17; }); }, { from: function (g) { return g.squad.d > 60; } }, 0, 6]
  };

  window.__shot = async function (name, o) {
    o = o || {};
    ['test-badge', 'version'].forEach(function (id) { const e = document.getElementById(id); if (e) e.style.display = 'none'; });
    const G = BB.Game, sc = SCENES[name];
    let met = true;
    calm = 0;
    Math.random = BB.mulberry32(o.seed || (sc && sc[4]) || 1);
    if (name === 'menu') {
      Object.assign(BB.Save.data, { coins: 2450, level: o.level ? o.level + 1 : 4, xp: 1900 });
      G.sel = o.level || 3; G.toMenu(); ticks(o.ticks || 150);
    } else if (name === 'paper') {
      __play(o.level || 11, function (g) { return g.state === 'result'; }, { human: true, up: __up(o.level || 11), run: true, max: 240, from: function (g) { return g.boss.dead; }, noSpecial: true });
      ticks(60); await nap(2600); ticks(90);
    } else {
      const lv = o.level || sc[0];
      met = false;
      __play(lv, function (g) { return (met = sc[1](g)); }, Object.assign({ human: true, up: __up(lv), max: 240 }, sc[2]));
      G.state = 'playing';
      ticks(Math.round((o.on === undefined ? sc[3] : o.on) * 60), __pilot({ human: true, noSpecial: true }));
    }
    Math.random = luck;
    // the page only animates while it is being looked at: put everything that slides or pops where it ends up
    // the run was played faster than real time, so its banners are still up
    document.getElementById('toasts').textContent = '';
    ['place', 'banner', 'cutin', 'tip'].forEach(function (id) { document.getElementById(id).classList.remove('show'); });
    await nap(150);
    if (o.hold !== 0) document.getAnimations().forEach(function (a) { const t = a.effect && a.effect.getComputedTiming(); if (!t || t.iterations === Infinity) return; a.pause(); a.currentTime = Math.min(o.hold || 700, t.endTime); });
    return { met: !!met, state: G.state, d: Math.round(G.squad.d), n: G.squad.count, foes: G.enemies.length };
  };
  window.__on = async function (n) { const p = __pilot({ human: true, noSpecial: true }); BB.Game.state = 'playing'; ticks(n, p); document.getElementById('toasts').textContent = ''; await nap(200); return Math.round(BB.Game.squad.d) + ' n' + BB.Game.squad.count; };
  window.__scenes = SCENES;
})();
