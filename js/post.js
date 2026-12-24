// Post-processing: turns the HDR picture of the scene into the one you see.
//
// The scene is drawn into a multisampled half-float buffer, so light can hold any brightness.
// Then, in order:
//   occlusion   soft shade where things touch, worked out from the depth image alone
//   bloom       what is brighter than white spills over its edges, in six ever wider blurs
//   streaks     the very brightest points smear sideways, as they do in a cinema lens
//   god rays    the bright sky near the sun is dragged outwards, blocked by whatever stands in front
//   lens        shockwaves bend the picture, hard knocks split its colours and smear it from the centre
//   film        a filmic tone curve, each biome's own colour grade, a vignette and fine grain
(function (BB) {
  'use strict';
  if (!window.THREE) return;

  const LITE = BB.Gfx.lite;
  const P = BB.Post = {
    supported: false, enabled: true, exposure: 1, flash: 0, aberr: 0, zoom: 0, ao: 0.9, aoOn: true, debug: 0, dof: 0, focus: 12,
    sat: 1, con: 1, bloom: 0.42, streak: 0.35, rays: 0, sunUv: { x: 0.5, y: 1.2, on: 0 },
    focusDim: 0, gray: 0, tint: new THREE.Vector4(1, 1, 1, 0),
    lift: new THREE.Vector3(), gain: new THREE.Vector3(1, 1, 1)
  };
  P.aoTint = new THREE.Color(0.2, 0.24, 0.36);   // occluded corners go towards this, not towards black
  // Impacts split the red and blue channels apart towards the screen edges for a few frames.
  P.kick = function (a) { P.aberr = Math.min(1.6, Math.max(P.aberr, a * 1.3)); if (a > 0.55) P.zoom = Math.min(1, Math.max(P.zoom, a * 0.55)); };
  const LEVELS = LITE ? 4 : 6, THRESHOLD = 1.35, KNEE = 0.9;
  const AO_RADIUS = 1.5, AO_TAPS = 12, AO_POWER = 2.3;

  // Shockwaves: rings that travel outwards from a point and push the picture ahead of them.
  const waves = [];
  P.wave = function (x, y, z, size, power, life) {
    if (waves.length >= 4) waves.shift();
    waves.push({ x: x, y: y, z: z, size: size, power: power, t: 0, life: life || 0.6 });
  };

  let renderer, rtScene, rtAO, rtAO2, rtStreak, rtStreak2, rtRays, rtRays2, quad, quadScene, quadCam;
  let matDown, matUp, matFinal, matAO, matBlur, matStreak, matRays;
  const down = [], up = [], pt = new THREE.Vector3();
  let clock = 0;

  const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

  // Halve the image. On the first level it also keeps only what is brighter than the threshold,
  // and weighs each sample down by its own brightness so that one hot pixel cannot flicker the screen.
  const DOWN = [
    'uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uFirst;',
    'varying vec2 vUv;',
    'vec3 pick(vec2 o) {',
    '  vec3 c = texture2D(tSrc, vUv + uTexel * o).rgb;',
    '  if (uFirst < 0.5) return c;',
    '  float br = max(c.r, max(c.g, c.b));',
    '  float s = clamp(br - ' + (THRESHOLD - KNEE).toFixed(2) + ', 0.0, ' + (2 * KNEE).toFixed(2) + ');',
    '  s = max(s * s / ' + (4 * KNEE).toFixed(2) + ', br - ' + THRESHOLD.toFixed(2) + ');',
    '  return min(c * max(s, 0.0) / max(br, 0.0001), vec3(24.0));',
    '}',
    'void main() {',
    '  vec3 a = pick(vec2(-1.0, -1.0)), b = pick(vec2(1.0, -1.0)), c = pick(vec2(-1.0, 1.0)), d = pick(vec2(1.0, 1.0)), e = pick(vec2(0.0));',
    '  if (uFirst > 0.5) {',
    '    vec4 w = 1.0 / (1.0 + vec4(max(a.r, max(a.g, a.b)), max(b.r, max(b.g, b.b)), max(c.r, max(c.g, c.b)), max(d.r, max(d.g, d.b))) * 0.35);',
    '    float we = 1.0 / (1.0 + max(e.r, max(e.g, e.b)) * 0.35);',
    '    gl_FragColor = vec4((a * w.x + b * w.y + c * w.z + d * w.w + e * we * 2.0) / (w.x + w.y + w.z + w.w + we * 2.0), 1.0);',
    '  } else gl_FragColor = vec4((a + b + c + d + e * 4.0) / 8.0, 1.0);',
    '}'
  ].join('\n');

  // Grow a blurred level back up (tent filter) and add the sharper level above it. uWide says how
  // much of the wider glow survives each step.
  const UP = [
    'uniform sampler2D tSrc; uniform sampler2D tAdd; uniform vec2 uTexel; uniform float uWide;',
    'varying vec2 vUv;',
    'void main() {',
    '  vec3 c = texture2D(tSrc, vUv + uTexel * vec2(-1.0, 0.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(1.0, 0.0)).rgb',
    '         + texture2D(tSrc, vUv + uTexel * vec2(0.0, -1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(0.0, 1.0)).rgb;',
    '  c += 2.0 * (texture2D(tSrc, vUv + uTexel * vec2(-0.5, -0.5)).rgb + texture2D(tSrc, vUv + uTexel * vec2(0.5, -0.5)).rgb',
    '            + texture2D(tSrc, vUv + uTexel * vec2(-0.5, 0.5)).rgb + texture2D(tSrc, vUv + uTexel * vec2(0.5, 0.5)).rgb);',
    '  gl_FragColor = vec4(c / 12.0 * uWide + texture2D(tAdd, vUv).rgb, 1.0);',
    '}'
  ].join('\n');

  // Depth as stored (0..1, crowded towards 1) -> distance in front of the camera, in world units.
  const LINEAR = 'float lin(vec2 uv) { return uNear * uFar / (uFar - texture2DLodEXT(tDepth, uv, 0.0).x * (uFar - uNear)); }';

  // Ambient occlusion (after McGuire's "Scalable Ambient Obscurance"). Runs at half resolution.
  const AO = [
    'uniform sampler2D tDepth; uniform vec2 uTexel; uniform vec2 uTan; uniform float uNear; uniform float uFar; uniform float uRadius;',
    'varying vec2 vUv;',
    LINEAR,
    'vec3 pos(vec2 uv) { float z = lin(uv); return vec3((uv * 2.0 - 1.0) * uTan * z, -z); }',
    'void main() {',
    '  if (texture2DLodEXT(tDepth, vUv, 0.0).x >= 1.0) { gl_FragColor = vec4(1.0); return; }',     // sky
    '  vec3 p = pos(vUv);',
    '  float z = -p.z;',
    '  if (z > 150.0) { gl_FragColor = vec4(1.0); return; }',                            // lost in the haze anyway
    // The surface normal comes from the depth image too. Of the two neighbours on each axis the
    // one closer in depth is used, so a silhouette edge does not bend the normal.
    '  vec3 xa = pos(vUv + vec2(uTexel.x, 0.0)), xb = pos(vUv - vec2(uTexel.x, 0.0));',
    '  vec3 ya = pos(vUv + vec2(0.0, uTexel.y)), yb = pos(vUv - vec2(0.0, uTexel.y));',
    '  vec3 dx = abs(xa.z - p.z) < abs(p.z - xb.z) ? xa - p : p - xb;',
    '  vec3 dy = abs(ya.z - p.z) < abs(p.z - yb.z) ? ya - p : p - yb;',
    '  vec3 n = normalize(cross(dx, dy));',
    // a fixed radius in the world, so it covers fewer pixels the further away the surface is
    '  float ruv = min(uRadius / (2.0 * z * uTan.y), 0.085);',
    '  vec2 asp = vec2(uTan.y / uTan.x, 1.0);',
    // every pixel turns the sample spiral by a different angle; the blur afterwards averages that out
    '  float ang = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));',
    '  float r2 = uRadius * uRadius, bias = 0.012 + 0.0009 * z, sum = 0.0;',
    '  for (int i = 0; i < ' + AO_TAPS + '; i++) {',
    '    float t = (float(i) + 0.5) / ' + AO_TAPS + '.0;',
    '    float a = ang + t * 43.98;',                                                   // seven turns of the spiral
    '    vec3 v = pos(vUv + vec2(cos(a), sin(a)) * asp * (t * ruv)) - p;',
    '    float vv = dot(v, v), f = max(r2 - vv, 0.0);',
    '    sum += f * f * f * max((dot(v, n) - bias) / (vv + 0.01), 0.0);',
    '  }',
    '  float ao = max(0.0, 1.0 - sum * ' + (5 * AO_POWER).toFixed(1) + ' / (r2 * r2 * r2 * ' + AO_TAPS + '.0));',
    '  gl_FragColor = vec4(mix(ao, 1.0, smoothstep(85.0, 150.0, z)), 0.0, 0.0, 1.0);',
    '}'
  ].join('\n');

  // Smooths the occlusion along one axis, but not across a jump in depth: shade must not leak
  // from a soldier onto the sea behind them.
  const BLUR = [
    'uniform sampler2D tSrc; uniform sampler2D tDepth; uniform vec2 uDir; uniform float uNear; uniform float uFar;',
    'varying vec2 vUv;',
    LINEAR,
    'void main() {',
    '  float z0 = lin(vUv), sum = texture2D(tSrc, vUv).r * 0.227, wsum = 0.227;',
    '  for (int i = 1; i <= 3; i++) {',
    '    float g = i == 1 ? 0.1945 : (i == 2 ? 0.1216 : 0.054);',
    '    for (int s = -1; s <= 1; s += 2) {',
    '      vec2 uv = vUv + uDir * float(i * s);',
    '      float w = g * exp(-abs(lin(uv) - z0) / z0 * 34.0);',
    '      sum += texture2DLodEXT(tSrc, uv, 0.0).r * w; wsum += w;',
    '    }',
    '  }',
    '  gl_FragColor = vec4(sum / wsum, 0.0, 0.0, 1.0);',
    '}'
  ].join('\n');

  // The brightest points smeared sideways, fading with distance. Two passes with growing strides.
  const STREAK = [
    'uniform sampler2D tSrc; uniform vec2 uDir; uniform float uCut;',
    'varying vec2 vUv;',
    'void main() {',
    '  vec3 s = vec3(0.0); float w = 0.0;',
    '  for (int i = -7; i <= 7; i++) {',
    '    float k = pow(0.8, abs(float(i)));',
    '    s += max(texture2D(tSrc, vUv + uDir * float(i)).rgb - uCut, 0.0) * k; w += k;',
    '  }',
    '  gl_FragColor = vec4(s / w, 1.0);',
    '}'
  ].join('\n');

  // Light shafts: walk from each pixel towards the sun and add up how much bright sky is on the way.
  const RAYS = [
    'uniform sampler2D tSrc; uniform sampler2D tDepth; uniform vec2 uSunUv; uniform float uFirst; uniform float uLen; uniform float uAspect;',
    'varying vec2 vUv;',
    'void main() {',
    '  vec2 d = (uSunUv - vUv); float far = length(d * vec2(uAspect, 1.0));',
    '  vec2 st = d * min(1.0, uLen / max(far, 0.001)) / 16.0, uv = vUv;',
    '  uv += st * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));',
    '  vec3 s = vec3(0.0); float w = 1.0, sum = 0.0;',
    '  for (int i = 0; i < 16; i++) {',
    '    vec3 c = texture2D(tSrc, uv).rgb;',
    '    if (uFirst > 0.5) {',
    '      vec2 q = (uSunUv - uv) * vec2(uAspect, 1.0);',
    '      c = min(c, vec3(5.0)) * step(0.99999, texture2DLodEXT(tDepth, uv, 0.0).x) * smoothstep(0.75, 0.0, length(q)) * step(uv.y, 1.0);',
    '    }',
    '    s += c * w; sum += w; w *= 0.955; uv += st;',
    '  }',
    '  gl_FragColor = vec4(s / sum, 1.0);',
    '}'
  ].join('\n');

  const FINAL = [
    'uniform sampler2D tScene; uniform sampler2D tBloom; uniform sampler2D tStreak; uniform sampler2D tRays; uniform sampler2D tAO; uniform sampler2D tDepth;',
    'uniform float uStrength; uniform float uStreak; uniform float uRays; uniform float uExposure; uniform float uTime; uniform float uAberr; uniform float uZoom; uniform float uAspect;',
    'uniform float uAO; uniform vec3 uAoTint; uniform float uDebug; uniform vec4 uWave[4];',
    'uniform float uNear; uniform float uFar; uniform float uDof; uniform float uFocus; uniform vec2 uTexel;',
    'uniform float uSat; uniform float uCon; uniform vec3 uLift; uniform vec3 uGain; uniform float uDim; uniform float uGray; uniform vec4 uTint;',
    'varying vec2 vUv;',
    LINEAR,
    'float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }',
    'vec3 pic(vec2 uv) { return texture2DLodEXT(tScene, uv, 0.0).rgb; }',
    // How far out of focus a point at distance z is, 0..1: sharp in a band around the focus distance.
    'float blurAt(float z) { return smoothstep(0.14, 1.0, abs(1.0 - uFocus / z)); }',
    // The tone curve (after Uchimura): a gentle toe, a straight middle that keeps toy colours
    // honest, and a long shoulder that lets very bright light roll off to white instead of clipping.
    'vec3 film(vec3 x) {',
    '  const float a = 1.06, m = 0.23, l = 0.36, c = 1.3;',
    '  float l0 = (1.0 - m) * l / a, S0 = m + l0, S1 = m + a * l0, C2 = a / (1.0 - S1);',
    '  vec3 w0 = 1.0 - smoothstep(vec3(0.0), vec3(m), x), w2 = step(vec3(m + l0), x), w1 = 1.0 - w0 - w2;',
    '  return m * pow(max(x, 0.0) / m, vec3(c)) * w0 + (m + a * (x - m)) * w1 + (1.0 - (1.0 - S1) * exp(-C2 * (x - S0))) * w2;',
    '}',
    'void main() {',
    '  vec2 uv = vUv, asp = vec2(uAspect, 1.0);',
    '  for (int i = 0; i < 4; i++) {',
    '    vec4 s = uWave[i];',
    '    if (s.w > 0.0) {',
    '      vec2 d = (uv - s.xy) * asp; float r = length(d);',
    '      float k = 1.0 - clamp(abs(r - s.z) / (0.02 + s.z * 0.3), 0.0, 1.0);',
    '      uv -= d / max(r, 0.001) / asp * k * k * s.w;',
    '    }',
    '  }',
    '  vec2 c = uv - 0.5;',
    '  vec2 off = c * (0.25 + dot(c, c) * 3.0) * uAberr * 0.009;',   // nothing in the middle, growing towards the corners
    '  vec3 col;',
    '  if (uZoom > 0.004) {',                                         // a hard knock smears the edges outwards
    '    col = vec3(0.0); float j = hash(gl_FragCoord.xy + uTime);',
    '    for (int i = 0; i < 9; i++) {',
    '      vec2 o = c * (float(i) + j) / 9.0 * uZoom * 0.11 * smoothstep(0.02, 0.5, length(c));',
    '      col += vec3(pic(uv - o + off).r, pic(uv - o).g, pic(uv - o - off).b);',
    '    }',
    '    col /= 9.0;',
    '  } else col = vec3(pic(uv + off).r, pic(uv).g, pic(uv - off).b);',
    // Depth of field, for the staged shots: each pixel is averaged with neighbours over a radius
    // that grows with how far out of focus it is. A neighbour that is in focus gets little weight,
    // so sharp things do not smear into the blur.
    '  if (uDof > 0.001) {',
    '    float c0 = blurAt(lin(uv)), rad = c0 * uDof * 0.0085;',
    '    vec3 sum = col; float wsum = 1.0;',
    '    for (int i = 0; i < 22; i++) {',
    '      float fi = float(i) + 0.5, a = fi * 2.39996;',            // golden-angle spiral: even cover with few samples
    '      vec2 q = uv + vec2(cos(a), sin(a)) * sqrt(fi / 22.0) * rad / asp;',
    '      vec3 s = pic(q);',
    '      float w = (0.12 + 0.88 * blurAt(lin(q))) * (1.0 + min(max(s.r, max(s.g, s.b)), 6.0) * 0.5);',   // bright points open up into discs
    '      sum += s * w; wsum += w;',
    '    }',
    '    col = mix(col, sum / wsum, smoothstep(0.0, 0.12, c0));',
    '  }',
    // Occlusion shades what is lit, not what glows.
    '  float ao = mix(1.0, texture2D(tAO, uv).r, uAO);',
    '  ao = mix(ao, 1.0, smoothstep(1.2, 3.0, max(col.r, max(col.g, col.b))));',
    '  col *= mix(uAoTint, vec3(1.0), ao);',
    '  col += texture2D(tBloom, uv).rgb * uStrength + texture2D(tStreak, uv).rgb * vec3(0.7, 0.85, 1.25) * uStreak + texture2D(tRays, uv).rgb * uRays;',
    '  col = film(col * uExposure);',
    // the grade: lift colours the shadows, gain the highlights
    '  col = col * uGain + uLift * (1.0 - col);',
    '  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));',
    '  col = mix(vec3(l), col, uSat * (1.0 - uGray * 0.85));',
    '  col = pow(max(col, 0.0), vec3(1.0 / 2.2));',
    '  col = (col - 0.5) * uCon + 0.5;',
    '  vec2 q = (vUv - 0.5) * vec2(1.0, 0.86);',
    '  col *= 1.0 - (0.24 + 0.5 * uDim) * smoothstep(0.36 - 0.12 * uDim, 0.92, length(q));',
    '  col = mix(col, uTint.rgb, uTint.a);',
    '  col += (hash(vUv * 913.7 + uTime) - 0.5) * 0.018;',            // film grain, which also hides banding in the sky
    '  if (uDebug > 0.5) col = vec3(ao);',                             // BB.Post.debug = 1 shows the occlusion on its own
    '  gl_FragColor = vec4(col, 1.0);',
    '}'
  ].join('\n');

  function target(samples, depth) {
    return new THREE.WebGLRenderTarget(4, 4, {
      type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: depth, samples: samples
    });
  }
  function shader(frag, uniforms) {
    return new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms: uniforms, depthTest: false, depthWrite: false, toneMapped: false, fog: false });
  }
  const v = function (value) { return { value: value }; };

  P.init = function (r) {
    renderer = r;
    // Rendering to float buffers is a WebGL2 feature with an extension; without it, fall back to plain drawing.
    P.supported = !!(r.capabilities.isWebGL2 && r.extensions.has('EXT_color_buffer_float'));
    if (!P.supported) return;

    rtScene = target(4, true);
    // keeping depth as a texture is what lets later passes ask "how far away is this pixel?"
    rtScene.depthTexture = new THREE.DepthTexture(4, 4);
    rtScene.depthTexture.type = THREE.UnsignedIntType;
    rtScene.depthTexture.minFilter = rtScene.depthTexture.magFilter = THREE.NearestFilter;
    const ldr = function () { return new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false }); };
    rtAO = ldr(); rtAO2 = ldr();
    rtStreak = target(0, false); rtStreak2 = target(0, false); rtRays = target(0, false); rtRays2 = target(0, false);
    for (let i = 0; i < LEVELS; i++) down.push(target(0, false));
    for (let i = 0; i < LEVELS - 1; i++) up.push(target(0, false));

    const v2 = function () { return v(new THREE.Vector2()); };
    matDown = shader(DOWN, { tSrc: v(null), uTexel: v2(), uFirst: v(0) });
    matUp = shader(UP, { tSrc: v(null), tAdd: v(null), uTexel: v2(), uWide: v(0.9) });
    matStreak = shader(STREAK, { tSrc: v(null), uDir: v2(), uCut: v(0) });
    matRays = shader(RAYS, { tSrc: v(null), tDepth: v(null), uSunUv: v2(), uFirst: v(0), uLen: v(0.5), uAspect: v(1) });
    matFinal = shader(FINAL, {
      tScene: v(null), tBloom: v(null), tStreak: v(null), tRays: v(null), tAO: v(null), tDepth: v(null),
      uStrength: v(0.4), uStreak: v(0.3), uRays: v(0), uExposure: v(1), uTime: v(0), uAberr: v(0), uZoom: v(0), uAspect: v(1),
      uAO: v(1), uAoTint: v(P.aoTint), uDebug: v(0), uWave: v([0, 1, 2, 3].map(function () { return new THREE.Vector4(); })),
      uNear: v(0.5), uFar: v(1300), uDof: v(0), uFocus: v(12), uTexel: v2(),
      uSat: v(1), uCon: v(1), uLift: v(P.lift), uGain: v(P.gain), uDim: v(0), uGray: v(0), uTint: v(P.tint)
    });
    const cam = function () { return { tDepth: v(null), uNear: v(0.5), uFar: v(1300) }; };
    matAO = shader(AO, Object.assign(cam(), { uTexel: v2(), uTan: v(new THREE.Vector2(1, 1)), uRadius: v(AO_RADIUS) }));
    matBlur = shader(BLUR, Object.assign(cam(), { tSrc: v(null), uDir: v2() }));

    quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), matDown);
    quad.frustumCulled = false;
    quadScene = new THREE.Scene();
    quadScene.add(quad);
    quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  };

  // w, h are in device pixels (the canvas's real drawing-buffer size).
  P.resize = function (w, h) {
    if (!P.supported) return;
    const at = function (rt, k) { rt.setSize(Math.max(2, w >> k), Math.max(2, h >> k)); };
    rtScene.setSize(w, h);
    at(rtAO, 1); at(rtAO2, 1); at(rtStreak, 3); at(rtStreak2, 3); at(rtRays, 2); at(rtRays2, 2);
    for (let i = 0; i < LEVELS; i++) { at(down[i], i + 1); if (i < LEVELS - 1) at(up[i], i + 1); }
  };

  function pass(mat, to) {
    quad.material = mat;
    renderer.setRenderTarget(to);
    renderer.render(quadScene, quadCam);
  }

  // Gets every shader ready behind the curtain, those of hidden things too, so that nothing stops the game
  // the first time it shows up. A browser that has never seen the game needs a tenth of a second for each
  // of some seventy, and three.js asks each for its list of uniforms as soon as it is created, which has to
  // wait until it is built: five seconds of a blank page, one shader after the other. So the question is
  // put off until the driver says it is done, and meanwhile it can build all of them at once.
  // draw() draws a frame, step(0..1) hears how far it is, done() is called at the end.
  const LATER = {};
  P.warm = function (scene, camera, draw, step, done) {
    const gl = renderer.getContext(), par = gl.getExtension('KHR_parallel_shader_compile'), ask = gl.getProgramParameter, check = renderer.debug.checkShaderErrors, begun = performance.now();
    // The mirrors always want light as it is. With the effects off the picture itself wants finished colours,
    // which is another shader for everything that is in both.
    const on = P.supported && P.enabled, looks = on ? [false] : [false, true];
    let left = [];
    looks.forEach(function (plain) { scene.traverse(function (o) { if (o.material) left.push({ o: o, plain: plain }); }); });
    if (on) [matAO, matBlur, matDown, matUp, matStreak, matRays, matFinal].forEach(function (m) { left.push({ o: new THREE.Mesh(quad.geometry, m), plain: false }); });
    const all = left.length;
    if (par) {
      renderer.debug.checkShaderErrors = false;
      gl.getProgramParameter = function (p, what) {
        if (what === gl.ACTIVE_UNIFORMS && !ask.call(gl, p, par.COMPLETION_STATUS_KHR)) throw LATER;
        return ask.call(gl, p, what);
      };
    }
    const round = function () {
      const again = [], t0 = performance.now();
      looks.forEach(function (plain) {
        // compile() walks the scene through this: only past what is still missing
        scene.traverse = function (f) {
          left.forEach(function (q) {
            if (q.plain !== plain) return;
            if (performance.now() - t0 > 90) { again.push(q); return; }
            const side = q.o.material.side;
            try { f(q.o); } catch (e) { if (e !== LATER) throw e; q.o.material.side = side; again.push(q); }
          });
        };
        renderer.toneMapping = plain ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
        renderer.outputEncoding = plain ? THREE.sRGBEncoding : THREE.LinearEncoding;
        renderer.setRenderTarget(on ? rtScene : null);
        try { renderer.compile(scene, camera); } finally { delete scene.traverse; renderer.setRenderTarget(null); }
      });
      left = again;
      step(1 - left.length / all);
      if (left.length && performance.now() - begun < 20000) { setTimeout(round, 12); return; }
      delete gl.getProgramParameter;
      renderer.debug.checkShaderErrors = check;
      if (par && check) renderer.info.programs.forEach(function (p) { if (!gl.getProgramParameter(p.program, gl.LINK_STATUS)) console.error('Shader refused: ' + p.name + ' ' + gl.getProgramInfoLog(p.program)); });
      // Direct3D finishes a shader only when something is drawn with it. So everything there is gets drawn
      // once, one copy of each, and then the frame that people will see.
      const undo = showAll(scene);
      draw(); undo(); draw();
      if (!gl.fenceSync) { done(); return; }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      (function wait() {
        if (gl.clientWaitSync(sync, 0, 0) === gl.TIMEOUT_EXPIRED && performance.now() - begun < 20000) { setTimeout(wait, 12); return; }
        gl.deleteSync(sync);
        done();
      })();
    };
    round();
  };
  // Brings everything in the scene on stage, at least one copy of it; what comes back puts it all away again.
  function showAll(scene) {
    const was = [];
    scene.traverse(function (o) {
      const g = o.geometry;
      was.push([o, o.visible, o.frustumCulled, o.count, g && g.instanceCount, g && g.drawRange.count]);
      o.visible = true; o.frustumCulled = false;
      if (o.isInstancedMesh && !o.count) o.count = 1;
      if (g && g.instanceCount === 0) g.instanceCount = 1;
      if (g && g.drawRange.count === 0) g.drawRange.count = 3;
    });
    return function () {
      was.reverse().forEach(function (w) {
        const o = w[0], g = o.geometry;
        o.visible = w[1]; o.frustumCulled = w[2];
        if (o.isInstancedMesh) o.count = w[3];
        if (g && w[4] !== undefined) g.instanceCount = w[4];
        if (g) g.drawRange.count = w[5];
      });
    };
  }

  P.render = function (scene, camera, dt) {
    dt = dt || 0;
    P.aberr = Math.max(0, P.aberr - dt * 3.2);
    P.zoom = Math.max(0, P.zoom - dt * 2.6);
    for (let i = waves.length - 1; i >= 0; i--) { waves[i].t += dt; if (waves[i].t >= waves[i].life) waves.splice(i, 1); }
    if (!P.supported || !P.enabled) {
      // no effects: three.js tone-maps and encodes in each material instead
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 0.9 * P.exposure;
      renderer.outputEncoding = THREE.sRGBEncoding;
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
      return;
    }
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.outputEncoding = THREE.LinearEncoding;
    clock += dt;
    renderer.setRenderTarget(rtScene);
    renderer.render(scene, camera);

    const depth = rtScene.depthTexture, W = rtScene.width, H = rtScene.height, aspect = W / H;
    const useAO = P.aoOn && P.ao > 0;
    if (useAO) {
      const tanY = Math.tan(camera.fov * Math.PI / 360);
      let u = matAO.uniforms;
      u.tDepth.value = depth; u.uNear.value = camera.near; u.uFar.value = camera.far;
      u.uTexel.value.set(1 / W, 1 / H);
      u.uTan.value.set(tanY * camera.aspect, tanY);
      pass(matAO, rtAO);
      u = matBlur.uniforms;
      u.tDepth.value = depth; u.uNear.value = camera.near; u.uFar.value = camera.far;
      u.tSrc.value = rtAO.texture; u.uDir.value.set(1 / rtAO.width, 0);
      pass(matBlur, rtAO2);
      u.tSrc.value = rtAO2.texture; u.uDir.value.set(0, 1 / rtAO.height);
      pass(matBlur, rtAO);
    }

    let src = rtScene;
    for (let i = 0; i < LEVELS; i++) {
      matDown.uniforms.tSrc.value = src.texture;
      matDown.uniforms.uTexel.value.set(1 / src.width, 1 / src.height);
      matDown.uniforms.uFirst.value = i === 0 ? 1 : 0;
      pass(matDown, down[i]);
      src = down[i];
    }
    let acc = down[LEVELS - 1];
    for (let i = LEVELS - 2; i >= 0; i--) {
      matUp.uniforms.tSrc.value = acc.texture;
      matUp.uniforms.uTexel.value.set(1 / acc.width, 1 / acc.height);
      matUp.uniforms.tAdd.value = down[i].texture;
      pass(matUp, up[i]);
      acc = up[i];
    }

    const streak = P.streak > 0 && !LITE;
    if (streak) {
      const s = matStreak.uniforms;
      s.tSrc.value = down[2].texture; s.uCut.value = 1.6; s.uDir.value.set(1.0 / rtStreak.width, 0);
      pass(matStreak, rtStreak2);
      s.tSrc.value = rtStreak2.texture; s.uCut.value = 0; s.uDir.value.set(5.5 / rtStreak.width, 0);
      pass(matStreak, rtStreak);
    }
    const rays = P.rays * P.sunUv.on;
    if (rays > 0.01 && !LITE) {
      const s = matRays.uniforms;
      s.tDepth.value = depth; s.uAspect.value = aspect; s.uSunUv.value.set(P.sunUv.x, P.sunUv.y);
      s.tSrc.value = down[1].texture; s.uFirst.value = 1; s.uLen.value = 0.75;
      // the bloom chain only holds what is brighter than white: exactly the part of the sky that should throw shafts
      pass(matRays, rtRays2);
      s.tSrc.value = rtRays2.texture; s.uFirst.value = 0; s.uLen.value = 0.16;
      pass(matRays, rtRays);
    }

    const f = matFinal.uniforms;
    f.tScene.value = rtScene.texture; f.tBloom.value = acc.texture; f.tAO.value = rtAO.texture; f.tDepth.value = depth;
    f.tStreak.value = rtStreak.texture; f.tRays.value = rtRays.texture;
    f.uStrength.value = P.bloom; f.uStreak.value = streak ? P.streak : 0; f.uRays.value = rays > 0.01 && !LITE ? rays : 0;
    f.uAO.value = useAO ? P.ao : 0; f.uDebug.value = P.debug;
    f.uNear.value = camera.near; f.uFar.value = camera.far; f.uDof.value = P.dof; f.uFocus.value = P.focus;
    f.uTexel.value.set(1 / W, 1 / H); f.uAspect.value = aspect;
    f.uExposure.value = P.exposure * (1 + P.flash); f.uAberr.value = P.aberr; f.uZoom.value = P.zoom; f.uTime.value = clock % 97;
    f.uSat.value = P.sat; f.uCon.value = P.con; f.uDim.value = P.focusDim; f.uGray.value = P.gray;
    for (let i = 0; i < 4; i++) {
      const w = waves[i], o = f.uWave.value[i];
      if (!w) { o.set(0, 0, 0, 0); continue; }
      const k = w.t / w.life, grow = 1 - (1 - k) * (1 - k);
      pt.set(w.x, w.y, w.z);
      const dist = pt.distanceTo(camera.position);
      pt.project(camera);
      // its size on screen follows from its size in the world and how far away it is
      const r = w.size * grow / (dist * 2 * Math.tan(camera.fov * Math.PI / 360));
      o.set(pt.x * 0.5 + 0.5, pt.y * 0.5 + 0.5, r, pt.z < 1 ? Math.min(0.05, w.power * r * 0.42) * (1 - k) * (1 - k) : 0);
    }
    pass(matFinal, null);
  };
})(window.BB);
