// The sea, and the two mirrors: one lying on the water, one lying on the road.
(function (BB) {
  'use strict';
  if (!window.THREE) return;

  const X = BB.Gfx, LITE = X.lite, SEA_Y = -9;
  const Sea = BB.Sea = { Y: SEA_Y, mesh: null, on: !LITE, deckOn: !LITE };

  // ---------- waves ----------
  // Four waves travelling in different directions, sharpened so their crests are narrower than
  // their troughs. The same formula moves the surface (vertex) and tilts it (fragment); finer
  // ripples only tilt it, because nobody can see them move the outline.
  const WAVES = [
    'uniform float uTime; uniform float uAmp;',
    // returns (height, slope in x, slope in z)
    'vec3 swell(vec2 p, vec2 dir, float f, float sp, float a) {',
    '  float ph = dot(p, dir) * f + uTime * sp, s = sin(ph) * 0.5 + 0.5;',
    '  return vec3(2.0 * a * (s * s - 0.375), 2.0 * a * s * f * cos(ph) * dir);',
    '}',
    'vec3 sea(vec2 p) {',
    '  return (swell(p, vec2(0.857, 0.515), 0.105, 0.95, 0.42) + swell(p, vec2(-0.573, 0.819), 0.17, 1.25, 0.3)',
    '        + swell(p, vec2(0.196, -0.981), 0.31, 1.75, 0.15) + swell(p, vec2(-0.958, -0.287), 0.56, 2.4, 0.07)) * uAmp;',
    '}'
  ].join('\n');

  Sea.WAVES = WAVES;

  // A flat sheet whose squares are small near the middle and grow towards the edge, so detail goes
  // where the camera is.
  function sheet(n, half) {
    const g = new THREE.PlaneGeometry(2, 2, n, n).rotateX(-Math.PI / 2), p = g.attributes.position;
    const bend = function (t) { return Math.sign(t) * Math.pow(Math.abs(t), 2.6) * half; };
    for (let i = 0; i < p.count; i++) p.setXYZ(i, bend(p.getX(i)), 0, bend(p.getZ(i)));
    return g;
  }

  Sea.init = function (scene) {
    const mat = Sea.mat = new THREE.ShaderMaterial({
      lights: true,   // not for lighting: this is what makes three.js hand the shader its shadow map
      uniforms: Object.assign(THREE.UniformsUtils.merge([THREE.UniformsLib.lights, {
        uAmp: { value: 1 }, uDeep: { value: new THREE.Color() }, uShallow: { value: new THREE.Color() },
        uZen: { value: new THREE.Color() }, uHor: { value: new THREE.Color() },
        uGlitter: { value: new THREE.Vector3(1, 1, 1) }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uBio: { value: new THREE.Vector3() },
        uSunLight: { value: new THREE.Color(1, 1, 1) }, uSunUp: { value: new THREE.Vector3(0, 1, 0) },
        uLava: { value: 0 }, uPier: { value: new THREE.Vector2(0, 48) }, uFlashS: { value: 0 },
        fogColor: { value: new THREE.Color() }, fogNear: { value: 60 }, fogFar: { value: 300 },
        uMirrorM: { value: new THREE.Matrix4() }, uMirror: { value: 0 }
      }]), { tMirror: { value: null }, uTime: X.U.uTime, tNoise: X.U.tNoise, uFogSun: X.U.uFogSun, uFogSunCol: X.U.uFogSunCol, uMist: X.U.uMist, uFxP: X.U.uFxP, uFxC: X.U.uFxC }),
      vertexShader: [
        '#include <common>',
        '#include <shadowmap_pars_vertex>',
        WAVES,
        'varying vec3 vWorld;',
        'void main() {',
        '  #include <beginnormal_vertex>',
        '  #include <defaultnormal_vertex>',
        '  vec3 transformed = position;',
        '  vec2 wp = (modelMatrix * vec4(position, 1.0)).xz;',
        '  float far = distance(wp, cameraPosition.xz);',
        '  transformed.y += sea(wp).x * (1.0 - smoothstep(70.0, 260.0, far));',
        '  #include <project_vertex>',
        '  #include <worldpos_vertex>',
        '  #include <shadowmap_vertex>',
        '  vWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;',
        '}'
      ].join('\n'),
      fragmentShader: [
        '#define USE_FOG',
        '#include <common>',
        '#include <packing>',
        '#include <bsdfs>',
        '#include <lights_pars_begin>',
        '#include <shadowmap_pars_fragment>',
        '#include <shadowmask_pars_fragment>',
        WAVES,
        X.NOISE,
        '#include <fog_pars_fragment>',
        'uniform vec3 uDeep; uniform vec3 uShallow; uniform vec3 uZen; uniform vec3 uHor; uniform vec3 uGlitter; uniform vec3 uSunDir; uniform vec3 uBio; uniform vec3 uSunLight; uniform vec3 uSunUp;',
        'uniform float uLava; uniform vec2 uPier; uniform float uFlashS; uniform sampler2D tMirror; uniform mat4 uMirrorM; uniform float uMirror;',
        'uniform vec4 uFxP[' + X.LIGHTS + ']; uniform vec3 uFxC[' + X.LIGHTS + '];',
        'varying vec3 vWorld;',
        // slope of a patch of noise, by looking a little to each side
        'vec2 slope(vec2 p) { float e = 0.35, h = vn(p); return vec2(vn(p + vec2(e, 0.0)) - h, vn(p + vec2(0.0, e)) - h) / e; }',

        // Molten rock: dark plates drifting apart, with the glow showing in the cracks between them.
        'vec3 lava(vec2 p, float dist) {',
        '  vec2 q = p * 0.05 + vec2(uTime * 0.012, uTime * 0.02);',
        '  float w = fbm(q * 1.3);',
        '  float n = vn(p * 0.16 + w * 4.0 + uTime * 0.03), m = vn(p * 0.37 - w * 5.0 - uTime * 0.05);',
        '  float crack = pow(1.0 - abs(2.0 * n - 1.0), 7.0) + 0.5 * pow(1.0 - abs(2.0 * m - 1.0), 9.0);',
        '  float pool = smoothstep(0.54, 0.76, fbm(q * 2.1 + 9.0));',
        '  float heat = clamp(crack * (0.45 + 0.9 * w) + pool * 0.85, 0.0, 1.35) * (0.86 + 0.14 * sin(uTime * 0.9 + w * 14.0));',
        '  heat = mix(heat, 0.34, smoothstep(90.0, 320.0, dist));',
        '  vec3 rock = vec3(0.014, 0.011, 0.024) * (0.6 + 1.2 * vn(p * 1.9));',
        '  return rock + vec3(2.5, 0.28, 0.015) * pow(heat, 1.9) + vec3(2.4, 1.25, 0.18) * pow(max(heat - 0.8, 0.0), 1.5) * 4.0;',
        '}',

        'void main() {',
        '  vec2 p = vWorld.xz;',
        '  vec3 toCam = cameraPosition - vWorld; float dist = length(toCam); vec3 v = toCam / dist;',
        '  float fine = 1.0 - smoothstep(30.0, 210.0, dist);',      // ripples fade out with distance or they turn into noise
        '  vec3 w = sea(p) * (1.0 - smoothstep(70.0, 260.0, dist) * 0.7);',
        '  vec2 rip = slope(p * 0.55 + vec2(uTime * 0.45, uTime * 0.3)) + slope(p * 0.92 - vec2(uTime * 0.35, -uTime * 0.5)) * 0.8 + slope(p * 2.3 + vec2(-uTime * 0.9, uTime * 0.6)) * 0.5 * fine;',
        '  vec3 col;',
        '  float lit = getShadowMask();',
        '  if (uLava > 0.5) {',
        '    col = lava(p, dist) * mix(0.55, 1.0, lit);',
        '  } else {',
        '    vec3 n = normalize(vec3(-w.y * 1.15 - rip.x * 0.2 * (0.35 + 0.65 * fine) * uAmp, 1.0, -w.z * 1.15 - rip.y * 0.2 * (0.35 + 0.65 * fine) * uAmp));',
        '    float nv = max(dot(n, v), 0.0), fres = 0.03 + 0.97 * pow(1.0 - nv, 4.2);',
        '    float crest = smoothstep(-0.55, 0.95, w.x / max(uAmp, 0.3));',
        '    float day = clamp(dot(uSunLight, vec3(0.33)), 0.05, 3.0);',
        '    col = mix(uDeep, uShallow, crest * 0.62 + 0.1) * (0.32 + 0.3 * day);',
        // sunlight coming through the thin top of a wave as it stands between you and the sun
        '    float back = pow(max(dot(-v.xz, normalize(uSunDir.xz)), 0.0), 3.0);',
        '    col += uShallow * uSunLight * (crest * crest * (0.1 + 0.32 * back)) * mix(0.25, 1.0, lit);',
        '    col *= mix(vec3(0.42, 0.5, 0.64), vec3(1.0), lit);',   // in shade the sea keeps its blue and loses its brightness
        // what it mirrors: the picture from below (drawMirror), nudged along the slope of the water
        '    vec4 mc = uMirrorM * vec4(vWorld.x, ' + SEA_Y.toFixed(1) + ', vWorld.z, 1.0);',
        '    vec2 muv = mc.xy / mc.w + n.xz * vec2(0.1, 0.2) * (0.3 + 0.7 * fine);',
        '    vec3 mir = texture2D(tMirror, clamp(muv, 0.003, 0.997)).rgb;',
        '    float up = abs(reflect(-v, n).y);',
        '    vec3 sky = mix(uHor, uZen, smoothstep(0.0, 0.6, up));',
        '    col = mix(col, mix(sky, min(mir, vec3(8.0)), uMirror), clamp(fres, 0.0, 1.0) * 0.92);',
        // The glints use a flatter copy of the normal, which gathers the sparkle into one path towards the sun.
        '    vec3 ns = normalize(vec3(-w.y * 0.8 - rip.x * 0.16, 1.0, -w.z * 0.8 - rip.y * 0.16));',
        '    float nh = max(dot(ns, normalize(uSunDir + v)), 0.0);',
        '    float tw = vn(p * 2.6 + uTime * 1.4) * vn(p * 3.7 - uTime * 1.1);',
        '    col += uGlitter * (pow(nh, 420.0) * smoothstep(0.16, 0.5, tw) * 1.5 + pow(nh, 60.0) * 0.035) * lit;',
        // foam: torn along the crests, and churned up around the legs of the bridge
        '    float fo = vn(p * 0.8 + rip * 0.4 + uTime * 0.12) * 0.6 + vn(p * 2.9 - uTime * 0.2) * 0.4;',
        '    float foam = smoothstep(0.62, 1.0, w.x / max(uAmp, 0.4) * 0.62 + fo * 0.62) * (0.3 + 0.7 * fine);',
        '    vec2 pz = vec2(abs(p.x) - 4.4, mod(p.y - uPier.x + uPier.y * 0.5, uPier.y) - uPier.y * 0.5);',
        '    float pier = length(max(abs(pz) - 1.15, 0.0));',
        '    foam = max(foam, (1.0 - smoothstep(0.1, 2.3, pier + fo * 1.5)) * 0.95);',
        '    vec3 foamCol = (uSunLight * mix(0.16, 0.44, lit) + uHor * 0.34);',
        '    col = mix(col, foamCol, foam * 0.72);',
        '    col += uBio * (pow(foam, 3.0) * smoothstep(0.45, 0.75, fo) * 1.6 + pow(crest, 8.0) * 0.1 * fo);',        // plankton that lights up where the water breaks
        '    for (int i = 0; i < ' + X.LIGHTS + '; i++) {',
        '      vec3 l = uFxP[i].xyz - vWorld; float d2 = dot(l, l), k = max(1.0 - d2 * uFxP[i].w * 0.3, 0.0);',
        '      col += uFxC[i] * k * k * (0.05 + 0.5 * pow(max(dot(n, normalize(normalize(l) + v)), 0.0), 40.0));',
        '    }',
        '    col += vec3(0.5, 0.6, 0.75) * uFlashS * (0.12 + 0.7 * fres);',
        '  }',
        '  vec4 hz = bbHaze(vWorld);',
        '  col = mix(col, hz.rgb, hz.a);',
        '  gl_FragColor = vec4(col, 1.0);',
        '  ' + X.OUT,
        '}'
      ].join('\n')
    });
    const m = Sea.mesh = new THREE.Mesh(sheet(LITE ? 72 : 150, 900), mat);
    m.frustumCulled = false;
    m.receiveShadow = true;
    m.position.y = SEA_Y;
    scene.add(m);
    if (!LITE) {
      const rt = function () {
        return new THREE.WebGLRenderTarget(4, 4, {
          type: BB.Post.supported ? THREE.HalfFloatType : THREE.UnsignedByteType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter
        });
      };
      Sea.rt = rt(); Sea.deckRT = rt();
      mat.uniforms.tMirror.value = Sea.rt.texture;
    }
    return m;
  };

  Sea.apply = function (th, fogColor, sunLight) {
    const u = Sea.mat.uniforms;
    u.uAmp.value = th.wave;
    u.uDeep.value.set(th.deep); u.uShallow.value.set(th.shallow);
    u.uZen.value.set(th.mid); u.uHor.value.set(th.hor);
    u.uGlitter.value.fromArray(th.glitter); u.uBio.value.fromArray(th.bio);
    u.uSunDir.value.copy(BB.Sky.sunDir); u.uSunLight.value.copy(sunLight);
    u.uLava.value = th.lava;
    u.fogColor.value.copy(fogColor); u.fogNear.value = th.fog[0]; u.fogFar.value = th.fog[1];
  };

  // How high the water stands at a point, for things that float (same waves as the shader).
  const T = [[0.857, 0.515, 0.105, 0.95, 0.42], [-0.573, 0.819, 0.17, 1.25, 0.3], [0.196, -0.981, 0.31, 1.75, 0.15]];
  Sea.height = function (x, z) {
    let h = 0;
    for (let i = 0; i < 3; i++) { const w = T[i], s = Math.sin((x * w[0] + z * w[1]) * w[2] + X.U.uTime.value * w[3]) * 0.5 + 0.5; h += 2 * w[4] * (s * s - 0.375); }
    return SEA_Y + h * Sea.mat.uniforms.uAmp.value;
  };

  // ---------- mirrors ----------

  const cam2 = new THREE.PerspectiveCamera(), plane = new THREE.Plane(), clip = new THREE.Vector4(), cq = new THREE.Vector4();
  const aim = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);

  // Draws the scene as its own reflection in the horizontal plane y = h would see it: from a camera
  // that is the real one mirrored below that plane. The view is cut off at the plane by slanting
  // the camera's near plane to lie along it (Lengyel's oblique frustum), or things below it would
  // show up in the reflection. `out` receives the matrix that says where a point of the plane
  // lands in the picture.
  Sea.mirror = function (renderer, scene, cam, h, rt, out, hide) {
    cam.getWorldDirection(aim);
    cam2.position.set(cam.position.x, 2 * h - cam.position.y, cam.position.z);
    cam2.up.set(0, 1, 0).applyQuaternion(cam.quaternion);
    cam2.up.y = -cam2.up.y;
    cam2.lookAt(cam.position.x + aim.x, 2 * h - (cam.position.y + aim.y), cam.position.z + aim.z);
    cam2.updateMatrixWorld();
    cam2.near = cam.near; cam2.far = cam.far;
    cam2.projectionMatrix.copy(cam.projectionMatrix);
    // Looked at from below the picture comes out flipped left to right, so it is flipped back here.
    out.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(cam2.projectionMatrix).multiply(cam2.matrixWorldInverse);
    plane.set(up, -(h - 0.05)).applyMatrix4(cam2.matrixWorldInverse);
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const e = cam2.projectionMatrix.elements;
    cq.set((Math.sign(clip.x) + e[8]) / e[0], (Math.sign(clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    clip.multiplyScalar(2 / clip.dot(cq));
    e[2] = clip.x; e[6] = clip.y; e[10] = clip.z + 1; e[14] = clip.w;
    const was = hide.map(function (o) { const k = o.visible; o.visible = false; return k; });
    renderer.setRenderTarget(rt);
    X.mirrored = true;                       // crowds are drawn roughly in here
    renderer.render(scene, cam2);
    X.mirrored = false;
    renderer.setRenderTarget(null);
    hide.forEach(function (o, i) { o.visible = was[i]; });
  };
})(window.BB);
