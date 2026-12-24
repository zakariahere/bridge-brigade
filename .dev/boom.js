// Test-only: draws an explosion step by step, cut out at full size. __booms([frames between shots], level, hex)
window.__crop = function (list, cols, w, h, sx, sy, sw, sh) {
  let c = document.getElementById('__sheet');
  if (!c) { c = document.createElement('canvas'); c.id = '__sheet'; document.body.appendChild(c); }
  c.style.cssText = 'position:fixed;left:0;top:0;z-index:9999;visibility:visible;width:1280px;height:720px;background:#000';
  c.width = 1280; c.height = 720;
  const x = c.getContext('2d'), cv = BB.World.renderer.domElement;
  list.forEach(function (it, i) { it(); x.drawImage(cv, sx, sy, sw, sh, (i % cols) * w, Math.floor(i / cols) * h, w, h); });
};
window.__still = function (n) {
  const G = BB.Game;
  for (let k = 0; k < n; k++) { BB.World.update(1 / 60, G.squad.x, -G.squad.d, 0); BB.Actors.sync(G, 1 / 60, 1 / 60); BB.World.render(1 / 60); }
};
window.__booms = function (steps, level, hex, prep) {
  __crop(steps.map(function (n, i) {
    return function () {
      const G = BB.Game;
      if (!i) {
        __play(level, function (g) { return g.squad.d > 60; }, { human: true, up: __up(level), noSpecial: true, from: function (g) { return g.squad.d > 58; } });
        G.state = 'paused'; G.enemies.length = 0;
        for (let k = 0; k < 90; k++) BB.Actors.sync(G, 1 / 60, 1 / 60);
        if (prep) prep(G); else { BB.FX.boom(-1.6, G.squad.d + 12, 2.9, hex ? { hex: hex } : {}); BB.FX.boom(2.2, G.squad.d + 15, 2.3, hex ? { hex: hex } : {}); }
      }
      __still(n);
    };
  }), 3, 426, 360, 427, 120, 426, 360);
};
