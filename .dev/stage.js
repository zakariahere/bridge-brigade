// Test-only photo studio: puts models on the empty bridge and takes a close-up. Load after view.js.
//   __stage(level, prepare(scene, group) -> optional tick(dt), [cam x,y,z], [look x,y,z], fov, frames)
(function () {
  let grp = null;
  window.__stage = function (level, prep, p, l, fov, frames) {
    __freeze(); __hideUI(true);
    const G = BB.Game, W = BB.World;
    if (G.level.level !== level) { BB.Save.data.level = Math.max(level, BB.Save.data.level); G.setup(level); }
    G.state = 'paused';
    G.squad.d = 60; G.squad.soldiers.forEach(function (o) { o.d = -500; });
    if (grp) W.scene.remove(grp);
    grp = new THREE.Group(); W.scene.add(grp);
    const tick = prep(W.scene, grp);
    W.snapCamera(0, -60);
    W.shot('play', null, 0);
    for (let i = 0; i < (frames || 3); i++) {
      W.update(0.016, 0, -60, 0); BB.Actors.sync(G, 0.016);
      if (tick) tick(0.016);
      W.camera.position.fromArray(p); W.camera.fov = fov || 35; W.camera.updateProjectionMatrix(); W.camera.lookAt(l[0], l[1], l[2]); W.camera.updateMatrixWorld();
      BB.Sky.mesh.position.copy(W.camera.position); BB.Sky.mesh.updateMatrixWorld();
      W.render(0.016);
    }
  };
  window.__unstage = function () { if (grp) { BB.World.scene.remove(grp); grp = null; } };
})();
// one line to load everything a photo session needs
window.__studio = async function () {
  __freeze(); await new Promise(function (r) { setTimeout(r, 120); });
  const C = BB.Crowd;
  if (!C.all) { window.__crowdScene = new THREE.Group(); C.init({ add: function (m) { window.__crowdScene.add(m); } }); }
  window.__line = function (yaw) {
    return function (scene, grp) {
      if (window.__crowdScene) grp.add(window.__crowdScene);
      C.all.forEach(function (f) { f.begin(); });
      const xs = [-5.4, -3.9, -2.0, 0.2, 2.0, 3.6, 5.1], sc = [1.15, 1.05, 1.9, 1.4, 1.25, 1.2, 1.1];
      for (let i = 0; i < 6; i++) C.foes[i].add(xs[i], 0, -60, sc[i], yaw, 0.9, 1, 0, 0, 0, 0, 0, 1, 1, 1, 0);
      C.shield.add(xs[4], 0, -60, sc[4], yaw, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 0);
      C.squad.add(xs[6], 0, -60, sc[6], yaw, 0.9, 1, 0, 0, 0, 0, 0, 1, 1, 1, 0);
      C.all.forEach(function (f) { f.end(); });
    };
  };
  window.__kj = function (i, yaw, set, steps) {
    return function (scene, grp) {
      const k = BB.Kaiju.make(i); grp.add(k.root); k.root.position.set(0, 0, -74); k.root.rotation.y = yaw || 0;
      if (set) set(k.drive, k);
      for (let j = 0; j < (steps || 40); j++) k.update(0.03);
      return function (dt) { k.update(dt); };
    };
  };
};
