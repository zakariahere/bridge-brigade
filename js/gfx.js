// Shared graphics plumbing: the colour pipeline, the uniforms every material reads, the material
// factory, noise, and small geometry helpers. Everything that draws builds on this file.
//
// All lighting maths happens in linear light with values that may go far above 1.0 (HDR). Hex
// colours are converted on the way in, and post.js turns the result back into a picture for the
// screen at the very end. That is what lets a muzzle flash really outshine a white wall.
(function (BB) {
  'use strict';
  if (!window.THREE) return;

  const X = BB.Gfx = {};
  THREE.ColorManagement.legacyMode = false;

  // Phones and tablets get a lighter picture: fewer lights, smaller shadow map, no mirrors.
  const LITE = X.lite = BB.LITE;
  const NL = X.LIGHTS = LITE ? 2 : 6;

  // ---------- uniforms shared by every material ----------
  // Changing a value here changes it everywhere at once: materials hold a reference, not a copy.
  const U = X.U = {
    uTime: { value: 0 },
    uRim: { value: new THREE.Color(0, 0, 0) },
    uFogSun: { value: new THREE.Vector3(0, 0, -1) },          // where the glow in the haze is
    uFogSunCol: { value: new THREE.Color(0, 0, 0) },
    uMist: { value: new THREE.Vector4(0.002, -9, 0.2, 8) },   // density, height of the sea, how fast it thins out upwards, tightness of the sun's glow
    uLamp: { value: new THREE.Vector4(0, 0, 0, 0) },          // street lamps: colour, and where along the bridge the first one stands
    uFxP: { value: [] },                                      // explosion lights: position, 1 / reach squared
    uFxC: { value: [] }                                       // ...and colour
  };
  for (let i = 0; i < NL; i++) { U.uFxP.value.push(new THREE.Vector4(0, -999, 0, 1)); U.uFxC.value.push(new THREE.Vector3()); }

  function share(shader) { for (const k in U) if (!(k in shader.uniforms)) shader.uniforms[k] = U[k]; }
  // Any material that does not set its own hook inherits this one from the prototype.
  THREE.Material.prototype.onBeforeCompile = function (shader) { share(shader); };
  X.share = share;

  // ---------- haze ----------
  // Replaces three.js's flat fog. Distance fades things into the haze, a thin mist hugs the water,
  // and both light up towards the sun, so the bridge dissolves into glow instead of into grey.
  THREE.ShaderChunk.fog_pars_vertex = '#ifdef USE_FOG\n  varying vec3 vFogW;\n#endif';
  THREE.ShaderChunk.fog_vertex = '#ifdef USE_FOG\n  vFogW = mvPosition.xyz * mat3(viewMatrix) + cameraPosition;\n#endif';
  THREE.ShaderChunk.fog_pars_fragment = [
    '#ifdef USE_FOG',
    '  uniform vec3 fogColor; uniform float fogNear; uniform float fogFar;',
    '  uniform vec3 uFogSun; uniform vec3 uFogSunCol; uniform vec4 uMist;',
    '  varying vec3 vFogW;',
    '  vec4 bbHaze(vec3 w) {',
    '    vec3 d = w - cameraPosition; float l = length(d); d /= max(l, 0.001);',
    '    float f = smoothstep(fogNear, fogFar, l); f *= f;',
    '    f = 1.0 - (1.0 - f) * exp(-l * uMist.x * exp(-max(w.y - uMist.y, 0.0) * uMist.z));',
    '    return vec4(fogColor + uFogSunCol * pow(max(dot(d, uFogSun), 0.0), uMist.w), f);',
    '  }',
    '#endif'
  ].join('\n');
  THREE.ShaderChunk.fog_fragment = [
    '#ifdef USE_FOG',
    '  vec4 hz = bbHaze(vFogW);',
    '  #ifdef BB_ADD',
    '    gl_FragColor.rgb *= 1.0 - hz.a;',          // light laid over the picture fades out; it must not add haze of its own
    '  #else',
    '    gl_FragColor.rgb = mix(gl_FragColor.rgb, hz.rgb, hz.a);',
    '  #endif',
    '#endif'
  ].join('\n');

  // ---------- noise ----------
  // One small texture of random numbers. Reading it with a smoothed coordinate gives cheap value
  // noise at any scale. The green channel is the red one shifted, which makes 3D noise possible
  // with a single lookup (two neighbouring slices sit side by side).
  X.noiseTex = (function () {
    const N = 256, rng = BB.mulberry32(20261224), r = new Float32Array(N * N), a = new Uint16Array(N * N * 4), h = THREE.DataUtils.toHalfFloat;
    for (let i = 0; i < r.length; i++) r[i] = rng();
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = y * N + x;
      a[i * 4] = h(r[i]);
      a[i * 4 + 1] = h(r[((y + 17) % N) * N + (x + 37) % N]);
      a[i * 4 + 2] = h(rng());
      a[i * 4 + 3] = h(1);
    }
    const t = new THREE.DataTexture(a, N, N, THREE.RGBAFormat, THREE.HalfFloatType);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    return t;
  })();
  U.tNoise = { value: X.noiseTex };
  X.NOISE = [
    'uniform sampler2D tNoise;',
    'float vn(vec2 p) { vec2 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f); return texture2DLodEXT(tNoise, (i + f + 0.5) / 256.0, 0.0).r; }',
    'float vn3(vec3 p) { vec3 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f);',
    '  vec2 rg = texture2DLodEXT(tNoise, (i.xy + vec2(37.0, 17.0) * i.z + f.xy + 0.5) / 256.0, 0.0).rg; return mix(rg.x, rg.y, f.z); }',
    'float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * vn(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3; a *= 0.5; } return s; }'
  ].join('\n');
  // The same for vertex shaders, where reading a texture goes by another name.
  X.VNOISE = '#if __VERSION__ >= 300\n#define vLod textureLod\n#else\n#define vLod texture2DLod\n#endif\n' + X.NOISE.replace(/texture2DLodEXT/g, 'vLod');

  // ---------- lit surfaces ----------
  // Physically based shading, plus three things of our own: the pools of light under the street
  // lamps (worked out from the lamps' even spacing, so a hundred of them cost the same as two),
  // the explosion lights, and a rim of sky colour where a surface turns edge-on to the camera.
  const LAMP_X = X.LAMP_X = 5.4, LAMP_Y = X.LAMP_Y = 6.2, LAMP_STEP = X.LAMP_STEP = 24;
  const LIT_DECL = [
    'uniform vec3 uRim; uniform vec4 uLamp; uniform vec4 uFxP[' + NL + ']; uniform vec3 uFxC[' + NL + '];',
    'vec3 bbLights(vec3 w, vec3 n) {',
    '  vec3 sum = vec3(0.0);',
    '  if (uLamp.x > 0.0) {',
    '    float zi = floor((w.z - uLamp.w) / ' + LAMP_STEP + '.0 + 0.5) * ' + LAMP_STEP + '.0 + uLamp.w;',
    '    vec3 a = vec3(-' + LAMP_X + ', ' + LAMP_Y + ', zi) - w, b = vec3(' + LAMP_X + ', ' + LAMP_Y + ', zi) - w;',
    '    float da = dot(a, a), db = dot(b, b);',
    '    sum += uLamp.rgb * smoothstep(-0.2, 1.0, a.y) * (max(dot(n, a), 0.0) / (sqrt(da) * (1.0 + da * da * 0.00034)) + max(dot(n, b), 0.0) / (sqrt(db) * (1.0 + db * db * 0.00034)));',
    '  }',
    '  for (int i = 0; i < ' + NL + '; i++) {',
    '    vec3 l = uFxP[i].xyz - w; float d2 = dot(l, l), k = max(1.0 - d2 * uFxP[i].w, 0.0);',
    '    sum += uFxC[i] * (k * k * max(dot(n, l) * inversesqrt(d2 + 0.01) * 0.78 + 0.22, 0.0));',
    '  }',
    '  return sum;',
    '}'
  ].join('\n');
  X.LIT_DECL = LIT_DECL;

  function litPatch(shader) {
    share(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', LIT_DECL + '\nvoid main() {')
      .replace('#include <lights_fragment_end>', [
        '#include <lights_fragment_end>',
        'vec3 bbW = (-vViewPosition) * mat3(viewMatrix) + cameraPosition;',
        'vec3 bbN = normal * mat3(viewMatrix);',
        // pale things take less of it than they should, or every helmet under a street lamp turns into a light bulb
        'reflectedLight.directDiffuse += bbLights(bbW, bbN) * material.diffuseColor / (1.0 + 1.7 * dot(material.diffuseColor, vec3(0.3333)));'
      ].join('\n'))
      .replace('#include <output_fragment>', [
        'float bbRim = 1.0 - saturate(dot(normal, normalize(vViewPosition)));',
        'outgoingLight += uRim * (bbRim * bbRim * bbRim) * (0.3 + 0.7 * diffuseColor.rgb);',
        '#include <output_fragment>'
      ].join('\n'));
  }

  // extra(shader) lets a caller add its own changes; key must then name them, because three.js
  // reuses a compiled program for any material whose key is the same.
  X.lit = function (m, extra, key) {
    m.onBeforeCompile = function (shader) { litPatch(shader); if (extra) extra(shader); };
    m.customProgramCacheKey = function () { return 'lit|' + (key || ''); };
    return m;
  };

  // o: { rough, metal, flat, map, vc, glow (hex), glowK, side, env, normalMap, extra, key }
  X.mat = function (color, o) {
    o = o || {};
    const m = new THREE.MeshStandardMaterial({
      color: color, roughness: o.rough === undefined ? 0.72 : o.rough, metalness: o.metal || 0,
      flatShading: !!o.flat, side: o.side || THREE.FrontSide
    });
    if (o.map) m.map = o.map;
    if (o.vc) m.vertexColors = true;
    if (o.glow !== undefined) { m.emissive.setHex(o.glow); m.emissiveIntensity = o.glowK === undefined ? 1 : o.glowK; }
    if (o.env !== undefined) m.envMapIntensity = o.env;
    return X.lit(m, o.extra, o.key);
  };

  // Something that shines by itself. r, g, b are HDR. add = it is light laid over the picture.
  X.glow = function (r, g, b, o) {
    o = o || {};
    const m = new THREE.MeshBasicMaterial({ fog: o.fog !== false, side: o.side || THREE.FrontSide });
    m.color.setRGB(r, g, b);
    if (o.map) m.map = o.map;
    if (o.op !== undefined) { m.transparent = true; m.opacity = o.op; }
    if (o.add) { m.transparent = true; m.blending = THREE.AdditiveBlending; m.defines = { BB_ADD: '' }; }
    if (o.add || o.op !== undefined) m.depthWrite = false;
    return m;
  };

  // Lines every hand-written fragment shader should end with, so that it also looks right when the
  // effects are off and it draws straight to the screen instead of into the HDR buffer.
  X.OUT = '#include <tonemapping_fragment>\n#include <encodings_fragment>';

  // ---------- textures ----------

  // A kaiju's footprint, the brigade's badge, in the current fill colour: about 110 wide at size 1.
  X.footprint = function (x, cx, cy, size) {
    x.save(); x.translate(cx, cy); x.scale(size, size);
    x.beginPath(); x.ellipse(0, 22, 30, 26, 0, 0, 6.2832); x.fill();
    [[-33, -14, -0.5], [0, -28, 0], [33, -14, 0.5]].forEach(function (t) { x.save(); x.translate(t[0], t[1]); x.rotate(t[2]); x.beginPath(); x.ellipse(0, 0, 11.5, 23, 0, 0, 6.2832); x.fill(); x.restore(); });
    x.restore();
  };

  X.canvas = function (w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  };
  // Colour pictures are stored the way screens expect them; data = numbers, not colours (roughness and the like).
  X.tex = function (canvas, o) {
    o = o || {};
    const t = new THREE.CanvasTexture(canvas);
    if (!o.data) t.encoding = THREE.sRGBEncoding;
    if (o.repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = o.aniso || 1;
    return t;
  };

  // Soft radial blob: the sun, lamp glow, muzzle flashes.
  let glowTex = null;
  X.glowTexture = function () {
    if (glowTex) return glowTex;
    const c = X.canvas(128, 128), x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.1, 'rgba(255,255,255,0.9)');
    g.addColorStop(0.25, 'rgba(255,255,255,0.36)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.09)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, 128, 128);
    glowTex = new THREE.CanvasTexture(c);
    glowTex.userData.shared = true;
    return glowTex;
  };

  // ---------- geometry ----------

  // A box with softened edges. Real objects never have a perfectly sharp edge, and the thin line
  // of light a rounded one catches is most of what makes a toy look like a toy.
  X.rbox = function (w, h, d, r) {
    if (LITE || !r) return new THREE.BoxGeometry(w, h, d);
    r = Math.min(r, w / 2, h / 2, d / 2);
    const g = new THREE.BoxGeometry(1, 1, 1, 3, 3, 3), p = g.attributes.position, n = g.attributes.normal, v = new THREE.Vector3();
    const bx = w / 2 - r, by = h / 2 - r, bz = d / 2 - r, half = 1 / 6;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      v.set(x - Math.sign(x) * half, y - Math.sign(y) * half, z - Math.sign(z) * half).normalize();
      p.setXYZ(i, bx * Math.sign(x) + v.x * r, by * Math.sign(y) + v.y * r, bz * Math.sign(z) + v.z * r);
      n.setXYZ(i, v.x, v.y, v.z);
    }
    return g;
  };

  // Joins many shapes into one mesh. Each part: { g, x, y, z, rx, ry, rz, sx, sy, sz, s, col, dat }.
  // col = hex colour baked into the corners; dat = four extra numbers per corner (see crowd.js).
  // keep = the shape brings its own colours and extra numbers along.
  const e = new THREE.Euler(), q = new THREE.Quaternion(), m4 = new THREE.Matrix4(), nm = new THREE.Matrix3();
  const vp = new THREE.Vector3(), vs = new THREE.Vector3(), vt = new THREE.Vector3(), col = new THREE.Color();
  X.merge = function (list, withDat) {
    const pos = [], nor = [], cs = [], dat = [], uvs = [], idx = [];
    list.forEach(function (o) {
      const g = o.g, p = g.attributes.position, n = g.attributes.normal, t = g.attributes.uv, base = pos.length / 3;
      e.set(o.rx || 0, o.ry || 0, o.rz || 0);
      const s = o.s || 1;
      m4.compose(vp.set(o.x || 0, o.y || 0, o.z || 0), q.setFromEuler(e), vs.set((o.sx || 1) * s, (o.sy || 1) * s, (o.sz || 1) * s));
      nm.getNormalMatrix(m4);
      col.setHex(o.col === undefined ? 0xffffff : o.col);
      const k = o.colK || 1;
      for (let i = 0; i < p.count; i++) {
        vt.fromBufferAttribute(p, i).applyMatrix4(m4); pos.push(vt.x, vt.y, vt.z);
        vt.fromBufferAttribute(n, i).applyMatrix3(nm).normalize(); nor.push(vt.x, vt.y, vt.z);
        if (o.keep) cs.push(g.attributes.color.getX(i), g.attributes.color.getY(i), g.attributes.color.getZ(i));
        else cs.push(col.r * k, col.g * k, col.b * k);
        if (withDat && o.keep) { const a = g.attributes.aDat; dat.push(a.getX(i), a.getY(i), a.getZ(i), a.getW(i)); }
        else if (withDat) dat.push.apply(dat, o.dat || [0, 0, 0, 0]);
        else uvs.push(t ? t.getX(i) : 0, t ? t.getY(i) : 0);
      }
      const mirrored = m4.determinant() < 0;
      const put = function (a, b, c) { if (mirrored) idx.push(base + a, base + c, base + b); else idx.push(base + a, base + b, base + c); };
      if (g.index) for (let i = 0; i < g.index.count; i += 3) put(g.index.getX(i), g.index.getX(i + 1), g.index.getX(i + 2));
      else for (let i = 0; i < p.count; i += 3) put(i, i + 1, i + 2);
    });
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    out.setAttribute('color', new THREE.Float32BufferAttribute(cs, 3));
    if (withDat) out.setAttribute('aDat', new THREE.Float32BufferAttribute(dat, 4));
    else out.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    out.setIndex(idx);
    return out;
  };

  // Done with a material. three.js throws a compiled shader away together with the last material that used
  // it, and the next level would have to compile the very same one again, which shows as a hitch. So plain
  // materials are simply dropped (the shader is all they hold), and of the hand-written ones the first of
  // each kind is never handed back.
  const kept = new Set();
  X.free = function (m) {
    if (!m.isShaderMaterial) return;
    const kind = m.vertexShader + m.fragmentShader;
    if (kept.has(kind)) m.dispose(); else kept.add(kind);
  };

  // Many boxes, one mesh: [w, h, d, x, y, z, colour, turn about the vertical axis, edge radius].
  X.boxes = function (list) {
    return X.merge(list.map(function (b) {
      return { g: b[8] ? X.rbox(b[0], b[1], b[2], b[8]) : new THREE.BoxGeometry(b[0], b[1], b[2]), x: b[3], y: b[4], z: b[5], col: b[6], ry: b[7] || 0 };
    }));
  };
})(window.BB);
