// Test-only: listens to the soundtrack without a loudspeaker. Every render uses its own private copy
// of js/audio.js and an OfflineAudioContext, so nothing is ever audible. Loudness is measured the way
// broadcasters do it (K-weighted), so the numbers can be compared with each other.
(function () {
  let src = null;
  const RATE = 44100;
  async function copy() {
    if (!src) src = await (await fetch('/js/audio.js?' + Date.now())).text();
    const w = { BB: { clamp: BB.clamp } };
    new Function('window', src)(w);
    return w.BB.Audio;
  }
  const db = function (x) { return +(20 * Math.log10(Math.max(1e-6, x))).toFixed(1); };

  async function weigh(b) {
    const c = new OfflineAudioContext(1, b.length, RATE), s = c.createBufferSource(), h = c.createBiquadFilter(), p = c.createBiquadFilter();
    s.buffer = b; h.type = 'highshelf'; h.frequency.value = 1500; h.gain.value = 4; p.type = 'highpass'; p.frequency.value = 38; p.Q.value = 0.5;
    s.connect(h); h.connect(p); p.connect(c.destination); s.start();
    return (await c.startRendering()).getChannelData(0);
  }
  // loudness of the whole thing, of its loudest 0.4 seconds, and the true peak of the mix
  async function measure(b) {
    const d = await weigh(b), n = RATE * 0.4 | 0;
    let sum = 0, best = 0, peak = 0, run = 0;
    for (let i = 0; i < d.length; i++) { const e = d[i] * d[i]; sum += e; run += e; if (i >= n) run -= d[i - n] * d[i - n]; best = Math.max(best, run); }
    for (let c = 0; c < b.numberOfChannels; c++) { const x = b.getChannelData(c); for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i])); }
    return { loud: db(Math.sqrt(sum / d.length)), max: db(Math.sqrt(best / n)), peak: db(peak) };
  }
  window.__spectrum = function (b, w, h, title) {
    const cv = document.createElement('canvas'), x = cv.getContext('2d'), N = 2048, d = b.getChannelData(0), img = x.createImageData(w, h);
    cv.width = w; cv.height = h;
    const cos = new Float32Array(N), sin = new Float32Array(N), win = new Float32Array(N);
    for (let i = 0; i < N; i++) { cos[i] = Math.cos(6.28318 * i / N); sin[i] = Math.sin(6.28318 * i / N); win[i] = 0.5 - 0.5 * Math.cos(6.28318 * i / N); }
    const rev = new Uint16Array(N); for (let i = 0; i < N; i++) { let r = 0; for (let k = 0; k < 11; k++) r |= ((i >> k) & 1) << (10 - k); rev[i] = r; }
    for (let px = 0; px < w; px++) {
      const at = Math.floor(px / w * (d.length - N)), re = new Float32Array(N), im = new Float32Array(N);
      for (let i = 0; i < N; i++) re[rev[i]] = d[at + i] * win[i];
      for (let s = 2; s <= N; s *= 2) for (let i = 0; i < N; i += s) for (let k = 0; k < s / 2; k++) { const q = k * N / s, a = i + k, c = a + s / 2, tr = re[c] * cos[q] + im[c] * sin[q], ti = im[c] * cos[q] - re[c] * sin[q]; re[c] = re[a] - tr; im[c] = im[a] - ti; re[a] += tr; im[a] += ti; }
      for (let py = 0; py < h; py++) {
        const f = 40 * Math.pow(16000 / 40, 1 - py / h), k = Math.min(N / 2 - 1, f * N / RATE), i = k | 0, m = Math.hypot(re[i], im[i]), v = Math.max(0, Math.min(1, (20 * Math.log10(m / 200 + 1e-7) + 62) / 62)), o = (py * w + px) * 4;
        img.data[o] = 255 * Math.min(1, v * 1.7); img.data[o + 1] = 255 * Math.max(0, v * 1.8 - 0.7); img.data[o + 2] = 90 * v + 255 * Math.max(0, v * 3 - 2); img.data[o + 3] = 255;
      }
    }
    x.putImageData(img, 0, 0);
    x.fillStyle = '#fff'; x.font = '12px system-ui'; x.fillText(title, 5, 14);
    return cv;
  };
  // How the energy is spread from low to high, in dB against the whole. A well balanced mix is around
  // -11 -4 -6 -9 -12 -16 -20 for these seven bands; laptop speakers only play the last five.
  window.__bands = function (b) {
    const N = 4096, d = b.getChannelData(0), edge = [60, 150, 400, 1000, 2500, 6000, 20000], sum = [0, 0, 0, 0, 0, 0, 0], re = new Float32Array(N), im = new Float32Array(N);
    const rev = new Uint16Array(N); for (let i = 0; i < N; i++) { let r = 0; for (let k = 0; k < 12; k++) r |= ((i >> k) & 1) << (11 - k); rev[i] = r; }
    for (let at = 0; at + N < d.length; at += N * 2) {
      for (let i = 0; i < N; i++) { re[rev[i]] = d[at + i] * (0.5 - 0.5 * Math.cos(6.28318 * i / N)); im[rev[i]] = 0; }
      for (let s = 2; s <= N; s *= 2) for (let k = 0; k < s / 2; k++) { const c = Math.cos(6.28318 * k / s), q = Math.sin(6.28318 * k / s); for (let i = k; i < N; i += s) { const e = i + s / 2, tr = re[e] * c + im[e] * q, ti = im[e] * c - re[e] * q; re[e] = re[i] - tr; im[e] = im[i] - ti; re[i] += tr; im[i] += ti; } }
      for (let k = 2; k < N / 2; k++) { const f = k * RATE / N; let n = 0; while (n < 6 && f > edge[n]) n++; sum[n] += re[k] * re[k] + im[k] * im[k]; }
    }
    const all = sum.reduce(function (x, y) { return x + y; });
    return sum.map(function (v) { return Math.round(10 * Math.log10(v / all + 1e-9)); }).join(' ');
  };
  const G = function (tier, o) { return Object.assign({ run: { tier: tier, spOn: 0 }, enemies: [], squad: { d: 0, x: 0, count: 10 }, level: { length: 400, gates: [], level: 1 }, boss: { active: false, weakT: 0 }, state: 'playing', timeScale: 1, cut: 0 }, o); };
  // a stretch of music
  window.__music = async function (mood, theme, heat, seconds, o) {
    const A = await copy(), c = new OfflineAudioContext(2, seconds * RATE, RATE);
    A.setMood('quiet', theme); A.init(c); A.setMood(mood, theme); A.follow(G(heat, o), 0);
    const t0 = performance.now(); A.pump(seconds - 0.1); const built = Math.round(performance.now() - t0);
    const b = await c.startRendering();
    return { b: b, m: Object.assign(await measure(b), { bands: window.__bands(b), built: built, render: Math.round(performance.now() - t0) }) };
  };
  // one effect on its own: name or function(A)
  window.__effect = async function (what, seconds, args, theme) {
    const A = await copy(), c = new OfflineAudioContext(2, (seconds || 2.5) * RATE, RATE);
    A.setMood('quiet', theme || 0); A.setMusic(false); A.init(c);
    const go = c.suspend(0.1).then(function () { if (typeof what === 'function') what(A); else A[what].apply(A, args || []); c.resume(); });
    const b = await c.startRendering(); await go;
    return { b: b, m: await measure(b) };
  };

  // Where each effect should sit (loudest 0.4 s, in LUFS). __levels() renders them all and works out the
  // factors for LEVEL in js/audio.js; run it again after changing a sound.
  const WANT = {
    click: -31, clap: -23, buy: -25, mission: -18, shoot: -42, hit: -47, clank: -33, kill: -27, combo: -17, jackpot: -17, plus: -24, gateGood: -19, gateBad: -19, tick: -35, doors: -23, crate: -19,
    powerup: -20, perk: -16, legendary: -11, coin: -31, goldRunner: -20, trail: -23, drone: -24, zap: -27, rocket: -28, sunLance: -21, saw: -37, cannon: -18, flame: -30, shield: -21, shieldHit: -28,
    shieldBreak: -19, freeze: -19, pop: -17, boom: -13, nuke: -7.5, firework: -22, jets: -16, charged: -17, special: -9, hurt: -20, lastStand: -15, revive: -13, dodge: -21, spit: -28, splat: -24, splash: -19,
    roar: -10, braam: -10.5, stomp: -14, punch: -10, warn: -24, charge: -18, beam: -11, fireball: -21, waterfall: -14, rumble: -15, erupt: -12, thunder: -12, star: -16, win: -13, lose: -13.5
  };
  const ARGS = { shoot: [40], kill: [10], combo: [2], tick: [0.5], perk: [1], charge: [1.2], special: ['sarge'], thunder: [true], roar: [0], erupt: [0], star: [1] };
  window.__levels = async function (names) {
    const out = {}, list = names || Object.keys(WANT);
    for (const n of list) {
      const r = await window.__effect(n, n === 'win' ? 7 : 3.4, ARGS[n]);
      out[n] = [r.m.max, WANT[n], +Math.pow(10, (WANT[n] - r.m.max) / 20).toFixed(3)];
    }
    return out;
  };
  window.__want = WANT;

  // The real thing, live, in the running game, but on an audio device that does not exist: Chrome lets a
  // context play into nothing (sinkId none). A meter notes the loudest moments. Needs one real click first.
  window.__sound = function () {
    if (window.__ac) return window.__ac.state;
    const Real = window.AudioContext, conn = AudioNode.prototype.connect, make = BaseAudioContext.prototype.createGain;
    const m = window.__meter = { peak: 0, log: [], gains: 0 };
    window.AudioContext = function () { return (window.__ac = new Real({ sinkId: { type: 'none' } })); };
    AudioNode.prototype.connect = function (to) {
      if (window.__ac && to === window.__ac.destination) { m.tap = window.__ac.createAnalyser(); m.tap.fftSize = 2048; conn.call(this, m.tap); }
      return conn.apply(this, arguments);
    };
    BaseAudioContext.prototype.createGain = function () { m.gains++; return make.call(this); };
    BB.Audio.setSfx(true); BB.Audio.setMusic(true);
    BB.Audio.wake();
    window.AudioContext = Real; AudioNode.prototype.connect = conn;
    if (!window.__ac.sinkId || window.__ac.sinkId.type !== 'none') { window.__ac.close(); throw new Error('no silent device here'); }
    const d = new Float32Array(2048);
    setInterval(function () { m.tap.getFloatTimeDomainData(d); let p = 0; for (let i = 0; i < d.length; i++) p = Math.max(p, Math.abs(d[i])); m.peak = Math.max(m.peak, p); m.top = Math.max(m.top || 0, p); let e = 0; for (let i = 0; i < d.length; i++) e += d[i] * d[i]; m.sum = (m.sum || 0) + e / d.length; m.n = (m.n || 0) + 1; }, 40);
    // one line every two seconds: game state, distance, combo tier, average level and highest peak, voices started
    setInterval(function () { const G = BB.Game; m.log.push([G.state, Math.round(G.squad.d), 'c' + G.run.tier, G.boss.active ? 'BOSS' + (G.boss.enraged ? '!' : '') : '', db(Math.sqrt(m.sum / m.n)), db(m.top), m.gains].join(' ')); m.sum = m.n = m.top = m.gains = 0; }, 2000);
    return window.__ac.state;
  };
})();
