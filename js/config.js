// Tunables, upgrade definitions and the procedural level generator. Pure data: no rendering here.
(function (BB) {
  'use strict';

  const CFG = BB.CFG = {
    HALF_W: 6,          // bridge half-width in world units
    SQUAD_SPEED: 10,    // forward run speed, units per second
    BULLET_SPEED: 55,
    BULLET_RANGE: 45,
    SPAWN_DIST: 150,    // enemies appear this far ahead
    AGGRO_DIST: 52,     // ...and start charging once this close
    FUNNEL_DIST: 20,    // ...and only steer sideways towards the squad inside this range
    MAX_VISUAL: BB.LITE ? 60 : 120,   // soldiers actually drawn; head-count above this becomes bullet damage
    MAX_GUNS: 60,       // and how many of those fire per round: past this they take turns
    BASE_DMG: 10,
    BASE_RATE: 2.0,     // shots per soldier per second
    BASE_SQUAD: 4
  };

  BB.UPGRADES = [
    { id: 'squad',  name: 'Recruits',   desc: '+1 starting soldier',       base: 40, growth: 1.42, max: 40 },
    { id: 'dmg',    name: 'Firepower',  desc: '+12% bullet damage',        base: 50, growth: 1.36, max: 60 },
    { id: 'rate',   name: 'Rapid Fire', desc: '+6% fire rate',             base: 60, growth: 1.42, max: 25 },
    { id: 'armor',  name: 'Armor',      desc: '+4% chance to block a hit', base: 80, growth: 1.5,  max: 12 },
    { id: 'income', name: 'Bounty',     desc: '+10% coins',                base: 70, growth: 1.45, max: 30 }
  ];

  BB.upgradeCost = function (u, lvl) {
    return Math.round(u.base * Math.pow(u.growth, lvl) / 5) * 5;
  };

  // Player stats derived from the saved upgrade levels.
  BB.stats = function (save) {
    const up = save.up;
    return {
      squad: CFG.BASE_SQUAD + up.squad,
      dmg: CFG.BASE_DMG * (1 + 0.12 * up.dmg),
      rate: CFG.BASE_RATE * (1 + 0.06 * up.rate),
      armor: Math.min(0.6, 0.04 * up.armor),
      income: 1 + 0.1 * up.income
    };
  };

  // lat = sideways chase speed, dmg = soldiers killed on contact, anim = strides while charging
  // boom = blast radius when it dies: a bloater takes its neighbours with it, and they can chain
  // shield = extra hit points that only guard against bullets
  BB.ENEMY = [
    { name: 'walker',  hp: 20,  speed: 3.8, lat: 3.0, scale: 1.15, r: 0.54, dmg: 1, coin: 1, anim: 9,  color: 0x4f9a38 },
    { name: 'runner',  hp: 10,  speed: 8.5, lat: 5.0, scale: 1.05, r: 0.48, dmg: 1, coin: 1, anim: 15, color: 0x8d4fe0 },
    { name: 'brute',   hp: 150, speed: 3.0, lat: 2.2, scale: 2.1,  r: 0.98, dmg: 3, coin: 6, anim: 5,  color: 0xd8402a },
    { name: 'bloater', hp: 34,  speed: 3.3, lat: 2.4, scale: 1.4,  r: 0.68, dmg: 2, coin: 1, anim: 8,  color: 0xf07a18, boom: 2.9 },
    { name: 'bulwark', hp: 36,  speed: 2.7, lat: 1.8, scale: 1.35, r: 0.74, dmg: 2, coin: 3, anim: 8,  color: 0x2ba39a, shield: 110 },
    { name: 'spitter', hp: 28,  speed: 3.2, lat: 1.6, scale: 1.3,  r: 0.6,  dmg: 1, coin: 2, anim: 8,  color: 0xd83a86 }
  ];

  // The difficulty dials. They are set with .dev/autopilot.js: __career() plays a whole career with
  // human reactions, and shows how often each level is lost and how close it was.
  const TUNE = BB.TUNE = {
    late: 0.014,                           // the same past level 20, times the square of the levels: by then upgrades multiply each other
    hp: 0.245,                             // how much tougher everything gets per level
    crowd: 1.8,                            // monsters per soldier for a squad of forty; it grows with the root of the squad
    max: 170,                              // monsters in one horde; past that they get tougher instead
    perk: 0.42,                            // what one perk is expected to add to the squad's firepower
    boss: 20,                              // seconds of fire from the whole squad a kaiju can take
    grow: 0.8, growBoss: 0.85              // how closely toughness follows a squad that is bigger than expected
  };

  const COST = [1, 0.8, 6, 0.9, 4, 1.6];   // what each kind of monster takes out of a horde's budget, in walkers

  // One biome every two levels, each with its own look (themes.js, same order) and its own kaiju.
  // glow is HDR light: above 1.0 on purpose so it blooms. moves = the order it cycles through its attacks.
  BB.BIOMES = [
    { name: 'Sunny Strait', jp: '晴海海峡', boss: { name: 'Brinejaw', jp: 'ブラインジョー', title: 'The harbour eater', glow: [0.12, 1.9, 2.6], hex: 0x4fdcff, moves: ['beam', 'wave', 'volley'], call: { wave: 'Tidal wave! Find the gap' } } },
    { name: 'Sunset Sound', jp: '夕焼水道', boss: { name: 'Duskmaw', jp: 'ダスクモー', title: 'Devourer of evenings', glow: [3.0, 1.05, 0.12], hex: 0xffa64a, moves: ['beam', 'lanes', 'volley'], call: { lanes: 'Sunfire! Stand clear of the light' } } },
    { name: 'Frostbite Bay', jp: '氷結湾', boss: { name: 'Rimefang', jp: 'ライムファング', title: 'The glacier king', glow: [0.5, 1.7, 2.6], hex: 0xa8f0ff, moves: ['lanes', 'beam', 'volley'], call: { lanes: 'Ice spikes! Watch the cracks' } } },
    { name: 'Midnight Crossing', jp: '深夜大橋', boss: { name: 'Umbrax', jp: 'アンブラックス', title: 'The midnight tide', glow: [1.9, 0.35, 3.2], hex: 0xc77dff, moves: ['tentacles', 'beam', 'volley'], call: { tentacles: 'Tentacles! Keep moving' } } },
    { name: 'Stormfront', jp: '暴風前線', boss: { name: 'Volthide', jp: 'ボルトハイド', title: 'The stormbringer', glow: [3.0, 2.5, 0.35], hex: 0xfff07a, moves: ['chase', 'beam', 'volley'], call: { chase: 'Lightning! Outrun it' } } },
    { name: 'Cinder Sea', jp: '灰燼海', boss: { name: 'Cinderking', jp: 'シンダーキング', title: 'Lord of ash', glow: [4.2, 0.85, 0.08], hex: 0xff6a2a, moves: ['volley', 'lanes', 'beam'], call: { lanes: 'Lava! Find solid ground' } } }
  ];
  BB.biomeOf = function (level) { return Math.floor((level - 1) / 2) % BB.BIOMES.length; };

  // The first two levels are hand-ordered so every mechanic gets introduced; later ones are random.
  const SCRIPT = {
    1: ['gate', 'draft', 'corridor', 'horde', 'crates', 'draft', 'kaiju', 'gate'],
    2: ['gate', 'draft', 'horde', 'shoot', 'corridor', 'draft', 'crates', 'horde', 'gate']
  };

  // o, all optional: seed; est = the squad to build it for; power = how strong the perks it arrives
  // with are; theme; segs = how many segments; mods = the day's special rules
  BB.makeLevel = function (level, o) {
    o = o || {};
    const mods = o.mods || {};
    const rng = BB.mulberry32(o.seed || level * 7919 + 1013);
    const R = function (a, b) { return a + rng() * (b - a); };
    const RI = function (a, b) { return Math.floor(R(a, b + 1)); };
    const pick = function (arr) { return arr[Math.floor(rng() * arr.length)]; };
    // A second, independent stream for decisions added after launch (sliding gates...). Drawing
    // them from `rng` would shift every later roll and silently reshuffle all existing levels.
    const rng2 = BB.mulberry32((o.seed || level) * 104729 + 71);

    const far = Math.max(0, level - 20);
    const hpScale = 1 + (level - 1) * TUNE.hp + far * far * TUNE.late;      // enemy toughness
    const diff = Math.min(1.4, 0.8 + level * 0.03);        // horde size factor
    const dps1 = CFG.BASE_DMG * CFG.BASE_RATE * hpScale;   // damage/sec we expect one soldier to deal here
    const runnerShare = mods.runners ? 0.55 : level >= 2 ? Math.min(0.3, 0.06 + level * 0.02) : 0;
    const bloatShare = mods.bloaters ? 0.4 : level >= 3 ? Math.min(0.13, 0.04 + level * 0.01) : 0;
    const bulwarkShare = level >= 5 ? Math.min(0.1, 0.015 + level * 0.005) : 0;
    const spitShare = level >= 7 ? Math.min(0.08, level * 0.004) : 0;

    const L = {
      level: level,
      hpScale: hpScale,
      theme: o.theme === undefined ? BB.biomeOf(level) : o.theme,
      gates: [], crates: [], enemies: [], dividers: [], drafts: [], coins: [], gold: []
    };

    // `est` tracks how big a competent player's squad should be at the current point.
    // Hordes, barrel HP and the boss are all sized relative to it.
    let est = o.est || CFG.BASE_SQUAD + Math.min(level - 1, 16) * 0.6;
    let power = o.power || 1;     // and how much its perks are worth by now
    let d = 46, fights = 0;

    // How many monsters the next fight brings, for the squad that is expected to be there. A handful of
    // soldiers can barely cover the width of the bridge, a hundred of them mow down everything on it. So
    // the bigger the squad, the more monsters for every one of them. The first fight is a warm-up.
    function crowd(k) { return est * k * diff * Math.max(0.7, TUNE.crowd * Math.sqrt(est / 40)) * (fights++ ? 1 : 0.7); }

    // sl = { amp, sp, ph }: the line between a pair of gates slides from side to side, so the
    // good gate keeps growing and shrinking and you have to time your run at it.
    function gate(gd, x0, x1, s, sl) {
      L.gates.push({
        d: gd, x0: x0, x1: x1, op: s.op, value: s.value,
        shootable: !!s.shootable, per: s.per || 0, cap: s.cap || 0, slim: !!s.slim,
        left: x0 <= -CFG.HALF_W + 0.01, slide: sl ? sl.amp : 0, sp: sl ? sl.sp : 0, ph: sl ? sl.ph : 0
      });
    }

    function crate(cd, x, hp, reward) {
      const c = { d: cd, x: x, hp: Math.max(20, Math.round(hp / 10) * 10), reward: reward, amount: 0, r: reward === 'kaiju' ? 1.35 : 0.95, est: est, power: power };
      if (reward === 'troops') c.amount = RI(3, 5) + Math.round(est * 0.3);
      if (reward === 'coins') c.amount = 20 + level * 8;
      L.crates.push(c);
    }

    // Fill a rectangle with enemies, row by row. Returns the depth it used. size is a budget, counted in
    // walkers: a shell-bearer costs as much as four of them, so a horde with many heavies is a smaller one.
    function horde(d0, size, x0, x1, runners, most) {
      const might = power * Math.max(1, size / (most || TUNE.max));
      const perRow = Math.max(1, Math.floor((x1 - x0) / 0.95));
      let left = Math.max(1, Math.round(Math.min(size, most || TUNE.max))), row = 0;
      while (left > 0) {
        const n = Math.min(perRow, Math.ceil(left));
        for (let i = 0; i < n; i++) {
          const ed = d0 + row * 1.05 + R(-0.25, 0.25), ex = x0 + (x1 - x0) * (i + 0.5) / n + R(-0.22, 0.22);
          const u = rng();   // one roll decides the type, so adding a type never changes the layout
          const a = runners + bloatShare, b = a + (row < 3 ? bulwarkShare * 2 : bulwarkShare * 0.4);   // shells lead the charge
          const type = u < runners ? 1 : u < a ? 3 : u < b ? 4 : u < b + spitShare ? 5 : 0;
          L.enemies.push({ d: ed, x: ex, type: type, est: est, power: might });
          left -= COST[type];
        }
        row++;
      }
      return row * 1.05;
    }

    function brutes(d0, n) {
      if (mods.brutes) n = n * 2 + 1;
      for (let i = 0; i < n; i++) L.enemies.push({ d: d0 + R(0, 2), x: -4 + 8 * (i + 0.5) / n, type: 2, est: est, power: power });
    }

    // A few loners where nothing else is going on: no danger to anybody, but they give the guns something
    // to do within seconds of the start, and keep a combo alive on the way to the next fight.
    function strays(d0, d1, side) {
      side = side || 4.4;
      const n = 3 + Math.min(9, Math.round(est * 0.1));
      for (let i = 0; i < n; i++) L.enemies.push({ d: d0 + (d1 - d0) * (i + rng2() * 0.8) / n, x: side * (rng2() * 2 - 1), type: rng2() < runnerShare * 0.7 ? 1 : 0, est: est, power: power });
    }

    // Coins laid out in a swerving line: something to steer for where nothing else is going on.
    function trail(d0, d1) {
      if (d1 - d0 < 8) return;
      const ph = rng2() * 6.283, sw = (0.16 + rng2() * 0.1) * (rng2() < 0.5 ? -1 : 1), amp = 2.4 + rng2() * 1.6;
      for (let q = d0; q < d1; q += 1.7) L.coins.push({ d: q, x: Math.sin(ph + (q - d0) * sw) * amp });
    }

    // --- segment builders: each places content at `d` and advances it ---

    function segGate(i) {
      // The first gate of the early levels is a big one: nobody should have to wait for the fun to start.
      const gift = i === 0 ? Math.max(0, 8 - level) : 0;
      const good = function () { return RI(2, 3) + Math.round(est * R(0.25, 0.5)) + gift; };
      // The opening gate never has a losing side: a slip in the first five seconds should not end a run.
      const k = i === 0 ? rng() * 0.65 : rng();
      let a, b;
      if (k < 0.35)      { a = { op: 'add', value: good() }; b = { op: 'add', value: Math.max(1, Math.round(good() * 0.5)) }; }
      else if (k < 0.65) { a = { op: 'mul', value: 2 };      b = { op: 'add', value: good() }; }
      else if (k < 0.85) { a = { op: 'add', value: good() }; b = { op: 'add', value: -RI(2, 2 + Math.round(est * 0.3)) }; }
      else               { a = { op: 'mul', value: 2 };      b = { op: 'mul', value: 0.5 }; }
      if (rng() < 0.5) { const t = a; a = b; b = t; }
      const sl = (level >= 4 && i > 0 && rng2() < 0.34) ? { amp: 1.9 + rng2() * 0.8, sp: 1.5 + rng2() * 0.7, ph: rng2() * 6.283 } : null;
      gate(d, -CFG.HALF_W, 0, a, sl);
      gate(d, 0, CFG.HALF_W, b, sl);
      const ap = function (v) { return v.op === 'mul' ? est * v.value : est + v.value; };
      est = Math.max(1, Math.max(ap(a), ap(b)) * 0.85 + est * 0.15);
      if (i > 0 && rng2() < 0.75) trail(d + 4, d + 25);
      if (i === 0) strays(d - 18, d - 4, level < 3 ? 1.1 : 4.4);      // straight ahead at first, for hands still looking for the mouse
      strays(d + 9, d + 27);
      d += 30;
    }

    // Three doors, each with a perk behind it (meta.js). What is on offer is decided on the way in.
    function segDraft() {
      L.drafts.push({ d: d + 14 });
      power += TUNE.perk;
      trail(d + 19, d + 32);
      strays(d + 22, d + 34);
      d += 34;
    }

    // The signature choice: a walled lane of "+1" gates, or the other lane with loot and a fight.
    function segCorridor() {
      const side = rng() < 0.5 ? -1 : 1;
      const n = RI(8, 14);
      const len = 20 + n * 3;
      L.dividers.push({ d0: d, d1: d + len });
      for (let i = 0; i < n; i++) {
        gate(d + 10 + i * 3, side > 0 ? 0.3 : -CFG.HALF_W, side > 0 ? CFG.HALF_W : -0.3, { op: 'add', value: 1, slim: true });
      }
      const lx0 = side > 0 ? -5.4 : 0.7, lx1 = side > 0 ? -0.7 : 5.4, cx = (lx0 + lx1) / 2;
      crate(d + 16, cx, est * dps1 * R(1.3, 2.0), pick(level >= 4 ? ['rate', 'dmg', 'multi', 'drone', 'shield'] : ['rate', 'dmg', 'multi', 'rate', 'dmg']));
      horde(d + 22, Math.round(est * R(0.8, 1.2) * diff), lx0, lx1, runnerShare);
      if (rng() < 0.5) crate(d + len - 8, cx + R(-1, 1), est * dps1 * R(1.0, 1.6), pick(['coins', 'troops']));
      est += n * 0.75;
      d += len + 14;
    }

    let heavy = 0;
    function segHorde(i) {
      // brutes are paid for out of the same purse, but never with more than half of it
      const n = fights, size = crowd(R(0.85, 1.25));
      const big = (level >= 4 && n > 1 && rng() < 0.6) || (level >= 5 && n > 0 && !heavy) || mods.brutes ?      // from level 5 no bridge goes without one
        Math.max(1, Math.min(1 + Math.floor(level / 6) + (rng() < 0.3 ? 1 : 0), Math.floor(size * 0.5 / COST[2]))) : 0;
      let x0 = -5.3, x1 = 5.3;
      if (rng() < 0.4) { if (rng() < 0.5) x1 = -0.3; else x0 = 0.3; }
      const depth = horde(d + 6, size - Math.min(size * 0.5, big * COST[2]), x0, x1, runnerShare);
      if (big) { brutes(d + 10 + depth, big); heavy += big; }
      est *= 0.92;
      d += 32 + depth;
    }

    // Barrels are optional loot, never a wall: there is always a lane you can run through untouched.
    function segCrates() {
      const xs = pick([[-3.2, 3.2], [-3.2, 3.2], [0], [-3.6], [3.6]]);
      // the newer power-ups join the pool from level 3, once the basics have been seen
      const pool = level >= 3
        ? ['troops', 'rate', 'dmg', 'coins', 'nuke', 'multi', 'troops', 'freeze', 'shield', 'drone', 'freeze']
        : ['troops', 'rate', 'dmg', 'coins', 'nuke', 'multi', 'troops', 'coins'];
      for (let i = 0; i < xs.length; i++) crate(d + 6, xs[i], est * dps1 * R(0.6, 1.5), pick(pool));
      if (level >= 3 && rng2() < 0.4) L.gold.push(d - 6);
      horde(d + 16, crowd(R(0.65, 0.95)), -5.3, 5.3, runnerShare);
      d += 40;
    }

    // One gate starts negative but every bullet that hits it pushes its number up.
    function segShoot() {
      const start = -(RI(3, 6) + Math.round(est * 0.15));
      const gain = -start + 4 + est * 0.5;
      const risky = { op: 'add', value: start, shootable: true, per: Math.max(8, est * dps1 * 2.6 / gain), cap: Math.round(est * 0.7) + 6 };
      const safe = { op: 'add', value: RI(1, 3) };
      if (rng() < 0.5) { gate(d, -CFG.HALF_W, 0, risky); gate(d, 0, CFG.HALF_W, safe); }
      else             { gate(d, -CFG.HALF_W, 0, safe);  gate(d, 0, CFG.HALF_W, risky); }
      est += 3 + est * 0.3;
      if (rng2() < 0.6) trail(d + 4, d + 28);
      strays(d + 9, d + 30);
      d += 34;
    }

    // A caged kaiju followed by a horde far too big to shoot through on your own.
    function segKaiju() {
      // The horde stands well back, so the cage is a clear, unobstructed target for a few seconds.
      crate(d + 4, R(-2, 2), est * dps1 * R(0.7, 1.0), 'kaiju');
      const depth = horde(d + 42, (est * R(2.6, 3.8) * diff + 20) * (level < 2 ? 0.65 : 1), -5.3, 5.3, runnerShare * 0.5, TUNE.max * 1.35);
      fights++;
      est *= 0.95;
      d += 58 + depth;
    }

    const SEG = { draft: segDraft, gate: segGate, corridor: segCorridor, horde: segHorde, crates: segCrates, shoot: segShoot, kaiju: segKaiju };

    let order = o.seed ? null : SCRIPT[level];
    if (!order) {
      order = ['gate'];
      const n = o.segs || Math.min(12, 5 + Math.floor(level * 0.7));
      let last = 'gate', kaijuUsed = false, bout = 0;           // bout: fights in a row, below zero: chances to grow in a row
      for (let i = 1; i < n - 1; i++) {
        const w = {
          gate: last === 'gate' ? 1 : 3,
          horde: last === 'horde' ? 0.5 : 3,
          crates: 2,
          corridor: last === 'corridor' ? 0 : 2,
          shoot: 1.5,
          kaiju: (!kaijuUsed && i >= 2) ? 1.3 : 0
        };
        // two fights in a row wear a squad down: then it must get a chance to grow. And the other way round.
        if (bout >= 2) w.horde = w.crates = w.kaiju = 0;
        if (bout <= -2) w.gate = w.corridor = w.shoot = 0;
        let total = 0, k;
        for (k in w) total += w[k];
        let r = rng() * total, chosen = 'horde';
        for (k in w) { r -= w[k]; if (r <= 0) { chosen = k; break; } }
        if (chosen === 'kaiju') kaijuUsed = true;
        order.push(chosen);
        last = chosen;
        const fight = chosen === 'horde' || chosen === 'crates' || chosen === 'kaiju';
        bout = fight ? Math.max(1, bout + 1) : Math.min(-1, bout - 1);
      }
      order.push('gate');
      // perk doors, spread evenly through the level
      const nd = o.segs ? 2 : Math.min(4, 2 + Math.floor(order.length / 5));
      for (let k = nd - 1; k >= 0; k--) order.splice(1 + Math.floor(k * (order.length - 1) / nd), 0, 'draft');
    }
    L.plan = []; L.ests = [];   // 'segment@distance' and the squad expected there: for balancing and debugging
    for (let i = 0; i < order.length; i++) { L.plan.push(order[i] + '@' + Math.round(d)); L.ests.push(est); SEG[order[i]](i); }
    L.ests.push(est);

    L.length = d + 14;   // the squad halts here and the boss comes to it
    L.boss = {
      d: L.length + 48,
      hp: Math.round((est * dps1 * TUNE.boss + 420 * hpScale) * power * (level < 2 ? 0.75 : 1) / 10) * 10,      // the first one ever goes down a little easier
      minions: Math.round(4 + Math.min(10, level)),
      est: est,
      info: BB.BIOMES[L.theme].boss
    };
    L.est = est; L.power = power;

    const byD = function (a, b) { return a.d - b.d; };
    L.gates.sort(byD);
    L.coins.sort(byD);
    L.crates.sort(byD);
    L.enemies.sort(byD);
    return L;
  };
})(window.BB);
