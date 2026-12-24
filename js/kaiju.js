// The kaiju. Each is sculpted from soft shapes (sculpt.js), hung on a skeleton, and dressed with
// hard parts: horns, teeth, plates, eyes. They are modelled about 4 units tall, facing +z, and
// scaled up when they step on to the bridge. Everything they do is animated in code from a handful
// of drives: how fast they walk, how wide the jaws are open, how far a breath attack has built up.
(function (BB) {
  'use strict';
  if (!window.THREE) return;

  const X = BB.Gfx, U = X.U, S = BB.Sculpt, LITE = X.lite, V3 = THREE.Vector3, K = BB.Kaiju = {};
  const B = S.ball, Lm = S.limb;

  // ---------- skeleton ----------
  // Right-hand bones are the ones shapes are modelled on; PAIR says which bone moves the mirror copy.
  const HIPS = 0, SPINE = 1, CHEST = 2, NECK = 3, HEAD = 4, JAW = 5, ARM_L = 6, FORE_L = 7, ARM_R = 8, FORE_R = 9, LEG_L = 10, SHIN_L = 11, LEG_R = 12, SHIN_R = 13, T1 = 14, T2 = 15, T3 = 16, T4 = 17, WING_L = 18, WING_R = 19;
  const PARENT = [-1, 0, 1, 2, 3, 4, 2, 6, 2, 8, 0, 10, 0, 12, 0, 14, 15, 16, 2, 2];
  const PAIR = { 8: ARM_L, 9: FORE_L, 12: LEG_L, 13: SHIN_L, 19: WING_L };
  const JOINTS = {
    0: [0, 1.45, 0], 1: [0, 1.85, 0], 2: [0, 2.45, 0], 3: [0, 3.0, 0.12], 4: [0, 3.4, 0.38], 5: [0, 3.36, 0.55], 8: [0.76, 2.76, 0.08], 9: [1.12, 2.14, 0.34],
    12: [0.45, 1.42, 0], 13: [0.58, 0.8, 0.16], 14: [0, 1.32, -0.45], 15: [0, 0.9, -1.2], 16: [0, 0.55, -1.95], 17: [0, 0.32, -2.7], 19: [0.5, 2.8, -0.3]
  };
  const pair = function (list) { return S.pair(list, PAIR); };
  const both = function (fn) { return fn(-1).concat(fn(1)); };

  // ---------- hard parts ----------
  // Extra numbers per corner: how far from tail (0) to mouth (1) it sits, so a charge can run along
  // the back; how much of the creature's own glow it carries; and how much it shines in its own colour.

  // A tapering tube through a few points.
  function horn(pts, r0, r1, o) {
    const c = new THREE.CatmullRomCurve3(pts.map(function (p) { return new V3(p[0], p[1], p[2]); })), n = (o && o.seg) || (LITE ? 6 : 12), m = (o && o.sides) || (LITE ? 5 : 8);
    const g = new THREE.TubeGeometry(c, n, 1, m, false), p = g.attributes.position, q = new V3(), v = new V3();
    for (let i = 0; i <= n; i++) {
      c.getPointAt(i / n, q);
      const t = i / n, r = BB.lerp(r0, r1, Math.pow(t, 0.8)) * (1 + (o && o.ridge ? Math.sin(t * o.ridge * 6.283) * 0.1 * (1 - t) : 0));
      for (let j = 0; j <= m; j++) { const k = i * (m + 1) + j; v.fromBufferAttribute(p, k).sub(q).multiplyScalar(r).add(q); p.setXYZ(k, v.x, v.y, v.z); }
    }
    return g;
  }
  const LEAF = [[-0.5, 0], [-0.64, 0.32], [-0.42, 0.42], [-0.5, 0.82], [-0.2, 0.8], [-0.02, 1.3], [0.2, 0.78], [0.5, 0.72], [0.4, 0.4], [0.62, 0.22], [0.46, 0]];
  const SAIL = [[-0.5, 0], [-0.56, 0.75], [-0.3, 0.62], [-0.14, 1.12], [0.04, 0.8], [0.26, 1.02], [0.3, 0.55], [0.55, 0.6], [0.5, 0]];
  // A thin upright plate standing along the spine, w long and h high.
  function plate(outline, w, h, thick) {
    const s = new THREE.Shape();
    outline.forEach(function (p, i) { if (i) s.lineTo(p[0], p[1]); else s.moveTo(p[0], p[1]); });
    return new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.035, bevelSegments: LITE ? 1 : 2, curveSegments: 1 })
      .translate(0, -0.12, -0.025).rotateY(Math.PI / 2).scale(thick || 1, h, w);
  }
  // A six-sided crystal.
  const gem = function (r, h) { return X.merge([{ g: new THREE.CylinderGeometry(r * 0.86, r * 0.6, h * 0.7, 6, 1), y: h * 0.3 }, { g: new THREE.ConeGeometry(r * 0.86, h * 0.35, 6), y: h * 0.82 }]).toNonIndexed(); };
  const cone = function (r, h, n) { return new THREE.ConeGeometry(r, h, n || 7); };
  const sph = function (r, n) { return new THREE.SphereGeometry(r, n || 12, 9); };
  // part(geometry, x, y, z, colour, { t, glow, shine, rx.. })
  const part = function (g, x, y, z, col, o) { o = o || {}; return Object.assign({ g: g, x: x, y: y, z: z, col: col, dat: [o.t === undefined ? 1 : o.t, o.glow || 0, o.shine || 0, 0] }, o); };
  const eyes = function (x, y, z, r, col, o) { return both(function (s) { return [part(sph(r), s * x, y, z, col, Object.assign({ shine: 1 }, o)), part(sph(r * 0.52, 8), s * x * 0.97, y, z + r * 0.7, 0x080408, Object.assign({ sy: 1.9, sx: 0.55, sz: 0.55 }, o && { rz: 0 }))]; }); };
  // a row of teeth: n cones from (x0,y,z0) to (x1,y,z1), pointing down (dir -1) or up (1)
  const teeth = function (n, a, b, len, dir, col) {
    const l = [];
    for (let i = 0; i < n; i++) { const t = n > 1 ? i / (n - 1) : 0, k = len * (0.75 + 0.5 * ((i * 7) % 3) / 2); l.push(part(cone(k * 0.3, k, 6), BB.lerp(a[0], b[0], t), BB.lerp(a[1], b[1], t) + dir * k * 0.42, BB.lerp(a[2], b[2], t), col || 0xfff3d6, dir < 0 ? { rx: Math.PI } : {})); }
    return l;
  };
  const claws = function (bone, x, y, z, r, col, spread, down) { const l = []; for (let i = -1; i <= 1; i++) l.push([bone, part(cone(r, r * 3.2, 6), x + i * (spread || r * 2.1), y, z, col || 0x1b1518, { rx: down ? 2.6 : 1.75 })]); return l; };
  const on = function (bone, list) { return list.map(function (p) { return [bone, p]; }); };

  // The body plan most of them share. o: colours, plus widths to push around.
  function biped(o) {
    const b = o.body, d = o.dark, u = o.belly, w = o.wide || 1, a = o.arm || 1, l = o.leg || 1;
    return [
      B(0, 1.5, -0.06, 0.74 * w, 0.6, 0.66, { bone: HIPS, col: b }), B(0, 2.0, 0.0, 0.74 * w, 0.62, 0.62, { bone: SPINE, col: b }), B(0, 2.6, 0.02, 0.76 * w, 0.58, 0.56, { bone: CHEST, col: b }),
      B(0, 1.72, 0.36, 0.5 * w, 0.62, 0.36, { bone: SPINE, col: u, k: 0.14 }), B(0, 2.42, 0.4, 0.46 * w, 0.42, 0.26, { bone: CHEST, col: u, k: 0.12 }),
      Lm(0, 2.85, 0.1, 0, 3.38, 0.36, 0.43, 0.33, { bone: NECK, col: b, k: 0.2 }),
      Lm(0, 1.38, -0.4, 0, 0.9, -1.2, 0.52, 0.41, { bone: T1, col: b, k: 0.25 }), Lm(0, 0.9, -1.2, 0, 0.55, -1.95, 0.41, 0.31, { bone: T2, col: b }), Lm(0, 0.55, -1.95, 0, 0.32, -2.7, 0.31, 0.21, { bone: T3, col: b }), Lm(0, 0.32, -2.7, 0, 0.2, -3.5, 0.21, 0.07, { bone: T4, col: d })
    ].concat(pair([
      Lm(0.46, 1.42, 0, 0.6, 0.82, 0.18, 0.43 * l, 0.31 * l, { bone: LEG_R, col: b, k: 0.2 }), Lm(0.6, 0.82, 0.16, 0.62, 0.26, 0.0, 0.29 * l, 0.23 * l, { bone: SHIN_R, col: b }), B(0.64, 0.15, 0.2, 0.28 * l, 0.16, 0.42, { bone: SHIN_R, col: d, k: 0.12 }),
      Lm(0.76 * w, 2.76, 0.06, 1.12 * w, 2.14, 0.34, 0.26 * a, 0.19 * a, { bone: ARM_R, col: b, k: 0.18 }), Lm(1.12 * w, 2.14, 0.34, 1.02 * w, 1.86, 0.86, 0.18 * a, 0.15 * a, { bone: FORE_R, col: b }), B(1.02 * w, 1.84, 0.98, 0.18 * a, 0.14 * a, 0.21 * a, { bone: FORE_R, col: d, k: 0.08 })
    ]));
  }
  const feet = function (l, col) { return both(function (s) { return claws(s < 0 ? SHIN_L : SHIN_R, s * 0.64, 0.1, 0.62, 0.07 * (l || 1), col, 0.16); }); };
  const hands = function (w, col, a) { return both(function (s) { return claws(s < 0 ? FORE_L : FORE_R, s * 1.02 * w, 1.8, 1.2, 0.05 * (a || 1), col, 0.11); }); };
  // plates along the back and down the tail; sizes swell towards the shoulders. fn makes one of them
  const spine = function (fn, col, tip, k) {
    const at = [[T4, -3.05, 0.42, 0.24], [T3, -2.6, 0.6, 0.34], [T3, -2.15, 0.84, 0.46], [T2, -1.7, 1.12, 0.6], [T1, -1.22, 1.44, 0.78], [HIPS, -0.86, 1.88, 1.0], [SPINE, -0.7, 2.4, 1.15], [CHEST, -0.52, 2.92, 1.0], [NECK, -0.2, 3.32, 0.66]];
    return at.map(function (q, i) { const s = q[3] * (k || 1); return [q[0], part(fn(s), 0, q[2], q[1], i > 3 ? col : tip, { t: i / at.length, glow: 1, rx: [0.5, 0.55, 0.6, 0.65, 0.75, 0.85, 0.35, 0.1, -0.35][i] * -1 })]; });
  };

  // ---------- the six, and a friend ----------

  const SPEC = K.SPEC = [
    { // Brinejaw, the harbour eater: a crocodile that learnt to stand, with a glowing sail and gill fans
      id: 'brinejaw', scale: 3.75, glow: [0.12, 1.9, 2.6], crack: 0.15, bump: 1,
      skin: function () {
        const b = 0x2f6f6a, d = 0x17383f, u = 0xd9d3a0;
        return biped({ body: b, dark: d, belly: u, wide: 1.04 }).concat([
          B(0, 3.6, 0.52, 0.4, 0.31, 0.44, { bone: HEAD, col: b }), Lm(0, 3.56, 0.8, 0, 3.46, 1.86, 0.29, 0.18, { bone: HEAD, col: b }), B(0, 3.58, 1.88, 0.17, 0.11, 0.14, { bone: HEAD, col: d, k: 0.08 }),
          Lm(0, 3.3, 0.55, 0, 3.18, 1.72, 0.23, 0.13, { bone: JAW, col: u, k: 0.03 }), B(0, 0.24, -3.55, 0.07, 0.42, 0.46, { bone: T4, col: d, k: 0.1 })
        ], pair([B(0.25, 3.83, 0.62, 0.14, 0.12, 0.22, { bone: HEAD, col: d, k: 0.1 })]));
      },
      hard: function () {
        const W = 0xfff3d6, F = 0x39c9d8;
        let l = [].concat(spine(function (s) { return plate(SAIL, s * 0.95, s * 1.15); }, F, F, 1.05), feet(), hands(1.04), on(HEAD, eyes(0.27, 3.86, 0.78, 0.085, 0xff3b1e)));
        both(function (s) {
          l = l.concat(on(HEAD, teeth(9, [s * 0.24, 3.4, 0.95], [s * 0.13, 3.34, 1.92], 0.17, -1, W)), on(JAW, teeth(8, [s * 0.18, 3.32, 0.95], [s * 0.09, 3.24, 1.76], 0.15, 1, W)));
          for (let i = 0; i < 4; i++) l.push([HEAD, part(plate(SAIL, 0.32, 0.72 - i * 0.1), s * 0.34, 3.5 - i * 0.11, 0.3 - i * 0.06, F, { ry: s * 0.9, rz: -s * (0.9 + i * 0.34), glow: 0.7, t: 0.95 })]);
          l.push([s < 0 ? FORE_L : FORE_R, part(plate(SAIL, 0.5, 0.5), s * 1.2, 1.98, 0.55, F, { rz: -s * 1.5, glow: 0.5, t: 0.7 })]);
          return [];
        });
        return l;
      }
    },
    { // Duskmaw, devourer of evenings: a walking mouth between two enormous horns
      id: 'duskmaw', scale: 3.7, glow: [3.0, 1.05, 0.12], crack: 0.1, bump: 1,
      joints: { 4: [0, 2.75, -0.35], 5: [0, 2.3, -0.3], 8: [1.02, 2.7, 0], 9: [1.62, 1.8, 0.3] },
      skin: function () {
        const b = 0x7a2f58, d = 0x3a1734, u = 0xe8a06a, M = 0xff5a10;
        return [
          B(0, 1.55, -0.1, 0.92, 0.66, 0.78, { bone: HIPS, col: b }), B(0, 2.15, -0.25, 1.02, 0.85, 0.78, { bone: CHEST, col: b }), B(0, 1.5, 0.38, 0.66, 0.5, 0.4, { bone: HIPS, col: u, k: 0.15 }),
          B(0, 3.02, 0.22, 1.05, 0.6, 0.92, { bone: HEAD, col: b }), B(0, 3.34, 0.62, 0.86, 0.2, 0.42, { bone: HEAD, col: d, k: 0.15 }),
          B(0, 1.96, 0.5, 0.98, 0.4, 0.8, { bone: JAW, col: b }), B(0, 1.86, 0.66, 0.78, 0.3, 0.66, { bone: JAW, col: u, k: 0.12 }),
          B(0, 2.44, 0.86, 0.84, 0.32, 0.72, { cut: true, col: M, glow: 1, k: 0.06 }),
          Lm(0, 1.35, -0.5, 0, 0.85, -1.2, 0.5, 0.34, { bone: T1, col: b, k: 0.25 }), Lm(0, 0.85, -1.2, 0, 0.55, -1.8, 0.34, 0.2, { bone: T2, col: b }), Lm(0, 0.55, -1.8, 0, 0.42, -2.3, 0.2, 0.06, { bone: T3, col: d })
        ].concat(pair([
          Lm(0.54, 1.4, 0, 0.7, 0.7, 0.14, 0.5, 0.38, { bone: LEG_R, col: b, k: 0.2 }), Lm(0.7, 0.7, 0.14, 0.72, 0.26, 0.04, 0.36, 0.3, { bone: SHIN_R, col: b }), B(0.74, 0.17, 0.26, 0.34, 0.18, 0.46, { bone: SHIN_R, col: d, k: 0.12 }),
          Lm(1.0, 2.7, 0, 1.64, 1.82, 0.3, 0.38, 0.28, { bone: ARM_R, col: b, k: 0.22 }), Lm(1.64, 1.82, 0.3, 1.58, 0.98, 0.76, 0.27, 0.33, { bone: FORE_R, col: b }), B(1.58, 0.74, 0.86, 0.38, 0.34, 0.4, { bone: FORE_R, col: d, k: 0.12 }),
          B(0.62, 3.42, 0.62, 0.2, 0.16, 0.2, { bone: HEAD, col: d, k: 0.1 })
        ]));
      },
      hard: function () {
        const H = 0x2a1a24, W = 0xffe9c4;
        let l = [].concat(on(HEAD, eyes(0.56, 3.4, 0.98, 0.1, 0xffc21a)), both(function (s) { return claws(s < 0 ? SHIN_L : SHIN_R, s * 0.74, 0.12, 0.72, 0.08, H, 0.18).concat(claws(s < 0 ? FORE_L : FORE_R, s * 1.58, 0.6, 1.24, 0.085, H, 0.19)); }));
        both(function (s) {
          l.push([HEAD, part(horn([[s * 0.78, 3.25, 0.0], [s * 1.5, 3.42, -0.05], [s * 2.02, 4.0, 0.25], [s * 1.82, 4.78, 0.75]], 0.34, 0.03, { ridge: 9, seg: 20 }), 0, 0, 0, W)]);
          l.push([HEAD, part(horn([[s * 0.5, 3.52, 0.3], [s * 0.66, 3.95, 0.2], [s * 0.62, 4.3, 0.42]], 0.13, 0.02), 0, 0, 0, W)]);
          return [];
        });
        // the fangs stand in two arcs round the mouth
        for (let i = -5; i <= 5; i++) {
          const a = i / 5.4 * 1.45, x = Math.sin(a) * 0.86, z = 0.36 + Math.cos(a) * 1.02, big = i % 2 ? 0.44 : 0.3;
          l.push([HEAD, part(cone(big * 0.27, big, 7), x, 2.72 - big * 0.3, z, W, { rx: Math.PI })], [JAW, part(cone(big * 0.28, big * 0.95, 7), x * 0.97, 2.2 + big * 0.3, z * 0.97 + 0.02, W)]);
        }
        const p = spine(function (s) { return cone(s * 0.2, s * 0.8, 6); }, 0xffa64a, 0xffa64a, 1.05);
        return l.concat(p.slice(4, 8).map(function (q) { q[1].y -= 0.05; q[1].z -= 0.18; return q; }));
      }
    },
    { // Rimefang, the glacier king: a white ape wearing half an iceberg
      id: 'rimefang', scale: 3.8, glow: [0.5, 1.7, 2.6], crack: 0.04, bump: 1.6, spots: 0.35,
      joints: { 3: [0, 2.95, 0.3], 4: [0, 3.1, 0.55], 5: [0, 2.86, 0.8], 8: [0.98, 2.9, 0.05], 9: [1.66, 1.92, 0.34] },
      // fur hangs in tufts: ridges that run down the body and break off at different heights
      rough: function (x, y, z) { const a = Math.atan2(z, x), t = Math.sin(a * 17 + Math.sin(y * 3.1) * 1.4) * 0.5 + 0.5, v = y * 2.6 + Math.sin(a * 8.5) * 0.6; return y < 3.02 ? -0.045 * t * (1 - (v - Math.floor(v))) : 0; },
      skin: function () {
        const b = 0xe9f3fa, d = 0x86aecb, u = 0x557d9a, f = 0x2f4d68;
        return [
          B(0, 1.55, -0.1, 0.78, 0.6, 0.66, { bone: HIPS, col: b }), B(0, 2.15, 0.02, 0.92, 0.72, 0.68, { bone: SPINE, col: b }), B(0, 2.86, -0.14, 1.0, 0.68, 0.72, { bone: CHEST, col: b }), B(0, 2.4, 0.46, 0.56, 0.52, 0.28, { bone: CHEST, col: u, k: 0.12 }),
          Lm(0, 2.9, 0.15, 0, 3.2, 0.5, 0.48, 0.44, { bone: NECK, col: b, k: 0.2 }), B(0, 3.38, 0.66, 0.5, 0.48, 0.46, { bone: HEAD, col: b }), B(0, 3.28, 0.96, 0.4, 0.36, 0.22, { bone: HEAD, col: f, k: 0.05 }),
          B(0, 3.55, 0.98, 0.44, 0.13, 0.22, { bone: HEAD, col: b, k: 0.06 }), B(0, 3.12, 1.14, 0.3, 0.19, 0.2, { bone: HEAD, col: u, k: 0.08 }), B(0, 2.86, 0.98, 0.36, 0.17, 0.32, { bone: JAW, col: f, k: 0.04 }), B(0, 2.74, 0.94, 0.38, 0.17, 0.26, { bone: JAW, col: b, k: 0.05 })
        ].concat(pair([
          Lm(0.5, 1.4, 0, 0.66, 0.78, 0.18, 0.44, 0.33, { bone: LEG_R, col: b, k: 0.2 }), Lm(0.66, 0.78, 0.16, 0.68, 0.26, 0.04, 0.32, 0.27, { bone: SHIN_R, col: b }), B(0.7, 0.15, 0.22, 0.3, 0.16, 0.42, { bone: SHIN_R, col: f, k: 0.1 }),
          Lm(0.98, 2.9, 0.05, 1.68, 1.94, 0.36, 0.42, 0.31, { bone: ARM_R, col: b, k: 0.22 }), Lm(1.68, 1.94, 0.36, 1.62, 0.8, 0.82, 0.3, 0.38, { bone: FORE_R, col: d }), B(1.62, 0.5, 0.9, 0.38, 0.32, 0.42, { bone: FORE_R, col: f, k: 0.08 })
        ]));
      },
      hard: function () {
        const I = 0x9fe6ff, W = 0xf4fbff, rng = BB.mulberry32(12);
        let l = [].concat(on(HEAD, eyes(0.2, 3.38, 1.14, 0.09, 0x35e0ff)), on(HEAD, teeth(5, [-0.18, 2.98, 1.26], [0.18, 2.98, 1.26], 0.13, -1, W)), on(JAW, teeth(4, [-0.15, 2.94, 1.24], [0.15, 2.94, 1.24], 0.11, 1, W)));
        both(function (s) {
          l.push([HEAD, part(horn([[s * 0.28, 3.06, 1.16], [s * 0.44, 2.62, 1.52], [s * 0.46, 2.05, 1.66], [s * 0.36, 1.66, 1.9]], 0.13, 0.015, { ridge: 5 }), 0, 0, 0, W)]);
          const f = s < 0 ? FORE_L : FORE_R;
          for (let i = 0; i < 4; i++) l.push([f, part(gem(0.1, 0.46 + (i % 2) * 0.18), s * (1.9 + (i % 2) * 0.05), 1.62 - i * 0.28, 0.42 + i * 0.12, I, { rz: -s * (1.0 + i * 0.12), glow: 0.32, t: 0.8 })]);
          return [];
        });
        // crystals crowd the shoulders and run down the back
        for (let i = 0; i < 34; i++) {
          const a = -1.35 + rng() * 2.7, u = rng(), s = (0.6 + rng() * 0.9) * (1.12 - Math.abs(a) * 0.3), x = Math.sin(a) * 1.0, y = 3.2 - u * 0.95 - Math.abs(a) * 0.12, z = -0.26 - Math.cos(a) * 0.32 - u * 0.25;
          l.push([CHEST, part(gem(0.13 * s + 0.03, 1.1 * s), x, y, z, rng() < 0.4 ? W : I, { rx: -0.45 - u * 0.75, rz: -a * 0.62, ry: rng() * 6, glow: 0.34, t: 0.35 + (1 - u) * 0.5 })]);
        }
        for (let i = 0; i < 5; i++) l.push([HEAD, part(gem(0.08, 0.5 - Math.abs(i - 2) * 0.09), (i - 2) * 0.17, 3.76 - Math.abs(i - 2) * 0.06, 0.6, I, { rz: -(i - 2) * 0.28, rx: -0.25, glow: 0.5 })]);
        return l;
      }
    },
    { // Umbrax, the midnight tide: a hooded thing from the deep, all eyes and arms
      id: 'umbrax', scale: 3.6, glow: [1.9, 0.35, 3.2], crack: 0, bump: 0.4, float: true, stiff: 0.25,
      joints: { 3: [0, 2.5, 0], 4: [0, 2.65, 0.1], 5: [0, 2.3, 0.55], 8: [0.72, 2.3, 0.2], 9: [1.5, 1.82, 0.66], 12: [0.4, 0.95, 0.45], 13: [0.85, 0.42, 1.2], 14: [0, 0.9, -0.5], 15: [0, 0.45, -1.2], 16: [0, 0.3, -1.95], 17: [0, 0.22, -2.6], 19: [0.7, 3.5, -0.4] },
      skin: function () {
        const b = 0x3a2a72, d = 0x1a1238, u = 0x8a68d8, G = 0xc77dff, l = [
          Lm(0, 2.3, 0, 0, 1.0, -0.05, 0.66, 0.9, { bone: SPINE, col: b, k: 0.25 }), B(0, 1.0, 0, 0.98, 0.4, 0.92, { bone: HIPS, col: d, k: 0.2 }),
          B(0, 2.95, 0.0, 0.98, 0.82, 0.78, { bone: HEAD, col: b }), Lm(0, 3.1, -0.15, 0, 4.95, -0.95, 0.82, 0.1, { bone: HEAD, col: b, k: 0.3 }), B(0, 2.86, 0.8, 0.62, 0.5, 0.42, { cut: true, col: 0x07040f, k: 0.16 }), B(0, 2.85, 0.32, 0.5, 0.46, 0.36, { bone: HEAD, col: d, k: 0.06 }),
          Lm(0, 0.9, -0.5, 0, 0.4, -1.3, 0.3, 0.22, { bone: T1, col: b }), Lm(0, 0.4, -1.3, 0, 0.26, -2.0, 0.22, 0.15, { bone: T2, col: b }), Lm(0, 0.26, -2.0, 0, 0.3, -2.7, 0.15, 0.05, { bone: T3, col: u })
        ];
        for (let i = 0; i < 7; i++) l.push(B(0, 3.5 + i * 0.22, 0.5 - i * 0.18 - (i > 3 ? 0.05 : 0), 0.07, 0.07, 0.07, { bone: HEAD, col: G, glow: 1, k: 0.03 }));
        for (let i = -2; i <= 2; i++) l.push(Lm(i * 0.17, 2.5, 0.52, i * 0.24, 1.85 + Math.abs(i) * 0.12, 0.95, 0.1, 0.035, { bone: JAW, col: u, k: 0.06 }));
        return l.concat(pair([
          B(0.86, 3.75, -0.42, 0.5, 0.42, 0.075, { bone: WING_R, col: u, k: 0.12, rz: -0.35, ry: 0.35 }), B(0.6, 3.3, 0.42, 0.055, 0.055, 0.055, { bone: HEAD, col: G, glow: 1, k: 0.03 }), B(0.52, 3.66, 0.22, 0.055, 0.055, 0.055, { bone: HEAD, col: G, glow: 1, k: 0.03 }), B(0.4, 4.02, 0.0, 0.05, 0.05, 0.05, { bone: HEAD, col: G, glow: 1, k: 0.03 }),
          Lm(0.7, 2.3, 0.2, 1.52, 1.84, 0.68, 0.24, 0.17, { bone: ARM_R, col: b, k: 0.16 }), Lm(1.52, 1.84, 0.68, 2.02, 2.55, 1.05, 0.17, 0.1, { bone: FORE_R, col: b }), B(2.1, 2.84, 1.12, 0.2, 0.36, 0.12, { bone: FORE_R, col: u, k: 0.1 }),
          Lm(0.38, 0.95, 0.45, 0.86, 0.36, 1.2, 0.28, 0.2, { bone: LEG_R, col: b }), Lm(0.86, 0.36, 1.2, 1.25, 0.24, 1.85, 0.2, 0.08, { bone: SHIN_R, col: b }), Lm(1.25, 0.24, 1.85, 1.2, 0.55, 2.25, 0.08, 0.03, { bone: SHIN_R, col: u }),
          Lm(0.7, 0.9, 0.0, 1.4, 0.3, 0.3, 0.28, 0.17, { bone: LEG_R, col: b }), Lm(1.4, 0.3, 0.3, 2.1, 0.28, 0.15, 0.17, 0.05, { bone: SHIN_R, col: u }), Lm(0.5, 0.9, -0.5, 1.1, 0.3, -1.2, 0.27, 0.16, { bone: LEG_R, col: b }), Lm(1.1, 0.3, -1.2, 1.7, 0.26, -1.6, 0.16, 0.05, { bone: SHIN_R, col: u })
        ]));
      },
      hard: function () {
        const G = 0xff5ae8; let l = [];
        both(function (s) {
          [[0.2, 2.95, 0.68, 0.1], [0.4, 3.12, 0.66, 0.07], [0.34, 2.76, 0.66, 0.06], [0.13, 3.24, 0.7, 0.05]].forEach(function (e) { l.push([HEAD, part(sph(e[3]), s * e[0], e[1], e[2], G, { shine: 1, sy: 0.75 })], [HEAD, part(sph(e[3] * 0.4, 6), s * e[0], e[1], e[2] + e[3] * 0.78, 0x0a0312, { sy: 1.6 })]); });
          for (let i = 0; i < 6; i++) l.push([s < 0 ? FORE_L : FORE_R, part(sph(0.05, 8), s * (2.05 + (i % 2) * 0.1), 2.62 + i * 0.085, 1.23, 0xf0c8ff, { glow: 0.5, t: 0.9 })]);
          return [];
        });
        l.push([HEAD, part(horn([[0, 4.8, -0.85], [0, 5.2, -0.7], [0, 5.35, -0.25], [0, 5.1, 0.1]], 0.05, 0.02), 0, 0, 0, 0x8a68d8)], [HEAD, part(sph(0.15), 0, 5.02, 0.16, 0xffd9ff, { shine: 1.2 })]);     // a lure
        return l;
      }
    },
    { // Volthide, the stormbringer: a plated rhino with lightning rods for horns
      id: 'volthide', scale: 3.75, glow: [3.0, 2.5, 0.35], crack: 0.35, bump: 0.8,
      joints: { 8: [0.98, 2.84, 0.05], 9: [1.42, 2.1, 0.36] },
      skin: function () {
        const b = 0x47615c, d = 0x20302f, u = 0xc9b76a;
        return biped({ body: b, dark: d, belly: u, wide: 1.26, arm: 1.5, leg: 1.15 }).concat([
          B(0, 2.95, -0.3, 0.9, 0.56, 0.5, { bone: CHEST, col: d, k: 0.12 }), B(0, 2.3, -0.42, 0.84, 0.5, 0.42, { bone: SPINE, col: d, k: 0.1 }), B(0, 1.72, -0.5, 0.78, 0.4, 0.42, { bone: HIPS, col: d, k: 0.1 }),
          B(0, 3.42, 0.62, 0.42, 0.36, 0.46, { bone: HEAD, col: b }), Lm(0, 3.38, 0.85, 0, 3.2, 1.36, 0.3, 0.19, { bone: HEAD, col: b }), B(0, 3.62, 0.78, 0.36, 0.13, 0.36, { bone: HEAD, col: d, k: 0.08 }), Lm(0, 3.12, 0.7, 0, 2.98, 1.22, 0.23, 0.15, { bone: JAW, col: u, k: 0.03 }),
          B(0, 0.24, -3.5, 0.3, 0.24, 0.3, { bone: T4, col: d, k: 0.15 })
        ], pair([B(1.0, 3.06, -0.02, 0.5, 0.4, 0.5, { bone: ARM_R, col: d, k: 0.08 }), B(1.36, 1.98, 0.7, 0.29, 0.27, 0.34, { bone: FORE_R, col: d, k: 0.08 })]));
      },
      hard: function () {
        const Y = 0xffe25a, M = 0xd9dde2, W = 0xfff6d8;
        let l = [].concat(feet(1.15, M), on(HEAD, eyes(0.27, 3.5, 1.02, 0.065, 0xfff04a)), on(HEAD, [part(horn([[0, 3.42, 1.22], [0, 3.78, 1.62], [0, 4.25, 1.72]], 0.16, 0.02), 0, 0, 0, W)]), on(JAW, teeth(4, [-0.13, 3.1, 1.24], [0.13, 3.1, 1.24], 0.13, 1, W)));
        both(function (s) {
          const p = [[s * 0.3, 3.68, 0.5], [s * 0.78, 4.12, 0.3], [s * 0.86, 4.8, 0.34], [s * 0.62, 5.42, 0.5]], c = new THREE.CatmullRomCurve3(p.map(function (q) { return new V3(q[0], q[1], q[2]); }));
          l.push([HEAD, part(horn(p, 0.17, 0.05, { seg: 18 }), 0, 0, 0, M)], [HEAD, part(sph(0.13), p[3][0], p[3][1], p[3][2], Y, { shine: 1.4 })]);
          for (let i = 0; i < 6; i++) { const q = c.getPointAt(0.3 + i * 0.11); l.push([HEAD, part(new THREE.TorusGeometry(0.17 - i * 0.012, 0.035, 6, 14), q.x, q.y, q.z, Y, { rx: Math.PI / 2, ry: s * 0.12, glow: 0.8, t: 0.98 })]); }
          const f = s < 0 ? FORE_L : FORE_R;
          for (let i = -1; i <= 1; i++) l.push([f, part(cone(0.095, 0.4, 6), s * 1.34 + i * 0.18, 1.88, 1.08, M, { rx: 1.75 })]);
          for (let i = 0; i < 3; i++) l.push([s < 0 ? ARM_L : ARM_R, part(cone(0.12, 0.44, 6), s * (0.86 + i * 0.24), 3.46 - i * 0.12, -0.05, M, { rz: -s * (0.25 + i * 0.4), rx: -0.1 })]);
          l.push([T4, part(horn([[s * 0.1, 0.3, -3.6], [s * 0.36, 0.42, -3.85], [s * 0.3, 0.55, -4.2]], 0.1, 0.02), 0, 0, 0, M)]);
          return [];
        });
        // stacks of insulators down the back, like the ones on a power line
        [[CHEST, 3.42, -0.52, 1.0, -0.5], [SPINE, 2.72, -0.82, 1.1, -0.95], [HIPS, 2.02, -0.92, 0.95, -1.15], [T1, 1.4, -1.24, 0.72, -1.0], [T2, 1.02, -1.75, 0.52, -0.9]].forEach(function (q, i) {
          both(function (s) {
            for (let j = 0; j < 4; j++) l.push([q[0], part(new THREE.CylinderGeometry(0.15 * q[3] - j * 0.014, 0.19 * q[3] - j * 0.014, 0.07 * q[3], 12), s * 0.3 * q[3], q[1] + Math.cos(q[4]) * j * 0.13 * q[3], q[2] + Math.sin(q[4]) * j * 0.13 * q[3], j % 2 ? 0x5b4a2a : Y, { rx: q[4], glow: j % 2 ? 0 : 0.9, t: 0.85 - i * 0.18 })]);
            return [];
          });
        });
        return l;
      }
    },
    { // Cinderking, lord of ash: a black dragon with a crown of horns and fire under its hide
      id: 'cinderking', scale: 3.7, glow: [4.2, 0.85, 0.08], crack: 1, bump: 1.2,
      joints: { 3: [0, 2.95, 0.05], 4: [0, 3.9, 0.35], 5: [0, 3.82, 0.5], 19: [0.42, 2.95, -0.35] },
      skin: function () {
        const b = 0x2b2027, d = 0x120c10, u = 0x8a2c12;
        const p = biped({ body: b, dark: d, belly: u, wide: 0.98, arm: 0.95 }).filter(function (q) { return q.bone !== NECK; });
        return p.concat([
          Lm(0, 2.8, 0.05, 0, 3.4, 0.0, 0.44, 0.31, { bone: NECK, col: b, k: 0.22 }), Lm(0, 3.4, 0.0, 0, 3.92, 0.32, 0.31, 0.27, { bone: NECK, col: b, k: 0.15 }), Lm(0, 2.75, 0.34, 0, 3.5, 0.24, 0.3, 0.2, { bone: NECK, col: u, k: 0.1 }),
          B(0, 4.02, 0.48, 0.34, 0.28, 0.4, { bone: HEAD, col: b }), Lm(0, 3.97, 0.7, 0, 3.86, 1.36, 0.24, 0.13, { bone: HEAD, col: b }), B(0, 4.0, 1.36, 0.13, 0.08, 0.11, { bone: HEAD, col: d, k: 0.06 }), Lm(0, 3.76, 0.5, 0, 3.64, 1.24, 0.17, 0.09, { bone: JAW, col: u, k: 0.03 })
        ], pair([B(0.2, 4.2, 0.62, 0.12, 0.09, 0.2, { bone: HEAD, col: d, k: 0.08 }), Lm(0.4, 2.95, -0.32, 1.25, 3.7, -0.75, 0.17, 0.1, { bone: WING_R, col: b, k: 0.12 })]));
      },
      hard: function () {
        const H = 0xe8c9a0, D = 0x1a1115, W = 0xffeed0;
        let l = [].concat(spine(function (s) { return plate(LEAF, s * 0.72, s * 0.92); }, 0xff7a2a, 0xff7a2a, 0.95), feet(1.05, H), hands(0.98, H, 1.1), on(HEAD, eyes(0.22, 4.14, 0.86, 0.066, 0xffb31a)));
        // the crown
        [[0, 0.95, 0], [0.16, 0.86, 0.35], [0.3, 0.72, 0.72], [0.36, 0.52, 1.12]].forEach(function (q, i) {
          (i ? [-1, 1] : [1]).forEach(function (s) { l.push([HEAD, part(horn([[s * q[0], 4.18, 0.36], [s * (q[0] + Math.sin(q[2]) * q[1] * 0.5), 4.2 + Math.cos(q[2]) * q[1] * 0.45, 0.12], [s * (q[0] + Math.sin(q[2]) * q[1] * 0.86), 4.24 + Math.cos(q[2]) * q[1], 0.1]], 0.09, 0.012), 0, 0, 0, H)]); });
        });
        both(function (s) {
          l = l.concat(on(HEAD, teeth(6, [s * 0.19, 3.84, 0.82], [s * 0.08, 3.8, 1.42], 0.13, -1, W)), on(JAW, teeth(5, [s * 0.13, 3.78, 0.82], [s * 0.06, 3.71, 1.26], 0.11, 1, W)));
          // wings: three long fingers from the wrist, and skin stretched between them
          const w = s < 0 ? WING_L : WING_R, wr = [s * 1.25, 3.7, -0.75], tips = [[s * 2.05, 5.35, -1.0], [s * 3.05, 4.35, -1.25], [s * 2.9, 2.9, -1.2], [s * 1.75, 2.0, -0.95]], root = [s * 0.42, 2.3, -0.5], pos = [], idx = [];
          tips.forEach(function (t, i) { l.push([w, part(horn([wr, [(wr[0] + t[0]) / 2 + s * 0.12, (wr[1] + t[1]) / 2 + 0.14, (wr[2] + t[2]) / 2 - 0.12], t], 0.075, 0.015), 0, 0, 0, D)]); if (i === 0) l.push([w, part(cone(0.05, 0.22, 6), wr[0], wr[1] + 0.16, wr[2], H)]); });
          const rim = tips.concat([root]), N = 6;
          for (let i = 0; i < rim.length - 1; i++) {
            const a = rim[i], c = rim[i + 1], base = pos.length / 3;
            for (let j = 0; j <= N; j++) for (let k = 0; k <= N; k++) {
              const u = j / N, v = k / N, dip = 1 - Math.sin(v * Math.PI) * 0.2 * u;                       // the edge sags between the fingers
              const ex = BB.lerp(a[0], c[0], v), ey = BB.lerp(a[1], c[1], v), ez = BB.lerp(a[2], c[2], v);
              pos.push(BB.lerp(wr[0], ex, u * dip), BB.lerp(wr[1], ey, u * dip), BB.lerp(wr[2], ez, u * dip) - Math.sin(v * Math.PI) * u * 0.16);
            }
            for (let j = 0; j < N; j++) for (let k = 0; k < N; k++) { const q = base + j * (N + 1) + k; idx.push(q, q + 1, q + N + 1, q + N + 1, q + 1, q + N + 2); }
          }
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
          l.push([w, part(g, 0, 0, 0, 0x5a1410, { t: 0.6, glow: 0.05 })]);
          return [];
        });
        return l;
      }
    },
    { // Riku: small for a kaiju, on our side, and proud of the scarf
      id: 'riku', scale: 2.5, glow: [0.3, 2.2, 1.2], crack: 0, bump: 0.4, spots: 0.3,
      skin: function () {
        const b = 0x35c49a, d = 0x178a78, u = 0xfff0c0;
        return biped({ body: b, dark: d, belly: u, wide: 1.08, arm: 1.1, leg: 1.1 }).concat([
          B(0, 3.72, 0.42, 0.62, 0.54, 0.56, { bone: HEAD, col: b }), B(0, 3.56, 0.86, 0.42, 0.26, 0.32, { bone: HEAD, col: b, k: 0.14 }), B(0, 3.32, 0.74, 0.38, 0.13, 0.36, { bone: JAW, col: u, k: 0.03 }), B(0.09, 3.68, 1.15, 0.035, 0.03, 0.03, { cut: true, col: d, k: 0.03 }), B(-0.09, 3.68, 1.15, 0.035, 0.03, 0.03, { cut: true, col: d, k: 0.03 })
        ]);
      },
      hard: function () {
        const O = 0xffa53a, W = 0xfffaf0, R = 0xe8352b;
        let l = [].concat(spine(function (s) { return cone(s * 0.26, s * 0.62, 8); }, O, O, 0.95), feet(1.1, W), hands(1.08, W));
        both(function (s) {
          l.push([HEAD, part(sph(0.17, 16), s * 0.3, 3.86, 0.82, W)], [HEAD, part(sph(0.115, 14), s * 0.29, 3.87, 0.93, 0x14202a)], [HEAD, part(sph(0.04, 8), s * 0.26, 3.93, 1.03, 0xffffff, { shine: 0.5 })]);
          return [];
        });
        l = l.concat(on(HEAD, teeth(4, [-0.2, 3.44, 1.08], [0.2, 3.44, 1.08], 0.1, -1, W)));
        // the brigade's helmet, two sizes too small, and its scarf
        l.push([HEAD, part(new THREE.SphereGeometry(0.6, 22, 10, 0, 6.2832, 0, 1.2), 0, 3.83, 0.3, 0xf6efdc, { rx: -0.16 })], [HEAD, part(new THREE.TorusGeometry(0.565, 0.045, 6, 24), 0, 4.05, 0.27, 0xf6efdc, { rx: Math.PI / 2 - 0.16 })], [HEAD, part(X.rbox(0.17, 0.09, 0.7, 0.03), 0, 4.41, 0.21, R, { rx: -0.16 })]);
        l.push([NECK, part(new THREE.TorusGeometry(0.4, 0.14, 8, 20), 0, 3.12, 0.2, R, { rx: Math.PI / 2 - 0.35 })], [CHEST, part(X.rbox(0.34, 0.06, 1.2, 0.03), 0.16, 3.0, -0.75, R, { rx: 0.5, ry: 0.25 })], [CHEST, part(X.rbox(0.34, 0.06, 0.95, 0.03), -0.2, 2.92, -0.66, R, { rx: 0.65, ry: -0.3 })]);
        return l;
      }
    }
  ];

  // ---------- materials ----------

  // What both the skin and the hard parts share: a flash when hit, wounds that open and glow as it
  // weakens, and burning away at the end.
  const FX = [
    'uniform vec3 uGlow; uniform float uFlash; uniform float uCharge; uniform float uHeat; uniform float uGone; uniform float uCrack; uniform float uBump; uniform float uSpots; uniform float uWound; uniform float uEye; uniform vec4 uCold; uniform float uTime;',
    'float wave(float t) { return smoothstep(0.22, 0.0, abs(t - uCharge)) + step(t, uCharge) * 0.35 * step(0.001, uCharge); }'
  ].join('\n');

  function skinMat(u) {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.52 });
    return X.lit(m, function (sh) {
      Object.assign(sh.uniforms, u, { tNoise: U.tNoise, uTime: U.uTime });
      sh.vertexShader = sh.vertexShader.replace('void main() {', 'attribute float aGlow; varying vec3 vRest; varying float vGl;\nvoid main() {\n  vRest = position; vGl = aGlow;');
      sh.fragmentShader = sh.fragmentShader
        .replace('void main() {', 'varying vec3 vRest; varying float vGl;\n' + FX + X.NOISE + [
          '',
          'float hide(vec3 p) { float a = vn3(p * 6.5), b = vn3(p * 15.0); return (1.0 - abs(2.0 * a - 1.0)) * 0.62 + b * 0.38; }',        // pebbled skin with creases
          'void main() {',
          '  float eat = uGone > 0.0 ? vn3(vRest * 2.2) + vn3(vRest * 6.0) * 0.4 - uGone * 1.55 : 9.0; if (eat < 0.0) discard;'
        ].join('\n'))
        .replace('#include <color_fragment>', [
          '#include <color_fragment>',
          'float hd = hide(vRest), big = vn3(vRest * 1.4);',
          'diffuseColor.rgb *= mix(1.0, (0.5 + 0.75 * smoothstep(0.1, 0.8, hd)) * (0.72 + 0.56 * big), uSpots);',
          'float line = 1.0 - abs(2.0 * vn3(vRest * 1.9 + big) - 1.0);',
          'float open = pow(line, mix(26.0, 7.0, uWound)) * clamp(uCrack + uWound * 0.9, 0.0, 1.0);',
          'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.72, 0.95), uCold.w * 0.6);'
        ].join('\n'))
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.42, 0.75, hd); roughnessFactor = mix(roughnessFactor, 0.15, uCold.w);')
        .replace('#include <normal_fragment_maps>', [
          'vec2 st = vec2(0.03, 0.0); vec3 gr = vec3(hide(vRest + st.xyy), hide(vRest + st.yxy), hide(vRest + st.yyx)) - hd;',
          'vec3 dpx = dFdx(vRest), dpy = dFdy(vRest), wx = dFdx(-vViewPosition), wy = dFdy(-vViewPosition);',
          // the slope of the skin is known in the rest pose; carry it over to the posed surface along the two screen directions
          'float hx = dot(gr, dpx) / 0.03, hy = dot(gr, dpy) / 0.03; vec3 r1 = cross(wy, normal), r2 = cross(normal, wx); float det = dot(wx, r1);',
          'normal = normalize(abs(det) * normal - sign(det) * (hx * r1 + hy * r2) * 0.055 * uBump * (0.6 + 0.0 * det));'
        ].join('\n'))
        .replace('#include <emissivemap_fragment>', [
          '#include <emissivemap_fragment>',
          'float body = clamp((vRest.z + 3.4) / 4.6, 0.0, 1.0);',
          'float beat = 0.7 + 0.3 * sin(uTime * 2.6 + big * 9.0);',
          'totalEmissiveRadiance += uGlow * (vGl * (0.55 + 1.6 * uHeat + 1.2 * wave(body)) * beat + open * (0.55 + 0.9 * uHeat + 1.4 * wave(body)) * beat);',
          'float edge = 1.0 - saturate(dot(normal, normalize(vViewPosition))); totalEmissiveRadiance += vec3(1.5, 1.35, 1.15) * uFlash * (0.12 + 2.6 * edge * edge);',      // hits light it up from the outline inwards
          'totalEmissiveRadiance += vec3(9.0, 2.6, 0.4) * smoothstep(0.14, 0.0, eat);'
        ].join('\n'));
    }, 'kaiju');
  }
  function hardMat(u) {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, side: THREE.DoubleSide });
    return X.lit(m, function (sh) {
      Object.assign(sh.uniforms, u, { tNoise: U.tNoise, uTime: U.uTime });
      sh.vertexShader = sh.vertexShader.replace('void main() {', 'attribute vec4 aDat; varying vec3 vRest; varying vec4 vDat;\nvoid main() {\n  vRest = position; vDat = aDat;');
      sh.fragmentShader = sh.fragmentShader
        .replace('void main() {', 'varying vec3 vRest; varying vec4 vDat;\n' + FX + X.NOISE + '\nvoid main() {\n  float eat = uGone > 0.0 ? vn3(vRest * 2.2) + vn3(vRest * 6.0) * 0.4 - uGone * 1.55 : 9.0; if (eat < 0.0) discard;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= 0.72 + 0.5 * vn3(vRest * 9.0);')
        .replace('#include <emissivemap_fragment>', [
          '#include <emissivemap_fragment>',
          'totalEmissiveRadiance += uGlow * vDat.y * (0.16 + 0.5 * uHeat + 1.7 * wave(vDat.x)) * (0.75 + 0.25 * sin(uTime * 3.0 + vRest.y * 5.0));',
          'totalEmissiveRadiance += vColor * vDat.z * uEye;',
          'totalEmissiveRadiance += vec3(1.3, 1.2, 1.0) * uFlash;',
          'totalEmissiveRadiance += vec3(9.0, 2.6, 0.4) * smoothstep(0.14, 0.0, eat);'
        ].join('\n'));
    }, 'kaijuHard');
  }

  // ---------- building one ----------

  // Sculpting takes a moment, so each is made once. The next ones up are made ahead of time, a small
  // helping per frame, so that nobody ever waits for a monster.
  const models = {}, queue = [];
  let job = null;
  function model(i) {
    if (models[i]) return models[i];
    const run = job && job.i === i ? job.run : sculpt(i);     // needed right now: do all that is left of it
    let r;
    do r = run.next(); while (!r.done);
    if (job && job.i === i) job = null;
    return (models[i] = r.value);
  }
  function* sculpt(i) {
    const sp = SPEC[i], J = Object.assign({}, JOINTS, sp.joints), pos = [];
    for (let b = 0; b < PARENT.length; b++) {
      const mirrored = { 6: 8, 7: 9, 10: 12, 11: 13, 18: 19 }[b], p = J[mirrored || b];
      pos.push(new V3(mirrored ? -p[0] : p[0], p[1], p[2]));
    }
    const skin = yield* S.slowly(sp.skin(), { cell: LITE ? 0.13 : 0.085, nBones: 20, blend: 0.16, rough: sp.rough });
    const byBone = {};
    sp.hard().forEach(function (h) { (byBone[h[0]] = byBone[h[0]] || []).push(h[1]); });
    const hard = Object.keys(byBone).map(function (b) { b = +b; return { bone: b, g: X.merge(byBone[b], true).translate(-pos[b].x, -pos[b].y, -pos[b].z) }; });
    return { spec: sp, pos: pos, skin: skin, hard: hard };
  }
  K.ready = function (i) { return !!models[i]; };
  K.prepare = function (list) { queue.length = 0; list.forEach(function (i) { if (!models[i]) queue.push(i); }); };
  // Called every frame: spends about ms milliseconds on the next model that will be wanted.
  K.work = function (ms) {
    const until = performance.now() + ms;
    while (performance.now() < until) {
      if (!job) {
        while (queue.length && models[queue[0]]) queue.shift();
        if (!queue.length) return;
        job = { i: queue[0], run: sculpt(queue.shift()) };
      }
      const r = job.run.next();
      if (r.done) { models[job.i] = r.value; job = null; }
    }
  };

  // One kaiju on stage. drive holds what it is doing; update() turns that into a pose.
  K.make = function (i) {
    const M = model(i), sp = M.spec, bones = [], root = new THREE.Group(), body = new THREE.Group();
    const u = {
      uGlow: { value: new V3().fromArray(sp.glow) }, uFlash: { value: 0 }, uCharge: { value: 0 }, uHeat: { value: 0 }, uGone: { value: 0 }, uCrack: { value: sp.crack }, uBump: { value: sp.bump }, uSpots: { value: sp.spots === undefined ? 1 : sp.spots },
      uWound: { value: 0 }, uEye: { value: 5 }, uCold: { value: new THREE.Vector4(0, 0, 0, 0) }
    };
    for (let b = 0; b < PARENT.length; b++) {
      const bone = new THREE.Bone(), p = PARENT[b];
      bone.position.copy(M.pos[b]);
      if (p >= 0) { bone.position.sub(M.pos[p]); bones[p].add(bone); }
      bones.push(bone);
    }
    const mesh = new THREE.SkinnedMesh(M.skin, skinMat(u)), hm = hardMat(u);
    mesh.add(bones[0]);
    mesh.updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton(bones));
    mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true;
    M.hard.forEach(function (h) { const m = new THREE.Mesh(h.g, hm); m.frustumCulled = false; m.castShadow = m.receiveShadow = true; bones[h.bone].add(m); });
    body.add(mesh); body.scale.setScalar(sp.scale); root.add(body);

    const rest = bones.map(function (b) { return b.position.clone(); });
    const k = {
      spec: sp, root: root, body: body, bones: bones, u: u, mouth: new V3(), t: Math.random() * 10,
      // drives, all 0..1 unless noted: walk speed, jaw, looking up (-1..1), looking left/right (radians),
      // breath charge, breath on, arm raised (-1 left, 1 right, 2 both), arm slammed, leg raised (+/-1), pain, fury, falling
      drive: { walk: 0, jaw: 0, pitch: 0, yaw: 0, charge: 0, fire: 0, raise: 0, slam: 0, stomp: 0, hurt: 0, rage: 0, fall: 0, crouch: 0, stagger: 0 },
      now: { walk: 0, jaw: 0, pitch: 0, yaw: 0, raiseL: 0, raiseR: 0, slam: 0, stomp: 0, crouch: 0, stagger: 0 }, step: 0, foot: 0
    };
    k.update = function (dt) { pose(k, dt, rest); };
    k.dispose = function () { X.free(mesh.material); X.free(hm); mesh.skeleton.dispose(); };
    return k;
  };

  // Big things move slowly and late: every drive is eased, and the tail follows the hips with a lag.
  function pose(k, dt, rest) {
    const d = k.drive, n = k.now, b = k.bones, sp = k.spec, e = function (key, to, rate) { n[key] = BB.damp(n[key], to, rate, dt); return n[key]; };
    k.t += dt;
    const t = k.t, w = e('walk', d.walk, 4), jaw = e('jaw', Math.max(d.jaw, d.fire), 12), pitch = e('pitch', d.pitch * (sp.stiff || 1), 7), yaw = e('yaw', d.yaw, 5);
    const rl = e('raiseL', d.raise === -1 || d.raise === 2 ? 1 : 0, 7), rr = e('raiseR', d.raise === 1 || d.raise === 2 ? 1 : 0, 7), sl = e('slam', d.slam, 18), st = e('stomp', Math.abs(d.stomp), 10), cr = e('crouch', d.crouch, 6), sg = e('stagger', d.stagger, 6);
    k.step += dt * (3.0 + d.rage * 1.4) * w;
    const s = Math.sin(k.step), c = Math.cos(k.step), br = Math.sin(t * 1.5), br2 = Math.sin(t * 1.5 - 0.7), shake = d.rage * Math.sin(t * 37) * 0.012 + d.hurt * Math.sin(t * 60) * 0.03;
    const R = function (i, x, y, z) { b[i].rotation.set(x, y || 0, z || 0); };

    b[HIPS].position.y = rest[HIPS].y + Math.abs(c) * 0.07 * w - cr * 0.22 + (sp.float ? Math.sin(t * 1.2) * 0.09 + 0.06 : br * 0.012) - sg * 0.16;
    b[HIPS].position.x = s * 0.09 * w; b[HIPS].position.z = -sg * 0.25;
    R(HIPS, 0.02 * br, s * 0.12 * w, s * 0.05 * w);
    R(SPINE, 0.05 + br * 0.018 + cr * 0.16 - pitch * 0.12 - sg * 0.18 + shake, -s * 0.09 * w + yaw * 0.2, -s * 0.04 * w);
    R(CHEST, 0.03 + br2 * 0.022 + cr * 0.12 - pitch * 0.14 + sl * 0.3 - sg * 0.12, -s * 0.1 * w + yaw * 0.25 + (rr - rl) * -0.16, shake);
    R(NECK, -0.04 + br2 * 0.02 - pitch * 0.26 - sg * 0.1 + d.fire * 0.12, yaw * 0.3 + Math.sin(t * 0.7) * 0.05, 0);
    R(HEAD, -pitch * 0.34 + br * 0.02 - jaw * 0.16 + cr * -0.16, yaw * 0.35 + Math.sin(t * 0.43) * 0.07, Math.sin(t * 0.9) * 0.03 + shake * 2);
    R(JAW, jaw * (sp.id === 'duskmaw' ? 0.62 : 0.72) + 0.05 + br * 0.02, 0, 0);

    const arm = function (up, fore, side, raise, ph) {
      const slam = raise * sl;
      R(up, -0.12 + ph * 0.3 * w + br2 * 0.04 - raise * 2.15 + slam * 2.7 - pitch * 0.25 - d.rage * 0.12, 0, side * (0.1 + raise * 0.28 + pitch * 0.32 + br * 0.02));
      R(fore, -0.2 - raise * 0.55 + slam * 0.7 + Math.sin(t * 1.1 + side) * 0.05 - pitch * 0.2, 0, 0);
    };
    arm(ARM_L, FORE_L, -1, rl, s); arm(ARM_R, FORE_R, 1, rr, -s);
    const leg = function (up, shin, side, ph) {
      const lift = Math.max(0, ph) * w + (d.stomp * side > 0 ? st * 1.5 : 0);
      R(up, -ph * 0.38 * w - lift * 0.42 - cr * 0.3 + sg * 0.15, 0, side * 0.02);
      R(shin, lift * 0.75 + cr * 0.5 - sg * 0.1, 0, 0);
    };
    leg(LEG_L, SHIN_L, -1, s); leg(LEG_R, SHIN_R, 1, -s);
    if (sp.float) { R(LEG_L, 0.06 * Math.sin(t * 1.3), 0.1 * Math.sin(t * 0.9), 0.05 * Math.sin(t * 1.7)); R(LEG_R, 0.06 * Math.sin(t * 1.3 + 2), 0.1 * Math.sin(t * 0.9 + 2), 0.05 * Math.sin(t * 1.7 + 1)); R(SHIN_L, 0.1 * Math.sin(t * 1.6), 0.22 * Math.sin(t * 1.1), 0); R(SHIN_R, 0.1 * Math.sin(t * 1.6 + 2), 0.22 * Math.sin(t * 1.1 + 2), 0); }
    for (let i = 0; i < 4; i++) R(T1 + i, 0.03 * Math.sin(t * 1.1 - i * 0.7) + (i === 0 ? -0.05 : 0), (0.16 + i * 0.05) * Math.sin((w > 0.2 ? k.step : t * 0.9) - i * 0.75) * (0.8 + d.rage * 0.7), 0);
    const flap = sp.id === 'cinderking' ? Math.sin(t * (1.6 + d.rage * 2)) * 0.14 + pitch * 0.35 - 0.1 : Math.sin(t * 1.8) * 0.2;
    R(WING_L, 0, flap * 0.7, -flap); R(WING_R, 0, -flap * 0.7, flap);

    // going down: it staggers, then topples over backwards
    const f = d.fall;
    k.body.rotation.x = -Math.min(1, f * f * 1.15) * 1.42;
    k.body.position.y = f > 0 ? Math.sin(Math.min(1, f) * Math.PI) * 0.6 : 0;

    const un = k.u;
    un.uCharge.value = d.charge * 1.15; un.uFlash.value = d.hurt * 0.5; un.uHeat.value = Math.max(d.rage * 0.7, d.fire); un.uEye.value = 4.5 + d.rage * 4 + d.charge * 5;
    b[JAW].getWorldPosition(k.mouth);
    k.mouth.z += 0.75 * k.body.scale.z;
  }
})(window.BB);
