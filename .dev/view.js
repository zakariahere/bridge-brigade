// Test-only camera desk, loaded into the page from the console after autopilot.js. Not part of the game.
//   __view(level, shot, d, frames)   freezes the game and draws one still
//   __sheet([fn, fn...], cols, w, h) draws several stills into one contact sheet
(function () {
  window.__raf = window.__raf || window.requestAnimationFrame.bind(window);   // the real one, for __race
  window.__freeze = function () { window.requestAnimationFrame = function () { return 0; }; };
  window.__hideUI = function (on) { document.querySelectorAll('body > :not(canvas):not(script)').forEach(function (e) { if (e.id !== 'test-badge') e.style.visibility = on ? 'hidden' : ''; }); };
  window.__view = function (level, shot, d, frames, prep) {
    __freeze(); __hideUI(true);
    const G = BB.Game, W = BB.World;
    if (G.level.level !== level) { BB.Save.data.level = Math.max(level, BB.Save.data.level); G.setup(level); }
    G.state = 'paused';
    G.squad.d = d; G.squad.soldiers.forEach(function (o) { o.d = d + o.od; });
    if (prep) prep(G);
    W.snapCamera(G.squad.x, -d);
    W.shot(shot, { x: 0, z: -d - 30 }, 0);
    for (let i = 0; i < (frames || 3); i++) { W.update(0.016, G.squad.x, -d, 0); BB.Actors.sync(G, i ? 0.016 : 0); W.render(0.016); }
    return level;
  };
  window.__sheet = function (list, cols, w, h) {
    let c = document.getElementById('__sheet');
    if (!c) { c = document.createElement('canvas'); c.id = '__sheet'; document.body.appendChild(c); }
    c.style.cssText = 'position:fixed;left:0;top:0;z-index:9999;visibility:visible;width:1280px;height:720px;background:#000';
    c.width = 1280; c.height = 720;
    const x = c.getContext('2d'), cv = BB.World.renderer.domElement;
    list.forEach(function (it, i) { it(); x.drawImage(cv, 0, 0, cv.width, cv.height, (i % cols) * w, Math.floor(i / cols) * h, w, h); });
  };
  window.__unsheet = function () { const c = document.getElementById('__sheet'); if (c) c.remove(); };
})();
