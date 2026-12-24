// The stage: renderer, camera, light, and the bridge itself. What stands around the bridge (city,
// islands, ships, weather) is in scenery.js, the water in sea.js, the sky in sky.js.
(function (BB) {
  'use strict';

  const W = BB.World = { scene: null, camera: null, renderer: null };
  if (!window.THREE) return;

  const CFG = BB.CFG, X = BB.Gfx, U = X.U, P = BB.Post, Sea = BB.Sea, Sky = BB.Sky;
  const LITE = W.lite = X.lite, HW = CFG.HALF_W;
  W.glowTexture = X.glowTexture;

  // The bridge is built from repeating pieces: a 24-unit length of road edge with a lamp in its
  // middle, and a 96-unit span of cable with a tower at its start. World z runs backwards along
  // the bridge: z = -d.
  const MODULE = X.LAMP_STEP, Z0 = 68, SPAN = 96, TOWER_Z = 20;
  const CABLE_X = 7.9, CABLE_TOP = 27.6, CABLE_SAG = 4.2;
  const SHADOW_SNAP = 0.25, SUN_DIST = LITE ? 90 : 150;
  const DEG = Math.PI / 180;

  let scene, cam, renderer, sun, fill, hemi, theme = BB.THEMES[0];
  let levelGroup = null, deckTop = null, parts = null;
  let clock = 0, camX = 0, lastFz = 0, lastCamX = 0, roll = 0, trauma = 0, fovKick = 0, fovBase = 48, bossK = 0, flash = 0, scale = 1;
  const V3 = THREE.Vector3, tmp = new V3(), size = new THREE.Vector2(), m4 = new THREE.Matrix4(), dummy = new THREE.Object3D();
  const lightDir = new V3(0.4, 0.8, -0.4).normalize(), sunLight = new THREE.Color();
  const hideSea = [], hideDeck = [];

  W.init = function (canvas) {
    renderer = W.renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: false, powerPreference: 'high-performance' });
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    if (!renderer.capabilities.isWebGL2) {
      // An old browser: what the shaders here take for granted has to be asked for, once and in each of them.
      const gl = renderer.getContext(), give = gl.shaderSource;
      gl.getExtension('EXT_shader_texture_lod'); gl.getExtension('OES_standard_derivatives');
      gl.shaderSource = function (s, text) {
        give.call(gl, s, (gl.getShaderParameter(s, gl.SHADER_TYPE) === gl.FRAGMENT_SHADER ? '#extension GL_EXT_shader_texture_lod : enable\n#extension GL_OES_standard_derivatives : enable\n' : '') + text);
      };
    }
    P.init(renderer);

    scene = W.scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0xffffff, 60, 320);
    cam = W.camera = new THREE.PerspectiveCamera(48, 1, 0.5, 1300);

    // One shadow-casting sun, a cool light from the other side that casts none, and a flash of
    // light from above for thunder. Everything else that lights the scene comes from the sky itself
    // (sky.js photographs it into scene.environment).
    sun = new THREE.DirectionalLight(0xffffff, 2);
    sun.castShadow = true;
    scene.add(sun, sun.target);
    fill = new THREE.DirectionalLight(0xffffff, 0.3);
    scene.add(fill);
    hemi = new THREE.HemisphereLight(0xcfdcff, 0x334, 0);
    scene.add(hemi);
    W.sun = sun; W.fill = fill;

    scene.add(Sky.init(renderer));
    Sea.init(scene);
    BB.Scenery.init(scene);
    hideSea.push(Sea.mesh, BB.Scenery.weather);

    W.resize();
    window.addEventListener('resize', W.resize);
  };

  // The shadow map is a picture taken from the sun, looking down a box-shaped view. As the squad
  // runs the box follows in steps of SHADOW_SNAP. If one step moved the picture by a fraction of
  // a texel, every shadow edge would shimmer, so the box is sized to make a step exactly kx
  // texels sideways and ky texels lengthways. The sizes follow from the sun's direction.
  function fitShadow() {
    const N = LITE ? 2048 : 4096;
    // the part of the world to cover, measured from the squad: x either side, y up, z0 behind to z1 ahead
    const B = LITE ? { x: 8, y0: -0.5, y1: 9, z0: 16, z1: -60 } : { x: 21, y0: Sea.Y - 0.5, y1: 14, z0: 22, z1: -96 };
    // the sun's own left/right and up/down axes, as lookAt() builds them
    const zh = lightDir, flat = Math.hypot(zh.x, zh.z);
    const xh = new V3(zh.z / flat, 0, -zh.x / flat), yh = new V3().crossVectors(zh, xh);
    const lo = new V3(1e9, 1e9, 1e9), hi = new V3(-1e9, -1e9, -1e9), p = new V3();
    for (let i = 0; i < 8; i++) {      // where the eight corners of that region land in the sun's view
      p.set(i & 1 ? B.x : -B.x, i & 2 ? B.y1 : B.y0, i & 4 ? B.z1 : B.z0);
      tmp.set(p.dot(xh), p.dot(yh), p.dot(zh));
      lo.min(tmp); hi.max(tmp);
    }
    const stepX = SHADOW_SNAP * Math.max(0.05, Math.abs(xh.z)), stepY = SHADOW_SNAP * Math.max(0.05, Math.abs(yh.z));
    const kx = Math.max(1, Math.floor(N * stepX / (hi.x - lo.x))), ky = Math.max(1, Math.floor(N * stepY / (hi.y - lo.y)));
    const w = Math.max(hi.x - lo.x, N * stepX / kx), h = Math.max(hi.y - lo.y, N * stepY / ky), cx = (lo.x + hi.x) / 2, cy = (lo.y + hi.y) / 2;
    const sc = sun.shadow.camera;
    sun.shadow.mapSize.set(N, N);
    sc.left = cx - w / 2; sc.right = cx + w / 2;
    sc.bottom = cy - h / 2; sc.top = cy + h / 2;
    sc.near = Math.max(1, SUN_DIST - hi.z - 34);       // room above for towers and the kaiju
    sc.far = SUN_DIST - lo.z + 4;
    sun.shadow.bias = -0.05 / (sc.far - sc.near);      // a fixed 5 cm, whatever the depth range
    sun.shadow.normalBias = 0.03;
    sc.updateProjectionMatrix();
  }

  // Compatibility shorthand for lit materials described by how glossy they are.
  W.mat = function (color, o) {
    o = o || {};
    return X.mat(color, { rough: o.gloss ? BB.clamp(1 - Math.sqrt(o.gloss) * 0.085, 0.1, 1) : 0.85, flat: o.flat, map: o.map, vc: o.vertexColors, glow: o.glow || undefined, side: o.side });
  };

  // ---------- themes ----------

  function applyTheme(th) {
    theme = th;
    Sky.apply(th, scene);
    scene.fog.color.set(th.haze);
    scene.fog.near = th.fog[0]; scene.fog.far = th.fog[1];

    const az = th.lit[0] * DEG, el = th.lit[1] * DEG;
    lightDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
    sun.color.set(th.sun); sun.intensity = th.sunI;
    sunLight.copy(sun.color).multiplyScalar(th.sunI);
    fill.color.set(th.fill); fill.intensity = th.fillI;
    fill.position.set(-lightDir.x * 80, 34, 60);
    fitShadow();

    U.uRim.value.set(th.rim[0]).multiplyScalar(th.rim[1]);
    U.uFogSun.value.copy(Sky.sunDir); U.uFogSunCol.value.fromArray(th.fogSun);
    U.uMist.value.set(th.mist[0], Sea.Y, th.mist[1], th.fogTight);
    U.uLamp.value.set(th.lamp[0], th.lamp[1], th.lamp[2], 8);
    Sea.apply(th, scene.fog.color, sunLight);

    P.sat = th.sat; P.con = th.con; P.rays = th.rays;
    P.lift.fromArray(th.lift); P.gain.fromArray(th.gain);
    P.aoTint.set(th.deep).lerp(new THREE.Color(th.fill), 0.25).multiplyScalar(0.55).addScalar(0.05);

    deckU.uWet.value.set(th.wet, th.puddle, th.snow, th.precip === 'rain' ? 1 : 0);
    deckU.uHeat.value = th.lava ? 1 : 0;
    flash = 0;
  }

  // ---------- the road ----------

  const ROAD_W = 14, ROAD_L = 28;
  const deckU = {
    tRoad: { value: null }, tDeck: { value: null }, uDeckM: { value: new THREE.Matrix4() },
    uWet: { value: new THREE.Vector4() },    // how damp, how many puddles, how much snow, is it raining
    uDeckK: { value: 0 }, uHeat: { value: 0 }
  };

  // Red = white paint, green = yellow paint, blue = how clean the asphalt is. The colours are mixed
  // in the shader, so one picture serves every biome.
  function roadTexture() {
    const w = LITE ? 512 : 1024, h = w * 2, k = w / ROAD_W, rng = BB.mulberry32(6);
    const layer = function (bg) { const c = X.canvas(w, h), x = c.getContext('2d', { willReadFrequently: true }); x.fillStyle = bg; x.fillRect(0, 0, w, h); return x; };
    const white = layer('#000'), yel = layer('#000'), dirt = layer('rgb(214,214,214)');
    const at = function (wx) { return (wx + ROAD_W / 2) * k; };

    white.fillStyle = '#fff';
    [-5.72, 5.72].forEach(function (wx) { white.fillRect(at(wx) - 0.09 * k, 0, 0.18 * k, h); });
    yel.fillStyle = '#fff';
    for (let i = 0; i < 3; i++) yel.fillRect(at(0) - 0.08 * k, h * (i / 3 + 0.05), 0.16 * k, h / 3 * 0.5);
    white.globalAlpha = 0.5;                          // reflector studs between the dashes
    for (let i = 0; i < 3; i++) white.fillRect(at(0) - 0.07 * k, h * (i / 3 + 0.3), 0.14 * k, 0.12 * k);
    white.globalAlpha = 1;
    [white, yel].forEach(function (x) {               // years of tyres have worn the paint
      x.fillStyle = '#000';
      for (let i = 0; i < 5200; i++) { x.globalAlpha = 0.25 + rng() * 0.6; const s = (0.01 + rng() * rng() * 0.09) * k; x.fillRect(rng() * w, rng() * h, s, s * (1 + rng() * 2)); }
      x.globalAlpha = 1;
    });

    dirt.fillStyle = 'rgba(0,0,0,0.1)';               // darker where the wheels run
    [-4.0, -2.0, 2.0, 4.0].forEach(function (wx) { for (let i = 0; i < 5; i++) dirt.fillRect(at(wx) - (0.12 + i * 0.09) * k, 0, (0.24 + i * 0.18) * k, h); });
    for (let i = 0; i < 9; i++) {                     // patched-up squares
      const pw = (0.8 + rng() * 2) * k, ph = (0.7 + rng() * 2.4) * k, px = rng() * (w - pw), py = rng() * (h - ph);
      dirt.fillStyle = rng() < 0.6 ? 'rgba(20,20,24,0.22)' : 'rgba(255,255,255,0.12)';
      dirt.fillRect(px, py, pw, ph);
      dirt.strokeStyle = 'rgba(0,0,0,0.4)'; dirt.lineWidth = 0.05 * k; dirt.strokeRect(px, py, pw, ph);
    }
    dirt.lineCap = 'round';
    for (let i = 0; i < 26; i++) {                    // cracks, some of them sealed with tar
      let px = rng() * w, py = rng() * h, a = rng() * 6.283;
      const tar = rng() < 0.45;
      dirt.strokeStyle = tar ? 'rgba(0,0,0,0.5)' : 'rgba(0,0,0,0.42)'; dirt.lineWidth = (tar ? 0.07 : 0.025) * k;
      dirt.beginPath(); dirt.moveTo(px, py);
      for (let j = 0; j < 12; j++) { a += (rng() - 0.5) * 1.3; px += Math.cos(a) * 0.24 * k; py += Math.sin(a) * 0.24 * k; dirt.lineTo(px, py); }
      dirt.stroke();
    }
    for (let i = 0; i < 16; i++) {                    // oil
      const px = at((rng() < 0.5 ? -1 : 1) * (2 + rng() * 2)), py = rng() * h, r = (0.15 + rng() * 0.5) * k, g = dirt.createRadialGradient(px, py, 0, px, py, r);
      g.addColorStop(0, 'rgba(0,0,0,0.4)'); g.addColorStop(0.7, 'rgba(0,0,0,0.22)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      dirt.fillStyle = g; dirt.fillRect(px - r, py - r, r * 2, r * 2);
    }
    // the expansion joint: two steel combs meeting across a gap
    dirt.fillStyle = 'rgba(0,0,0,0.75)'; dirt.fillRect(0, 0, w, 0.34 * k);
    dirt.fillStyle = 'rgba(235,238,245,0.9)';
    for (let i = 0; i < 70; i++) dirt.fillRect(i * w / 70, (i % 2) * 0.13 * k + 0.03 * k, w / 70 * 0.7, 0.17 * k);
    [white, yel].forEach(function (x) { x.fillStyle = '#000'; x.fillRect(0, 0, w, 0.36 * k); });
    [-6.05, 6.05].forEach(function (wx) {             // drains along the kerb
      for (let i = 0; i < 4; i++) {
        const py = h * (i + 0.5) / 4;
        dirt.fillStyle = 'rgba(0,0,0,0.7)'; dirt.fillRect(at(wx) - 0.14 * k, py, 0.28 * k, 0.8 * k);
        dirt.fillStyle = 'rgba(200,205,215,0.7)'; for (let j = 0; j < 7; j++) dirt.fillRect(at(wx) - 0.14 * k, py + (j + 0.3) * 0.8 / 7 * k, 0.28 * k, 0.045 * k);
      }
    });

    const a = white.getImageData(0, 0, w, h), b = yel.getImageData(0, 0, w, h).data, d = dirt.getImageData(0, 0, w, h).data;
    for (let i = 0; i < a.data.length; i += 4) { a.data[i + 1] = b[i]; a.data[i + 2] = d[i]; }
    white.putImageData(a, 0, 0);
    return X.tex(white.canvas, { data: true, repeat: true, aniso: 16 });
  }

  function deckPatch(sh) {
    Object.assign(sh.uniforms, deckU);
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', [
        'uniform sampler2D tRoad; uniform sampler2D tDeck; uniform mat4 uDeckM; uniform vec4 uWet; uniform float uDeckK; uniform float uHeat; uniform float uTime;',
        X.NOISE,
        // rings spreading where raindrops land; returns the tilt of the water
        'vec2 drops(vec2 p) {',
        '  vec2 s = vec2(0.0);',
        '  for (int i = 0; i < 2; i++) {',
        '    vec2 id = floor(p), f = fract(p) - 0.5; vec3 h = texture2DLodEXT(tNoise, (id + 0.5 + float(i) * 31.0) / 256.0, 0.0).rgb;',
        '    float t = fract(uTime * 1.25 + h.x * 7.0); vec2 d = f - (h.yz - 0.5) * 0.5; float r = length(d);',
        '    s += d / max(r, 0.02) * sin((r - t * 0.5) * 48.0) * smoothstep(0.1, 0.0, abs(r - t * 0.46)) * (1.0 - t);',
        '    p = p * 1.63 + 5.7;',
        '  }',
        '  return s;',
        '}',
        'void main() {'
      ].join('\n'))
      .replace('#include <map_fragment>', [
        'vec3 wp = vFogW; float wd = distance(wp, cameraPosition), near = 1.0 - smoothstep(12.0, 55.0, wd);',
        'vec4 rd = texture2D(tRoad, vec2(wp.x / ' + ROAD_W + '.0 + 0.5, -wp.z / ' + ROAD_L + '.0));',
        'float n1 = fbm(wp.xz * 0.11 + 3.0), n2 = vn(wp.xz * 0.8);',
        'float grain = mix(0.5, vn(wp.xz * 15.0) * 0.55 + vn(wp.xz * 37.0) * 0.45, near);',
        'diffuseColor.rgb *= (0.62 + 0.72 * n1) * rd.b * 1.2 * (0.55 + 0.9 * grain);',
        'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.66, 0.67, 0.66) * (0.7 + 0.6 * grain), rd.r);',
        'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.44, 0.035) * (0.7 + 0.6 * grain), rd.g);',
        'float edge = smoothstep(3.6, 6.3, abs(wp.x));',
        'float pud = uWet.y <= 0.0 ? 0.0 : smoothstep(0.7 - 0.34 * uWet.y, 0.79 - 0.34 * uWet.y, n1 * 0.68 + n2 * 0.2 + edge * 0.17);',
        'float damp = max(pud, uWet.x * (0.6 + 0.4 * n2));',
        'float snow = uWet.z * smoothstep(0.55, 0.72, n1 * 0.42 + edge * 0.5 + n2 * 0.16);',
        'damp *= 1.0 - snow; pud *= 1.0 - snow;',
        'diffuseColor.rgb = mix(diffuseColor.rgb * (1.0 - 0.55 * damp), vec3(0.74, 0.8, 0.9) * (0.85 + 0.3 * grain), snow);'
      ].join('\n'))
      .replace('#include <roughnessmap_fragment>', [
        '#include <roughnessmap_fragment>',
        'roughnessFactor = mix(roughnessFactor - 0.16 * max(rd.r, rd.g), mix(0.4, 0.07, pud), damp);',
        'roughnessFactor = mix(roughnessFactor, 0.6, snow);'
      ].join('\n'))
      .replace('#include <normal_fragment_maps>', [
        'float g0 = vn(wp.xz * 15.0); vec2 slope = vec2(vn(wp.xz * 15.0 + vec2(0.6, 0.0)), vn(wp.xz * 15.0 + vec2(0.0, 0.6))) - g0;',
        'slope *= near * 0.55 * (1.0 - pud * 0.96);',
        'vec2 rip = uWet.w > 0.5 && near > 0.01 ? drops(wp.xz * 1.5) * near * damp : vec2(0.0);',
        'normal = normalize(normal + (viewMatrix * vec4(-slope.x + rip.x * 0.4, 0.0, -slope.y + rip.y * 0.4, 0.0)).xyz);'
      ].join('\n'))
      .replace('#include <output_fragment>', [
        'if (uHeat > 0.5) {',          // hot rock below the bridge glows through the cracks at its edges
        '  float c1 = pow(1.0 - abs(2.0 * vn(wp.xz * 0.9 + n1 * 5.0) - 1.0), 16.0);',
        '  outgoingLight += vec3(3.0, 0.42, 0.03) * c1 * smoothstep(0.35, 1.0, edge + n1 * 0.35 - 0.2) * (0.7 + 0.3 * sin(uTime * 1.7 + n1 * 30.0));',
        '}',
        'if (uDeckK > 0.0 && damp > 0.02) {',
        '  float vy = clamp(normalize(cameraPosition - wp).y, 0.0, 1.0);',
        '  float fr = damp * (0.035 + 0.965 * pow(1.0 - vy, 3.2)) * mix(0.55, 1.0, pud);',
        '  vec4 mc = uDeckM * vec4(wp.x, 0.0, wp.z, 1.0); vec2 muv = mc.xy / mc.w + rip * 0.014 + slope * 0.02 + (vec2(n2, n1) - 0.5) * 0.012 * pud;',
        '  float bl = mix(0.085, 0.01, pud), j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));',
        '  vec3 mir = vec3(0.0); float ws = 0.0;',
        '  for (int i = 0; i < 8; i++) {',                                      // rough wet asphalt smears what it mirrors up and down
        '    float t = (float(i) + j) / 8.0 * 2.0 - 1.0, w = 1.0 - abs(t) * 0.75;',
        '    mir += min(texture2D(tDeck, clamp(muv + vec2(t * bl * 0.12, t * bl), 0.003, 0.997)).rgb, vec3(9.0)) * w; ws += w;',
        '  }',
        '  outgoingLight = mix(outgoingLight, mir / ws, clamp(fr * uDeckK, 0.0, 0.95));',
        '}',
        '#include <output_fragment>'
      ].join('\n'));
  }

  // ---------- bridge parts ----------

  // Built once, drawn many times: every piece below is one merged mesh instanced along the bridge.
  function makeParts() {
    const box = function (w, h, d, x, y, z, r, col) { return { g: X.rbox(w, h, d, r || 0), x: x, y: y, z: z, col: col }; };
    const both = function (fn) { return fn(-1).concat(fn(1)); };

    // --- tower: legs that step inwards as they rise, three crossbeams, crossed braces between them
    const tower = both(function (s) {
      const x = s * 8.3, l = [
        box(2.1, 21, 3.1, x, -3.4, 0, 0.14), box(1.8, 10.4, 2.7, x, 12, 0, 0.12), box(1.5, 11.4, 2.3, x, 22.6, 0, 0.1),
        box(2.45, 0.6, 3.45, x, 7.1, 0, 0.1), box(2.1, 0.5, 3.0, x, 17.1, 0, 0.1), box(2.0, 0.8, 2.9, x, 28.4, 0, 0.12), box(1.1, 1.2, 1.7, x, 29.3, 0, 0.1)
      ];
      [-0.5, 0, 0.5].forEach(function (o) { l.push(box(0.2, 9.2, 0.24, x + o, 12, 1.4, 0), box(0.18, 10.2, 0.22, x + o * 0.8, 22.6, 1.2, 0), box(0.22, 5.2, 0.26, x + o * 1.1, 3.8, 1.6, 0)); });
      return l;
    });
    [[15.9, 1.7, 2.1], [21.9, 1.3, 1.8], [27.5, 1.6, 1.9]].forEach(function (b) {
      tower.push(box(15.6, b[1], b[2], 0, b[0], 0, 0.12));
      for (let i = -5; i <= 5; i++) tower.push(box(0.24, b[1] + 0.34, b[2] + 0.3, i * 1.32, b[0], 0, 0));
    });
    [[18.9, 4.6], [24.7, 4.2]].forEach(function (b) {
      const len = Math.hypot(14.4, b[1]), a = Math.atan2(b[1], 14.4);
      [-1, 1].forEach(function (s) { tower.push({ g: X.rbox(len, 0.5, 0.55, 0.06), y: b[0], z: s * 0.18, rz: s * a }); });
      tower.push(box(1.3, 1.3, 1.1, 0, b[0], 0, 0.1));
    });

    // --- one span of the main cables, the hangers below them, and the lights strung along them
    const cableY = function (u) { const k = 2 * u - 1; return CABLE_SAG + (CABLE_TOP - CABLE_SAG) * k * k; };
    const curve = new THREE.CatmullRomCurve3(Array.from({ length: 25 }, function (_, i) { return new V3(0, cableY(i / 24), -SPAN * i / 24); }));
    const tube = new THREE.TubeGeometry(curve, LITE ? 24 : 56, 0.19, LITE ? 5 : 8, false);
    const cable = [{ g: tube, x: -CABLE_X }, { g: tube, x: CABLE_X }], lights = [], bulb = new THREE.OctahedronGeometry(0.13, LITE ? 0 : 1);
    for (let i = 1; i < 24; i++) {
      const u = i / 24, h = cableY(u) + 0.4;
      [-1, 1].forEach(function (s) {
        cable.push({ g: new THREE.CylinderGeometry(0.035, 0.035, h, 5, 1, true), x: s * CABLE_X, y: h / 2 - 0.4, z: -SPAN * u });
        cable.push({ g: new THREE.CylinderGeometry(0.27, 0.27, 0.34, 8), x: s * CABLE_X, y: h - 0.4, z: -SPAN * u, rx: Math.PI / 2 });
      });
    }
    for (let i = 1; i < 48; i++) [-1, 1].forEach(function (s) { lights.push({ g: bulb, x: s * CABLE_X, y: cableY(i / 48) + 0.3, z: -SPAN * i / 48 }); });

    // --- 24 units of road edge: kerb, girder, railing, and the lamp in the middle
    const kerb = both(function (s) {
      const l = [];
      for (let i = 0; i < 4; i++) l.push(box(0.52, 0.46, 5.97, s * 6.46, 0.2, -9 + i * 6, 0.07));
      return l;
    });
    const girder = both(function (s) {
      const l = [box(0.3, 1.9, MODULE, s * 7.06, -0.72, 0, 0), box(0.62, 0.16, MODULE, s * 7.06, 0.2, 0, 0), box(0.62, 0.16, MODULE, s * 7.06, -1.6, 0, 0)];
      for (let i = 0; i < 8; i++) l.push(box(0.26, 1.7, 0.16, s * 7.28, -0.7, -10.5 + i * 3, 0));
      return l;
    });
    const pole = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
      new V3(6.78, 0.4, 0), new V3(6.78, 2.5, 0), new V3(6.78, 4.8, 0), new V3(6.6, 5.9, 0), new V3(6.12, 6.42, 0), new V3(5.2, 6.52, 0)
    ]), LITE ? 10 : 22, 0.075, LITE ? 5 : 7, false);
    const rail = both(function (s) {
      const l = [box(0.2, 0.11, MODULE, s * 6.78, 1.44, 0, 0), box(0.07, 0.07, MODULE, s * 6.78, 1.14, 0, 0), box(0.07, 0.07, MODULE, s * 6.78, 0.84, 0, 0)];
      for (let i = 0; i < 12; i++) l.push(box(0.13, 1.1, 0.2, s * 6.78, 0.9, -11 + i * 2, 0.03));
      l.push({ g: pole, sx: s }, box(0.34, 0.8, 0.34, s * 6.78, 0.75, 0, 0.05), box(0.78, 0.13, 0.4, s * 5.4, 6.5, 0, 0.05));
      return l;
    });
    const head = both(function (s) { return [box(0.62, 0.07, 0.28, s * 5.4, 6.41, 0, 0)]; });

    // --- a tall festival banner hangs from every lamp, on the side away from the road
    const cloth = new THREE.PlaneGeometry(0.92, 3.1, 4, 12);
    const flag = X.merge([{ g: cloth, x: -7.36, y: 4.0 }, { g: cloth, x: 7.36, y: 4.0 }]);
    const flagArm = both(function (s) { return [box(1.05, 0.06, 0.06, s * 7.3, 5.58, 0, 0), box(1.05, 0.05, 0.05, s * 7.3, 2.42, 0, 0)]; });

    const steel = X.mat(0xffffff, { rough: 0.42, metal: 0.05, key: 'steel', extra: function (sh) {
      // after dark the towers are lit from their feet, like the real thing
      sh.uniforms.uFlood = parts.flood;
      sh.fragmentShader = sh.fragmentShader.replace('void main() {', 'uniform vec3 uFlood;\nvoid main() {')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * uFlood * smoothstep(30.0, 3.0, vFogW.y) * smoothstep(-4.0, 2.0, vFogW.y);');
    } });
    const banner = X.mat(0xffffff, { rough: 0.8, side: THREE.DoubleSide, map: bannerTexture(), key: 'cloth', extra: function (sh) {
      sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', 'diffuseColor *= texture2D(map, gl_FrontFacing ? vUv : vec2(1.0 - vUv.x, vUv.y));');      // printed on both sides
      sh.vertexShader = sh.vertexShader.replace('void main() {', 'uniform float uTime;\nvoid main() {')
        .replace('#include <begin_vertex>', [
          '#include <begin_vertex>',
          'float fl = uTime * 3.1 + instanceMatrix[3].z * 0.37;',
          'float loose = (abs(position.x) - 6.9);',        // held at the pole, free at the outer edge
          'transformed.z += sin(fl + position.y * 1.7 + loose * 2.0) * 0.16 * loose + sin(fl * 1.7 + position.y * 3.1) * 0.05 * loose;'
        ].join('\n'));
    } });
    return {
      flood: { value: new THREE.Color(0, 0, 0) },
      tower: X.merge(tower), cable: X.merge(cable), lights: X.merge(lights), kerb: X.merge(kerb), girder: X.merge(girder),
      rail: X.merge(rail.concat(flagArm)), head: X.merge(head), flag: flag,
      steel: steel, banner: banner,
      cableMat: X.mat(0xffffff, { rough: 0.5, metal: 0.1 }),
      concrete: X.mat(0xaeb3ba, { rough: 0.88 }), trim: X.mat(0x3a424e, { rough: 0.42, metal: 0.55 }),
      headMat: X.glow(1, 1, 1), bulbMat: X.glow(1, 1, 1), beaconMat: X.glow(6, 0.4, 0.25),
      beacon: new THREE.SphereGeometry(0.28, 10, 8), pier: X.rbox(2.3, 17, 2.8, 0.3), pierCap: X.rbox(13.4, 1.6, 3.2, 0.25),
      block: barrierGeo(), blockMat: X.mat(0xffffff, { rough: 0.55, vc: true }), amber: X.glow(5, 2.1, 0.25), amberGeo: new THREE.SphereGeometry(0.1, 8, 6)
    };
  }

  // The lane divider: moulded barrier blocks, orange and white by turns.
  function barrierGeo() {
    const s = new THREE.Shape();
    [[-0.34, 0], [0.34, 0], [0.34, 0.16], [0.17, 0.4], [0.12, 0.92], [-0.12, 0.92], [-0.17, 0.4], [-0.34, 0.16]].forEach(function (p, i) { if (i) s.lineTo(p[0], p[1]); else s.moveTo(p[0], p[1]); });
    const g = new THREE.ExtrudeGeometry(s, { depth: 1.72, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.06, bevelSegments: 2, curveSegments: 1 }).translate(0, 0, -0.86);
    return X.merge([{ g: g, col: 0xffffff }, { g: X.rbox(0.36, 0.13, 1.2, 0.02), y: 0.66, col: 0xffffff }]);
  }

  // Two designs side by side. The lettering needs the display font, so it is redrawn once that has loaded.
  let bannerTex = null, bannerHex = '#e8352b';
  function drawBanner() {
    const c = bannerTex.image, x = c.getContext('2d');
    x.fillStyle = bannerHex; x.fillRect(0, 0, 256, 860);
    x.fillStyle = 'rgba(0,0,0,0.16)'; x.fillRect(0, 0, 14, 860); x.fillRect(242, 0, 14, 860);
    x.fillStyle = bannerHex === '#ffc81e' ? '#1b1a2e' : '#fff8e6';
    x.fillRect(0, 34, 256, 12); x.fillRect(0, 812, 256, 12);
    X.footprint(x, 128, 150, 1.45);
    x.font = '150px "Dela Gothic One", "Arial Black", sans-serif';
    x.textAlign = 'center'; x.textBaseline = 'middle';
    ['橋', '旅', '団'].forEach(function (ch, i) { x.fillText(ch, 128, 336 + i * 176); });
    bannerTex.needsUpdate = true;
  }
  function bannerTexture() {
    bannerTex = X.tex(X.canvas(256, 860), { aniso: 4 });
    drawBanner();
    if (document.fonts && document.fonts.load) document.fonts.load('150px "Dela Gothic One"', '橋旅団').then(drawBanner, function () {});
    return bannerTex;
  }

  // Lettering and hazard stripes painted on the road where the monster waits.
  let paintTex = null;
  function paintTexture() {
    if (paintTex) return paintTex;
    const c = X.canvas(1024, 512), x = c.getContext('2d');
    paintTex = X.tex(c, { aniso: 8 });
    const draw = function () {
      x.clearRect(0, 0, 1024, 512);
      x.fillStyle = '#ffc81e'; x.fillRect(0, 0, 1024, 96);
      x.fillStyle = '#17161f';
      for (let i = -1; i < 14; i++) { x.beginPath(); x.moveTo(i * 84, 96); x.lineTo(i * 84 + 42, 96); x.lineTo(i * 84 + 110, 0); x.lineTo(i * 84 + 68, 0); x.fill(); }
      x.fillStyle = '#ffc81e';
      x.font = '250px "Dela Gothic One", "Arial Black", sans-serif';
      x.textAlign = 'center'; x.textBaseline = 'middle';
      x.save(); x.translate(512, 312); x.scale(0.94, 1.2); x.fillText('怪獣出現', 0, 0); x.restore();
      x.globalCompositeOperation = 'destination-out';         // worn, like everything painted on a road
      const rng = BB.mulberry32(8);
      for (let i = 0; i < 2600; i++) { x.globalAlpha = 0.25 + rng() * 0.6; const s = 1 + rng() * rng() * 12; x.fillRect(rng() * 1024, rng() * 512, s, s); }
      x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
      paintTex.needsUpdate = true;
    };
    draw();
    if (document.fonts && document.fonts.load) document.fonts.load('250px "Dela Gothic One"', '怪獣出現').then(draw, function () {});
    return paintTex;
  }

  // ---------- building a level ----------

  // Rebuilds everything that depends on the level: the bridge is cut to its length, lane dividers
  // sit where the generator put them, and the scenery is scattered from the level's own seed.
  W.buildLevel = function (L) {
    if (!parts) {
      parts = {};
      Object.assign(parts, makeParts());
      deckU.tRoad.value = roadTexture();
      if (Sea.deckRT) deckU.tDeck.value = Sea.deckRT.texture;
    }
    if (levelGroup) {
      scene.remove(levelGroup);
      levelGroup.traverse(function (o) { if (o.isInstancedMesh) o.dispose(); if (o.userData.own) { o.geometry.dispose(); X.free(o.material); } });
    }
    levelGroup = new THREE.Group();
    scene.add(levelGroup);
    applyTheme(BB.THEMES[L.theme]);

    const z1 = -(L.length + 210), len = Z0 - z1, zc = (Z0 + z1) / 2;
    const inst = function (geo, mat, n, cast, receive) {
      const m = new THREE.InstancedMesh(geo, mat, Math.max(1, n));
      m.count = n;
      m.frustumCulled = false;
      m.castShadow = !!cast; m.receiveShadow = receive === undefined ? !!cast : receive;
      levelGroup.add(m);
      return m;
    };
    const row = function (geo, mat, n, z, step, cast, receive, long) {
      const m = inst(geo, mat, n, cast, receive);
      for (let i = 0; i < n; i++) { m4.makeScale(1, 1, long || 1); m4.setPosition(0, 0, z - i * step); m.setMatrixAt(i, m4); }
      return m;
    };

    // colours that follow the biome
    parts.steel.color.set(theme.steel);
    parts.cableMat.color.set(theme.steel).multiplyScalar(0.72);
    const lampOn = Math.max(theme.lamp[0], theme.lamp[1]);
    if (lampOn > 0) parts.headMat.color.setRGB(theme.lamp[0] * 3.4, theme.lamp[1] * 3.4, theme.lamp[2] * 3.4); else parts.headMat.color.setRGB(0.8, 0.82, 0.8);
    parts.bulbMat.color.setRGB(theme.lamp[0] * 1.6 * theme.string, theme.lamp[1] * 1.6 * theme.string, theme.lamp[2] * 1.7 * theme.string);
    parts.flood.value.setRGB(theme.lamp[0], theme.lamp[1], theme.lamp[2]).multiplyScalar(theme.string * 0.34);
    bannerHex = ['#e8352b', '#ffc81e', '#1aa6c8', '#7a3ff0', '#25a35a', '#ff6a1e'][L.theme];
    drawBanner();

    // the road, and the body of the bridge under it
    deckTop = new THREE.Mesh(new THREE.PlaneGeometry(13.6, len, 1, Math.ceil(len / 24)).rotateX(-Math.PI / 2),
      X.mat(theme.road, { rough: 0.86, extra: deckPatch, key: 'road' }));
    deckTop.position.z = zc;
    deckTop.receiveShadow = true;
    deckTop.userData.own = true;
    levelGroup.add(deckTop);
    const under = new THREE.Mesh(new THREE.BoxGeometry(13.9, 1.1, len), X.mat(0x454b55, { rough: 0.9 }));
    under.position.set(0, -0.58, zc);
    under.castShadow = !LITE;
    under.userData.own = true;
    levelGroup.add(under);

    const nMod = Math.ceil(len / MODULE);
    row(parts.kerb, parts.concrete, nMod, Z0 - 12, MODULE, true);
    row(parts.girder, parts.steel, nMod, Z0 - 12, MODULE, false, true);
    row(parts.rail, parts.trim, nMod, Z0 - 12, MODULE, true);
    row(parts.head, parts.headMat, nMod, Z0 - 12, MODULE, false);
    row(parts.flag, parts.banner, nMod, Z0 - 12, MODULE, false, true);

    // The spans give or take a little so that a tower always stands behind the boss, framing it, and
    // never between it and the camera.
    const last = L.length + 58 + TOWER_Z, span = last / Math.max(1, Math.round(last / SPAN)), long = span / SPAN;
    const nTower = Math.ceil((TOWER_Z - z1) / span) + 1;
    row(parts.tower, parts.steel, nTower, TOWER_Z, span, true);
    row(parts.cable, parts.cableMat, nTower, TOWER_Z, span, !LITE, undefined, long);
    if (theme.string > 0) row(parts.lights, parts.bulbMat, nTower, TOWER_Z, span, false, false, long);
    const beacons = inst(parts.beacon, parts.beaconMat, nTower * 2, false);
    for (let i = 0; i < nTower; i++) for (let k = 0; k < 2; k++) beacons.setMatrixAt(i * 2 + k, m4.makeTranslation(k ? 8.3 : -8.3, 30.2, TOWER_Z - i * span));

    const pier = span / 2, nPier = Math.ceil((TOWER_Z - z1) / pier) + 1;
    const piers = inst(parts.pier, parts.concrete, nPier * 2, !LITE, true);
    row(parts.pierCap, parts.concrete, nPier, TOWER_Z, pier, false, true).position.y = -2.0;
    for (let i = 0; i < nPier; i++) for (let k = 0; k < 2; k++) piers.setMatrixAt(i * 2 + k, m4.makeTranslation(k ? 4.4 : -4.4, -10.2, TOWER_Z - i * pier));
    Sea.mat.uniforms.uPier.value.set(TOWER_Z, pier);

    // lane dividers
    let nb = 0;
    L.dividers.forEach(function (dv) { nb += Math.floor((dv.d1 - dv.d0) / 1.9); });
    if (nb) {
      const blocks = inst(parts.block, parts.blockMat, nb, true), lamps = inst(parts.amberGeo, parts.amber, Math.ceil(nb / 2) + L.dividers.length, false);
      const orange = new THREE.Color('#ff6a13'), white = new THREE.Color('#e9e6dc');
      let i = 0, j = 0;
      L.dividers.forEach(function (dv) {
        const n = Math.floor((dv.d1 - dv.d0) / 1.9), st = (dv.d1 - dv.d0) / n;
        for (let k = 0; k < n; k++, i++) {
          const z = -(dv.d0 + (k + 0.5) * st);
          blocks.setMatrixAt(i, m4.makeTranslation(0, 0, z));
          blocks.setColorAt(i, k % 2 ? white : orange);
          if (k % 2 === 0) lamps.setMatrixAt(j++, m4.makeTranslation(0, 1.04, z));
        }
      });
      lamps.count = j;
    }

    // where the boss arena starts
    const paint = new THREE.Mesh(new THREE.PlaneGeometry(HW * 2 - 0.9, 5.6).rotateX(-Math.PI / 2),
      X.lit(new THREE.MeshStandardMaterial({ map: paintTexture(), transparent: true, roughness: 0.62, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, depthWrite: false })));
    paint.position.set(0, 0.012, -(L.length + 9));
    paint.receiveShadow = true;
    paint.userData.own = true;
    levelGroup.add(paint);

    BB.Scenery.build(L, theme, levelGroup, Z0, len);
    hideDeck.length = 0;
    hideDeck.push(deckTop, under, Sea.mesh, BB.Scenery.weather, BB.Scenery.isles);
    if (BB.FX) { hideDeck.push.apply(hideDeck, BB.FX.noMirror); if (hideSea.length < 3) hideSea.push.apply(hideSea, BB.FX.noMirror); }
  };

  // ---------- camera ----------

  // Each shot fills in where the camera stands (p), what it looks at (l), how wide its lens is, and
  // how shallow the focus. Changing shot glides from wherever the camera is now to the new one.
  const mk = function () { return { p: new V3(0, 10, 20), l: new V3(), fov: 1, dof: 0, focus: 12 }; };
  const cur = mk(), goal = mk(), from = mk();
  const shot = { name: 'menu', k: 1, dur: 1, data: null, t: 0 };

  const SHOTS = {
    // above and behind the squad; leans back a little when there is a monster to look up at
    play: function (o, fz) {
      const b = bossK;
      o.p.set(camX, 11.4 + b * 0.6, fz + 18.5 + b * 1.5);
      o.l.set(camX * 0.86, 1.2 + b * 2.4, fz - 20 - b * 4);
      o.fov = 1; o.dof = 0; o.focus = 20;
    },
    // the poster: at the squad's shoulder, looking up the bridge at what is coming
    menu: function (o, fz) {
      const s = Math.sin(clock * 0.23), c = Math.cos(clock * 0.17), tall = cam.aspect < 0.8 ? 1 : 0;
      o.p.set(-4.3 + s * 0.9 + tall * 2, 1.75 + c * 0.2 + tall * 0.8, fz + 7.6 + tall * 3.5);
      o.l.set(2.2 + s * 0.4 - tall * 1.2, 5.6 - tall * 7, fz - 26);        // upright, the controls take the lower half, so the squad has to stand higher
      o.fov = 1; o.dof = 0.75; o.focus = 8.5 + tall * 3;
    },
    // the monster's entrance, from the road in front of it. data = where it stands
    boss: function (o) {
      const d = shot.data, s = Math.sin(clock * 0.6) * 1.2, push = Math.min(1, shot.t / 2.6);
      o.p.set(d.x - 3.8 + s * 0.5, 1.2, d.z + 30 - push * 5);        // on the road, at the height of a dropped camera
      o.l.set(d.x + 0.3, 9.3, d.z);
      o.fov = 1.06; o.dof = 0.8; o.focus = 28 - push * 4;
    },
    // walking round the cheering squad
    win: function (o, fz) {
      const a = 2.55 + shot.t * 0.13, w = shot.data.r || 1.5, r = 6.2 + w * 1.5;       // w = how wide the squad is
      o.p.set(shot.data.x * 0.5 + Math.sin(a) * Math.min(5.4, r * 0.7), 1.9 + w * 0.42 + Math.sin(shot.t * 0.3) * 0.3, fz + Math.cos(a) * r);
      o.l.set(shot.data.x * 0.8, 1.9 + w * 0.1, fz);
      o.fov = 1; o.dof = 0.55; o.focus = r - w * 0.7;
    },
    // everyone is gone: a camera left lying in the road, with the monsters dancing in front of it
    lose: function (o, fz) {
      const k = Math.min(1, shot.t / 6), d = shot.data;
      o.p.set(d.x + 2.6, 1.15 + k * 2.6, fz + 7.6 + k * 4);
      o.l.set(d.x - 0.4, d.up ? 5.6 : 2.3, fz - 9);
      o.fov = 1; o.dof = 0.5; o.focus = d.up ? 22 : 11;
    }
  };

  // dur = seconds the move takes; 0 cuts straight to it
  W.shot = function (name, data, dur) {
    from.p.copy(cur.p).z -= lastFz; from.l.copy(cur.l).z -= lastFz;   // remembered relative to the squad, which keeps running
    from.fov = cur.fov; from.dof = cur.dof; from.focus = cur.focus;
    shot.name = name; shot.data = data || shot.data; shot.t = 0;
    shot.dur = dur || 0; shot.k = dur ? 0 : 1;
  };

  // smooth noise around zero for shake and sway
  const wob = function (t, s) { return Math.sin(t * 1.0 + s) * 0.5 + Math.sin(t * 2.17 + s * 3.1) * 0.3 + Math.sin(t * 3.73 + s * 1.7) * 0.2; };

  function place(dt, fz) {
    lastFz = fz;
    shot.t += dt;
    if (shot.k < 1) shot.k = shot.dur ? Math.min(1, shot.k + dt / shot.dur) : 1;
    SHOTS[shot.name](goal, fz);
    const k = shot.k * shot.k * shot.k * (shot.k * (shot.k * 6 - 15) + 10);
    if (k >= 1) { cur.p.copy(goal.p); cur.l.copy(goal.l); cur.fov = goal.fov; cur.dof = goal.dof; cur.focus = goal.focus; }
    else {
      cur.p.copy(from.p).z += fz; cur.l.copy(from.l).z += fz;
      cur.p.lerp(goal.p, k); cur.l.lerp(goal.l, k);
      cur.fov = BB.lerp(from.fov, goal.fov, k); cur.dof = BB.lerp(from.dof, goal.dof, k); cur.focus = BB.lerp(from.focus, goal.focus, k);
    }

    fovKick = Math.max(0, fovKick - dt * 1.5);
    const fov = fovBase * cur.fov + fovKick * fovKick * 10;
    if (Math.abs(fov - cam.fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }

    trauma = Math.max(0, trauma - dt * 1.7);
    const s = trauma * trauma, t = clock * 26;
    cam.position.set(cur.p.x + wob(t, 1) * s * 0.8, cur.p.y + wob(t, 5) * s * 0.65, cur.p.z);
    cam.lookAt(cur.l.x + wob(t, 9) * s * 0.4, cur.l.y + wob(t, 13) * s * 0.4, cur.l.z);
    // the camera banks a little into each turn, and is knocked off level by big hits
    const lean = dt > 0 && shot.name === 'play' ? BB.clamp((camX - lastCamX) / dt * 0.006, -0.05, 0.05) : 0;
    lastCamX = camX;
    roll = BB.damp(roll, lean, 5, dt);
    cam.rotateZ(-roll + wob(t * 0.8, 21) * s * 0.05);
    cam.updateMatrixWorld();   // so project() is correct before the frame is rendered

    P.dof = cur.dof; P.focus = cur.focus;

    const tz = Math.round(fz / SHADOW_SNAP) * SHADOW_SNAP;
    sun.target.position.set(0, 0, tz);
    sun.position.set(lightDir.x * SUN_DIST, lightDir.y * SUN_DIST, tz + lightDir.z * SUN_DIST);
    sun.target.updateMatrixWorld();
    Sky.mesh.position.copy(cam.position);
    Sky.mesh.updateMatrixWorld();
    Sea.mesh.position.set(0, Sea.Y, Math.round(cam.position.z / 4) * 4);

    // where the sun is in the picture, for the light shafts
    tmp.copy(Sky.sunDir).multiplyScalar(400).add(cam.position);
    const front = tmp.clone().sub(cam.position).dot(cam.getWorldDirection(new V3())) > 0;
    tmp.project(cam);
    P.sunUv.x = tmp.x * 0.5 + 0.5; P.sunUv.y = tmp.y * 0.5 + 0.5;
    P.sunUv.on = front ? BB.clamp(1.6 - Math.max(Math.abs(tmp.x), Math.abs(tmp.y)), 0, 1) : 0;
  }

  // ---------- per-frame ----------

  // fx, fz = where the squad is. boss = 0..1, how much the camera should make room for a monster.
  W.update = function (dt, fx, fz, boss) {
    clock += dt;
    U.uTime.value = clock;
    camX = BB.damp(camX, fx * 0.52, 6, dt);
    bossK = BB.damp(bossK, boss || 0, 1.6, dt);
    const vz = dt > 0 ? BB.clamp((fz - lastFz) / dt, -30, 30) : 0;
    place(dt, fz);
    BB.Scenery.update(dt, camX, fz, vz);

    flash = Math.max(0, flash - dt * 2.6);
    const fl = flash > 0 ? flash * (0.55 + 0.45 * Math.sin(clock * 70)) : 0;
    hemi.intensity = fl * 2.4;
    Sky.u.uFlash.value.w = fl * 1.6;
    Sea.mat.uniforms.uFlashS.value = fl;
    P.exposure = theme.expo * (1 + fl * 0.22);
    if (parts) parts.beaconMat.color.setRGB(1.2 + 7 * Math.pow(Math.max(0, Math.sin(clock * 2.4)), 6), 0.12, 0.08);
  };

  // Lightning somewhere in that direction: the clouds, the sea and everything on the bridge light up.
  W.lightning = function (x, y, z, a) {
    flash = Math.max(flash, a);
    Sky.u.uFlash.value.set(x - cam.position.x, Math.max(20, y - cam.position.y), z - cam.position.z, Sky.u.uFlash.value.w);
  };

  W.snapCamera = function (fx, fz) { camX = lastCamX = fx * 0.52; trauma = 0; lastFz = fz; bossK = 0; place(0, fz); };
  W.kick = function (a) { fovKick = Math.min(1.3, Math.max(fovKick, a)); };
  // Anything that shakes the camera also splits the colours a little at the screen edges (post.js).
  W.addShake = function (a) { trauma = Math.min(1.25, trauma + a * 0.75); P.kick(a); };

  W.mirror = true; W.deckMirror = true;      // set false to do without the reflections
  W.render = function (dt) {
    const sm = renderer.shadowMap, tone = renderer.toneMapping, enc = renderer.outputEncoding;
    renderer.toneMapping = THREE.NoToneMapping; renderer.outputEncoding = THREE.LinearEncoding;
    const seaOn = Sea.rt && W.mirror && !theme.lava, deckOn = Sea.deckRT && W.deckMirror && theme.wet > 0.05;
    Sea.mat.uniforms.uMirror.value = seaOn ? 1 : 0;
    if (seaOn) {
      Sea.mirror(renderer, scene, cam, Sea.Y, Sea.rt, Sea.mat.uniforms.uMirrorM.value, hideSea);
      sm.autoUpdate = false;                 // this frame's shadow map has just been drawn: the other passes can reuse it
    }
    deckU.uDeckK.value = deckOn ? 1 : 0;
    if (deckOn) {
      Sea.mirror(renderer, scene, cam, 0, Sea.deckRT, deckU.uDeckM.value, hideDeck);
      sm.autoUpdate = false;
    }
    renderer.toneMapping = tone; renderer.outputEncoding = enc;
    P.render(scene, cam, dt);
    sm.autoUpdate = true;
  };

  // World position -> CSS pixel position, for DOM overlays such as the squad badge.
  W.project = function (x, y, z, out) {
    tmp.set(x, y, z).project(cam);
    out.x = (tmp.x * 0.5 + 0.5) * window.innerWidth;
    out.y = (-tmp.y * 0.5 + 0.5) * window.innerHeight;
    out.visible = tmp.z > -1 && tmp.z < 1;
    return out;
  };

  // Fewer pixels, for machines that cannot keep up (see watch() in main.js).
  W.setScale = function (s) { scale = s; W.resize(); };

  W.resize = function () {
    // A tab that is still opening can report a 0x0 window; never let that turn into a NaN camera.
    const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight);
    // Sharp enough for any screen, without filling a 4K one pixel by pixel.
    const most = Math.sqrt((LITE ? 1.5e6 : 4.2e6) / (w * h));
    renderer.setPixelRatio(Math.max(0.5, Math.min(window.devicePixelRatio || 1, 2, most)) * scale);
    renderer.setSize(w, h, false);
    renderer.getDrawingBufferSize(size);
    P.resize(size.x, size.y);
    if (Sea.rt) {
      Sea.rt.setSize(Math.max(2, size.x >> 1), Math.max(2, size.y >> 1));
      Sea.deckRT.setSize(Math.max(2, size.x >> 1), Math.max(2, size.y >> 1));
    }
    cam.aspect = w / h;
    // Widen the field of view on tall screens so the whole bridge always fits across.
    fovBase = BB.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(0.36 / cam.aspect)), 46, 86);
    cam.fov = fovBase;
    cam.updateProjectionMatrix();
    place(0, lastFz);
  };
})(window.BB);
