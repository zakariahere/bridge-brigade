// The sky: one shader for every biome. It is painted on a dome that rides along with the camera,
// and the same shader is also photographed into a small environment map, so whatever the sky does
// (a sunset, a moonlit night, a lava glow) is what helmets, wet asphalt and steel reflect.
(function (BB) {
  'use strict';
  if (!window.THREE) return;

  const X = BB.Gfx, S = BB.Sky = { mesh: null, sunDir: new THREE.Vector3(0, 0.3, -1) };
  let pmrem = null, envRT = null, envScene = null, renderer = null;

  const u = S.u = {
    uTime: X.U.uTime, tNoise: X.U.tNoise,
    uZen: { value: new THREE.Color() }, uMid: { value: new THREE.Color() }, uHor: { value: new THREE.Color() },
    uBand: { value: new THREE.Vector2(0.16, 0.6) },
    uSun: { value: S.sunDir }, uGlow: { value: new THREE.Vector3() }, uDisc: { value: new THREE.Vector3() }, uDiscR: { value: 0.02 },
    uMoon: { value: 0 }, uLit: { value: new THREE.Color() }, uDark: { value: new THREE.Color() },
    uCl: { value: new THREE.Vector4(0.5, 0.2, 1, 0.01) },   // cover, softness, scale, speed
    uBank: { value: 0.2 }, uStars: { value: 0 }, uAurora: { value: 0 },
    uFlash: { value: new THREE.Vector4(0, 0.2, -1, 0) },     // lightning: direction and strength
    uSea: { value: new THREE.Color() }, uEnvK: { value: 1 }
  };

  const FRAG = [
    'uniform float uTime; uniform vec3 uZen; uniform vec3 uMid; uniform vec3 uHor; uniform vec2 uBand; uniform vec3 uSun; uniform vec3 uGlow; uniform vec3 uDisc; uniform float uDiscR;',
    'uniform float uMoon; uniform vec3 uLit; uniform vec3 uDark; uniform vec4 uCl; uniform float uBank; uniform float uStars; uniform float uAurora; uniform vec4 uFlash; uniform vec3 uSea; uniform float uEnvK;',
    'varying vec3 vDir;',
    X.NOISE,
    // rounded lumps with creases between them, like the top of a cumulus
    'float puff(vec2 p) { float s = 0.0, a = 0.55; for (int i = 0; i < 4; i++) { s += a * abs(2.0 * vn(p) - 1.0); p = mat2(1.7, 1.1, -1.1, 1.7) * p + 11.7; a *= 0.47; } return s; }',

    // a bank of cloud standing on the horizon; returns (colour, how solid it is)
    'vec4 bank(vec3 d, float az, float seed, float height, vec3 sky, float toSun) {',
    '  float h = height * (0.25 + 1.25 * pow(vn(vec2(az * 1.9 + seed, seed)), 1.6) + 0.35 * vn(vec2(az * 6.0, seed + 3.0)));',
    '  vec2 p = vec2(az * 7.5 + seed * 5.0 + uTime * uCl.w * 0.35, d.y * 11.0);',
    '  float n = puff(p), e = d.y / max(h, 0.001);',
    '  float k = 1.0 - e + (n - 0.42) * 1.25;',
    '  float a = smoothstep(0.0, 0.16, k);',
    '  float lee = puff(p + vec2(uSun.x > 0.0 ? 0.16 : -0.16, 0.2));',
    '  float lit = clamp(0.32 + e * 0.55 + (n - lee) * 1.7, 0.0, 1.0);',
    '  vec3 c = mix(uDark, uLit, lit) + uGlow * pow(toSun, 5.0) * (0.35 + 0.9 * (1.0 - smoothstep(0.0, 0.5, k)));',
    '  c = mix(sky, c, smoothstep(-0.01, 0.1, d.y) * 0.85 + 0.1);',      // sinks into the haze at its foot
    '  return vec4(c, a);',
    '}',

    'vec3 skyAt(vec3 d) {',
    '  float y = max(d.y, 0.0), toSun = max(dot(d, uSun), 0.0);',
    '  vec3 c = mix(uHor, uMid, smoothstep(0.0, uBand.x, y));',
    '  c = mix(c, uZen, smoothstep(uBand.x * 0.6, uBand.y, y));',

    '  if (uStars > 0.0 && d.y > 0.0) {',
    '    vec3 g = d * 190.0, id = floor(g), f = fract(g) - 0.5;',
    '    vec3 r = texture2DLodEXT(tNoise, (id.xy + id.z * vec2(37.0, 17.0) + 0.5) / 256.0, 0.0).rgb;',
    '    float on = step(0.972, r.r) * smoothstep(0.3, 0.0, length(f)) * (0.35 + 1.9 * r.g * r.g);',
    '    on *= 0.72 + 0.28 * sin(uTime * (1.5 + r.b * 4.0) + r.g * 40.0);',
    '    float milky = pow(fbm(vec2(d.x * 3.2 + d.y * 2.4, d.y * 3.0 - d.x * 1.4)), 3.0) * smoothstep(0.55, 0.0, abs(d.x * 0.75 + d.y * 0.5 - 0.34));',
    '    c += (mix(vec3(0.75, 0.85, 1.3), vec3(1.3, 1.05, 0.8), r.b) * on * 2.4 + vec3(0.22, 0.24, 0.5) * milky * 1.5) * uStars * smoothstep(0.02, 0.22, d.y);',
    '  }',

    '  if (uAurora > 0.0 && d.y > 0.02) {',
    // curtains of light: the same wandering line sampled at rising heights, green at the hem and violet at the top
    '    vec3 au = vec3(0.0);',
    '    for (int i = 0; i < 12; i++) {',
    '      float t = float(i) / 11.0, h = 0.9 + t * 0.75;',
    '      vec2 p = d.xz / (d.y + 0.16) * h * 0.42;',
    '      float w = vn(p * 1.1 + vec2(uTime * 0.03, 0.0)) * 2.4 + vn(p * 2.7 - vec2(0.0, uTime * 0.05)) * 0.7;',
    '      float line = pow(1.0 - abs(fract(w * 0.9 + p.x * 0.22) * 2.0 - 1.0), 9.0) * (0.45 + 0.9 * vn(p * 7.0 + uTime * 0.25));',
    '      au += mix(vec3(0.08, 1.0, 0.5), vec3(0.55, 0.15, 1.0), t) * line * (1.0 - t * 0.75);',
    '    }',
    '    c += au * 0.17 * uAurora * smoothstep(0.03, 0.3, d.y) * smoothstep(1.0, 0.55, d.y);',
    '  }',

    '  c += uGlow * (pow(toSun, 4.0) * 0.16 + pow(toSun, 24.0) * 0.4 + pow(toSun, 260.0) * 1.1);',
    '#ifndef ENV',
    '  if (uDiscR > 0.0) {',
    '    float ang = acos(clamp(dot(d, uSun), -1.0, 1.0)), rim = ang / uDiscR;',
    '    float on = 1.0 - smoothstep(0.94, 1.0, rim);',
    '    if (uMoon > 0.5 && on > 0.0) {',
    '      vec3 mx = normalize(cross(vec3(0.0, 1.0, 0.0), uSun)), my = cross(uSun, mx);',
    '      vec2 m = vec2(dot(d, mx), dot(d, my)) / uDiscR;',
    '      float sea = smoothstep(0.42, 0.62, fbm(m * 1.7 + 4.0)), crater = vn(m * 9.0) * 0.5 + vn(m * 19.0) * 0.5;',
    '      c = mix(c, uDisc * (0.92 - 0.5 * sea - 0.25 * (crater - 0.5)) * (1.0 - 0.35 * rim * rim), on);',
    '    } else c += uDisc * on;',
    '  }',
    '#endif',

    // high, thin cloud, seen from below
    '  if (d.y > 0.0) {',
    '    vec2 p = d.xz / (d.y + 0.11) * uCl.z + vec2(uTime * uCl.w, uTime * uCl.w * 0.3);',
    '    float warp = vn(p * 0.6 + 3.0), n = fbm(p + warp * 1.1);',
    '    float a = smoothstep(uCl.x, uCl.x + uCl.y, n);',
    '    if (a > 0.0) {',
    '      float lee = fbm(p + warp * 1.1 + normalize(uSun.xz) * vec2(1.0, 1.0) * 0.24);',
    '      float lit = clamp(0.5 + (n - lee) * 3.0 + (1.0 - a) * 0.35, 0.0, 1.0);',
    '      vec3 cc = mix(uDark, uLit, lit) + uGlow * pow(toSun, 7.0) * (1.4 - a);',
    '      vec3 fd = normalize(uFlash.xyz);',
    '      cc += vec3(0.75, 0.85, 1.25) * uFlash.w * pow(max(dot(d, fd), 0.0), 9.0) * (0.35 + n) * 3.0;',
    '      c = mix(c, cc, a * smoothstep(0.03, 0.2, d.y) * 0.94);',
    '    }',
    '  }',

    // two banks standing on the horizon, the far one paler
    '  if (uBank > 0.0 && d.y < 0.55) {',
    '    float az = atan(d.x, -d.z);',
    '    vec4 b = bank(d, az, 2.0, uBank * 1.35, c, toSun); c = mix(c, mix(b.rgb, c, 0.35), b.a);',
    '    b = bank(d, az * 1.35, 9.0, uBank * 0.72, c, toSun); c = mix(c, b.rgb, b.a);',
    '    c += vec3(0.6, 0.7, 1.0) * uFlash.w * pow(max(dot(d, normalize(uFlash.xyz)), 0.0), 14.0) * 1.6;',
    '  }',
    '  return c;',
    '}',

    'void main() {',
    '  vec3 d = normalize(vDir);',
    '  vec3 c = skyAt(d);',
    '#ifdef ENV',
    '  c = min(c, vec3(9.0));',
    '  c = mix(c, uSea * (0.7 + 0.6 * clamp(-d.y, 0.0, 1.0)), smoothstep(0.02, -0.06, d.y)) * uEnvK;',
    '#else',
    '  c = mix(c, uHor, smoothstep(0.004, -0.012, d.y));',
    '#endif',
    '  gl_FragColor = vec4(c, 1.0);',
    '  ' + X.OUT,
    '}'
  ].join('\n');

  function material(env) {
    return new THREE.ShaderMaterial({
      uniforms: u, side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: !env,
      defines: env ? { ENV: '' } : {},
      // drawn at the very back of the depth range, so everything else covers it
      vertexShader: 'varying vec3 vDir; void main() { vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = ' + (env ? 'p' : 'p.xyww') + '; }',
      fragmentShader: FRAG
    });
  }

  S.init = function (r) {
    renderer = r;
    S.mesh = new THREE.Mesh(new THREE.SphereGeometry(500, 48, 24), material(false));
    S.mesh.frustumCulled = false;
    S.mesh.renderOrder = 900;      // after every solid thing: only the pixels nothing covers are worked out
    envScene = new THREE.Scene();
    envScene.add(new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), material(true)));
    pmrem = new THREE.PMREMGenerator(r);
    return S.mesh;
  };

  S.apply = function (th, scene) {
    u.uZen.value.set(th.zen); u.uMid.value.set(th.mid); u.uHor.value.set(th.hor);
    u.uBand.value.set(th.band[0], th.band[1]);
    const az = th.sunAz * Math.PI / 180, el = th.sunEl * Math.PI / 180;
    S.sunDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
    u.uGlow.value.fromArray(th.glow); u.uDisc.value.fromArray(th.disc);
    u.uDiscR.value = th.discR * Math.PI / 180; u.uMoon.value = th.moon;
    const c = th.cloud;
    u.uLit.value.set(c.lit); u.uDark.value.set(c.dark);
    u.uCl.value.set(c.cover, c.soft, c.scale, c.speed);
    u.uBank.value = c.bank; u.uStars.value = th.stars; u.uAurora.value = th.aurora;
    u.uFlash.value.w = 0;
    u.uSea.value.set(th.deep).lerp(new THREE.Color(th.shallow), 0.45);
    u.uEnvK.value = th.env;
    if (th.lava) u.uSea.value.setRGB(1.1, 0.2, 0.03);     // an ocean of lava lights everything from below
    const old = envRT;
    const auto = renderer.toneMapping;
    renderer.toneMapping = THREE.NoToneMapping;
    envRT = pmrem.fromScene(envScene, 0.015, 0.1, 200);
    renderer.toneMapping = auto;
    scene.environment = envRT.texture;
    if (old) old.dispose();
  };
})(window.BB);
