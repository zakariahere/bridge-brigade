// Things that stand, roll or fly on the bridge: gates, barrels, coins, drones, rockets, saws, waves of
// water, tentacles. Each kind is a pile: one mesh, refilled every frame with however many are around.
(function (BB) {
  'use strict';
  if (!window.THREE) return;

  const X = BB.Gfx, U = X.U, F = BB.FX, C = BB.Crowd, LITE = X.lite, P = BB.Props = {};
  const V3 = THREE.Vector3, dummy = new THREE.Object3D(), tint = new THREE.Color(), INK = 0x1b1a2e;
  let scene;

  // ---------- piles ----------

  function Pile(geo, mat, cap, o) {
    o = o || {};
    const m = this.mesh = new THREE.InstancedMesh(geo, mat, cap);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false; m.castShadow = o.cast !== false; m.receiveShadow = o.receive !== false; m.count = 0; m.visible = false;
    if (o.order) m.renderOrder = o.order;
    for (let i = 0; i < cap; i++) m.setColorAt(i, tint.setRGB(1, 1, 1));
    m.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.cap = cap; this.n = 0;
    scene.add(m);
  }
  Pile.prototype.begin = function () { this.n = 0; };
  // where, how big, turned how far, and which colour (linear light, may go above 1)
  Pile.prototype.put = function (x, y, z, sx, sy, sz, rx, ry, rz, r, g, b) {
    if (this.n >= this.cap) return;
    dummy.position.set(x, y, z); dummy.scale.set(sx, sy, sz); dummy.rotation.set(rx || 0, ry || 0, rz || 0);
    dummy.updateMatrix();
    this.mesh.setMatrixAt(this.n, dummy.matrix);
    this.mesh.instanceColor.setXYZ(this.n, r === undefined ? 1 : r, g === undefined ? 1 : g, b === undefined ? 1 : b);
    this.n++;
  };
  // the same, pointing its nose (+z) along a direction
  Pile.prototype.aim = function (x, y, z, s, dx, dy, dz) {
    if (this.n >= this.cap) return;
    dummy.position.set(x, y, z); dummy.scale.setScalar(s); dummy.up.set(0, 1, 0); dummy.lookAt(x + dx, y + dy, z + dz);
    dummy.updateMatrix();
    this.mesh.setMatrixAt(this.n++, dummy.matrix);
  };
  Pile.prototype.end = function () {
    const m = this.mesh;
    m.count = this.n; m.visible = this.n > 0;
    if (this.n) { m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = true; }
  };

  const seg = function (n) { return LITE ? Math.max(5, Math.round(n * 0.6)) : n; };
  const cyl = function (a, b, h, n) { return new THREE.CylinderGeometry(a, b, h, seg(n || 12)); };

  // ---------- gates ----------
  // Built like the arch in front of a shrine: two posts and a double beam that curls up at the ends.

  function lacquer() {
    return X.mat(0xffffff, { rough: 0.26, vc: true, key: 'lacquer', extra: function (sh) {
      sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.22;');   // never lost in the dark
    } });
  }
  function postGeo(h) {
    return X.merge([
      { g: X.rbox(0.62, 0.44, 0.62, 0.06), y: 0.22, col: INK }, { g: cyl(0.27, 0.29, 0.14, 14), y: 0.5, col: 0x9aa0b4 },
      { g: cyl(0.18, 0.23, h - 0.4, 14), y: 0.4 + (h - 0.4) / 2 }, { g: cyl(0.26, 0.26, 0.1, 14), y: h - 0.02, col: INK }
    ]);
  }
  function beamGeo() {
    const bar = function (w, h, d, y, lift, col) {
      const g = new THREE.BoxGeometry(w, h, d, 20, 1, 1), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) { const t = Math.abs(p.getX(i)) * 2; p.setY(i, p.getY(i) + lift * Math.pow(t, 3)); }
      g.computeVertexNormals();
      return { g: g, y: y, col: col };
    };
    return X.merge([bar(1.16, 0.2, 0.66, 4.56, 0.42, INK), bar(1.12, 0.3, 0.5, 4.3, 0.36), bar(1.0, 0.26, 0.3, 3.62, 0)]);
  }

  // The curtain of light between the posts.
  function makePanes() {
    P.panes = new F.Batch(64, { aA: 4, aB: 4, aC: 4 }, F.shader({
      vs: [
        'attribute vec4 aA; attribute vec4 aB; attribute vec4 aC; varying vec4 vB; varying vec4 vC; varying vec2 vM;',
        'void main() {',
        '  vUv = position.xy; vB = aB; vC = aC; vM = vec2(position.x * aA.w * 0.5, (position.y * 0.5 + 0.5) * aB.x);',
        '  vec3 p = vec3(aA.x + vM.x, aA.y + vM.y, aA.z); ' + F.HAZE,
        '  vB.w = aB.w; vUv.x = aA.w;',
        '  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);',
        '}'
      ].join('\n'),
      // vB: height, how bright, just been hit, 0..1 bursting open (-1 = has arrows to say "shoot me")
      fs: [
        'varying vec4 vB; varying vec4 vC; varying vec2 vM;',
        'void main() {',
        '  float w = vUv.x, h = vB.x, solid = 0.42, open = max(vB.w, 0.0), hit = vB.z; vec3 col = vC.rgb;',
        '  float e = min(w * 0.5 - abs(vM.x), min(vM.y, h - vM.y));',
        '  float frame = smoothstep(0.1, 0.05, e), rim = smoothstep(0.7, 0.0, e);',
        '  float scan = 0.5 + 0.5 * sin(vM.y * 30.0 - uTime * 6.0), band = smoothstep(0.93, 1.0, sin(vM.y * 1.5 - uTime * 2.4 + vC.w));',
        '  float fog = vn(vec2(vM.x * 0.9 + vC.w, vM.y * 0.8 - uTime * 0.9)) * 0.6 + vn(vec2(vM.x * 2.3, vM.y * 2.0 - uTime * 1.7)) * 0.4;',
        '  float a = frame * 0.95 + rim * 0.22 + mix(0.5, 0.16, vM.y / h) * (0.55 + 0.75 * fog) * (0.86 + 0.14 * scan) + band * 0.16 + hit * 0.4;',
        '  if (vB.w < -0.5) { float q = fract(vM.y * 0.8 + abs(vM.x) * 0.55 - uTime * 1.5); a += smoothstep(0.42, 0.5, q) * smoothstep(0.86, 0.78, q) * smoothstep(1.5, 0.9, abs(vM.x)) * 0.34; }',
        '  a *= vB.y;',
        '  col *= 1.0 + frame * 1.6 + band * 0.5 + hit * 1.6 + open * 3.0;',
        '  if (open > 0.0) { float n = vn(vM * 2.6 + 3.0) * 0.7 + vn(vM * 7.0) * 0.3 - open * 1.15; if (n < 0.0) discard; col += vC.rgb * smoothstep(0.14, 0.0, n) * 5.0; a *= 1.0 - open * 0.5; }',
        '  a = min(a, 1.0);',
        F.END
      ].join('\n')
    }), 3);
  }
  // centre, bottom, depth, width, height, colour, brightness, hit, opening
  P.pane = function (x, y, z, w, h, r, g, b, k, hit, open) {
    const q = P.panes; if (q.n >= q.cap) return;
    const a = q.a, i = q.n++ * 12;
    a[i] = x; a[i + 1] = y; a[i + 2] = z; a[i + 3] = w; a[i + 4] = h; a[i + 5] = k; a[i + 6] = hit; a[i + 7] = open;
    a[i + 8] = r; a[i + 9] = g; a[i + 10] = b; a[i + 11] = Math.abs(x * 3 + z) % 20;
  };

  // ---------- barrels and the cage ----------

  function drumGeo() {
    const pts = [[0, 0], [0.84, 0], [0.93, 0.07], [0.93, 0.5], [1.0, 0.56], [1.0, 0.64], [0.93, 0.7], [0.93, 1.14], [1.0, 1.2], [1.0, 1.28], [0.93, 1.34], [0.93, 1.78], [0.86, 1.86], [0.78, 1.86], [0.76, 1.78], [0, 1.78]];
    const g = new THREE.LatheGeometry(pts.map(function (p) { return new THREE.Vector2(p[0], p[1]); }), LITE ? 14 : 26).toNonIndexed(), p = g.attributes.position;
    // crisp corners between the rings, smooth all the way round
    const n = new Float32Array(p.count * 3), a = new V3(), b = new V3(), c = new V3(), f = new V3();
    for (let i = 0; i < p.count; i += 3) {
      a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
      f.copy(b).sub(a).cross(c.clone().sub(a)).normalize();
      const flat = Math.hypot(f.x, f.z);
      [a, b, c].forEach(function (v, j) { const l = Math.hypot(v.x, v.z) || 1; n[(i + j) * 3] = v.x / l * flat; n[(i + j) * 3 + 1] = f.y; n[(i + j) * 3 + 2] = v.z / l * flat; });
    }
    g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
    return X.merge([{ g: g }, { g: new THREE.CircleGeometry(0.76, seg(20)).rotateX(-Math.PI / 2), y: 1.79, col: 0xc9ccd6 }, { g: cyl(0.13, 0.13, 0.08, 10), x: 0.4, y: 1.82, col: INK }]);
  }
  function cageGeo() {
    const l = [{ g: X.rbox(3.0, 0.4, 3.0, 0.08), y: 0.2, col: 0xffc81e }, { g: X.rbox(3.0, 0.3, 3.0, 0.08), y: 3.6, col: 0xffc81e }, { g: new THREE.TorusGeometry(0.3, 0.07, 6, 14), y: 3.98, col: 0x5a6479 }];
    for (let i = 0; i < 6; i++) { l.push({ g: new THREE.BoxGeometry(0.26, 0.41, 0.02), x: -1.25 + i * 0.5, y: 0.2, z: 1.5, rz: -0.5, col: INK }); }
    for (let i = 0; i < 6; i++) for (let k = 0; k < 4; k++) { const t = -1.36 + i * 0.544; if (i === 5) continue; const x = [t, 1.36, -t, -1.36][k], z = [1.36, -t, -1.36, t][k]; l.push({ g: cyl(0.065, 0.065, 3.1, 7), x: x, y: 1.95, z: z, col: 0xaeb8cc }); }
    return X.merge(l);
  }

  // ---------- gadgets ----------

  function droneGeo() {
    const D = 0x2b3142, T = 0x1fb5a8, l = [
      { g: X.rbox(0.62, 0.3, 0.98, 0.12), col: D }, { g: X.rbox(0.66, 0.1, 0.5, 0.04), y: 0.13, z: 0.1, col: T }, { g: new THREE.SphereGeometry(0.17, seg(12), seg(8)), y: 0.0, z: -0.46, col: 0x7ff0ff },
      { g: cyl(0.045, 0.045, 0.7, 8), y: -0.2, z: -0.4, rx: Math.PI / 2, col: 0x14151d }, { g: X.rbox(0.2, 0.16, 0.36, 0.04), y: -0.18, z: 0, col: 0x5a6479 }
    ];
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (s) {
      l.push({ g: X.rbox(0.86, 0.07, 0.1, 0.02), x: s[0] * 0.38, y: 0.07, z: s[1] * 0.36, ry: s[0] * s[1] * 0.75, col: D }, { g: new THREE.TorusGeometry(0.4, 0.035, 5, seg(18)), x: s[0] * 0.68, y: 0.13, z: s[1] * 0.64, rx: Math.PI / 2, col: T });
    });
    return X.merge(l);
  }
  function rocketGeo() {
    return X.merge([{ g: cyl(0.1, 0.1, 0.44, 10), rx: Math.PI / 2, col: 0xfff4da }, { g: new THREE.ConeGeometry(0.1, 0.22, seg(10)), z: 0.33, rx: Math.PI / 2, col: 0xe8352b }].concat([0, 1, 2].map(function (i) { const a = i * 2.094; return { g: X.rbox(0.03, 0.17, 0.16, 0), x: -Math.sin(a) * 0.15, y: Math.cos(a) * 0.15, z: -0.18, rz: a, col: 0xe8352b }; })));
  }
  function sawGeo() {
    const s = new THREE.Shape();
    for (let i = 0; i < 28; i++) { const a = i / 28 * 6.2832 + (i % 2 ? 0.1 : 0), r = i % 2 ? 0.74 : 1; if (i) s.lineTo(Math.cos(a) * r, Math.sin(a) * r); else s.moveTo(r, 0); }
    return X.merge([{ g: new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 1, curveSegments: 1 }).translate(0, 0, -0.025).rotateX(-Math.PI / 2), col: 0xdfe6f2 }, { g: cyl(0.34, 0.34, 0.2, 14), col: 0xe8352b }, { g: cyl(0.12, 0.12, 0.26, 10), col: INK }]);
  }
  function jetGeo() {
    const wing = new THREE.Shape(); wing.moveTo(0, 1.2); wing.lineTo(2.7, -0.9); wing.lineTo(2.7, -1.35); wing.lineTo(0, -1.1);
    const w = new THREE.ExtrudeGeometry(wing, { depth: 0.09, bevelEnabled: false }).rotateX(Math.PI / 2), t = w.clone().scale(0.42, 1, 0.42);
    return X.merge([{ g: cyl(0.3, 0.36, 3.6, 12), rx: Math.PI / 2, col: 0xdde3ec }, { g: new THREE.ConeGeometry(0.3, 1.1, seg(12)), z: 2.35, rx: Math.PI / 2, col: 0xe8352b }, { g: new THREE.SphereGeometry(0.26, 10, 8), y: 0.25, z: 0.9, sz: 2.2, col: 0x26405c },
      { g: w, col: 0xdde3ec }, { g: w, sx: -1, col: 0xdde3ec }, { g: t, z: -1.5, col: 0xe8352b }, { g: t, z: -1.5, sx: -1, col: 0xe8352b }, { g: X.rbox(0.09, 1.0, 0.8, 0), y: 0.7, z: -1.4, rx: -0.4, col: 0xe8352b }]);
  }
  function chuteGeo() {
    const l = [];
    for (let i = 0; i < 8; i++) l.push({ g: new THREE.SphereGeometry(1.0, 2, 5, i / 8 * 6.2832, 6.2832 / 8, 0, 1.35), y: 1.9, col: i % 2 ? 0xfff8e6 : 0xe8352b });
    for (let i = 0; i < 4; i++) { const a = i / 4 * 6.2832 + 0.4; l.push({ g: cyl(0.012, 0.012, 1.75, 4), x: Math.cos(a) * 0.48, y: 1.32, z: Math.sin(a) * 0.48, rz: -Math.cos(a) * 0.52, rx: Math.sin(a) * 0.52, col: 0xfff8e6 }); }
    return X.merge(l);
  }
  function crystalGeo() {
    const g = X.merge([{ g: new THREE.CylinderGeometry(0.42, 0.55, 0.68, 6, 1), y: 0.34 }, { g: new THREE.ConeGeometry(0.42, 0.42, 6), y: 0.89 }, { g: new THREE.ConeGeometry(0.24, 0.6, 6), x: 0.45, y: 0.26, rz: -0.5 }, { g: new THREE.ConeGeometry(0.2, 0.5, 6), x: -0.4, y: 0.22, z: 0.2, rz: 0.5 }]).toNonIndexed();
    g.computeVertexNormals();
    return g;
  }

  // A mech walks like everything else in the crowd: two legs, a body, and a gun arm that kicks back.
  function mechFlock() {
    const L = 1, R = 2, ARM = 4, O = 0x5c7a35, D = 0x2f3a28, S = 0x8f98a8, Y = 0xffc81e, a = C.part, g = C.shine, l = [];
    [-1, 1].forEach(function (s) {
      const p = s < 0 ? L : R;
      l.push(a(p, X.rbox(0.2, 0.52, 0.26, 0.05), s * 0.34, 0.78, -0.06, D, { rx: 0.5 }), a(p, X.rbox(0.17, 0.54, 0.2, 0.05), s * 0.34, 0.38, -0.04, O, { rx: -0.45 }), a(p, X.rbox(0.32, 0.13, 0.56, 0.05), s * 0.34, 0.07, 0.06, D), a(p, new THREE.SphereGeometry(0.13, 9, 7), s * 0.34, 0.57, -0.17, S));
    });
    l.push(a(0, X.rbox(0.74, 0.22, 0.5, 0.07), 0, 1.02, -0.02, D), a(0, X.rbox(0.86, 0.62, 0.84, 0.15), 0, 1.4, 0, O), a(0, X.rbox(0.9, 0.12, 0.5, 0.04), 0, 1.34, 0, Y), a(0, X.rbox(0.6, 0.4, 0.26, 0.07), 0, 1.42, -0.5, D));
    l.push(g(0, X.rbox(0.56, 0.17, 0.08, 0.03), 0, 1.5, 0.41, 0x5af0ff, 1.1), g(0, new THREE.SphereGeometry(0.055, 8, 6), -0.25, 1.76, 0.2, 0xff4a2a, 1.6), a(0, cyl(0.014, 0.014, 0.55, 5), 0.3, 1.95, -0.3, S));
    l.push(a(ARM, X.rbox(0.28, 0.3, 0.5, 0.06), 0.6, 1.46, 0.05, D), a(ARM, cyl(0.105, 0.12, 0.95, 12), 0.6, 1.46, 0.62, S, { rx: Math.PI / 2 }), a(ARM, cyl(0.15, 0.15, 0.18, 12), 0.6, 1.46, 1.08, D, { rx: Math.PI / 2 }), a(3, X.rbox(0.26, 0.34, 0.4, 0.06), -0.58, 1.48, 0, Y));
    const f = new C.Flock(X.merge(l, true), { piv: [[0, 0, 0], [-0.34, 0.95, 0], [0.34, 0.95, 0], [-0.5, 1.46, 0], [0.5, 1.46, 0], [0, 1, 0], [0, 0, 0], [0, 0, 0]], gait: [0.62, 0, 0.05, 0.03], gait2: [0, 0, 0, 0], gait3: [0.26, 0, 0, 0], rough: 0.42 }, 4);
    scene.add(f.mesh);
    return f;
  }

  // ---------- the tidal wave ----------
  // One curling cross-section pulled out sideways. Two of them, with the way through in between.

  function waveGeo() {
    const c = new THREE.CatmullRomCurve3([[-4.2, 0], [-2.6, 0.9], [-1.1, 2.6], [0.1, 4.3], [1.1, 5.0], [2.1, 4.75], [2.35, 4.1], [1.6, 3.9], [0.85, 3.2], [0.6, 2.0], [1.1, 0.8], [2.4, 0]].map(function (p) { return new V3(0, p[1], p[0]); }));
    const NU = LITE ? 14 : 26, NV = LITE ? 18 : 34, pos = [], idx = [], tuv = [], v = new V3();
    for (let i = 0; i <= NU; i++) for (let j = 0; j <= NV; j++) { c.getPoint(j / NV, v); pos.push(i / NU, v.y, v.z); tuv.push(i / NU, j / NV); }
    for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) { const a = i * (NV + 1) + j, b = a + NV + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(tuv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    return g;
  }
  function waveMesh(geo, uCol) {
    const u = { uW: { value: 1 }, uGrow: { value: 1 }, uFlip: { value: 0 }, uCol: uCol };
    const m = X.lit(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.12, side: THREE.DoubleSide }), function (sh) {
      Object.assign(sh.uniforms, u, { tNoise: U.tNoise, uTime: U.uTime });
      sh.vertexShader = sh.vertexShader.replace('void main() {', X.VNOISE + '\nuniform float uW; uniform float uGrow; uniform float uFlip; uniform float uTime; varying vec3 vWv;\nvoid main() {')
        .replace('#include <begin_vertex>', [
          'vec3 transformed = position;',
          'float mx = position.x * uW, edge = mix(mx, uW - mx, uFlip), low = 0.12 + 0.88 * smoothstep(0.0, 1.5, edge);',     // it tapers off towards the gap
          'transformed.x = mx; transformed.y *= low * uGrow; transformed.z *= mix(0.5, 1.0, low);',
          'float wob = vn(vec2(mx * 0.9 + uTime * 1.2, position.y * 0.7 - uTime * 2.0)) - 0.5; transformed.z += wob * 0.7; transformed.y += wob * 0.6 * step(0.5, position.y);',
          'vWv = vec3(mx, position.y, uv.y);'
        ].join('\n'));
      sh.fragmentShader = sh.fragmentShader.replace('void main() {', X.NOISE + '\nuniform vec3 uCol; uniform float uTime; varying vec3 vWv;\nvoid main() {')
        .replace('#include <color_fragment>', [
          '#include <color_fragment>',
          'float str = vn(vec2(vWv.x * 2.4, vWv.z * 11.0 + uTime * 5.0)) * 0.6 + vn(vec2(vWv.x * 6.0, vWv.z * 26.0 + uTime * 9.0)) * 0.4;',
          'float foam = smoothstep(0.62, 0.8, str + smoothstep(3.4, 5.0, vWv.y) * 0.6 + smoothstep(0.7, 0.0, vWv.y) * 0.5);',
          'diffuseColor.rgb = mix(uCol * (0.35 + 0.16 * vWv.y), vec3(0.92, 0.98, 1.0), foam);'
        ].join('\n'))
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.1, 0.7, foam);')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += uCol * (0.1 + 0.14 * smoothstep(1.0, 5.0, vWv.y)) * (1.0 - foam);');
    }, 'tide');
    const mesh = new THREE.Mesh(geo, m);
    mesh.frustumCulled = false; mesh.visible = false; mesh.userData.u = u;
    scene.add(mesh);
    return mesh;
  }
  // d = where along the bridge, gap from x - g to x + g; grow 0..1 while it builds up
  P.wave = function (d, x, g, grow) {
    const w = P.waves, l = Math.max(0.01, x - g + 6.9), r = Math.max(0.01, 6.9 - x - g);
    w[0].position.set(-6.9, 0, -d); w[0].userData.u.uW.value = l; w[0].userData.u.uFlip.value = 1;
    w[1].position.set(x + g, 0, -d); w[1].userData.u.uW.value = r; w[1].userData.u.uFlip.value = 0;
    w.forEach(function (m, i) { m.userData.u.uGrow.value = grow; m.visible = grow > 0.02 && (i ? r : l) > 0.4; });
  };

  // ---------- tentacles ----------

  function makeTentacles(cap) {
    const g0 = new THREE.CylinderGeometry(0.13, 0.95, 1, LITE ? 8 : 14, LITE ? 10 : 22, false).translate(0, 0.5, 0), g = new THREE.InstancedBufferGeometry();
    g.setIndex(g0.index); ['position', 'normal', 'uv'].forEach(function (k) { g.setAttribute(k, g0.attributes[k]); });
    const at = function (n) { const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); return a; };
    const a = at('iA'), b = at('iB');
    const m = new THREE.Mesh(g, X.lit(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3 }), function (sh) {
      Object.assign(sh.uniforms, { tNoise: U.tNoise, uTime: U.uTime });
      sh.vertexShader = sh.vertexShader.replace('void main() {', [
        'attribute vec4 iA; attribute vec4 iB; uniform float uTime; varying vec3 vT;',
        // where the middle line of the arm is, k of the way up
        'vec3 mid(float k) { float s = iB.y, q = k * k; return vec3(sin(k * 3.2 + uTime * 3.6 + s) * 1.5 * q + sin(s * 7.0) * 1.2 * q, k * iB.x * (1.0 - 0.16 * q), cos(k * 2.6 + uTime * 3.1 + s * 1.7) * 1.3 * q + iB.z * q); }',
        'void main() {'
      ].join('\n'))
        .replace('#include <beginnormal_vertex>', 'float k = position.y; vec3 c0 = mid(k), dir = normalize(mid(k + 0.02) - mid(k - 0.02)), sx = normalize(cross(dir, vec3(0.0, 0.0, 1.0))), sz = cross(sx, dir); vec3 objectNormal = normalize(sx * normal.x + dir * normal.y + sz * normal.z);')
        .replace('#include <begin_vertex>', 'vec3 transformed = c0 + (sx * position.x + sz * position.z) * iA.w * (0.7 + 0.3 * iB.w) + iA.xyz; vT = vec3(k * iB.x, atan(position.x, position.z), k);');
      sh.fragmentShader = sh.fragmentShader.replace('void main() {', X.NOISE + '\nuniform float uTime; varying vec3 vT;\nvoid main() {')
        .replace('#include <color_fragment>', [
          '#include <color_fragment>',
          'float belly = smoothstep(1.15, 0.85, abs(vT.y)), n = vn(vec2(vT.y * 2.0, vT.x * 2.2));',
          'vec2 sk = vec2((abs(vT.y) - 0.42) * 3.2, fract(vT.x * 1.7) - 0.5); float sr = length(sk * vec2(1.0, 1.7));',            // two rows of suckers
          'diffuseColor.rgb = mix(vec3(0.075, 0.03, 0.17) * (0.6 + n), vec3(0.34, 0.13, 0.4), belly);',
          'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.66, 0.34, 0.7), belly * smoothstep(0.42, 0.34, sr)); diffuseColor.rgb *= mix(1.0, 0.45, belly * smoothstep(0.2, 0.12, sr));'
        ].join('\n'))
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(0.9, 0.12, 1.7) * smoothstep(0.62, 0.8, n) * (1.0 - belly) * (0.6 + 0.4 * sin(uTime * 5.0 + vT.x * 2.0));');
    }, 'arms'));
    m.frustumCulled = false; m.visible = false;
    scene.add(m);
    P.arms = {
      n: 0, mesh: m, begin: function () { this.n = 0; },
      // foot of the arm, thickness, height, a number that makes it move differently from the others, lean
      put: function (x, y, z, thick, h, seed, lean, grow) { if (this.n >= cap) return; const i = this.n++; a.setXYZW(i, x, y, z, thick); b.setXYZW(i, h, seed, lean, grow); },
      end: function () { g.instanceCount = this.n; m.visible = this.n > 0; a.needsUpdate = b.needsUpdate = true; }
    };
  }

  // ---------- the energy dome, and the brigade's flag ----------

  function makeDome() {
    const u = { uHit: { value: 0 }, uGold: { value: 0 }, uTime: U.uTime, tNoise: U.tNoise };
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, LITE ? 24 : 40, LITE ? 10 : 18, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.ShaderMaterial({
      uniforms: u, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec3 vN; varying vec3 vV; varying vec3 vP;\nvoid main() { vec4 wp = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - wp.xyz); vP = position; gl_Position = projectionMatrix * viewMatrix * wp; }',
      fragmentShader: [
        X.NOISE, 'uniform float uTime; uniform float uHit; uniform float uGold; varying vec3 vN; varying vec3 vV; varying vec3 vP;',
        // distance to the edge of a honeycomb cell
        'float hex(vec2 p) { p = abs(p); return max(dot(p, vec2(0.5, 0.8660254)), p.x); }',
        'float comb(vec2 p) { vec2 r = vec2(1.0, 1.7320508), h = r * 0.5, a = mod(p, r) - h, b = mod(p - h, r) - h; return hex(dot(a, a) < dot(b, b) ? a : b); }',
        'void main() {',
        '  float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.6), up = asin(clamp(vP.y, 0.0, 1.0)); vec2 q = vec2(atan(vP.x, vP.z) * 3.4, up * 6.0);',
        '  float line = smoothstep(0.43, 0.49, comb(q)), run = smoothstep(0.6, 0.95, vn(q * 0.6 + vec2(uTime * 0.9, -uTime * 1.4)));',
        '  float a = rim * 0.55 + line * (0.05 + 0.3 * run) + smoothstep(0.12, 0.0, vP.y) * 0.5 + uHit * (0.25 + line * 0.9);',
        '  vec3 c = mix(vec3(0.3, 0.95, 1.7), vec3(1.7, 1.05, 0.25), uGold);',
        '  gl_FragColor = vec4(mix(c, vec3(1.6), uHit * 0.5) * a, 1.0);',
        X.OUT, '}'
      ].join('\n')
    }));
    m.visible = false; m.renderOrder = 6; m.frustumCulled = false;
    scene.add(m);
    P.dome = m; P.domeU = u;
  }

  function makeFlag() {
    const g = new THREE.Group(), pole = new THREE.Mesh(cyl(0.022, 0.028, 2.7, 7).translate(0, 1.35, 0), X.mat(0xe9d9b0, { rough: 0.5 })), knob = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6).translate(0, 2.73, 0), X.mat(0xffc81e, { rough: 0.25, metal: 1 }));
    const cv = X.canvas(256, 320), tex = X.tex(cv, { aniso: 4 });
    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 1.25, 12, 6).translate(0.475, 2.02, 0), X.mat(0xffffff, { rough: 0.75, side: THREE.DoubleSide, map: tex, key: 'flag', extra: function (sh) {
      sh.vertexShader = sh.vertexShader.replace('void main() {', 'uniform float uTime;\nvoid main() {')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.z += sin(uTime * 8.0 - position.x * 5.0 + position.y * 1.4) * 0.17 * position.x + sin(uTime * 13.0 - position.x * 9.0) * 0.05 * position.x; transformed.y -= position.x * position.x * 0.08;');
    } }));
    pole.castShadow = cloth.castShadow = true;
    g.add(pole, knob, cloth); g.visible = false;
    scene.add(g);
    P.flag = g;
    P.flagColor = function (hex) {
      if (P.flagHex === hex) return;
      P.flagHex = hex;
      const x = cv.getContext('2d');
      // open jaws in the commander's colour, and a footprint between the teeth
      x.fillStyle = '#fff8e6'; x.fillRect(0, 0, 256, 320);
      x.fillStyle = hex; x.fillRect(0, 0, 256, 30); x.fillRect(0, 290, 256, 30);
      for (let i = 0; i < 4; i++) [[29, 72], [291, 248]].forEach(function (y) { x.beginPath(); x.moveTo(i * 64, y[0]); x.lineTo(i * 64 + 64, y[0]); x.lineTo(i * 64 + 32, y[1]); x.fill(); });
      if (hex === '#ffc81e') x.fillStyle = '#1b1a2e';
      X.footprint(x, 128, 160, 1.55);
      tex.needsUpdate = true;
    };
    P.flagColor('#e8352b');
  }

  // ---------- set-up ----------

  P.init = function (sc) {
    scene = sc;
    const paint = X.mat(0xffffff, { rough: 0.34, vc: true }), lac = lacquer(), metal = X.mat(0xffffff, { rough: 0.2, metal: 0.85, vc: true });
    P.posts = new Pile(postGeo(4.2), lac, 56);
    P.stubs = new Pile(postGeo(1.5), lac, 72);
    P.beams = new Pile(beamGeo(), lac, 40);
    P.drums = new Pile(drumGeo(), X.mat(0xffffff, { rough: 0.3, metal: 0.1, vc: true, key: 'drum' }), 14);
    P.cages = new Pile(cageGeo(), paint, 3);
    P.coins = new Pile(X.merge([{ g: cyl(0.3, 0.3, 0.07, 18), rx: Math.PI / 2 }, { g: new THREE.TorusGeometry(0.29, 0.045, 6, seg(20)) }, { g: X.rbox(0.13, 0.13, 0.13, 0), rz: Math.PI / 4 }]), X.mat(0xffc12e, { rough: 0.2, metal: 1, glow: 0xff9a10, glowK: 0.5 }), 200, { cast: false });
    P.drones = new Pile(droneGeo(), X.mat(0xffffff, { rough: 0.35, metal: 0.2, vc: true, key: 'drone' }), 6);
    P.rotors = new Pile(new THREE.CircleGeometry(0.37, 18).rotateX(-Math.PI / 2), X.glow(0.7, 0.85, 1.0, { op: 0.22, side: THREE.DoubleSide }), 24, { cast: false });
    P.rockets = new Pile(rocketGeo(), paint, 24, { cast: false });
    P.saws = new Pile(sawGeo(), metal, 6);
    P.jets = new Pile(jetGeo(), paint, 5);
    P.chutes = new Pile(chuteGeo(), X.mat(0xffffff, { rough: 0.7, vc: true, side: THREE.DoubleSide }), 30);
    P.crystals = new Pile(crystalGeo(), X.mat(0xbfe9ff, { rough: 0.06, metal: 0.1, glow: 0x2aa0e0, glowK: 0.45, key: 'gem' }), 130);
    P.piles = [P.posts, P.stubs, P.beams, P.drums, P.cages, P.coins, P.drones, P.rotors, P.rockets, P.saws, P.jets, P.chutes, P.crystals];
    P.mechs = mechFlock();
    makePanes(); makeTentacles(14); makeDome(); makeFlag();
    const wg = waveGeo(); P.waveCol = { value: new THREE.Color(0.05, 0.4, 0.5) };
    P.waves = [waveMesh(wg, P.waveCol), waveMesh(wg, P.waveCol)];
  };
  P.begin = function () { P.piles.forEach(function (p) { p.begin(); }); P.mechs.begin(); P.arms.begin(); P.waves[0].visible = P.waves[1].visible = false; };
  P.end = function () { P.piles.forEach(function (p) { p.end(); }); P.mechs.end(); P.arms.end(); P.panes.flush(); };
})(window.BB);
