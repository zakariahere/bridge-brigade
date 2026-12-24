// What a player chooses, collects and works towards: perks, uniforms, commanders, ranks, missions
// and the daily bridge. Data and small rules only; game.js makes the perks do things.
(function (BB) {
  'use strict';

  // ---------- perks ----------
  // Found behind the doors on the bridge, three at a time, and gone when the run ends. Taking one
  // again raises its rank (three at most). tier: 0 common, 1 rare, 2 legendary, 3 fusion.
  // rank = the player rank that adds it to the pool.
  const PERKS = BB.PERKS = {
    rico:    { name: 'Ricochet',      jp: '跳弾',     tier: 0, col: 0x1aa6c8, text: ['Bullets bounce on to 1 more enemy', 'Bullets bounce on to 2 more enemies', 'Bullets bounce on to 3 more enemies'] },
    crit:    { name: 'Lucky shots',   jp: '会心',     tier: 0, col: 0xffc81e, text: ['1 hit in 10 does triple damage', '1 hit in 5 does triple damage', '1 hit in 3 does triple damage'] },
    fire:    { name: 'Fire rounds',   jp: '火炎弾',   tier: 0, col: 0xff6a1e, text: ['Hits set enemies on fire, and fire spreads', 'Fire burns twice as hot', 'Fire burns three times as hot'] },
    gate:    { name: 'Recruiter',     jp: '募兵',     tier: 0, col: 0x3b7bff, text: ['Blue gates give 20% more soldiers', 'Blue gates give 35% more soldiers', 'Blue gates give 50% more soldiers'] },
    medic:   { name: 'Field medic',   jp: '衛生兵',   tier: 0, col: 0x25a35a, text: ['A new soldier for every 20 kills', 'A new soldier for every 14 kills', 'A new soldier for every 9 kills'] },
    coin:    { name: 'Golden touch',  jp: '金運',     tier: 0, col: 0xffb01e, text: ['35% more coins, and they fly to you', '70% more coins', 'Double coins'] },
    pierce:  { name: 'Drill rounds',  jp: '貫通弾',   tier: 0, col: 0x9aa7c0, rank: 2, text: ['Bullets go through 1 enemy, and shells', 'Bullets go through 2 enemies', 'Bullets go through 3 enemies'] },
    ice:     { name: 'Frost rounds',  jp: '氷結弾',   tier: 0, col: 0x7fe0ff, rank: 4, text: ['1 hit in 8 freezes an enemy solid', '1 hit in 5 freezes an enemy solid', '1 hit in 3 freezes an enemy solid'] },
    boom:    { name: 'Popcorn',       jp: '連鎖爆発', tier: 1, col: 0xff4a3a, text: ['1 enemy in 4 explodes when it dies', '2 in 5 explode, and bigger', '3 in 5 explode, and bigger still'] },
    tesla:   { name: 'Tesla coil',    jp: '雷電',     tier: 1, col: 0x8f6bff, text: ['Lightning jumps between 3 enemies', 'Lightning jumps between 5, more often', 'Lightning jumps between 7, all the time'] },
    rocket:  { name: 'Rocket rack',   jp: '誘導弾',   tier: 1, col: 0xe8352b, text: ['Fires 2 homing rockets at a time', 'Fires 3 rockets, more often', 'Fires 4 rockets, all the time'] },
    drone:   { name: 'Drone wing',    jp: '無人機',   tier: 1, col: 0x1fb5a8, text: ['A gunship drone joins you', 'A second drone joins you', 'A third drone joins you'] },
    blade:   { name: 'Buzz blades',   jp: '回転刃',   tier: 1, col: 0xc9d3e6, rank: 3, text: ['2 saws circle the squad', '3 saws circle the squad', '4 bigger saws circle the squad'] },
    orbital: { name: 'Sun lance',     jp: '衛星砲',   tier: 1, col: 0xffe066, rank: 5, text: ['A beam from orbit sweeps the crowd', 'The beam comes more often', 'The beam hardly ever stops'] },
    dome:    { name: 'Pocket dome',   jp: '障壁',     tier: 1, col: 0x5ad1ff, rank: 6, text: ['A shield that stops 5 hits and grows back', 'It stops 9 hits and grows back faster', 'It stops 14 hits and grows back fast'] },
    rage:    { name: 'Blood rush',    jp: '闘志',     tier: 1, col: 0xd81e5b, rank: 7, text: ['Each combo tier makes you fire 8% faster', 'Each combo tier: 15% faster', 'Each combo tier: 22% faster'] },
    mech:    { name: 'Walker mech',   jp: '歩行戦車', tier: 1, col: 0x6b8f3a, rank: 8, text: ['A mech with a cannon walks with you', 'Its shells hit much harder', 'A second mech joins you'] },
    flame:   { name: 'Flame jets',    jp: '火炎放射', tier: 1, col: 0xff8a1e, rank: 9, text: ['Burns everything right in front of you', 'The flames reach further', 'The flames reach further still'] },
    wind:    { name: 'Second wind',   jp: '不死鳥',   tier: 2, col: 0xff5a8a, rank: 10, max: 1, text: ['If the squad falls, 40% get back up. Once.'] },
    over:    { name: 'Overclock',     jp: '限界突破', tier: 2, col: 0x34e07a, rank: 11, max: 1, text: ['Guns and gadgets all work a third faster'] },
    pact:    { name: 'Kaiju pact',    jp: '怪獣盟約', tier: 2, col: 0x35c49a, rank: 13, max: 1, text: ['Riku joins every boss fight'] },
    storm:   { name: 'Thunder net',   jp: '雷網',     tier: 3, col: 0x6f8bff, max: 1, of: ['tesla', 'rico'], text: ['Every ricochet calls down lightning'] },
    napalm:  { name: 'Napalm',        jp: '焼夷弾',   tier: 3, col: 0xff5a1e, max: 1, of: ['rocket', 'fire'], text: ['Rockets leave the road burning'] },
    zero:    { name: 'Absolute zero', jp: '絶対零度', tier: 3, col: 0xa8f0ff, max: 1, of: ['ice', 'boom'], text: ['Frozen enemies burst and freeze the next'] },
    aegis:   { name: 'Aegis',         jp: '神盾',     tier: 3, col: 0xffd257, max: 1, of: ['blade', 'dome'], text: ['Every blocked hit sends out a cutting ring'] },
    suns:    { name: 'Twin suns',     jp: '双陽',     tier: 3, col: 0xffb35a, max: 1, of: ['orbital', 'crit'], text: ['Two beams, and lucky shots call for more'] },
    dragon:  { name: 'Dragon mech',   jp: '機竜',     tier: 3, col: 0xff7a3a, max: 1, of: ['mech', 'flame'], text: ['Your mechs breathe fire'] }
  };
  Object.keys(PERKS).forEach(function (id) { PERKS[id].id = id; PERKS[id].max = PERKS[id].max || 3; });
  BB.TIERS = ['Common', 'Rare', 'Legendary', 'Fusion'];

  // Three different perks for one set of doors. have = { id: rank }, rnd = random source,
  // luck pushes the odds towards the rare ones.
  BB.rollPerks = function (have, rank, rnd, luck) {
    const out = [], ids = Object.keys(PERKS), odds = [1, 0.42 + (luck || 0) * 0.7, 0.09 + (luck || 0) * 0.16];
    const open = function (p) { return (have[p.id] || 0) < p.max && (p.rank || 1) <= rank && out.indexOf(p.id) < 0; };
    const fused = ids.filter(function (id) { const p = PERKS[id]; return p.tier === 3 && open(p) && p.of.every(function (o) { return have[o]; }); });
    if (fused.length && rnd() < 0.75) out.push(fused[Math.floor(rnd() * fused.length)]);
    while (out.length < 3) {
      let total = 0;
      const pool = ids.map(function (id) { return PERKS[id]; }).filter(function (p) { return p.tier < 3 && open(p); });
      if (!pool.length) break;
      // one you already have turns up more often, so that a build can come together; so does the missing half of a fusion
      const w = pool.map(function (p) {
        let k = odds[p.tier] * (have[p.id] ? 1.7 : 1);
        if (ids.some(function (f) { const q = PERKS[f]; return q.of && !have[f] && !have[p.id] && q.of.indexOf(p.id) >= 0 && q.of.some(function (o) { return have[o]; }); })) k *= 1.6;
        total += k; return k;
      });
      let r = rnd() * total, i = 0;
      while (i < pool.length - 1 && (r -= w[i]) > 0) i++;
      out.push(pool[i].id);
    }
    for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)), t = out[i]; out[i] = out[j]; out[j] = t; }
    return out;
  };

  // ---------- commanders ----------
  // Each brings one special move. Kills charge it; Space or the round button lets it go.
  BB.COMMANDERS = [
    { id: 'sarge', name: 'Sarge',      jp: '鬼軍曹', rank: 1,  skin: 'patrol', col: '#e8352b', move: 'Carpet bomb',   mjp: '絨毯爆撃', text: 'Walks a line of bombs up the bridge.',
      look: { coat: 0x5f6d2c, legs: 0x3b441f, boots: 0x1d1b1f, skin: 0xe2a674, hat: 0x55642a, trim: 0xffc81e, visor: 0xff5a2a, scarf: 0xe8352b, pack: 0x3a3a22, head: 'helmet' } },
    { id: 'doc',   name: 'Doc',        jp: '女医',   rank: 2,  skin: 'ramen',  col: '#25a35a', move: 'Second wave',   mjp: '第二波',   text: 'Drops in fresh soldiers and a shield.',
      look: { coat: 0xf6f7f2, legs: 0x2f8f63, boots: 0x20403a, skin: 0xf0bd8e, hat: 0xffffff, trim: 0xe8352b, visor: 0x5affb0, scarf: 0x25a35a, pack: 0xe8352b, head: 'helmet' } },
    { id: 'volt',  name: 'Volt',       jp: '電撃隊長', rank: 5,  skin: 'astro',  col: '#ffc81e', move: 'Overload',    mjp: '過負荷',   text: 'Six seconds of double fire and lightning.',
      look: { coat: 0xffc81e, legs: 0x26222e, boots: 0x18151c, skin: 0xf0bd8e, hat: 0x2b2735, trim: 0xffc81e, visor: 0xfff07a, scarf: 0x26222e, pack: 0xffb01e, head: 'kabuto' } },
    { id: 'frost', name: 'Frost',      jp: '雪女',   rank: 8,  skin: 'ninja',  col: '#1aa6c8', move: 'Whiteout',      mjp: '白銀世界', text: 'Freezes the whole bridge solid.',
      look: { coat: 0xdff4ff, legs: 0x8fc4ea, boots: 0x3f6fa8, skin: 0xf3cba6, hat: 0xc4e9ff, trim: 0x2f8fe0, visor: 0x4fdcff, scarf: 0x2f6fd8, pack: 0xb8d8f0, head: 'hood' } },
    { id: 'riku',  name: 'Little Riku', jp: '陸',    rank: 12, skin: 'chick',  col: '#25c4a0', move: 'Call the kaiju', mjp: '怪獣召喚', text: 'Riku comes running. Mind your heads.' }
  ];

  // ---------- uniforms ----------
  // look is read by crowd.js: colours for each piece of clothing, and which headgear to sculpt.
  BB.SKINS = [
    { id: 'patrol', name: 'Harbour Patrol', jp: '港湾警備隊', rank: 1, card: '#e8352b', look: { coat: 0x2456c9, legs: 0x1c2f6b, boots: 0x20202a, skin: 0xf0bd8e, hat: 0xe2d5b4, trim: 0xe8352b, visor: 0x35d6ff, scarf: 0xe8352b, pack: 0x5d6a3a, head: 'helmet' } },
    { id: 'shogun', name: 'Shogun Guard', jp: '将軍親衛隊', rank: 3, card: '#e0a21c', look: { coat: 0xb3201f, legs: 0x231c26, boots: 0x18141a, skin: 0xf0bd8e, hat: 0x2a2430, trim: 0xffc02e, visor: 0xffd257, scarf: 0xf7f1e0, pack: 0x2a2430, head: 'kabuto' } },
    { id: 'ninja', name: 'Night Watch', jp: '夜警忍者', rank: 6, card: '#8a5bf0', look: { coat: 0x3a3357, legs: 0x262140, boots: 0x15121f, skin: 0xe9b98c, hat: 0x2c2748, trim: 0xb9c2d6, visor: 0x9bff5a, scarf: 0x8f4dff, pack: 0x1d1930, head: 'hood' } },
    { id: 'astro', name: 'Moon Crew', jp: '月面探検隊', rank: 10, card: '#2d3a8c', look: { coat: 0xf1f3f6, legs: 0xdfe3ea, boots: 0x5a6476, skin: 0xf0bd8e, hat: 0xf7f8fa, trim: 0xff8a1e, visor: 0x2a1c4e, scarf: 0xff8a1e, pack: 0xc3cad6, head: 'bubble' } },
    { id: 'ramen', name: 'Ramen Corps', jp: '拉麺部隊', rank: 14, card: '#2f8fd8', look: { coat: 0xfbfaf4, legs: 0x2f4a86, boots: 0x3a2a20, skin: 0xf0bd8e, hat: 0xfffdf6, trim: 0x2f6fd8, visor: 0xffffff, scarf: 0xe8352b, pack: 0xc9793a, head: 'chef' } },
    { id: 'chick', name: 'Chick Platoon', jp: 'ひよこ小隊', rank: 18, card: '#25a35a', look: { coat: 0xffcb2e, legs: 0xff8a1e, boots: 0xff7a14, skin: 0xffe08a, hat: 0xffd84a, trim: 0xff8a1e, visor: 0xffffff, scarf: 0xe8352b, pack: 0xfff4d0, head: 'chick' } },
    { id: 'gold', name: 'Golden Legion', jp: '黄金軍団', rank: 24, card: '#9c1a22', gold: true, look: { coat: 0xffffff, legs: 0xe8e8e8, boots: 0xc8c8c8, skin: 0xffffff, hat: 0xffffff, trim: 0xffffff, visor: 0x7af2ff, scarf: 0xff3a2a, pack: 0xd8d8d8, head: 'crown' } }
  ];
  BB.byId = function (list, id) { for (let i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return list[0]; };

  // ---------- ranks ----------

  BB.xpFor = function (rank) { return Math.round(90 * Math.pow(Math.max(0, rank - 1), 1.65)); };
  BB.rankOf = function (xp) { let r = 1; while (r < 99 && xp >= BB.xpFor(r + 1)) r++; return r; };
  const TITLES = [[1, 'Recruit'], [2, 'Private'], [4, 'Corporal'], [6, 'Sergeant'], [9, 'Lieutenant'], [12, 'Captain'], [15, 'Major'], [18, 'Colonel'], [21, 'General'], [24, 'Marshal'], [30, 'Legend of the bridge']];
  BB.rankTitle = function (r) { let t = TITLES[0][1]; TITLES.forEach(function (q) { if (r >= q[0]) t = q[1]; }); return t; };

  // Everything a new rank can open, in order.
  BB.MODES = [
    { id: 'campaign', name: 'Campaign', rank: 1 },
    { id: 'endless', name: 'Endless', rank: 2, text: 'Bridge after bridge, until the squad falls' },
    { id: 'daily', name: 'Daily bridge', rank: 3, text: 'One bridge a day, the same for everybody' }
  ];
  const TRACK = BB.TRACK = [];
  BB.MODES.forEach(function (m) { if (m.rank > 1) TRACK.push({ rank: m.rank, kind: 'mode', id: m.id, name: m.name, what: 'New mode' }); });
  BB.COMMANDERS.forEach(function (c) { if (c.rank > 1) TRACK.push({ rank: c.rank, kind: 'commander', id: c.id, name: c.name, what: 'New commander' }); });
  BB.SKINS.forEach(function (s) { if (s.rank > 1) TRACK.push({ rank: s.rank, kind: 'skin', id: s.id, name: s.name, what: 'New uniform' }); });
  Object.keys(PERKS).forEach(function (id) { if (PERKS[id].rank) TRACK.push({ rank: PERKS[id].rank, kind: 'perk', id: id, name: PERKS[id].name, what: 'New perk' }); });
  TRACK.sort(function (a, b) { return a.rank - b.rank; });

  // ---------- missions ----------
  // Three at a time. best: true means the goal must be reached within one run; the rest add up.
  const MISSIONS = BB.MISSIONS = {
    kills:   { goal: 200, grow: 0.4, text: function (n) { return 'Defeat ' + n + ' monsters'; } },
    brutes:  { goal: 3, grow: 0.12, text: function (n) { return 'Take down ' + n + ' brutes'; }, from: 6 },
    bloats:  { goal: 15, grow: 0.4, text: function (n) { return 'Pop ' + n + ' bloaters'; }, from: 3 },
    combo:   { goal: 40, grow: 0.35, best: true, text: function (n) { return 'Reach a combo of ' + n; } },
    coins:   { goal: 350, grow: 0.4, text: function (n) { return 'Earn ' + n + ' coins'; } },
    perks:   { goal: 6, grow: 0.08, text: function (n) { return 'Pick up ' + n + ' perks'; } },
    gates:   { goal: 30, grow: 0.12, text: function (n) { return 'Run through ' + n + ' blue gates'; } },
    bosses:  { goal: 2, grow: 0.07, text: function (n) { return 'Bring down ' + n + ' kaiju'; } },
    special: { goal: 5, grow: 0.08, text: function (n) { return 'Use your special ' + n + ' times'; } },
    crates:  { goal: 5, grow: 0.1, text: function (n) { return 'Break open ' + n + ' barrels'; } },
    peak:    { goal: 50, grow: 0.14, best: true, text: function (n) { return 'Lead a squad of ' + n; } },
    dodges:  { goal: 5, grow: 0.08, text: function (n) { return 'Dodge ' + n + ' boss attacks'; } },
    stars:   { goal: 3, grow: 0.1, text: function (n) { return 'Collect ' + n + ' stars'; } },
    metres:  { goal: 800, grow: 0.08, best: true, text: function (n) { return 'Run ' + n + ' metres in one endless go'; }, rank: 2 },
    gold:    { goal: 1, grow: 0.1, text: function (n) { return n > 1 ? 'Catch ' + n + ' golden runners' : 'Catch a golden runner'; }, from: 3 },
    fusion:  { goal: 1, grow: 0.07, text: function (n) { return n > 1 ? 'Make ' + n + ' fusions' : 'Make a perk fusion'; }, from: 5, rank: 2 }
  };
  const round = function (n) { return n < 12 ? Math.round(n) : n < 120 ? Math.round(n / 5) * 5 : Math.round(n / 50) * 50; };
  BB.newMission = function (save) {
    const busy = save.missions.map(function (m) { return m.id; }), rank = BB.rankOf(save.xp);
    const pool = Object.keys(MISSIONS).filter(function (id) { const m = MISSIONS[id]; return busy.indexOf(id) < 0 && id !== save.lastMission && save.level >= (m.from || 1) && rank >= (m.rank || 1); });
    const id = pool[Math.floor(Math.random() * pool.length)], step = Math.min(12, save.missionsDone || 0), m = MISSIONS[id];
    return { id: id, goal: Math.max(1, round(m.goal * (1 + step * m.grow))), p: 0, coins: 60 + step * 25 };
  };
  BB.fillMissions = function (save) { while (save.missions.length < 3) save.missions.push(BB.newMission(save)); };

  // ---------- the daily bridge ----------

  const DAILIES = [
    { id: 'brutes', name: 'Heavyweights', text: 'Brutes everywhere, and double coins', brutes: 1, coins: 2 },
    { id: 'runners', name: 'Rush hour', text: 'Nearly everything runs', runners: 1, coins: 1.5 },
    { id: 'bloaters', name: 'Chain reaction', text: 'Bloaters by the dozen', bloaters: 1, coins: 1.5 },
    { id: 'glass', name: 'Glass cannon', text: 'Triple damage, but every hit costs double', dmg: 3, frail: 2, coins: 2 },
    { id: 'lucky', name: 'Lucky day', text: 'Every door is rare or better', luck: 6, coins: 1.5 },
    { id: 'crowd', name: 'Full house', text: 'Start with 30 more soldiers. So do they', squad: 30, coins: 1.5 }
  ];
  BB.today = function () { const d = new Date(); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); };
  BB.daily = function (day) { const r = BB.mulberry32(day * 31 + 7); r(); return { day: day, seed: Math.floor(r() * 1e9) + 1, theme: Math.floor(r() * 6), mods: DAILIES[Math.floor(r() * DAILIES.length)] }; };
})(window.BB);
