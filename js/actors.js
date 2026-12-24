// Draws everything that moves. The simulation (game.js) owns plain data and announces what happens;
// this file turns both into pictures and never changes the rules. Bodies knocked flying, sparks,
// coins in the air and the like exist only here, because nothing in the game depends on them.
//
// Colours given as numbers above 1.0 are deliberate: that is light, and it blooms (see post.js).
(function (BB) {
  'use strict';

  const A = BB.Actors = {};
  if (!window.THREE) return;

  const CFG = BB.CFG, X = BB.Gfx, F = BB.FX, C = BB.Crowd, K = BB.Kaiju, P = BB.Props, W = BB.World, I = BB.Icons, Au = BB.Audio;
  const LITE = X.lite, rand = BB.rand, clamp = BB.clamp, damp = BB.damp, lerp = BB.lerp, lin = F.lin, M = F.MARK, PI = Math.PI, TAU = PI * 2;
  const GOOD = [0.1, 0.62, 2.1], BAD = [2.2, 0.16, 0.2], LACQ_GOOD = [0.03, 0.17, 0.95], LACQ_BAD = [0.86, 0.045, 0.05];
  const DANGER = [3.4, 0.42, 0.22];

  let th = BB.THEMES[0], time = 0, cheerK = 0, lastX = 0, lean = 0, domeK = 0, shots = 0, shotK = 0, kills = 0, party = 0, sprayT = 0;
  let boss = null, bossTheme = -1, riku = null, gone = 0, landed = false, bossY = 0;
  const bodies = [], flying = [], todo = [], jets = [], chutes = [], spikes = [], pillars = [];

  const smooth = function (t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const back = function (t) { const u = t - 1; return 1 + 2.7 * u * u * u + 1.7 * u * u; };
  const after = function (t, fn) { todo.push({ t: t, fn: fn }); };
  const jit = function (n) { return Math.random() < n; };

  // Bullets change colour as the squad gets stronger: yellow, cyan, violet-pink, white-gold.
  const RAMP = [[2.7, 1.3, 0.16], [0.2, 1.7, 3.0], [2.7, 0.36, 2.9], [3.6, 2.2, 0.5]];
  const shotCol = RAMP[0].slice();
  let power = 0;

  // What is inside each barrel, and the paint that says so.
  const LOOT = { rate: 0x2f6fd8, dmg: 0xe8352b, multi: 0x8f6bff, troops: 0x25a35a, coins: 0xffb01e, nuke: 0x3a3550, freeze: 0x35b8ea, shield: 0x3a7cf0, drone: 0x1fb5a8, kaiju: 0x25c4a0 };

  A.init = function (scene) {
    F.init(scene); C.init(scene); P.init(scene);
    A.scene = scene;
    Object.keys(BB.PERKS).forEach(function (id) { F.icon('p:' + id, function (x, S) { I.badge(x, id, S, BB.PERKS[id].col); }); });
    Object.keys(LOOT).forEach(function (id) { F.icon('b:' + id, function (x, S) { I.badge(x, id, S, LOOT[id]); }); });
    F.icon('star', function (x, S) { I.paint(x, 'star', S * 0.08, S * 0.08, S * 0.84); });
  };

  function wantRiku() {
    if (!riku) { riku = K.make(6); A.scene.add(riku.root); riku.root.visible = false; }
    return riku;
  }

  A.buildLevel = function (G) {
    const L = G.level, save = BB.Save.data;
    th = BB.THEMES[L.theme];
    F.clear(); F.apply(th);
    [bodies, flying, todo, jets, chutes, spikes, pillars].forEach(function (l) { l.length = 0; });
    cheerK = domeK = shotK = party = gone = lean = 0; landed = false; lastX = 0;
    C.wear(BB.byId(BB.SKINS, save.skin));
    P.flagColor(BB.byId(BB.COMMANDERS, save.cmd).col);
    const deep = lin(th.lava ? 0x5a1206 : parseInt(th.shallow.slice(1), 16));
    P.waveCol.value.setRGB(deep[0], deep[1], deep[2]);
    if (bossTheme !== L.theme) {
      if (boss) { A.scene.remove(boss.root); boss.dispose(); }
      boss = K.make(L.theme); A.scene.add(boss.root); bossTheme = L.theme;
    }
    boss.u.uGone.value = 0; boss.u.uWound.value = 0; boss.u.uCold.value.set(0, 0, 0, 0); boss.root.rotation.set(0, 0, 0);
    for (const k in boss.drive) boss.drive[k] = 0;
    if (save.cmd === 'riku' || L.crates.some(function (c) { return c.reward === 'kaiju'; })) wantRiku();
    // the kaiju of the next bridge comes first, then Riku, then everybody else
    K.prepare([1, 6, 2, 3, 4, 5].map(function (i) { return i === 6 ? 6 : (L.theme + i) % 6; }));
    BB.Audio.prepare([L.theme, (L.theme + 1) % 6]);
    if (riku) riku.root.visible = false;
  };

  // ---------- things the simulation announces ----------

  const TONE = { good: [0.5, 1.6, 2.6], bad: [2.6, 0.42, 0.32], cool: [0.7, 1.9, 2.4], gold: [2.8, 1.9, 0.35] };
  A.say = function (text, x, d, tone) { const c = TONE[tone] || [1, 1, 1]; F.pop(text, clamp(x, -5, 5), 3.0, -d, tone === 'gold' ? 1.25 : 1.05, c[0], c[1], c[2], tone === 'gold' ? 1.3 : 0.95); };
  A.number = function (e, n) { F.pop(BB.fmt(n) + '!', e.x + rand(-0.4, 0.4), 1.5 * BB.ENEMY[e.type].scale, -e.d, 0.72, 2.8, 1.8, 0.3, 0.6); };
  A.bossNumber = function (b, n, weak) { F.pop(BB.fmt(Math.max(1, n)), b.x + rand(-3.2, 3.2), rand(6, 10), -b.d + 4.5, weak ? 1.55 : 1.05, weak ? 3 : 1.4, weak ? 1.9 : 1.4, weak ? 0.3 : 1.4, 0.7); };

  A.shot = function (o) {
    shots++;
    if (jit(LITE ? 0.3 : 0.7)) F.muzzle(o.x + 0.07, 0.72, -(o.d + 0.85), shotCol[0] * 0.42, shotCol[1] * 0.42, shotCol[2] * 0.42);
    if (!LITE && jit(0.3)) F.casing(o.x + 0.2, 0.75, -o.d);
  };
  A.shell = function (m) { F.muzzle(m.x + 0.6, 1.7, -(m.d + 1.7), 1.4, 1, 0.6); F.smoke(m.x + 0.6, 1.7, -(m.d + 1.9), 2, 0.35, 0xc9c4ba, 0.8, 0.6); F.light(m.x, 2, -(m.d + 2), 7, 9, 5, 2, 0.12); };

  const HIT = { hit: [0xffd98a, 2, 5], crit: [0xffc81e, 9, 6], metal: [0xffe9b0, 3, 6], gate: [0x9fd8ff, 3, 4] };
  let sparkN = 0;
  A.spark = function (x, y, d, kind) {
    if (kind === 'hit' && ++sparkN % (LITE ? 4 : 2)) return;
    const h = HIT[kind] || HIT.hit;
    F.sparks(x, y, -d + 0.1, h[1], h[0], h[2], 5, 0.26);
    if (kind === 'crit') F.emit(F.FLARE, x, y, -d + 0.2, 0, 0, 0, 0.12, 1.8, 0.6, 7, 5, 1.6);
  };

  function body(type, x, y, d, vx, vy, vz, size, o) {
    if (bodies.length > (LITE ? 50 : 150)) bodies.shift();
    bodies.push(Object.assign({ type: type, x: x, y: y, z: -d, vx: vx, vy: vy, vz: vz, size: size, tilt: 0, wt: rand(4, 10) * (vz < 0 ? -1 : 1), yaw: type < 0 ? PI : 0, ph: rand(0, 6), t: 0, life: 0.95, st: 0, sq: 0, dead: 0 }, o));
  }

  A.killed = function (e, how) {
    const def = BB.ENEMY[e.type], z = -e.d, s = def.scale, c = def.color;
    kills++;
    const calm = kills > 10;                       // many at once: a little of each reads better than a wall of it
    if (e.gold) return;
    if (how === 'ice') {
      F.bits(e.x, 0.6 * s, z, calm ? 3 : 7, 0xbfeaff, 5, 0.22 * s, 0.9);
      if (!calm) { F.sparks(e.x, 0.7, z, 8, 0xbfeaff, 6, 6, 0.4); F.emit(F.RINGLET, e.x, 0.7, z, 0, 0, 0, 0.3, 0.5, 2.6 * s, 0.8, 1.8, 2.6); }
      return;
    }
    if (how === 'squash') { body(e.type, e.x, 0, e.d, 0, 0, 0, s, { sq: -0.72, life: 0.5, wt: 0 }); F.dust(e.x, z, 4, 3, 0.5); return; }
    const far = how === 'blast', v = far ? rand(7, 13) : rand(2.5, 5);
    body(e.type, e.x, far ? 0.4 : 0.1, e.d, rand(-1, 1) * (far ? 6 : 2), far ? rand(6, 12) : rand(2.5, 5), -v, s, { st: how === 'fire' ? C.BURNING : 0, dead: how === 'bolt' || how === 'beam' ? 0.35 : 0, life: how === 'beam' ? 0.5 : e.type === 2 ? 1.3 : 0.95, yaw: how === 'saw' ? rand(-3, 3) : 0 });
    if (calm && !far) return;
    F.bits(e.x, 0.8 * s, z, e.type === 2 ? 9 : 2.4, c, 4.5, 0.15 * s, 0.9);
    F.emit(F.SMOKE, e.x, 0.6 * s, z, 0, 1, -1, 0.5, 0.7 * s, 1.9 * s, 0.9, 0.88, 0.84, 0, 2, rand(-1, 1));
    if (how === 'bolt') F.sparks(e.x, 0.8, z, 5, 0xb9a8ff, 6, 8, 0.3);
    if (e.type === 2) { F.boom(e.x, e.d, 1.7, { hex: 0xff7a2a, scorch: false }); }
  };
  A.shellBreak = function (e) { const s = BB.ENEMY[e.type].scale; F.bits(e.x, 0.8 * s, -e.d + 0.6, 9, 0xe6cf9c, 6, 0.3, 1.1); F.sparks(e.x, 0.9, -e.d + 0.7, 10, 0xffe9b0, 7, 6, 0.4); F.emit(F.RINGLET, e.x, 0.9, -e.d + 0.8, 0, 0, 0, 0.25, 0.6, 2.8, 2.4, 1.9, 1.1); };
  A.iced = function (e) { if (kills < 14) F.sparks(e.x, 0.9, -e.d, 3, 0xbfeaff, 3, 5, 0.35); };
  A.escaped = function (e) { F.smoke(e.x, 0.6, -e.d, 6, 0.8, 0xffe9b0, 1, 0.6); };
  A.jackpot = function (x, d) { coins(x, d, 26); F.paper(x, 1.5, -d, 46, 9); F.boom(x, d, 1.8, { hex: 0xffc81e, smoke: false, scorch: false }); F.firework(x, 7, -d, 0xffc81e); };

  // A soldier leaves the squad: carried off upwards by a bad gate, thrown by anything else.
  A.fallen = function (x, d, how) {
    if (how === 'gate') { body(-1, x, 0, d, rand(-1, 1), rand(5, 8), rand(1, 4), 1.02, { life: 0.8, st: C.squadState }); return; }
    const hard = how === 'beam' || how === 'meteor' || how === 'lane' || how === 'stomp' || how === 'tentacle' || how === 'wave';
    body(-1, x, 0.2, d, rand(-1, 1) * (hard ? 7 : 3), hard ? rand(6, 11) : rand(3, 5.5), rand(2, hard ? 9 : 5), 1.02, { life: 1.25, st: how === 'beam' || how === 'meteor' || how === 'lane' ? C.BURNING : C.squadState });
    F.emit(F.SMOKE, x, 0.6, -d, 0, 1, 1, 0.5, 0.6, 1.6, 0.95, 0.6, 0.55, 0, 2, 1);
  };
  A.joined = function (x, d, n) {
    const m = Math.min(12, n);
    for (let i = 0; i < m; i++) F.emit(F.SPARK, x + rand(-1.4, 1.4), rand(0.2, 1), -d + rand(-1.4, 1.4), 0, rand(3, 6), 0, 0.5, 0.2, 0.05, 0.6, 2.4, 5, 0, 1.4, 0, 1);
    F.ring(x, d, 2.6, 0x3aa0ff, 0.4);
  };

  // ---------- explosions ----------

  A.blast = function (x, d, r, kind) {
    const z = -d;
    if (kind === 'ice') {
      F.ring(x, d, r * 1.4, 0x8fe4ff, 0.45); F.stamp(M.ice, x, z, r * 1.1, 0.3, 0.6, 0.85, 3); F.bits(x, 0.7, z, 7, 0xbfeaff, 7, 0.24, 1); F.light(x, 1, z, 9, 1, 5, 8, 0.3);
      F.sparks(x, 0.8, z, 10, 0xbfeaff, 8, 7, 0.4); for (let i = 0; i < 4; i++) spike(x + rand(-1, 1) * r * 0.6, z + rand(-1, 1) * r * 0.6, rand(0.5, 1.1), 0.7);
    } else if (kind === 'shell') F.boom(x, d, 1.15, { hex: 0xffb050, scorch: false });
    else if (kind === 'pop') F.boom(x, d, r * 0.62, { hex: 0xff4a5a, smoke: false, scorch: false });
    else if (kind === 'bloat') { F.boom(x, d, r * 0.72, { hex: 0xff8a1e, scorch: false }); F.stamp(M.goo, x, z, r * 0.6, 1.2, 0.42, 0.05, 3.5); F.bits(x, 0.9, z, 5, 0xf07a18, 8, 0.24, 1); }
    else if (kind === 'rocket') F.boom(x, d, 1.8, { hex: 0xffa040 });
    else if (kind === 'punch') { F.boom(x, d, 4, { y: 7, hex: 0x9fffe0, scorch: false }); BB.Post.wave(x, 7, z, 0.35, 0.8, 0.6); }
    else if (kind === 'bomb') { F.boom(x, d, 3.3, { hex: 0xff8a2a }); F.bits(x, 0.4, z, 9, 0x4a4f5a, 11, 0.34, 1.6); }
    else if (kind === 'nuke') {
      F.boom(x, d, 7.5, { hex: 0xff9a3a }); F.bits(x, 0.5, z, 34, 0x4a4f5a, 17, 0.45, 2.2); F.sparks(x, 1.5, z, 90, 0xffc060, 24, 9, 1.1); BB.Post.wave(x, 1, z, 0.85, 1.4, 0.9);
      F.light(x, 6, z, 60, 26, 15, 7, 0.9); W.lightning(x, 30, z, 0.9);
      for (let i = 0; i < 26; i++) after(i * 0.02, function () { const a = rand(0, TAU), q = rand(1, 3); F.emit(F.FIRE, x + Math.cos(a) * q, 1 + i * 0.36, z + Math.sin(a) * q, Math.cos(a) * 3, 6, Math.sin(a) * 3, 1.1, 2.4, 5.5, 1, 0.5, 0.2, -1, 2, rand(-1, 1)); });      // the stalk and cap
    } else F.boom(x, d, r, {});
  };

  const NOVA = { aegis: [0xffd257, 0.4], wind: [0xff7a3a, 0.8], volt: [0xffe14a, 0.6], frost: [0x9fe8ff, 1.1] };
  A.nova = function (x, d, r, kind) {
    const n = NOVA[kind], c = lin(n[0]), z = -d;
    F.ring(x, d, r, n[0], n[1]); after(0.08, function () { F.ring(x, d, r * 0.8, n[0], n[1]); });
    F.light(x, 3, z, r * 2, c[0] * 14, c[1] * 14, c[2] * 14, n[1]);
    BB.Post.wave(x, 1, z, 0.25 + r * 0.02, 1, n[1]);
    const m = Math.min(70, r * 5) * (LITE ? 0.4 : 1);
    for (let i = 0; i < m; i++) { const a = rand(0, TAU), v = r / n[1] * rand(0.7, 1.5); F.emit(F.SPARK, x, 0.7, z, Math.cos(a) * v, rand(0, 2), Math.sin(a) * v, n[1], 0.3, 0.05, c[0] * 7, c[1] * 7, c[2] * 7, 0, 2, 0, 1.4); }
    if (kind === 'frost') for (let i = 0; i < 22; i++) after(i * 0.02, function () { const q = d + i * 2.2; F.stamp(M.ice, rand(-3, 3), -q, rand(3, 4.6), 0.3, 0.62, 0.9, 5.5); F.smoke(rand(-5, 5), 0.6, -q, 2, 1.5, 0xe6f7ff, 0.6, 1.4); if (i % 2) spike(rand(-1, 1) < 0 ? rand(-6, -4.6) : rand(4.6, 6), -q, rand(1, 2), 4); });
    if (kind === 'wind') { F.paper(x, 1, z, 40, 13); for (let i = 0; i < 30; i++) { const a = i / 30 * TAU; F.emit(F.FIRE, x, 0.8, z, Math.cos(a) * 14, 1.5, Math.sin(a) * 14, 0.8, 1.2, 3, 1, 0.42, 0.2, -2, 2.4, 1); } }
    if (kind === 'volt') for (let i = 0; i < 9; i++) { const a = i / 9 * TAU; F.arc(x, 1.2, z, x + Math.cos(a) * 6, 0.3, z + Math.sin(a) * 6, 2.6, 2.2, 0.7, 0.35, 0.22); }
  };
  A.arc = function (x, y, d, x2, y2, d2) { F.arc(x, y, -d, x2, y2, -d2, 1.5, 1.35, 3.2, 0.17, 0.2); F.light(x2, y2 + 0.5, -d2, 6, 2.5, 2.2, 6, 0.16); F.sparks(x2, y2, -d2, 4, 0xb9a8ff, 5, 8, 0.25); };

  // ---------- loot ----------

  function coins(x, d, n) {
    for (let i = 0; i < n && flying.length < 90; i++) { const a = rand(0, TAU), v = rand(1.5, 5); flying.push({ x: x, y: 1, z: -d, vx: Math.cos(a) * v, vy: rand(5, 10), vz: Math.sin(a) * v, t: -rand(0, 0.1), a: rand(0, 6) }); }
  }
  A.coins = coins;
  A.pickup = function (x, d) { F.emit(F.FLARE, x, 0.9, -d, 0, 0, 0, 0.14, 1.3, 0.5, 5, 3.6, 0.9); F.sparks(x, 0.9, -d, 5, 0xffc81e, 4, 6, 0.35); };
  A.crate = function (c, reward) {
    const hex = LOOT[c.reward], big = c.reward === 'kaiju';
    F.boom(c.x, c.d, big ? 2.6 : 1.7, { hex: reward ? hex : 0x8a8d94, scorch: false });
    F.bits(c.x, 1, -c.d, big ? 24 : 14, big ? 0xffc81e : hex, 8, 0.4, 1.4); F.bits(c.x, 1, -c.d, 6, 0xc9ccd6, 8, 0.3, 1.4);
    if (reward && !big) F.ring(c.x, c.d, 4, hex, 0.5);
  };
  A.domeBreak = function (G) { const s = G.squad; for (let i = 0; i < 26; i++) { const a = i / 26 * TAU, x = s.x + Math.cos(a) * (s.hw + 1), z = -s.d + Math.sin(a) * (s.hd + 1); F.chunk(x, rand(0.5, 2), z, Math.cos(a) * 5, rand(2, 6), Math.sin(a) * 5, 0.3, 0.04, 0.26, 0x8fe4ff, 0.9); } F.ring(s.x, s.d, s.hw + 4, 0x5ad1ff, 0.45); };

  // ---------- gates and perk doors ----------

  function gateGood(g) { return g.op === 'mul' ? g.value >= 1 : g.value >= 0; }
  function gateLabel(g) { return g.op === 'mul' ? (g.value >= 1 ? '×' + g.value : '÷' + Math.round(1 / g.value)) : (g.value >= 0 ? '+' : '−') + Math.abs(g.value); }
  A.gate = function (g, delta, G) {
    const good = delta >= 0, hex = good ? 0x3aa0ff : 0xff3a3a, n = g.slim ? 7 : 26, c = lin(hex);
    g.open = 0.001;
    for (let i = 0; i < n; i++) F.emit(F.SPARK, rand(g.x0 + 0.5, g.x1 - 0.5), rand(0.2, g.slim ? 1.8 : 3.4), -g.d, rand(-2, 2), rand(0, 4), -rand(2, 13), rand(0.3, 0.7), 0.24, 0.04, c[0] * 7 + 0.3, c[1] * 7 + 0.3, c[2] * 7 + 0.3, 4, 1.5, 0, 1.2);
    if (g.slim) return;
    F.light((g.x0 + g.x1) / 2, 2, -g.d, 13, c[0] * 11, c[1] * 11, c[2] * 11, 0.35);
    F.ring(G.squad.x, G.squad.d, good ? 5 : 3.5, hex, 0.45);
    if (good && delta >= 8) F.paper(G.squad.x, 1, -G.squad.d, 16, 7);
  };
  A.refreshGate = function (g, flipped) {
    const x = (g.x0 + g.x1) / 2;
    g.pop = 0.16;
    if (!flipped) return;
    F.sparks(x, 2, -g.d, 40, 0x6ac0ff, 9, 7, 0.6); F.light(x, 2, -g.d, 14, 2, 8, 20, 0.4); F.ring(x, g.d, 4, 0x3aa0ff, 0.5); Au.powerup();
  };
  A.draft = function () { };
  A.perk = function (id, dr, G) {
    const p = BB.PERKS[id], c = lin(p.col), s = G.squad, big = p.tier >= 2;
    if (dr) { dr.open3 = 0.001; dr.taken = dr.lane; }
    for (let i = 0; i < (big ? 70 : 34); i++) F.emit(F.SPARK, s.x + rand(-1.9, 1.9), rand(0.1, 4), -s.d, rand(-3, 3), rand(1, 7), -rand(0, 14), rand(0.4, 1), 0.3, 0.04, c[0] * 7 + 0.4, c[1] * 7 + 0.4, c[2] * 7 + 0.4, 3, 1.6, 0, 1.3);
    F.light(s.x, 2.5, -s.d, big ? 26 : 15, c[0] * 16, c[1] * 16, c[2] * 16, big ? 0.8 : 0.45);
    F.ring(s.x, s.d, big ? 11 : 6, p.col, big ? 0.8 : 0.5);
    if (big) { F.paper(s.x, 1.5, -s.d, 50, 11); BB.Post.wave(s.x, 1, -s.d, 0.45, 1, 0.7); }
  };

  // ---------- special moves ----------

  A.jets = function (d) { [-3.4, 0, 3.4].forEach(function (x, i) { jets.push({ x: x, z: -d + 46 + (i === 1 ? 0 : 7), y: 11 + (i === 1 ? 0 : 0.8), t: 0 }); }); };
  A.paratroops = function (s, n) { for (let i = 0; i < Math.min(28, n); i++) { const a = i * 2.4, r = Math.sqrt(i + 0.5) * 0.62; chutes.push({ x: clamp(s.x + Math.cos(a) * r, -5.4, 5.4), z: Math.sin(a) * r - 1, t: -i * 0.012, a: rand(0, 6) }); } };
  A.allyIn = function (a) { wantRiku(); riku.root.visible = true; F.boom(a.x, a.d, 3, { hex: 0x4affc8, scorch: false }); F.dust(a.x, -a.d, 14, 9, 1.4); };
  A.allyOut = function (a) { if (riku) riku.root.visible = false; F.smoke(a.x, 3, -a.d, 16, 2.2, 0xe6fff6, 2, 1.1, 2.4); F.ring(a.x, a.d, 7, 0x4affc8, 0.5); };
  A.footfall = function (x, d, k) { F.dust(x, -d, 9 * k, 6 * k, 0.9 * k); F.ring(x, d, 3.5 * k, 0xfff0d0, 0.35); if (th.wet > 0.6) F.splash(x, 0.1, -d, 12 * k, 5, 4); };

  // ---------- the boss, as an event ----------

  A.bossIn = function () { gone = 0; landed = false; boss.u.uGone.value = 0; };
  A.enrage = function (b) { const c = BB.BIOMES[bossTheme].boss.glow; F.light(b.x, 9, -b.d + 3, 40, c[0] * 6, c[1] * 6, c[2] * 6, 1.1); BB.Post.wave(b.x, 9, -b.d, 0.6, 1.2, 0.8); F.ring(b.x, b.d, 13, BB.BIOMES[bossTheme].boss.hex, 0.8); F.sparks(b.x, 8, -b.d + 2, 70, BB.BIOMES[bossTheme].boss.hex, 15, 8, 0.9); };
  A.bossDown = function (b) {
    for (let i = 0; i < 9; i++) after(0.06 + i * 0.13, function () { F.boom(b.x + rand(-3, 3), b.d + rand(0, 5), rand(1.2, 2.3), { y: rand(3, 12) - i * 0.5, scorch: false }); });
    coins(b.x, b.d - 2, 24);
  };
  A.bossBlown = function (b) {
    const c = BB.BIOMES[bossTheme].boss, z = -b.d;
    gone = 0.001;
    A.blast(b.x, b.d + 3, 9, 'nuke');
    for (let i = 0; i < 10; i++) after(i * 0.05, function () { F.boom(b.x + rand(-6, 6), b.d + rand(-3, 10), rand(1.8, 3.4), { y: rand(0.5, 5), hex: i % 2 ? c.hex : 0xff8a2a }); });
    F.sparks(b.x, 4, z, 120, c.hex, 26, 9, 1.5); F.bits(b.x, 3, z, 40, BB.THEMES[bossTheme].lava ? 0x5a1a10 : 0x4a5f5a, 17, 0.6, 2.4);
    F.paper(b.x, 6, z, 110, 17); coins(b.x, b.d - 4, 50);
  };

  // ---------- when an attack lands ----------

  function spike(x, z, h, life, delay) { if (spikes.length > 120) spikes.shift(); spikes.push({ x: x, z: z, h: h, life: life, t: -(delay || 0), a: rand(0, 6), l: rand(-0.22, 0.22) }); }

  A.strike = function (h, G) {
    const s = G.squad, info = BB.BIOMES[bossTheme].boss, z = -h.d;
    if (h.kind === 'meteor') { F.boom(h.x, h.d, 2.3, { hex: info.hex === 0xa8f0ff ? 0x9fdcff : 0xff7a2a }); F.bits(h.x, 0.4, z, 9, 0x3a3436, 9, 0.32, 1.3); W.addShake(0.45); Au.boom(); }
    else if (h.kind === 'acid') { F.splash(h.x, 0.3, z, 14, 5, 5, 0x9dff3a); F.stamp(M.goo, h.x, z, h.r * 1.15, 0.45, 1.25, 0.08, 2.4); F.light(h.x, 1, z, 7, 2, 6, 0.6, 0.4); Au.splat(); }
    else if (h.kind === 'bolt') {
      for (let i = 0; i < 3; i++) F.arc(h.x + rand(-5, 5), 34, z - rand(0, 8), h.x, 0.1, z, 3.4, 3, 1.3, 0.26, 0.5, 1.4);
      F.boom(h.x, h.d, 1.5, { hex: 0xffe95a, smoke: false }); F.light(h.x, 3, z, 26, 16, 14, 6, 0.25); W.lightning(h.x, 40, z, 0.5); W.addShake(0.35); Au.thunder(true);
    } else if (h.kind === 'tentacle') { h.seed = rand(0, 20); F.dust(h.x, z, 12, 7, 1); F.bits(h.x, 0.2, z, 12, 0x4a4f5a, 9, 0.36, 1.2); F.ring(h.x, h.d, 4, 0xc77dff, 0.4); F.splash(h.x, 0.4, z, 14, 10, 4, 0x8f7fd0); W.addShake(0.45); Au.boom(); }
    else if (h.kind === 'beam') { Au.beam(); W.addShake(0.8); }
    else if (h.kind === 'wave') { F.splash(h.x, 1, z, 30, 9, 12); W.addShake(0.7); Au.splash(); }
    else if (h.kind === 'lane') {
      const x0 = Math.max(-5.9, h.x0), x1 = Math.min(5.9, h.x1), w = x1 - x0;
      W.addShake(0.7); Au.erupt(bossTheme);
      for (let q = -4, i = 0; q < 40; q += 2.4, i++) for (let x = x0 + 0.9; x < x1; x += 1.9) {
        const px = x + rand(-0.5, 0.5), pz = -(s.d + q + rand(-0.8, 0.8)), wait = Math.max(0, i - 2) * 0.016;
        if (bossTheme === 2) { spike(px, pz, rand(1.7, 3.6), 0.75, wait); if (i % 2) after(wait, function () { F.bits(px, 0.3, pz, 3, 0xcdefff, 7, 0.22, 0.9); F.smoke(px, 0.4, pz, 1, 0.9, 0xe6f7ff, 1.5, 0.7); }); }
        else if (bossTheme === 1) { if (i % 3 === 0) pillars.push({ x: px, z: pz, t: -wait, life: 0.6, w: rand(0.45, 0.8) }); if (i % 3 === 0) after(wait, function () { F.emit(F.FIRE, px, 0.4, pz, 0, 6, 0, 0.6, 1.3, 2.8, 1, 0.55, 0.2, -2, 1.5, 1); }); }
        else after(wait, function () { F.emit(F.FIRE, px, 0.2, pz, rand(-1, 1), rand(7, 13), rand(-1, 1), 0.75, 1.0, 2.8, 1, 0.42, 0.13, 6, 1.2, rand(-2, 2)); if (i % 2) F.sparks(px, 0.4, pz, 3, 0xff8a2a, 9, 8, 0.7); });
      }
      if (bossTheme === 2) F.stamp(M.ice, (x0 + x1) / 2, -(s.d + 4), w * 0.7, 0.3, 0.6, 0.85, 2);
      else for (let q = 0; q < 5; q++) F.stamp(M.scorch, (x0 + x1) / 2 + rand(-0.8, 0.8), -(s.d + q * 6 - 3), Math.min(3, w * 0.62), Math.random(), 0, 0, 3);
      const c = info.glow; F.light((x0 + x1) / 2, 3, -(s.d + 4), 20, c[0] * 2.4, c[1] * 2.4, c[2] * 2.4, 0.6);
    }
  };

  // ---------- the win ----------

  const SKY = [0xff5a7a, 0x5ad1ff, 0xffe066, 0x8dff7a, 0xc98bff, 0xffa24a];
  A.celebrate = function (dt, G) {
    const s = G.squad;
    party -= dt;
    if (party > 0) return;
    party = rand(0.16, 0.5);
    F.firework(rand(8, 34) * (jit(0.5) ? 1 : -1), rand(13, 27), -s.d - rand(12, 46), SKY[Math.floor(Math.random() * 6)]);
    if (jit(0.5)) F.paper(s.x + rand(-5, 5), rand(5, 8), -s.d - rand(-4, 5), 12, 4);
    Au.firework();
  };

  // ---------- drawing: squad ----------

  function drawSquad(G, dt) {
    const s = G.squad, q = C.squad, run = G.run, won = run.result === 'win' && (G.boss.blown || G.state === 'result'), menu = G.state === 'menu';
    cheerK = damp(cheerK, won ? 1 : 0, 5, dt || 0.016);
    q.u.uGait3.value.z = cheerK * 2.45;
    const vx = dt > 0 ? clamp((s.x - lastX) / dt, -30, 30) : 0;
    lastX = s.x; lean = damp(lean, vx, 9, dt);
    const r = clamp(s.speed / 9, 0, 1), over = run.spOn > 0, lit = over ? 0.12 + 0.1 * Math.sin(time * 40) : 0, st = C.squadState, cam = W.camera.position;
    for (let i = 0; i < s.soldiers.length; i++) {
      const o = s.soldiers[i], pop = o.pop < 1 ? Math.max(0.02, back(o.pop)) : 1;
      if (dt > 0) o.stride = (o.stride === undefined ? o.phase : o.stride) + dt * 13.5 * r;
      const hop = cheerK * Math.abs(Math.sin(time * 5.2 + o.phase)) * 0.42 + (o.pop < 1 ? Math.sin(o.pop * PI) * 0.7 : 0);
      let yaw = Math.atan2(lean * 0.55, -10);
      if (cheerK > 0.01) { const to = Math.atan2(cam.x - o.x, cam.z + o.d); let df = to - yaw; df -= Math.round(df / TAU) * TAU; yaw += df * cheerK * (i % 5 ? 0.9 : 0.3); }
      else if (menu) yaw += Math.sin(time * 0.4 + o.phase * 3) * 0.35;
      q.add(o.x, hop, -o.d, 1.03 * pop * (i ? 1 : 1.12), yaw, o.stride || o.phase, r, o.flash > 0 ? o.flash / 0.06 : 0, lit, 0, 0, o.pop < 1 ? (1 - o.pop) * 0.3 : 0, 1, 1, 1, st);
    }
    // the first one carries the colours
    const f = P.flag, o0 = s.soldiers[0];
    f.visible = !!o0;
    if (o0) { f.position.set(o0.x - 0.16, 0.32 + cheerK * 0.3, -o0.d + 0.22); f.rotation.set(0.16 + r * 0.1, -0.35, -lean * 0.012 + Math.sin(time * 5) * cheerK * 0.22); }
    if (th.lamp[0] > 0 && s.count > 0) F.mark(M.pool, s.x, -s.d, s.hw + 2.6, s.hd + 2.6, 0.12, 0.2, 0.34, 0.55);
    if (over && dt > 0 && jit(0.5) && s.soldiers.length > 1) { const a = s.soldiers[Math.floor(Math.random() * s.soldiers.length)], b = s.soldiers[Math.floor(Math.random() * s.soldiers.length)]; F.arc(a.x, 1.1, -a.d, b.x, 1.1, -b.d, 2.6, 2.2, 0.8, 0.1, 0.1); }
    if (over) F.shine(s.x, 1.6, -s.d, 11, 3.4, 2.9, 0.8);

    // boots on the road: dust when it is dry, spray when it is not
    sprayT -= dt;
    if (r > 0.5 && sprayT <= 0 && s.soldiers.length && !LITE) {
      sprayT = 0.05;
      const o = s.soldiers[Math.floor(Math.random() * s.soldiers.length)];
      if (th.wet > 0.6) for (let i = 0; i < 3; i++) F.emit(F.DROP, o.x, 0.06, -o.d, rand(-1, 1), rand(1, 2.4), rand(-1, 2), 0.4, 0.07, 0.04, 0.7, 0.8, 0.9, 12, 0.5, 0, 0.4);
      else F.emit(F.SMOKE, o.x, 0.12, -o.d + 0.2, rand(-0.4, 0.4), 0.4, 1, 0.55, 0.3, 0.9, 0.7, 0.68, 0.64, 0, 2, 1);
    }

    // the dome
    const up = run.shield > 0 && s.count > 0 ? 1 : 0;
    domeK = damp(domeK, up, up ? 8 : 16, dt);
    P.dome.visible = domeK > 0.02;
    if (P.dome.visible) { P.dome.position.set(s.x, 0, -s.d); P.dome.scale.set((s.hw + 1.2) * domeK, (2.0 + s.hd * 0.3) * domeK, (s.hd + 1.2) * domeK); P.domeU.uHit.value = clamp(run.shieldHit / 0.25, 0, 1); P.domeU.uGold.value = run.perks.aegis ? 1 : 0; }

    // muzzle light
    shotK = damp(shotK, Math.min(1, shots / 5), 24, dt); shots = 0;
    if (shotK > 0.05) { const k = shotK * rand(0.7, 1.2); F.shine(s.x + rand(-0.5, 0.5), 1.3, -(s.d + s.hd + 1.4), 8.5, shotCol[0] * k * 1.5, shotCol[1] * k * 1.5, shotCol[2] * k * 1.5); }
  }

  function drawBodies(dt) {
    for (let i = bodies.length - 1; i >= 0; i--) {
      const b = bodies[i];
      b.t += dt;
      if (b.t >= b.life) { bodies[i] = bodies[bodies.length - 1]; bodies.pop(); continue; }
      b.vy -= 24 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; b.tilt += b.wt * dt;
      if (b.y < 0 && b.vy < 0 && Math.abs(b.x) < 6.8) { b.y = 0; b.vy *= -0.3; b.vx *= 0.6; b.vz *= 0.6; b.wt *= 0.5; }
      const k = smooth((b.t / b.life - 0.22) / 0.78), dim = 1 - b.dead;
      if (b.type < 0) C.squad.add(b.x, b.y, b.z, b.size, b.yaw, b.ph, 0, 0, 0, k, b.tilt, 0, dim, dim, dim, b.st);
      else C.foe(b.type, 0, b.x, b.y, b.z, b.size, b.yaw, b.ph, 0, 0, 0, k, b.tilt, b.sq, dim, dim, dim, b.st);
    }
  }

  // ---------- drawing: monsters ----------

  function drawEnemies(G, dt) {
    const s = G.squad, es = G.enemies, chill = G.run.freezeT > 0;
    for (let i = 0; i < es.length; i++) {
      const e = es[i], def = BB.ENEMY[e.type], rel = e.d - s.d, still = e.frz > 0;
      if (e.dead) continue;
      const run = e.aggro && !still ? 1 : 0, near = clamp(1 - rel / 34, 0, 1);
      if (dt > 0 && !still) e.phase += dt * def.anim * (e.aggro ? (chill ? 0.35 : 1) : 0.12);
      const sc = def.scale * (e.gold ? 1.75 : 1) * (e.age < 0.3 && e.aggro && !e.far ? 0.3 + 0.7 * back(e.age / 0.3) : 1);
      if (rel > 60) e.far = 1;                                   // it did not just appear: no need to grow into view
      let yaw = Math.atan2((s.x - e.x) * near, Math.max(3, rel));
      if (e.gold) yaw = PI + Math.cos(e.age * 1.7 + e.phase) * 0.5;
      const v = 0.86 + 0.24 * ((e.phase * 7.3) % 1), cool = chill && !still;
      const st = e.gold ? C.GOLD : still ? C.FROZEN : e.burn > 0 ? C.BURNING : C.PLAIN;
      C.foe(e.type, rel, e.x, 0, -e.d, sc, yaw, e.phase, run, e.act, e.flash > 0 ? 0.2 + e.flash * 8 : e.gold ? 0.2 + 0.12 * Math.sin(time * 15) : 0, 0, 0, 0, v * (cool ? 0.7 : 1), v * (cool ? 0.9 : 1), v * (cool ? 1.2 : 1), st);
      if (e.sh > 0) C.shield.add(e.x, 0, -e.d, sc, yaw, 0, 0, 0, e.flash > 0 ? 0.15 + e.flash * 6 : 0, 0, 0, 0, 1, 1, 1, still ? C.FROZEN : C.PLAIN);
      if (e.burn > 0 && dt > 0 && jit(LITE ? 0.04 : 0.13)) F.emit(F.FIRE, e.x + rand(-0.3, 0.3), 0.8 * sc, -e.d, 0, 2.2, 0, 0.45, 0.55, 1.1, 1, 0.45, 0.15, -2, 1, rand(-2, 2));
      if (e.gold && dt > 0) { if (jit(0.6)) F.emit(F.FLARE, e.x + rand(-0.6, 0.6), rand(0.4, 1.6), -e.d, 0, 1, 0, 0.35, 0.6, 0.1, 5, 3.4, 0.8); F.shine(e.x, 1.4, -e.d, 9, 5, 3.2, 0.7); F.text('￥', e.x, 2.6 + Math.sin(time * 8) * 0.1, -e.d, 0.9, 2.8, 1.9, 0.3, 1); }
    }
  }

  // ---------- drawing: gates, doors, barrels, coins ----------

  function drawGates(G, dt) {
    const s = G.squad;
    for (let i = 0; i < G.gates.length; i++) {
      const g = G.gates[i], rel = g.d - s.d;
      if (rel < -11) continue;
      if (rel > 155) break;
      const z = -g.d, good = gateGood(g), c = good ? GOOD : BAD, l = good ? LACQ_GOOD : LACQ_BAD, x = (g.x0 + g.x1) / 2, w = g.x1 - g.x0, far = clamp((155 - rel) / 12, 0, 1);
      if (g.open) g.open = Math.min(1, g.open + dt * 2.6);
      if (g.pop > 0) g.pop -= dt;
      // the arch gets out of the camera's way as soon as the squad is through: its beam folds up, its posts sink
      const by = -rel, sink = -5 * smooth(by / 3.6), fold = 1 - smooth(by / 2.2), lost = g.used || rel > 0 ? 0 : clamp(by / 3, 0, 1), k = far * (1 - lost), hit = clamp((g.hitT || 0) / 0.12, 0, 1), open = g.open || (g.shootable ? -1 : 0);
      if (g.slim) {
        P.stubs.put(g.x0 + 0.34, sink * 0.5, z, 0.8, 1, 0.8, 0, 0, 0, l[0], l[1], l[2]); P.stubs.put(g.x1 - 0.34, sink * 0.5, z, 0.8, 1, 0.8, 0, 0, 0, l[0], l[1], l[2]);
        if (!g.used) P.pane(x, 0.05, z, w - 1.0, 1.75, c[0], c[1], c[2], k * 0.42, hit, open);      // they come in long rows: a little light each is plenty
        if (!g.used) F.text(gateLabel(g), x, 1.0, z + 0.08, 1.15, 1, 1, 1, k);
        continue;
      }
      P.posts.put(g.x0 + 0.38, sink, z, 1, 1, 1, 0, 0, 0, l[0], l[1], l[2]); P.posts.put(g.x1 - 0.38, sink, z, 1, 1, 1, 0, 0, 0, l[0], l[1], l[2]);
      if (fold > 0.02) P.beams.put(x, (1 - fold) * 4.4, z, Math.max(0.6, w - 0.5) * (0.4 + 0.6 * fold), fold, fold, 0, 0, 0, l[0] + (1 - fold) * 2, l[1] + (1 - fold) * 2, l[2] + (1 - fold) * 2);
      if (!g.used || g.open < 1) P.pane(x, 0.05, z, Math.max(0.3, w - 1.2), 3.42, c[0], c[1], c[2], k, hit, open);
      if (!g.used) {
        const grow = 1 + (g.pop > 0 ? g.pop * 1.6 : 0) + Math.sin(time * 3 + i) * 0.02;
        F.text(gateLabel(g), x, g.shootable ? 2.05 : 1.85, z + 0.1, 1.95 * grow * clamp(w / 4.4, 0.55, 1), 1, 1, 1, k);
        if (g.shootable && g.value < g.cap && rel < 70) F.text('shoot me!', x, 0.72 + Math.abs(Math.sin(time * 6)) * 0.12, z + 0.1, 0.56, 2.4, 1.7, 0.3, k);
        F.mark(M.pool, x, z + 0.4, w * 0.62, 2.3, c[0] * 0.16, c[1] * 0.16, c[2] * 0.16, k);
      }
    }
    for (let i = Math.max(0, G.draftIdx - 1); i < G.drafts.length; i++) {
      const dr = G.drafts[i], rel = dr.d - s.d, z = -dr.d;
      if (rel < -11 || !dr.opts) continue;
      if (rel > 155) break;
      const far = clamp((155 - rel) / 12, 0, 1), near = dr.open && !dr.used, sink = -5.4 * smooth(-rel / 3.6), fold = 1 - smooth(-rel / 2.2), hot = 1 - fold;
      if (dr.open3) dr.open3 = Math.min(1, dr.open3 + dt * 2.2);
      [-5.7, -2, 2, 5.7].forEach(function (x) { P.posts.put(x, sink, z, 1.12, 1.12, 1.12, 0, 0, 0, 0.72, 0.035, 0.04); });
      if (fold > 0.02) P.beams.put(0, hot * 4.8, z, 11.6 * (0.4 + 0.6 * fold), 1.12 * fold, 1.25 * fold, 0, 0, 0, 0.72 + hot * 3, 0.035 + hot * 2, 0.04 + hot);
      for (let q = 0; q < 3; q++) {
        const id = dr.opts[q], x = [-3.85, 0, 3.85][q], p = BB.PERKS[id];
        if (!p) continue;
        const c = lin(p.col), sel = near && dr.lane === q, took = dr.used && dr.taken === q, k = far * (near ? (sel ? 1.3 : 0.55) : dr.used ? 0.5 * fold : 0.95), tier = 1 + p.tier * 0.35;
        if (!took || dr.open3 < 1) P.pane(x, 0.05, z, 3.1, 3.86, c[0] * 1.7 * tier + 0.06, c[1] * 1.7 * tier + 0.06, c[2] * 1.7 * tier + 0.06, k, sel ? 0.25 + 0.15 * Math.sin(time * 9) : 0, took ? dr.open3 : 0);
        if (!dr.used) {
          F.picture('p:' + id, x, 2.05 + Math.sin(time * 2.2 + q) * 0.09, z + 0.12, (sel ? 2.75 : 2.3), far, sel ? 1.12 : near ? 0.75 : 0.95);
          F.mark(M.pool, x, z + 0.6, 2.1, 2.6, c[0] * 0.3, c[1] * 0.3, c[2] * 0.3, far);
          if (p.tier >= 1 && jit(0.05 * p.tier) && dt > 0) F.emit(F.FLARE, x + rand(-1.4, 1.4), rand(0.4, 3.6), z + 0.2, 0, 0.8, 0, 0.6, 0.6, 0.1, c[0] * 5 + 0.5, c[1] * 5 + 0.5, c[2] * 5 + 0.5);
        }
      }
    }
  }

  let cagedAt = -1;
  function drawCrates(G, dt) {
    const s = G.squad;
    cagedAt = -1;
    for (let i = Math.max(0, G.crateIdx - 3); i < G.crates.length; i++) {
      const c = G.crates[i], rel = c.d - s.d;
      if (rel > 155) break;
      if (c.dead || rel < -12) continue;
      if (c.hitT > 0) c.hitT -= dt;
      const z = -c.d, hit = clamp(c.hitT / 0.1, 0, 1), sh = hit * Math.sin(time * 90 + i) * 0.05, k = lin(LOOT[c.reward]), left = c.maxHp ? c.hp / c.maxHp : 1, flash = 1 + hit * 0.9;
      if (c.reward === 'kaiju') {
        P.cages.put(c.x + sh, 0, z, 1, 1, 1, 0, sh, sh, flash, flash, flash);
        if (riku && !G.ally) {
          cagedAt = i;
          const d = riku.drive; for (const n in d) d[n] = 0;
          d.jaw = Math.sin(time * 2.3) > 0.3 ? 1 : 0; d.pitch = d.jaw * 0.5; d.raise = Math.sin(time * 1.7) > 0.4 ? 2 : 0; d.slam = Math.sin(time * 9) > 0 ? 0.7 : 0; d.hurt = hit * 0.6;
          riku.root.visible = true; riku.root.position.set(c.x + sh, 0.4, z); riku.root.rotation.set(0, Math.sin(time * 0.7) * 0.4, 0); riku.body.scale.setScalar(0.66);
          riku.update(dt * 1.4);
        }
        F.text(BB.fmt(Math.max(1, Math.ceil(c.hp))), c.x, 5.0, z, 1.25, 1, left < 0.4 ? 0.8 : 1, left < 0.4 ? 0.3 : 1, 1, 'b:kaiju');
        F.shine(c.x, 2, z + 1, 9, 0.4, 2.2, 1.7);
        continue;
      }
      P.drums.put(c.x + sh, 0, z, 1 + hit * 0.05, 1 - hit * 0.06, 1 + hit * 0.05, sh, i * 1.3, sh, k[0] * flash + hit * 0.12, k[1] * flash + hit * 0.12, k[2] * flash + hit * 0.12);
      F.picture('b:' + c.reward, c.x + sh, 1.0, z + 1.28, 1.35);
      F.text(BB.fmt(Math.max(1, Math.ceil(c.hp))), c.x, 2.55 + hit * 0.1, z, 0.98, 1, left < 0.4 ? 0.8 : 1, left < 0.4 ? 0.3 : 1, 1);
      F.mark(M.pool, c.x, z, 2.1, 2.1, k[0] * 0.35, k[1] * 0.35, k[2] * 0.35, 1);
    }
  }

  function drawCoins(G, dt) {
    const s = G.squad, ps = G.pickups, pull = G.run.perks.coin;
    for (let i = Math.max(0, G.coinIdx - 4); i < ps.length; i++) {
      const c = ps[i], rel = c.d - s.d;
      if (rel > 95) break;
      if (c.got || rel < -10) continue;
      let x = c.x;
      if (pull && rel < 5 && rel > 0) x += (s.x - c.x) * smooth(1 - rel / 5) * 0.6;
      P.coins.put(x, 0.72 + Math.sin(time * 3 + i * 0.5) * 0.07, -c.d, 1, 1, 1, 0, time * 3.2 + i * 0.35, 0);
    }
    for (let i = flying.length - 1; i >= 0; i--) {
      const c = flying[i];
      c.t += dt;
      if (c.t < 0) continue;
      if (c.t < 0.55) { c.vy -= 24 * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt; if (c.y < 0.35) { c.y = 0.35; c.vy *= -0.5; } }
      else {
        const k = Math.min(1, dt * (5 + (c.t - 0.55) * 22));
        c.x += (s.x - c.x) * k; c.y += (1.1 - c.y) * k; c.z += (-s.d - c.z) * k;
        if (Math.abs(c.z + s.d) < 0.9 && Math.abs(c.x - s.x) < 0.9 || c.t > 2.4) { flying[i] = flying[flying.length - 1]; flying.pop(); F.emit(F.FLARE, c.x, 1.2, c.z, 0, 0, 0, 0.12, 0.9, 0.3, 4, 3, 0.7); Au.coin(); continue; }
      }
      P.coins.put(c.x, c.y, c.z, 0.85, 0.85, 0.85, c.t * 5, c.a + c.t * 11, 0);
    }
  }

  // ---------- drawing: bullets and gadgets ----------

  function drawArms(G, dt) {
    const s = G.squad, run = G.run, bs = G.bullets, z0 = -s.d;
    const pw = Math.log2(Math.max(1, run.dmgMul * run.rateMul * [1, 1.5, 1.95][run.multi - 1] * (1 + run.picks * 0.09))), to = clamp(pw * 0.72, 0, 3), i0 = Math.min(2, Math.floor(to)), fr = to - i0;
    power = to;
    const over = run.spOn > 0;
    for (let k = 0; k < 3; k++) shotCol[k] = over ? [3.4, 3, 1.1][k] : lerp(RAMP[i0][k], RAMP[i0 + 1][k], fr);
    const w = 0.17 + power * 0.03, len = (1.9 + power * 0.35) / CFG.BULLET_SPEED;
    for (let i = 0; i < bs.length; i++) {
      const b = bs[i];
      if (b.shell) { F.orb(1, b.x, b.y, -b.d, 0.34, 3, 1.9, 0.7); F.line(F.TRACER, b.x - b.vx * 0.05, b.y, -(b.d - b.vd * 0.05), b.x, b.y, -b.d, 0.26, 2.6, 1.3, 0.4); continue; }
      F.line(F.TRACER, b.x - b.vx * len, b.y, -(b.d - b.vd * len), b.x, b.y, -b.d, w, shotCol[0], shotCol[1], shotCol[2]);
    }

    // drones and jets step out of the way for the one frame that goes on the front page
    if (!G.snap) G.drones.forEach(function (q, i) {
      const y = 3.15 + Math.sin(time * 2.6 + i * 2) * 0.12, k = Math.min(1, (G.time - q.born) * 2.5), rz = -clamp((q.vx || 0) * 0.05, -0.45, 0.45), z = -q.d;
      P.drones.put(q.x, y + (1 - k) * 6, z, 1, 1, 1, -0.16, 0, rz);
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (o) { P.rotors.put(q.x + o[0] * 0.68, y + (1 - k) * 6 + 0.15 + o[0] * 0.68 * rz + o[1] * 0.1, z + o[1] * 0.64, 1, 1, 1, -0.16, 0, rz); });
      if (q.flash > 0.03) F.muzzle(q.x, y - 0.25, z - 0.9, 1, 0.85, 0.5);
    });

    G.mechs.forEach(function (m) {
      const k = Math.min(1, (G.time - m.born) * 1.6), r = clamp(s.speed / 9, 0, 1);
      if (dt > 0) m.phase += dt * 8.5 * r;
      P.mechs.add(m.x, (1 - k) * 14, -m.d, 1.12, Math.atan2(lean * 0.4, -10), m.phase, r, m.flash > 0 ? m.flash / 0.12 : 0, 0, 0, 0, 0, 1, 1, 1, 0);
      if (k > 0.97 && !m.down) { m.down = true; F.dust(m.x, -m.d, 14, 7, 1); F.ring(m.x, m.d, 4, 0xfff0d0, 0.4); W.addShake(0.4); Au.stomp(); }
      if (run.flameOn && run.perks.dragon) jetFire(m.x, 1.5, -m.d - 1.2, 15, dt);
    });

    if (run.perks.blade && s.count > 0) {
      const r = run.perks.blade, n = r + 1, size = 0.8 + (r > 2 ? 0.35 : 0);
      for (let i = 0; i < n; i++) {
        const a = run.sawA + i / n * TAU, x = s.x + Math.cos(a) * (s.hw + 1.25), z = z0 - Math.sin(a) * (s.hd + 1.25);
        P.saws.put(x, 0.72, z, size, 1, size, 0, -time * 21, 0);
        for (let q = 1; q < 5; q++) { const b = a - q * 0.12; F.line(F.LASER, s.x + Math.cos(b) * (s.hw + 1.25), 0.72, z0 - Math.sin(b) * (s.hd + 1.25), s.x + Math.cos(b + 0.12) * (s.hw + 1.25), 0.72, z0 - Math.sin(b + 0.12) * (s.hd + 1.25), 0.34, 0.5, 0.7, 1.0, 0.3 * (1 - q / 5)); }
      }
    }
    if (run.flameOn && run.perks.flame) { const range = [9, 12, 15][run.perks.flame - 1]; for (let i = 0; i < 2; i++) jetFire(s.x + rand(-1, 1) * s.hw * 0.6, 0.7, z0 - s.hd, range, dt); }

    G.rockets.forEach(function (r) {
      if (r.t < 0) return;
      const u = clamp(r.t / r.dur, 0, 1), v = 1 - u, e = u * u, at = function (q) { const w = 1 - q; return [w * w * r.x0 + 2 * w * q * r.x1 + q * q * r.tx, w * w * 1.0 + 2 * w * q * r.y1 + q * q * r.ty, -(w * w * r.d0 + 2 * w * q * r.d1 + q * q * r.td)]; };
      const p = at(u), n = at(Math.min(1, u + 0.03));
      P.rockets.aim(p[0], p[1], p[2], 1.25, n[0] - p[0], n[1] - p[1] + 1e-4, n[2] - p[2]);
      if (dt > 0) { F.emit(F.SMOKE, p[0], p[1], p[2], rand(-0.3, 0.3), rand(-0.3, 0.3), 0, 0.55, 0.28, 0.9, 0.92, 0.9, 0.88, 0, 2, 1); F.emit(F.GLOW, p[0], p[1], p[2], 0, 0, 0, 0.12, 0.9, 0.3, 5, 2.4, 0.7); }
      F.shine(p[0], p[1], p[2], 4.5, 2.6, 1.3, 0.4);
    });

    G.beams.forEach(function (q) {
      const k = Math.min(1, q.t / 0.12) * clamp((q.life - q.t) / 0.2, 0, 1), z = -q.d, wob = 1 + Math.sin(time * 60) * 0.08;
      if (q.t < 0.12) F.mark(M.ring, q.x, z, q.r * 1.3, q.r * 1.3, 2.5, 1.9, 0.8, 1, q.t / 0.24);
      F.line(F.LASER, q.x + 7, 60, z - 16, q.x, 0.05, z, q.r * 0.62 * k * wob, 3.2, 2.2, 0.8, 0.9);
      F.line(F.LASER, q.x + 7, 60, z - 16, q.x, 0.05, z, q.r * 1.5 * k, 1.3, 0.75, 0.2, 0.42);
      F.mark(M.pool, q.x, z, q.r * 1.9, q.r * 1.9, 3.6, 2.2, 0.7, k);
      F.shine(q.x, 1.6, z, 17, 10 * k, 6.6 * k, 2.4 * k);
      if (dt > 0) {
        if (jit(0.8)) F.emit(F.FIRE, q.x + rand(-1, 1) * q.r * 0.6, 0.3, z + rand(-1, 1) * q.r * 0.6, rand(-3, 3), rand(2, 6), rand(-3, 3), 0.5, 0.7, 1.6, 1, 0.62, 0.25, -2, 1.5, 1);
        F.sparks(q.x, 0.3, z, 3, 0xffd27a, 9, 8, 0.45);
        if (jit(0.12)) F.stamp(M.scorch, q.x + rand(-0.5, 0.5), z, q.r * 0.8, Math.random(), 0, 0, 3);
      }
    });

    G.fires.forEach(function (f) {
      const k = clamp((f.life - f.t) / 0.5, 0, 1), z = -f.d;
      F.mark(M.pool, f.x, z, f.r * 1.4, f.r * 1.4, 1.6, 0.5, 0.08, k * (0.8 + 0.2 * Math.sin(time * 17)));
      if (dt > 0 && jit(LITE ? 0.3 : 0.75)) { const a = rand(0, TAU), q = Math.sqrt(Math.random()) * f.r; F.emit(F.FIRE, f.x + Math.cos(a) * q, 0.2, z + Math.sin(a) * q, 0, rand(1.6, 3), 0, 0.6, 0.9, 1.5, 1, 0.42, 0.13, -1.5, 0.8, rand(-1, 1)); }
      if (k > 0.3) F.shine(f.x, 1, z, 8, 3 * k, 1.2 * k, 0.25 * k);
    });
  }
  function jetFire(x, y, z, range, dt) {
    if (dt <= 0) return;
    const life = 0.4, v = range / life * 1.75;
    for (let i = 0; i < (LITE ? 1 : 3); i++) F.emit(F.FIRE, x, y, z, rand(-1.6, 1.6), rand(-0.2, 1.4), -v * rand(0.8, 1.1), life * rand(0.8, 1.25), 0.45, 2.3, 1, 0.5, 0.17, -1.5, 3.2, rand(-3, 3));
    F.shine(x, 1.5, z - range * 0.4, range, 4, 1.8, 0.5);
  }

  function drawSpecials(G, dt) {
    const s = G.squad;
    for (let i = jets.length - 1; i >= 0; i--) {
      const j = jets[i];
      j.t += dt; j.z -= 74 * dt;
      if (!G.snap) P.jets.put(j.x * 1.5, j.y, j.z, 1.5, 1.5, 1.5, 0, PI, Math.sin(j.t * 3 + j.x) * 0.12);
      if (dt > 0) [-1, 1].forEach(function (k) { F.emit(F.SMOKE, j.x * 1.5 + k * 0.4, j.y, j.z + 3, 0, 0, 6, 0.7, 0.4, 1.3, 1, 1, 1, 0, 1, 1); F.emit(F.GLOW, j.x * 1.5 + k * 0.3, j.y, j.z + 2.8, 0, 0, 0, 0.06, 1.8, 0.8, 5, 2.6, 0.8); });
      if (j.t > 2.6) jets.splice(i, 1);
    }
    for (let i = chutes.length - 1; i >= 0; i--) {
      const c = chutes[i];
      c.t += dt;
      const k = clamp(c.t / 0.95, 0, 1), y = 24 * (1 - k) * (1 - k * 0.35), z = -s.d + c.z;
      if (k >= 1) { chutes.splice(i, 1); F.dust(c.x, z, 2, 3, 0.4); continue; }
      P.chutes.put(c.x, y, z, 1.05, 1.05, 1.05, Math.sin(time * 3 + c.a) * 0.12, c.a, Math.cos(time * 2.6 + c.a) * 0.12);
      C.squad.add(c.x, y, z, 1.03, PI, c.a, 0.25, 0, 0, 0, 0, 0, 1, 1, 1, C.squadState);
    }
    const a = G.ally;
    if (a) {
      wantRiku();
      const d = riku.drive; for (const n in d) d[n] = 0;
      const air = a.air > 0, u = air ? 1 - a.air / a.drop : 0, sq = air ? 1.14 : 1 - 0.3 * Math.sin(PI * clamp(a.t / 0.3, 0, 1)), S = riku.spec.scale;      // long on the way down, flat for a moment as he lands
      d.walk = air ? 0 : 1; d.raise = air ? 2 : 0; d.jaw = a.roar > 0 ? 1 : 0.35; d.pitch = a.roar > 0 ? 0.6 : -0.1; d.crouch = 0.3; d.rage = 0.3;
      riku.root.visible = true; riku.body.scale.set(S / Math.sqrt(sq), S * sq, S / Math.sqrt(sq)); riku.root.position.set(a.x, air ? 34 * (1 - u * u) : 0, -a.d); riku.root.rotation.set(0, PI + Math.cos(a.t * 2.2) * -0.28, 0);
      riku.update(dt * 2.5);
    } else if (riku && cagedAt < 0) riku.root.visible = false;
  }

  // ---------- drawing: danger ----------

  function drawHazards(G, dt) {
    const s = G.squad, b = G.boss, info = BB.BIOMES[bossTheme].boss, glow = info.glow, D = DANGER;
    P.wave(0, 0, 0, 0);
    G.hazards.forEach(function (h) {
      const k = clamp(h.t / h.warn, 0, 1), z = -h.d, lateT = h.t - h.warn;
      if (h.kind === 'wave') {
        const grow = lateT < 0 ? smooth(k) * 0.55 : Math.min(1, 0.55 + lateT * 1.6);
        P.wave(h.d, h.x, h.gap - 0.3, grow);
        const front = Math.min(h.d, b.d - 3), from = s.d - 7;
        if (h.d > s.d - 2 && front > from) F.mark(M.lane, h.x, -(from + front) / 2, h.gap - 0.25, (front - from) / 2, 0.3, 2.6, 1.6, 0.95);
        if (dt > 0) for (let i = 0; i < (LITE ? 3 : 9); i++) {
          const x = rand(-6.8, 6.8); if (Math.abs(x - h.x) < h.gap + 0.4) continue;
          F.emit(jit(0.5) ? F.DROP : F.SMOKE, x, 4.4 * grow, z + 1.6, rand(-1, 1), rand(1, 5), rand(0, 5), 0.7, jit(0.5) ? 0.3 : 0.9, 1.4, 0.86, 0.95, 1, 12, 0.6, 1, 0);
        }
        return;
      }
      if (h.kind === 'beam') {
        const cx = h.side * 3.15, d1 = Math.min(b.d - 3, s.d + 46), d0 = s.d - 9;
        if (lateT < 0) {
          F.mark(M.rect, cx, -(d0 + d1) / 2, 3.0, (d1 - d0) / 2, D[0], D[1], D[2], 0.9, k);
          const m = boss.mouth, q = 0.4 + k * 1.5, w = 1 + Math.sin(time * 50) * 0.12;
          F.orb(1, m.x, m.y, m.z + 0.5, q * w, glow[0] * 1.6 + 0.4, glow[1] * 1.6 + 0.4, glow[2] * 1.6 + 0.4); F.orb(2, m.x, m.y, m.z + 0.6, q * 3.4, glow[0], glow[1], glow[2]); F.shine(m.x, m.y, m.z + 2, 20, glow[0] * 2.4 * k, glow[1] * 2.4 * k, glow[2] * 2.4 * k);
          if (dt > 0) for (let i = 0; i < 2; i++) { const a = rand(0, TAU), r = rand(3, 6); F.emit(F.SPARK, m.x + Math.cos(a) * r, m.y + Math.sin(a) * r, m.z + 1, -Math.cos(a) * r * 2.6, -Math.sin(a) * r * 2.6, 0, 0.36, 0.22, 0.05, glow[0] * 3 + 0.3, glow[1] * 3 + 0.3, glow[2] * 3 + 0.3, 0, 0, 0, 1); }
        } else {
          const u = clamp(lateT / h.live, 0, 1), m = boss.mouth, d = lerp(b.d - 7, s.d - 8, smooth(u)), x = cx + Math.sin(u * 13) * 1.7, w = (1 - Math.pow(u, 8)) * (1.5 + Math.sin(time * 70) * 0.15);
          F.line(F.BREATH, m.x, m.y, m.z, x, 0.1, -d, w, glow[0] * 0.62 + 0.06, glow[1] * 0.62 + 0.06, glow[2] * 0.62 + 0.06, 1);
          F.line(F.LASER, m.x, m.y, m.z, x, 0.1, -d, w * 0.34, glow[0] * 0.6 + 0.9, glow[1] * 0.6 + 0.9, glow[2] * 0.6 + 0.9, 0.9);
          F.orb(2, x, 0.8, -d, 4.2, glow[0] * 0.7, glow[1] * 0.7, glow[2] * 0.7); F.orb(1, m.x, m.y, m.z + 0.4, 1.2, glow[0] * 0.7 + 0.9, glow[1] * 0.7 + 0.9, glow[2] * 0.7 + 0.9);
          F.shine(x, 2, -d, 20, glow[0] * 2.6, glow[1] * 2.6, glow[2] * 2.6); F.shine(m.x, m.y - 1, m.z + 3, 18, glow[0] * 1.6, glow[1] * 1.6, glow[2] * 1.6);
          if (dt > 0) { F.stamp(M.scorch, x, -d, 2.3, Math.random(), 0, 0, 3.5); for (let i = 0; i < 4; i++) F.emit(F.FIRE, x + rand(-1, 1), 0.4, -d + rand(-1, 1), rand(-4, 4), rand(4, 10), rand(-2, 6), 0.6, 1, 2.8, clamp(glow[0], 0.1, 1), clamp(glow[1] * 0.6, 0.1, 1), clamp(glow[2] * 0.5, 0.05, 1), -1, 2, rand(-2, 2)); F.sparks(x, 0.5, -d, 9, info.hex, 14, 9, 0.6); }
        }
        return;
      }
      if (h.kind === 'lane') {
        if (h.done || h.t < h.wait) return;
        const x0 = Math.max(-6.1, h.x0), x1 = Math.min(6.1, h.x1), q = clamp((h.t - h.wait) / (h.warn - h.wait), 0, 1);
        F.mark(M.rect, (x0 + x1) / 2, -(h.d0 + h.d1) / 2, (x1 - x0) / 2, (h.d1 - h.d0) / 2, D[0], D[1], D[2], 0.95, q);
        if (dt > 0 && jit(0.4)) { const px = rand(x0, x1), pz = -(s.d + rand(-3, 24)); if (bossTheme === 2) F.smoke(px, 0.2, pz, 1, 0.5, 0xe6f7ff, 1, 0.6); else F.sparks(px, 0.1, pz, 2, 0xff8a2a, 5, 6, 0.5); }
        return;
      }
      // the round ones
      if (!h.done) {
        const c = h.kind === 'acid' ? [0.9, 2.6, 0.25] : D;
        F.mark(M.circle, h.x, z, h.r, h.r, c[0], c[1], c[2], 0.95, k);
      }
      if (h.kind === 'meteor' && !h.done) {
        const f = 1.35, u = 1 - (h.warn - h.t) / f;
        if (u > 0) {
          const x = lerp(h.x0, h.x, u), y = lerp(h.y0, 0.4, u * u) + Math.sin(u * PI) * 5.5, zz = -lerp(h.d0, h.d, u), ice = bossTheme === 2, c = ice ? [0.25, 0.9, 1.7] : [1.8, 0.5, 0.08];
          F.orb(0, x, y, zz, 1.6, c[0], c[1], c[2]); F.orb(2, x, y, zz, 3.4, c[0] * 0.22, c[1] * 0.22, c[2] * 0.22); F.shine(x, y, zz, 13, c[0] * 1.8, c[1] * 1.8, c[2] * 1.8);
          if (dt > 0) { F.emit(F.FIRE, x, y, zz, rand(-1, 1), rand(0, 2), rand(-1, 1), 0.55, 1.7, 0.8, clamp(c[0], 0, 1), c[1] * 0.42, c[2] * 0.5, 0, 1, rand(-2, 2)); if (jit(0.5)) F.emit(F.SMOKE, x, y, zz, 0, 1, 0, 0.9, 1, 2.2, 0.16, 0.14, 0.14, 0, 1, 1); }
        } else if (u > -0.25) { const m = boss.mouth, q = 1 + u * 4; F.orb(0, m.x, m.y, m.z + 0.5, 1.4 * q, 1.8, 0.5, 0.08); }
      }
      if (h.kind === 'acid' && !h.done) { const x = lerp(h.x0, h.x, k), y = lerp(h.y0, 0.2, k) + Math.sin(k * PI) * 4.6, zz = -lerp(h.d0, h.d, k); F.orb(1, x, y, zz, 0.55, 0.75, 1.9, 0.2); F.shine(x, y, zz, 5, 0.8, 2.6, 0.2); if (dt > 0) F.emit(F.DROP, x, y, zz, rand(-1, 1), rand(-1, 1), 0, 0.4, 0.22, 0.05, 0.6, 1.5, 0.15, 9, 0.5); }
      if (h.kind === 'tentacle') {
        if (h.done) { const g = smooth(lateT / 0.13) * (1 - smooth((lateT - 0.42) / 0.26)); P.arms.put(h.x, -0.6, z, 0.95, 7.6 * g, h.seed || 0, 1.6, g); }
        else if (dt > 0 && jit(0.4)) F.bits(h.x + rand(-1, 1), 0.1, z + rand(-1, 1), 1, 0x4a4f5a, 3, 0.16, 0.5);
      }
      if (h.kind === 'bolt' && !h.done && k > 0.55 && dt > 0 && jit(0.5)) F.arc(h.x + rand(-1, 1), 0.1, z + rand(-1, 1), h.x + rand(-1, 1), rand(1, 3), z + rand(-1, 1), 2.4, 2.1, 0.8, 0.07, 0.1);
    });

    for (let i = spikes.length - 1; i >= 0; i--) {
      const p = spikes[i];
      p.t += dt;
      if (p.t > p.life) { spikes.splice(i, 1); continue; }
      if (p.t < 0) continue;
      const k = smooth(p.t / 0.09) * (1 - smooth((p.t - p.life + 0.22) / 0.22));
      P.crystals.put(p.x, -0.2, p.z, 0.75 + p.h * 0.16, p.h * k, 0.75 + p.h * 0.16, p.l, p.a, p.l * 1.3, 1, 1, 1);
    }
    for (let i = pillars.length - 1; i >= 0; i--) {
      const p = pillars[i];
      p.t += dt;
      if (p.t > p.life) { pillars.splice(i, 1); continue; }
      if (p.t < 0) continue;
      const k = Math.min(1, p.t / 0.06) * (1 - smooth(p.t / p.life));
      F.line(F.LASER, p.x + 3, 46, p.z - 10, p.x, 0, p.z, p.w * k, 1.9, 0.72, 0.1, 0.6);
      F.mark(M.pool, p.x, p.z, 1.7, 1.7, 1.7, 0.6, 0.08, k);
    }
  }

  // ---------- drawing: the kaiju ----------

  function drawBoss(G, dt, raw) {
    const b = G.boss, s = G.squad, r = boss, d = r.drive, u = r.u, root = r.root, L = G.level, info = BB.BIOMES[bossTheme].boss;
    const step = G.cine > 0 ? raw : dt;
    for (const k in d) d[k] = 0;
    u.uFlash.value = 0;
    root.visible = true;

    if (!b.active && !b.dead) {
      // Not yet: it stands in the sea up ahead, far bigger than life in the haze, watching. The menu uses
      // the same pose, close by. Before the fight it dives.
      const menu = G.state === 'menu', left = L.length - s.d, side = L.level % 2 ? 1 : -1, dive = menu ? 0 : smooth((34 - left) / 22), prog = clamp(s.d / L.length, 0, 1);
      const ahead = menu ? 66 : lerp(178, 128, prog), tall = W.camera.aspect < 0.8;
      r.body.scale.setScalar(r.spec.scale * (menu ? (tall ? 2.6 : 3.1) : 2.7));
      root.position.set(menu ? (tall ? 15 : 25) : side * lerp(46, 34, prog), -13 - dive * 60 + Math.sin(time * 0.6) * 0.5, -s.d - ahead);
      root.rotation.y = menu ? -0.42 : -side * 0.32;
      const roar = (time * 0.085 + 0.3) % 1;
      if (roar < 0.13) { d.jaw = 1; d.pitch = 0.8; d.charge = 0.7; }
      d.yaw = Math.sin(time * 0.3) * 0.18; d.walk = menu ? 0 : 0.35;
      r.update(step * 0.7);
      u.uEye.value = 9; u.uHeat.value = 0.35;
      root.visible = dive < 1;
      return;
    }

    r.body.scale.setScalar(r.spec.scale);
    let x = b.x, y = 0, yaw = 0;
    if (b.rise < 1) {
      // out of the sea, then on to the bridge in one leap
      const side = L.level % 2 ? 1 : -1, k = b.rise, up = smooth(k / 0.5), over = smooth((k - 0.52) / 0.48);
      x = lerp(side * 17, b.x, over); y = lerp(lerp(-26, -5.5, up), 0, over) + Math.sin(over * PI) * 8; yaw = -side * 0.8 * (1 - over);
      d.raise = 2; d.jaw = 1; d.pitch = 0.2;
      if (raw > 0 && k < 0.6) for (let i = 0; i < (LITE ? 4 : 12); i++) F.splash(x + rand(-3, 3), BB.Sea.Y + 1, -b.d + rand(-3, 3), 1.6, rand(9, 22), 9);
      if (raw > 0) for (let i = 0; i < 5; i++) F.emit(F.DROP, x + rand(-3, 3), y + rand(3, 14), -b.d + rand(-1.5, 2), rand(-1, 1), -2, rand(0, 2), 0.8, 0.22, 0.1, 0.8, 0.92, 1, 20, 0.2, 0, 0.7);
    } else if (!landed) {
      landed = true;
      F.dust(b.x, -b.d, 34, 15, 2); F.ring(b.x, b.d, 14, info.hex, 0.7); F.bits(b.x, 0.4, -b.d, 26, 0x5a6068, 13, 0.42, 1.7); BB.Post.wave(b.x, 0.5, -b.d, 0.7, 1.2, 0.8); W.addShake(1.1); Au.stomp(); Au.boom();
      F.splash(b.x, 0.3, -b.d, 40, 11, 9);
    }

    const act = b.act, h = G.hazards, frz = G.run.freezeT > 0;
    if (b.rise >= 1) {
      d.rage = b.rage; d.walk = b.walking && s.count > 0 ? 1 : 0;
      yaw = clamp((s.x - b.x) * 0.05, -0.3, 0.3);
      if (b.roar > 0) { d.jaw = 1; d.pitch = G.cine > 0 ? 0.1 : 0.45; d.raise = 0; }        // in close-up it roars at the camera, not at the sky
      if (act) {
        const k = act.t / act.dur;
        if (act.kind === 'beam') {
          const q = h.filter(function (o) { return o.kind === 'beam'; })[0];
          if (q) { const c = clamp(q.t / q.warn, 0, 1); d.charge = c; d.jaw = c > 0.35 ? 0.6 : 0; d.pitch = lerp(0.7, -0.15, smooth(c * 1.4)); d.yaw = q.side * 0.3; d.crouch = c * 0.4; if (q.done) { d.fire = 1; d.pitch = -0.7; d.yaw = q.side * 0.34; d.charge = 1; } }
        } else if (act.kind === 'volley') { d.charge = 0.8; d.pitch = 0.75; d.jaw = Math.sin(act.t * 11) > -0.2 ? 1 : 0.4; }
        else if (act.kind === 'wave') { d.raise = act.t < 1.0 ? 2 : 0; d.slam = act.t > 0.8 ? 1 : 0; d.crouch = act.t > 0.8 ? 0.8 : 0; d.jaw = 1; }
        else if (act.kind === 'tentacles') { d.raise = 2; d.slam = (act.t % 0.85) > 0.6 ? 0.6 : 0; d.charge = 0.7; d.jaw = 0.8; d.pitch = 0.3; }
        else if (act.kind === 'chase') { d.pitch = 0.9; d.jaw = 1; d.charge = 1; d.raise = 2; if (dt > 0 && jit(0.35)) F.arc(b.x + rand(-2, 2), rand(9, 14), -b.d, b.x + rand(-9, 9), rand(20, 32), -b.d - 6, 2.8, 2.4, 0.9, 0.14, 0.3); }
        else { d.raise = k < 0.5 ? 2 : 0; d.slam = k > 0.4 ? 1 : 0; d.crouch = k > 0.45 ? 0.7 : 0; d.charge = Math.min(1, k * 2); d.jaw = 0.8; }
      } else if (b.weakT > 0 && !b.dead) {
        d.stagger = 1; d.crouch = 0.75; d.jaw = 0.35; d.pitch = -0.55;
        for (let i = 0; i < 5; i++) { const a = time * 3.4 + i / 5 * TAU; F.picture('star', b.x + Math.cos(a) * 2.7, 14.4 + Math.sin(a * 2) * 0.25, -b.d + 2.4 + Math.sin(a) * 1.4, 1.25, 1, 1.25); }
      } else if (b.near && b.stompT < 0.5) d.stomp = -(b.stompN || 1);
      if (b.stagger > 0) { d.stagger = 1; d.hurt = 0.6; }
      u.uFlash.value = 0;
    }
    if (b.dead) { d.walk = d.raise = d.charge = 0; d.jaw = 1; d.pitch = 0.7; d.hurt = b.deadT < 0.4 ? 1 : 0; d.fall = smooth(b.deadT / 1.5); }
    if (gone > 0) gone = Math.min(1, gone + raw * 0.75);
    root.visible = gone < 1;
    root.position.set(x, y, -b.d); root.rotation.y = damp(root.rotation.y, yaw, b.rise < 1 ? 30 : 3, step);
    r.update(frz ? step * 0.45 : step);
    if (b.flash > 0) u.uFlash.value = b.weakT > 0 ? 0.15 : 0.1;
    u.uWound.value = damp(u.uWound.value, b.dead ? 1 : Math.pow(1 - b.hp / b.maxHp, 1.4) * 0.85, 3, step);
    u.uGone.value = gone;
    u.uCold.value.w = damp(u.uCold.value.w, frz ? 0.75 : 0, 4, dt);
    if (!b.dead) F.shine(b.x, 5, -b.d + 6, 16, info.glow[0] * (0.5 + b.rage), info.glow[1] * (0.5 + b.rage), info.glow[2] * (0.5 + b.rage));
    if (b.enraged && !b.dead && dt > 0 && jit(0.3)) F.emit(F.SMOKE, b.x + rand(-2, 2), rand(9, 13), -b.d - 1, 0, 3, 0, 1.2, 1, 3, 0.2, 0.18, 0.18, 0, 1, 1);
  }

  // ---------- one frame ----------

  // dt = simulated time, which may crawl or stand still; raw = time on the clock
  A.sync = function (G, dt, raw) {
    if (raw === undefined) raw = dt;
    time += G.state === 'paused' ? 0 : Math.max(dt, raw * 0.35);       // spinning coins and the like never quite stop
    kills = 0;
    for (let i = todo.length - 1; i >= 0; i--) { const t = todo[i]; t.t -= G.cine > 0 ? raw : dt; if (t.t <= 0) { todo.splice(i, 1); t.fn(); } }
    C.begin(); P.begin();
    drawSquad(G, dt);
    drawEnemies(G, dt);
    drawBodies(dt);
    drawGates(G, dt);
    drawCrates(G, dt);
    drawCoins(G, dt);
    drawArms(G, dt);
    drawSpecials(G, dt);
    drawBoss(G, dt, raw);
    drawHazards(G, dt);
    C.end(); P.end();
    F.update(G.cine > 0 ? raw : dt);
  };
})(window.BB);
