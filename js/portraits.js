// Little pictures of soldiers, commanders and monsters for the menus, taken with the game's own
// models. The scene is emptied for a moment, the sitter is lit like a studio portrait, and the
// cut-out lands in every <canvas data-pic="kind:id"> that asked for it. One per few frames, so the
// menu never stutters.
(function (BB) {
  'use strict';
  const C = BB.Crowd, K = BB.Kaiju, P = BB.Portraits = {};
  const SIZE = 340, FAR = 900;              // the studio is far off to the side of the bridge, away from its lamps
  const shots = {}, queue = [], flocks = {};
  let hdr = null, ldr, pass, passScene, passCam, cam, rest = 0;

  function open() {
    const S = BB.LITE ? 200 : SIZE;
    hdr = new THREE.WebGLRenderTarget(S, S, { type: THREE.HalfFloatType, samples: 4 });
    ldr = new THREE.WebGLRenderTarget(S, S, { depthBuffer: false });
    cam = new THREE.PerspectiveCamera(24, 1, 0.1, 400);
    passCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    pass = new THREE.ShaderMaterial({
      uniforms: { t: { value: hdr.texture }, uExpo: { value: 1 } }, depthTest: false, depthWrite: false, toneMapped: false, fog: false, blending: THREE.NoBlending,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      // the same film curve as the game's own picture (see post.js); soft edges stay soft
      fragmentShader: [
        'uniform sampler2D t; uniform float uExpo; varying vec2 vUv;',
        'void main() {',
        '  vec4 c = texture2D(t, vUv); vec3 x = max(c.rgb, 0.0) / max(c.a, 0.001) * uExpo;',
        '  x = mix(vec3(dot(x, vec3(0.3, 0.6, 0.1))), x, 1.12);',
        '  x = clamp(x * (2.4 * x + 0.12) / (x * (2.25 * x + 0.62) + 0.13), 0.0, 1.0);',
        '  gl_FragColor = vec4(pow(x, vec3(1.0 / 2.2)), c.a);',
        '}'
      ].join('\n')
    });
    passScene = new THREE.Scene();
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), pass);
    quad.frustumCulled = false;
    passScene.add(quad);
  }

  // who = { look, gold } for a person or { kaiju: n } for a monster
  function shoot(who) {
    if (!hdr) open();
    const W = BB.World, r = W.renderer, scene = W.scene, S = hdr.width;
    const sun = W.sun, fill = W.fill, hidden = [];
    scene.children.forEach(function (o) { if (o.visible && !o.isLight && o !== sun.target && o !== fill.target) { hidden.push(o); o.visible = false; } });
    const keep = { sc: sun.color.clone(), si: sun.intensity, fc: fill.color.clone(), fi: fill.intensity, auto: r.shadowMap.autoUpdate, tm: r.toneMapping, clear: r.getClearColor(new THREE.Color()).clone(), alpha: r.getClearAlpha(), rim: BB.Gfx.U.uRim.value.clone(), bg: scene.background, rt: r.getRenderTarget() };
    sun.color.set(0xfff0dc); sun.intensity = 2.7; fill.color.set(0xaebcff); fill.intensity = 0.55;
    BB.Gfx.U.uRim.value.set(0.55, 0.62, 0.8);
    scene.background = null;

    // the light comes in over the camera's shoulder
    const dir = sun.position.clone().sub(sun.target.position), a = Math.atan2(dir.x, dir.z) + 0.75;
    let done;
    if (who.kaiju !== undefined) {
      const k = K.make(who.kaiju), riku = who.kaiju === 6, h = riku ? 7.4 : 9.9, dist = riku ? 21 : 36;
      k.root.position.set(FAR, 0, 0); k.root.rotation.y = a - 0.42;
      scene.add(k.root);
      Object.assign(k.drive, { jaw: riku ? 0.75 : 0.9, raise: riku ? 1.5 : 0.9, charge: 0.4, rage: 0.4, pitch: -0.12, yaw: 0.18 });
      for (let i = 0; i < 50; i++) k.update(1 / 25);
      k.body.scale.setScalar(k.spec.scale);
      cam.position.set(FAR + Math.sin(a) * dist, h + (riku ? 0.6 : -2.4), Math.cos(a) * dist); cam.lookAt(FAR, h, 0);
      done = function () { scene.remove(k.root); if (k.dispose) k.dispose(); };
    } else {
      const key = JSON.stringify(who.look);
      const f = flocks[key] || (flocks[key] = new C.Flock(C.soldierGeo(who.look), C.SOLDIER, 1));
      scene.add(f.mesh);
      f.begin(); f.add(FAR, 0, 0, 1, a - 0.45, 1.1, 0, 0, 0, 0, 0, 0, 1, 1, 1, who.gold ? C.GOLD : C.PLAIN); f.end();
      cam.position.set(FAR + Math.sin(a) * 2.8, 1.16, Math.cos(a) * 2.8); cam.lookAt(FAR, 0.92, 0);
      done = function () { scene.remove(f.mesh); };
    }
    cam.updateMatrixWorld();

    r.shadowMap.autoUpdate = false; r.toneMapping = THREE.NoToneMapping;
    r.setClearColor(0x000000, 0);
    r.setRenderTarget(hdr); r.clear(); r.render(scene, cam);
    r.setRenderTarget(ldr); r.render(passScene, passCam);
    const px = new Uint8Array(S * S * 4);
    r.readRenderTargetPixels(ldr, 0, 0, S, S, px);

    done();
    r.setRenderTarget(keep.rt); r.setClearColor(keep.clear, keep.alpha); r.shadowMap.autoUpdate = keep.auto; r.toneMapping = keep.tm;
    scene.background = keep.bg; BB.Gfx.U.uRim.value.copy(keep.rim);
    sun.color.copy(keep.sc); sun.intensity = keep.si; fill.color.copy(keep.fc); fill.intensity = keep.fi;
    hidden.forEach(function (o) { o.visible = true; });

    const c = document.createElement('canvas'); c.width = c.height = S;
    const x = c.getContext('2d'), img = x.createImageData(S, S);
    for (let y = 0; y < S; y++) img.data.set(px.subarray((S - 1 - y) * S * 4, (S - y) * S * 4), y * S * 4);     // GL reads from the bottom up
    x.putImageData(img, 0, 0);
    return c;
  }

  function sitter(key) {
    const q = key.split(':'), kind = q[0], id = q[1];
    if (kind === 'kaiju') return { kaiju: +id };
    if (kind === 'cmd') { const c = BB.byId(BB.COMMANDERS, id); return c.id === 'riku' ? { kaiju: 6 } : { look: c.look }; }
    const s = BB.byId(BB.SKINS, id);
    return { look: s.look, gold: s.gold };
  }

  function paint(node, pic) {
    node.width = node.height = pic.width;
    node.getContext('2d').drawImage(pic, 0, 0);
    node.classList.add('in');
  }

  // Fill in every picture under root: at once if it has been taken before, else when its turn comes.
  P.fill = function (root) {
    root.querySelectorAll('canvas[data-pic]').forEach(function (n) {
      const key = n.dataset.pic;
      if (n.dataset.done === key) return;
      n.dataset.done = key;
      if (shots[key]) { paint(n, shots[key]); return; }
      n.classList.remove('in');
      P.want(key);
    });
  };
  P.want = function (key, first) { if (!shots[key] && queue.indexOf(key) < 0) { if (first) queue.unshift(key); else queue.push(key); } };
  P.get = function (key) { return shots[key] || null; };

  // One picture every few frames. In the middle of a run (quick) a monster that has not been sculpted
  // yet has to wait: that takes long enough to be felt.
  P.step = function (quick) {
    if (!queue.length || rest-- > 0) return;
    let i = 0;
    const heavy = function (key) { return key.indexOf('kaiju:') === 0 && !K.ready(+key.slice(6)); };
    if (quick) while (i < queue.length && heavy(queue[i])) i++;
    if (i === queue.length) return;
    const key = queue.splice(i, 1)[0];
    rest = heavy(key) ? 12 : 3;
    shots[key] = shoot(sitter(key));
    document.querySelectorAll('canvas[data-pic="' + key + '"]').forEach(function (n) { n.dataset.done = key; paint(n, shots[key]); });
  };
})(window.BB);
