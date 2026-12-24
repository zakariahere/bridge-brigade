// Effects: fire, smoke, sparks, tracers, lightning, scorch marks, flying debris, the light that
// explosions throw on their surroundings, and the numbers that pop out of things.
//
// Particles never get touched again after birth. Their starting point, speed, drag and gravity go
// into a ring buffer once, and the vertex shader works out where each one is right now from the
// clock alone. Thousands can be in the air and JavaScript only pays for the new ones.
(function (BB) {
  'use strict';
  if (!window.THREE) return;

  const X = BB.Gfx, U = X.U, LITE = X.lite, F = BB.FX = {}, rand = BB.rand;
  const TAU = Math.PI * 2;
  let scene, time = 0;
  const uT = { value: 0 }, uLitA = { value: new THREE.Color(1, 1, 1) }, uLitB = { value: new THREE.Color(0.3, 0.3, 0.35) };
  F.meshes = [];
  F.noMirror = [];

  // One quad per instance, drawn in a single call. layout = { attribute name: how many numbers }.
  function Batch(cap, layout, mat, order) {
    let stride = 0; for (const k in layout) stride += layout[k];
    const g = new THREE.InstancedBufferGeometry(), a = this.a = new Float32Array(cap * stride), buf = this.buf = new THREE.InstancedInterleavedBuffer(a, stride, 1);
    buf.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    let at = 0; for (const k in layout) { g.setAttribute(k, new THREE.InterleavedBufferAttribute(buf, layout[k], at)); at += layout[k]; }
    this.cap = cap; this.stride = stride; this.n = 0; this.g = g;
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = order;
    g.instanceCount = 0;
    scene.add(this.mesh); F.meshes.push(this.mesh);
  }
  // for batches that are written afresh every frame
  Batch.prototype.flush = function () {
    this.g.instanceCount = this.n; this.mesh.visible = this.n > 0;
    if (this.n) { this.buf.updateRange.offset = 0; this.buf.updateRange.count = this.n * this.stride; this.buf.needsUpdate = true; }
    this.n = 0;
  };

  // Colours leave these shaders already multiplied by how solid they are. Solid = 0 adds pure light,
  // solid = 1 covers what is behind, and fire is allowed to be a bit of both.
  function shader(o) {
    const m = new THREE.ShaderMaterial({
      uniforms: Object.assign(THREE.UniformsUtils.clone(THREE.UniformsLib.fog), { uT: uT, uTime: U.uTime, uLitA: uLitA, uLitB: uLitB, uFogSun: U.uFogSun, uFogSunCol: U.uFogSunCol, uMist: U.uMist, tNoise: U.tNoise }, o.uniforms),
      vertexShader: '#include <fog_pars_fragment>\nuniform float uT; uniform float uTime; varying vec4 vHz; varying vec2 vUv;\n' + o.vs,
      fragmentShader: X.NOISE + '\nuniform float uT; uniform float uTime; uniform vec3 uLitA; uniform vec3 uLitB; varying vec4 vHz; varying vec2 vUv;\n' + o.fs,
      transparent: true, depthWrite: false, fog: true, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation
    });
    if (o.offset) { m.polygonOffset = true; m.polygonOffsetFactor = -3; m.polygonOffsetUnits = -3; }
    return m;
  }
  F.Batch = Batch; F.shader = shader;
  const HAZE = F.HAZE = 'vFogW = p; vHz = bbHaze(p);';
  const END = F.END = '  col = mix(col, vHz.rgb * solid, vHz.a) * a; gl_FragColor = vec4(col, a * solid);\n' + X.OUT + '\n}';

  // ---------- particles ----------

  const GLOW = F.GLOW = 0, SPARK = F.SPARK = 1, SMOKE = F.SMOKE = 2, FIRE = F.FIRE = 3, PAPER = F.PAPER = 4, DROP = F.DROP = 5, FLARE = F.FLARE = 6, RINGLET = F.RINGLET = 7;
  const PCAP = LITE ? 2600 : 7000, PS = 20;
  let parts, pHead = 0, pLo = 0, pWrap = false, pUntil = 0;

  function makeParticles() {
    parts = new Batch(PCAP, { aP: 4, aV: 4, aC: 4, aS: 4, aR: 4 }, shader({
      vs: [
        'attribute vec4 aP; attribute vec4 aV; attribute vec4 aC; attribute vec4 aS; attribute vec4 aR;',
        'varying vec4 vC; varying vec3 vK;',
        'void main() {',
        '  float t = uT - aP.w, k = t / aV.w; vUv = position.xy; vC = aC; vK = vec3(k, aR.w, t);',
        '  if (t < 0.0 || k >= 1.0) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); vHz = vec4(0.0); vFogW = vec3(0.0); return; }',
        '  float dr = aS.w, e = dr > 0.01 ? (1.0 - exp(-dr * t)) / dr : t;',
        '  vec3 p = aP.xyz + aV.xyz * e, v = aV.xyz * exp(-dr * t);',
        '  p.y -= dr > 0.01 ? aS.z * (t - e) / dr : 0.5 * aS.z * t * t; v.y -= aS.z * e;',
        '  if (aS.z > 1.0 && abs(p.x) < 6.9) p.y = max(p.y, 0.05);',                                      // things come to rest on the road
        '  float s = mix(aS.x, aS.y, 1.0 - (1.0 - k) * (1.0 - k)) * 0.5; vec2 q = position.xy;',
        '  vec4 mv = viewMatrix * vec4(p, 1.0);',
        '  if (aR.z > 0.0) { vec2 d = (viewMatrix * vec4(v, 0.0)).xy; float l = length(d); d = l > 0.001 ? d / l : vec2(0.0, 1.0); mv.xy += (d * q.y * (1.0 + l * aR.z / max(s, 0.01) * 0.02) + vec2(-d.y, d.x) * q.x) * s; }',
        '  else { float a = aR.x + aR.y * t, c = cos(a), n = sin(a); if (aC.w > 3.5 && aC.w < 4.5) q.x *= cos(a * 2.3 + aR.w * 9.0); mv.xy += mat2(c, n, -n, c) * q * s; }',
        '  ' + HAZE,
        '  gl_Position = projectionMatrix * mv;',
        '}'
      ].join('\n'),
      fs: [
        'varying vec4 vC; varying vec3 vK;',
        'void main() {',
        '  float r = length(vUv), k = vK.x, a, solid = 0.0; vec3 col = vC.rgb; int kind = int(vC.w + 0.5);',
        '  if (kind == 0) { a = max(1.0 - r, 0.0); a = a * a * (1.0 - k); }',
        '  else if (kind == 1) { a = max(1.0 - r, 0.0); a = a * a * a * 3.4 * (1.0 - k * k); col += dot(col, vec3(0.33)) * a * 0.25; }',
        '  else if (kind == 2) {',
        '    float n = vn(vUv * 1.7 + vK.y * 40.0 + k * 0.7) * 0.62 + vn(vUv * 4.1 - vK.y * 17.0) * 0.38;',
        '    a = smoothstep(1.0, 0.25, r + (n - 0.5) * 1.05) * smoothstep(0.0, 0.08, k) * (1.0 - smoothstep(0.35, 1.0, k)); solid = 1.0;',
        '    col *= mix(uLitB, uLitA, clamp(vUv.y * 0.42 + 0.45 + (n - 0.5) * 1.2, 0.0, 1.0));',
        '    a *= 0.82;',
        '  }',
        '  else if (kind == 3) {',
        '    float n = vn(vUv * 1.5 + vec2(vK.y * 40.0, -vK.z * 1.6)) * 0.6 + vn(vUv * 3.7 + vec2(vK.y * 11.0, -vK.z * 3.1)) * 0.4;',
        '    float body = smoothstep(1.0, 0.1, r + (n - 0.42) * (0.9 + k * 1.1)); a = body * smoothstep(1.0, 0.72, k);',
        '    float heat = clamp(pow(1.0 - k, 0.8) * 1.06 - r * 0.5 + (n - 0.5) * 1.05, 0.0, 1.0);',
        // soot, a deep glow, flame, and white only at the very heart; it covers what is behind it, or ten puffs would add up to a white blot
        '    vec3 fire = vC.rgb; col = mix(vec3(0.03, 0.018, 0.016), fire * vec3(0.75, 0.5, 0.5), smoothstep(0.1, 0.26, heat));',
        '    col = mix(col, fire * 2.3, smoothstep(0.24, 0.5, heat)); col = mix(col, fire * 2.1 + vec3(0.8, 0.6, 0.08), smoothstep(0.52, 0.84, heat)); col += vec3(2.4, 2.0, 1.3) * smoothstep(0.86, 1.0, heat);',
        '    solid = 0.72 + 0.24 * k;',
        '  }',
        '  else if (kind == 4) { a = 1.0 - smoothstep(0.85, 1.0, k); solid = 1.0; col *= 0.65 + 0.5 * abs(sin(vK.z * 7.0 + vK.y * 30.0)); }',
        '  else if (kind == 5) { a = smoothstep(1.0, 0.55, r) * (1.0 - k * k); solid = 0.75; col *= mix(uLitB, uLitA, clamp(0.5 + vUv.y * 0.6, 0.0, 1.0)) * 1.15; }',
        '  else if (kind == 6) { vec2 q = abs(vUv); a = pow(max(1.0 - r, 0.0), 3.0) + max(0.0, 1.0 - q.x * 9.0 - q.y) + max(0.0, 1.0 - q.y * 9.0 - q.x); a *= 1.0 - k; }',
        '  else { float w = 0.16 * (1.0 - k) + 0.02; a = smoothstep(w, 0.0, abs(r - 0.82)) * (1.0 - k); }',
        '  if (a <= 0.002) discard;',
        END
      ].join('\n')
    }), 12);
  }

  // kind, where, speed, seconds it lives, size at birth and at death, colour, fall, drag, spin, stretch along its path
  function emit(kind, x, y, z, vx, vy, vz, life, s0, s1, r, g, b, grav, drag, spin, stretch, delay) {
    const a = parts.a, i = pHead * PS;
    a[i] = x; a[i + 1] = y; a[i + 2] = z; a[i + 3] = time + (delay || 0);
    a[i + 4] = vx; a[i + 5] = vy; a[i + 6] = vz; a[i + 7] = life;
    a[i + 8] = r; a[i + 9] = g; a[i + 10] = b; a[i + 11] = kind;
    a[i + 12] = s0; a[i + 13] = s1; a[i + 14] = grav || 0; a[i + 15] = drag || 0;
    a[i + 16] = Math.random() * TAU; a[i + 17] = spin || 0; a[i + 18] = stretch || 0; a[i + 19] = Math.random();
    pUntil = Math.max(pUntil, time + life + (delay || 0));
    if (++pHead >= PCAP) { pHead = 0; pWrap = true; }
  }
  F.emit = emit;

  function flushParticles() {
    const on = time < pUntil;
    parts.mesh.visible = on; parts.g.instanceCount = on ? PCAP : 0;
    if (pHead === pLo && !pWrap) return;
    const r = parts.buf.updateRange;
    if (pWrap) { r.offset = 0; r.count = PCAP * PS; } else { r.offset = pLo * PS; r.count = (pHead - pLo) * PS; }
    parts.buf.needsUpdate = true;
    pLo = pHead; pWrap = false;
  }

  // ---------- lines: tracers, lasers, lightning ----------

  let lines;
  const LCAP = LITE ? 900 : 1700, TRACER = F.TRACER = 0, LASER = F.LASER = 1, BOLT = F.BOLT = 2, BREATH = F.BREATH = 3;
  function makeLines() {
    lines = new Batch(LCAP, { aA: 4, aB: 4, aC: 4 }, shader({
      vs: [
        'attribute vec4 aA; attribute vec4 aB; attribute vec4 aC; varying vec4 vC; varying float vL;',
        'void main() {',
        '  vec3 a = (viewMatrix * vec4(aA.xyz, 1.0)).xyz, b = (viewMatrix * vec4(aB.xyz, 1.0)).xyz, d = b - a; float l = max(length(d), 0.001); d /= l;',
        '  vec3 s = cross(d, normalize(a + b)); s /= max(length(s), 0.001); float v = position.y * 0.5 + 0.5;',
        '  vec3 mv = mix(a, b, v) + s * position.x * aA.w + d * position.y * aA.w * 0.5;',
        '  vUv = vec2(position.x, v); vC = aC; vL = l / aA.w;',
        '  vec3 p = mix(aA.xyz, aB.xyz, v); ' + HAZE,
        '  vC.w = aB.w;',
        '  vC.rgb *= aC.w;',
        '  gl_Position = projectionMatrix * vec4(mv, 1.0);',
        '}'
      ].join('\n'),
      fs: [
        'varying vec4 vC; varying float vL;',
        'void main() {',
        '  float x = abs(vUv.x), v = vUv.y, solid = 0.0, a; vec3 col = vC.rgb;',
        '  float core = smoothstep(0.34, 0.12, x), halo = (1.0 - x) * (1.0 - x) * 0.32;',
        '  if (vC.w < 0.5) {',                         // a round: a fat drop of light, white-hot at the nose, with a tail
        '    float w = mix(0.12, 0.6, v), body = smoothstep(w, w * 0.62, x) * smoothstep(0.0, 0.35, v) * smoothstep(1.0, 0.95, v), hot = smoothstep(w * 0.5, 0.0, x) * smoothstep(0.6, 1.0, v);',
        '    halo *= 1.5 * v * v; a = body + halo * (1.0 - body); solid = body * 0.9 / max(a, 0.001); col = mix(col, vec3(3.0, 2.7, 2.2), hot * 0.7);',
        '  }',
        '  else if (vC.w < 1.5) { a = core * 1.4 + halo; col = mix(col, vec3(dot(col, vec3(0.5))), core * 0.55); }',
        '  else if (vC.w < 2.5) { a = smoothstep(0.24, 0.06, x) * 1.6 + halo * 1.2; col = mix(col, vec3(dot(col, vec3(0.6))), smoothstep(0.24, 0.06, x) * 0.6); }',
        '  else {',                                    // breath: a white-hot core in a rolling sleeve of fire
        '    float s = v * vL, n = vn(vec2(vUv.x * 2.2 + 5.0, s * 1.1 - uTime * 17.0)) * 0.6 + vn(vec2(vUv.x * 5.0, s * 2.7 - uTime * 29.0)) * 0.4, w = x + (n - 0.5) * 0.75, h = smoothstep(0.42, 0.05, w);',
        '    a = smoothstep(0.95, 0.35, w) * smoothstep(0.0, 0.05, v); solid = 0.45 * a; col = col * (0.5 + 1.3 * n) * (1.0 - h) + (vec3(dot(col, vec3(0.5))) + col) * h * 1.3;',
        '  }',
        '  if (a <= 0.002) discard;',
        END
      ].join('\n')
    }), 11);
  }
  function line(kind, ax, ay, az, bx, by, bz, w, r, g, b, k) {
    if (lines.n >= LCAP) return;
    const a = lines.a, i = lines.n++ * 12;
    a[i] = ax; a[i + 1] = ay; a[i + 2] = az; a[i + 3] = w; a[i + 4] = bx; a[i + 5] = by; a[i + 6] = bz; a[i + 7] = kind;
    a[i + 8] = r; a[i + 9] = g; a[i + 10] = b; a[i + 11] = k === undefined ? 1 : k;
  }
  F.line = line;

  // Balls of fire (0), plasma (1) and plain light (2) that go wherever they are told, every frame.
  let orbs;
  const OCAP = 90;
  function makeOrbs() {
    orbs = new Batch(OCAP, { aA: 4, aB: 4 }, shader({
      vs: [
        'attribute vec4 aA; attribute vec4 aB; varying vec4 vC;',
        'void main() {',
        '  vec3 p = aA.xyz; vec4 mv = viewMatrix * vec4(p, 1.0); mv.xy += position.xy * aA.w; vUv = position.xy; vC = aB; ' + HAZE,
        '  gl_Position = projectionMatrix * mv;',
        '}'
      ].join('\n'),
      fs: [
        'varying vec4 vC;',
        'void main() {',
        '  float r = length(vUv), a, solid = 0.0; vec3 col = vC.rgb;',
        '  if (r > 1.0) discard;',
        '  if (vC.w < 0.5) {',
        '    float n = vn(vUv * 2.6 + vec2(uTime * 2.0, uTime * 5.0)) * 0.6 + vn(vUv * 6.0 - uTime * 4.0) * 0.4, b = smoothstep(0.98, 0.42, r + (n - 0.5) * 0.7), h = clamp(1.15 - r * 1.5 + (n - 0.5) * 0.9, 0.0, 1.0);',
        '    a = b; solid = 0.8; col = mix(col * 0.4, col * 1.1 + vec3(1.1, 0.85, 0.45) * h * h, h);',
        '  } else if (vC.w < 1.5) {',
        '    float n = vn(vUv * 3.0 + uTime * 6.0), b = smoothstep(0.62, 0.5, r + (n - 0.5) * 0.16); a = b + (1.0 - r) * (1.0 - r) * 0.5; solid = b; col *= mix(0.6, 1.5, smoothstep(0.5, 0.0, length(vUv - vec2(-0.16, 0.2))));',
        '  } else { a = (1.0 - r) * (1.0 - r); }',
        END
      ].join('\n')
    }), 13);
  }
  F.orb = function (kind, x, y, z, size, r, g, b) {
    if (orbs.n >= OCAP) return;
    const a = orbs.a, i = orbs.n++ * 8;
    a[i] = x; a[i + 1] = y; a[i + 2] = z; a[i + 3] = size; a[i + 4] = r; a[i + 5] = g; a[i + 6] = b; a[i + 7] = kind;
  };

  // Lightning between two points: a jagged path that is drawn afresh every frame it lives.
  const arcs = [];
  F.arc = function (ax, ay, az, bx, by, bz, r, g, b, life, w, wild) {
    if (arcs.length < 60) arcs.push({ ax: ax, ay: ay, az: az, bx: bx, by: by, bz: bz, r: r, g: g, b: b, t: 0, life: life || 0.16, w: w || 0.16, wild: wild === undefined ? 1 : wild });
  };
  function drawArcs(dt) {
    for (let i = arcs.length - 1; i >= 0; i--) {
      const c = arcs[i]; c.t += dt;
      if (c.t >= c.life) { arcs[i] = arcs[arcs.length - 1]; arcs.pop(); continue; }
      const len = Math.hypot(c.bx - c.ax, c.by - c.ay, c.bz - c.az), n = BB.clamp(Math.round(len / 0.9), 3, 14), k = 1 - c.t / c.life, j = Math.min(0.9, len * 0.09) * c.wild;
      let px = c.ax, py = c.ay, pz = c.az;
      for (let s = 1; s <= n; s++) {
        const u = s / n, e = s === n ? 0 : j, x = BB.lerp(c.ax, c.bx, u) + rand(-e, e), y = BB.lerp(c.ay, c.by, u) + rand(-e, e), z = BB.lerp(c.az, c.bz, u) + rand(-e, e);
        line(BOLT, px, py, pz, x, y, z, c.w * (0.7 + 0.5 * k), c.r, c.g, c.b, 0.35 + k);
        if (s > 1 && s < n && Math.random() < 0.22) line(BOLT, x, y, z, x + rand(-1, 1) * j * 2.4, y + rand(-1, 1) * j * 2.4, z + rand(-1, 1) * j * 2.4, c.w * 0.5, c.r, c.g, c.b, 0.3 * k);
        px = x; py = y; pz = z;
      }
    }
  }

  // ---------- marks on the road ----------

  const MARK = F.MARK = { scorch: 0, ring: 1, circle: 2, rect: 3, goo: 4, pool: 5, ice: 6, lane: 7 };
  const MCAP = 220, stamps = [];
  let marks;
  function makeMarks() {
    marks = new Batch(MCAP, { aA: 4, aB: 4, aC: 4 }, shader({
      offset: true,
      vs: [
        'attribute vec4 aA; attribute vec4 aB; attribute vec4 aC; varying vec4 vC; varying vec4 vM; varying vec2 vSz;',
        'void main() {',
        '  float c = cos(aB.w), s = sin(aB.w); vUv = position.xy; vC = aC; vM = aB; vSz = vec2(aA.w, abs(aB.z));',
        '  vec2 q = position.xy * vSz; vec3 p = vec3(aA.x + c * q.x - s * q.y, aA.y, aA.z - s * q.x - c * q.y);',
        '  ' + HAZE,
        '  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);',
        '}'
      ].join('\n'),
      fs: [
        'varying vec4 vC; varying vec4 vM; varying vec2 vSz;',
        'void main() {',
        '  float r = length(vUv), k = vM.y, a = 0.0, solid = 0.0; vec3 col = vC.rgb; int kind = int(vM.x + 0.5); vec2 m = vUv * vSz;',
        '  if (kind == 0) {',
        '    float n = vn(m * 1.6 + vC.r * 9.0) * 0.6 + vn(m * 4.2) * 0.4, d = smoothstep(1.0, 0.2, r + (n - 0.5) * 0.9); a = d * (1.0 - smoothstep(0.6, 1.0, k)); solid = 0.8;',
        '    float ember = smoothstep(0.55, 0.8, vn(m * 5.0)) * smoothstep(0.35, 0.0, k) * d; col = vec3(0.012, 0.01, 0.012) + vec3(3.4, 0.6, 0.05) * ember;',
        '  } else if (kind == 1) {',
        '    float g = 1.0 - (1.0 - k) * (1.0 - k) * (1.0 - k), d = r - g * 0.96; a = (smoothstep(0.035, 0.0, abs(d)) + smoothstep(-0.34, 0.0, d) * step(d, 0.0) * 0.42) * (1.0 - k) * (1.0 - k);',
        '  } else if (kind == 2 || kind == 3) {',
        '    vec2 e = vSz * (1.0 - abs(vUv)); float d = kind == 2 ? (1.0 - r) * vSz.x : min(e.x, e.y); if (d < 0.0) discard;',
        '    float line = smoothstep(0.16, 0.1, d), stripe = smoothstep(0.42, 0.5, abs(fract((m.x + m.y) * 0.62 - uTime * 0.9) - 0.5) * 2.0);',
        '    float fill = kind == 2 ? step(r, k) : step(-vUv.y * 0.5 + 0.5, k); float pulse = 0.75 + 0.25 * sin(uTime * (10.0 + 24.0 * k));',
        '    a = vC.w * min(line * 1.2 + (stripe * 0.34 + 0.2 + fill * 0.36) * pulse, 1.15); solid = mix(0.95, 0.8, line); col *= mix(0.2 + 0.16 * stripe, 1.0, line);',
        '  } else if (kind == 4) {',
        '    float n = vn(m * 1.7 + vC.g * 5.0) * 0.7 + vn(m * 5.0 + uTime * 0.6) * 0.3, d = r + (n - 0.5) * 0.7; a = smoothstep(0.86, 0.74, d) * (1.0 - smoothstep(0.7, 1.0, k)); solid = 0.8; col *= 0.5 + 1.1 * smoothstep(0.6, 0.78, d) + smoothstep(0.72, 0.8, vn(m * 4.0 - uTime * 0.5)) * 1.5;',
        '  } else if (kind == 5) { a = max(1.0 - r, 0.0); a = a * a * vC.w; }',
        '  else if (kind == 6) {',
        '    float n = vn(m * 1.3) * 0.65 + vn(m * 3.4) * 0.35, d = smoothstep(1.0, 0.6, r + (n - 0.5) * 0.7), cr = pow(1.0 - abs(2.0 * vn(m * 2.2 + 3.0) - 1.0), 14.0); a = d * (1.0 - smoothstep(0.75, 1.0, k)) * 0.75; solid = 0.85; col = mix(col * (0.55 + n * 0.5), vec3(1.6, 1.9, 2.1), cr);',
        '  } else {',                                                                                        // a lane with arrows running up it
        '    float ar = fract((m.y - abs(m.x) * 0.8) * 0.42 - uTime * 1.6), e = smoothstep(0.0, 0.5, vSz.x * (1.0 - abs(vUv.x))); a = vC.w * (smoothstep(0.5, 0.56, ar) * smoothstep(1.0, 0.92, ar) * 0.7 + 0.16) * e * (1.0 - vUv.y * vUv.y);',
        '  }',
        '  if (a <= 0.002) discard;',
        END
      ].join('\n')
    }), 2);
  }
  // kind, centre, half width, half length, colour, solidity, progress 0..1, turn
  function mark(kind, x, z, hw, hl, r, g, b, a, k, turn, y) {
    if (marks.n >= MCAP) return;
    const q = marks.a, i = marks.n++ * 12;
    q[i] = x; q[i + 1] = y || 0.03; q[i + 2] = z; q[i + 3] = hw; q[i + 4] = kind; q[i + 5] = k || 0; q[i + 6] = hl; q[i + 7] = turn || 0;
    q[i + 8] = r; q[i + 9] = g; q[i + 10] = b; q[i + 11] = a === undefined ? 1 : a;
  }
  F.mark = mark;
  // a mark that looks after itself for life seconds
  F.stamp = function (kind, x, z, size, r, g, b, life, delay) {
    if (stamps.length > 110) stamps.shift();
    stamps.push({ kind: kind, x: x, z: z, s: size, r: r, g: g, b: b, t: -(delay || 0), life: life, a: Math.random() * TAU });
  };
  function drawStamps(dt) {
    for (let i = 0; i < stamps.length; i++) {
      const s = stamps[i]; s.t += dt;
      if (s.t >= s.life) { stamps.splice(i--, 1); continue; }
      if (s.t >= 0) mark(s.kind, s.x, s.z, s.s, s.s, s.r, s.g, s.b, 1, s.t / s.life, s.a, s.kind === MARK.ring ? 0.06 : 0.02 + (i % 9) * 0.0012);
    }
  }

  // ---------- light thrown on the surroundings ----------

  const glows = [], once = [];
  F.light = function (x, y, z, reach, r, g, b, life) { if (glows.length > 40) glows.shift(); glows.push({ x: x, y: y, z: z, q: reach, r: r, g: g, b: b, t: 0, life: life || 0.4 }); };
  F.shine = function (x, y, z, reach, r, g, b) { once.push({ x: x, y: y, z: z, q: reach, r: r, g: g, b: b, t: 0, life: 0 }); };       // for this frame only
  function drawLights(dt) {
    const all = once.slice(); once.length = 0;
    for (let i = glows.length - 1; i >= 0; i--) { const l = glows[i]; l.t += dt; if (l.t >= l.life) glows.splice(i, 1); else all.push(l); }
    all.forEach(function (l) { l.k = l.life ? Math.pow(1 - l.t / l.life, 1.6) : 1; l.w = Math.max(l.r, l.g, l.b) * l.k * l.q; });
    all.sort(function (a, b) { return b.w - a.w; });
    for (let i = 0; i < X.LIGHTS; i++) {
      const l = all[i], p = U.uFxP.value[i], c = U.uFxC.value[i];
      if (l) { p.set(l.x, l.y, l.z, 1 / (l.q * l.q)); c.set(l.r * l.k, l.g * l.k, l.b * l.k); } else { p.set(0, -999, 0, 1); c.set(0, 0, 0); }
    }
  }

  // ---------- debris ----------
  // Solid bits that tumble, bounce and roll off the edge of the bridge. These are few enough to
  // move one by one.

  const CCAP = LITE ? 120 : 340, chunks = [], dummy = new THREE.Object3D(), tint = new THREE.Color();
  let boxes, casings;
  function makeDebris() {
    boxes = new THREE.InstancedMesh(X.rbox(1, 1, 1, 0.12), X.mat(0xffffff, { rough: 0.55 }), CCAP);
    casings = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.035, 0.035, 0.15, 6), X.mat(0xd9a441, { rough: 0.28, metal: 1 }), 140);
    [boxes, casings].forEach(function (m) { m.frustumCulled = false; m.castShadow = m === boxes; m.count = 0; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(m); F.meshes.push(m); });
    for (let i = 0; i < CCAP; i++) boxes.setColorAt(i, tint.setRGB(1, 1, 1));
  }
  // shell = a spent casing
  F.chunk = function (x, y, z, vx, vy, vz, sx, sy, sz, hex, life, shell) {
    if (chunks.length > CCAP) chunks.shift();
    tint.setHex(hex);
    chunks.push({ x: x, y: y, z: z, vx: vx, vy: vy, vz: vz, sx: sx, sy: sy, sz: sz, r: tint.r, g: tint.g, b: tint.b, t: 0, life: life, shell: shell, ax: rand(0, 6), ay: rand(0, 6), wx: rand(-14, 14), wy: rand(-14, 14) });
  };
  function drawDebris(dt) {
    let n = 0, m = 0;
    for (let i = chunks.length - 1; i >= 0; i--) {
      const c = chunks[i]; c.t += dt;
      if (c.t >= c.life || c.y < -12) { chunks[i] = chunks[chunks.length - 1]; chunks.pop(); continue; }
      c.vy -= 24 * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt; c.ax += c.wx * dt; c.ay += c.wy * dt;
      const fl = Math.min(c.sx, c.sy, c.sz) * 0.5 + 0.02;
      if (c.y < fl && c.vy < 0 && Math.abs(c.x) < 7 && c.y > -0.8) { c.y = fl; c.vy *= -0.38; c.vx *= 0.68; c.vz *= 0.68; c.wx *= 0.5; c.wy *= 0.5; if (c.vy < 0.8) c.vy = 0; }
      const k = Math.min(1, (c.life - c.t) / 0.3);
      dummy.position.set(c.x, c.y, c.z); dummy.rotation.set(c.ax, c.ay, 0);
      if (c.shell) { if (m < 140) { dummy.scale.setScalar(k); dummy.updateMatrix(); casings.setMatrixAt(m++, dummy.matrix); } }
      else if (n < CCAP) { dummy.scale.set(c.sx * k, c.sy * k, c.sz * k); dummy.updateMatrix(); boxes.setMatrixAt(n, dummy.matrix); boxes.instanceColor.setXYZ(n, c.r, c.g, c.b); n++; }
    }
    boxes.count = n; casings.count = m; boxes.visible = n > 0; casings.visible = m > 0;
    boxes.instanceMatrix.needsUpdate = boxes.instanceColor.needsUpdate = casings.instanceMatrix.needsUpdate = true;
  }

  // ---------- numbers and small pictures standing in the world ----------
  // Letters are drawn once each into one shared picture, the first time they are needed.

  const AW = 2048, AH = 1024, EM = 84, glyphs = {}, drawings = {};
  let atlas, ax, atX = 4, atY = 4, rowH = 0, atlasTex, text;
  const TCAP = 700, FONT = '"Dela Gothic One", "Arial Black", sans-serif';
  function room(w, h) {
    if (atX + w + 4 > AW) { atX = 4; atY += rowH + 4; rowH = 0; }
    const r = { x: atX, y: atY, w: w, h: h };
    atX += w + 4; rowH = Math.max(rowH, h);
    atlasTex.needsUpdate = true;
    return r;
  }
  function glyph(ch) {
    let g = glyphs[ch];
    if (g) return g;
    ax.font = EM + 'px ' + FONT;
    const w = Math.ceil(ax.measureText(ch).width), r = room(w + 26, EM + 34), bx = r.x + 13, by = r.y + EM * 0.88 + 10;
    ax.lineJoin = 'round'; ax.textBaseline = 'alphabetic'; ax.textAlign = 'left';
    ax.lineWidth = 17; ax.strokeStyle = '#17152c'; ax.strokeText(ch, bx, by);
    ax.fillStyle = '#ffffff'; ax.fillText(ch, bx, by);
    g = glyphs[ch] = { u0: r.x / AW, v0: 1 - (r.y + r.h) / AH, u1: (r.x + r.w) / AW, v1: 1 - r.y / AH, w: r.w / EM, h: r.h / EM, adv: w / EM };
    return g;
  }
  // A picture: draw(ctx, size) paints it into a square.
  F.icon = function (key, draw) {
    const S = 128, r = room(S, S);
    drawings[key] = draw;
    ax.save(); ax.translate(r.x, r.y); ax.beginPath(); ax.rect(0, 0, S, S); ax.clip(); draw(ax, S); ax.restore();
    glyphs[key] = { u0: r.x / AW, v0: 1 - (r.y + S) / AH, u1: (r.x + S) / AW, v1: 1 - r.y / AH, w: 1, h: 1, adv: 1 };
  };
  F.hasIcon = function (key) { return !!glyphs[key]; };
  function makeText() {
    atlas = X.canvas(AW, AH); ax = atlas.getContext('2d');
    atlasTex = X.tex(atlas, { aniso: 4 });
    text = new Batch(TCAP, { aA: 4, aB: 4, aC: 4, aD: 4 }, shader({
      uniforms: { tGlyph: { value: atlasTex } },
      vs: [
        'attribute vec4 aA; attribute vec4 aB; attribute vec4 aC; attribute vec4 aD; varying vec4 vC;',
        'void main() {',
        '  vec3 p = aA.xyz; vec4 mv = viewMatrix * vec4(p, 1.0); mv.xy += (aB.xy + position.xy * aB.zw * 0.5) * aA.w; vC = aD;',
        '  vUv = mix(aC.xy, aC.zw, position.xy * 0.5 + 0.5); ' + HAZE + ' vHz.a *= 0.6;',
        '  gl_Position = projectionMatrix * mv;',
        '}'
      ].join('\n'),
      fs: 'uniform sampler2D tGlyph; varying vec4 vC;\nvoid main() {\n  vec4 t = texture2D(tGlyph, vUv); float a = t.a * vC.a, solid = 1.0; if (a < 0.01) discard; vec3 col = t.rgb * vC.rgb;\n' + END
    }), 20);
    F.noMirror.push(text.mesh);
  }
  function put(g, x, y, z, s, ox, oy, sc, r, gg, b, a) {
    if (text.n >= TCAP) return;
    const q = text.a, i = text.n++ * 16;
    q[i] = x; q[i + 1] = y; q[i + 2] = z; q[i + 3] = s; q[i + 4] = ox; q[i + 5] = oy; q[i + 6] = g.w * sc; q[i + 7] = g.h * sc;
    q[i + 8] = g.u0; q[i + 9] = g.v0; q[i + 10] = g.u1; q[i + 11] = g.v1; q[i + 12] = r; q[i + 13] = gg; q[i + 14] = b; q[i + 15] = a;
  }
  // str is centred on the point and always faces the camera. icon = key of a picture to put in front.
  F.text = function (str, x, y, z, size, r, g, b, a, icon) {
    let w = 0; const gap = -0.045, ic = icon && glyphs[icon];
    for (let i = 0; i < str.length; i++) w += glyph(str[i]).adv + gap;
    if (ic) w += 1.12;
    let ox = -w / 2;
    if (a === undefined) a = 1;
    if (ic) { put(ic, x, y, z, size, ox + 0.5, 0, 1.12, 1, 1, 1, a); ox += 1.12; }
    for (let i = 0; i < str.length; i++) { const q = glyph(str[i]); put(q, x, y, z, size, ox + q.adv / 2, 0, 1, r, g, b, a); ox += q.adv + gap; }
  };
  F.picture = function (key, x, y, z, size, a, k) { const g = glyphs[key]; if (g) put(g, x, y, z, size, 0, 0, 1, k || 1, k || 1, k || 1, a === undefined ? 1 : a); };

  // Numbers that pop up, hang for a moment and fade.
  const pops = [];
  F.pop = function (str, x, y, z, size, r, g, b, life) {
    if (pops.length > 60) pops.shift();
    pops.push({ s: String(str), x: x, y: y, z: z, k: size, r: r, g: g, b: b, t: 0, life: life || 0.75, vx: rand(-1.2, 1.2) });
  };
  function drawPops(dt) {
    for (let i = pops.length - 1; i >= 0; i--) {
      const p = pops[i]; p.t += dt;
      if (p.t >= p.life) { pops.splice(i, 1); continue; }
      const u = p.t / p.life, grow = p.t < 0.09 ? 0.4 + p.t / 0.09 * 0.95 : 1 + 0.35 * Math.exp(-(p.t - 0.09) * 14);
      if (BB.Game.snap) continue;        // no numbers in the newspaper
      F.text(p.s, p.x + p.vx * p.t, p.y + 2.6 * (1 - Math.exp(-p.t * 3.2)), p.z, p.k * grow, p.r, p.g, p.b, 1 - Math.pow(u, 5));
    }
  }

  // ---------- recipes ----------

  // Hex colours turned into light, once each.
  const cache = {};
  function lin(hex) { if (!cache[hex]) { tint.setHex(hex); cache[hex] = [tint.r, tint.g, tint.b]; } return cache[hex]; }
  F.lin = lin;
  const dens = LITE ? 0.45 : 1;
  const many = function (n) { n *= dens; const w = Math.floor(n); return w + (Math.random() < n - w ? 1 : 0); };

  F.sparks = function (x, y, z, n, hex, speed, k, life) {
    const c = lin(hex), q = k || 6;
    for (let i = many(n); i > 0; i--) {
      const a = rand(0, TAU), u = rand(-0.15, 1), h = Math.sqrt(1 - u * u), s = speed * rand(0.35, 1.1);
      emit(SPARK, x, y, z, Math.cos(a) * h * s, u * s + speed * 0.15, Math.sin(a) * h * s, (life || 0.5) * rand(0.6, 1.4), 0.13, 0.03, c[0] * q, c[1] * q, c[2] * q, 20, 1.6, 0, 1.2);
    }
  };
  F.smoke = function (x, y, z, n, size, hex, up, life, spread) {
    const c = lin(hex === undefined ? 0x8a8d94 : hex), sp = spread === undefined ? size * 0.5 : spread;
    for (let i = many(n); i > 0; i--) emit(SMOKE, x + rand(-sp, sp), y + rand(-sp, sp) * 0.5, z + rand(-sp, sp), rand(-1, 1) * size, (up || 1.4) * rand(0.6, 1.4), rand(-1, 1) * size, (life || 1.3) * rand(0.7, 1.3), size * rand(0.7, 1.1), size * rand(2, 3), c[0], c[1], c[2], 0, 1.9, rand(-0.8, 0.8));
  };
  F.dust = function (x, z, n, speed, size, hex) {
    const c = lin(hex || 0xb9b2a6);
    for (let i = many(n); i > 0; i--) { const a = rand(0, TAU), s = speed * rand(0.6, 1.2); emit(SMOKE, x + Math.cos(a) * 0.3, 0.25, z + Math.sin(a) * 0.3, Math.cos(a) * s, rand(0.4, 1.4), Math.sin(a) * s, rand(0.5, 1.0), (size || 0.7) * 0.6, (size || 0.7) * 2.2, c[0], c[1], c[2], 0, 3.4, rand(-1, 1)); }
  };
  // Water thrown up out of the sea, or off a wet road.
  F.splash = function (x, y, z, n, up, wide, hex) {
    const c = lin(hex || 0xcfeaf5);
    for (let i = many(n); i > 0; i--) { const a = rand(0, TAU), s = wide * Math.sqrt(Math.random()); emit(DROP, x + Math.cos(a) * s * 0.2, y, z + Math.sin(a) * s * 0.2, Math.cos(a) * s, up * rand(0.4, 1.1), Math.sin(a) * s, rand(0.7, 1.4), rand(0.1, 0.34) * (1 + up * 0.03), 0.06, c[0], c[1], c[2], 19, 0.35, 0, 0.6); }
    for (let i = many(n * 0.3); i > 0; i--) emit(SMOKE, x + rand(-1, 1) * wide * 0.25, y + 0.3, z + rand(-1, 1) * wide * 0.25, rand(-1, 1) * wide * 0.35, up * rand(0.15, 0.55), rand(-1, 1) * wide * 0.35, rand(0.7, 1.5), wide * 0.25, wide * 0.8, c[0], c[1], c[2], 6, 1.4, rand(-0.6, 0.6));
  };
  F.bits = function (x, y, z, n, hex, speed, size, life) {
    for (let i = many(n); i > 0; i--) { const a = rand(0, TAU), s = speed * rand(0.4, 1), q = size * rand(0.5, 1.3); F.chunk(x, y, z, Math.cos(a) * s, speed * rand(0.4, 1.1), Math.sin(a) * s, q, q * rand(0.3, 1), q * rand(0.4, 1.2), hex, (life || 1.1) * rand(0.7, 1.3)); }
  };
  F.ring = function (x, d, r, hex, life) { const c = lin(hex), k = 2.2; F.stamp(MARK.ring, x, -d, r, c[0] * k + 0.15, c[1] * k + 0.15, c[2] * k + 0.15, life || 0.5); };

  // An explosion about r units across. o: { hex: colour of the fire, y, smoke, scorch, quiet: no shake }
  F.boom = function (x, d, r, o) {
    o = o || {};
    const z = -d, y = o.y === undefined ? 0.7 : o.y, c = lin(o.hex || 0xff8a2a), near = 1;
    const hot = [Math.min(1, c[0] * 0.8 + 0.25), Math.min(1, c[1] * 0.8 + 0.2), Math.min(1, c[2] * 0.8 + 0.1)];
    emit(GLOW, x, y + 0.2, z, 0, 0, 0, 0.2 + r * 0.03, r * 2.6, r * 4.0, 1.9 * hot[0], 1.1 * hot[1], 0.7 * hot[2], 0, 0, 0, 0);
    emit(FLARE, x, y + 0.3, z, 0, 0, 0, 0.09, r * 3.2, r * 2.0, 3.4, 2.7, 1.8, 0, 0, 0, 0);
    for (let i = many(5 + r * 3.6); i > 0; i--) {
      const a = rand(0, TAU), u = rand(-0.1, 1), h = Math.sqrt(1 - u * u), s = r * rand(1.4, 3.6);
      emit(FIRE, x + Math.cos(a) * h * r * 0.15, y + u * r * 0.15, z + Math.sin(a) * h * r * 0.15, Math.cos(a) * h * s, u * s * 0.9 + 0.6, Math.sin(a) * h * s, rand(0.32, 0.75) + r * 0.05, r * rand(0.35, 0.6), r * rand(0.8, 1.25), hot[0], hot[1] * 0.62, hot[2] * 0.42, -1.2, 3.6, rand(-2, 2));
    }
    if (o.smoke !== false) for (let i = many(2 + r * 1.7); i > 0; i--) emit(SMOKE, x + rand(-0.4, 0.4) * r, y + rand(0, 0.5) * r, z + rand(-0.4, 0.4) * r, rand(-0.7, 0.7) * r, rand(0.8, 2.0) + r * 0.3, rand(-0.7, 0.7) * r, rand(0.9, 1.9), r * 0.6, r * rand(1.3, 2.0), 0.14, 0.13, 0.14, -0.4, 1.7, rand(-0.7, 0.7), 0, 0.12);
    F.sparks(x, y, z, 5 + r * 5, o.hex || 0xffa040, 5 + r * 3, 8, 0.55);
    F.light(x, y + 1, z, 5 + r * 3.4, 7 * hot[0], 4.6 * hot[1], 3.0 * hot[2], 0.28 + r * 0.05);
    if (y < 2) {
      F.stamp(MARK.ring, x, z, r * 1.7, 2.6 * hot[0], 2.2 * hot[1], 1.9 * hot[2], 0.42 + r * 0.03);
      if (o.scorch !== false) F.stamp(MARK.scorch, x, z, r * 1.05, Math.random(), 0, 0, 5);
      F.dust(x, z, r * 2.4, r * 3.2, r * 0.5);
    }
    if (r > 2.6 && near) BB.Post.wave(x, y, z, r * 0.05 + 0.1, 0.5 + r * 0.06, 0.5);
  };

  F.muzzle = function (x, y, z, r, g, b) { emit(FLARE, x, y, z, 0, 0, 0, 0.05, 0.5, 0.85, 7 * r, 6 * g, 5 * b, 0, 0, 0, 0); };
  F.casing = function (x, y, z) { F.chunk(x, y, z, rand(1.2, 2.6), rand(2, 3.6), rand(-0.6, 1.4), 1, 1, 1, 0xffffff, 0.9, true); };
  F.paper = function (x, y, z, n, speed) {
    const cs = [0xe8352b, 0xffc81e, 0x1aa6c8, 0x25a35a, 0xfff8e6, 0xff7ab0];
    for (let i = many(n); i > 0; i--) { const c = lin(cs[i % cs.length]), a = rand(0, TAU), s = speed * rand(0.2, 1); emit(PAPER, x, y, z, Math.cos(a) * s, speed * rand(0.7, 1.4), Math.sin(a) * s, rand(2.2, 4), 0.26, 0.22, c[0], c[1], c[2], 7, 1.9, rand(-5, 5)); }
  };
  F.firework = function (x, y, z, hex) {
    const c = lin(hex), n = LITE ? 40 : 110, two = Math.random() < 0.4;
    for (let i = 0; i < n; i++) { const u = rand(-1, 1), a = rand(0, TAU), h = Math.sqrt(1 - u * u), s = two && i % 2 ? 8 : rand(13, 16); emit(SPARK, x, y, z, Math.cos(a) * h * s, u * s, Math.sin(a) * h * s, rand(1.1, 1.9), 0.34, 0.05, c[0] * 9 + (i % 2 ? 0.6 : 0), c[1] * 9 + (i % 2 ? 0.6 : 0), c[2] * 9 + (i % 2 ? 0.6 : 0), 4.5, 1.9, 0, 1.0); }
    emit(GLOW, x, y, z, 0, 0, 0, 0.4, 9, 14, c[0] * 2.5, c[1] * 2.5, c[2] * 2.5, 0, 0, 0, 0);
    F.light(x, y, z, 34, c[0] * 5, c[1] * 5, c[2] * 5, 0.8);
  };

  // ---------- running ----------

  F.init = function (sc) {
    scene = sc;
    makeMarks(); makeDebris(); makeLines(); makeParticles(); makeOrbs(); makeText();
    // letters drawn before the font arrived would be in the wrong one: start the sheet again
    const warm = function () {
      ax.clearRect(0, 0, AW, AH); atX = atY = 4; rowH = 0;
      for (const k in glyphs) delete glyphs[k];
      for (const k in drawings) F.icon(k, drawings[k]);
      '0123456789+−×÷%.KM!BDJTabcdefghiklmnoprstuvwy '.split('').forEach(glyph);
    };
    if (document.fonts && document.fonts.load) document.fonts.load(EM + 'px "Dela Gothic One"', '0+').then(warm, warm); else warm();
  };
  // Smoke and spray take their light from the sky of the day.
  F.apply = function (th) {
    uLitA.value.set(th.sun).multiplyScalar(0.34 * th.sunI).add(tint.set(th.fill).multiplyScalar(0.3));
    uLitB.value.set(th.fill).multiplyScalar(0.34).add(tint.set(th.deep).multiplyScalar(0.25));
    const l = th.lamp; uLitB.value.r += l[0] * 0.03; uLitB.value.g += l[1] * 0.03; uLitB.value.b += l[2] * 0.03;
  };
  F.clear = function () {
    stamps.length = chunks.length = arcs.length = glows.length = once.length = pops.length = 0;
    pUntil = 0; for (let i = 3; i < parts.a.length; i += PS) parts.a[i] = -1e6;
    pWrap = true;
  };
  F.update = function (dt) {
    time += dt; uT.value = time;
    drawArcs(dt); drawStamps(dt); drawDebris(dt); drawPops(dt); drawLights(dt);
    lines.flush(); marks.flush(); orbs.flush(); text.flush(); flushParticles();
  };
  F.now = function () { return time; };
})(window.BB);
