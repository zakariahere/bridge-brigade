// Test-only shorthand for the console: loads everything and keeps the helpers in one place.
window.nr = function (g, a) { return g.enemies.filter(function (e) { return e.d - g.squad.d < a && !e.dead; }).length; };
window.G = BB.Game;
window.__errs = window.__errs || [];
window.addEventListener('error', function (e) { __errs.push(e.message + ' @' + (e.filename || '').split('/').pop() + ':' + e.lineno); });
// horde(n, a): n monsters within a of the squad
window.horde = function (n, a) { return function (g) { return nr(g, a) >= n; }; };
window.bossUp = function (g) { return g.boss.active && g.boss.rise >= 1 && g.cine <= 0; };
// the boss is t seconds into attack `kind`
window.act = function (kind, t) { return function (g) { return g.boss.act && g.boss.act.kind === kind && g.boss.act.t >= t; }; };
window.haz = function (kind, late) { return function (g) { return g.hazards.some(function (h) { return h.kind === kind && h.t - h.warn >= late; }); }; };
window.skipTo = function (d) { return function (g) { return g.squad.d >= d; }; };
// shader programs the driver refused, with the first line of its complaint
window.__bad = function () {
  const bad = [];
  (BB.World.renderer.info.programs || []).forEach(function (p) { const d = p.diagnostics; if (d && !d.runnable) bad.push([p.name, (d.vertexShader.log || '').slice(0, 300), (d.fragmentShader.log || '').slice(0, 300)]); });
  return bad;
};
window.__sum = function () { return { i: (window.__info || []).map(function (q) { return [q.d, q.count, q.enemies, q.msPerFrame, q.worstMs, q.maxTriangles, q.state].join(' '); }), bad: __bad(), errs: __errs.slice(0, 5) }; };

// Holds every CSS animation at the same moment, for a look at things that only flash by.
window.__hold = function (ms) {
  const a = document.getAnimations();
  a.forEach(function (x) { x.pause(); x.currentTime = ms; });
  return a.length;
};
window.__go = function () { document.getAnimations().forEach(function (x) { x.play(); }); };
