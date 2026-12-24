// Sculpting: turns a list of soft shapes (balls, tapered limbs) into one smooth skin.
//
// Every shape can say how far any point in space is from its surface. Blending those distances
// instead of just taking the nearest makes shapes melt into each other like clay. The blended
// field is sampled on a grid, and wherever it changes sign the skin passes through: "surface
// nets" puts one corner in each such cell, at the average of the crossings on its edges, and
// joins neighbouring cells with squares.
//
// Shapes:  S.ball(x, y, z, rx, ry, rz, o)                    an ellipsoid
//          S.limb(ax, ay, az, bx, by, bz, r0, r1, o)         a rounded cone from a to b
// o: { col: hex, k: how softly it melts into the rest, bone: index, cut: true to carve it away, rz/rx: turn (balls) }
(function (BB) {
  'use strict';
  if (!window.THREE) return;

  const S = BB.Sculpt = {}, col = new THREE.Color();

  function prim(t, o) {
    o = o || {};
    col.setHex(o.col === undefined ? 0xffffff : o.col);
    return { t: t, k: o.k === undefined ? 0.12 : o.k, r: col.r, g: col.g, b: col.b, bone: o.bone || 0, cut: !!o.cut, glow: o.glow || 0 };
  }
  S.ball = function (x, y, z, rx, ry, rz, o) {
    const p = prim(0, o), q = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-(o && o.rx || 0), -(o && o.ry || 0), -(o && o.rz || 0), 'ZYX')).elements;
    p.x = x; p.y = y; p.z = z; p.a = rx; p.c = ry === undefined ? rx : ry; p.e = rz === undefined ? rx : rz;
    p.m = o && (o.rx || o.ry || o.rz) ? q : null;
    p.reach = Math.max(p.a, p.c, p.e);
    return p;
  };
  S.limb = function (ax, ay, az, bx, by, bz, r0, r1, o) {
    const p = prim(1, o);
    p.x = ax; p.y = ay; p.z = az; p.dx = bx - ax; p.dy = by - ay; p.dz = bz - az;
    p.l2 = p.dx * p.dx + p.dy * p.dy + p.dz * p.dz; p.r0 = r0; p.r1 = r1;
    p.reach = Math.sqrt(p.l2) + Math.max(r0, r1);
    return p;
  };
  // The same shape on the other side of the body. bone tells which bone moves the copy.
  S.flip = function (p, bone) {
    const q = Object.assign({}, p);
    q.x = -p.x;
    if (p.t) q.dx = -p.dx;
    if (p.m) { const e = p.m; q.m = [e[0], -e[1], -e[2], 0, -e[4], e[5], e[6], 0, -e[8], e[9], e[10], 0]; }
    if (bone !== undefined) q.bone = bone;
    return q;
  };
  // [left shapes] -> both sides. bones: { left: right }
  S.pair = function (list, bones) { return list.concat(list.map(function (p) { return S.flip(p, bones && p.bone in bones ? bones[p.bone] : p.bone); })); };

  function dist(p, x, y, z) {
    x -= p.x; y -= p.y; z -= p.z;
    if (p.t) {
      let h = (x * p.dx + y * p.dy + z * p.dz) / p.l2;
      h = h < 0 ? 0 : h > 1 ? 1 : h;
      x -= p.dx * h; y -= p.dy * h; z -= p.dz * h;
      return Math.sqrt(x * x + y * y + z * z) - (p.r0 + (p.r1 - p.r0) * h);
    }
    if (p.m) { const e = p.m, a = e[0] * x + e[4] * y + e[8] * z, b = e[1] * x + e[5] * y + e[9] * z, c = e[2] * x + e[6] * y + e[10] * z; x = a; y = b; z = c; }
    const u = x / p.a, v = y / p.c, w = z / p.e, k0 = Math.sqrt(u * u + v * v + w * w);
    if (k0 < 0.001) return -Math.min(p.a, p.c, p.e);
    const u2 = u / p.a, v2 = v / p.c, w2 = w / p.e;
    return k0 * (k0 - 1) / Math.sqrt(u2 * u2 + v2 * v2 + w2 * w2);
  }

  function field(ps, x, y, z) {
    let d = 1e3;
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i], e = dist(p, x, y, z), k = p.k;
      if (p.cut) { const h = Math.max(k - Math.abs(-e - d), 0) / k; d = Math.max(d, -e) + h * h * k * 0.25; }
      else { const h = Math.max(k - Math.abs(e - d), 0) / k; d = Math.min(d, e) - h * h * k * 0.25; }
    }
    return d;
  }

  // o: { cell: grid step, rough: fn(x, y, z) -> push the skin in or out, nBones, own: true to return bones for skinning }
  // Returns a geometry with position, normal, color, plus skinIndex / skinWeight, plus boneW (a plain
  // array of [bone, weight] of the strongest bone that is not 0) for the crowd's simpler animation.
  S.build = function (ps, o) {
    const run = S.slowly(ps, o);
    let r;
    do r = run.next(); while (!r.done);
    return r.value;
  };
  // The same work in small helpings: a generator that pauses now and then and returns the geometry at the end.
  S.slowly = function* (ps, o) {
    const cell = o.cell, rough = o.rough, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    ps.forEach(function (p) {
      if (p.cut) return;
      const pts = p.t ? [[p.x, p.y, p.z, p.r0], [p.x + p.dx, p.y + p.dy, p.z + p.dz, p.r1]] : [[p.x, p.y, p.z, p.m ? p.reach : 0]];
      pts.forEach(function (q) {
        const r = p.t || p.m ? [q[3], q[3], q[3]] : [p.a, p.c, p.e];
        for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], q[i] - r[i]); hi[i] = Math.max(hi[i], q[i] + r[i]); }
      });
    });
    const pad = cell * 2.5, ox = lo[0] - pad, oy = lo[1] - pad, oz = lo[2] - pad;
    const nx = Math.ceil((hi[0] - lo[0] + pad * 2) / cell) + 1, ny = Math.ceil((hi[1] - lo[1] + pad * 2) / cell) + 1, nz = Math.ceil((hi[2] - lo[2] + pad * 2) / cell) + 1;
    const val = new Float32Array(nx * ny * nz), F = function (x, y, z) { return field(ps, x, y, z) + (rough ? rough(x, y, z) : 0); };

    // Most of the box is empty: test it in blocks first, and only sample the ones the skin runs through.
    const B = 7, half = (B * 0.5 + 0.5) * cell * 1.75;
    for (let bz = 0; bz < nz; bz += B) for (let by = 0; by < ny; by += B) { yield; for (let bx = 0; bx < nx; bx += B) {
      const m = F(ox + (bx + B / 2) * cell, oy + (by + B / 2) * cell, oz + (bz + B / 2) * cell), far = Math.abs(m) > half * 1.35 + 0.06;
      const ex = Math.min(nx, bx + B), ey = Math.min(ny, by + B), ez = Math.min(nz, bz + B);
      for (let k = bz; k < ez; k++) for (let j = by; j < ey; j++) for (let i = bx; i < ex; i++) val[(k * ny + j) * nx + i] = far ? m : F(ox + i * cell, oy + j * cell, oz + k * cell);
    } }

    const vid = new Int32Array(nx * ny * nz).fill(-1), pos = [], idx = [], v = new Float32Array(8);
    for (let k = 0; k < nz - 1; k++) { yield; for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const at = (k * ny + j) * nx + i;
      let mask = 0;
      for (let c = 0; c < 8; c++) { v[c] = val[at + (c & 1) + (c >> 1 & 1) * nx + (c >> 2) * nx * ny]; if (v[c] < 0) mask |= 1 << c; }
      if (mask === 0 || mask === 255) continue;
      let sx = 0, sy = 0, sz = 0, n = 0;
      for (let c = 0; c < 8; c++) for (let ax = 1; ax < 8; ax <<= 1) {
        if (c & ax) continue;
        const e = c | ax;
        if ((v[c] < 0) === (v[e] < 0)) continue;
        const t = v[c] / (v[c] - v[e]);
        sx += (c & 1) + (ax === 1 ? t : 0); sy += (c >> 1 & 1) + (ax === 2 ? t : 0); sz += (c >> 2) + (ax === 4 ? t : 0); n++;
      }
      vid[at] = pos.length / 3;
      pos.push(ox + (i + sx / n) * cell, oy + (j + sy / n) * cell, oz + (k + sz / n) * cell);
    } }
    yield;
    const quad = function (a, b, c, d, flip) { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d); };
    const Y = nx, Z = nx * ny;
    for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const at = (k * ny + j) * nx + i, s = val[at] < 0;
      if (s !== val[at + 1] < 0) quad(vid[at], vid[at - Y], vid[at - Y - Z], vid[at - Z], !s);
      if (s !== val[at + Y] < 0) quad(vid[at], vid[at - Z], vid[at - 1 - Z], vid[at - 1], !s);
      if (s !== val[at + Z] < 0) quad(vid[at], vid[at - 1], vid[at - 1 - Y], vid[at - Y], !s);
    }

    // Colour, bones and the direction of the surface at every corner, straight from the shapes.
    const n = pos.length / 3, nor = new Float32Array(n * 3), cs = new Float32Array(n * 3), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), glow = new Float32Array(n), boneW = [];
    const w = new Float32Array(o.nBones || 32), e = cell * 0.55, tight = 1 / (o.blend || cell * 2.2);
    for (let i = 0; i < n; i++) {
      if (i % 150 === 0) yield;
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      const a = F(x + e, y - e, z - e), b = F(x - e, y - e, z + e), c = F(x - e, y + e, z - e), d = F(x + e, y + e, z + e);
      let gx = a - b - c + d, gy = -a - b + c + d, gz = -a + b - c + d;
      const l = Math.hypot(gx, gy, gz) || 1;
      nor[i * 3] = gx / l; nor[i * 3 + 1] = gy / l; nor[i * 3 + 2] = gz / l;
      w.fill(0);
      let r = 0, g = 0, bl = 0, gl = 0, sum = 0, bs = 0;
      for (let j = 0; j < ps.length; j++) {
        const p = ps[j];
        if (p.cut) { const q = Math.exp(-Math.max(0, Math.abs(dist(p, x, y, z))) * tight * 2.4) * 2.5; r += p.r * q; g += p.g * q; bl += p.b * q; gl += p.glow * q; sum += q; continue; }
        const di = Math.max(0, dist(p, x, y, z)), q = Math.exp(-di * tight), q2 = q * q;
        r += p.r * q2; g += p.g * q2; bl += p.b * q2; gl += p.glow * q2; sum += q2;
        w[p.bone] += q; bs += q;
      }
      cs[i * 3] = r / sum; cs[i * 3 + 1] = g / sum; cs[i * 3 + 2] = bl / sum; glow[i] = gl / sum;
      let total = 0;
      for (let s = 0; s < 4; s++) {
        let best = 0; for (let j = 1; j < w.length; j++) if (w[j] > w[best]) best = j;
        if (w[best] <= 0.02 * bs) break;
        si[i * 4 + s] = best; sw[i * 4 + s] = w[best]; total += w[best]; w[best] = 0;
      }
      let bb = 0, bw = 0;
      for (let s = 0; s < 4; s++) { sw[i * 4 + s] /= total; if (si[i * 4 + s] > 0 && sw[i * 4 + s] > bw) { bb = si[i * 4 + s]; bw = sw[i * 4 + s]; } }
      boneW.push(bb, bw);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(cs, 3));
    geo.setAttribute('aGlow', new THREE.BufferAttribute(glow, 1));
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    geo.setIndex(idx);
    geo.userData.boneW = boneW;
    return geo;
  };

  // The skin of a crowd creature: its strongest moving part and how far it follows it, in aDat.
  S.crowd = function (ps, o) {
    const g = S.build(ps, o), bw = g.userData.boneW, n = bw.length / 2, a = new Float32Array(n * 4), gl = g.attributes.aGlow;
    for (let i = 0; i < n; i++) { a[i * 4] = bw[i * 2]; a[i * 4 + 1] = BB.clamp(bw[i * 2 + 1] * 1.25 - 0.1, 0, 1); a[i * 4 + 3] = gl.getX(i); }
    g.setAttribute('aDat', new THREE.BufferAttribute(a, 4));
    g.deleteAttribute('skinIndex'); g.deleteAttribute('skinWeight'); g.deleteAttribute('aGlow');
    return g;
  };
})(window.BB);
