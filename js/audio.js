// Everything you hear is made here out of numbers: there are no sound files to ship or load.
//   Short sounds are drawn once, sample by sample, into a bank and replayed at different pitches.
//   Long ones, and the music, are built from oscillators at the moment they are needed.
//   The music is written below as steps and scale notes, one tune per region. It follows the fight:
//   more drums, then the melody, then brass come in as the combo climbs, and the kills play along.
(function (BB) {
  'use strict';

  const clamp = BB.clamp, rnd = function (a, b) { return a + Math.random() * (b - a); };
  const hz = function (m) { return 440 * Math.pow(2, (m - 69) / 12); };         // 69 = the A orchestras tune to
  const now = function () { return ctx.currentTime; };
  const last = {}, bank = {};
  const RATE = 48000;          // of everything in the bank, whatever the loudspeakers run at
  let ctx = null, out, room, sfx, music, mix, duck, veil, echo, delay, jingle, air;
  let sfxOn = true, musicOn = true, trim = 1;          // trim: see LEVEL at the end

  // ---------- the mixing desk ----------

  const MUSIC = 0.62;          // how loud the band sits under the action

  // Filters that glide are worked out afresh 344 times a second instead of 44100 times. Nobody can hear
  // the difference, and it takes most of the load off a phone.
  function sieve(type, f, q) {
    const n = ctx.createBiquadFilter();
    n.type = type; n.frequency.value = f; n.Q.value = q;
    if (n.frequency.automationRate) n.frequency.automationRate = 'k-rate';
    return n;
  }
  function gain(v, to) { const g = ctx.createGain(); g.gain.value = v; if (to) g.connect(to); return g; }

  // Browsers only allow sound after the first click, tap or key, so that is when this is called.
  // (given: a context that renders to memory instead of the speakers; .dev/listen.js measures levels with it.)
  function init(given) {
    if (ctx) { if (ctx.state === 'suspended' && !document.hidden) ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!given && !AC) return;
    ctx = given || new AC();
    const lim = ctx.createDynamicsCompressor();         // twenty explosions at once stay one loud noise
    lim.threshold.value = -9; lim.knee.value = 8; lim.ratio.value = 12; lim.attack.value = 0.003; lim.release.value = 0.2;
    lim.connect(ctx.destination);
    out = gain(0.7, lim);
    const hall = ctx.createConvolver();
    hall.buffer = hallOf(2.4);
    hall.connect(out);
    room = gain(1, hall);
    sfx = gain(sfxOn ? 1 : 0, out);
    jingle = gain(1, sfx);
    // music: everyone plays into mix; duck steps back for big moments; veil puts it under water
    music = gain(musicOn ? MUSIC : 0, out);
    veil = sieve('lowpass', 19000, 0.5);
    // big drums ring into each other down there; without this the tune is heard through a wall
    const lows = sieve('lowshelf', 170, 0.7), highs = sieve('highshelf', 2400, 0.7);
    lows.gain.value = -5.5; highs.gain.value = 5;
    veil.connect(lows); lows.connect(highs); highs.connect(music); highs.connect(gain(0.14, room));
    duck = gain(1, veil);
    mix = gain(1, duck);
    delay = ctx.createDelay(1.5); delay.delayTime.value = 0.36;
    const dull = sieve('lowpass', 2400, 0.7);
    echo = gain(1, delay); delay.connect(dull); dull.connect(gain(0.36, delay)); dull.connect(mix);
    air = weather();
    if (given) return;
    const m = mood; mood = ''; setMood(m);
    setInterval(function () { if (ctx.state === 'running') pump(now() + 0.24); }, 60);
    document.addEventListener('visibilitychange', function () { if (document.hidden) ctx.suspend(); else ctx.resume(); });
  }

  // The hall everything rings in: noise dying away, duller as it goes, and different in each ear.
  function hallOf(seconds) {
    const rate = ctx.sampleRate, n = seconds * rate | 0, b = ctx.createBuffer(2, n, rate);      // a hall must match the device
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      let y = 0;
      for (let i = rate * 0.012 | 0; i < n; i++) { const u = i / n; y += (Math.random() * 2 - 1 - y) * (0.7 - 0.6 * u); d[i] = y * Math.pow(1 - u, 2.8); }
    }
    return b;
  }

  // Rate limit, so that hundreds of hits a second do not turn into a wall of noise.
  function ok(name, ms) {
    if (!ctx || !sfxOn) return false;
    const t = now() * 1000;
    if (t - (last[name] === undefined ? -1e9 : last[name]) < ms) return false;
    last[name] = t;
    return true;
  }

  // Big moments push the music down for a while, which makes them feel bigger than they are.
  function dip(to, hold, back) {
    const p = duck.gain, t = now();
    p.cancelScheduledValues(t);
    p.setTargetAtTime(to, t, 0.02);
    p.setTargetAtTime(1, t + hold, back || 0.3);
  }

  // ---------- building blocks ----------

  // The end of every voice: how loud, and if asked for a dull filter, a place between the ears, a share of the hall.
  function wire(node, v, o) {
    const g = gain(v * trim);
    if (o.cut) { const f = sieve('lowpass', o.cut, 0.7); node.connect(f); f.connect(g); } else node.connect(g);
    let end = g;
    if (o.pan && ctx.createStereoPanner) { end = ctx.createStereoPanner(); end.pan.value = o.pan; g.connect(end); }
    end.connect(o.to || sfx);
    if (o.room) end.connect(gain(o.room, room));
    return g;
  }
  function swell(p, t, a, d, v, hold) {
    p.setValueAtTime(0.0001, t);
    p.exponentialRampToValueAtTime(v, t + Math.min(a, d * 0.6));
    if (hold) p.setValueAtTime(v, t + Math.max(Math.min(a, d * 0.6), d * hold));
    p.exponentialRampToValueAtTime(0.0001, t + d);
  }
  // Something from the bank: v = volume, r = speed (and with it the pitch), o = { at, wait, pan, room, cut, to }.
  function play(name, v, r, o) {
    o = o || {};
    const s = ctx.createBufferSource();
    s.buffer = buf(name);
    s.playbackRate.value = r || 1;
    wire(s, v, o);
    s.start((o.at || now()) + (o.wait || 0));
  }
  // One oscillator gliding from f0 to f1 in d seconds.
  function osc(type, f0, f1, d, v, o) {
    o = o || {};
    const t = (o.at || now()) + (o.wait || 0), n = ctx.createOscillator();
    n.type = type;
    n.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) n.frequency.exponentialRampToValueAtTime(f1, t + d);
    swell(wire(n, 0, o).gain, t, o.a || 0.006, d, v * trim, o.hold);
    n.start(t); n.stop(t + d + 0.05);
  }
  // A rush of air: noise through a filter that slides from f0 to f1. The narrower and lower the filter
  // the less gets through, so that is made up for and v means the same as it does for the others.
  function gust(f0, f1, q, d, v, o) {
    o = o || {};
    v *= trim * (o.type === 'lowpass' ? 0.5 * Math.sqrt(22000 / Math.sqrt(f0 * f1)) : 0.52 * Math.sqrt(14000 * q / Math.sqrt(f0 * f1)));
    const t = (o.at || now()) + (o.wait || 0), s = ctx.createBufferSource(), f = sieve(o.type || 'bandpass', f0, q);
    s.buffer = buf('white'); s.loop = true;
    f.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(f1, t + d);
    s.connect(f);
    swell(wire(f, 0, o).gain, t, o.a || 0.01, d, v, o.hold);
    s.start(t, Math.random()); s.stop(t + d + 0.05);
  }

  // ---------- the bank ----------

  // f(t, i) gives the wave. It is levelled afterwards, so every sound in the bank peaks at the same
  // height and the volumes further down mean what they say. drive squashes it, for weight.
  // When slowly is on, what comes back is not the sound but a function that draws on until a given
  // moment, and hands over the sound once it is finished.
  function draw(seconds, drive, f) {
    const n = Math.ceil(seconds * RATE), tail = Math.min(n, RATE * 0.02 | 0);
    const b = ctx ? ctx.createBuffer(1, n, RATE) : new AudioBuffer({ length: n, numberOfChannels: 1, sampleRate: RATE }), d = b.getChannelData(0);
    let i = 0, top = 1e-6;
    const go = function (until) {
      while (i < n) {
        for (const to = Math.min(n, i + 400); i < to; i++) { let v = f(i / RATE, i); if (drive) v = Math.tanh(v * drive); d[i] = v; top = Math.max(top, Math.abs(v)); }
        if (i < n && performance.now() > until) return null;
      }
      for (let k = 0; k < n; k++) d[k] *= Math.min(1, (n - k) / tail) / top;
      return b;
    };
    return slowly ? go : go(Infinity);
  }
  let slowly = false, half = null;            // half = { name, go }: a sound that is only partly drawn
  function make(name) { const q = name.split(':'); return MAKE[q[0]](q[1] === undefined ? undefined : +q[1]); }
  function buf(name) {
    if (half && half.name === name) { bank[name] = half.go(Infinity); half = null; }
    return bank[name] || (bank[name] = make(name));
  }
  // The bank is drawn a little at a time from the moment the title screen is up, so that neither the first
  // click nor the first explosion has to wait for it. ms = how long this frame may take; says if it was used.
  function work(ms) {
    if (!todo.length && !half) return false;
    if (!ctx && !window.AudioBuffer) return false;
    const until = performance.now() + ms;
    while (half || todo.length) {
      if (!half) {
        const name = todo.shift();
        if (bank[name]) continue;
        slowly = true;
        try { half = { name: name, go: make(name) }; } finally { slowly = false; }
      }
      const b = half.go(until);
      if (!b) return true;
      bank[half.name] = b; half = null;
      if (performance.now() > until) return true;
    }
    return true;
  }
  // What is heard first comes first.
  const todo = ['white', 'wood', 'shot', 'tick', 'pop:0', 'pop:1', 'pop:2', 'kick', 'taiko', 'coin', 'shake', 'hat', 'clap', 'snare', 'shime', 'ohat', 'boom:1', 'boom:0',
    'crash', 'clank', 'chink', 'zap', 'splash', 'glass', 'gong', 'roar:6', 'boom:2', 'nuke'];
  const white = function () { return Math.random() * 2 - 1; };
  const fade = function (t, k) { return Math.exp(-t * k); };
  function tone() { let p = 0; return function (f) { p += 6.28318 * f / RATE; return Math.sin(p); }; }
  function low() { let y = 0, z = 0; return function (x, f) { const k = 1 - Math.exp(-6.28318 * f / RATE); y += (x - y) * k; z += (y - z) * k; return z; }; }
  function band(q) { let l = 0, b = 0; return function (x, f) { const k = 2 * Math.sin(Math.PI * Math.min(0.16, f / RATE)); l += k * b; b += k * (x - l - b / q); return b; }; }
  function high() { let p = 0; return function (x) { const y = x - p; p = x; return y; }; }
  function metal(list) { return function (t) { let v = 0; for (let i = 0; i < list.length; i++) v += Math.sin(6.28318 * list[i] * t) > 0 ? 1 : -1; return v / list.length; }; }

  const MAKE = {
    white: function () { return draw(2, 0, white); },
    kick: function () { const a = tone(); return draw(0.42, 1.5, function (t) { return a(46 + 130 * fade(t, 36)) * fade(t, 8) + white() * 0.3 * fade(t, 500); }); },
    // the big barrel drum: a deep skin, two of its overtones, and the slap of the stick
    taiko: function () {
      const a = tone(), b = tone(), c = tone(), l = low();
      return draw(1.4, 1.7, function (t) { const f = 60 + 40 * fade(t, 24); return a(f) * fade(t, 3.8) + 0.35 * b(f * 1.59) * fade(t, 8) + 0.2 * c(f * 2.3) * fade(t, 13) + l(white(), 900) * 2.2 * fade(t, 48); });
    },
    // the small tight one
    shime: function () { const a = tone(), b = tone(), h = high(); return draw(0.25, 1.2, function (t) { const f = 330 + 140 * fade(t, 70); return a(f) * fade(t, 24) + 0.5 * b(f * 1.73) * fade(t, 34) + h(white()) * 0.5 * fade(t, 55); }); },
    // two blocks of wood clapped together: how a kabuki play starts
    wood: function () { const a = tone(), b = tone(), c = tone(); return draw(0.2, 0.8, function (t) { return a(1180) * fade(t, 40) + 0.6 * b(1890) * fade(t, 56) + 0.3 * c(2730) * fade(t, 90) + white() * 0.5 * fade(t, 700); }); },
    snare: function () { const a = tone(), l = band(0.9); return draw(0.26, 1.2, function (t) { return a(185 + 60 * fade(t, 60)) * 0.7 * fade(t, 22) + l(white(), 2600) * 1.1 * fade(t, 17); }); },
    clap: function () { const l = band(1.4); return draw(0.24, 1, function (t) { const k = (t < 0.011 ? fade(t, 160) : t < 0.023 ? fade(t - 0.011, 160) : fade(t - 0.023, 24)); return l(white(), 1500) * k; }); },
    hat: function () { const h = high(), m = metal([4100, 5320, 6130, 7710, 8900]); return draw(0.07, 0, function (t) { return (h(white()) + m(t) * 0.4) * fade(t, 75); }); },
    ohat: function () { const h = high(), m = metal([4100, 5320, 6130, 7710, 8900]); return draw(0.34, 0, function (t) { return (h(white()) + m(t) * 0.4) * fade(t, 13); }); },
    shake: function () { const h = high(); return draw(0.09, 0, function (t) { return h(white()) * Math.min(1, t / 0.02) * fade(t, 45); }); },
    crash: function () { const h = high(), m = metal([2050, 3070, 3650, 4200, 5400, 7900]); return draw(2.4, 0, function (t) { return h(white()) * (fade(t, 2.2) + fade(t, 12)) + m(t) * 0.35 * fade(t, 3); }); },
    gong: function () {
      const w = [98, 145.3, 189.4, 249.5, 257.8, 382, 411.6, 655], p = w.map(tone);
      return draw(4, 0.9, function (t) { let v = 0; for (let i = 0; i < w.length; i++) v += p[i](w[i] * (1 + 0.02 * fade(t, 5))) * (i ? (1 - fade(t, 9 - i)) : 1) * fade(t, 0.8 + i * 0.28) / (1 + i * 0.35); return v; });
    },
    chink: function () { const w = [2210, 3310, 4820, 6130], p = w.map(tone); return draw(0.45, 0, function (t) { let v = 0; for (let i = 0; i < 4; i++) v += p[i](w[i]) * fade(t, 13 + i * 5) / (1 + i * 0.5); return v; }); },
    clank: function () { const w = [523, 791, 1236, 1622, 2407], p = w.map(tone); return draw(0.5, 1, function (t) { let v = white() * 0.5 * fade(t, 300); for (let i = 0; i < 5; i++) v += p[i](w[i]) * fade(t, 12 + i * 7) / (1 + i * 0.4); return v; }); },

    shot: function () { const a = tone(), l = low(); return draw(0.09, 0.8, function (t) { return a(210 + 760 * fade(t, 60)) * 0.8 * fade(t, 46) + l(white(), 2600) * 1.6 * fade(t, 85); }); },
    tick: function () { const b = band(2); return draw(0.035, 0, function (t) { return b(white(), 2700) * fade(t, 170); }); },
    // a monster coming apart: a wet pop, in three sizes
    pop: function (n) { const a = tone(), l = low(), k = 1 - n * 0.16; return draw(0.2, 1.3, function (t) { return a(k * (92 + 470 * fade(t, 27))) * fade(t, 20) + l(white(), 1500) * 1.7 * fade(t, 58) * (0.6 + 0.4 * Math.sin(t * 620)); }); },
    boom: function (n) {
      const l = low(), a = tone(), c = low();
      return draw(1.9, 2.3, function (t) { return l(white(), 90 + (2700 - n * 900) * fade(t, 5.5)) * 2.6 * fade(t, 2.7) + a(33 + 72 * fade(t, 9)) * 1.1 * fade(t, 3) + (Math.random() < 0.0022 * fade(t, 2) ? white() * 3 : 0) * 0.6 + c(white(), 5200) * 0.8 * fade(t, 90); });
    },
    nuke: function () { const l = low(), a = tone(); return draw(4.2, 2.6, function (t) { return l(white(), 58 + 2100 * fade(t, 1.8)) * 2.6 * fade(t, 1.1) + a(27 + 62 * fade(t, 3.2)) * 1.2 * fade(t, 0.95); }); },
    glass: function () {
      const p = [];
      for (let i = 0; i < 16; i++) p.push({ t: i < 5 ? 0 : rnd(0, 0.22), f: rnd(2100, 7400), k: rnd(16, 38), s: tone() });
      const h = high();
      return draw(0.8, 0, function (t) { let v = h(white()) * 1.2 * fade(t, 40); p.forEach(function (q) { if (t > q.t) v += q.s(q.f) * fade(t - q.t, q.k) * 0.5; }); return v; });
    },
    zap: function () { let p = 0, f = 400; const h = high(); return draw(0.36, 1.6, function (t, i) { if (i % 260 === 0) f = Math.random() < 0.3 ? rnd(1400, 3600) : rnd(90, 700); p += f / RATE; return ((p % 1) * 2 - 1) * fade(t, 9) + h(white()) * fade(t, 16); }); },
    coin: function () { const a = tone(), b = tone(); return draw(0.4, 0, function (t) { const f = t < 0.055 ? 1568 : 2093; return a(f) * fade(t, 10) + 0.3 * b(f * 3) * fade(t, 17); }); },
    splash: function () { const b = band(0.8), l = low(); return draw(1.1, 0.8, function (t) { return b(white(), 500 + 1900 * fade(t, 4)) * Math.min(1, t / 0.03) * fade(t, 4.4) + l(white(), 260) * 1.6 * fade(t, 6); }); },

    // A plucked string, after Karplus and Strong: a burst of noise runs round a loop one wave long
    // and loses a little of its edge on every lap.
    koto: function (m) {
      const f = hz(m), D = RATE / f - 0.5, N = D | 0, k = D - N, n = 1.7 * RATE | 0, y = new Float32Array(n), hold = Math.pow(0.001, 1 / (f * 2.4)), pick = N * 0.13 | 0;
      for (let i = 0; i <= N; i++) y[i] = white();
      for (let i = N; i >= pick; i--) y[i] -= y[i - pick] * 0.9;
      for (let i = N + 2; i < n; i++) y[i] += hold * 0.5 * (y[i - N] * (1 - k) + y[i - N - 1] + y[i - N - 2] * k);
      const l = low();
      return draw(1.7, 0, function (t, i) { return l(y[i] || 0, 5200) * Math.min(1, t / 0.002); });
    },
    bell: function (m) { const f = hz(m), a = tone(), b = tone(), c = tone(), d = tone(); return draw(1.8, 0, function (t) { return a(f) * fade(t, 3) + 0.4 * d(f * 1.003) * fade(t, 2.6) + 0.4 * b(f * 2.756) * fade(t, 6) + 0.16 * c(f * 5.404) * fade(t, 13); }); },
    marimba: function (m) { const f = hz(m), a = tone(), b = tone(), c = tone(); return draw(0.55, 0, function (t) { return a(f) * fade(t, 9) + 0.32 * b(f * 3.93) * fade(t, 27) + 0.1 * c(f * 9.2) * fade(t, 60); }); },

    // A throat: two voices, a growl that chops them up, some breath, and two hollows that ring and move.
    roar: function (n) {
      const o = ROARS[n], b1 = band(4), b2 = band(5), l = low();
      let p = 0, q = 0, g = 0, j = 0;
      return draw(o.d, 2.1, function (t) {
        const u = t / o.d;
        j += (white() - j) * 0.002;                                   // never quite steady
        const f = along(o.f, u) * (1 + j * 1.5);
        p = (p + f / RATE) % 1; q = (q + f * o.two / RATE) % 1; g += o.g[0] * (1 + j * 5) / RATE;
        const x = (2 * p - 1 + 0.6 * (2 * q - 1)) * (1 - o.g[1] * (0.5 + 0.5 * Math.sin(6.28318 * g))) + white() * o.n * (0.5 + u);
        return (b1(x, along(o.m[0], u)) * 1.3 + b2(x, along(o.m[1], u)) * 0.7 + l(x, 240) * 1.1) * Math.min(1, t / 0.07) * Math.pow(1 - u, 0.8);
      });
    }
  };
  function along(a, u) { const p = u * (a.length - 1), i = Math.min(a.length - 2, p | 0), k = p - i; return a[i] + (a[i + 1] - a[i]) * k * k * (3 - 2 * k); }
  // d: seconds, f: pitch along the way, m: where the throat rings, g: [growls a second, how deep], n: breath, two: the second voice
  const ROARS = [
    { d: 2.3, f: [92, 150, 118, 62], m: [[420, 980, 460], [1250, 2300, 1300]], g: [31, 0.55], n: 0.5, two: 1.498 },       // Brinejaw: a harbour siren with teeth
    { d: 2.6, f: [44, 74, 58, 36], m: [[230, 560, 240], [760, 1150, 640]], g: [17, 0.8], n: 0.35, two: 0.5 },             // Duskmaw: all mouth
    { d: 2.2, f: [150, 330, 290, 120], m: [[700, 1350, 800], [1900, 2900, 1700]], g: [24, 0.3], n: 0.4, two: 1.26 },      // Rimefang: a mammoth's trumpet
    { d: 2.8, f: [210, 96, 240, 70], m: [[520, 1500, 380], [1700, 900, 2100]], g: [7, 0.5], n: 0.55, two: 1.067 },        // Umbrax: two voices that do not agree
    { d: 2.3, f: [70, 128, 96, 50], m: [[380, 1100, 420], [1600, 2400, 1200]], g: [50, 0.75], n: 0.45, two: 2.01 },       // Volthide: a transformer
    { d: 3, f: [58, 108, 84, 40], m: [[300, 820, 330], [980, 1900, 800]], g: [22, 0.65], n: 0.8, two: 1.335 },            // Cinderking: a furnace with the door open
    { d: 0.95, f: [300, 640, 520, 250], m: [[900, 1700, 950], [2600, 3300, 2400]], g: [38, 0.25], n: 0.25, two: 1.5 }     // Riku, doing their best
  ];

  // ---------- instruments ----------

  // Several oscillators playing one note. parts: [shape, pitch, loudness]. cut: the filter opens from
  // the first to the second and settles on the third (in multiples of the note), which is what makes
  // brass sound blown. floor: how far it opens at least, in Hz; without it the lowest notes only mumble.
  // wob: vibrato in hundredths of a semitone, once the note has been held a little.
  function note(t, m, d, v, parts, o) {
    const f = hz(m), g = gain(0);
    let into = g, w = null;
    if (o.cut) {
      const at = function (k) { return clamp(Math.max(f * k, (o.floor || 0) * k / o.cut[1]), 60, 12000); }, l = sieve('lowpass', at(o.cut[0]), o.q || 0.8);
      l.frequency.setValueAtTime(at(o.cut[0]), t);
      l.frequency.exponentialRampToValueAtTime(at(o.cut[1]), t + Math.min(o.open || 0.05, d * 0.5));
      l.frequency.exponentialRampToValueAtTime(at(o.cut[2]), t + d);
      l.connect(g); into = l;
    }
    if (o.wob && d > 0.25) {
      const r = ctx.createOscillator();
      w = gain(0); r.frequency.value = 5.3; r.connect(w);
      w.gain.setValueAtTime(0, t + 0.12); w.gain.linearRampToValueAtTime(o.wob, t + 0.45);
      r.start(t); r.stop(t + d + 0.05);
    }
    parts.forEach(function (p) {
      const n = ctx.createOscillator();
      n.type = p[0];
      if (o.slide) { n.frequency.setValueAtTime(f * p[1] * o.slide, t); n.frequency.exponentialRampToValueAtTime(f * p[1], t + 0.07); } else n.frequency.value = f * p[1];
      if (w) { if (n.detune.automationRate) n.detune.automationRate = 'k-rate'; w.connect(n.detune); }
      n.connect(gain(p[2], into));
      n.start(t); n.stop(t + d + 0.05);
    });
    swell(g.gain, t, o.a || 0.01, d, v * trim, o.hold);
    g.connect(o.to || mix);
    if (o.echo) g.connect(gain(o.echo, echo));
    if (o.room) g.connect(gain(o.room, room));
  }
  const INST = {
    // shakuhachi: nearly a pure tone that slides up into the note, with breath around it
    flute: function (t, m, d, v) {
      note(t, m, d, v * 0.78, [['sine', 1, 1], ['triangle', 1, 0.3], ['sine', 2, 0.12]], { a: 0.045, hold: 0.7, slide: 0.94, wob: 17, echo: 0.3, room: 0.3 });
      gust(hz(m) * 2, hz(m) * 2, 3, Math.min(d, 0.4), v * 0.16, { at: t, a: 0.02, to: mix });
    },
    reed: function (t, m, d, v) { note(t, m, d, v * 0.95, [['sawtooth', 0.998, 0.5], ['sawtooth', 1.003, 0.5], ['square', 0.5, 0.25]], { a: 0.025, hold: 0.8, slide: 0.96, wob: 24, cut: [2, 7.5, 5], q: 2.4, echo: 0.22, room: 0.25 }); },
    synth: function (t, m, d, v) { note(t, m, d, v * 0.95, [['sawtooth', 0.996, 0.5], ['sawtooth', 1.004, 0.5], ['square', 0.5, 0.3]], { a: 0.012, hold: 0.65, wob: 11, cut: [1.5, 9, 3.4], q: 1.6, echo: 0.36, room: 0.2 }); },
    chimes: function (t, m, d, v) { play('bell:' + m, v * 1.3, 1, { at: t, to: mix, room: 0.5 }); play('bell:' + (m + 12), v * 0.4, 1, { at: t, to: echo }); },
    brass: function (t, m, d, v) { note(t, m, d, v, [['sawtooth', 0.995, 0.4], ['sawtooth', 1, 0.4], ['sawtooth', 1.006, 0.4], ['square', 0.5, 0.25]], { a: 0.03, hold: 0.72, cut: [0.9, 8, 3.6], floor: 3000, q: 1.1, open: 0.07, room: 0.3 }); },
    strings: function (t, m, d, v) { note(t, m, d, v, [['sawtooth', 0.994, 0.5], ['sawtooth', 1.006, 0.5]], { a: d * 0.3, hold: 0.62, cut: [2, 5, 2.5], open: d * 0.4, room: 0.35 }); },
    // voices: strings through the two hollows of an "ah"
    choir: function (t, m, d, v) {
      [[720, 1], [1140, 0.6]].forEach(function (h) {
        const b = sieve('bandpass', h[0], 5); b.connect(gain(2.4 * h[1], mix)); b.connect(gain(1.2 * h[1], room));
        note(t, m, d, v, [['sawtooth', 0.993, 0.5], ['sawtooth', 1.007, 0.5]], { a: d * 0.25, hold: 0.7, wob: 14, to: b });
      });
    },
    koto: function (t, m, d, v) { play('koto:' + m, v, 1, { at: t, to: mix, room: 0.14 }); },
    bells: function (t, m, d, v) { play('bell:' + (m + 12), v * 0.6, 1, { at: t, to: mix, room: 0.3 }); },
    pluck: function (t, m, d, v) { note(t, m, 0.26, v * 0.9, [['sawtooth', 1, 0.6], ['square', 1.005, 0.4]], { a: 0.004, cut: [9, 5, 1], q: 3, echo: 0.3 }); }
  };
  function bass(t, m, d, v, rough) { note(t, m, d, v, rough ? [['sawtooth', 1, 0.7], ['sawtooth', 1.006, 0.5], ['sine', 1, 0.8]] : [['triangle', 1, 1], ['sine', 2, 0.25]], { a: 0.008, hold: 0.5, cut: rough ? [3, 12, 4] : null, floor: 1700, q: 1.8 }); }

  // ---------- the tunes ----------

  // One character per sixteenth note: a number (then a, b, c) is a step of the tune's own scale,
  // - holds the note, . is silence, x hits a drum. chords are in semitones above the root.
  const TUNES = [
    { bpm: 120, root: 50, scale: [0, 2, 4, 7, 9], voice: 'flute', pick: 'koto',                      // Sunny Strait: a summer festival
      chords: [[0, 4, 7], [7, 11, 14], [9, 12, 16], [5, 9, 12], [0, 4, 7], [7, 11, 14], [5, 9, 12], [7, 12, 14]],
      lead: ['5---4-3-2---3---', '3---1---3---6---', '4---5---7---5---', '4---5---4-------', '5---4-3-2---3---', '3---6---8---6---', '7---6-5-4---5---', '6-----5-3-------'],
      riff: '0.2.3.2.4.3.2.3.', bass: '0.....0.0...8.5.', kick: 'x...x...x...x...', taiko: '......x...x..x..' },
    { bpm: 110, root: 45, scale: [0, 2, 3, 7, 8], voice: 'flute', pick: 'koto',                      // Sunset Sound: the last ferry home
      chords: [[0, 3, 7], [8, 12, 15], [5, 8, 12], [7, 11, 14], [0, 3, 7], [8, 12, 15], [5, 8, 12], [7, 11, 14]],
      lead: ['3-----4-3---2---', '2---1-0-------0-', '4---5---4---3---', '1---3-------1---', '5-----6-7---6-5-', '7---6-5-4-------', '5---4---5-4-----', '3-------6-------'],
      riff: '0...2.3...4.3.2.', bass: '0.......0.....5.', kick: 'x.....x.x.......', taiko: 'x..x..x...x.x...' },
    { bpm: 104, root: 52, scale: [0, 2, 3, 5, 7, 8, 10], voice: 'chimes', pick: 'bells',             // Frostbite Bay: glass and breath
      chords: [[0, 3, 7], [8, 12, 15], [3, 7, 10], [10, 14, 17], [0, 3, 7], [8, 12, 15], [3, 7, 10], [10, 14, 17]],
      lead: ['4-------7---4---', '9-----8-7-------', '6---4---2---4---', '3-------1---3---', '4---7---9---b---', '9-------7-------', '8---9---8-7-6---', '8-------a-------'],
      riff: '5.3.4.2.5.3.4.2.', bass: '0-----0.5-------', kick: 'x.......x.x.....', taiko: 'x.....x.......x.' },
    { bpm: 108, root: 42, scale: [0, 2, 3, 5, 7, 8, 10], voice: 'synth', pick: 'pluck', rough: true, // Midnight Crossing: neon on wet asphalt
      chords: [[0, 3, 7], [0, 3, 7], [8, 12, 15], [10, 14, 17], [5, 8, 12], [0, 3, 7], [8, 12, 15], [10, 14, 17]],
      lead: ['7-----6-4-------', '2---4---7-------', '9---8-7-5-------', '6---8-------6---', '7---5---3---5---', '4-------7---9---', 'c---b---9-7-----', '8---a-------8---'],
      riff: '0.3.2.3.4.3.2.3.', bass: '0.0.0.0.0.0.8.0.', kick: 'x...x...x...x...', taiko: '............x.x.' },
    { bpm: 130, root: 48, scale: [0, 2, 3, 5, 7, 8, 10], voice: 'reed', pick: 'koto', rough: true, level: 0.72,   // Stormfront: running for the lighthouse
      chords: [[0, 3, 7], [0, 3, 7], [8, 12, 15], [10, 14, 17], [0, 3, 7], [5, 8, 12], [8, 12, 15], [7, 11, 14]],
      lead: ['0-2-4-------2-4-', '7-----6-4---2---', '5---7---9-------', '8-----6-3---6---', '7-9-b-------9-7-', 'a---9-7-5-------', '9---7---5---7---', '8-------4-------'],
      riff: '0.0.3.0.0.4.0.3.', bass: '0.00.00.0.00.08.', kick: 'x..x..x.x..x..x.', taiko: 'x..x..x.x..x..xx' },
    { bpm: 116, root: 50, scale: [0, 1, 4, 5, 7, 8, 10], voice: 'reed', pick: 'koto', rough: true, level: 0.88,   // Cinder Sea: into the furnace
      chords: [[0, 4, 7], [1, 5, 8], [0, 4, 7], [-2, 1, 5], [0, 4, 7], [1, 5, 8], [5, 8, 12], [0, 4, 7]],
      lead: ['7---8-7-9---8-7-', '8-------5---3---', '4---5-4-2-------', '3---1---3---6---', '7---9---b---9---', 'a---8-------a---', 'a-9-8-7-5-------', '4-------7-------'],
      riff: '0.2.0.3.0.2.4.3.', bass: '0..0..0.0..0..5.', kick: 'x...x...x...x...', taiko: 'x.xx..x.x.xx..x.' }
  ];
  // The monsters all march to the same drum, each in its region's key: low brass in a scale that
  // starts with the smallest step there is, and horns over it.
  const DREAD = [0, 1, 3, 5, 7, 8, 10];
  const MARCH = ['0-0-0-1-0---2-1-', '0-0-0-1-0-------', '3-3-3-5-3---2-1-', '1-1-1-3-1---0---', '0-0-0-1-0---2-1-', '0-0-0-1-0-------', '5-5-5-6-5---3-1-', '1---3---0---0-0-'];
  const HORNS = ['7-------6-5-4---', '4-------2-------', '3---5---7---8---', '8-------5-------', '7-------9---8-7-', '4-------7-------', '9-------7---5---', '8---5---7-------'];
  const GLOOM = [[0, 3, 7], [0, 3, 7], [5, 8, 12], [1, 5, 8], [0, 3, 7], [0, 3, 7], [8, 12, 15], [1, 5, 8]];

  // '5---4-' and so on, turned into { step in the bar: [scale step, sixteenths held] }
  function read(bar) {
    const o = {};
    for (let i = 0; i < 16; i++) {
      if (bar[i] === '-' || bar[i] === '.') continue;
      let n = 1;
      while (i + n < 16 && bar[i + n] === '-') n++;
      o[i] = [parseInt(bar[i], 36), n];
    }
    return o;
  }
  TUNES.forEach(function (T) { T.notes = T.lead.map(read); });
  // The notes a region's tune will pluck or strike, and its kaiju's voice, queued up before they are needed.
  function prepare(themes) {
    themes.forEach(function (th) {
      const T = TUNES[th], o = {};
      T.chords.forEach(function (ch, bar) {
        for (let i = 0; i < 16; i++) {
          const n = T.notes[bar][i];
          if (T.riff[i] !== '.') { const m = T.root + 12 + spread(ch, +T.riff[i]); o['koto:' + m] = 1; if (T.pick === 'bells') o['bell:' + (m + 12)] = 1; }
          if (n && T.voice === 'chimes') { const m = T.root + 12 + up(T.scale, n[0]); o['bell:' + m] = o['bell:' + (m + 12)] = 1; }
        }
      });
      Object.keys(o).concat('roar:' + th).forEach(function (name) { if (!bank[name] && todo.indexOf(name) < 0) todo.push(name); });
    });
  }
  const MARCHES = MARCH.map(read), HORNS2 = HORNS.map(read);
  const up = function (scale, n) { const k = scale.length, o = Math.floor(n / k); return scale[n - o * k] + 12 * o; };

  let mood = 'menu', theme = 0, tune = TUNES[0], step = 0, nextT = 0, heat = 0, want = 0, weak = false, cut = 0, idle = 0, cool = 0;

  function pace() {          // length of a sixteenth
    const b = mood === 'menu' ? tune.bpm * 0.74 : mood === 'boss' ? 130 + theme * 3 : mood === 'rage' ? 144 + theme * 3 : tune.bpm;
    return 15 / b;
  }
  function pump(until) {
    if (mood === 'quiet' || !musicOn) { nextT = Math.max(nextT, until - 0.2); return; }
    if (nextT < now() - 0.05) nextT = now() + 0.03;            // the tab was asleep: carry on from here
    while (nextT < until) {
      const q = pace();
      // It opens up at once, but closes one layer at a time, two bars apart: a broken combo is a pity, not a power cut.
      if (step % 8 === 0) { if (want >= heat) { heat = want; cool = 0; } else if (++cool > 3) { heat--; cool = 0; } }
      if (mood === 'menu') stroll(nextT, step, q); else if (mood === 'run') fight(nextT, step, q); else battle(nextT, step, q, mood === 'rage');
      nextT += q; step++;
    }
  }
  const drum = function (name, v, t, r) { play(name, v, r || 1, { at: t, to: mix }); };
  // The chord spread over two octaves, for plucking.
  function spread(ch, n) { return ch[n % 3] + 12 * Math.floor(n / 3); }
  function low8(c) { return tune.root - 12 + (c > 6 ? c - 12 : c); }

  // The menu and the front page: the region's tune, slowly, as if somebody on the quay were playing it.
  function stroll(t, s, q) {
    const i = s & 15, bar = (s >> 4) & 7, ch = tune.chords[bar], r = tune.riff[i], n = tune.notes[bar][i];
    if (r !== '.') INST.koto(t + rnd(0, 0.012), tune.root + 12 + spread(ch, +r), 1, i ? 0.2 : 0.28);
    if (i === 0) {
      bass(t, low8(ch[0]), q * 14, 0.12);
      ch.forEach(function (c) { INST.strings(t, tune.root + 12 + c, q * 17, 0.03); });
      drum('taiko', 0.13, t, 0.9);
    }
    if (i === 10 && bar % 2) drum('taiko', 0.08, t, 1.1);
    if (n && (s >> 7) & 1) INST[tune.voice](t, tune.root + 12 + up(tune.scale, n[0]), n[1] * q * 1.02, 0.12);
    if (i === 4 && bar === 3 && theme < 2) gull();
  }

  // On the bridge. heat 0: walking. 1: drums. 2: the melody. 3: brass. 4: everything there is.
  function fight(t, s, q) {
    const T = tune, i = s & 15, bar = (s >> 4) & 7, ch = T.chords[bar], b = T.bass[i], r = T.riff[i], n = T.notes[bar][i], second = (s >> 7) & 1;
    if (T.kick[i] === 'x') drum('kick', heat ? 0.34 : 0.26, t);
    if (b !== '.' && b !== '-') bass(t, low8(ch[0]) + (b === '8' ? 12 : b === '5' ? 7 : 0), q * (T.bass[i + 1] === '-' ? 5 : 1.7), T.rough ? 0.1 : 0.17, T.rough);
    if (r !== '.') INST[T.pick](t, T.root + 12 + spread(ch, +r), 1, (i ? 0.22 : 0.29) + heat * 0.015);
    if (i % 4 === 2) drum('shake', 0.16 + heat * 0.03, t);
    if (heat >= 1) {
      if (T.taiko[i] === 'x') drum('taiko', 0.17 + heat * 0.035, t, 1.12);
      if (i === 4 || i === 12) drum(T.rough ? 'snare' : 'clap', 0.24 + heat * 0.03, t);
      if (i % 2 === 0) drum('hat', (i % 4 ? 0.2 : 0.13) + heat * 0.02, t);
      if (bar === 7 && i >= 8) drum('shime', 0.1 + (i - 8) * 0.025, t, i % 2 ? 0.94 : 1.06);           // a roll into the next verse
    }
    if (n && (second || heat >= 2)) {
      const m = T.root + 12 + up(T.scale, n[0]), d = n[1] * q * 1.02;
      INST[T.voice](t, m, d, 0.15 + heat * 0.012);
      if (heat >= 4 && T.voice !== 'chimes') INST[T.voice](t, m + 12, d, 0.07);
    }
    if (i === 0 && (heat >= 2 || second)) ch.forEach(function (c) { INST.strings(t, T.root + 12 + c, q * 16.5, 0.03 + heat * 0.005); });
    if (heat >= 3) {
      if (i === 0 || i === 6 || (i === 10 && bar % 2)) ch.forEach(function (c) { INST.brass(t, T.root + 12 + c, q * (i ? 1.8 : 4), 0.055); });
      if (i % 2) drum('hat', 0.1, t, 1.1);
      if (i === 14) drum('ohat', 0.18, t);
    }
    if (heat >= 4 && i % 4 !== 0) drum('shime', i % 4 === 2 ? 0.17 : 0.1, t);
    if (heat >= 2 && i === 0 && bar % 4 === 0) drum('crash', 0.17 + heat * 0.03, t);
    if (i === 8 && bar === 5 && theme < 2) gull();
  }

  // The kaiju march; harder, faster and a step higher once the beast is furious.
  function battle(t, s, q, rage) {
    const i = s & 15, bar = (s >> 4) & 7, second = (s >> 7) & 1, base = (tune.root > 45 ? tune.root - 12 : tune.root) + (rage ? 2 : 0), m = MARCHES[bar][i], h = HORNS2[bar][i], ch = GLOOM[bar];
    if (i % 4 === 0) drum('kick', 0.32, t);
    if (m) {
      const p = base + up(DREAD, m[0]), d = m[1] * q * 0.95;
      INST.brass(t, p, d, 0.085); INST.brass(t, p + 12, d, 0.11); bass(t, p - (p > 40 ? 12 : 0), d, 0.07, true);
      drum('taiko', i % 8 === 0 ? 0.34 : 0.24, t, i % 8 === 0 ? 0.95 : 1.1);
    }
    if (i === 4 || i === 12) drum('snare', 0.34, t);
    if (i % 2 === 0) drum('hat', i % 4 ? 0.22 : 0.14, t);
    if (rage || (bar === 7 && i > 7)) drum('shime', i % 4 === 0 ? 0.26 : 0.15, t, i % 2 ? 0.95 : 1);
    if (h && (second || rage)) { INST.brass(t, base + 24 + up(DREAD, h[0]), h[1] * q, 0.12); INST.strings(t, base + 36 + up(DREAD, h[0]), h[1] * q * 1.05, 0.05); }
    if (i === 0) { ch.forEach(function (c) { (rage || second ? INST.choir : INST.strings)(t, base + 24 + c, q * 16.5, rage ? 0.05 : 0.04); }); if (bar % 4 === 0) drum('crash', 0.3, t); }
    // it is winded: the window is short, so the music sparkles for as long as it lasts
    if (weak && i % 2 === 0) INST.bells(t, base + 24 + spread(ch, (i >> 1) % 6), 1, 0.3);
  }
  function gull() { if (sfxOn) for (let k = 0; k < 3; k++) osc('triangle', 1500 + rnd(0, 200), 900, 0.16, 0.008, { wait: k * 0.2, a: 0.04, room: 0.4, pan: rnd(-0.8, 0.8) }); }

  function setMood(m, th) {
    if (th !== undefined && TUNES[th]) { theme = th; tune = TUNES[th]; }
    const same = m === mood;
    mood = m;
    if (!ctx) return;
    mix.gain.setTargetAtTime(m === 'run' ? tune.level || 1 : m === 'menu' ? 1.25 : 1.35, now(), 0.05);
    delay.delayTime.setTargetAtTime(Math.min(1.2, pace() * 3), now(), 0.05);      // echoes land on the beat
    if (air) air(m === 'quiet' ? 0.6 : m === 'boss' || m === 'rage' ? 0.7 : 1);
    idle = 0;
    if (same) return;
    if (m !== 'quiet') {
      const p = jingle.gain, t = now();
      p.cancelScheduledValues(t); p.setTargetAtTime(m === 'menu' ? 1 : 0.0001, t, 0.12); p.setTargetAtTime(1, t + 1.5, 0.05);
      if (m !== 'rage') step = 0;
      nextT = now() + (m === 'boss' ? 1.1 : 0.06);                                // the roar goes first
      want = heat = 0;
    }
  }

  // The sound of the place itself: surf or wind or rain, two layers of noise that swell and sink.
  const PLACE = [[380, 0.05, 2600, 0.006], [340, 0.05, 2200, 0.005], [520, 0.045, 1500, 0.02], [300, 0.04, 3200, 0.004], [420, 0.075, 5200, 0.03], [150, 0.13, 900, 0.012]];
  function weather() {
    const g = [], f = [];
    for (let k = 0; k < 2; k++) {
      const s = ctx.createBufferSource(), l = sieve(k ? 'bandpass' : 'lowpass', 400, 0.6), v = gain(0, sfx), w = ctx.createOscillator(), wg = gain(0, v.gain);
      s.buffer = buf('white'); s.loop = true; s.playbackRate.value = k ? 1 : 0.7;
      w.frequency.value = k ? 0.19 : 0.11; w.connect(wg); w.start();
      s.connect(l); l.connect(v); s.start(0, k);
      g.push([v, wg]); f.push(l);
    }
    return function (k) {
      const p = PLACE[theme], t = now();
      for (let n = 0; n < 2; n++) { f[n].frequency.setTargetAtTime(p[n * 2], t, 0.5); g[n][0].gain.setTargetAtTime(p[n * 2 + 1] * k, t, 0.8); g[n][1].gain.setTargetAtTime(p[n * 2 + 1] * k * 0.55, t, 0.8); }
    };
  }

  // ---------- in key, on the beat ----------

  // The next sixteenth note, if there is music to be in time with.
  function beat() {
    const t = now();
    if (mood === 'quiet' || !musicOn) return t;
    const q = pace();
    return nextT + Math.ceil((t - nextT) / q) * q;
  }
  // The n-th note of the region's scale, up where bells live.
  function key(n) { const scale = tune.scale.length === 5 && mood !== 'boss' && mood !== 'rage' ? tune.scale : [0, theme === 5 && mood === 'run' ? 4 : 3, 5, 7, 10], r = tune.root > 47 ? tune.root - 12 : tune.root; return r + 36 + up(scale, n); }
  function run(inst, list, gap, v, o) { list.forEach(function (n, i) { play(inst + ':' + key(n), v, 1, Object.assign({ wait: i * gap, room: 0.3 }, o)); }); }

  let walk = 0, streak = 0, streakAt = 0, crowd = 0, killAt = 0;

  const Au = BB.Audio = {
    init: init, setMood: setMood, pump: pump, work: work, prepare: prepare,
    setSfx: function (on) { sfxOn = on; if (ctx) sfx.gain.setTargetAtTime(on ? 1 : 0, now(), 0.03); },
    setMusic: function (on) { musicOn = on; if (ctx) music.gain.setTargetAtTime(on ? MUSIC : 0, now(), 0.05); },

    // Called every frame: how far the music opens up, and whether it is heard from under water.
    follow: function (G, dt) {
      if (!ctx) return;
      const run = G.run, b = G.boss;
      // the further along the bridge, the more is going on even without a combo
      const far = run.mode === 'endless' ? Math.min(2, run.stage) : G.squad.d / G.level.length * 2.6 | 0;
      want = Math.min(4, Math.max(far, run.tier + (G.enemies.length > 40 ? 1 : 0) + (run.spOn > 0 ? 1 : 0)));
      weak = b.active && b.weakT > 0;
      const c = G.state === 'paused' ? 380 : (G.state === 'playing' || G.state === 'ending') && (G.cut > 0 || G.timeScale < 0.7) ? 800 : 19000;
      if (c !== cut) { cut = c; veil.frequency.cancelScheduledValues(now()); veil.frequency.setTargetAtTime(c, now(), c > 5000 ? 0.16 : 0.05); }
      if (G.state === 'result' && mood === 'quiet' && (idle += dt) > 2.6) setMood('menu');
    },

    // ---------- interface ----------
    click: function () { if (ok('click', 40)) play('wood', 0.2, rnd(0.97, 1.03), { room: 0.08 }); },
    clap: function () { if (ok('clap', 400)) { play('wood', 0.4, 0.9, { room: 0.5 }); play('wood', 0.46, 0.9, { room: 0.6, wait: 0.34 }); } },
    buy: function () { if (ok('buy', 70)) { play('coin', 0.12, 1); play('wood', 0.16, 1.25); play('coin', 0.1, 1.335, { wait: 0.07 }); } },
    star: function (n) { if (ok('star' + n, 100)) { play('taiko', 0.55, 1.15, { room: 0.2 }); play('shime', 0.2); run('bell', [n * 2, n * 2 + 2, n * 2 + 5], 0.045, 0.2); } },
    mission: function () { if (ok('mission', 200)) { play('taiko', 0.4, 1.25, { room: 0.2 }); run('bell', [2, 5], 0.09, 0.16, { wait: 0.05 }); play('bell:' + key(7), 0.18, 1, { wait: 0.18, room: 0.4 }); } },

    // ---------- shooting ----------
    shoot: function (n) { if (ok('shoot', 62)) play('shot', 0.035 + 0.035 * Math.min(1, n / 60), rnd(0.86, 1.14), { pan: rnd(-0.25, 0.25), cut: 4200 }); },
    hit: function () { if (ok('hit', 50)) play('tick', 0.05, rnd(0.8, 1.2)); },
    clank: function () { if (ok('clank', 90)) play('clank', 0.07, rnd(1.1, 1.4), { room: 0.05 }); },
    // Every kill pops, a little higher as the streak grows. The ones that fall on the beat add a note
    // of the region's scale, so a long combo plays itself a melody.
    kill: function (combo) {
      if (!ok('kill', 36)) return;
      crowd = crowd * Math.exp((killAt - now()) * 3) + 1; killAt = now();          // how many are popping at once
      const v = 1 / (1 + crowd * 0.14);
      play('pop:' + (Math.random() * 3 | 0), 0.19 * v, rnd(0.92, 1.08) * (1 + Math.min(combo || 0, 120) / 340), { pan: rnd(-0.3, 0.3) });
      if (combo > 3 && ok('chime', 100)) { walk = (walk + 1) % 16; play('marimba:' + key(walk < 9 ? walk : 16 - walk), 0.05 + 0.07 * v, 1, { at: beat(), room: 0.22 }); }
    },
    combo: function (tier) { if (ok('combo', 200)) { run('koto', [tier, tier + 2, tier + 4, tier + 5, tier + 7], 0.05, 0.2); play('crash', 0.1 + tier * 0.03, 1.15); play('taiko', 0.3, 1.2); play('bell:' + key(tier + 7), 0.16, 1, { wait: 0.25, room: 0.6 }); } },
    jackpot: function () { if (ok('jackpot', 300)) { for (let i = 0; i < 12; i++) play('coin', 0.09, 1 + i * 0.045, { wait: i * 0.055, pan: rnd(-0.5, 0.5) }); run('bell', [0, 2, 4, 5, 7, 9], 0.08, 0.17); } },

    // ---------- gates, barrels, doors ----------
    plus: function () {
      if (!ok('plus', 38)) return;
      streak = now() - streakAt < 0.8 ? Math.min(streak + 1, 14) : 0; streakAt = now();
      play('marimba:' + key(streak), 0.2, 1, { room: 0.12 });
    },
    gateGood: function () { if (ok('gg', 80)) { run('koto', [0, 2, 4, 7], 0.045, 0.24); gust(900, 5200, 1, 0.35, 0.05, { a: 0.1 }); play('bell:' + key(7), 0.12, 1, { wait: 0.16, room: 0.4 }); } },
    gateBad: function () { if (ok('gb', 80)) { osc('sawtooth', 196, 92, 0.4, 0.1, { cut: 900 }); osc('sawtooth', 208, 98, 0.4, 0.08, { cut: 900 }); play('taiko', 0.35, 0.8); } },
    tick: function (k) { if (ok('tick', 45)) play('wood', 0.09, 0.9 + clamp(k || 0, 0, 1) * 0.7); },
    doors: function () { if (ok('doors', 400)) { play('wood', 0.3, 0.8, { room: 0.5 }); play('wood', 0.34, 0.8, { wait: 0.13, room: 0.5 }); gust(300, 1400, 1.2, 0.5, 0.07, { a: 0.2 }); } },
    crate: function () { if (ok('crate', 70)) { play('pop:2', 0.3, 0.6); play('wood', 0.3, 0.55); play('wood', 0.2, 0.7, { wait: 0.03 }); gust(900, 300, 0.8, 0.25, 0.12); } },
    powerup: function () { if (ok('pu', 120)) { run('koto', [0, 2, 4, 5, 7], 0.05, 0.22); play('chink', 0.08, 1, { wait: 0.2, room: 0.3 }); } },
    perk: function (tier) { if (ok('perk', 200)) { play('taiko', 0.5, 1, { room: 0.25 }); run('koto', tier ? [0, 2, 4, 5, 7, 9] : [0, 2, 4, 5], 0.06, 0.26); if (tier) { play('chink', 0.1, 0.9, { room: 0.4 }); play('bell:' + key(9), 0.2, 1, { wait: 0.36, room: 0.6 }); } } },
    legendary: function (fusion) {
      if (!ok('legend', 300)) return;
      dip(0.35, 1.3, 0.5);
      play('gong', 0.42, fusion ? 1.2 : 1, { room: 0.4 }); play('taiko', 0.7, 0.9, { room: 0.3 });
      run('koto', [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.045, 0.2); run('bell', [5, 7, 9, 12], 0.1, 0.2, { wait: 0 });
      if (fusion) { play('crash', 0.26, 0.9, { wait: 0.45, room: 0.3 }); gust(200, 7000, 0.8, 0.55, 0.14, { a: 0.45 }); osc('sawtooth', 98, 392, 0.5, 0.08, { a: 0.4, cut: 2200, room: 0.3 }); }
    },
    coin: function () { if (ok('coin', 60)) play('coin', 0.055, rnd(0.98, 1.06)); },
    goldRunner: function () { if (ok('gold', 500)) { run('bell', [7, 5, 7, 9], 0.09, 0.17); play('chink', 0.1, 1.2, { room: 0.4 }); } },
    trail: function () { if (ok('trail', 300)) { play('splash', 0.16, 1.4); osc('triangle', 300, 900, 0.18, 0.08); osc('triangle', 500, 1300, 0.16, 0.05, { wait: 0.12 }); } },

    // ---------- gadgets ----------
    drone: function () { if (ok('drone', 200)) { osc('sawtooth', 90, 210, 0.6, 0.05, { a: 0.2, cut: 1400 }); run('bell', [4, 7], 0.09, 0.12, { wait: 0.35 }); } },
    zap: function () { if (ok('zap', 110)) play('zap', 0.1, rnd(0.9, 1.3), { pan: rnd(-0.4, 0.4), room: 0.1 }); },
    rocket: function () { if (ok('rocket', 160)) gust(500, 3200, 1.1, 0.42, 0.11, { a: 0.05, pan: rnd(-0.4, 0.4) }); },
    sunLance: function () { if (ok('lance', 260)) { osc('sawtooth', 66, 62, 1, 0.09, { a: 0.05, hold: 0.6, cut: 700 }); osc('sawtooth', 988, 1046, 0.9, 0.022, { a: 0.03, hold: 0.6, room: 0.4 }); gust(1800, 5200, 1.4, 0.9, 0.07, { a: 0.04, hold: 0.5 }); play('chink', 0.08, 0.7, { room: 0.4 }); } },
    saw: function () { if (ok('saw', 85)) play('clank', 0.05, rnd(2, 2.5), { pan: rnd(-0.3, 0.3) }); },
    cannon: function () { if (ok('cannon', 120)) { play('boom:1', 0.24, 1.5); play('clank', 0.07, 0.6); } },
    flame: function () { if (ok('flame', 240)) gust(420, 640, 0.7, 0.42, 0.09, { a: 0.1, hold: 0.4 }); },
    shield: function () { if (ok('shield', 200)) { osc('sine', 260, 780, 0.45, 0.1, { a: 0.1, room: 0.3 }); run('bell', [0, 4, 7], 0.07, 0.14); } },
    shieldHit: function () { if (ok('shHit', 80)) { play('chink', 0.09, rnd(0.75, 0.9), { room: 0.15 }); osc('sine', 720, 480, 0.14, 0.06); } },
    shieldBreak: function () { if (ok('shBrk', 200)) { play('glass', 0.3, 0.8, { room: 0.25 }); osc('sine', 620, 120, 0.4, 0.12); } },
    freeze: function () { if (ok('freeze', 250)) { play('glass', 0.24, 1, { room: 0.35 }); gust(7000, 1400, 1.2, 0.8, 0.07, { a: 0.03 }); osc('sine', 2100, 1050, 0.6, 0.04, { room: 0.4 }); } },

    // ---------- explosions ----------
    pop: function () { if (ok('pop', 80)) { play('boom:1', 0.24, rnd(1.7, 2.1)); play('pop:2', 0.2, 0.8); } },
    boom: function () { if (ok('boom', 110)) { play('boom:0', 0.5, rnd(0.88, 1.12), { room: 0.16, pan: rnd(-0.25, 0.25) }); dip(0.6, 0.25); } },
    nuke: function () { if (ok('nuke', 500)) { play('nuke', 0.95, 1, { room: 0.35 }); play('crash', 0.25, 0.7, { room: 0.3 }); dip(0.12, 1.6, 0.8); } },
    firework: function () {
      if (!ok('fw', 130)) return;
      const p = rnd(-0.7, 0.7);
      osc('sine', 700, 1900, 0.35, 0.018, { pan: p }); play('boom:1', 0.16, rnd(1.2, 1.7), { wait: 0.35, pan: p, room: 0.5 });
      for (let i = 0; i < 7; i++) play('tick', 0.05, rnd(1, 1.6), { wait: 0.5 + i * rnd(0.03, 0.07), pan: p, room: 0.3 });
    },
    jets: function () { if (ok('jets', 400)) { gust(420, 2600, 0.7, 0.9, 0.24, { a: 0.7 }); gust(2600, 240, 0.7, 1.4, 0.24, { wait: 0.6, a: 0.05 }); osc('sawtooth', 240, 70, 1.6, 0.05, { a: 0.6, cut: 900 }); } },

    // ---------- the special ----------
    charged: function () { if (ok('charged', 500)) { play('taiko', 0.35, 1.3); run('bell', [4, 7, 9], 0.06, 0.18); play('chink', 0.12, 1, { wait: 0.14, room: 0.5 }); } },
    special: function (id) {
      if (!ok('special', 300)) return;
      dip(0.2, 0.8, 0.3);
      play('taiko', 0.95, 0.85, { room: 0.35 }); play('taiko', 0.6, 1.2); play('crash', 0.3, 0.9, { room: 0.2 });
      gust(300, 6000, 0.7, 0.3, 0.2, { a: 0.02 });
      if (id === 'sarge') [0, 0.1, 0.2, 0.3, 0.36, 0.42].forEach(function (w) { play('snare', 0.2 + w * 0.3, 1, { wait: 0.15 + w }); });
      else if (id === 'doc') run('bell', [0, 2, 4, 7, 9], 0.08, 0.2, { wait: 0.1 });
      else if (id === 'volt') { play('zap', 0.24, 0.8, { wait: 0.1 }); play('zap', 0.24, 1.1, { wait: 0.32 }); osc('sawtooth', 110, 880, 0.6, 0.07, { wait: 0.1, a: 0.4, cut: 3000 }); }
      else if (id === 'frost') { gust(900, 3400, 2, 1.1, 0.14, { wait: 0.05, a: 0.5 }); play('glass', 0.2, 0.7, { wait: 0.5, room: 0.5 }); }
      else play('roar:6', 0.4, 1, { wait: 0.12, room: 0.3 });
    },

    // ---------- the squad ----------
    hurt: function () { if (ok('hurt', 90)) { play('kick', 0.32, 1.3); osc('sawtooth', 185, 110, 0.14, 0.07, { cut: 1200 }); } },
    lastStand: function () { if (ok('stand', 500)) { dip(0.4, 1.8, 0.6); for (let i = 0; i < 3; i++) { play('kick', 0.6, 0.62, { wait: i * 0.72 }); play('kick', 0.42, 0.56, { wait: i * 0.72 + 0.2 }); } osc('sawtooth', hz(tune.root - 12), hz(tune.root - 13), 2, 0.07, { a: 0.5, cut: 420, room: 0.2 }); } },
    revive: function () { if (ok('revive', 500)) { play('gong', 0.35, 1.5, { room: 0.4 }); run('bell', [0, 2, 4, 5, 7, 9, 10, 12], 0.07, 0.2); gust(200, 4200, 0.8, 0.9, 0.16, { a: 0.6 }); } },
    dodge: function () { if (ok('dodge', 150)) { gust(3200, 700, 1.6, 0.22, 0.12); run('koto', [4, 7], 0.05, 0.16); } },

    // ---------- monsters ----------
    spit: function () { if (ok('spit', 150)) { osc('sine', 240, 620, 0.16, 0.08); gust(1400, 600, 1.4, 0.18, 0.06); } },
    splat: function () { if (ok('splat', 90)) { play('pop:2', 0.22, 0.7); play('splash', 0.12, 1.3); } },
    splash: function () { if (ok('splash', 150)) play('splash', 0.36, rnd(0.8, 1), { room: 0.2 }); },
    roar: function (n) { if (ok('roar', 400)) { n = n || 0; if (n !== 6) dip(0.25, 1.4, 0.5); play('roar:' + n, n === 6 ? 0.42 : 0.8, rnd(0.96, 1.04), { room: 0.45 }); } },
    // the low brass chord that announces something too big for the frame
    braam: function () { if (ok('braam', 600)) { const r = tune.root > 45 ? tune.root - 24 : tune.root - 12; [0, 7, 12, 13].forEach(function (n, i) { note(now(), r + n, 2.4, i === 3 ? 0.05 : 0.15, [['sawtooth', 0.994, 0.5], ['sawtooth', 1.006, 0.5], ['square', 0.5, 0.3]], { a: 0.04, hold: 0.35, cut: [2, 14, 1.5], open: 0.25, q: 1.4, to: sfx, room: 0.5 }); }); play('taiko', 0.9, 0.7, { room: 0.5 }); } },
    stomp: function () { if (ok('stomp', 150)) { play('taiko', 0.55, 0.62, { room: 0.18 }); play('boom:1', 0.18, 0.9); } },
    punch: function () { if (ok('punch', 150)) { play('boom:0', 0.45, 1.3, { room: 0.2 }); play('taiko', 0.7, 0.8); play('clap', 0.3, 0.6); } },
    warn: function () { if (ok('warn', 350)) { osc('square', 740, 740, 0.13, 0.05, { hold: 0.8, cut: 2600 }); osc('square', 554, 554, 0.16, 0.05, { wait: 0.16, hold: 0.8, cut: 2600 }); } },
    // winding up: rises for exactly as long as there is time to get out of the way
    charge: function (d) { if (ok('charge', 300)) { d = d || 1.2; osc('sawtooth', 70, 560, d, 0.09, { a: d * 0.55, cut: 2400, room: 0.15 }); osc('sine', 280, 2240, d, 0.045, { a: d * 0.55 }); gust(400, 5200, 1.3, d, 0.09, { a: d * 0.55 }); } },
    beam: function () { if (ok('beam', 200)) { dip(0.4, 0.5); osc('sawtooth', 1250, 150, 0.7, 0.13, { hold: 0.4, cut: 5200, room: 0.2 }); osc('sawtooth', 62, 48, 0.9, 0.2, { hold: 0.5, cut: 900 }); gust(3600, 700, 0.8, 0.8, 0.26, { hold: 0.4 }); play('boom:0', 0.35, 0.9); } },
    fireball: function () { if (ok('fireball', 300)) [0, 0.3, 0.6].forEach(function (w) { gust(900, 300, 0.8, 0.42, 0.13, { wait: w }); osc('sine', 330, 120, 0.34, 0.1, { wait: w }); }); },
    waterfall: function () { if (ok('fall', 600)) { gust(240, 900, 0.6, 2.4, 0.26, { a: 1.3 }); gust(1200, 3200, 0.7, 2.2, 0.09, { a: 1.4 }); osc('sine', 46, 62, 2.2, 0.16, { a: 1.2 }); } },
    rumble: function () { if (ok('rumble', 500)) { gust(90, 150, 0.8, 1.3, 0.5, { a: 0.7, type: 'lowpass' }); osc('sine', 38, 54, 1.2, 0.2, { a: 0.6 }); } },
    erupt: function (th) {
      if (!ok('erupt', 250)) return;
      if (th === 2) { play('glass', 0.34, 0.7, { room: 0.3 }); play('glass', 0.24, 0.9, { wait: 0.09 }); play('boom:1', 0.3, 1.1); }
      else if (th === 4) { play('zap', 0.3, 0.7); play('boom:0', 0.4, 1); }
      else { play('boom:0', 0.45, 0.9, { room: 0.2 }); gust(700, 260, 0.6, 0.9, 0.24, { a: 0.05 }); }
    },
    thunder: function (near) { if (ok('thunder', near ? 160 : 2500)) { if (near) { play('zap', 0.26, 0.55); play('boom:0', 0.5, 0.8, { room: 0.3 }); } else { play('nuke', 0.28, 0.8, { wait: 0.45, cut: 700, room: 0.5 }); } } },

    // ---------- how it ended ----------
    // Timed to the fall: a gong as the monster staggers, the fanfare just after it has gone up in smoke.
    win: function () {
      if (!ok('win', 1000)) return;
      const r = tune.root > 47 ? tune.root - 12 : tune.root, t = now(), horn = function (w, ch, d) {
        ch.forEach(function (c) { note(t + w, r + 12 + c, d, 0.085, [['sawtooth', 0.995, 0.4], ['sawtooth', 1, 0.4], ['sawtooth', 1.006, 0.4]], { a: 0.02, hold: 0.7, cut: [1, 8, 3], open: 0.06, to: jingle, room: 0.3 }); });
        play('taiko', 0.45, 1, { at: t + w, to: jingle, room: 0.2 });
      };
      play('gong', 0.45, 0.85, { room: 0.4, to: jingle });
      for (let i = 0; i < 9; i++) play('taiko', 0.12 + i * 0.03, 1.1, { wait: 3 + i * 0.05, to: jingle });
      horn(3.5, [0, 7, 12, 16], 0.17); horn(3.7, [0, 7, 12, 16], 0.17); horn(3.9, [5, 9, 12, 17], 0.36); horn(4.3, [7, 11, 14, 19], 0.36); horn(4.7, [0, 7, 12, 16, 24], 1.9);
      play('crash', 0.3, 1, { wait: 4.7, to: jingle, room: 0.3 }); play('gong', 0.3, 1.33, { wait: 4.7, to: jingle, room: 0.3 });
    },
    lose: function () {
      if (!ok('lose', 1000)) return;
      const r = tune.root > 47 ? tune.root - 12 : tune.root, t = now();
      [[0, 3, 7, 12], [-2, 2, 5, 10], [-4, 0, 3, 8], [-5, -1, 2, 7]].forEach(function (ch, i) {
        ch.forEach(function (c) { note(t + 0.25 + i * 0.62, r + c, i === 3 ? 2.4 : 0.66, 0.1, [['sawtooth', 0.995, 0.4], ['sawtooth', 1.005, 0.4], ['square', 0.5, 0.25]], { a: 0.05, hold: 0.6, cut: [1, 5, 1.6], open: 0.14, to: jingle, room: 0.4 }); });
        play('taiko', 0.5, 0.8, { at: t + 0.25 + i * 0.62, to: jingle, room: 0.4 });
      });
      play('gong', 0.4, 0.7, { wait: 2.1, to: jingle, room: 0.4 });
    }
  };

  // The balance: every effect was rendered and its loudness measured (.dev/listen.js), and this brings
  // each to the place in the mix it should have, from the tick of a bullet up to the biggest blast.
  const LEVEL = {
    click: 1.15, clap: 0.86, buy: 1.02, mission: 0.56, shoot: 1.95, hit: 1.35, clank: 1.5, kill: 1.43, combo: 0.76, jackpot: 1.08, plus: 1.57,
    gateGood: 1.55, gateBad: 0.47, tick: 1.68, doors: 1.19, crate: 1.11, powerup: 1.46, perk: 0.49, legendary: 0.53, coin: 1.41, goldRunner: 1.05,
    trail: 2, drone: 1.15, zap: 1.68, rocket: 9, sunLance: 1.5, saw: 2.29, cannon: 0.75, flame: 2.16, shield: 1.15, shieldHit: 2.27,
    shieldBreak: 2.1, freeze: 2.54, pop: 0.98, boom: 0.81, nuke: 0.46, firework: 0.94, jets: 1.95, charged: 0.66, special: 0.58, hurt: 0.89,
    lastStand: 0.54, revive: 0.9, dodge: 3, spit: 4.2, splat: 1.01, splash: 1.2, roar: 0.48, braam: 0.48, stomp: 0.54, punch: 0.85, warn: 1.76,
    charge: 4.5, beam: 0.9, fireball: 2.63, waterfall: 2, rumble: 1.5, erupt: 0.7, thunder: 0.58, star: 0.52, win: 0.42, lose: 0.54
  };
  Object.keys(LEVEL).forEach(function (name) {
    const f = Au[name];
    Au[name] = function (a) { trim = LEVEL[name]; f(a); trim = 1; };
  });
})(window.BB);
