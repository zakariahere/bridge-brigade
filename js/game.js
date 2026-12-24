// The simulation: squad, bullets, monsters, gates, perks, the ally kaiju and the boss.
// Positions are (x, d): x across the bridge, d = distance along it. No three.js in here: whatever
// should be seen or heard is announced to actors.js (A), ui.js (UI) and audio.js (Au).
(function (BB) {
  'use strict';

  const CFG = BB.CFG, rand = BB.rand, clamp = BB.clamp;
  const A = BB.Actors, UI = BB.UI, Au = BB.Audio, W = BB.World;
  const G = BB.Game = {
    state: 'boot',      // boot | menu | playing | paused | ending | wipe | result
    mode: 'campaign',   // campaign | endless | daily
    sel: 1,             // the level picked on the menu (1..highest unlocked)
    time: 0, timeScale: 1,
    slow: 1,            // eased towards 0.3 on the way to a set of perk doors, so there is time to read them
    cine: 0,            // seconds left of the boss's entrance: the world crawls while the camera visits it
    cut: 0,             // seconds left of a special move's cut-in
    stopT: 0,           // hit-stop: a few frames of near-freeze that give big impacts their weight
    level: null, stats: null, squad: null, run: null,
    enemies: [], bullets: [], gates: [], crates: [], drafts: [], pickups: [],
    booms: [], hazards: [], drones: [], mechs: [], rockets: [], beams: [], fires: [],
    pending: [], pendingIdx: 0, gateIdx: 0, crateIdx: 0, scaleIdx: 0, draftIdx: 0, coinIdx: 0, goldIdx: 0,
    boss: null, ally: null
  };

  const GOLDEN = Math.PI * (3 - Math.sqrt(5));
  const MULTI = [[0], [-0.05, 0.05], [-0.09, 0, 0.09]];   // bullet fan angles per multi-shot level
  const MULTI_DMG = [1, 0.75, 0.65];                      // per-bullet damage, so 2 shots = x1.5, 3 = x1.95
  const COMBO_TIERS = [12, 35, 80, 160];                  // kills in a row for +10% / +20% / +30% / +40% kill coins
  const COMBO_BONUS = 0.1;
  const COMBO_HOLD = G.COMBO_HOLD = 3.2;                  // seconds without a kill before the streak is gone
  const STAR2 = 0.45, STAR3 = 0.8;                        // share of your peak squad still standing at the end
  const BOSS_R = G.BOSS_R = 3.5;                          // half the width of a kaiju
  const DOOR = 16;                                        // how far ahead of the perk doors time starts to slow
  const bulletPool = [];

  function hitstop(t) { G.stopT = Math.max(G.stopT, t); }
  function has(id) { return G.run.perks[id] || 0; }
  function tally(k, n) { const t = G.run.tally; t[k] = (t[k] || 0) + (n === undefined ? 1 : n); }
  const pick3 = function (arr, rank) { return arr[clamp(rank, 1, arr.length) - 1]; };

  // ---------- starting and stopping ----------

  let promised = null;            // the endless bridge shown behind the menu is the one you get when you press Play
  function newRun(mode) {
    const daily = mode === 'daily' ? BB.daily(BB.today()) : null, was = promised && promised.mode === mode ? promised : null;
    G.mode = mode;
    G.stats = BB.stats(BB.Save.data);
    G.run = {
      mode: mode, daily: daily, mods: daily ? daily.mods : {}, seed: daily ? daily.seed : was ? was.seed : 1 + Math.floor(Math.random() * 1e9),
      stage: 1, metres: 0, theme0: daily ? daily.theme : was ? was.theme0 : Math.floor(Math.random() * 6),
      dmgMul: 1, rateMul: 1, multi: 1, kills: 0, coins: 0, lost: 0, peak: 0, t: 0, endT: 0, result: null,
      combo: 0, comboT: 0, tier: 0, bestCombo: 0,
      shield: 0, shieldHit: 0, freezeT: 0, domeT: 0,
      perks: {}, picks: 0, cd: {}, medK: 0, windUsed: false, sawA: 0, flameOn: false,
      sp: 0, spOn: 0, bombs: null, drop: null, lastStand: false, tally: {}, told: {}
    };
    if (G.run.mods.dmg) G.run.dmgMul = G.run.mods.dmg;
    if (daily) { const r = BB.mulberry32(daily.seed); G.run.rnd = r; } else G.run.rnd = Math.random;
    G.drones.length = G.mechs.length = 0;
    G.squad = { x: 0, tx: 0, d: 0, count: 0, speed: 0, moving: false, side: 0, squeeze: 1, baseHw: 1, baseHd: 1, hw: 1, hd: 1, soldiers: [] };
    G.time = 0;
  }

  function stageLevel() {
    const run = G.run;
    if (run.mode === 'campaign') return BB.makeLevel(G.sel);
    const n = run.stage;
    return BB.makeLevel(2 + (n - 1) * 2.7 + (n - 1) * (n - 1) * 0.1, {
      seed: run.seed + n * 977, est: Math.max(n === 1 ? G.stats.squad + (run.mods.squad || 0) : 8, G.squad.count), power: 1 + BB.TUNE.perk * run.picks,
      theme: (run.theme0 + n - 1) % BB.BIOMES.length, segs: 5 + Math.min(3, Math.floor(n / 2)), mods: run.mods
    });
  }

  function loadStage(L) {
    const s = G.squad;
    G.level = L;
    ['enemies', 'bullets', 'booms', 'hazards', 'rockets', 'beams', 'fires'].forEach(function (k) { G[k].length = 0; });
    G.gates = L.gates.map(function (g) { return Object.assign({ used: false, acc: 0, view: null }, g); });
    G.crates = L.crates.map(function (c) { return Object.assign({ dead: false, hitT: 0, view: null }, c); });
    G.drafts = L.drafts.map(function (q) { return { d: q.d, opts: null, open: false, used: false, seen: 0, held: 0, lane: 1 }; });
    G.pickups = L.coins.map(function (c) { return { d: c.d, x: c.x, got: false }; });
    G.pending = L.enemies;
    G.pendingIdx = G.gateIdx = G.crateIdx = G.scaleIdx = G.draftIdx = G.coinIdx = G.goldIdx = 0;
    G.boss = {
      x: 0, d: L.boss.d, hp: L.boss.hp, maxHp: L.boss.hp, tough: 1, active: false, dead: false, deadT: 0, blown: false, rise: 0,
      flash: 0, flashCd: 0, roar: 0, walking: false, spawnT: 3, stompT: 0.6, atkT: 2.6, atkN: 0, act: null, weakT: 0, chase: 0, chaseT: 0, enraged: false, rage: 0, numT: 0, numD: 0
    };
    G.ally = null;
    G.timeScale = G.slow = 1;
    G.cine = G.stopT = G.cut = 0;
    s.x = s.tx = s.d = s.speed = s.side = 0; s.moving = false;
    s.soldiers.forEach(function (o) { o.x = o.ox; o.d = o.od; });
    G.drones.forEach(function (q, i) { q.x = i * 2 - 2; q.d = 2; });
    G.run.bombs = G.run.drop = null;
    W.buildLevel(L);
    A.buildLevel(G);
    W.snapCamera(0, 0);
  }

  // The bridge as it looks behind the menu: the chosen level with the squad waiting at its start.
  G.setup = function (n, mode) {
    promised = null;
    newRun(mode || 'campaign');
    promised = { mode: G.mode, seed: G.run.seed, theme0: G.run.theme0 };
    G.sel = n;
    setCount(G.stats.squad + 8, true);
    loadStage(stageLevel());
  };

  G.toMenu = function () {
    if (G.state === 'boot') G.sel = BB.Save.data.level;
    G.setup(clamp(G.sel, 1, BB.Save.data.level), G.mode);
    G.state = 'menu';
    W.shot('menu', null, 0);
    Au.setMood('menu');
    UI.showMenu();
  };
  G.start = function () {
    G.sel = clamp(G.sel, 1, BB.Save.data.level);
    newRun(G.mode);
    promised = null;
    setCount(G.stats.squad + (G.run.mods.squad || 0), true);
    loadStage(stageLevel());
    G.state = 'playing';
    BB.Save.data.runs++;
    W.shot('menu', null, 0);
    W.shot('play', null, 1.4);   // the camera swoops from the menu's hero shot up to the chase view
    Au.setMood('run', G.level.theme);
    UI.showHUD(G);
    UI.place(G);
  };
  G.setMode = function (id) {
    if (G.state !== 'menu' || id === G.mode) return;
    G.setup(G.sel, id);
    W.shot('menu', null, 0);
    UI.refreshMenu();
  };
  // Menu level picker: any unlocked level can be replayed (for stars, coins or just the scenery).
  G.select = function (delta) {
    if (G.state !== 'menu' || G.mode !== 'campaign') return;
    const n = clamp(G.sel + delta, 1, BB.Save.data.level);
    if (n === G.sel) return;
    G.setup(n);
    W.shot('menu', null, 0);
    UI.refreshMenu();
  };
  G.pause = function () { if (G.state === 'playing') { G.state = 'paused'; UI.showPause(true); } };
  G.resume = function () { if (G.state === 'paused') { G.state = 'playing'; UI.showPause(false); } };
  G.metres = function () { return Math.floor(G.run.metres + G.squad.d); };

  // Called after buying an upgrade on the menu so the idle squad reflects it immediately.
  G.refreshStats = function () {
    G.stats = BB.stats(BB.Save.data);
    if (G.state === 'menu') setCount(G.stats.squad + 8, false);
  };

  // Shown once ever, the first time something new turns up.
  function tip(id, text) {
    const t = BB.Save.data.tips;
    if (t[id]) return;
    t[id] = 1;
    UI.tip(text);
  }

  // ---------- squad ----------

  // Sunflower-seed packing: soldier i sits at radius ~sqrt(i) and angle i * golden angle.
  // It stays a tight, evenly spaced blob at any head-count, and adding one never moves the rest.
  const PACK_X = 0.33, PACK_D = 0.4;
  function slotOf(i, o) {
    const r = Math.sqrt(i + 0.35) + (i ? 0.35 : 0), a = i * GOLDEN;
    o.ox = Math.cos(a) * r * PACK_X;
    o.od = Math.sin(a) * r * PACK_D;
  }

  function setCount(n, silent, how) {
    const s = G.squad;
    n = Math.max(0, Math.min(9999, Math.round(n)));
    s.count = n;
    const vis = Math.min(n, CFG.MAX_VISUAL);
    while (s.soldiers.length > vis) {
      const gone = s.soldiers.pop();
      if (!silent) A.fallen(gone.x, gone.d, how);
    }
    while (s.soldiers.length < vis) {
      const o = { ox: 0, od: 0, x: 0, d: 0, phase: Math.random() * 6.283, pop: silent ? 1 : 0, cd: Math.random() * 0.5, flash: 0, air: 0 };
      slotOf(s.soldiers.length, o);
      o.x = s.x + o.ox * s.squeeze;
      o.d = s.d + o.od / s.squeeze;
      s.soldiers.push(o);
    }
    const r = Math.sqrt(Math.max(1, vis));
    s.baseHw = PACK_X * r + 0.32;
    s.baseHd = PACK_D * r + 0.32;
    if (G.run) G.run.peak = Math.max(G.run.peak, n);
  }

  function dividerAt(a, b) {
    const dv = G.level.dividers;
    for (let i = 0; i < dv.length; i++) if (dv[i].d0 < b && dv[i].d1 > a) return true;
    return false;
  }

  function addCoins(n) {
    n *= G.stats.income * (1 + 0.35 * Math.min(2, has('coin')) + (has('coin') > 2 ? 0.3 : 0)) * (G.run.mods.coins || 1);
    if (G.run.mode !== 'campaign') n *= 0.6;          // these go on for much longer
    G.run.coins += n;
    return n;
  }

  // Every rewarded kill extends the streak. Past each tier the kill coins pay out a little more,
  // so mowing through a horde without a pause is worth more than picking it apart.
  function addKill(coin) {
    const run = G.run;
    run.kills++;
    run.combo++;
    run.comboT = COMBO_HOLD;
    if (run.combo > run.bestCombo) run.bestCombo = run.combo;
    if (run.tier < COMBO_TIERS.length && run.combo >= COMBO_TIERS[run.tier]) {
      run.tier++;
      Au.combo(run.tier);
      UI.comboTier(run.tier);
    }
    addCoins(coin * (1 + run.tier * COMBO_BONUS));
    charge(2.7 / Math.max(60, G.level.enemies.length + 60) * (1 + run.tier * 0.1));
    if (has('medic') && ++run.medK >= pick3([20, 14, 9], has('medic'))) { run.medK = 0; recruit(1); }
  }

  function recruit(n) {
    const s = G.squad;
    setCount(s.count + n, false);
    A.joined(s.x, s.d, n);
    UI.pulse();
    Au.plus();
  }

  // Adaptive difficulty. The generator sized each encounter for an expected squad (`est`). If the
  // real squad is bigger or smaller, toughness follows it part of the way (exponent < 1), so
  // growing still pays off but a runaway squad cannot trivialise the rest of the level. Only
  // head-count is compared: bought upgrades and in-run power-ups keep their full value.
  function toughness(est, power, lo, hi) {
    return clamp(Math.pow(Math.max(1, G.squad.count) / Math.max(1, est), power), lo, hi);
  }

  function hurtSquad(n, armored, how) {
    const s = G.squad, run = G.run;
    if (s.count <= 0) return;
    n = Math.round(n * (run.mods.frail || 1));
    let lost = 0;
    if (armored) { for (let i = 0; i < n; i++) if (Math.random() >= G.stats.armor) lost++; }
    else lost = n;
    if (!lost) { A.say('Block', s.x, s.d, 'cool'); return; }
    if (run.shield > 0) {   // the energy dome soaks up casualties one for one until it is spent
      const soak = Math.min(run.shield, lost);
      run.shield -= soak;
      lost -= soak;
      run.shieldHit = 0.25;
      run.domeT = pick3([9, 7, 5], has('dome') || 1);
      Au.shieldHit();
      if (has('aegis') && (run.cd.aegis || 0) <= 0) {
        run.cd.aegis = 0.35;
        A.nova(s.x, s.d, 6.5, 'aegis');
        around(s.x, s.d, 6.5 + s.hd * 0.5, function (e) { hurtEnemy(e, volley(0.7), 'saw'); });
      }
      if (run.shield <= 0) { A.domeBreak(G); Au.shieldBreak(); A.say('Shield down', s.x, s.d, 'bad'); }
      UI.setBuffs(G);
      if (!lost) return;
    }
    lost = Math.min(lost, s.count);
    const shownBefore = s.soldiers.length;
    if (lost >= s.count && has('wind') && !run.windUsed) { secondWind(); return; }
    setCount(s.count - lost, false, how);
    // A squad bigger than what is drawn loses head-count without anyone visibly leaving the
    // formation, so knock a few bodies out of it anyway: the loss should always be seen.
    let extra = Math.min(4, lost) - (shownBefore - s.soldiers.length);
    while (extra-- > 0 && s.soldiers.length) {
      const o = s.soldiers[Math.floor(Math.random() * s.soldiers.length)];
      A.fallen(o.x, o.d, how);
    }
    run.lost += lost;
    Au.hurt();
    UI.hurt(Math.min(1, lost / Math.max(4, s.count)));
    W.addShake(0.22);
    A.say('−' + lost, s.x, s.d, 'bad');
    if (s.count <= 0) { lose(); return; }
    if (s.count <= 4 && run.peak >= 12 && !run.lastStand) { run.lastStand = true; UI.banner('Last stand!', 'danger'); Au.lastStand(); }
  }

  // The perk that lets a fallen squad get back up, once.
  function secondWind() {
    const s = G.squad, run = G.run;
    run.windUsed = true;
    setCount(Math.max(8, Math.round(run.peak * 0.4)), false);
    A.nova(s.x, s.d, 16, 'wind');
    around(s.x, s.d, 16, function (e) { killEnemy(e, true, 'fire'); });
    G.hazards.length = 0;
    hitstop(0.2);
    W.addShake(1);
    Au.revive();
    UI.flash();
    UI.banner('Second wind!', 'gold');
    UI.setBuffs(G);
  }

  // ---------- finding things ----------
  // Monsters are sorted into strips two units deep every step, so a bullet only has to look at the
  // strip it is flying through instead of at the whole horde.

  const STRIP = 2, strips = [];
  let stripBase = 0;
  function sortEnemies() {
    stripBase = G.squad.d - 8;
    for (let i = 0; i < strips.length; i++) strips[i].length = 0;
    const es = G.enemies;
    for (let i = 0; i < es.length; i++) {
      const e = es[i], k = Math.floor((e.d - stripBase) / STRIP);
      if (e.dead || k < 0 || k > 48) continue;
      while (strips.length <= k) strips.push([]);
      strips[k].push(e);
    }
  }
  function around(x, d, r, fn) {
    const a = Math.max(0, Math.floor((d - r - stripBase) / STRIP)), b = Math.min(strips.length - 1, Math.floor((d + r - stripBase) / STRIP)), r2 = r * r;
    for (let k = a; k <= b; k++) {
      const l = strips[k];
      for (let i = 0; i < l.length; i++) {
        const e = l[i];
        if (e.dead) continue;
        const dx = e.x - x, dd = e.d - d;
        if (dx * dx + dd * dd < r2) fn(e, dx, dd);
      }
    }
  }
  function nearest(x, d, r, not) {
    let best = null, bd = r * r;
    around(x, d, r, function (e, dx, dd) { const q = dx * dx + dd * dd; if (q < bd && e !== not && !(not && not.indexOf && not.indexOf(e) >= 0)) { bd = q; best = e; } });
    return best;
  }

  // ---------- firepower ----------

  // What one salvo from the whole squad is worth, and the least a gadget should do at this depth
  // of the game: perks grow with the squad but never become useless when it is small.
  function volley(k) {
    const run = G.run, v = G.stats.dmg * run.dmgMul * G.squad.count;
    return Math.max(k * v, k * 60 * G.level.hpScale);
  }
  function fireRate() {
    const run = G.run;
    return G.stats.rate * run.rateMul * (1 + pick3([0.08, 0.15, 0.22], has('rage') || 1) * (has('rage') ? run.tier : 0)) * (has('over') ? 1.33 : 1) * (run.spOn > 0 ? 2 : 1) * (G.squad.count <= 4 && run.lastStand ? 1.6 : 1);
  }
  // True once every `every` seconds.
  function ready(id, every, dt) {
    const cd = G.run.cd;
    cd[id] = (cd[id] === undefined ? every * 0.4 : cd[id]) - dt * (has('over') ? 1.33 : 1);
    if (cd[id] > 0) return false;
    cd[id] += every;
    if (cd[id] < 0) cd[id] = every;
    return true;
  }

  // y is only for show: drone rounds start up in the air and drop to the usual bullet height.
  function fire(x, d, vx, dmg, y, shell) {
    if (G.bullets.length >= 700) return;
    const b = bulletPool.pop() || {};
    b.x = x; b.d = d; b.y = y; b.vx = vx; b.vd = CFG.BULLET_SPEED; b.dmg = dmg;
    b.life = CFG.BULLET_RANGE / CFG.BULLET_SPEED;
    b.shell = shell || 0;
    b.pierce = shell ? 0 : has('pierce'); b.rico = shell ? 0 : has('rico'); b.last = null;
    G.bullets.push(b);
  }

  function shoot(o, dmg, multi) {
    const fan = MULTI[multi - 1];
    for (let i = 0; i < fan.length; i++) fire(o.x + 0.07, o.d + 0.8, fan[i] * CFG.BULLET_SPEED + rand(-0.6, 0.6), dmg, 0.72);
    o.flash = 0.06;   // read by the renderer: muzzle flash + gun recoil
    A.shot(o);
  }

  // Gunship drones weave back and forth above the squad, hosing whatever is under them. Their
  // damage has a flat part (a lifeline for a tiny squad) plus a share of the head-count.
  function updateDrones(dt, playing) {
    const s = G.squad, ds = G.drones;
    if (!ds.length) return;
    const dmg = G.stats.dmg * G.run.dmgMul * (2.5 + s.count * 0.05), gap = 0.14 / (has('over') ? 1.33 : 1);
    let lo = -5.3, hi = 5.3;
    if (s.side > 0) lo = 0.7; else if (s.side < 0) hi = -0.7;
    for (let i = 0; i < ds.length; i++) {
      const dr = ds[i];
      dr.ph += dt;
      const tx = clamp(s.x + Math.sin(dr.ph * 1.5 + i * 2.1) * 3.6, lo, hi), px = dr.x;
      dr.x = BB.damp(dr.x, tx, 5, dt);
      dr.vx = dt > 0 ? (dr.x - px) / dt : 0;
      dr.d = BB.damp(dr.d, s.d + 2.2 + Math.cos(dr.ph * 1.1 + i) * 1.2, 9, dt);
      if (dr.flash > 0) dr.flash -= dt;
      dr.cd -= dt;
      if (playing && s.count > 0 && dr.cd <= 0) {
        dr.cd = dr.cd < -0.2 ? gap : dr.cd + gap;
        fire(dr.x, dr.d + 0.8, rand(-1.4, 1.4), dmg, 3.1);
        dr.flash = 0.05;
      }
    }
  }

  function dropBullet(i) { const bs = G.bullets; bulletPool.push(bs[i]); bs[i] = bs[bs.length - 1]; bs.pop(); }

  function updateBullets(dt) {
    const bs = G.bullets, gates = G.gates, crates = G.crates, boss = G.boss, bossUp = boss.active && !boss.dead;
    for (let i = bs.length - 1; i >= 0; i--) {
      const b = bs[i], pd = b.d;
      b.d += b.vd * dt;
      b.x += b.vx * dt;
      b.life -= dt;
      if (b.y > 1) b.y = Math.max(1, b.y - 16 * dt);
      const nd = b.d;
      let hit = false;

      // Bullets move ~1 unit per frame, so every test is "did the segment pd..nd cross the target".
      if (bossUp && nd >= boss.d - 2.2 && pd <= boss.d + 2.2 && Math.abs(b.x - boss.x) < BOSS_R) {
        const crit = has('crit') && Math.random() < pick3([0.1, 0.2, 0.33], has('crit'));
        hurtBoss(b.dmg * (crit ? 3 : 1), 'gun');
        A.spark(b.x, b.y + rand(0, 2.2), boss.d - 2.2, crit ? 'crit' : 'hit');
        if (b.shell) blast(b.x, b.d, 1.9, 0, 'shell');
        hit = true;
      }
      for (let c = G.crateIdx; !hit && c < crates.length; c++) {
        const k = crates[c];
        if (k.d - k.r > nd) break;                       // sorted by d: nothing further can be in reach
        if (!k.dead && pd <= k.d + k.r && Math.abs(b.x - k.x) < k.r) { hurtCrate(k, b.dmg); A.spark(b.x, b.y, k.d - k.r, 'metal'); hit = true; }
      }
      for (let g = G.gateIdx; !hit && g < gates.length; g++) {
        const k = gates[g];
        if (k.d > nd) break;
        if (k.shootable && !k.used && pd < k.d && b.x > k.x0 && b.x < k.x1) { boostGate(k, b.dmg); A.spark(b.x, b.y, k.d, 'gate'); hit = true; }
      }
      if (!hit) {
        const lo = Math.min(pd, nd) - 0.6, up = Math.max(pd, nd) + 0.6, k1 = Math.min(strips.length - 1, Math.floor((up - stripBase) / STRIP));
        for (let k = Math.max(0, Math.floor((lo - stripBase) / STRIP)); !hit && k <= k1; k++) {
          const l = strips[k];
          for (let j = 0; j < l.length; j++) {
            const e = l[j];
            if (e.dead || e === b.last || e.d < lo || e.d > up) continue;
            const dx = e.x - b.x;
            if (dx > e.r || dx < -e.r) continue;
            hit = strike(b, e);
            break;
          }
        }
      }
      if (hit || b.life <= 0) dropBullet(i);
    }
  }

  // A bullet meets a monster. Returns true if that is where the bullet stops.
  function strike(b, e) {
    const run = G.run;
    if (b.shell) { blast(b.x, e.d, 2.1, b.dmg, 'shell'); return true; }
    let dmg = b.dmg, crit = false;
    if (has('crit') && Math.random() < pick3([0.1, 0.2, 0.33], has('crit'))) {
      crit = true; dmg *= 3;
      if (has('suns') && (run.cd.sun2 || 0) <= 0) { run.cd.sun2 = 0.8; G.beams.push({ x: e.x, d: e.d, t: 0, life: 0.45, r: 1.7, dps: volley(1.2) }); Au.sunLance(); }
    }
    if (e.frz > 0) dmg *= 1.5;
    if (has('fire') && !e.gold) ignite(e, b.dmg * 0.22 * has('fire'));
    if (has('ice') && Math.random() < pick3([0.12, 0.2, 0.33], has('ice'))) freeze(e, 1.8);
    A.spark(b.x, b.y, e.d - 0.4, crit ? 'crit' : e.sh > 0 ? 'metal' : 'hit');
    if (crit) A.number(e, dmg);
    hurtEnemy(e, dmg, 'gun');
    if (b.rico > 0) {
      const t = nearest(e.x, e.d, 6, e);
      if (t) {
        const l = Math.max(0.4, Math.hypot(t.x - b.x, t.d - b.d));
        b.rico--; b.last = e; b.dmg *= 0.7;
        b.vx = (t.x - b.x) / l * CFG.BULLET_SPEED; b.vd = (t.d - b.d) / l * CFG.BULLET_SPEED; b.life = l / CFG.BULLET_SPEED + 0.05;
        if (has('storm') && (run.cd.storm || 0) <= 0) { run.cd.storm = 0.13; lightning(e.x, 1, e.d, 3, volley(0.14)); }
        return false;
      }
    }
    if (b.pierce > 0) { b.pierce--; b.last = e; return false; }
    return true;
  }

  // ---------- monsters ----------

  function spawnEnemy(type, x, d, aggro, tough, gold) {
    const def = BB.ENEMY[type], k = G.level.hpScale * tough;
    const e = {
      type: type, x: x, d: d, hp: def.hp * k, sh: (def.shield || 0) * k, r: def.r,
      speed: def.speed * rand(0.85, 1.15), tough: tough,
      aggro: !!aggro, flash: -0.2, phase: Math.random() * 6.283, age: 0, frz: 0, burn: 0, burnD: 0, sawT: 0, spitT: rand(0.4, 1.4), act: 0, gold: !!gold, dead: false
    };
    e.maxHp = e.hp;
    G.enemies.push(e);
    return e;
  }

  function ignite(e, dps) { e.burn = 3; e.burnD = Math.max(e.burnD, dps); }
  function freeze(e, t) { if (e.frz <= 0) A.iced(e); e.frz = Math.max(e.frz, t); }

  function hurtEnemy(e, dmg, how) {
    if (e.dead) return;
    if (e.flash <= -0.14) e.flash = 0.07;        // a blink with a pause after it: under constant fire a monster would be plain white all the time
    if (e.sh > 0 && how === 'gun' && !has('pierce')) {        // the shell takes the bullets until it breaks
      e.sh -= dmg;
      if (e.sh <= 0) { A.shellBreak(e); Au.crate(); } else Au.clank();
      return;
    }
    e.hp -= dmg;
    if (e.hp <= 0) killEnemy(e, true, how); else Au.hit();
  }

  // how: gun | fire | ice | bolt | blast | saw | beam | squash. It only matters for the show.
  function killEnemy(e, reward, how) {
    if (e.dead) return;
    const def = BB.ENEMY[e.type], run = G.run;
    e.dead = true;
    // A bloater goes off a moment later and takes its neighbours along, more bloaters among them. Each link
    // of such a chain is weaker than the one before. Without that a single shot would clear any horde.
    if (def.boom) G.booms.push({ x: e.x, d: e.d, t: 0.08, r: def.boom * Math.pow(0.86, link), dmg: 48 * Math.pow(0.78, link) * G.level.hpScale * e.tough, kind: 'bloat', link: link });
    if (e.frz > 0) {
      how = 'ice';
      if (has('zero')) G.booms.push({ x: e.x, d: e.d, t: 0.1, r: 2.8 * Math.pow(0.86, link), dmg: volley(0.16) * Math.pow(0.7, link), kind: 'ice', link: link });
    } else if (reward && has('boom') && Math.random() < pick3([0.25, 0.4, 0.6], has('boom')) * Math.pow(0.6, link)) {
      G.booms.push({ x: e.x, d: e.d, t: 0.1, r: pick3([2.1, 2.4, 2.7], has('boom')), dmg: volley(0.13), kind: 'pop', link: link });
    }
    if (e.burn > 0 && has('fire')) around(e.x, e.d, 1.9, function (o) { if (o.burn <= 0) ignite(o, e.burnD); });
    A.killed(e, how);
    if (e.type === 2) hitstop(0.045);
    if (!reward) return;
    addKill(def.coin);
    Au.kill(run.combo);
    tally('kills');
    if (e.type === 2) { tally('brutes'); A.coins(e.x, e.d, 5); }
    if (e.type === 3) tally('bloats');
    if (e.gold) {
      const n = addCoins(30 + G.level.level * 9);
      tally('gold');
      A.jackpot(e.x, e.d);
      A.say('+' + Math.round(n), e.x, e.d, 'gold');
      UI.banner('Jackpot!', 'gold');
      Au.jackpot();
      charge(0.25);
      hitstop(0.08);
    }
  }

  // Blasts go off a beat after whatever caused them, so a chain visibly ripples through a horde
  // instead of happening in a single frame.
  let link = 0;            // how far down the chain the blast is that is being dealt with right now
  function updateBooms(dt) {
    const bs = G.booms;
    for (let i = bs.length - 1; i >= 0; i--) {
      const b = bs[i];
      b.t -= dt;
      if (b.t > 0) continue;
      bs.splice(i, 1);
      link = (b.link || 0) + 1;
      blast(b.x, b.d, b.r, b.dmg, b.kind);
      link = 0;
    }
  }
  function blast(x, d, r, dmg, kind) {
    const boss = G.boss;
    A.blast(x, d, r, kind);
    if (kind === 'bomb') Au.boom(); else if (kind === 'ice') Au.freeze(); else Au.pop();
    if (dmg <= 0) return;
    around(x, d, r + 0.3, function (e, dx, dd) {
      const far = (dx * dx + dd * dd) / (r * r);             // half as strong at the rim
      if (kind === 'ice') freeze(e, 1.5);
      if (kind === 'rocket' && has('napalm')) ignite(e, volley(0.1));
      hurtEnemy(e, dmg * (1 - 0.55 * Math.min(1, far)), kind === 'ice' ? 'ice' : 'blast');
    });
    if (boss.active && !boss.dead && Math.abs(boss.d - d) < r + 2.2 && Math.abs(boss.x - x) < r + BOSS_R) hurtBoss(dmg * 0.7, 'blast');
  }

  function updateEnemies(dt) {
    const s = G.squad, es = G.enemies, alive = s.count > 0, run = G.run;
    const chill = run.freezeT > 0 ? 0.3 : 1;   // deep freeze: everything on the deck wades through treacle
    for (let j = 0; j < es.length; j++) {
      const e = es[j], def = BB.ENEMY[e.type];
      if (e.dead) continue;
      e.age += dt;
      if (e.flash > -0.2) e.flash -= dt;
      if (e.act > 0) e.act = Math.max(0, e.act - dt * 1.6);
      if (e.burn > 0) { e.burn -= dt; if (e.burn <= 0) e.burnD = 0; e.hp -= e.burnD * dt; if (e.hp <= 0) { killEnemy(e, true, 'fire'); continue; } }
      let slow = chill;
      if (e.frz > 0) { e.frz -= dt; slow = 0; }
      const rel = e.d - s.d;
      if (!e.aggro) {
        if (rel >= CFG.AGGRO_DIST) continue;
        e.aggro = true;
        if (def.boom) tip('bloater', 'Shoot the bloaters: they take their friends with them');
        if (def.shield) tip('bulwark', 'Shells stop bullets. Keep firing until they crack');
        if (e.type === 5) tip('spitter', 'Spitters lob acid. Get out of the circle');
      }

      if (e.gold) {               // runs for its life, just ahead of the squad
        e.d += (rel < 11 ? 13.5 : rel > 17 ? 5.5 : 10.2) * slow * dt;
        e.x = clamp(Math.sin(e.age * 1.7 + e.phase) * 4.4, -4.8, 4.8);
        if (e.age > 7.5) { e.dead = true; A.escaped(e); A.say('Got away!', e.x, e.d, 'bad'); }
        continue;
      }

      let v = e.speed * slow;
      if (e.type === 5 && alive && rel < 34 && rel > 8) {       // stands off and spits
        v *= 0.25;
        e.spitT -= dt * slow;
        if (e.spitT <= 0) {
          e.spitT = 2.8; e.act = 1;
          const ahead = s.speed * 1.15;
          addHazard({ kind: 'acid', x: clamp(s.x + rand(-0.8, 0.8), -5, 5), d: s.d + ahead + rand(-0.5, 1), r: 1.7, warn: 1.15, live: 1.6, dmg: 0.1, x0: e.x, d0: e.d, y0: 1.2 });
          Au.spit();
        }
      }
      e.d -= v * dt;
      // Monsters only start closing in sideways when fairly near. From further out they hold their
      // column, so a squad that never moves only ever shoots the ones straight ahead of it and
      // gets flanked by the rest: sweeping left and right is what actually thins a horde.
      if (alive && rel < CFG.FUNNEL_DIST) {
        // close in sideways on the nearest part of the squad, but never through a lane divider
        const tx = clamp(e.x, s.x - s.hw * 0.8, s.x + s.hw * 0.8);
        const mv = def.lat * slow * dt;
        let nx = e.x + clamp(tx - e.x, -mv, mv);
        if (dividerAt(e.d - 0.5, e.d + 0.5)) nx = e.x >= 0 ? Math.max(0.5, nx) : Math.min(-0.5, nx);
        e.x = nx;
      }

      if (alive) {
        const ex = (e.x - s.x) / (s.hw + 0.45), ed = (e.d - s.d) / (s.hd + 0.55);
        if (ex * ex + ed * ed < 1) {      // inside the squad's footprint: trade one monster for soldiers
          killEnemy(e, false, 'squash');
          hurtSquad(def.dmg, true, 'bite');
          continue;
        }
      }
      if (rel < -14) e.dead = true;
    }
    let n = 0;                            // sweep up the dead, keeping the rest in order
    for (let j = 0; j < es.length; j++) if (!es[j].dead) es[n++] = es[j];
    es.length = n;
  }

  // ---------- gates ----------

  function applyGate(g) {
    const s = G.squad, before = s.count;
    g.used = true;
    let gain = g.op === 'mul' ? Math.ceil(before * g.value - 1e-9) - before : g.value;
    if (gain > 0) {
      const k = has('gate') ? pick3([0.2, 0.35, 0.5], has('gate')) : 0;
      if (k) { const f = gain * k + (G.run.gateRest || 0); gain += Math.floor(f); G.run.gateRest = f - Math.floor(f); }   // the fraction is kept for the next one
      tally('gates');
    }
    setCount(Math.max(0, before + gain), false, 'gate');
    const delta = s.count - before;
    A.gate(g, delta, G);
    if (!g.slim || delta < 0) A.say((delta >= 0 ? '+' : '−') + Math.abs(delta), s.x, s.d, delta >= 0 ? 'good' : 'bad');
    UI.pulse();
    if (delta >= 0) { if (g.slim) Au.plus(); else Au.gateGood(); }
    else { Au.gateBad(); W.addShake(0.3); G.run.lost -= delta; UI.hurt(0.4); }
    if (s.count <= 0) lose();
  }

  function boostGate(g, dmg) {
    g.hitT = 0.12;
    if (g.value >= g.cap) return;
    g.acc += dmg;
    let changed = false;
    const was = g.value;
    while (g.acc >= g.per && g.value < g.cap) { g.acc -= g.per; g.value++; changed = true; }
    if (changed) { A.refreshGate(g, was < 0 && g.value >= 0); Au.tick(g.value / g.cap); }
  }

  // ---------- perk doors ----------

  G.laneOf = function (x) { return x < -2 ? 0 : x > 2 ? 2 : 1; };
  function updateDrafts(raw, playing) {
    const s = G.squad, dr = G.drafts[G.draftIdx], run = G.run;
    let want = 1;
    if (dr && playing && s.count > 0) {
      const rel = dr.d - s.d;
      if (!dr.opts && rel < CFG.SPAWN_DIST) {
        // the very first doors anybody sees hold the loudest toys
        dr.opts = BB.Save.data.runs <= 1 && !run.picks && run.mode === 'campaign' && G.draftIdx === 0 ? ['tesla', 'boom', 'drone'] : BB.rollPerks(run.perks, BB.rankOf(BB.Save.data.xp), run.rnd, run.mods.luck || 0);
        A.draft(dr);
      }
      if (rel < DOOR && rel > 0) {
        if (!dr.open) { dr.open = true; dr.lane = G.laneOf(s.tx); UI.draft(dr, run.perks); Au.doors(); }
        dr.seen += raw;
        const lane = G.laneOf(s.x);
        if (lane !== dr.lane) { dr.lane = lane; dr.held = 0; UI.draftLane(lane); Au.tick(0.4 + lane * 0.2); } else dr.held += raw;
        const read = BB.Save.data.tips.doors ? 1.5 : 3.2;     // time to read, longer the first time
        want = dr.seen > read && dr.held > 0.9 ? 1 : 0.22;
      } else if (rel <= 0) {
        G.draftIdx++;
        dr.used = true;
        const id = dr.opts[Math.min(dr.lane, dr.opts.length - 1)];
        UI.draft(null);
        if (id) takePerk(id, dr);
        BB.Save.data.tips.doors = 1;
      }
    }
    G.slow = BB.damp(G.slow, want, want < G.slow ? 14 : 5, raw);
  }

  function takePerk(id, dr) {
    const p = BB.PERKS[id], run = G.run, s = G.squad;
    run.perks[id] = Math.min(p.max, (run.perks[id] || 0) + 1);
    run.picks++;
    tally('perks');
    if (p.tier === 3) tally('fusion');
    if (id === 'drone') addDrone(s.x, s.d);
    if (id === 'dome') run.domeT = 0;
    if (id === 'mech' || id === 'dragon') while (G.mechs.length < (run.perks.mech > 2 ? 2 : 1)) G.mechs.push({ x: s.x, d: s.d - 2, cd: 0.4, flash: 0, phase: 0, born: G.time, i: G.mechs.length });
    A.perk(id, dr, G);
    if (p.tier >= 2) { hitstop(0.12); W.kick(0.8); Au.legendary(p.tier === 3); } else Au.perk(p.tier);
    UI.picked(p, run.perks[id]);
    UI.setBuffs(G);
  }
  G.takePerk = takePerk;

  function addDrone(x, d) {
    if (G.drones.length >= 5) { G.run.rateMul *= 1.25; return; }     // the sky is full: take the next best thing
    G.drones.push({ x: x, d: d, vx: 0, ph: G.drones.length * 2.1, cd: 0.3, flash: 0, born: G.time });
    Au.drone();
  }

  // Lightning leaps from (x, y, d) to the nearest monster and on from there.
  function lightning(x, y, d, n, dmg) {
    const done = [];
    let e = nearest(x, d, done.length ? 8 : 30);
    while (e && done.length < n) {
      A.arc(x, y, d, e.x, 0.9 * BB.ENEMY[e.type].scale, e.d);
      done.push(e);
      x = e.x; y = 0.9; d = e.d;
      hurtEnemy(e, dmg, 'bolt');
      e = nearest(x, d, 7.5, done);
    }
    if (done.length) Au.zap();
    return done.length;
  }

  function updatePerks(dt) {
    const run = G.run, s = G.squad, b = G.boss, bossUp = b.active && !b.dead && b.d - s.d < 46;
    ['aegis', 'storm', 'sun2'].forEach(function (k) { if (run.cd[k] > 0) run.cd[k] -= dt; });
    run.flameOn = false;

    if (has('tesla') && ready('tesla', pick3([1.7, 1.2, 0.75], has('tesla')), dt)) {
      if (!lightning(s.x, 2.0, s.d + s.hd * 0.5, pick3([3, 5, 7], has('tesla')), volley(0.3)) && bossUp) { A.arc(s.x, 2, s.d, b.x + rand(-1.5, 1.5), rand(5, 9), b.d - 2); hurtBoss(volley(0.6), 'bolt'); Au.zap(); }
    }

    if (has('rocket') && ready('rocket', pick3([2.6, 1.9, 1.2], has('rocket')), dt)) {
      const n = pick3([2, 3, 4], has('rocket')), seen = [];
      for (let i = 0; i < n; i++) {
        let t = null, best = -1;
        for (let k = 0; k < 24; k++) {                      // look at a few at random and take the most tempting
          const e = G.enemies[Math.floor(Math.random() * G.enemies.length)];
          if (!e || e.dead || e.d - s.d > 46 || e.d < s.d || seen.indexOf(e) >= 0) continue;
          const v = (e.type === 2 ? 4 : e.type === 4 ? 3 : 1) + Math.random();
          if (v > best) { best = v; t = e; }
        }
        if (!t && !bossUp) break;
        if (t) seen.push(t);
        const side = i % 2 ? 1 : -1;
        G.rockets.push({ x0: s.x + side * s.hw * 0.4, d0: s.d - 0.4, x1: s.x + side * rand(2.5, 5), y1: rand(5, 7.5), d1: s.d + rand(3, 9), e: t, tx: t ? t.x : b.x, td: t ? t.d : b.d - 1, ty: t ? 0.6 : rand(3, 8), t: -i * 0.07, dur: rand(0.7, 0.9), boss: !t });
      }
      if (seen.length || bossUp) Au.rocket();
    }

    if (has('orbital') && ready('orbital', pick3([6.5, 4.6, 2.9], has('orbital')), dt)) {
      for (let q = 0; q < (has('suns') ? 2 : 1); q++) {
        let best = null, bn = 0;
        for (let k = 0; k < 14; k++) {
          const e = G.enemies[Math.floor(Math.random() * G.enemies.length)];
          if (!e || e.dead || e.d - s.d > 44 || e.d - s.d < 4) continue;
          let n = 0; around(e.x, e.d, 3, function () { n++; });
          if (n > bn) { bn = n; best = e; }
        }
        if (best) G.beams.push({ x: best.x, d: best.d, t: 0, life: 1.3, r: 2.3, dps: volley(1.3) });
        else if (bossUp) G.beams.push({ x: b.x, d: b.d - 1, t: 0, life: 1.3, r: 2.3, dps: volley(1.3) });
        if (best || bossUp) Au.sunLance();
      }
    }

    if (has('blade')) {
      const r = has('blade'), n = r + 1, size = 0.8 + (r > 2 ? 0.35 : 0);
      run.sawA += dt * 3.4 * (has('over') ? 1.33 : 1);
      for (let i = 0; i < n; i++) {
        const a = run.sawA + i / n * 6.283, x = s.x + Math.cos(a) * (s.hw + 1.25), d = s.d + Math.sin(a) * (s.hd + 1.25);
        around(x, d, size + 0.35, function (e) { if (run.t - e.sawT > 0.2) { e.sawT = run.t; hurtEnemy(e, volley(0.3), 'saw'); A.spark(e.x, 0.8, e.d, 'metal'); Au.saw(); } });
      }
    }

    if (has('flame')) burnAhead(s.x, s.d + s.hd, s.hw * 0.7 + 0.8, pick3([9, 12, 15], has('flame')), volley(0.8) * dt);

    for (let i = 0; i < G.mechs.length; i++) {
      const m = G.mechs[i], side = i ? -1 : 1, lim = s.side ? (s.side > 0 ? [0.9, 5.2] : [-5.2, -0.9]) : [-5.2, 5.2];
      m.x = BB.damp(m.x, clamp(s.x + side * (s.hw + 0.9), lim[0], lim[1]), 7, dt);
      m.d = BB.damp(m.d, s.d + (s.side ? s.hd + 1.6 : 0.4), 12, dt);
      if (m.flash > 0) m.flash -= dt;
      m.cd -= dt * (has('over') ? 1.33 : 1);
      if (m.cd <= 0 && (bossUp || nearest(m.x, m.d + 18, 26))) {
        m.cd = 0.95; m.flash = 0.12;
        fire(m.x, m.d + 1.6, 0, volley(has('mech') > 1 ? 0.42 : 0.24), 1.5, 1);
        A.shell(m);
        Au.cannon();
      }
      if (has('dragon')) burnAhead(m.x, m.d + 1, 1.6, 15, volley(0.6) * dt);
    }

    if (has('dome')) {
      const max = pick3([5, 9, 14], has('dome')) + Math.ceil(s.count * 0.05);
      run.domeT -= dt;
      if (run.domeT <= 0 && run.shield < max) { if (run.shield <= 0) Au.shield(); run.shield = max; UI.setBuffs(G); }
    }

    if (run.spOn > 0) { run.spOn -= dt; if (ready('over', 0.16, dt)) lightning(s.x + rand(-2, 2), 2, s.d + s.hd, 2, volley(0.22)) || (bossUp && (A.arc(s.x, 2, s.d, b.x + rand(-2, 2), rand(3, 10), b.d - 2), hurtBoss(volley(0.2), 'bolt'))); }
  }

  function burnAhead(x, d, hw, range, dmg) {
    let any = false;
    around(x, d + range * 0.5, range * 0.62 + hw, function (e) {
      const f = e.d - d;
      if (f < -0.5 || f > range || Math.abs(e.x - x) > hw + f * 0.12 + e.r) return;
      any = true;
      ignite(e, volley(0.06));
      hurtEnemy(e, dmg, 'fire');
    });
    const b = G.boss;
    if (b.active && !b.dead && b.d - 2 - d < range && Math.abs(b.x - x) < BOSS_R + hw) { hurtBoss(dmg, 'fire'); any = true; }
    if (any) { G.run.flameOn = true; Au.flame(); }
  }

  // Rockets climb, pick up their target and dive. Beams burn where they stand. Fires linger.
  function updateGadgets(dt) {
    const rs = G.rockets, bm = G.beams, fs = G.fires, b = G.boss;
    for (let i = rs.length - 1; i >= 0; i--) {
      const r = rs[i];
      r.t += dt;
      if (r.e && !r.e.dead) { r.tx = r.e.x; r.td = r.e.d; } else if (r.boss && !b.dead) { r.tx = b.x; r.td = b.d - 2; }
      if (r.t < r.dur) continue;
      rs.splice(i, 1);
      blast(r.tx, r.td, 2.4, volley(r.boss ? 0.6 : 0.42), 'rocket');
      if (has('napalm')) fs.push({ x: r.tx, d: r.td, r: 2.5, t: 0, life: 3.2 });
    }
    for (let i = bm.length - 1; i >= 0; i--) {
      const q = bm[i];
      q.t += dt;
      if (q.t >= q.life) { bm.splice(i, 1); continue; }
      if (q.t < 0.12) continue;
      q.d -= 3.5 * dt;                                      // sweeps back towards the squad, against the flow
      around(q.x, q.d, q.r, function (e) { hurtEnemy(e, q.dps * dt, 'beam'); });
      if (b.active && !b.dead && Math.abs(b.d - q.d) < q.r + 2 && Math.abs(b.x - q.x) < q.r + BOSS_R) hurtBoss(q.dps * dt, 'beam');
    }
    for (let i = fs.length - 1; i >= 0; i--) {
      const f = fs[i];
      f.t += dt;
      if (f.t >= f.life) { fs.splice(i, 1); continue; }
      around(f.x, f.d, f.r, function (e) { ignite(e, volley(0.12)); hurtEnemy(e, volley(0.35) * dt, 'fire'); });
    }
  }

  // ---------- the special move ----------

  function charge(n) {
    const run = G.run, was = run.sp;
    run.sp = Math.min(1, run.sp + n);
    if (run.sp >= 1 && was < 1) { Au.charged(); UI.specialReady(true); }
  }
  G.special = function () {
    const run = G.run, s = G.squad;
    if (G.state !== 'playing' || run.sp < 1 || s.count <= 0 || G.cine > 0 || G.cut > 0) return false;
    const c = BB.byId(BB.COMMANDERS, BB.Save.data.cmd);
    run.sp = 0;
    tally('special');
    BB.Save.data.tips.special = 1;
    UI.specialReady(false);
    UI.cutin(c);
    Au.special(c.id);
    G.cut = 0.75;                  // everybody holds still for the cut-in
    run.after = c.id;
    return true;
  };
  function unleash(id) {
    const run = G.run, s = G.squad, b = G.boss;
    W.kick(1);
    if (id === 'sarge') { run.bombs = { n: 11, t: 0, d: s.d + 8, i: 0 }; Au.jets(); A.jets(s.d); }
    else if (id === 'doc') { run.drop = { n: Math.max(6, Math.ceil(s.count * 0.3)), t: 0.95 }; A.paratroops(s, run.drop.n); }
    else if (id === 'volt') { run.spOn = 6; A.nova(s.x, s.d, 9, 'volt'); }
    else if (id === 'frost') {
      run.freezeT = 6;
      A.nova(s.x, s.d, 46, 'frost');
      G.enemies.forEach(function (e) { if (e.d - s.d < 60) freeze(e, 4.5); });
      if (b.active && !b.dead) hurtBoss(b.maxHp * 0.05, 'ice');
      Au.freeze();
    } else spawnAlly(0);
    UI.setBuffs(G);
  }
  function updateSpecial(dt) {
    const run = G.run, s = G.squad;
    if (run.bombs) {
      const q = run.bombs;
      q.t -= dt;
      if (q.t <= 0) {
        q.t = 0.1;
        const near = G.boss.active && !G.boss.dead, d = near ? Math.min(q.d, G.boss.d - 1) : q.d;
        blast((q.i % 2 ? 1 : -1) * rand(0.6, 3.6), d, 3.7, Math.max(volley(1.1), 70 * G.level.hpScale), 'bomb');
        W.addShake(0.3);
        q.d += 4.6;
        if (++q.i >= q.n) run.bombs = null;
      }
    }
    if (run.drop) {
      run.drop.t -= dt;
      if (run.drop.t <= 0) {
        const n = run.drop.n;
        run.drop = null;
        recruit(n);
        A.say('+' + n, s.x, s.d, 'good');
        run.shield += Math.max(5, Math.ceil(s.count * 0.2));
        Au.shield();
        UI.setBuffs(G);
      }
    }
  }

  // ---------- barrels ----------

  function hurtCrate(c, dmg) {
    c.hp -= dmg;
    c.hitT = 0.1;
    if (c.hp <= 0) breakCrate(c, true); else Au.clank();
  }

  function breakCrate(c, reward) {
    if (c.dead) return;
    c.dead = true;
    A.crate(c, reward);
    Au.crate();
    W.addShake(0.25);
    if (reward) { tally('crates'); hitstop(0.035); grant(c); }
  }

  function grant(c) {
    const run = G.run, s = G.squad;
    let msg = '', own = false;   // own = the reward plays its own sound instead of the generic jingle
    switch (c.reward) {
      case 'rate':  run.rateMul *= 1.5; msg = 'Fire rate up'; break;
      case 'dmg':   run.dmgMul *= 1.5; msg = 'Damage up'; break;
      case 'multi':
        if (run.multi < 3) { run.multi++; msg = run.multi === 2 ? 'Double shot' : 'Triple shot'; }
        else { run.dmgMul *= 1.5; msg = 'Damage up'; }
        break;
      case 'troops': setCount(s.count + c.amount, false); msg = '+' + c.amount + ' soldiers'; A.joined(s.x, s.d, c.amount); UI.pulse(); break;
      case 'coins':  msg = '+' + Math.round(addCoins(c.amount)) + ' coins'; A.coins(c.x, c.d, 16); break;
      case 'nuke':   nuke(c.x, c.d); msg = 'Boom!'; own = true; break;
      case 'kaiju':  spawnAlly(c.x, c.d); msg = 'Riku is loose!'; own = true; break;
      case 'freeze':
        run.freezeT = 7;
        msg = 'Deep freeze';
        own = true;
        A.nova(c.x, c.d, 30, 'frost');
        Au.freeze();
        break;
      case 'shield':
        run.shield += Math.max(5, Math.ceil(s.count * 0.35));
        msg = 'Shield up';
        own = true;
        Au.shield();
        break;
      case 'drone': addDrone(c.x, c.d); msg = 'Gunship drone'; own = true; break;
    }
    if (!own) Au.powerup();
    UI.banner(msg, 'loot', c.reward);
    UI.setBuffs(G);
  }

  function nuke(x, d) {
    const b = G.boss;
    around(x, d, 14, function (e) { killEnemy(e, true, 'blast'); });
    if (b.active && !b.dead && Math.abs(b.d - d) < 20) hurtBoss(b.maxHp * 0.06, 'blast');
    A.blast(x, d, 8.5, 'nuke');
    Au.nuke();
    W.addShake(1.0);
    UI.flash();
    hitstop(0.09);
  }

  function updateCrates() {
    const s = G.squad, cs = G.crates;
    while (G.crateIdx < cs.length && cs[G.crateIdx].d < s.d - s.hd - 3) G.crateIdx++;
    if (s.count <= 0) return;
    for (let i = G.crateIdx; i < cs.length; i++) {
      const c = cs[i];
      if (c.d - s.d > s.hd + 2) break;
      if (c.dead) continue;
      if (Math.abs(c.d - s.d) < s.hd + 0.6 && Math.abs(c.x - s.x) < s.hw * 0.85 + c.r) {
        // Ran into a barrel that was still standing: the loot is wasted and it costs 15% of the squad.
        breakCrate(c, false);
        A.say('Crash!', c.x, c.d, 'bad');
        hurtSquad(Math.max(1, Math.ceil(s.count * 0.15)), false, 'crash');
        W.addShake(0.5);
      }
    }
  }

  // Coins lying on the road: run over them, or let them come to you with the right perk.
  function updatePickups() {
    const s = G.squad, ps = G.pickups, reach = s.hw + 0.55 + (has('coin') ? 2.6 : 0), back = s.hd + 0.4;
    while (G.coinIdx < ps.length && ps[G.coinIdx].d < s.d - back) G.coinIdx++;
    if (s.count <= 0) return;
    for (let i = G.coinIdx; i < ps.length; i++) {
      const c = ps[i];
      if (c.d - s.d > back) break;
      if (c.got || Math.abs(c.x - s.x) > reach) continue;
      c.got = true;
      addCoins(1 + G.level.level * 0.3);
      A.pickup(c.x, c.d);
      Au.trail();
    }
  }

  // ---------- ally kaiju ----------

  // Riku breaks out of a cage at (x, d), or, when he is called for, drops out of the sky a little way ahead.
  // Never from behind: he is so big that you would not see your own squad past him.
  const DROP = 0.5, AHEAD = 12;
  function spawnAlly(x, d) {
    const called = d === undefined;
    G.ally = { x: x, baseX: x, d: called ? G.squad.d + AHEAD : d, t: 0, life: 9, roar: 1, stepT: 0, hitBoss: false, air: called ? DROP : 0, drop: DROP };
    Au.roar(6);
    if (!called) allyLands(G.ally);
  }
  function allyLands(a) {
    A.allyIn(a);
    if (a.air !== 0) {
      a.air = 0;
      Au.punch();
      hitstop(0.06);
      around(0, a.d, 7, function (e) { killEnemy(e, true, 'squash'); });
    }
    W.addShake(0.8);
    W.kick(1);   // the camera's field of view punches out for a moment as it charges off
  }

  function updateAlly(dt) {
    const a = G.ally;
    if (!a) return;
    const cs = G.crates, b = G.boss;
    if (a.air > 0) {
      a.d = G.squad.d + AHEAD;
      a.air -= dt;
      if (a.air > 0) return;
      a.air = -1;
      allyLands(a);
    }
    a.t += dt;
    a.roar = Math.max(0, a.roar - dt);
    a.d += 15 * dt;
    a.x = clamp(a.baseX * Math.max(0, 1 - a.t) + Math.sin(a.t * 2.2) * 2.6, -3.4, 3.4);   // weave across the bridge
    // It is as wide as the bridge: everything level with it gets trampled, nothing slips past the sides.
    around(0, a.d, 7, function (e, dx, dd) { if (Math.abs(dd) < 3.6) killEnemy(e, true, 'squash'); });
    for (let i = G.crateIdx; i < cs.length; i++) {
      const c = cs[i];
      if (!c.dead && Math.abs(c.d - a.d) < 2.5 && Math.abs(c.x - a.x) < 3.5) breakCrate(c, true);
    }
    a.stepT -= dt;
    if (a.stepT <= 0) { a.stepT = 0.35; A.footfall(a.x, a.d, 1); W.addShake(0.12); Au.stomp(); }
    if (b.active && !b.dead && !a.hitBoss && a.d > b.d - 6) {
      a.hitBoss = true;
      hurtBoss(b.maxHp * 0.18, 'blast');
      A.blast(b.x, b.d - 3, 4, 'punch');
      hitstop(0.12);
      Au.punch();
      W.addShake(0.9);
      b.stagger = 1.2;
      a.life = Math.min(a.life, a.t + 0.25);
    }
    if (a.t > a.life || a.d - G.squad.d > 105) { A.allyOut(a); G.ally = null; }
  }

  // ---------- danger zones ----------
  // Everything the squad has to dodge works the same way: a patch of road is marked for a while
  // (warn), then it strikes once, then it lingers for show (live).
  //   circle  x, d, r          beam, lane  x0..x1, d0..d1        wave  everything but a gap, moving
  // dmg = the share of the soldiers caught in it who are lost. grp ties one attack's zones together.

  // What a kaiju throws hits harder from level to level: half as hard again from the twelfth on.
  function addHazard(h) { h.t = 0; h.done = false; if (h.grp) h.dmg = Math.min(0.75, h.dmg * (1 + 0.045 * Math.min(11, G.level.level - 1))); G.hazards.push(h); return h; }
  function caught(h) {
    const list = G.squad.soldiers;
    let n = 0;
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      if (h.kind === 'wave') { if (Math.abs(o.x - h.x) > h.gap) n++; }
      else if (h.r) { const dx = o.x - h.x, dd = o.d - h.d; if (dx * dx + dd * dd < h.r * h.r) n++; }
      else if (o.x > h.x0 && o.x < h.x1 && o.d > h.d0 && o.d < h.d1) n++;
    }
    return list.length ? n / list.length : 0;
  }
  function strikeHazard(h) {
    const s = G.squad, f = caught(h), g = h.grp;
    h.done = true;
    h.struck = h.t;
    A.strike(h, G);
    if (s.count <= 0) return;
    const hit = f > 0.05;
    if (hit) hurtSquad(Math.max(1, Math.round(s.count * f * h.dmg)), false, h.kind);
    if (!g) return;
    if (hit) g.hit = true;
    if (--g.left > 0 || g.hit || s.count <= 0) return;
    A.say('Dodged!', s.x, s.d, 'good');          // got clean away from the whole attack
    tally('dodges');
    charge(0.09);
    Au.dodge();
  }
  function updateHazards(dt) {
    const hs = G.hazards, s = G.squad;
    for (let i = hs.length - 1; i >= 0; i--) {
      const h = hs[i];
      h.t += dt;
      if (h.kind === 'wave') {
        if (h.t < h.warn) continue;
        h.d -= h.speed * dt;
        if (!h.done && h.d <= s.d) strikeHazard(h);
        if (h.d < s.d - 26) hs.splice(i, 1);
        continue;
      }
      if (!h.done && h.t >= h.warn) strikeHazard(h);
      if (h.t > h.warn + h.live) hs.splice(i, 1);
    }
  }

  // ---------- boss ----------

  function wakeBoss() {
    const b = G.boss, info = G.level.boss.info;
    b.active = true;
    b.tough = toughness(G.level.boss.est, BB.TUNE.grow, 0.6, 4);
    b.hp = b.maxHp = Math.round(b.maxHp * toughness(G.level.boss.est, BB.TUNE.growBoss, 0.3, 8));     // the few who made it get a fair fight too, just no room for mistakes
    b.roar = 1.3;
    // The entrance: the simulation drops to a crawl while the camera flies up the bridge for a
    // good look at what is coming, then swoops back. See G.update for the slow-down itself.
    G.cine = 3.3;
    W.shot('boss', { x: b.x, z: -b.d }, 0.9);
    Au.setMood('boss', G.level.theme);
    Au.roar(G.level.theme);
    Au.braam();
    A.bossIn(b);
    W.addShake(0.5);
    UI.showBoss(info);
    UI.cine(info, G.level.theme);
    if (has('pact')) b.pactT = 2.2;
  }

  function hurtBoss(dmg, how) {
    const b = G.boss;
    if (b.dead || !b.active) return;
    if (b.weakT > 0) dmg *= 2;
    b.hp -= dmg;
    b.numD += dmg;
    charge(dmg / b.maxHp * 1.1);
    // The boss is hit almost every frame, so the flash is a short blink on a cooldown;
    // otherwise it would simply stay lit up for the whole fight.
    if (b.flashCd <= 0) { b.flash = 0.06; b.flashCd = b.weakT > 0 ? 0.11 : 0.2; }
    Au.hit();
    if (b.hp > 0) return;
    b.hp = 0;
    b.dead = true;
    b.act = null;
    G.hazards.length = 0;
    G.enemies.forEach(function (e) { killEnemy(e, true, 'blast'); });
    addCoins(40 + G.level.level * 12);
    tally('bosses');
    BB.Save.data.bosses[G.level.theme] = (BB.Save.data.bosses[G.level.theme] || 0) + 1;
    A.bossDown(b);
    Au.boom();
    W.addShake(1.3);
    UI.flash();
    hitstop(0.18);
    W.shot('boss', { x: b.x, z: -b.d }, 0.7);
    endRun(G.run.mode === 'campaign' ? 'win' : 'stage', 5.0, 0.3);
  }

  // Half its health gone: it gets faster, angrier and throws more.
  function enrage() {
    const b = G.boss;
    b.enraged = true;
    b.roar = 1.4;
    b.atkT = Math.min(b.atkT, 1.2);
    Au.roar(G.level.theme);
    Au.braam();
    Au.setMood('rage', G.level.theme);
    W.addShake(0.9);
    W.kick(0.7);
    A.enrage(b);
    UI.banner('It is furious!', 'danger');
    UI.enrage(true);
    hitstop(0.12);
  }

  // Each attack returns how long the boss is busy with it. Afterwards it stands there winded, and
  // everything that hits it in that time counts double.
  const FAR = 40;
  const ATTACK = {
    // Breath: the half of the bridge the squad is standing on lights up, then the beam rakes it.
    beam: function (b, s) {
      const side = s.x >= 0 ? 1 : -1, warn = b.enraged ? 1.15 : 1.3;
      addHazard({ kind: 'beam', side: side, x0: side > 0 ? 0 : -9, x1: side > 0 ? 9 : 0, d0: s.d - 30, d1: b.d, warn: warn, live: 0.5, dmg: 0.5, grp: { left: 1 } });
      Au.charge(warn);
      return warn + 0.5;
    },
    // A volley of fireballs. One is aimed straight at the squad, so standing still is never right.
    // They land one after another, so the safe spot is often the crater of the last one.
    volley: function (b, s) {
      const n = b.enraged ? (G.level.level >= 3 ? 6 : 5) : 3, g = { left: n }, xs = [clamp(s.x, -4.6, 4.6)];
      for (let guard = 0; xs.length < n && guard < 60; guard++) {
        const x = rand(-4.8, 4.8);
        let free = true;
        for (let k = Math.max(0, xs.length - 3); k < xs.length; k++) if (Math.abs(xs[k] - x) < 2.7) free = false;
        if (free) xs.push(x);
      }
      g.left = xs.length;
      xs.forEach(function (x, i) { addHazard({ kind: 'meteor', x: x, d: s.d + rand(-1.2, 1.6), r: 2.1, warn: 1.5 + i * 0.28, live: 0.1, dmg: 0.45, x0: b.x, d0: b.d - 2.5, y0: 13, grp: g }); });
      Au.fireball();
      return 1.4 + xs.length * 0.28;
    },
    // A wall of water with one gap in it rolls down the bridge.
    wave: function (b, s) {
      let gx = rand(-3, 3);
      if (Math.abs(gx - s.x) < 2.4) gx = s.x > 0 ? rand(-3.2, -1.2) : rand(1.2, 3.2);
      addHazard({ kind: 'wave', x: gx, gap: 2.35, d: b.d - 4, warn: 1.1, live: 0, speed: 20, dmg: 0.45, grp: { left: 1 } });
      Au.waterfall();
      return 2.6;
    },
    // All of the road but one strip is about to erupt.
    lanes: function (b, s) {
      const twice = b.enraged || G.level.theme === 2, at = [-3.5, 0, 3.5];
      let last = s.x < -1.8 ? 0 : s.x > 1.8 ? 2 : 1;
      for (let i = 0; i < (twice ? 2 : 1); i++) {
        let c = Math.floor(Math.random() * 2); if (c >= last) c++;
        last = c;
        const g = { left: 0 }, sx = at[c], warn = 1.5 + i * 1.45, o = { d0: s.d - 9, d1: s.d + FAR, warn: warn, wait: i * 1.45, live: 0.7, dmg: 0.42, grp: g };
        if (sx - 2.4 > -5.5) { g.left++; addHazard(Object.assign({ kind: 'lane', x0: -9, x1: sx - 2.4 }, o)); }
        if (sx + 2.4 < 5.5) { g.left++; addHazard(Object.assign({ kind: 'lane', x0: sx + 2.4, x1: 9 }, o)); }
      }
      Au.rumble();
      return twice ? 3.6 : 2.2;
    },
    // Three rounds of arms bursting up through the road, each aimed at where the squad is then.
    tentacles: function (b, s) { b.chase = b.enraged ? 4 : 3; b.chaseT = 0; b.chaseKind = 'tentacle'; return 0.95 * b.chase + 1.2; },
    // Lightning hunts the squad down the road.
    chase: function (b, s) { b.chase = b.enraged ? 9 : 6; b.chaseT = 0; b.chaseKind = 'bolt'; return 0.48 * b.chase + 1.0; }
  };

  function updateBoss(dt) {
    const b = G.boss, s = G.squad, alive = s.count > 0;
    if (b.dead) { b.deadT += dt; return; }
    if (!b.active) return;
    b.roar = Math.max(0, b.roar - dt);
    b.stagger = Math.max(0, (b.stagger || 0) - dt);
    if (b.flash > 0) b.flash -= dt;
    if (b.flashCd > 0) b.flashCd -= dt;
    if (!b.enraged && b.hp <= b.maxHp * 0.5) enrage();
    b.rage = BB.damp(b.rage, b.enraged ? 1 : 0, 3, dt);
    if (b.pactT > 0) { b.pactT -= dt; if (b.pactT <= 0) { spawnAlly(0); UI.banner('Riku keeps the pact', 'gold'); } }
    // damage numbers, gathered up so that they can be read
    b.numT -= dt;
    if (b.numT <= 0 && b.numD > 0) { b.numT = 0.16; A.bossNumber(b, b.numD, b.weakT > 0); b.numD = 0; }
    const bd = G.run.freezeT > 0 ? dt * 0.45 : dt;   // frozen stiff: it moves and thinks at half speed

    // It plants its feet to attack. That matters for balance as much as for looks: dodging pulls the
    // squad off its column (bullets only fly straight ahead), so every attack costs the player
    // damage, and the pause gives that time back before it gets close enough to stomp.
    const near = b.d - s.d <= 9 + s.hd;   // close enough to stomp
    b.near = near;
    b.walking = !near && !b.act && b.weakT <= 0;
    if (b.walking) b.d -= 1.8 * bd;
    b.x += clamp(s.x * 0.8 - b.x, -1.2 * bd, 1.2 * bd);
    if (!alive) { b.act = null; G.hazards.length = 0; return; }

    if (b.weakT > 0) { b.weakT -= dt; if (b.weakT <= 0) UI.weak(false); }
    if (b.act) {
      b.act.t += bd;
      if (b.chase > 0) {
        b.chaseT -= bd;
        if (b.chaseT <= 0) {
          const arms = b.chaseKind === 'tentacle';
          if (!b.chaseG) b.chaseG = { left: b.chase * (arms && b.enraged ? 2 : 1) };
          b.chase--;
          b.chaseT = arms ? 0.95 : 0.48;
          addHazard({ kind: b.chaseKind, x: clamp(s.x, -5, 5), d: s.d + rand(-0.6, 0.6), r: arms ? 2.1 : 1.75, warn: arms ? 1.15 : 0.85, live: arms ? 0.7 : 0.15, dmg: arms ? 0.3 : 0.24, grp: b.chaseG });
          if (arms && b.enraged) addHazard({ kind: b.chaseKind, x: clamp(s.x + (s.x > 0 ? -1 : 1) * rand(4.8, 6), -5, 5), d: s.d + rand(-1, 2), r: 1.9, warn: 1.15, live: 0.7, dmg: 0.3, grp: b.chaseG });
          Au.warn();
        }
      }
      if (b.act.t >= b.act.dur) {
        b.act = null; b.chaseG = null;
        b.weakT = 2.4;
        b.atkT = rand(1.5, 2.4) * (b.enraged ? 0.6 : 1);
        UI.weak(true);
        tip('weak', 'It is worn out: hits count double now');
      }
    } else if (b.weakT <= 0 && b.d - s.d < 46) {
      b.atkT -= bd;
      if (b.atkT <= 0) {
        // its attacks take turns, always in the same order, so they can be learnt
        const info = G.level.boss.info, kind = info.moves[b.atkN++ % info.moves.length];
        b.act = { kind: kind, t: 0, dur: ATTACK[kind](b, s) };
        b.roar = 0.9;
        if (kind !== 'volley') Au.roar(G.level.theme);
        if (info.call[kind] && b.atkN <= info.moves.length) UI.banner(info.call[kind], 'danger');
        else if (kind === 'beam') UI.banner(s.x >= 0 ? 'Go left!' : 'Go right!', 'danger');
      }
    }

    b.spawnT -= bd;
    if (b.spawnT <= 0) {
      b.spawnT = 4.6;
      b.roar = Math.max(b.roar, 0.5);
      const lv = G.level.level;
      for (let i = 0; i < G.level.boss.minions; i++) {
        const u = Math.random();
        spawnEnemy(lv >= 2 && u < 0.3 ? 1 : (lv >= 5 && u < 0.4 ? 3 : 0), rand(-5, 5), b.d + rand(-1, 3), true, b.tough * G.level.power);
      }
    }
    if (near) {
      b.stompT -= bd;
      if (b.stompT <= 0) {
        b.stompT = 1.25;
        b.stompN = -(b.stompN || 1);
        Au.stomp();
        W.addShake(0.8);
        A.footfall(s.x, s.d + s.hd, 2);
        hurtSquad(Math.max(2, Math.ceil(s.count * 0.12)), false, 'stomp');
      }
    }
  }

  // ---------- end of run ----------

  function endRun(result, delay, slowmo) {
    if (G.state !== 'playing') return;
    G.state = 'ending';
    G.run.result = result;
    G.run.endT = G.run.endD = delay;
    G.timeScale = slowmo;
    G.cine = G.cut = 0;
    UI.cine(null);
    UI.draft(null);
    UI.weak(false);
    Au.setMood('quiet');
    if (result === 'lose') { Au.lose(); W.shot('lose', { x: G.squad.x, up: G.boss.active }, 1.7); G.photo = 2.1; }
    else { Au.win(); G.photo = 1.75; }                  // it is still on its feet, and coming apart
  }

  function lose() { endRun('lose', 3.0, 0.45); }

  // After a stage of the endless bridge: over to the next one, with everything the squad has.
  function nextStage() {
    const run = G.run;
    run.metres += Math.round(G.level.length);
    run.stage++;
    run.result = null;
    loadStage(stageLevel());
    setCount(G.squad.count + 3, true);
    G.state = 'playing';
    W.shot('play', null, 0);
    Au.setMood('run', G.level.theme);
    UI.showHUD(G);
    UI.place(G);
  }

  // Mission progress so far, saved plus this run.
  G.missionNow = function (m) {
    const t = G.run.tally, v = t[m.id] || 0;
    return BB.MISSIONS[m.id].best ? Math.max(m.p, v) : m.p + v;
  };
  function gather() {
    const t = G.run.tally, run = G.run;
    t.combo = run.bestCombo; t.coins = Math.floor(run.coins); t.peak = run.peak;
    t.metres = run.mode === 'endless' ? G.metres() : 0;
  }
  function checkMissions() {
    gather();
    BB.Save.data.missions.forEach(function (m, i) {
      if (G.run.told[i] || G.missionNow(m) < m.goal) return;
      G.run.told[i] = 1;
      UI.toast('Mission done: ' + BB.MISSIONS[m.id].text(m.goal));
      Au.mission();
    });
  }

  function finish() {
    const run = G.run, L = G.level, save = BB.Save.data, win = run.result === 'win', camp = run.mode === 'campaign', metres = G.metres();
    const r = { mode: run.mode, win: win, level: L.level, theme: L.theme, stage: run.stage, metres: metres, kills: run.kills, survivors: G.squad.count, peak: run.peak, combo: run.bestCombo, perks: run.perks, stars: 0, gained: 0, bonus: 0, starBonus: 0, record: false,
      progress: Math.round(clamp(G.squad.d / L.length, 0, 1) * 100), bossLeft: G.boss.active ? Math.max(1, Math.round(G.boss.hp / G.boss.maxHp * 100)) : 0 };
    if (win) {
      r.bonus = Math.round((30 + L.level * 15) * G.stats.income);
      // Stars: one for the win, more for bringing most of the squad you built through the boss fight.
      const kept = G.squad.count / Math.max(1, run.peak);
      r.stars = 1 + (kept >= STAR2 ? 1 : 0) + (kept >= STAR3 ? 1 : 0);
      r.gained = Math.max(0, r.stars - BB.starsOf(save, L.level));
      r.starBonus = Math.round(r.gained * 20 * G.stats.income);   // each star pays out once, the first time it is earned
      save.stars[L.level] = Math.max(r.stars, save.stars[L.level] || 0);
      run.tally.stars = r.stars;
    }
    if (run.mode === 'endless') {
      r.best = save.best.metres;
      if (metres > save.best.metres) { save.best.metres = metres; r.record = true; }
      save.best.stage = Math.max(save.best.stage, run.stage);
      r.bonus = Math.round(metres * 0.05 * G.stats.income);
    }
    if (run.mode === 'daily') {
      const q = save.daily, day = run.daily.day;
      if (q.day !== day) { q.streak = isYesterday(q.last, day) ? q.streak + 1 : 1; q.day = q.last = day; q.best = 0; r.bonus = 80 + 20 * Math.min(10, q.streak); }
      r.best = q.best; r.streak = q.streak;
      if (metres > q.best) { q.best = metres; r.record = true; }
    }
    gather();
    // missions
    r.missions = save.missions.map(function (m) { const p = Math.min(m.goal, G.missionNow(m)); return { id: m.id, text: BB.MISSIONS[m.id].text(m.goal), from: m.p, to: p, goal: m.goal, coins: m.coins, done: p >= m.goal }; });
    let missionCoins = 0, xp = Math.round(run.kills * 0.45 + metres * 0.06 + (win ? 45 : 0) + r.stars * 12 + (run.tally.bosses || 0) * 25);
    r.missions.forEach(function (m, i) {
      const s = save.missions[i];
      s.p = m.to;
      if (!m.done) return;
      missionCoins += m.coins; xp += 40; save.missionsDone++; save.lastMission = m.id;
    });
    save.missions = save.missions.filter(function (m, i) { return !r.missions[i].done; });
    BB.fillMissions(save);
    r.missionCoins = missionCoins;
    // coins: you keep what you earned even on a loss
    r.earned = Math.floor(run.coins);
    r.total = r.earned + r.bonus + r.starBonus + missionCoins;
    save.coins += r.total;
    save.kills += run.kills;
    // rank
    r.xp0 = save.xp; r.xp = xp; r.rank0 = BB.rankOf(save.xp);
    save.xp += xp;
    r.rank = BB.rankOf(save.xp);
    r.unlocks = BB.TRACK.filter(function (u) { return u.rank > r.rank0 && u.rank <= r.rank; });
    if (win) {
      save.level = Math.max(save.level, L.level + 1);
      G.sel = L.level + 1;   // "next level" carries on from the one just played
    }
    BB.Save.save();
    G.timeScale = 1;
    G.state = 'result';
    UI.showResult(r);
  }
  function isYesterday(a, b) {
    const t = function (n) { return new Date(Math.floor(n / 10000), Math.floor(n / 100) % 100 - 1, n % 100).getTime(); };
    return a > 0 && Math.round((t(b) - t(a)) / 864e5) === 1;
  }

  // ---------- main step ----------

  function step(dt) {
    const s = G.squad, L = G.level, run = G.run, st = G.stats;
    const playing = G.state === 'playing', alive = s.count > 0;
    run.t += dt;
    if (run.comboT > 0) { run.comboT -= dt; if (run.comboT <= 0) { run.combo = 0; run.tier = 0; } }
    if (run.freezeT > 0) run.freezeT -= dt;
    if (run.shieldHit > 0) run.shieldHit -= dt;

    // 1. run forward, easing to a halt at the boss arena
    const left = L.length - s.d;
    const want = (playing && alive && left > 0.01) ? CFG.SQUAD_SPEED * clamp(left / 6 + 0.15, 0, 1) : 0;
    s.speed = BB.damp(s.speed, want, 6, dt);
    s.d = Math.min(L.length, s.d + s.speed * dt);
    s.moving = s.speed > 1.5;
    if (!G.boss.active && left < 14) wakeBoss();

    // 2. steering. Beside a divider the squad is locked to one lane and squeezes narrower to fit. It
    //    also closes ranks to get through a perk door, and to slip into a safe gap in a boss attack.
    const door = G.drafts[G.draftIdx], atDoor = door && door.d - s.d < DOOR + 2;
    if (dividerAt(s.d - s.hd - 0.5, s.d + s.hd + 3)) { if (!s.side) s.side = s.x >= 0 ? 1 : -1; }
    else s.side = 0;
    s.squeeze = BB.damp(s.squeeze, Math.min(1, (s.side ? 2.55 : atDoor ? 1.8 : G.hazards.length && G.boss.active ? 2.6 : 5.5) / s.baseHw), 7, dt);
    s.hw = s.baseHw * s.squeeze;
    s.hd = s.baseHd / s.squeeze;
    let lo = -CFG.HALF_W + 0.3 + s.hw, hi = CFG.HALF_W - 0.3 - s.hw;
    if (s.side > 0) lo = 0.4 + s.hw; else if (s.side < 0) hi = -0.4 - s.hw;
    if (lo > hi) lo = hi = (lo + hi) / 2;
    s.tx = clamp(s.tx, lo, hi);
    const mv = 36 * dt / Math.max(0.35, G.slow);          // steering stays quick while time is slow
    s.x += clamp(s.tx - s.x, -mv, mv);

    // 3. soldiers chase their formation slots and fire
    const k = 1 - Math.exp(-14 * dt / Math.max(0.35, G.slow));
    let wl = -CFG.HALF_W + 0.35, wh = CFG.HALF_W - 0.35;
    if (s.side > 0) wl = 0.55; else if (s.side < 0) wh = -0.55;
    // Past a certain size they take turns firing. Only MAX_VISUAL are drawn at all, so each bullet
    // carries the damage of everyone it stands for.
    const vis = s.soldiers.length, share = Math.min(1, CFG.MAX_GUNS / Math.max(1, vis)), rate = fireRate() * share;
    const dmg = vis ? st.dmg * run.dmgMul * MULTI_DMG[run.multi - 1] * (s.count / vis) / share : 0;
    const shut = atDoor && door.d - s.d < DOOR;             // nobody shoots while choosing
    let fired = false;
    for (let i = 0; i < vis; i++) {
      const o = s.soldiers[i];
      o.x += (clamp(s.x + o.ox * s.squeeze, wl, wh) - o.x) * k;
      o.d = s.d + o.od / s.squeeze;
      if (o.pop < 1) o.pop = Math.min(1, o.pop + dt * 4.5);
      if (o.flash > 0) o.flash -= dt;
      o.cd -= dt;
      if (playing && !shut && o.cd <= 0) {
        o.cd = o.cd < -0.2 ? 1 / rate : o.cd + 1 / rate;
        shoot(o, dmg, run.multi);
        fired = true;
      }
    }
    if (fired) Au.shoot(vis);
    updateDrones(dt, playing && !shut);

    // 4. bring in monsters as they come into sight
    while (G.pendingIdx < G.pending.length && G.pending[G.pendingIdx].d - s.d < CFG.SPAWN_DIST) {
      const p = G.pending[G.pendingIdx++];
      spawnEnemy(p.type, p.x, p.d, false, toughness(p.est, BB.TUNE.grow, 0.6, 4) * p.power);
    }
    // barrels get the same treatment, once, while they are still far off
    while (G.scaleIdx < G.crates.length && G.crates[G.scaleIdx].d - s.d < CFG.SPAWN_DIST) {
      const c = G.crates[G.scaleIdx++];
      c.hp = c.maxHp = Math.max(20, Math.round(c.hp * toughness(c.est, 0.6, 0.6, 3) / 10) * 10);
    }
    if (G.goldIdx < L.gold.length && s.d > L.gold[G.goldIdx] && alive) {
      G.goldIdx++;
      const e = spawnEnemy(1, 0, s.d + 26, true, 1, true);
      e.hp = e.maxHp = Math.max(60 * L.hpScale, volley(1.25) * fireRate());
      UI.banner('Golden runner! Catch it', 'gold');
      Au.goldRunner();
    }

    sortEnemies();
    updateBullets(dt);
    if (playing && alive) { updatePerks(dt); updateSpecial(dt); }
    updateGadgets(dt);
    updateBooms(dt);
    updateEnemies(dt);

    // 5. gates. A sliding pair shares one moving boundary: as one gate widens the other narrows.
    for (let i = G.gateIdx; i < G.gates.length; i++) {
      const g = G.gates[i];
      if (g.d - s.d > 150) break;
      if (g.hitT > 0) g.hitT -= dt;
      if (!g.slide) continue;
      const bx = Math.sin(G.time * g.sp + g.ph) * g.slide;
      if (g.left) g.x1 = bx; else g.x0 = bx;
    }
    // ...and they are applied the moment the squad's centre crosses the gate line
    while (G.gateIdx < G.gates.length && G.gates[G.gateIdx].d <= s.d) {
      const g = G.gates[G.gateIdx++];
      if (!g.used && s.count > 0 && s.x >= g.x0 && s.x < g.x1) applyGate(g);
    }

    updateCrates();
    updatePickups();
    updateAlly(dt);
    updateBoss(dt);
    updateHazards(dt);
  }

  let missionT = 0;
  G.update = function (rawDt) {
    if (G.state === 'wipe') { G.wipeT -= rawDt; if (G.wipeT <= 0) nextStage(); return 0; }
    if (G.state !== 'playing' && G.state !== 'ending') return 0;
    const b = G.boss;
    updateDrafts(rawDt, G.state === 'playing');
    let k = G.timeScale * G.slow;
    if (G.cine > 0) {
      G.cine -= rawDt;
      k *= 0.05;
      b.rise = Math.min(1, b.rise + rawDt / 1.7);
      if (G.cine <= 0) { G.cine = 0; b.rise = 1; W.shot('play', null, 0.9); UI.cine(null); }
    }
    if (G.cut > 0) { G.cut -= rawDt; k *= 0.03; if (G.cut <= 0) { G.cut = 0; unleash(G.run.after); } }
    if (G.stopT > 0) { G.stopT -= rawDt; k *= 0.06; }
    const dt = rawDt * k;
    G.time += dt;
    step(dt);
    if (G.state === 'playing' && (missionT -= rawDt) <= 0) {
      missionT = 0.5;
      checkMissions();
      if (G.run.sp >= 1) tip('special', BB.LITE ? 'Special ready: tap the round button' : 'Special ready: click, or press Space');
    }
    if (G.state === 'ending') {
      const run = G.run, was = run.endT;
      run.endT -= rawDt;
      const t = run.endD - run.endT;
      if (run.result !== 'lose') {
        // the fall plays out slowly, then it goes up, then the camera visits the squad
        G.timeScale = t < 2.2 ? 0.45 : 1;
        if (!b.blown && t > 2.9) { b.blown = true; A.bossBlown(b); Au.nuke(); W.addShake(1.25); UI.flash(); W.kick(1); }
        if (t > 3.7 && was + 3.7 > run.endD) W.shot('win', { x: G.squad.x, r: Math.max(G.squad.hw, G.squad.hd) }, 1.2);
      }
      if (G.photo > 0) { G.photo -= rawDt; if (G.photo <= 0) { G.photo = 0; G.snap = true; } }    // main.js takes the picture once this frame is drawn
      if (run.endT <= 0) {
        if (run.result === 'stage') { G.state = 'wipe'; G.wipeT = 0.42; UI.wipe(); } else finish();
      }
    }
    return dt;
  };
})(window.BB);
