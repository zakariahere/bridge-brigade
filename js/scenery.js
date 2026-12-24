// Everything around the bridge: the city and mountains on the horizon, islands, ships, gulls,
// weather and lightning. None of it takes part in the game.
(function (BB) {
  'use strict';
  if (!window.THREE) return;

  const X = BB.Gfx, U = X.U, Sea = BB.Sea, LITE = X.lite, V3 = THREE.Vector3;
  const S = BB.Scenery = { weather: null, isles: null };
  const CLEAR = 46;                 // nothing solid stands closer to the bridge than this: inside it are the shipping lanes
  const BIRDS = 14, BOLT_SEGS = 18;

  let scene, theme, group, city, birds, boltMesh, boltGlow, beam = null;
  let clock = 0, boltT = 5, bolt = 0;
  const boats = S.boats = [], birdData = [];
  const dummy = new THREE.Object3D(), up = new V3(0, 1, 0), dir = new V3(), m4 = new THREE.Matrix4();
  const bdummy = new THREE.Object3D();
  bdummy.rotation.order = 'YXZ';    // birds: heading first, then the wing's flap about the body axis

  S.init = function (sc) {
    scene = sc;
    city = makeCity();
    scene.add(city);
    birds = makeBirds();
    scene.add(birds);
    S.weather = makeWeather();
    scene.add(S.weather);
    makeBolt();
  };

  // ---------- horizon ----------

  // The far shore, painted once: a mountain range with one great cone, a pale row of towers, and a
  // nearer, darker one with lit windows and a lattice tower. It hangs on a cylinder around the
  // camera, so it never gets any closer. The channels are masks; the biome's colours come in here.
  function makeCity() {
    const w = LITE ? 2048 : 4096, h = w * 3 / 32, rng = BB.mulberry32(777), k = w / 4096;
    const layer = function () { const x = X.canvas(w, h).getContext('2d', { willReadFrequently: true }); x.fillStyle = '#000'; x.fillRect(0, 0, w, h); x.scale(k, k); return x; };
    const H = 384, near = layer(), far = layer(), hill = layer(), win = layer();

    // mountains: a jagged ridge line, and the cone with its snow cap (brighter than the rock)
    const ridge = function (y0, amp, col, seed) {
      const r = BB.mulberry32(seed), ph = [r() * 9, r() * 9, r() * 9, r() * 9];
      hill.fillStyle = col; hill.beginPath(); hill.moveTo(0, H);
      for (let x = 0; x <= 4096; x += 8) {
        const u = x / 4096 * Math.PI * 2;
        const n = Math.sin(u * 3 + ph[0]) * 0.4 + Math.sin(u * 7 + ph[1]) * 0.28 + Math.sin(u * 17 + ph[2]) * 0.16 + Math.sin(u * 41 + ph[3]) * 0.09;
        hill.lineTo(x, H - y0 - n * amp);
      }
      hill.lineTo(4096, H); hill.fill();
    };
    ridge(58, 34, 'rgb(70,70,70)', 5);
    const cx = 2570, top = 214, half = 470;
    const side = function (t) { return Math.pow(t, 1.65); };                  // the concave slope of a volcano
    hill.fillStyle = 'rgb(105,105,105)'; hill.beginPath(); hill.moveTo(cx - half, H);
    for (let i = 0; i <= 30; i++) { const t = i / 30; hill.lineTo(cx - half + (half - 26) * t, H - top * side(t)); }
    for (let i = 30; i >= 0; i--) { const t = i / 30; hill.lineTo(cx + half - (half - 26) * t, H - top * side(t)); }
    hill.fill();
    hill.save(); hill.clip(); hill.fillStyle = 'rgb(255,255,255)'; hill.beginPath(); hill.moveTo(cx - 200, H - top - 20);
    for (let x = -200; x <= 200; x += 20) hill.lineTo(cx + x, H - top * (0.68 + (Math.floor(x / 20) % 2 ? 0.1 : -0.04) + rng() * 0.05));
    hill.lineTo(cx + 200, H - top - 20); hill.fill(); hill.restore();
    ridge(34, 26, 'rgb(150,150,150)', 11);

    const row = function (x2, lights, base, tall, seed) {
      const r = BB.mulberry32(seed);
      x2.fillStyle = '#fff';
      for (let px = 0; px < 4096;) {
        const bw = 16 + r() * 34, c = Math.max(0, 1 - Math.abs(px - 1830) / 760), c2 = Math.max(0, 1 - Math.abs(px - 3300) / 420) * 0.6;
        const bh = base * (0.5 + r()) + tall * r() * Math.max(c * c, c2 * c2);
        x2.fillRect(px, H - bh, bw - 2, bh);
        if (r() < 0.2) x2.fillRect(px + bw / 2 - 1.5, H - bh - 12 - r() * 26, 3, 40);          // mast
        if (r() < 0.35) x2.fillRect(px + 4, H - bh - 6, bw - 10, 8);                           // stepped crown
        if (lights) {
          for (let wy = H - bh + 5; wy < H - 6; wy += 7) for (let wx = px + 3; wx < px + bw - 6; wx += 6) if (r() < 0.42) { const v = Math.round(90 + r() * 165); lights.fillStyle = 'rgb(' + v + ',' + v + ',' + v + ')'; lights.fillRect(wx, wy, 3, 3); }
          if (bh > 90) { lights.fillStyle = '#fff'; lights.fillRect(px + bw / 2 - 2, H - bh - 14, 4, 4); }
        }
        px += bw;
      }
    };
    row(far, null, 34, 120, 31);
    row(near, win, 26, 128, 77);
    // the lattice tower
    const tx = 1560, th = 196;
    near.strokeStyle = '#fff'; near.lineWidth = 4;
    const leg = function (t) { return 40 * Math.pow(1 - t, 2.1) + 2; };
    near.beginPath();
    for (let s = -1; s <= 1; s += 2) { near.moveTo(tx + s * leg(0), H); for (let i = 1; i <= 16; i++) near.lineTo(tx + s * leg(i / 16), H - th * i / 16); }
    near.stroke(); near.lineWidth = 2;
    for (let i = 0; i < 14; i++) {
      const a = i / 15, b = (i + 1) / 15;
      near.beginPath(); near.moveTo(tx - leg(a), H - th * a); near.lineTo(tx + leg(b), H - th * b); near.moveTo(tx + leg(a), H - th * a); near.lineTo(tx - leg(b), H - th * b); near.stroke();
      win.fillStyle = '#fff'; [-1, 1].forEach(function (s) { win.fillRect(tx + s * leg(a) - 1.5, H - th * a, 3, 5); });
    }
    near.fillStyle = '#fff'; near.fillRect(tx - 13, H - th * 0.62, 26, 9); near.fillRect(tx - 8, H - th * 0.86, 16, 6); near.fillRect(tx - 1.5, H - th - 34, 3, 36);
    win.fillStyle = '#fff'; win.fillRect(tx - 12, H - th * 0.62 + 2, 24, 4);

    const a = near.getImageData(0, 0, w, h), b = far.getImageData(0, 0, w, h).data, c = hill.getImageData(0, 0, w, h).data, d = win.getImageData(0, 0, w, h).data;
    const out = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {     // a data texture: its alpha channel must not be premultiplied
      const i = (y * w + x) * 4, o = ((h - 1 - y) * w + x) * 4;
      out[o] = a.data[i]; out[o + 1] = b[i]; out[o + 2] = c[i]; out[o + 3] = d[i];
    }
    const t = new THREE.DataTexture(out, w, h, THREE.RGBAFormat);
    t.wrapS = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;

    const R = 700, tall = Math.PI * R * h / w;
    const m = new THREE.Mesh(new THREE.CylinderGeometry(R, R, tall, 72, 1, true), new THREE.ShaderMaterial({
      uniforms: { tMap: { value: t }, uTime: U.uTime, uHaze: { value: new THREE.Color() }, uCity: { value: new THREE.Color() }, uSnow: { value: new THREE.Color() }, uLit: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = vec2(1.5 - uv.x * 2.0, uv.y); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: [
        'uniform sampler2D tMap; uniform vec3 uHaze; uniform vec3 uCity; uniform vec3 uSnow; uniform float uLit; uniform float uTime; varying vec2 vUv;',
        'void main() {',
        '  vec4 t = texture2D(tMap, vUv);',
        '  float foot = smoothstep(0.0, 0.42, vUv.y);',                       // everything dissolves into haze towards the water
        '  float rock = smoothstep(0.1, 0.4, t.b), snow = smoothstep(0.75, 0.95, t.b);',
        '  vec3 c = mix(uHaze, uCity, 0.3 * foot * smoothstep(0.2, 0.6, t.b) + 0.1 * foot);',
        '  c = mix(c, uSnow, snow * 0.6);',
        '  c = mix(c, mix(uHaze, uCity, 0.34 + 0.2 * foot), t.g);',
        '  c = mix(c, mix(uHaze, uCity, 0.5 + 0.42 * foot), t.r);',
        '  float tw = 0.8 + 0.2 * sin(uTime * 2.0 + floor(vUv.x * 900.0) * 1.7);',
        '  c += mix(vec3(1.0, 0.68, 0.32), vec3(0.65, 0.85, 1.0), step(0.86, t.a)) * t.a * t.r * uLit * tw;',
        '  gl_FragColor = vec4(c, max(max(t.r, t.g), rock));',
        '  ' + X.OUT,
        '}'
      ].join('\n'),
      side: THREE.BackSide, transparent: true, depthWrite: false, fog: false
    }));
    m.position.y = Sea.Y + tall / 2 - 1;
    m.frustumCulled = false;
    m.renderOrder = -5;
    return m;
  }

  // ---------- gulls ----------

  // Each is just four triangles that flap. They circle over the water beside the bridge and keep
  // pace with the squad, so there is always something alive in the corner of your eye.
  function makeBirds() {
    const rng = BB.mulberry32(1234), geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, -0.26, 0, 0, 0.36, 0.62, 0.1, 0.02, 0.62, 0.1, 0.02, 0, 0, 0.12, 1.35, -0.02, 0.2]), 3));
    const mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), BIRDS * 2);
    for (let i = 0; i < BIRDS; i++) {
      birdData.push({
        side: i % 2 ? 1 : -1, off: 15 + rng() * 10, rx: 4 + rng() * 5, rz: 12 + rng() * 16,
        y: 3 + rng() * 9, sp: (0.35 + rng() * 0.3) * (rng() < 0.5 ? 1 : -1), ph: rng() * 6.283, flap: 7 + rng() * 4
      });
    }
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    return mesh;
  }

  function updateBirds(fz, vz) {
    for (let i = 0; i < BIRDS; i++) {
      const b = birdData[i], a = clock * b.sp + b.ph;
      const x = b.side * b.off + Math.cos(a) * b.rx, z = fz - 34 + Math.sin(a) * b.rz, y = b.y + Math.sin(a * 2 + b.ph) * 1.1;
      // face the way it is really travelling: its own circling plus the drift that keeps it alongside
      const yaw = Math.atan2(Math.sin(a) * b.rx * b.sp, -(Math.cos(a) * b.rz * b.sp + vz));
      const glide = Math.sin(clock * 0.6 + b.ph) > 0.4 ? 0.12 : 1;   // now and then it stops flapping and glides
      const fl = Math.sin(clock * b.flap + b.ph) * 0.75 * glide + 0.14;
      bdummy.position.set(x, y, z);
      bdummy.rotation.set(0, yaw, fl); bdummy.scale.set(1, 1, 1); bdummy.updateMatrix(); birds.setMatrixAt(i * 2, bdummy.matrix);
      bdummy.rotation.set(0, yaw, -fl); bdummy.scale.set(-1, 1, 1); bdummy.updateMatrix(); birds.setMatrixAt(i * 2 + 1, bdummy.matrix);
    }
    birds.instanceMatrix.needsUpdate = true;
  }

  // ---------- lightning ----------

  // A bolt you can actually see: a jagged chain of glowing segments from the clouds down to the
  // sea, redrawn at a new spot beside the bridge for every strike.
  function makeBolt() {
    boltMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), X.glow(16, 18, 26, { fog: false }), BOLT_SEGS);
    boltMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    boltMesh.frustumCulled = false; boltMesh.visible = false;
    boltGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: X.glowTexture(), fog: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending }));
    boltGlow.material.color.setRGB(2.2, 2.6, 4);
    boltGlow.scale.set(60, 60, 1); boltGlow.visible = false;
    scene.add(boltMesh, boltGlow);
  }

  function strike(camX, fz) {
    const side = Math.random() < 0.5 ? -1 : 1;
    let x = camX + side * (17 + Math.random() * 36), y = 80, z = fz - 50 - Math.random() * 90;
    const main = BOLT_SEGS - 5, step = (y - Sea.Y) / main, x0 = x, z0 = z;
    let n = 0, fx = x, fy = y, fz2 = z;
    const seg = function (ax, ay, az, bx, by, bz, w) {
      dir.set(bx - ax, by - ay, bz - az);
      const len = dir.length();
      dummy.position.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
      dummy.quaternion.setFromUnitVectors(up, dir.divideScalar(len));
      dummy.scale.set(w, len, w); dummy.updateMatrix();
      boltMesh.setMatrixAt(n++, dummy.matrix);
    };
    for (let i = 0; i < main; i++) {
      const nx = x + (Math.random() - 0.5) * 10, nz = z + (Math.random() - 0.5) * 7, ny = y - step;
      seg(x, y, z, nx, ny, nz, 0.5);
      if (i === 4) { fx = nx; fy = ny; fz2 = nz; }
      x = nx; y = ny; z = nz;
    }
    for (let i = 0; i < 5; i++) {   // a fork peeling off part of the way down
      const nx = fx + side * (3 + Math.random() * 6), ny = fy - 4 - Math.random() * 6, nz = fz2 + (Math.random() - 0.5) * 6;
      seg(fx, fy, fz2, nx, ny, nz, 0.24);
      fx = nx; fy = ny; fz2 = nz;
    }
    dummy.quaternion.identity(); dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1);
    boltMesh.instanceMatrix.needsUpdate = true;
    boltGlow.position.set(x, Sea.Y + 4, z);
    bolt = 1;
    BB.World.lightning(x0, 60, z0, 1);
    BB.Audio.thunder();
  }

  // ---------- weather ----------

  // Rain, snow and embers are the same few thousand quads. Where each one is follows from the clock
  // alone: it moves at a steady speed through a box around the camera and wraps to the far side
  // when it leaves, so nothing has to be updated from JavaScript.
  const PRECIP = {
    rain:  { n: 3000, vel: [-6, -48, 3], len: 1.5, wid: 0.02, sway: 0, col: [0.62, 0.72, 0.78], op: 0.42, round: 0 },
    snow:  { n: 2600, vel: [-2.2, -4.6, 1.5], len: 0, wid: 0.085, sway: 1.1, col: [1.25, 1.3, 1.45], op: 0.95, round: 1 },
    ember: { n: 900, vel: [-1.6, 3.2, 2.0], len: 0, wid: 0.075, sway: 1.8, col: [9, 2.6, 0.4], op: 1, round: 1 }
  };
  function makeWeather() {
    const N = LITE ? 700 : 3000, g = new THREE.InstancedBufferGeometry(), a = new Float32Array(N * 4);
    for (let i = 0; i < a.length; i++) a[i] = Math.random();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(a, 4));
    g.instanceCount = 0;
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { uTime: U.uTime, uVel: { value: new V3() }, uShape: { value: new THREE.Vector4() }, uCol: { value: new THREE.Vector4() }, uAt: { value: new V3() }, uRound: { value: 0 } },
      vertexShader: [
        'attribute vec4 aSeed; uniform float uTime; uniform vec3 uVel; uniform vec4 uShape; uniform vec3 uAt; uniform float uRound; varying vec2 vP; varying float vA;',
        'const vec3 BOX = vec3(64.0, 42.0, 100.0);',
        'void main() {',
        '  vec3 lo = uAt - vec3(32.0, 20.0, 86.0);',
        '  vec3 p = aSeed.xyz * BOX + uVel * uTime * (0.8 + 0.4 * aSeed.w);',
        '  p.x += sin(uTime * (0.7 + aSeed.w) + aSeed.y * 40.0) * uShape.z; p.z += cos(uTime * (0.6 + aSeed.x) + aSeed.z * 40.0) * uShape.z;',
        '  p = mod(p - lo, BOX) + lo;',
        '  vec3 v = p - cameraPosition; float dist = length(v);',
        '  vec3 ax = uShape.x > 0.0 ? normalize(uVel) : vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);',
        '  vec3 sd = normalize(cross(ax, v));',
        '  float w = uShape.y * (0.55 + 0.9 * aSeed.w) * (1.0 + dist * 0.012);',
        '  p += sd * position.x * w + ax * position.y * (uShape.x > 0.0 ? uShape.x * (0.6 + 0.6 * aSeed.w) : w);',
        '  vP = position.xy; vA = smoothstep(1.5, 6.0, dist) * (1.0 - smoothstep(60.0, 86.0, dist));',
        '  if (uRound > 0.5) vA *= 0.55 + 0.45 * sin(uTime * 5.0 * aSeed.x + aSeed.w * 60.0);',
        '  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform vec4 uCol; uniform float uRound; varying vec2 vP; varying float vA;',
        'void main() {',
        '  float a = uRound > 0.5 ? smoothstep(1.0, 0.35, length(vP)) : (1.0 - vP.x * vP.x) * (1.0 - vP.y * vP.y);',
        '  gl_FragColor = vec4(uCol.rgb, a * vA * uCol.a);',
        '  ' + X.OUT,
        '}'
      ].join('\n'),
      transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false
    }));
    m.frustumCulled = false;
    m.renderOrder = 40;
    return m;
  }

  // ---------- islands ----------

  const n2 = function (x, y) {      // the same value noise as in the shaders, for shaping land
    const h = function (i, j) { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };
    const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g);
    return BB.lerp(BB.lerp(h(i, j), h(i + 1, j), u), BB.lerp(h(i, j + 1), h(i + 1, j + 1), u), v);
  };

  // An island as a round height field: rings of points from the middle to below the waterline.
  // shape(t, x, z) gives the height at t (0 = middle, 1 = shore); paint(h, slope) gives its colour.
  function land(r, seed, shape, paint) {
    const RINGS = LITE ? 9 : 15, SEG = LITE ? 18 : 30, pos = [], idx = [], hs = [];
    const edge = function (a) { return 0.78 + 0.44 * n2(Math.cos(a) * 1.6 + seed, Math.sin(a) * 1.6 + seed * 1.7); };
    const height = function (x, z) {
      const a = Math.atan2(z, x), t = Math.hypot(x, z) / (r * edge(a));
      return t > 1 ? -(t - 1) * r * 0.5 : shape(t, x, z);
    };
    for (let i = 0; i <= RINGS; i++) for (let j = 0; j <= SEG; j++) {
      const a = j / SEG * 6.28319, t = i / RINGS * 1.2, d = t * r * edge(a), x = Math.cos(a) * d, z = Math.sin(a) * d, y = height(x * 0.999, z * 0.999);
      pos.push(x, y, z); hs.push(y);
    }
    for (let i = 0; i < RINGS; i++) for (let j = 0; j < SEG; j++) { const a = i * (SEG + 1) + j, b = a + SEG + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const nor = g.attributes.normal, col = [], c = new THREE.Color();
    for (let i = 0; i < hs.length; i++) { paint(c, hs[i], nor.getY(i), pos[i * 3], pos[i * 3 + 2]); col.push(c.r, c.g, c.b); }
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return { g: g, height: height };
  }

  // Foam and shallows lie on the moving water: they ride the same waves as the sea itself.
  let shoreTex = null, washTex = null;
  function foamMat(tex, add) {
    return new THREE.ShaderMaterial({
      uniforms: { tMap: { value: tex }, uTime: U.uTime, uAmp: Sea.mat.uniforms.uAmp, uCol: { value: new THREE.Color(1, 1, 1) }, fogColor: { value: scene.fog.color }, fogNear: { value: scene.fog.near }, fogFar: { value: scene.fog.far }, uFogSun: U.uFogSun, uFogSunCol: U.uFogSunCol, uMist: U.uMist },
      vertexShader: [
        Sea.WAVES,
        'varying vec2 vUv; varying vec3 vW;',
        'void main() { vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); w.y = ' + Sea.Y.toFixed(1) + ' + sea(w.xz).x * (1.0 - smoothstep(70.0, 260.0, distance(w.xz, cameraPosition.xz))) + 0.16; vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }'
      ].join('\n'),
      fragmentShader: [
        '#define USE_FOG', '#include <common>', '#include <fog_pars_fragment>',
        'uniform sampler2D tMap; uniform vec3 uCol; varying vec2 vUv; varying vec3 vW;',
        'void main() { vec4 t = texture2D(tMap, vUv); vec4 hz = bbHaze(vW); vec3 c = t.rgb * uCol;',
        add ? 'gl_FragColor = vec4(c * (1.0 - hz.a), t.a);' : 'gl_FragColor = vec4(mix(c, hz.rgb, hz.a), t.a);',
        X.OUT, '}'
      ].join('\n'),
      transparent: true, depthWrite: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending
    });
  }

  // The ring of shallow water round an island: pale and clear over the sand, a white line of surf
  // where the shore is (half-way out from the centre), fading to open sea at the edge.
  function shoreTexture() {
    if (shoreTex) return shoreTex;
    const N = 256, x = X.canvas(N, N).getContext('2d'), g = x.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, N / 2);
    [[0, '110,235,205,0.8'], [0.44, '110,235,205,0.72'], [0.5, '255,255,255,0.95'], [0.56, '140,240,220,0.45'], [0.76, '90,200,210,0.18'], [1, '90,200,210,0']].forEach(function (s) { g.addColorStop(s[0], 'rgba(' + s[1] + ')'); });
    x.fillStyle = g; x.fillRect(0, 0, N, N);
    x.strokeStyle = 'rgba(255,255,255,0.45)'; x.lineWidth = 3; x.setLineDash([26, 17]);      // a second, broken line of breakers
    x.beginPath(); x.arc(N / 2, N / 2, N * 0.325, 0, 6.2832); x.stroke();
    return (shoreTex = X.tex(x.canvas));
  }

  // Foam for a boat, seen from above with the bow at the top: a soft white line hugging the hull,
  // a bow wave peeling off either side, and the wake spreading out astern.
  function washTexture() {
    if (washTex) return washTex;
    const x = X.canvas(128, 256).getContext('2d');
    x.lineCap = 'round';
    const fade = function (y0, y1, a) { const g = x.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, 'rgba(255,255,255,' + a + ')'); g.addColorStop(1, 'rgba(255,255,255,0)'); return g; };
    x.fillStyle = fade(150, 250, 0.5); x.beginPath(); x.moveTo(42, 150); x.lineTo(86, 150); x.lineTo(96, 250); x.lineTo(32, 250); x.fill();
    x.strokeStyle = fade(140, 256, 0.75); x.lineWidth = 6; x.beginPath(); x.moveTo(38, 146); x.lineTo(8, 254); x.moveTo(90, 146); x.lineTo(120, 254); x.stroke();
    x.strokeStyle = fade(30, 120, 0.6); x.lineWidth = 3;
    x.beginPath(); x.moveTo(62, 30); x.quadraticCurveTo(34, 52, 22, 112); x.moveTo(66, 30); x.quadraticCurveTo(94, 52, 106, 112); x.stroke();
    x.shadowColor = '#fff'; x.shadowBlur = 12; x.strokeStyle = 'rgba(255,255,255,0.9)'; x.lineWidth = 4;
    for (let i = 0; i < 2; i++) { x.beginPath(); x.moveTo(64, 36); x.bezierCurveTo(86, 58, 92, 80, 92, 102); x.lineTo(89, 156); x.lineTo(39, 156); x.lineTo(36, 102); x.bezierCurveTo(36, 80, 42, 58, 64, 36); x.stroke(); }
    return (washTex = X.tex(x.canvas));
  }

  let lib = null;
  function library() {
    if (lib) return lib;
    const ico = new THREE.IcosahedronGeometry(1, LITE ? 0 : 1), box = function (w, h, d, x, y, z, col, r) { return { g: X.rbox(w, h, d, r || 0), x: x, y: y, z: z, col: col }; };
    // a red gate standing in the sea
    const cyl = function (r0, r1, h, x, y, z, col, rz) { return { g: new THREE.CylinderGeometry(r0, r1, h, LITE ? 8 : 14), x: x, y: y, z: z, rz: rz || 0, col: col }; };
    const RED = 0xd8351f, INK = 0x24222b;
    const torii = [
      cyl(0.5, 0.62, 13, -4.4, 3.2, 0, RED, -0.035), cyl(0.5, 0.62, 13, 4.4, 3.2, 0, RED, 0.035), cyl(0.7, 0.74, 2.2, -4.62, -1.4, 0, INK, -0.035), cyl(0.7, 0.74, 2.2, 4.62, -1.4, 0, INK, 0.035),
      box(11.6, 0.8, 0.7, 0, 7.0, 0, RED, 0.08), box(0.9, 1.7, 0.6, 0, 8.2, 0, 0xe8c04a, 0.06)
    ];
    for (let i = -6; i <= 6; i++) { const t = i / 6, y = 9.6 + t * t * 0.7; torii.push({ g: X.rbox(1.24, 0.75, 1.0, 0.05), x: i * 1.13, y: y, rz: t * 0.13, col: RED }, { g: X.rbox(1.26, 0.36, 1.5, 0.05), x: i * 1.15, y: y + 0.54, rz: t * 0.13, col: INK }); }
    // a village house, and its windows
    const house = [box(2.4, 1.5, 1.9, 0, 0.75, 0, 0xf1ead8, 0.05), { g: new THREE.CylinderGeometry(0, 1.95, 1.1, 4, 1).rotateY(Math.PI / 4), y: 2.0, sx: 1.1, sz: 0.92, col: 0xffffff }, box(0.3, 0.9, 0.3, 0.7, 2.3, 0.2, 0x8a8f98)];
    const panes = [box(0.36, 0.42, 0.05, -0.6, 0.85, 0.97), box(0.36, 0.42, 0.05, 0.6, 0.85, 0.97), box(0.36, 0.42, 0.05, -0.6, 0.85, -0.97), box(0.36, 0.42, 0.05, 0.6, 0.85, -0.97), box(0.05, 0.42, 0.36, 1.22, 0.85, 0), box(0.05, 0.42, 0.36, -1.22, 0.85, 0)];
    // a lighthouse, striped like a stick of rock
    const lh = []; for (let i = 0; i < 6; i++) lh.push(cyl(1.0 - i * 0.075, 1.075 - i * 0.075, 1.6, 0, 0.8 + i * 1.6, 0, i % 2 ? RED : 0xf4f1e8));
    lh.push(cyl(1.0, 0.8, 0.3, 0, 9.75, 0, INK), cyl(0.0, 0.85, 0.9, 0, 11.75, 0, RED));
    lib = {
      tree: X.merge([{ g: ico, sy: 0.82, y: 0.55, col: 0xffffff }, { g: ico, x: 0.5, y: 0.1, z: 0.25, s: 0.62, col: 0xb8c0b0 }, { g: ico, x: -0.42, y: 0.15, z: -0.34, s: 0.66, col: 0xc8d0c0 }]),
      treeMat: X.mat(0xffffff, { rough: 0.95, vc: true, flat: true }),
      torii: X.merge(torii), toriiMat: X.mat(0xffffff, { rough: 0.45, vc: true }),
      house: X.merge(house), houseMat: X.mat(0xffffff, { rough: 0.8, vc: true, flat: true }), panes: X.merge(panes), paneMat: X.glow(1, 1, 1),
      light: X.merge(lh), lightMat: X.mat(0xffffff, { rough: 0.5, vc: true }), lampGeo: new THREE.CylinderGeometry(0.55, 0.55, 1.2, 12), lampMat: X.glow(9, 7, 3.5),
      trunk: new THREE.CylinderGeometry(0.09, 0.19, 1, 6).translate(0, 0.5, 0), trunkMat: X.mat(0x7a5a36, { rough: 0.95 }),
      frond: new THREE.ConeGeometry(0.36, 1, 4).scale(1, 1, 0.2).rotateZ(-Math.PI / 2).translate(0.5, 0, 0), frondMat: X.mat(0x3f9b46, { rough: 0.7, flat: true }),
      landMat: X.mat(0xffffff, { rough: 0.95, vc: true, flat: true }), iceMat: X.mat(0xffffff, { rough: 0.22, vc: true, flat: true, glow: 0x16364f, glowK: 1 }),
      lavaMat: X.mat(0xffffff, { rough: 0.9, vc: true, flat: true, key: 'volcano', extra: function (sh) {
        sh.uniforms.tNoise = U.tNoise; sh.uniforms.uTime = U.uTime;
        sh.fragmentShader = sh.fragmentShader.replace('void main() {', 'uniform float uTime;\n' + X.NOISE + '\nvoid main() {')
          .replace('#include <emissivemap_fragment>', [
            '#include <emissivemap_fragment>',
            'vec2 lp = vFogW.xz * 0.16; float hh = vFogW.y + 9.0;',
            'float vein = pow(1.0 - abs(2.0 * vn(lp + vn(lp * 2.3) * 0.8) - 1.0), 14.0);',
            'totalEmissiveRadiance += vec3(5.0, 0.8, 0.06) * vein * smoothstep(0.4, 3.0, hh) * (0.6 + 0.4 * sin(uTime * 1.3 + hh * 0.7));'
          ].join('\n'));
      } }),
      floe: new THREE.CylinderGeometry(1, 1.12, 0.6, 7), floeMat: X.mat(0xe9f5ff, { rough: 0.4, flat: true, glow: 0x14304a })
    };
    return lib;
  }

  S.build = function (L, th, g, z0, len) {
    theme = th; group = g;
    const B = library(), rng = BB.mulberry32(L.level * 31 + 7), own = function (geo, mat) { const m = new THREE.Mesh(geo, mat); m.userData.own = true; return m; };
    const isles = S.isles = new THREE.Group();
    group.add(isles);
    const inst = function (geo, mat, n, cast) { const m = new THREE.InstancedMesh(geo, mat, Math.max(1, n)); m.count = n; m.frustumCulled = false; m.castShadow = m.receiveShadow = !!cast; isles.add(m); return m; };
    const put = function (m, i, x, y, z, ry, sx, sy, sz, rx, rz) { dummy.position.set(x, y, z); dummy.rotation.set(rx || 0, ry || 0, rz || 0); dummy.scale.set(sx, sy, sz); dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix); };
    const c = new THREE.Color(), night = th.lamp[0] > 0, dim = th.stars > 0.5 ? 0.16 : (th.bolts ? 0.5 : (th.sunEl < 8 ? 0.7 : 1));
    const haze = scene.fog.color;

    const shoreMat = foamMat(shoreTexture(), th.lava), shoreGeo = new THREE.PlaneGeometry(2, 2, 14, 14).rotateX(-Math.PI / 2);
    const shore = function (x, z, r) { const m = own(shoreGeo.clone(), shoreMat); m.position.set(x, Sea.Y, z); m.scale.set(r, 1, r); m.renderOrder = 2; isles.add(m); };
    if (th.lava) shoreMat.uniforms.uCol.value.setRGB(3.2, 0.55, 0.03); else shoreMat.uniforms.uCol.value.setRGB(1, 1, 1).lerp(haze, 0.3).multiplyScalar(dim);

    // two rows of islands, a near one along the shipping lanes and a far one fading into the haze
    const spots = [], n = LITE ? 12 : 12 + Math.floor(len / 45);
    for (let i = 0; i < n; i++) {
      const sx = i % 2 ? 1 : -1, r = 9 + rng() * 19, close = rng() < 0.55;
      spots.push({ sx: sx, r: r, x: sx * (CLEAR + r * 1.25 + (close ? rng() * 14 : 40 + rng() * 110)), z: z0 - 30 - (i + rng() * 0.7) * (len + 160) / n, seed: rng() * 90, rng: BB.mulberry32(Math.floor(rng() * 1e9)) });
    }

    const trees = [], palms = [], homes = [];
    if (th.isle === 'ice') {
      spots.forEach(function (p) {
        const r = p.rng, bergs = 1 + Math.floor(r() * 3);
        for (let k = 0; k < bergs; k++) {
          const br = p.r * (0.4 + r() * 0.5), tall = 0.7 + r() * 1.1, sd = p.seed + k * 7;
          const m = land(br, sd, function (t, x, z) {
            const slab = Math.min(1, (1 - t) * 5), step = Math.floor(n2(x / br * 2.2 + sd, z / br * 2.2) * 4) / 4;      // broken, terraced faces
            return br * tall * slab * (0.35 + 0.65 * step) * (0.75 + 0.5 * n2(x * 0.3 + sd, z * 0.3));
          }, function (col, h, up2) { col.setRGB(0.24, 0.55, 0.72).lerp(c.setRGB(0.86, 0.93, 1), BB.clamp(up2 * 1.3 - 0.1, 0, 1)); });
          const x = p.x + p.sx * r() * p.r * 0.9, z = p.z + (r() - 0.5) * p.r * 2.4, mesh = own(m.g, B.iceMat);
          mesh.position.set(x, Sea.Y - 0.3, z); isles.add(mesh);
          shore(x, z, br * 2.1);
        }
      });
      const nf = Math.floor(len / 6), floes = inst(B.floe, B.floeMat, nf, true);        // pack ice drifting right beside the bridge, where you actually look
      for (let i = 0; i < nf; i++) { const fr = 0.9 + rng() * rng() * 4.4; put(floes, i, (rng() < 0.5 ? -1 : 1) * (10.5 + rng() * 38), Sea.Y + 0.12, z0 - rng() * len, rng() * 6, fr, 1, fr * (0.7 + rng() * 0.5), (rng() - 0.5) * 0.06, (rng() - 0.5) * 0.06); }
    } else if (th.isle === 'volcano') {
      spots.forEach(function (p) {
        const r = p.r * 1.15, tall = 0.75 + p.rng() * 0.6;
        const m = land(r, p.seed, function (t, x, z) {
          const rough = n2(x * 0.28 + p.seed, z * 0.28) * 2.2 + n2(x * 0.7, z * 0.7 + p.seed);
          const cone = Math.pow(1 - t, 1.55) * r * tall;
          return Math.max(0.2, (t < 0.13 ? cone * 0.86 : cone) + rough * (1 - t) * 1.1 + 0.4);
        }, function (col, h, up2) { col.setRGB(0.05, 0.034, 0.038).multiplyScalar(0.7 + 0.8 * up2); });
        const mesh = own(m.g, B.lavaMat);
        mesh.position.set(p.x, Sea.Y - 0.2, p.z); isles.add(mesh);
        const lake = own(new THREE.CircleGeometry(r * 0.15, 12).rotateX(-Math.PI / 2), X.glow(9, 1.9, 0.18));
        lake.position.set(p.x, Sea.Y + r * tall * 0.78, p.z); isles.add(lake);
        shore(p.x, p.z, r * 2.05);
      });
      // black spires leaning out of the lava, close to the bridge
      const ns = Math.floor(len / 26), spire = inst(new THREE.ConeGeometry(1, 1, 5).translate(0, 0.5, 0), X.mat(0x1d1518, { rough: 0.8, flat: true }), ns, true);
      for (let i = 0; i < ns; i++) put(spire, i, (rng() < 0.5 ? -1 : 1) * (13 + rng() * 26), Sea.Y - 1, z0 - rng() * len, rng() * 6, 0.8 + rng() * 2.2, 4 + rng() * 11, 0.8 + rng() * 2.2, (rng() - 0.5) * 0.5, (rng() - 0.5) * 0.5);
    } else {
      spots.forEach(function (p, i) {
        const r = p.r, tall = 0.35 + p.rng() * 0.75, lobes = p.seed;
        const m = land(r, p.seed, function (t, x, z) {
          const beach = Math.min(1, (1 - t) * 4) * 0.9;
          const hill = Math.pow(BB.clamp((0.82 - t) / 0.82, 0, 1), 1.15) * r * tall * (0.45 + 1.0 * n2(x / r * 2.1 + lobes, z / r * 2.1 + lobes));
          return beach + hill + (hill > 0.5 ? n2(x * 0.6 + lobes, z * 0.6) * 1.1 : 0);
        }, function (col, h, up2, x, z) {
          const patch = n2(x * 0.35 + 9, z * 0.35 + lobes);
          if (h < 1.25) col.setRGB(0.76, 0.61, 0.36);
          else if (up2 < 0.66) col.setRGB(0.27, 0.23, 0.2).multiplyScalar(0.7 + patch * 0.7);
          else col.setRGB(0.12, 0.27, 0.07).lerp(c.setRGB(0.3, 0.4, 0.1), patch);
        });
        const mesh = own(m.g, B.landMat);
        mesh.position.set(p.x, Sea.Y - 0.25, p.z); isles.add(mesh);
        shore(p.x, p.z, r * 1.95);
        const around = function (count, lo, hi, fn) {
          for (let k = 0; k < count; k++) { const a = p.rng() * 6.283, d = r * (lo + p.rng() * (hi - lo)), x = Math.cos(a) * d, z = Math.sin(a) * d; fn(p.x + x, Sea.Y - 0.25 + m.height(x, z), p.z + z, m.height(x, z)); }
        };
        const near = Math.abs(p.x) < 110;
        around(near ? Math.floor(r * 2.6) : 8, 0.05, 0.66, function (x, y, z, h) { if (h > 1.6) trees.push([x, y - 0.3, z, 0.7 + p.rng() * 1.5, p.rng()]); });
        around(near ? 5 : 2, 0.7, 0.86, function (x, y, z, h) { if (h > 0.2 && h < 2.6) palms.push({ x: x, y: y, z: z, h: 3.6 + p.rng() * 2.8, yaw: p.rng() * 6.283, lean: 0.12 + p.rng() * 0.3 }); });
        if (near && i % 3 !== 2) around(5 + Math.floor(p.rng() * 6), 0.5, 0.78, function (x, y, z, h) { if (h > 0.5 && h < r * 0.4) homes.push([x, y - 0.2, z, Math.floor(p.rng() * 4) * 1.57 + p.rng() * 0.3, 0.85 + p.rng() * 0.6, p.rng()]); });
      });
      const tm = inst(B.tree, B.treeMat, trees.length);
      trees.forEach(function (t, i) { put(tm, i, t[0], t[1], t[2], t[4] * 6.28, t[3], t[3] * (0.85 + t[4] * 0.5), t[3]); tm.setColorAt(i, c.setRGB(0.07, 0.22, 0.05).lerp(dir2(0.2, 0.36, 0.07), t[4])); });
      const FR = 6, trunks = inst(B.trunk, B.trunkMat, palms.length), fronds = inst(B.frond, B.frondMat, palms.length * FR);
      palms.forEach(function (p, i) {
        put(trunks, i, p.x, p.y, p.z, p.yaw, 1, p.h, 1, 0, p.lean);
        const tx = p.x - p.h * Math.sin(p.lean) * Math.cos(p.yaw), ty = p.y + p.h * Math.cos(p.lean), tz = p.z + p.h * Math.sin(p.lean) * Math.sin(p.yaw);   // the crown sits where the leaning trunk ends
        for (let f = 0; f < FR; f++) { const fl = p.h * (0.42 + ((f * 7 + i * 3) % 5) * 0.03); put(fronds, i * FR + f, tx, ty, tz, p.yaw + f * 6.283 / FR, fl, fl * 0.5, fl * 0.5, 0, -0.38 - (f % 2) * 0.22); }
      });
      const roofs = [[0.62, 0.1, 0.05], [0.07, 0.2, 0.42], [0.55, 0.28, 0.08], [0.1, 0.3, 0.26]];
      const hm = inst(B.house, B.houseMat, homes.length), pm = inst(B.panes, B.paneMat, homes.length);
      homes.forEach(function (h, i) { put(hm, i, h[0], h[1], h[2], h[3], h[4], h[4], h[4]); const q = roofs[Math.floor(h[5] * 4)]; hm.setColorAt(i, c.setRGB(q[0], q[1], q[2]).lerp(dir2(1, 1, 1), 0.35)); put(pm, i, h[0], h[1], h[2], h[3], h[4], h[4], h[4]); });
      if (night) B.paneMat.color.setRGB(5, 3.1, 1.1); else B.paneMat.color.setRGB(0.05, 0.08, 0.12);

      // the red gates, out in the water
      const nt = Math.max(1, Math.round(len / 170)), tor = inst(B.torii, B.toriiMat, nt, true);
      for (let i = 0; i < nt; i++) put(tor, i, (i % 2 ? -1 : 1) * (23 + rng() * 3), Sea.Y, -26 - i * 170 - rng() * 40, (rng() - 0.5) * 0.5, 1, 1, 1);
    }

    // one lighthouse per level, on the first island on the left; its beam sweeps the sea after dark
    beam = null;
    const home = spots[2];
    if (home && th.isle !== 'volcano') {
      const lx = -(CLEAR - 3), lz = home.z, rock = own(land(4.6, 3.3, function (t) { return 2.2 * Math.min(1, (1 - t) * 3) + 0.2; }, function (col, h, u2) { col.setRGB(0.2, 0.19, 0.18).multiplyScalar(0.6 + u2 * 0.7); }).g, B.landMat);
      rock.position.set(lx, Sea.Y - 0.2, lz); isles.add(rock); shore(lx, lz, 9);
      const lt = new THREE.Mesh(B.light, B.lightMat), lp = new THREE.Mesh(B.lampGeo, B.lampMat);
      lt.position.set(lx, Sea.Y + 1.7, lz); lp.position.set(lx, Sea.Y + 12.3, lz);
      isles.add(lt, lp);
      if (night) {
        const cone = new THREE.CylinderGeometry(0.4, 7, 70, 20, 1, true).translate(0, -35, 0).rotateZ(Math.PI / 2);
        beam = own(cone, new THREE.ShaderMaterial({
          uniforms: { uCol: { value: new THREE.Color(1.5, 1.15, 0.6) } },
          vertexShader: 'varying float vL; varying vec3 vN; varying vec3 vV; void main() { vL = position.x / 70.0; vec4 v = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-v.xyz); gl_Position = projectionMatrix * v; }',
          fragmentShader: 'uniform vec3 uCol; varying float vL; varying vec3 vN; varying vec3 vV; void main() { float e = abs(dot(normalize(vN), normalize(vV))); gl_FragColor = vec4(uCol * pow(max(1.0 - vL, 0.0), 1.6) * e * e * 0.55, 1.0);\n' + X.OUT + '\n}',
          transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false
        }));
        beam.position.copy(lp.position); beam.renderOrder = 6;
        isles.add(beam);
      }
    }

    // ships and boats
    boats.length = 0;
    if (th.boats) {
      const brng = BB.mulberry32(L.level * 53 + 19), nb = 3 + Math.floor(len / 130), washMat = foamMat(washTexture(), false);
      washMat.uniforms.uCol.value.setRGB(1, 1, 1).lerp(haze, 0.25).multiplyScalar(dim);
      for (let i = 0; i < nb; i++) {
        const big = brng() < 0.38, sx = brng() < 0.5 ? -1 : 1, b = big ? makeShip(brng, night) : makeSailboat(brng, night), g2 = b.g;
        // dinghies keep to the inner lane and ships to the outer one, both inside CLEAR
        g2.position.set(sx * (big ? 34 + brng() * 5 : 12.5 + brng() * 6), Sea.Y, z0 - 60 - (i + brng() * 0.8) * (len - 80) / nb);
        const fwd = brng() < 0.5 ? 1 : -1;       // some sail with you, some against
        g2.rotation.y = fwd > 0 ? 0 : Math.PI;
        g2.traverse(function (o) { if (o.isMesh) { o.castShadow = o.receiveShadow = true; o.userData.own = true; } });
        isles.add(g2);
        const wash = own(washGeo(b.len, b.beam), washMat);
        wash.rotation.y = g2.rotation.y; wash.position.set(g2.position.x, Sea.Y, g2.position.z); wash.renderOrder = 3;
        isles.add(wash);
        boats.push({ g: g2, wash: wash, ph: brng() * 6.283, v: fwd * (big ? 1.6 : 0.9 + brng() * 0.8), big: big });
      }
    }

    // horizon, gulls and weather take on the biome's colours
    const cu = city.material.uniforms;
    cu.uHaze.value.set(th.hor); cu.uCity.value.set(th.city); cu.uSnow.value.set(th.cloud.lit); cu.uLit.value = th.cityLit * 1.7;
    birds.visible = !!th.birds;
    if (th.birds) birds.material.color.set(th.birds);
    const P = th.precip ? PRECIP[th.precip] : null, w = S.weather, u = w.material.uniforms;
    w.visible = !!P;
    if (P) {
      w.geometry.instanceCount = Math.min(P.n, LITE ? 700 : 3000);
      u.uVel.value.fromArray(P.vel); u.uShape.value.set(P.len, P.wid, P.sway, 0); u.uCol.value.set(P.col[0], P.col[1], P.col[2], P.op); u.uRound.value = P.round;
      w.material.blending = th.precip === 'ember' ? THREE.AdditiveBlending : THREE.NormalBlending;
    }
    bolt = 0; boltMesh.visible = boltGlow.visible = false;
    dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1);
  };
  const cc = new THREE.Color();
  function dir2(r, g, b) { return cc.setRGB(r, g, b); }

  // ---------- ships ----------

  // In the wash picture the hull is 56 wide by 120 long, centred a little above the middle: the
  // plane is sized and shifted so the drawn hull lines up with a real one of this length and beam.
  function washGeo(len, beam) {
    const lp = len * 256 / 120;
    return new THREE.PlaneGeometry(beam * 128 / 56 * 1.06, lp, 4, 16).rotateX(-Math.PI / 2).translate(0, 0, lp * 0.125);
  }

  // Corrugated steel for shipping containers: pale, so the container's own colour shows through.
  let ribTex = null;
  function ribTexture() {
    if (ribTex) return ribTex;
    const x = X.canvas(64, 64).getContext('2d');
    x.fillStyle = '#f4f4f4'; x.fillRect(0, 0, 64, 64);
    for (let i = 0; i < 64; i += 8) { x.fillStyle = 'rgba(0,0,0,0.2)'; x.fillRect(i, 0, 3, 64); x.fillStyle = 'rgba(255,255,255,0.5)'; x.fillRect(i + 3, 0, 1, 64); }
    x.fillStyle = 'rgba(0,0,0,0.34)'; x.fillRect(0, 0, 64, 3); x.fillRect(0, 61, 64, 3); x.fillRect(0, 0, 2, 64); x.fillRect(62, 0, 2, 64);
    return (ribTex = X.tex(x.canvas, { aniso: 4 }));
  }

  // A hull, lofted between three outlines: one below the waterline, one at the top of the boot
  // stripe, one at the deck edge. The bow points down -z. The sides flare out as they rise and
  // the stem is raked, so it leans forward over the water like a real one.
  function hullGeo(len, beam, free, bowLen, hullCol, bootCol, deckCol) {
    const ST = 14, pos = [], col = [], c = new THREE.Color(), ys = [-0.9, 0.42, free], flare = [0.72, 0.86, 1];
    const P = function (i, j, side) {
      const t = i / ST, b = Math.min(1, t * len / bowLen), entry = Math.pow(Math.sin(b * Math.PI / 2), 0.8), stern = t > 0.88 ? 1 - (t - 0.88) / 0.12 * 0.2 : 1;
      const rake = (free - ys[j]) / (free + 0.9) * bowLen * 0.24 * (1 - b) * (1 - b);
      return [side * beam / 2 * entry * stern * flare[j], ys[j], -len / 2 + t * len + rake];
    };
    const tri = function (a, b, d, hex) { pos.push(a[0], a[1], a[2], b[0], b[1], b[2], d[0], d[1], d[2]); c.setHex(hex); for (let k = 0; k < 3; k++) col.push(c.r, c.g, c.b); };
    const quad = function (a, b, d, e, hex) { tri(a, b, d, hex); tri(a, d, e, hex); };
    for (let i = 0; i < ST; i++) {
      for (let j = 0; j < 2; j++) {
        const hex = j ? hullCol : bootCol;
        quad(P(i, j, 1), P(i, j + 1, 1), P(i + 1, j + 1, 1), P(i + 1, j, 1), hex);          // starboard
        quad(P(i, j, -1), P(i + 1, j, -1), P(i + 1, j + 1, -1), P(i, j + 1, -1), hex);      // port
      }
      quad(P(i, 2, -1), P(i + 1, 2, -1), P(i + 1, 2, 1), P(i, 2, 1), deckCol);              // deck
    }
    for (let j = 0; j < 2; j++) quad(P(ST, j, -1), P(ST, j, 1), P(ST, j + 1, 1), P(ST, j + 1, -1), j ? hullCol : bootCol);   // transom
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.computeVertexNormals();
    return geo;
  }

  function makeSailboat(rng, lit) {
    const g = new THREE.Group(), LEN = 5.8, BEAM = 2.0, FREE = 0.8, hullCol = [0xf4f4f0, 0x2d5d9c, 0xc8442e, 0x2a8a7a][Math.floor(rng() * 4)];
    g.add(new THREE.Mesh(hullGeo(LEN, BEAM, FREE, 2.6, hullCol, 0x27323e, 0xc9a26b), X.mat(0xffffff, { vc: true, flat: true, rough: 0.35 })));
    g.add(new THREE.Mesh(X.boxes([
      [0.95, 0.42, 1.6, 0, FREE + 0.21, 0.55, 0xf4f1e6, 0, 0.06], [1.02, 0.07, 1.7, 0, FREE + 0.45, 0.55, 0x7a5a3a],      // cabin and its roof
      [0.12, 6.7, 0.12, 0, FREE + 3.35, -0.55, 0x4a3a2a], [0.09, 0.09, 2.8, 0, FREE + 1.0, 0.85, 0x4a3a2a],               // mast and boom
      [0.3, 0.1, 0.5, 0, FREE + 0.05, 2.5, 0x3a3f48]
    ]), X.mat(0xffffff, { vc: true })));
    if (lit) g.add(new THREE.Mesh(X.boxes([[0.14, 0.14, 0.14, 0, FREE + 6.8, -0.55, 0xffffff], [0.98, 0.16, 0.5, 0, FREE + 0.26, 0.55, 0xffffff]]), X.glow(7, 4.4, 1.6)));
    // sails bellied out by the wind
    const sail = function (a, b, d, bulge) {
      const N = 6, pos = [], idx = [], id = [];
      for (let i = 0; i <= N; i++) { id.push([]); for (let j = 0; j <= N - i; j++) { const u = i / N, v = j / N, w = 1 - u - v; id[i].push(pos.length / 3); pos.push(a[0] * w + b[0] * u + d[0] * v + bulge * Math.sin(Math.min(1, 27 * u * v * w + (u * v + v * w) * 1.2) * 1.57), a[1] * w + b[1] * u + d[1] * v, a[2] * w + b[2] * u + d[2] * v); } }
      for (let i = 0; i < N; i++) for (let j = 0; j < N - i; j++) { idx.push(id[i][j], id[i + 1][j], id[i][j + 1]); if (j < N - i - 1) idx.push(id[i + 1][j], id[i + 1][j + 1], id[i][j + 1]); }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
      return geo;
    };
    const mat = X.mat([0xfbf7ea, 0xfbf7ea, 0xffb43c, 0xf0503c][Math.floor(rng() * 4)], { rough: 0.9, side: THREE.DoubleSide, glow: lit ? 0x15130f : 0x3a3834 });
    g.add(new THREE.Mesh(sail([0.06, FREE + 1.1, -0.45], [0.06, FREE + 6.6, -0.5], [0.3, FREE + 1.1, 2.2], 0.5), mat));
    g.add(new THREE.Mesh(sail([-0.06, FREE + 0.35, -0.7], [-0.06, FREE + 5.7, -0.6], [-0.2, FREE + 0.35, -2.6], 0.36), mat));
    return { g: g, len: LEN, beam: BEAM };
  }

  // A container ship. lit = it is dark enough for the windows to be lit.
  function makeShip(rng, lit) {
    const g = new THREE.Group(), LEN = 28, BEAM = 5.8, FREE = 2.3, zs = LEN / 2, navy = rng() < 0.5;
    const hullCol = navy ? 0x24364f : 0x8a2a22, WHITE = 0xf0f0ea, GREY = 0xaeb6bf, DARK = 0x23262e;
    g.add(new THREE.Mesh(hullGeo(LEN, BEAM, FREE, 7.5, hullCol, navy ? 0x8a2f24 : 0x2a2d35, 0x4a525c), X.mat(0xffffff, { vc: true, flat: true, rough: 0.42 })));
    const cols = [0xc8442e, 0x2d7fb8, 0xe0a02a, 0x3a9a5c, 0xd9d9d2, 0x8a4fb0, 0x1f8f8a, 0xd86a2c], CW = 1.6, CH = 1.35, CL = 3.0, cargo = [];
    for (let bay = 0; bay < 5; bay++) for (let c = -1; c <= 1; c++) { const tiers = 1 + Math.floor(rng() * 3); for (let t = 0; t < tiers; t++) cargo.push([CW, CH, CL, c * (CW + 0.1), FREE + 0.06 + CH / 2 + t * (CH + 0.04), -zs + 8.3 + bay * (CL + 0.22), cols[Math.floor(rng() * cols.length)]]); }
    g.add(new THREE.Mesh(X.boxes(cargo), X.mat(0xffffff, { vc: true, map: ribTexture(), rough: 0.5 })));
    const hz = zs - 2.9, stripe = cols[Math.floor(rng() * 4)];
    g.add(new THREE.Mesh(X.boxes([
      [4.8, 2.2, 3.6, 0, FREE + 1.1, hz, WHITE, 0, 0.08], [4.3, 1.5, 3.0, 0, FREE + 2.95, hz, WHITE, 0, 0.08], [5.9, 1.15, 2.2, 0, FREE + 4.28, hz - 0.3, WHITE, 0, 0.08],
      [5.4, 0.14, 2.5, 0, FREE + 4.93, hz - 0.3, GREY], [0.14, 2.3, 0.14, 0, FREE + 6.1, hz - 0.3, GREY], [1.7, 0.1, 0.1, 0, FREE + 6.7, hz - 0.3, GREY], [1.0, 0.14, 0.24, 0, FREE + 5.25, hz - 0.95, GREY],
      [1.3, 2.4, 1.6, 0, FREE + 4.9, hz + 1.25, DARK, 0, 0.1], [1.36, 0.5, 1.66, 0, FREE + 5.5, hz + 1.25, stripe, 0, 0.08],       // funnel, with the line's colours on a band
      [0.7, 0.55, 1.9, -2.75, FREE + 1.7, hz + 0.2, 0xff7a1a, 0, 0.12], [0.7, 0.55, 1.9, 2.75, FREE + 1.7, hz + 0.2, 0xff7a1a, 0, 0.12],     // lifeboats
      [3.2, 0.75, 3.4, 0, FREE + 0.37, -zs + 3.8, GREY], [0.9, 0.5, 0.9, 0, FREE + 1.0, -zs + 4.7, DARK], [0.12, 2.8, 0.12, 0, FREE + 2.1, -zs + 3.0, GREY]
    ]), X.mat(0xffffff, { vc: true, rough: 0.5 })));
    const glass = lit ? X.glow(4.4, 3.1, 1.3) : X.mat(0x1c2a3a, { rough: 0.08 });
    g.add(new THREE.Mesh(X.boxes([
      [5.5, 0.42, 0.06, 0, FREE + 4.42, hz - 1.41], [0.06, 0.42, 1.7, -2.96, FREE + 4.42, hz - 0.3], [0.06, 0.42, 1.7, 2.96, FREE + 4.42, hz - 0.3],
      [3.6, 0.26, 0.06, 0, FREE + 3.05, hz - 1.51], [3.6, 0.26, 0.06, 0, FREE + 3.05, hz + 1.51], [4.1, 0.26, 0.06, 0, FREE + 1.5, hz - 1.81], [4.1, 0.26, 0.06, 0, FREE + 1.5, hz + 1.81]
    ]), glass));
    return { g: g, len: LEN, beam: BEAM };
  }

  // ---------- per-frame ----------

  S.update = function (dt, camX, fz, vz) {
    clock += dt;
    const cam = BB.World.camera;
    city.position.x = cam.position.x; city.position.z = cam.position.z;
    S.weather.material.uniforms.uAt.value.copy(cam.position);
    if (birds.visible) updateBirds(fz, vz);
    if (beam) {                                   // it sweeps the open sea and is screened off towards the bridge
      beam.rotation.y = clock * 0.55;
      const k = BB.clamp(0.25 - Math.cos(beam.rotation.y) * 1.1, 0, 1);
      beam.material.uniforms.uCol.value.setRGB(1.5 * k, 1.15 * k, 0.6 * k);
    }
    for (let i = 0; i < boats.length; i++) {      // ride the same swell the sea shader draws, and keep sailing
      const b = boats[i], g = b.g, x = g.position.x;
      g.position.z -= b.v * dt;
      b.wash.position.z = g.position.z;
      const z = g.position.z, y = Sea.height(x, z), half = b.big ? 9 : 2;
      g.position.y = b.big ? BB.lerp(Sea.Y, y, 0.35) : y - 0.1;
      g.rotation.x = Math.atan2(Sea.height(x, z + half) - Sea.height(x, z - half), 2 * half) * (b.big ? 0.4 : 0.8);
      g.rotation.z = Math.sin(clock * 0.7 + b.ph) * (b.big ? 0.012 : 0.07);
    }
    if (theme && theme.bolts) { boltT -= dt; if (boltT <= 0) { boltT = 4 + Math.random() * 7; strike(camX, fz); } }
    if (bolt > 0) bolt = Math.max(0, bolt - dt * 3);
    boltMesh.visible = boltGlow.visible = bolt > 0.35 && Math.sin(clock * 90) > -0.5;   // it stutters like the real thing
  };
})(window.BB);
