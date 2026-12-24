// The crowd: toy soldiers and small monsters, hundreds at a time.
//
// Each kind of creature is one mesh drawn once with many instances. Every corner of the mesh knows
// which part of the body it belongs to (aDat.x) and how firmly it is attached to it (aDat.y), and
// the vertex shader swings legs, arms, jaws and tails around their joints. JavaScript only says
// where each creature stands, how far through its stride it is and what is happening to it.
(function (BB) {
  'use strict';
  if (!window.THREE) return;

  const X = BB.Gfx, U = X.U, S = BB.Sculpt, LITE = X.lite, C = BB.Crowd = {};
  const LEG_L = 1, LEG_R = 2, ARM_L = 3, ARM_R = 4, HEAD = 5, TAIL = 6, JAW = 7;
  // what a creature can be going through (iTint.w)
  C.PLAIN = 0; C.FROZEN = 1; C.BURNING = 2; C.GOLD = 3;

  // ---------- shader ----------

  const POSE = [
    'attribute vec4 aDat; attribute vec4 iPos; attribute vec4 iRot; attribute vec4 iFx; attribute vec4 iTint;',
    'uniform vec3 uPiv[8]; uniform vec4 uGait; uniform vec4 uGait2; uniform vec4 uGait3; uniform float uTime;',
    'varying vec3 vRest; varying vec4 vFx; varying vec4 vTnt; varying float vGl;',
    'vec3 bbP, bbN;',
    'void turnX(vec3 c, float a) { float s = sin(a), k = cos(a); bbP -= c; bbP.yz = vec2(k * bbP.y - s * bbP.z, s * bbP.y + k * bbP.z); bbP += c; bbN.yz = vec2(k * bbN.y - s * bbN.z, s * bbN.y + k * bbN.z); }',
    'void turnY(vec3 c, float a) { float s = sin(a), k = cos(a); bbP -= c; bbP.xz = vec2(k * bbP.x + s * bbP.z, k * bbP.z - s * bbP.x); bbP += c; bbN.xz = vec2(k * bbN.x + s * bbN.z, k * bbN.z - s * bbN.x); }',
    'void turnZ(vec3 c, float a) { float s = sin(a), k = cos(a); bbP -= c; bbP.xy = vec2(k * bbP.x - s * bbP.y, s * bbP.x + k * bbP.y); bbP += c; bbN.xy = vec2(k * bbN.x - s * bbN.y, s * bbN.x + k * bbN.y); }',
    'void pose() {',
    '  bbP = position; bbN = normal; vRest = position; vFx = iFx; vTnt = iTint; vGl = aDat.w;',
    '  float w = aDat.y, ph = iRot.y, run = iRot.z, act = iRot.w, idle = 1.0 - min(run, 1.0), sd = iPos.w * 31.0 + iRot.x * 7.0 + floor(iFx.w * 50.0);',
    '  float s = sin(ph), c = cos(ph); int part = int(aDat.x + 0.5);',
    '  if (iTint.w > 0.5 && iTint.w < 1.5) { run *= 0.25; idle = 0.0; }',
    '  float nod = sin(ph * 2.0) * 0.08 * run + sin(uTime * 1.9 + iPos.x * 9.0) * 0.045 * idle, look = sin(uTime * 0.55 + iPos.x * 5.0 + iPos.z * 7.0) * uGait2.z * idle;',
    '  if (part == 1) turnX(uPiv[1], s * uGait.x * run * w);',
    '  else if (part == 2) turnX(uPiv[2], -s * uGait.x * run * w);',
    '  else if (part == 3) { turnX(uPiv[3], (-s * uGait.y * run - act * uGait2.w - uGait3.z * (0.8 + 0.2 * sin(uTime * 9.0 + iPos.x * 4.0))) * w); bbP.z -= act * uGait3.x; }',
    '  else if (part == 4) { turnX(uPiv[4], (s * uGait.y * run - act * uGait2.w - uGait3.z * (0.8 + 0.2 * cos(uTime * 8.0 + iPos.x * 4.0))) * w); bbP.z -= act * uGait3.x; }',
    '  else if (part == 6) {',
    '    float d = aDat.z > 0.0 ? aDat.z : distance(position, uPiv[6]);',
    '    if (aDat.z > 0.0) {',         // cloth, streaming behind whoever wears it
    '      float f = uTime * (7.0 + 5.0 * run) + iPos.x * 2.3 + iPos.z * 1.1;',
    '      bbP.y += (sin(f - d * 5.0) * 0.06 + 0.17 * min(run, 1.0) - 0.05) * d; bbP.x += sin(f * 0.7 - d * 4.0) * 0.09 * d; bbP.z -= 0.08 * d * min(run, 1.0);',
    '    } else turnY(uPiv[6], sin((run > 0.1 ? ph : uTime * 2.0) - d * 3.4) * uGait2.x * d * w);',
    '  }',
    '  if (part == 7) turnX(uPiv[7], uGait2.y * (0.45 + 0.55 * sin(uTime * 7.0 + iPos.x * 5.0 + ph * 0.3)) * w);',
    '  if (part == 5 || part == 7) { turnX(uPiv[5], nod * w); turnY(uPiv[5], look * w); }',
    '  bbP += bbN * sin(uTime * 6.0 + iPos.x * 3.0) * uGait3.y * smoothstep(0.1, 0.5, bbP.y);',        // swollen things throb
    '  bbP.xz *= 1.0 - iFx.w * 0.45; bbP.y *= 1.0 + iFx.w;',
    '  bbP.y += abs(s) * uGait.z * run + sin(uTime * 2.3 + iPos.x * 11.0) * 0.014 * idle * bbP.y;',
    '  turnX(vec3(0.0), uGait.w * run); turnZ(vec3(0.0), c * 0.055 * run);',
    '  if (iFx.z != 0.0) turnX(vec3(0.0, 0.5, 0.0), iFx.z);',
    '  bbP *= iPos.w; turnY(vec3(0.0), iRot.x); bbP += iPos.xyz;',
    '}'
  ].join('\n');

  function poseVertex(shader, u) {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', POSE + '\nvoid main() {\n  pose();')
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = bbN;')
      .replace('#include <begin_vertex>', 'vec3 transformed = bbP;');
  }
  const EAT = 'if (vFx.y > 0.0) { bbE = vn3(vRest * 7.0) + vn3(vRest * 17.0) * 0.35 - vFx.y * 1.4; if (bbE < 0.0) discard; }';   // dead things burn away

  function crowdMat(u, rough) {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, metalness: 0 });
    return X.lit(m, function (sh) {
      poseVertex(sh, u);
      sh.uniforms.tNoise = U.tNoise;
      sh.fragmentShader = sh.fragmentShader
        .replace('void main() {', 'uniform float uTime; varying vec3 vRest; varying vec4 vFx; varying vec4 vTnt; varying float vGl;\n' + X.NOISE + '\nvoid main() {\n  float bbE = 9.0; ' + EAT)
        .replace('#include <color_fragment>', [
          '#include <color_fragment>',
          'float ice = step(0.5, vTnt.w) * step(vTnt.w, 1.5), hot = step(1.5, vTnt.w) * step(vTnt.w, 2.5), gold = step(2.5, vTnt.w);',
          'diffuseColor.rgb *= vTnt.rgb;',
          'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.72, 0.95) * (0.6 + 0.7 * vn3(vRest * 11.0)), ice * 0.82);',
          'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.62, 0.12), gold * 0.94);'
        ].join('\n'))
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.12, ice); roughnessFactor = mix(roughnessFactor, 0.2, gold);')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 1.0, gold);')
        .replace('#include <emissivemap_fragment>', [
          '#include <emissivemap_fragment>',
          'totalEmissiveRadiance += vColor * vGl * 5.0 * (1.0 - ice);',
          'totalEmissiveRadiance += vec3(1.9, 1.75, 1.5) * vFx.x;',
          'totalEmissiveRadiance += vec3(7.0, 2.0, 0.35) * smoothstep(0.16, 0.0, bbE);',
          'if (hot > 0.5) totalEmissiveRadiance += vec3(4.0, 0.9, 0.08) * smoothstep(0.42, 0.85, vn3(vRest * 6.0 - vec3(0.0, uTime * 3.4, 0.0)));',
          'totalEmissiveRadiance += vec3(0.5, 0.3, 0.05) * gold * (0.5 + 0.5 * sin(uTime * 6.0 + vRest.y * 9.0));'
        ].join('\n'));
    }, 'crowd');
  }
  function crowdDepth(u) {
    const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    m.onBeforeCompile = function (sh) {
      poseVertex(sh, u);
      sh.uniforms.tNoise = U.tNoise; sh.uniforms.uTime = U.uTime;
      sh.fragmentShader = sh.fragmentShader.replace('void main() {', 'varying vec3 vRest; varying vec4 vFx;\n' + X.NOISE + '\nvoid main() {\n  float bbE = 9.0; ' + EAT);
    };
    m.customProgramCacheKey = function () { return 'crowdDepth'; };
    return m;
  }

  // ---------- a flock: every creature of one kind ----------

  // A rough version of a shape made out of its own corners: all that lie in the same little cube, on
  // the same part of the body, are pulled together into one of them. Only the list of triangles is new.
  function rough(geo, cell) {
    const p = geo.attributes.position, d = geo.attributes.aDat, ix = geo.index, first = new Map(), rep = [], done = new Set(), out = [], N = p.count;
    const at = function (v) { return Math.floor(v / cell) + 64; };
    for (let i = 0; i < N; i++) {
      const key = Math.round(d.getX(i)) + 8 * (at(p.getX(i)) + 128 * (at(p.getY(i)) + 128 * at(p.getZ(i))));
      if (!first.has(key)) first.set(key, i);
      rep.push(first.get(key));
    }
    for (let i = 0; i < ix.count; i += 3) {
      const a = rep[ix.getX(i)], b = rep[ix.getX(i + 1)], c = rep[ix.getX(i + 2)];
      if (a === b || b === c || a === c) continue;
      const key = a < b && a < c ? a + N * (b + N * c) : b < c ? b + N * (c + N * a) : c + N * (a + N * b);
      if (done.has(key)) continue;
      done.add(key);
      out.push(a, b, c);
    }
    return new THREE.BufferAttribute(N > 65535 ? new Uint32Array(out) : new Uint16Array(out), 1);
  }

  function Flock(geo, o, cap) {
    const g = new THREE.InstancedBufferGeometry(), me = this;
    let full = geo.index, few = rough(geo, 0.12);
    g.setIndex(few);
    ['position', 'normal', 'color', 'aDat'].forEach(function (k) { g.setAttribute(k, geo.attributes[k]); });
    const buf = function (name) { const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, a); return a; };
    this.p = buf('iPos'); this.r = buf('iRot'); this.f = buf('iFx'); this.t = buf('iTint');
    this.cap = cap; this.n = 0; this.geo = g;
    const piv = []; for (let i = 0; i < 8; i++) piv.push(new THREE.Vector3().fromArray(o.piv[i] || [0, 0, 0]));
    this.u = { uPiv: { value: piv }, uGait: { value: new THREE.Vector4().fromArray(o.gait) }, uGait2: { value: new THREE.Vector4().fromArray(o.gait2) }, uGait3: { value: new THREE.Vector4().fromArray(o.gait3 || [0, 0, 0, 0]) }, uTime: U.uTime };
    this.mesh = new THREE.Mesh(g, crowdMat(this.u, o.rough === undefined ? 0.4 : o.rough));
    this.mesh.customDepthMaterial = crowdDepth(this.u);
    this.mesh.frustumCulled = false; this.mesh.castShadow = true; this.mesh.receiveShadow = true;
    // Shadows and reflections make do with the rough version. Only the picture itself gets every detail:
    // three.js calls these two around each mesh it draws, except while it draws the shadow map.
    this.mesh.onBeforeRender = function () { if (!X.mirrored) g.index = full; };
    this.mesh.onAfterRender = function () { g.index = few; };
    this.setGeo = function (geo2) { full = geo2.index; few = rough(geo2, 0.12); g.setIndex(few); ['position', 'normal', 'color', 'aDat'].forEach(function (k) { g.setAttribute(k, geo2.attributes[k]); }); me.shape = geo2; };
    this.shape = geo;
  }
  Flock.prototype.begin = function () { this.n = 0; };
  // where (x, y, z, size), facing, stride, how much it is running, what its arms are up to,
  // white flash, how far burnt away, tumble, stretch, tint and condition
  Flock.prototype.add = function (x, y, z, s, yaw, ph, run, act, flash, gone, tilt, squash, cr, cg, cb, st) {
    if (this.n >= this.cap) return;
    const i = this.n++ * 4, p = this.p.array, r = this.r.array, f = this.f.array, t = this.t.array;
    p[i] = x; p[i + 1] = y; p[i + 2] = z; p[i + 3] = s;
    r[i] = yaw; r[i + 1] = ph; r[i + 2] = run; r[i + 3] = act;
    f[i] = flash; f[i + 1] = gone; f[i + 2] = tilt; f[i + 3] = squash;
    t[i] = cr; t[i + 1] = cg; t[i + 2] = cb; t[i + 3] = st;
  };
  Flock.prototype.end = function () {
    const n = this.n;
    this.geo.instanceCount = n;
    this.mesh.visible = n > 0;
    [this.p, this.r, this.f, this.t].forEach(function (a) { a.updateRange.count = n * 4; a.needsUpdate = true; });
  };

  // ---------- modelling helpers ----------

  let fine = 1;                       // below 1 while the simple, far-away versions are being made
  const seg = function (n) { return LITE || fine < 1 ? Math.max(5, Math.round(n * 0.6)) : n; };
  const at = function (part, g, x, y, z, col, o) { return Object.assign({ g: g, x: x, y: y, z: z, col: col, dat: [part, 1, 0, 0] }, o); };
  const glow = function (part, g, x, y, z, col, k, o) { return Object.assign({ g: g, x: x, y: y, z: z, col: col, dat: [part, 1, 0, k] }, o); };
  C.Flock = Flock; C.part = at; C.shine = glow;
  const sph = function (r, a, b) { return new THREE.SphereGeometry(r, seg(a || 14), seg(b || 10)); };
  const cyl = function (a, b, h, n) { return new THREE.CylinderGeometry(a, b, h, seg(n || 10)); };
  const cone = function (r, h, n) { return new THREE.ConeGeometry(r, h, n || 6); };
  const cap = function (r, l) { return new THREE.CapsuleGeometry(r, l, LITE ? 2 : 3, seg(9)); };
  const dome = function (r, cut) { return new THREE.SphereGeometry(r, seg(18), seg(9), 0, Math.PI * 2, 0, cut); };
  const mirror = function (fn) { return fn(-1).concat(fn(1)); };

  // ---------- soldiers ----------

  // Vinyl figures with big heads. They face +z here; the squad turns them round to face the enemy.
  // look: { coat, legs, boots, skin, hat, trim, visor, scarf, pack, head: kind of headgear }
  C.soldierGeo = function (k) {
    const GUN = 0x23252e, l = [];
    mirror(function (s) {
      const leg = s < 0 ? LEG_L : LEG_R;
      l.push(at(leg, cap(0.083, 0.16), s * 0.098, 0.25, 0, k.legs), at(leg, X.rbox(0.18, 0.13, 0.27, 0.05), s * 0.1, 0.07, 0.03, k.boots));
      return [];
    });
    l.push(at(0, X.rbox(0.37, 0.12, 0.27, 0.05), 0, 0.42, 0, k.boots), at(0, X.rbox(0.42, 0.36, 0.31, 0.11), 0, 0.61, 0, k.coat));
    l.push(at(0, X.rbox(0.1, 0.1, 0.05, 0.02), 0, 0.42, 0.14, k.trim));                                                 // buckle
    l.push(at(0, X.rbox(0.32, 0.33, 0.17, 0.06), 0, 0.63, -0.21, k.pack), at(0, cap(0.075, 0.22), 0, 0.83, -0.22, k.trim, { rz: Math.PI / 2 }));   // pack and bedroll
    l.push(at(0, cyl(0.009, 0.012, 0.34, 5), 0.12, 0.98, -0.25, GUN), glow(0, sph(0.024, 6, 5), 0.12, 1.16, -0.25, 0xff4a2a, 1.4));
    // both hands on the gun
    l.push(at(ARM_L, cap(0.067, 0.2), -0.215, 0.63, 0.12, k.coat, { rx: -0.95, rz: -0.42 }), at(ARM_R, cap(0.067, 0.16), 0.23, 0.62, 0.05, k.coat, { rx: -0.7, rz: 0.2 }));
    l.push(at(ARM_L, sph(0.07, 9, 7), -0.09, 0.575, 0.3, k.boots), at(ARM_R, sph(0.07, 9, 7), 0.17, 0.53, 0.16, k.boots));
    l.push(at(ARM_R, X.rbox(0.1, 0.13, 0.44, 0.03), 0.07, 0.6, 0.26, GUN), at(ARM_R, cyl(0.032, 0.032, 0.28, 8), 0.07, 0.62, 0.58, GUN, { rx: Math.PI / 2 }));
    l.push(at(ARM_R, X.rbox(0.05, 0.07, 0.18, 0.015), 0.07, 0.7, 0.27, k.trim), glow(ARM_R, cyl(0.044, 0.044, 0.05, 8), 0.07, 0.62, 0.7, 0x35d6ff, 0.55, { rx: Math.PI / 2 }));
    // a scarf in the brigade's colour, knotted at the back with two tails streaming out
    l.push(at(0, new THREE.TorusGeometry(0.15, 0.06, seg(7), seg(14)), 0, 0.81, 0, k.scarf, { rx: Math.PI / 2, sz: 0.9 }));
    [-1, 1].forEach(function (s) {
      const N = LITE ? 4 : 7, len = s < 0 ? 0.62 : 0.5, w = 0.13, g = new THREE.BoxGeometry(w, 0.022, len, 1, 1, N).translate(0, 0, -len / 2), p = g.attributes.position, n = p.count, dat = new Float32Array(n * 4), col = new Float32Array(n * 3), c = new THREE.Color(k.scarf);
      for (let i = 0; i < n; i++) { const t = Math.max(0.001, -p.getZ(i) / len); dat[i * 4] = TAIL; dat[i * 4 + 1] = 1; dat[i * 4 + 2] = t; const q = t > 0.82 ? 1.5 : 1; col[i * 3] = Math.min(1, c.r * q); col[i * 3 + 1] = Math.min(1, c.g * q); col[i * 3 + 2] = Math.min(1, c.b * q); p.setX(i, p.getX(i) * (1 + t * 0.5)); }
      g.setAttribute('aDat', new THREE.BufferAttribute(dat, 4)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      l.push({ g: g, x: s * 0.055, y: 0.83, z: -0.14, ry: s * 0.14, keep: true });
    });

    // head and headgear
    const H = 1.03, face = function () { l.push(at(HEAD, sph(0.195, 16, 12), 0, H, 0, k.skin)); };
    const eyes = function (y, z) { mirror(function (s) { l.push(at(HEAD, sph(0.026, 7, 6), s * 0.075, y, z, 0x14121a, { sy: 1.5 })); return []; }); };
    if (k.head === 'kabuto') {
      face(); l.push(at(HEAD, X.rbox(0.3, 0.13, 0.1, 0.03), 0, H - 0.09, 0.13, k.trim), glow(HEAD, X.rbox(0.25, 0.045, 0.04, 0.01), 0, H + 0.02, 0.18, k.visor, 1.5));
      l.push(at(HEAD, dome(0.235, 1.55), 0, H + 0.04, 0, k.hat), at(HEAD, new THREE.CylinderGeometry(0.24, 0.34, 0.15, seg(16), 1, true), 0, H - 0.03, -0.02, k.hat));
      l.push(at(HEAD, new THREE.CylinderGeometry(0.243, 0.346, 0.03, seg(16), 1, true), 0, H - 0.1, -0.02, k.trim), at(HEAD, sph(0.045, 8, 6), 0, H + 0.13, 0.2, k.trim));
      mirror(function (s) { for (let i = 0; i < 4; i++) l.push(at(HEAD, cap(0.026 - i * 0.004, 0.09), s * (0.05 + i * 0.055 + (i > 2 ? -0.01 : 0)), H + 0.17 + i * 0.075, 0.21 - i * 0.012, k.trim, { rz: s * (-0.75 + i * 0.2) })); return []; });
    } else if (k.head === 'hood') {
      l.push(at(HEAD, sph(0.225, 16, 12), 0, H, -0.01, k.hat), at(HEAD, X.rbox(0.29, 0.1, 0.08, 0.03), 0, H + 0.02, 0.175, k.skin), glow(HEAD, X.rbox(0.055, 0.03, 0.03, 0.008), -0.065, H + 0.025, 0.215, k.visor, 2.2), glow(HEAD, X.rbox(0.055, 0.03, 0.03, 0.008), 0.065, H + 0.025, 0.215, k.visor, 2.2));
      l.push(at(HEAD, new THREE.TorusGeometry(0.215, 0.032, 6, seg(16)), 0, H + 0.1, -0.01, k.trim, { rx: Math.PI / 2 - 0.12 }), at(HEAD, X.rbox(0.14, 0.09, 0.03, 0.01), 0, H + 0.1, 0.215, k.trim));
    } else if (k.head === 'bubble') {
      l.push(at(HEAD, sph(0.25, 18, 13), 0, H + 0.02, 0, k.hat), at(HEAD, sph(0.213, 16, 12), 0, H + 0.03, 0.075, k.visor), at(HEAD, new THREE.TorusGeometry(0.2, 0.026, 6, seg(18)), 0, H + 0.03, 0.135, k.trim));
      mirror(function (s) { l.push(at(HEAD, cyl(0.06, 0.06, 0.07, 10), s * 0.245, H + 0.02, 0, k.trim, { rz: Math.PI / 2 })); return []; });
    } else if (k.head === 'chef') {
      face(); eyes(H + 0.01, 0.185); l.push(at(HEAD, cyl(0.2, 0.2, 0.13, 16), 0, H + 0.15, 0, k.hat), at(HEAD, new THREE.TorusGeometry(0.2, 0.028, 6, seg(16)), 0, H + 0.1, 0, k.trim, { rx: Math.PI / 2 }));
      for (let i = 0; i < 7; i++) { const a = i / 7 * 6.283; l.push(at(HEAD, sph(0.12, 9, 7), Math.cos(a) * 0.13, H + 0.27, Math.sin(a) * 0.13, k.hat)); }
      l.push(at(HEAD, sph(0.14, 9, 7), 0, H + 0.31, 0, k.hat), at(0, X.rbox(0.3, 0.42, 0.03, 0.01), 0, 0.5, 0.165, k.hat));
    } else if (k.head === 'chick') {
      l.push(at(HEAD, sph(0.235, 16, 12), 0, H + 0.02, 0, k.hat)); eyes(H + 0.05, 0.21);
      l.push(at(HEAD, cone(0.075, 0.17, 7), 0, H - 0.01, 0.28, k.trim, { rx: Math.PI / 2 }), at(HEAD, sph(0.05, 7, 6), 0, H - 0.11, 0.21, k.scarf));
      [[0.1, 0.27, 0.075], [0, 0.31, 0.085], [-0.1, 0.27, 0.07]].forEach(function (q) { l.push(at(HEAD, sph(q[2], 8, 7), 0, H + q[1], q[0], k.scarf, { sx: 0.5 })); });
      mirror(function (s) { l.push(at(s < 0 ? ARM_L : ARM_R, sph(0.13, 9, 7), s * 0.25, 0.6, -0.04, k.coat, { sx: 0.4, sz: 1.2 })); return []; });
    } else {
      face();
      l.push(at(HEAD, dome(0.24, 1.66), 0, H + 0.025, -0.005, k.hat, { sz: 1.06 }));
      l.push(at(HEAD, new THREE.TorusGeometry(0.24, 0.024, 6, seg(20)), 0, H + 0.005, -0.005, k.hat, { rx: Math.PI / 2, sy: 1.06 }));
      l.push(at(HEAD, X.rbox(0.09, 0.05, 0.5, 0.02), 0, H + 0.236, -0.005, k.trim), at(HEAD, X.rbox(0.09, 0.2, 0.05, 0.02), 0, H + 0.13, -0.235, k.trim, { rx: 0.35 }));   // stripe over the crown
      l.push(glow(HEAD, X.rbox(0.3, 0.085, 0.09, 0.03), 0, H - 0.005, 0.163, k.visor, 0.7), at(HEAD, X.rbox(0.33, 0.03, 0.12, 0.01), 0, H + 0.052, 0.19, k.hat));
      mirror(function (s) { l.push(at(HEAD, cyl(0.055, 0.055, 0.05, 9), s * 0.24, H - 0.02, 0, k.trim, { rz: Math.PI / 2 })); return []; });
      if (k.head === 'crown') for (let i = 0; i < 7; i++) { const a = i / 7 * 6.283; l.push(at(HEAD, cone(0.045, 0.15, 4), Math.cos(a) * 0.2, H + 0.24, Math.sin(a) * 0.2, k.trim)); }
    }
    return X.merge(l, true);
  };
  C.SOLDIER = {
    piv: [[0, 0, 0], [-0.1, 0.4, 0], [0.1, 0.4, 0], [-0.22, 0.72, 0], [0.22, 0.72, 0], [0, 0.85, 0], [0, 0.82, -0.14], [0, 0, 0]],
    gait: [0.95, 0.07, 0.075, 0.13], gait2: [0, 0, 0.5, 0], gait3: [0.085, 0, 0, 0], rough: 0.34
  };

  // ---------- small monsters ----------

  let CELL = LITE ? 0.085 : 0.056;
  const spikes = function (list, col, g) { return list.map(function (q) { return at(q[6] || 0, cone(q[3], q[4], 5), q[0], q[1], q[2], col, { rx: q[5], sx: 0.7, dat: [q[6] || 0, 1, 0, g || 0] }); }); };
  const eye = function (x, y, z, r, col, part) {
    return mirror(function (s) { return [glow(part || HEAD, sph(r, 9, 7), s * x, y, z, col, 0.9), at(part || HEAD, sph(r * 0.56, 6, 5), s * x * 0.92, y, z + r * 0.68, 0x120a10, { sy: 1.55, sz: 0.7 })]; });
  };
  const B = S.ball, Lm = S.limb, SW = { 1: 2, 3: 4 };

  const KIND = C.KIND = [
    { // walker: a stout green lizard, all jaw
      name: 'walker', cap: 260,
      make: function () {
        const G1 = 0x4f9a38, G2 = 0x2f6d2c, CR = 0xe9dc9c, WH = 0xfff6df;
        const skin = S.crowd([
          B(0, 0.45, -0.02, 0.26, 0.3, 0.24, { col: G1 }), B(0, 0.41, 0.12, 0.19, 0.25, 0.15, { col: CR, k: 0.06 }), B(0, 0.6, -0.17, 0.12, 0.2, 0.1, { col: G2 }),
          B(0, 0.88, 0.07, 0.27, 0.21, 0.23, { bone: HEAD, col: G1 }), B(0, 0.84, 0.26, 0.21, 0.105, 0.17, { bone: HEAD, col: G1, k: 0.1 }), B(0, 0.72, 0.21, 0.19, 0.06, 0.18, { bone: JAW, col: CR, k: 0.04 }),
          Lm(0, 0.34, -0.18, 0, 0.13, -0.62, 0.14, 0.03, { bone: TAIL, col: G1 })
        ].concat(S.pair([
          Lm(0.14, 0.3, 0, 0.16, 0.1, 0.02, 0.125, 0.1, { bone: LEG_R, col: G1 }), B(0.165, 0.055, 0.1, 0.105, 0.065, 0.155, { bone: LEG_R, col: G2, k: 0.08 }),
          Lm(0.24, 0.62, 0.05, 0.34, 0.5, 0.22, 0.07, 0.055, { bone: ARM_R, col: G1 }), B(0.13, 1.0, 0.17, 0.085, 0.075, 0.08, { bone: HEAD, col: G2, k: 0.08 })
        ], { 2: 1, 4: 3 })), { cell: CELL });
        const teeth = []; for (let i = -3; i <= 3; i++) teeth.push(at(HEAD, cone(0.026, 0.085, 4), i * 0.052, 0.765, 0.385 - Math.abs(i) * 0.024, WH, { rx: Math.PI }));
        return [{ g: skin, keep: true }].concat(eye(0.135, 0.985, 0.235, 0.062, 0xffd21a), teeth,
          spikes([[0, 1.13, 0.02, 0.07, 0.17, -0.3, HEAD], [0, 1.06, -0.13, 0.085, 0.22, -0.75, HEAD], [0, 0.82, -0.27, 0.095, 0.25, -1.1], [0, 0.56, -0.3, 0.085, 0.22, -1.35], [0, 0.32, -0.43, 0.06, 0.16, -1.0, TAIL]], 0xff9a2e));
      },
      piv: [[0, 0, 0], [-0.14, 0.32, 0], [0.14, 0.32, 0], [-0.24, 0.62, 0.05], [0.24, 0.62, 0.05], [0, 0.7, 0], [0, 0.34, -0.16], [0, 0.76, 0.06]],
      gait: [0.75, 0.35, 0.07, 0.12], gait2: [1.1, 0.42, 0.4, 0.9]
    },
    { // runner: a lean violet raptor with a flame-coloured crest
      name: 'runner', cap: 160,
      make: function () {
        const V1 = 0x8d4fe0, V2 = 0x4c2496, PK = 0xf5c9ff, WH = 0xfff6df;
        const skin = S.crowd([
          B(0, 0.56, -0.05, 0.165, 0.185, 0.3, { col: V1, rx: -0.15 }), B(0, 0.5, 0.04, 0.12, 0.13, 0.22, { col: PK, k: 0.05 }), Lm(0, 0.62, 0.14, 0, 0.88, 0.27, 0.11, 0.085, { col: V1 }),
          B(0, 0.96, 0.33, 0.13, 0.115, 0.18, { bone: HEAD, col: V1 }), B(0, 0.95, 0.5, 0.085, 0.06, 0.14, { bone: HEAD, col: V2, k: 0.08 }), Lm(0, 0.865, 0.34, 0, 0.855, 0.56, 0.05, 0.035, { bone: JAW, col: PK, k: 0.03 }),
          Lm(0, 0.58, -0.28, 0, 0.68, -0.98, 0.13, 0.02, { bone: TAIL, col: V1 }), B(0, 0.71, -0.14, 0.05, 0.06, 0.2, { col: V2, k: 0.05 })
        ].concat(S.pair([
          Lm(0.12, 0.5, -0.05, 0.16, 0.29, 0.09, 0.11, 0.065, { bone: LEG_R, col: V1 }), Lm(0.16, 0.29, 0.09, 0.155, 0.07, -0.02, 0.058, 0.04, { bone: LEG_R, col: V2 }), B(0.155, 0.04, 0.07, 0.06, 0.038, 0.13, { bone: LEG_R, col: V2 }),
          Lm(0.12, 0.6, 0.16, 0.16, 0.5, 0.3, 0.042, 0.034, { bone: ARM_R, col: V2 })
        ], { 2: 1, 4: 3 })), { cell: CELL * 0.85 });
        const teeth = []; [-1, 1].forEach(function (s) { for (let i = 0; i < 4; i++) teeth.push(at(HEAD, cone(0.016, 0.055, 4), s * (0.065 - i * 0.008), 0.888, 0.44 + i * 0.05, WH, { rx: Math.PI })); });
        return [{ g: skin, keep: true }].concat(eye(0.105, 1.0, 0.37, 0.042, 0x7dff4a), teeth,
          spikes([[0, 1.1, 0.27, 0.05, 0.24, -0.9, HEAD], [0, 1.06, 0.18, 0.06, 0.3, -1.15, HEAD], [0, 0.97, 0.11, 0.055, 0.26, -1.4], [0, 0.78, -0.02, 0.05, 0.18, -1.1], [0, 0.77, -0.2, 0.05, 0.17, -1.1], [0, 0.74, -0.42, 0.045, 0.15, -1.2, TAIL]], 0xff7a1e, 0.12));
      },
      piv: [[0, 0, 0], [-0.13, 0.5, -0.03], [0.13, 0.5, -0.03], [-0.12, 0.6, 0.16], [0.12, 0.6, 0.16], [0, 0.85, 0.24], [0, 0.58, -0.24], [0, 0.89, 0.27]],
      gait: [1.05, 0.5, 0.1, 0.05], gait2: [0.75, 0.5, 0.5, 0.7]
    },
    { // brute: a red rhino-beetle with fists like wrecking balls
      name: 'brute', cap: 40, rough: 0.32,
      make: function () {
        const R1 = 0xd8402a, R2 = 0x7d1a1c, SK = 0xe8a070, DK = 0x2f2733, WH = 0xfff1d2;
        const skin = S.crowd([
          B(0, 0.54, -0.02, 0.35, 0.34, 0.3, { col: R1 }), B(0, 0.45, 0.14, 0.25, 0.26, 0.18, { col: SK, k: 0.06 }), B(0, 0.86, -0.1, 0.3, 0.2, 0.24, { col: R2 }),
          B(0, 0.8, 0.24, 0.2, 0.17, 0.18, { bone: HEAD, col: R1 }), B(0, 0.68, 0.33, 0.18, 0.085, 0.13, { bone: JAW, col: SK, k: 0.05 })
        ].concat(S.pair([
          B(0.33, 0.8, -0.03, 0.21, 0.2, 0.21, { col: R2 }), Lm(0.42, 0.74, 0.02, 0.53, 0.4, 0.15, 0.13, 0.115, { bone: ARM_R, col: R1 }), B(0.55, 0.27, 0.19, 0.17, 0.16, 0.175, { bone: ARM_R, col: DK, k: 0.05 }),
          Lm(0.17, 0.33, 0, 0.2, 0.12, 0.02, 0.16, 0.13, { bone: LEG_R, col: R1 }), B(0.205, 0.07, 0.08, 0.14, 0.08, 0.18, { bone: LEG_R, col: DK, k: 0.05 })
        ], { 2: 1, 4: 3 })), { cell: CELL * 0.9 });
        const l = [{ g: skin, keep: true }].concat(eye(0.105, 0.87, 0.385, 0.042, 0xffb31a));
        l.push(at(HEAD, cone(0.085, 0.42, 8), 0, 1.02, 0.44, WH, { rx: 0.75 }), at(HEAD, cone(0.05, 0.18, 7), 0, 0.99, 0.26, WH, { rx: 0.2 }));
        mirror(function (s) {
          l.push(at(JAW, cone(0.034, 0.16, 6), s * 0.11, 0.78, 0.43, WH, { rx: 0.25, rz: -s * 0.2 }), at(0, cone(0.075, 0.25, 6), s * 0.42, 1.02, -0.05, WH, { rz: -s * 0.6 }), at(0, cone(0.06, 0.2, 6), s * 0.27, 1.06, -0.12, WH, { rz: -s * 0.25, rx: -0.3 }));
          for (let i = 0; i < 3; i++) l.push(at(s < 0 ? ARM_L : ARM_R, cone(0.035, 0.09, 5), s * (0.48 + i * 0.07), 0.29, 0.36, WH, { rx: 1.5 }));
          return [];
        });
        return l;
      },
      piv: [[0, 0, 0], [-0.18, 0.36, 0], [0.18, 0.36, 0], [-0.4, 0.78, 0], [0.4, 0.78, 0], [0, 0.74, 0.1], [0, 0, 0], [0, 0.72, 0.16]],
      gait: [0.55, 0.4, 0.05, 0.1], gait2: [0, 0.3, 0.3, 1.3]
    },
    { // bloater: a toad blown up like a bomb, glowing where the skin is thinnest
      name: 'bloater', cap: 60, rough: 0.25,
      make: function () {
        const O1 = 0xf07a18, O2 = 0xa8380f, YE = 0xffd257, l = [
          B(0, 0.54, 0, 0.46, 0.43, 0.43, { col: O1 }), B(0, 0.42, 0.2, 0.32, 0.28, 0.27, { col: YE, k: 0.1 }), B(0, 0.6, 0.36, 0.3, 0.045, 0.12, { col: 0x3a0d08, k: 0.03, cut: true })
        ].concat(S.pair([
          B(0.19, 0.95, 0.17, 0.115, 0.115, 0.11, { col: O2, bone: HEAD, k: 0.06 }), Lm(0.24, 0.22, 0.04, 0.3, 0.07, 0.08, 0.12, 0.1, { bone: LEG_R, col: O2 }), B(0.31, 0.045, 0.15, 0.11, 0.05, 0.14, { bone: LEG_R, col: O2 }),
          Lm(0.42, 0.52, 0.14, 0.52, 0.4, 0.24, 0.06, 0.05, { bone: ARM_R, col: O2 })
        ], { 2: 1, 4: 3 }));
        [[0.3, 0.78, -0.18, 0.11], [-0.26, 0.84, -0.12, 0.1], [0.02, 0.9, -0.24, 0.12], [-0.4, 0.55, -0.16, 0.1], [0.4, 0.5, -0.12, 0.09], [0.12, 0.62, -0.42, 0.11], [-0.18, 0.55, -0.4, 0.1], [-0.36, 0.72, 0.16, 0.07], [0.37, 0.7, 0.17, 0.07]].forEach(function (q) { l.push(B(q[0], q[1], q[2], q[3], q[3], q[3], { col: 0xff5a10, glow: 1, k: 0.05 })); });
        return [{ g: S.crowd(l, { cell: CELL }), keep: true }].concat(eye(0.19, 0.99, 0.265, 0.055, 0xfff07a));
      },
      piv: [[0, 0, 0], [-0.25, 0.22, 0], [0.25, 0.22, 0], [-0.42, 0.52, 0.14], [0.42, 0.52, 0.14], [0, 0.85, 0.1], [0, 0, 0], [0, 0, 0]],
      gait: [0.7, 0.5, 0.09, 0.03], gait2: [0, 0, 0.1, 0.8], gait3: [0, 0.026, 0, 0]
    },
    { // bulwark: a hermit crab that pushes a slab of shell in front of it
      name: 'bulwark', cap: 60,
      make: function () {
        const T1 = 0x2ba39a, T2 = 0x14595e, CR = 0xf5dfb0, l = [
          B(0, 0.42, -0.08, 0.3, 0.27, 0.27, { col: T1 }), B(0, 0.72, -0.2, 0.25, 0.27, 0.24, { col: 0xb8593a, k: 0.05 }), B(0, 0.92, -0.28, 0.16, 0.17, 0.15, { col: 0xd98250, k: 0.05 }), B(0, 1.06, -0.36, 0.08, 0.1, 0.08, { col: 0xf0b070, k: 0.05 }), B(0, 0.36, 0.1, 0.2, 0.15, 0.13, { col: CR, k: 0.05 })
        ].concat(S.pair([
          Lm(0.1, 0.55, 0.1, 0.13, 0.82, 0.15, 0.035, 0.03, { bone: HEAD, col: T1 }), Lm(0.2, 0.3, 0, 0.27, 0.07, 0.04, 0.09, 0.06, { bone: LEG_R, col: T2 }), Lm(0.24, 0.3, -0.16, 0.34, 0.06, -0.24, 0.07, 0.045, { bone: LEG_L, col: T2 }), Lm(0.27, 0.48, 0.06, 0.32, 0.46, 0.28, 0.09, 0.11, { bone: ARM_R, col: T1 })
        ], { 2: 1, 1: 2, 4: 3 }));
        return [{ g: S.crowd(l, { cell: CELL }), keep: true }].concat(eye(0.13, 0.86, 0.17, 0.058, 0xffe14a));
      },
      piv: [[0, 0, 0], [-0.2, 0.3, 0], [0.2, 0.3, 0], [-0.27, 0.48, 0.06], [0.27, 0.48, 0.06], [0, 0.55, 0.05], [0, 0, 0], [0, 0, 0]],
      gait: [0.6, 0.05, 0.03, 0.02], gait2: [0, 0, 0.3, 0.2]
    },
    { // spitter: half squid, half cannon
      name: 'spitter', cap: 60, rough: 0.22,
      make: function () {
        const M1 = 0xd83a86, M2 = 0x7a1a66, LI = 0xb6ff3a, l = [
          B(0, 0.42, 0, 0.18, 0.24, 0.17, { col: M1 }), B(0, 0.86, -0.06, 0.26, 0.29, 0.27, { bone: HEAD, col: M1 }), B(0, 1.1, -0.2, 0.15, 0.18, 0.17, { bone: HEAD, col: M2 }),
          Lm(0, 0.82, 0.14, 0, 0.88, 0.42, 0.12, 0.155, { bone: HEAD, col: M2, k: 0.08 }), B(0, 0.89, 0.54, 0.115, 0.115, 0.12, { bone: HEAD, col: LI, glow: 0.9, k: 0.02, cut: true })
        ].concat(S.pair([
          Lm(0.1, 0.28, 0.05, 0.22, 0.05, 0.16, 0.08, 0.03, { bone: LEG_R, col: M2 }), Lm(0.1, 0.28, -0.05, 0.2, 0.05, -0.2, 0.08, 0.03, { bone: LEG_L, col: M2 }), Lm(0.15, 0.52, 0.02, 0.34, 0.42, 0.1, 0.055, 0.025, { bone: ARM_R, col: M1 }),
          B(0.2, 0.98, -0.12, 0.05, 0.05, 0.05, { bone: HEAD, col: LI, glow: 0.8, k: 0.02 }), B(0.24, 0.82, -0.12, 0.045, 0.045, 0.045, { bone: HEAD, col: LI, glow: 0.8, k: 0.02 })
        ], { 2: 1, 1: 2, 4: 3 }));
        return [{ g: S.crowd(l, { cell: CELL }), keep: true }].concat(eye(0.17, 1.0, 0.15, 0.05, 0xfff6a8));
      },
      piv: [[0, 0, 0], [-0.1, 0.3, 0], [0.1, 0.3, 0], [-0.15, 0.52, 0.02], [0.15, 0.52, 0.02], [0, 0.62, 0], [0, 0, 0], [0, 0, 0]],
      gait: [0.6, 0.6, 0.07, 0.05], gait2: [0, 0, 0.25, -0.5]
    }
  ];

  // The slab of shell a bulwark hides behind, and what it breaks into.
  function shieldGeo() {
    const p = [B(0, 0.52, 0.42, 0.5, 0.52, 0.11, { col: 0xe6cf9c })];
    for (let i = 0; i < 9; i++) { const a = (i / 8 - 0.5) * 3.9; p.push(Lm(0, 0.2, 0.5, Math.sin(a) * 0.46, 0.2 + Math.max(-0.1, Math.cos(a) * 0.78), 0.45, 0.035, 0.05, { col: i % 2 ? 0xc4552c : 0xf4e6c2, k: 0.05 })); }     // fluted like a scallop
    p.push(B(0, 0.52, 0.18, 0.44, 0.46, 0.16, { cut: true, col: 0x8a7a5e, k: 0.03 }));
    const l = [{ g: S.crowd(p, { cell: CELL }), keep: true }];
    for (let i = -2; i <= 2; i++) l.push(at(0, cone(0.05, 0.2, 5), i * 0.18, 1.02 - Math.abs(i) * 0.06, 0.44, 0xfff4da, { rz: -i * 0.24 }));
    l.push(at(0, cone(0.075, 0.3, 6), 0, 0.5, 0.62, 0xfff4da, { rx: Math.PI / 2 }), at(0, cone(0.05, 0.2, 6), -0.24, 0.62, 0.56, 0xfff4da, { rx: Math.PI / 2 }), at(0, cone(0.05, 0.2, 6), 0.24, 0.62, 0.56, 0xfff4da, { rx: Math.PI / 2 }));
    return X.merge(l, true);
  }

  // ---------- set-up ----------

  C.init = function (scene) {
    C.squad = new Flock(C.soldierGeo(BB.SKINS[0].look), C.SOLDIER, 420);
    scene.add(C.squad.mesh);
    const all = function (part) { return KIND.map(function (k) { const f = new Flock(X.merge(k.make(), true), k, Math.ceil(k.cap * part * (LITE ? 0.7 : 1))); scene.add(f.mesh); return f; }); };
    C.foes = all(1);
    fine = 0.6; CELL *= 1.8;
    C.far = all(1);
    fine = 1; CELL /= 1.8;
    C.shield = new Flock(shieldGeo(), { piv: [], gait: [0, 0, 0, 0], gait2: [0, 0, 0, 0], rough: 0.4 }, 60);
    scene.add(C.shield.mesh);
    C.all = C.foes.concat(C.far, [C.squad, C.shield]);
  };
  C.begin = function () { C.all.forEach(function (f) { f.begin(); }); };
  C.end = function () { C.all.forEach(function (f) { f.end(); }); };
  // one monster; dist = how far from the squad, which decides how finely it is modelled
  C.foe = function (type, dist, x, y, z, s, yaw, ph, run, act, flash, gone, tilt, squash, r, g, b, st) {
    (dist > 34 ? C.far : C.foes)[type].add(x, y, z, s, yaw, ph, run, act, flash, gone, tilt, squash, r, g, b, st);
  };
  // the squad wears another uniform; gold = made of solid metal
  C.wear = function (skin) {
    if (C.worn === skin.id) return;
    C.worn = skin.id;
    const old = C.squad.shape;
    C.squad.setGeo(C.soldierGeo(skin.look));
    old.dispose();
    C.squadState = skin.gold ? C.GOLD : C.PLAIN;
  };
  C.squadState = 0;
})(window.BB);
