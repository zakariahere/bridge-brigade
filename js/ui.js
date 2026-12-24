// Everything on top of the 3D picture: the poster menu and its sheets, what you see during a run,
// the big moments (title cards, cut-ins, perk cards) and the newspaper at the end. It only shows
// things: the rules live in game.js, which calls in here when something happens.
(function (BB) {
  'use strict';

  const UI = BB.UI = {};
  const I = BB.Icons, P = BB.Portraits, clamp = BB.clamp;
  const $ = function (id) { return document.getElementById(id); };
  const touch = window.matchMedia && window.matchMedia('(hover: none)').matches;
  const pos = { x: 0, y: 0, visible: true };
  const el = {}, cache = {};
  const timers = [];
  let pulse = 0, comboHit = 0, open = '', late = 1, armed = 0, readyAt = 0, haul = null, tipT = 0, holdT = 0;

  // ---------- small tools ----------

  // Touching the page is the slow part, so only write what actually changed.
  function text(node, key, value) { if (cache[key] !== value) { cache[key] = value; node.textContent = value; } }
  function css(node, key, name, value) { if (cache[key] !== value) { cache[key] = value; node.style.setProperty(name, value); } }
  function show(node, on) { node.classList.toggle('hidden', !on); }
  function hex(n) { return typeof n === 'string' ? n : '#' + ('000000' + n.toString(16)).slice(-6); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function later(ms, fn) { timers.push(setTimeout(fn, ms)); }
  function stopTimers() { while (timers.length) clearTimeout(timers.pop()); haul = null; }
  // Playing a CSS animation again needs the class gone, the layout read, and the class put back.
  function again(node, cls) { node.classList.remove(cls); void node.offsetWidth; node.classList.add(cls); }
  function pic(kind, id, cls) { return '<canvas class="pic ' + (cls || '') + '" data-pic="' + kind + ':' + id + '"></canvas>'; }
  function setPic(node, key) { node.dataset.pic = key; P.fill(node.parentNode); }
  function stars(n) { let s = ''; for (let i = 0; i < 3; i++) s += I.svg(i < n ? 'star' : 'star0'); return s; }
  function pips(n, max) { let s = ''; for (let i = 0; i < max; i++) s += '<u' + (i < n ? ' class="on"' : '') + '></u>'; return '<span class="pips">' + s + '</span>'; }
  function perkBadge(p, rank) { return '<span class="badge t' + p.tier + '" style="--col:' + hex(p.col) + '" title="' + esc(p.name) + '">' + I.svg(p.id) + (rank && p.max > 1 ? pips(rank, p.max) : '') + '</span>'; }
  // Save.clean() has already made everything in a save a number. Escaping it here as well costs nothing, and
  // still holds on the day a new field is forgotten over there.
  function figures(list) { return list.map(function (f) { return '<div><dt>' + f[0] + '</dt><dd>' + esc(f[1]) + '</dd></div>'; }).join(''); }
  const chapter = function (n) { return '第' + n + '話'; };
  const plural = function (n, one, many) { return BB.fmt(n) + ' ' + (n === 1 ? one : many || one + 's'); };

  // ---------- setting up ----------

  UI.init = function () {
    document.querySelectorAll('[id]').forEach(function (n) { el[n.id.replace(/-(.)/g, function (m, c) { return c.toUpperCase(); })] = n; });
    document.querySelectorAll('i[data-icon]').forEach(function (n) { n.innerHTML = I.svg(n.dataset.icon); });
    const svg = '<svg viewBox="0 0 440 44" preserveAspectRatio="none"><path d="M0 30Q60 26 96 5Q220 50 344 5Q380 26 440 30M96 3V40M344 3V40' +
      [24, 48, 72, 120, 145, 170, 195, 220, 245, 270, 295, 320, 368, 392, 416].map(function (x) { const u = (x - 220) / 124; return 'M' + x + ' ' + (Math.abs(u) < 1 ? 27.500 - 22.500 * u * u * u * u * 0.4 - 22.500 * u * u * 0.6 : 5 + 25 * Math.pow((Math.abs(x - 220) - 124) / 96, 0.62)).toFixed(1) + 'V36'; }).join('') + '"/><path class="deck" d="M0 38H440"/></svg>';
    document.querySelectorAll('#route .line').forEach(function (n) { n.innerHTML = svg; });

    const click = function (id, fn) { $(id).addEventListener('click', function () { BB.Audio.init(); BB.Audio.click(); fn(); }); };
    click('b-play', function () { BB.Game.start(); });
    click('b-prev', function () { BB.Game.select(-1); });
    click('b-next', function () { BB.Game.select(1); });
    click('b-pause', function () { BB.Game.pause(); });
    click('b-resume', function () { BB.Game.resume(); });
    click('b-restart', function () { BB.Game.start(); });
    click('b-quit', function () { BB.Game.toMenu(); });
    click('b-close', function () { UI.sheet(''); });
    click('b-settings', function () { UI.sheet('settings'); });
    click('b-pause-set', function () { UI.sheet('settings'); });
    click('rank', function () { UI.sheet('missions'); });
    el.special.addEventListener('click', function () { BB.Audio.init(); BB.Game.special(); el.special.blur(); });
    el.nav.addEventListener('click', function (e) { const b = e.target.closest('button'); if (b) { BB.Audio.init(); BB.Audio.click(); UI.sheet(b.dataset.sheet); } });
    el.modes.addEventListener('click', function (e) { const b = e.target.closest('button'); if (b && !b.disabled) { BB.Audio.init(); BB.Audio.click(); BB.Game.setMode(b.dataset.mode); } });

    // Anything you can buy, choose or switch inside a sheet or on the results page says so with data-do.
    document.addEventListener('click', function (e) {
      const b = e.target.closest('[data-do]');
      if (!b || b.disabled) return;
      BB.Audio.init();
      const q = b.dataset.do.split(':');
      if (ACT[q[0]]) ACT[q[0]](q[1], b);
    });
    // Holding a buy button keeps buying.
    document.addEventListener('pointerdown', function (e) {
      const b = e.target.closest('[data-do^="buy:"]');
      clearInterval(holdT);
      if (!b) return;
      const id = b.dataset.do.split(':')[1], t0 = performance.now();
      holdT = setInterval(function () { if (performance.now() - t0 > 420 && !buy(id)) clearInterval(holdT); }, 110);
    });
    ['pointerup', 'pointercancel', 'blur'].forEach(function (n) { window.addEventListener(n, function () { clearInterval(holdT); }); });
    // Tapping a perk card walks the squad to that door.
    el.draft.addEventListener('pointerdown', function (e) { const c = e.target.closest('.perk'); if (c && BB.steerTo) { e.preventDefault(); BB.steerTo((+c.dataset.lane - 1) * 3.85); } });
    document.body.classList.toggle('touch', touch);
  };

  // ---------- things you can press ----------

  function buy(id) {
    const save = BB.Save.data, u = BB.byId(BB.UPGRADES, id), lvl = save.up[id], cost = BB.upgradeCost(u, lvl);
    if (lvl >= u.max || save.coins < cost) return false;
    save.coins -= cost;
    save.up[id] = lvl + 1;
    BB.Save.save();
    BB.Audio.buy();
    BB.Game.refreshStats();
    refresh();
    document.querySelectorAll('[data-do="buy:' + id + '"]').forEach(function (n) { again(n, 'bought'); });
    return true;
  }
  function toggle(key, apply) { const s = BB.Save.data; s[key] = !s[key]; apply(s[key]); BB.Save.save(); BB.Audio.click(); refresh(); }
  const ACT = {
    buy: buy,
    skin: function (id) {
      const s = BB.byId(BB.SKINS, id);
      if (BB.rankOf(BB.Save.data.xp) < s.rank) return;
      BB.Save.data.skin = id; BB.Save.save(); BB.Audio.buy();
      BB.Crowd.wear(s); refresh();
    },
    cmd: function (id) {
      const c = BB.byId(BB.COMMANDERS, id);
      if (BB.rankOf(BB.Save.data.xp) < c.rank) return;
      BB.Save.data.cmd = id; BB.Save.save(); BB.Audio.buy(); refresh();
    },
    sfx: function () { toggle('sfx', BB.Audio.setSfx); },
    music: function () { toggle('music', BB.Audio.setMusic); },
    fx: function () { toggle('fx', function (on) { BB.Post.enabled = on; }); },
    copy: function (x, b) {
      const box = $('save-code'), done = function () { answer(b, 'Copied'); }, byHand = function () { answer(b, 'Press Ctrl+C'); };
      box.value = BB.Save.code(); box.select();
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(box.value).then(done, byHand);
      else if (document.execCommand('copy')) done(); else byHand();
    },
    load: function (x, b) {
      const box = $('save-code');
      if (BB.Save.fromCode(box.value)) { applySave(); UI.sheet(''); BB.Game.toMenu(); } else { answer(b, 'That is not a save code'); again(b, 'no'); }
    },
    // erasing everything takes a second press within four seconds
    reset: function (x, b) {
      const now = performance.now();
      if (armed && now - armed < 4000) { armed = 0; BB.Save.reset(); applySave(); UI.sheet(''); BB.Game.sel = 1; BB.Game.toMenu(); return; }
      armed = now; b.textContent = 'Press again to erase it all';
      setTimeout(function () { if (armed === now) { armed = 0; b.textContent = 'Erase my progress'; } }, 4000);
    },
    next: function () { BB.Audio.click(); BB.Game.start(); },
    menu: function () { BB.Audio.click(); BB.Game.toMenu(); }
  };
  // A button says how it went, then goes back to what it does.
  function answer(b, text) {
    const was = b.dataset.was || (b.dataset.was = b.textContent);
    b.textContent = text;
    clearTimeout(+b.dataset.t);
    b.dataset.t = setTimeout(function () { b.textContent = was; }, 2600);
  }
  function applySave() {
    const s = BB.Save.data;
    BB.Audio.setSfx(s.sfx); BB.Audio.setMusic(s.music); BB.Post.enabled = s.fx;
    BB.Crowd.wear(BB.byId(BB.SKINS, s.skin));
  }
  function refresh() { if (BB.Game.state === 'menu') UI.refreshMenu(); else { if (open) fillSheet(); if (BB.Game.state === 'result') quickShop(); } }

  // ---------- the poster menu ----------

  function affordable() { const s = BB.Save.data; return BB.UPGRADES.filter(function (u) { return s.up[u.id] < u.max && s.coins >= BB.upgradeCost(u, s.up[u.id]); }).length; }
  function nextUnlock(rank) { return BB.TRACK.filter(function (u) { return u.rank > rank; })[0]; }
  function unlockWord(u) { return u.kind === 'mode' ? u.name + ' mode' : u.kind === 'perk' ? u.name : u.name; }

  UI.refreshMenu = function () {
    const G = BB.Game, save = BB.Save.data, sel = G.sel, rank = BB.rankOf(save.xp), lo = BB.xpFor(rank), hi = BB.xpFor(rank + 1), nx = nextUnlock(rank);
    text(el.mCoins, 'mCoins', BB.fmt(save.coins));
    text(el.mStars, 'mStars', String(BB.totalStars(save)));
    text(el.rankN, 'rankN', String(rank));
    text(el.rankT, 'rankT', BB.rankTitle(rank));
    css(el.rankBar, 'rankBar', '--k', ((save.xp - lo) / (hi - lo)).toFixed(3));
    el.rankNext.innerHTML = nx ? 'Rank ' + nx.rank + ' brings <b>' + esc(unlockWord(nx)) + '</b>' : 'Everything is unlocked';

    el.modes.innerHTML = BB.MODES.map(function (m) {
      const locked = rank < m.rank;
      return '<button role="tab" data-mode="' + m.id + '" aria-selected="' + (G.mode === m.id) + '"' + (locked ? ' disabled' : '') + '>' + I.svg(locked ? 'lock' : m.id) + '<span>' + m.name + (locked ? '<small>Rank ' + m.rank + '</small>' : '') + '</span></button>';
    }).join('');

    const camp = G.mode === 'campaign', biome = BB.BIOMES[G.level.theme];
    el.plate.classList.toggle('steps', camp);
    el.bPrev.disabled = !camp || sel <= 1;
    el.bNext.disabled = !camp || sel >= save.level;
    if (camp) {
      const n = save.bosses[BB.biomeOf(sel)] || 0;
      el.pJp.textContent = chapter(sel);
      el.pName.textContent = biome.name;
      el.pSub.innerHTML = 'Level ' + sel + (sel < save.level ? '<span class="stars">' + stars(BB.starsOf(save, sel)) + '</span>' : '<mark>' + (n ? esc(biome.boss.name) + ' is back' : 'New') + '</mark>');
    } else if (G.mode === 'endless') {
      el.pJp.textContent = '無限橋';
      el.pName.textContent = 'Endless';
      el.pSub.textContent = save.best.metres ? 'Best ' + BB.fmt(save.best.metres) + ' m, bridge ' + save.best.stage : 'Bridge after bridge, until the squad falls';
    } else {
      const d = G.run.daily || BB.daily(BB.today()), q = save.daily, done = q.day === d.day;
      el.pJp.textContent = '本日の橋';
      el.pName.textContent = d.mods.name;
      el.pSub.textContent = done ? 'Best today ' + BB.fmt(q.best) + ' m. ' + plural(q.streak, 'day') + ' in a row' : d.mods.text;
    }

    const n = affordable();
    badge(el.nUpgrades, n || '');
    const fresh = BB.TRACK.filter(function (u) { return u.rank > (save.rankSeen || 1) && u.rank <= rank && (u.kind === 'skin' || u.kind === 'commander'); }).length;
    badge(el.nCrew, fresh || '');
    badge(el.nMissions, ''); badge(el.nBook, '');
    if (open) fillSheet();
  };
  function badge(node, v) { node.textContent = v; show(node, v !== ''); }

  UI.showMenu = function () {
    [el.hud, el.pause, el.result].forEach(function (n) { show(n, false); });
    show(el.menu, true);
    again(el.menu, 'enter');
    clearRun();
    UI.refreshMenu();
    P.want('kaiju:' + BB.Game.level.theme, true);
    P.want('cmd:' + BB.Save.data.cmd, true);
  };

  // ---------- the sheets ----------

  const SHEETS = {
    upgrades: ['Upgrades', '強化', function () {
      const s = BB.Save.data, st = BB.stats(s), x = function (v) { return '×' + v.toFixed(2); }, pc = function (v) { return Math.round(v * 100) + '%'; }, up = s.up;
      const now = {
        squad: [st.squad, st.squad + 1, 'soldiers at the start'], dmg: [x(1 + 0.12 * up.dmg), x(1 + 0.12 * (up.dmg + 1)), 'bullet damage'], rate: [x(1 + 0.06 * up.rate), x(1 + 0.06 * (up.rate + 1)), 'fire rate'],
        armor: [pc(st.armor), pc(Math.min(0.6, st.armor + 0.04)), 'of hits are blocked'], income: [x(st.income), x(st.income + 0.1), 'coins from everything']
      };
      return '<p class="lead">Yours for good, on every bridge. Hold a price to keep buying.</p><ul class="shop">' + BB.UPGRADES.map(function (u) {
        const lvl = up[u.id], max = lvl >= u.max, cost = BB.upgradeCost(u, lvl), q = now[u.id];
        return '<li><span class="badge" style="--col:' + UPCOL[u.id] + '">' + I.svg(u.id) + '</span><div><b>' + u.name + '</b><small>Level ' + esc(lvl) + '</small><p>' + (max ? '<b>' + q[0] + '</b> ' : '<s>' + q[0] + '</s> <b>' + q[1] + '</b> ') + q[2] + '</p></div>' + price('buy:' + u.id, max ? 'Full' : cost, max || s.coins < cost) + '</li>';
      }).join('') + '</ul>';
    }],
    crew: ['Crew', '隊員', function () {
      const s = BB.Save.data, rank = BB.rankOf(s.xp);
      s.rankSeen = rank; BB.Save.save();
      const lock = function (r) { return rank < r ? '<span class="lock">' + I.svg('lock') + 'Rank ' + r + '</span>' : ''; };
      return '<h3>Who leads</h3><p class="lead">Your commander brings one special move. Kills charge it.</p><ul class="cards wide">' + BB.COMMANDERS.map(function (c) {
        const on = s.cmd === c.id, no = rank < c.rank;
        return '<li><button data-do="cmd:' + c.id + '" class="menko' + (on ? ' on' : '') + (no ? ' no' : '') + '" style="--col:' + c.col + '" aria-pressed="' + on + '"' + (no ? ' disabled' : '') + '><span class="art">' + pic('cmd', c.id) + '<span class="jp">' + c.jp + '</span></span>' +
          '<span class="txt"><b>' + c.name + '</b><em>' + c.move + '</em><span>' + c.text + '</span></span>' + lock(c.rank) + '</button></li>';
      }).join('') + '</ul><h3>What they wear</h3><ul class="cards">' + BB.SKINS.map(function (k) {
        const on = s.skin === k.id, no = rank < k.rank;
        return '<li><button data-do="skin:' + k.id + '" class="menko' + (on ? ' on' : '') + (no ? ' no' : '') + '" style="--col:' + k.card + '" aria-pressed="' + on + '"' + (no ? ' disabled' : '') + '><span class="art">' + pic('skin', k.id) + '<span class="jp">' + k.jp + '</span></span><span class="txt"><b>' + k.name + '</b></span>' + lock(k.rank) + '</button></li>';
      }).join('') + '</ul>';
    }],
    missions: ['Missions', '任務', function () {
      const s = BB.Save.data, rank = BB.rankOf(s.xp), lo = BB.xpFor(rank), hi = BB.xpFor(rank + 1);
      const list = s.missions.map(function (m) { return missionRow({ text: BB.MISSIONS[m.id].text(m.goal), from: m.p, to: m.p, goal: m.goal, coins: m.coins }); }).join('');
      const track = BB.TRACK.filter(function (u) { return u.rank > rank; }).slice(0, 6).map(function (u) {
        return '<li><span class="hanko"><b>' + u.rank + '</b></span>' + unlockArt(u) + '<div><small>' + u.what + '</small><b>' + esc(u.name) + '</b></div></li>';
      }).join('');
      return '<p class="lead">Finish one and a new one takes its place.</p><ul class="missions">' + list + '</ul><h3>Rank ' + rank + ', ' + BB.rankTitle(rank).toLowerCase() + '</h3><p class="lead">' + BB.fmt(hi - s.xp) + ' more points to rank ' + (rank + 1) + '. Kills, stars, distance and missions all count.</p><span class="bar big"><i style="--k:' + ((s.xp - lo) / (hi - lo)).toFixed(3) + '"></i></span>' +
        (track ? '<h3>Coming up</h3><ul class="track">' + track + '</ul>' : '');
    }],
    book: ['Scrapbook', '怪獣図鑑', function () {
      const s = BB.Save.data, best = s.best;
      const facts = [['Monsters beaten', BB.fmt(s.kills)], ['Stars', BB.totalStars(s)], ['Longest endless run', best.metres ? BB.fmt(best.metres) + ' m' : 'Not run yet'], ['Daily streak', plural(s.daily.streak || 0, 'day')], ['Missions done', s.missionsDone || 0], ['Runs', s.runs || 0]];
      return '<ul class="cards kaiju">' + BB.BIOMES.map(function (b, i) {
        const n = s.bosses[i] || 0;
        return '<li><div class="menko still' + (n ? '' : ' unseen') + '" style="--col:' + hex(b.boss.hex) + '"><span class="art">' + pic('kaiju', i) + '<span class="jp">' + b.boss.jp + '</span></span><span class="txt"><b>' + (n ? b.boss.name : 'Not beaten yet') + '</b><span>' + (n ? esc(b.boss.title) + '. Beaten ' + (n === 1 ? 'once' : n === 2 ? 'twice' : esc(n) + ' times') : 'Lives off ' + b.name) + '</span></span></div></li>';
      }).join('') + '</ul><h3>For the record</h3><dl class="facts">' + figures(facts) + '</dl>';
    }],
    settings: ['Settings', '設定', function () {
      const s = BB.Save.data, sw = function (id, icon, name, what) { return '<li><button class="switch" role="switch" aria-checked="' + !!s[id] + '" data-do="' + id + '">' + I.svg(icon) + '<span><b>' + name + '</b><small>' + what + '</small></span><i></i></button></li>'; };
      return '<ul class="switches">' + sw('sfx', 'sound', 'Sound effects', 'Shots, roars and coins') + sw('music', 'music', 'Music', 'It follows what happens on the bridge') + (BB.Post.supported ? sw('fx', 'fx', 'Film look', 'Glow, focus and colour. Turn it off if the game stutters') : '') + '</ul>' +
        '<h3>Your save</h3><p class="lead">Progress stays in this browser, at this address. Copy the code to carry it somewhere else.</p><textarea id="save-code" rows="3" spellcheck="false" placeholder="Paste a save code here to load it" aria-label="Save code"></textarea><div class="row"><button class="btn" data-do="copy">Copy my save</button><button class="btn" data-do="load">Load this code</button></div><button class="btn plain" data-do="reset">Erase my progress</button>';
    }]
  };
  const UPCOL = { squad: '#2f6fd8', dmg: '#e8352b', rate: '#ffb01e', armor: '#25a35a', income: '#8f6bff' };
  function price(act, cost, off) { return '<button class="price" data-do="' + act + '"' + (off ? ' disabled' : '') + '>' + (cost === 'Full' ? 'Full' : I.svg('coins') + BB.fmt(cost)) + '</button>'; }
  function unlockArt(u) {
    if (u.kind === 'perk') return perkBadge(BB.PERKS[u.id]);
    if (u.kind === 'mode') return '<span class="badge" style="--col:#1aa6c8">' + I.svg(u.id) + '</span>';
    const q = u.kind === 'skin' ? BB.byId(BB.SKINS, u.id).card : BB.byId(BB.COMMANDERS, u.id).col;
    return '<span class="mini" style="--col:' + q + '">' + pic(u.kind === 'skin' ? 'skin' : 'cmd', u.id) + '</span>';
  }
  function missionRow(m) {
    const done = m.to >= m.goal, a = clamp(m.from / m.goal, 0, 1), b = clamp(m.to / m.goal, 0, 1);
    return '<li class="' + (done ? 'done' : '') + '"><div><b>' + esc(m.text) + '</b><span class="bar"><i style="--a:' + a.toFixed(3) + ';--k:' + b.toFixed(3) + '"></i></span></div><span class="pay">' + (done ? '<span class="hanko tick">' + I.svg('check') + '</span>' : '<small>' + BB.fmt(Math.floor(m.to)) + ' of ' + BB.fmt(m.goal) + '</small>') + '<b>' + I.svg('coins') + esc(m.coins) + '</b></span></li>';
  }

  function fillSheet() {
    const q = SHEETS[open], y = el.sBody.scrollTop;
    el.sTitle.textContent = q[0]; el.sJp.textContent = q[1];
    el.sBody.innerHTML = q[2]();
    el.sBody.scrollTop = y;
    P.fill(el.sBody);
  }
  UI.sheet = function (name) {
    if (name && name === open) name = '';
    const was = open;
    open = name || '';
    document.body.classList.toggle('sheet-open', !!open);
    el.sheet.className = open ? 'on ' + open : el.sheet.className.replace('on', '').trim();
    el.sheet.inert = !open;
    if (open) { el.sBody.scrollTop = 0; fillSheet(); if (!touch) el.bClose.focus({ preventScroll: true }); }
    else if (was) { UI.refreshMenu(); const b = document.querySelector('[data-sheet="' + was + '"]'); if (b && !touch) b.focus({ preventScroll: true }); }
  };
  UI.isOpen = function () { return open; };

  // ---------- during a run ----------

  // Everything that only makes sense in the middle of a run goes back to rest.
  function clearRun() {
    stopTimers();
    if (open) UI.sheet('');
    el.draft.className = ''; el.draft.innerHTML = '';
    el.banner.className = el.place.className = el.cutin.className = el.tip.className = '';
    el.toasts.innerHTML = '';
    el.frost.classList.remove('on'); el.combo.className = ''; el.special.className = '';
    el.bossbar.className = 'hidden'; el.hud.classList.remove('boss');
    UI.cine(null);
    ['frz', 'combo', 'tier', 'comboOn', 'fill', 'late', 'badgeVis', 'sp'].forEach(function (k) { delete cache[k]; });
    late = 1; tipT = 0;
  }

  UI.showHUD = function (G) {
    [el.menu, el.pause, el.result].forEach(function (n) { show(n, false); });
    show(el.hud, true);
    clearRun();
    const c = BB.byId(BB.COMMANDERS, BB.Save.data.cmd), t = G.level.theme, boss = BB.BIOMES[t].boss;
    el.special.style.setProperty('--col', c.col); el.cutin.style.setProperty('--col', c.col);
    setPic(el.specialPic, 'cmd:' + c.id); setPic(el.cutinPic, 'cmd:' + c.id);
    setPic(el.routePic, 'kaiju:' + t); setPic(el.bossPic, 'kaiju:' + t);
    el.hud.style.setProperty('--boss', hex(boss.hex));
    show(el.hMetres, G.run.mode !== 'campaign');
    UI.setBuffs(G);
    UI.specialReady(G.run.sp >= 1);
  };

  // A film's place card: which episode, and where.
  UI.place = function (G) {
    const run = G.run, b = BB.BIOMES[G.level.theme], camp = run.mode === 'campaign';
    el.place.innerHTML = '<span class="jp">' + (camp ? chapter(G.level.level) : run.mode === 'daily' && run.stage === 1 ? '本日の橋' : '第' + run.stage + '橋') + '</span><b>' + b.name + '</b><small>' + (camp ? 'Level ' + G.level.level : run.mode === 'daily' && run.stage === 1 ? esc(run.mods.name) + ': ' + esc(run.mods.text).toLowerCase() : 'Bridge ' + run.stage) + '</small><span class="jp side">' + b.jp + '</span>';
    again(el.place, 'show');
    BB.Audio.clap();
    if (BB.Save.data.runs <= 2 && run.stage === 1) UI.tip(touch ? 'Drag anywhere to steer the squad' : 'Move the mouse to steer the squad');
  };

  UI.setBuffs = function (G) {
    const run = G.run, out = [], x = function (v) { return '×' + (Math.round(v * 10) / 10); };
    const chip = function (icon, v) { out.push('<span class="chip">' + I.svg(icon) + '<b>' + v + '</b></span>'); };
    if (run.dmgMul > 1.001) chip('dmg', x(run.dmgMul));
    if (run.rateMul > 1.001) chip('rate', x(run.rateMul));
    if (run.multi > 1) chip('multi', '×' + run.multi);
    el.kit.innerHTML = (out.length ? '<div>' + out.join('') + '</div>' : '') + '<div>' + Object.keys(run.perks).map(function (id) { return perkBadge(BB.PERKS[id], run.perks[id]); }).join('') + '</div>';
  };

  UI.pulse = function () { pulse = 1; };
  UI.comboTier = function () { comboHit = 1.6; again(el.combo, 'up'); };
  UI.hurt = function (k) { el.hurt.style.setProperty('--k', (0.35 + 0.65 * clamp(k || 0, 0, 1)).toFixed(2)); again(el.hurt, 'go'); };
  UI.flash = function () { again(el.flash, 'go'); };

  UI.banner = function (msg, kind, icon) {
    el.banner.innerHTML = (icon && I.has(icon) ? I.svg(icon) : '') + '<b>' + esc(msg) + '</b>';
    el.banner.className = kind || '';
    again(el.banner, 'show');
  };
  UI.tip = function (msg) { el.tip.textContent = msg; again(el.tip, 'show'); tipT = 4.6; };
  UI.toast = function (msg) {
    const n = document.createElement('div');
    n.className = 'toast'; n.innerHTML = '<span class="hanko tick">' + I.svg('check') + '</span><b>' + esc(msg) + '</b>';
    el.toasts.appendChild(n);
    later(3400, function () { n.remove(); });
  };

  // Three doors, three cards: the one you are heading for steps forward.
  UI.draft = function (dr, have) {
    if (!dr) { el.draft.classList.remove('on'); return; }
    el.tip.classList.remove('show');
    el.draft.innerHTML = dr.opts.map(function (id, i) {
      const p = BB.PERKS[id], r = (have[id] || 0) + 1;
      return '<div class="perk t' + p.tier + '" data-lane="' + i + '" style="--col:' + hex(p.col) + ';--i:' + i + '"><span class="art">' + I.svg(id) + '<span class="jp">' + p.jp + '</span></span><span class="tier">' + (r > 1 ? 'Rank ' + r : BB.TIERS[p.tier]) + '</span><b>' + p.name + '</b><p>' + p.text[Math.min(r, p.text.length) - 1] + '</p>' +
        (p.of ? '<small>' + BB.PERKS[p.of[0]].name + ' and ' + BB.PERKS[p.of[1]].name.toLowerCase() + '</small>' : p.max > 1 ? pips(r, p.max) : '') + '</div>';
    }).join('');
    el.draft.className = 'on';
    UI.draftLane(dr.lane);
  };
  UI.draftLane = function (lane) { for (let i = 0; i < el.draft.children.length; i++) el.draft.children[i].classList.toggle('sel', i === lane); };
  UI.picked = function (p, rank) {
    el.banner.innerHTML = '<span class="badge t' + p.tier + '" style="--col:' + hex(p.col) + '">' + I.svg(p.id) + '</span><b>' + p.name + '</b><small>' + (p.tier === 3 ? 'Fusion!' : rank > 1 ? 'Rank ' + rank : BB.TIERS[p.tier]) + '</small>';
    el.banner.className = 'got t' + p.tier;
    again(el.banner, 'show');
  };

  UI.specialReady = function (on) { el.special.classList.toggle('ready', !!on); };
  UI.cutin = function (c) {
    el.banner.classList.remove('show'); el.place.classList.remove('show');
    el.cutinJp.textContent = c.mjp; el.cutinMove.textContent = c.move;
    again(el.cutin, 'go');
  };

  // Letterbox bars and a title card; null puts the run's own furniture back.
  UI.cine = function (info, theme) {
    el.cine.classList.toggle('on', !!info);
    el.hud.classList.toggle('cine', !!info);
    if (!info) return;
    [el.banner, el.place, el.tip].forEach(function (n) { n.classList.remove('show'); });      // nothing may talk over the star's entrance
    el.cineJp.textContent = info.jp; el.cineName.textContent = info.name; el.cineTitle.textContent = info.title;
    el.cine.style.setProperty('--boss', hex(info.hex));
    again(el.cine, 'on');
  };
  UI.showBoss = function (info) {
    el.bossName.textContent = info.name; el.bossJp.textContent = info.jp; el.bossState.textContent = '';
    el.bossbar.className = ''; el.hud.classList.add('boss');
  };
  UI.weak = function (on) { el.bossbar.classList.toggle('weak', !!on); el.bossState.textContent = on ? 'Winded: double damage' : el.bossbar.classList.contains('rage') ? 'Furious' : ''; };
  UI.enrage = function (on) { el.bossbar.classList.toggle('rage', !!on); if (on) el.bossState.textContent = 'Furious'; };
  UI.wipe = function () { again(el.wipe, 'go'); };

  // The dress rehearsal, behind the curtain. The browser paints the page with small programs of its own and
  // builds each one when it first meets that way of painting (a letter with an outline, a slanted edge, a
  // soft shadow), up to a tenth of a second for some. So everything that pops up in the heat of a run gets
  // painted once while nobody is steering yet. style.css puts them all on stage; showMenu() clears it again.
  const doubles = [];
  UI.rehearse = function (on) {
    document.documentElement.classList.toggle('rehearse', on);
    if (!on) { el.wipe.className = ''; while (doubles.length) doubles.pop().remove(); UI.showMenu(); return; }
    const G = BB.Game, boss = BB.BIOMES[G.level.theme].boss, c = BB.byId(BB.COMMANDERS, BB.Save.data.cmd), ids = Object.keys(BB.PERKS);
    const one = function (tier) { return ids.find(function (id) { return BB.PERKS[id].tier === tier; }); };
    UI.showHUD(G);
    show(el.menu, true);
    UI.showBoss(boss); UI.cine(boss); UI.cutin(c); UI.wipe();
    UI.place(G);
    el.kit.innerHTML = '<div><span class="chip">' + I.svg('dmg') + '<b>×2</b></span></div><div>' + [0, 1, 2, 3].map(one).filter(Boolean).map(function (id) { return perkBadge(BB.PERKS[id], 1); }).join('') + '</div>';
    el.combo.className = 'on t2'; el.comboN.textContent = '40'; el.comboL.textContent = 'Combo';
    el.countN.textContent = '20'; el.countSn.textContent = '3'; el.special.className = 'ready';
    UI.draft({ opts: [one(1), one(2), one(3)], lane: 1 }, {});
    // there is one banner and it has many faces: a stand-in for each
    [1, 2, 3].map(one).forEach(function (id) { UI.picked(BB.PERKS[id], 1); doubles.push(document.body.appendChild(el.banner.cloneNode(true))); });
    UI.banner('Bridge cleared', 'gold', 'coins'); UI.tip('Hold the bridge'); UI.toast('Hold the bridge');
  };

  UI.showPause = function (on) {
    show(el.pause, on);
    if (!on) { if (open) UI.sheet(''); return; }
    const run = BB.Game.run, ids = Object.keys(run.perks);
    el.pauseKit.innerHTML = ids.length ? '<ul>' + ids.map(function (id) { const p = BB.PERKS[id], r = run.perks[id]; return '<li>' + perkBadge(p, r) + '<div><b>' + p.name + '</b><span>' + p.text[r - 1] + '</span></div></li>'; }).join('') + '</ul>' : '<p>No perks yet. Run through a door to pick one up.</p>';
    el.bResume.focus({ preventScroll: true });
  };

  // ---------- the newspaper ----------

  // The picture on the front page: whatever was on screen a moment ago, printed in dots.
  const shot = { w: 720, h: 430, ready: false, c: null };
  UI.photo = function (canvas) {
    const w = shot.w, h = shot.h, c = shot.c || (shot.c = document.createElement('canvas')), x = c.getContext('2d', { willReadFrequently: true });
    c.width = w; c.height = h;
    // Crop like a press photographer: in on the monster if there is one, else on where the squad stood.
    const G = BB.Game, b = G.boss, W = BB.World, px = canvas.width / window.innerWidth, big = b.active;
    if (big) W.project(b.x, 8.5, -b.d, pos); else W.project(G.squad.x, 1.8, -G.squad.d - 4, pos);
    const k = Math.max(w / canvas.width, h / canvas.height) * (canvas.width < canvas.height ? 1 : !big ? 1.3 : G.run.result === 'lose' ? 1.4 : 1.65), sw = w / k, sh = h / k;
    x.drawImage(canvas, clamp(pos.x * px - sw / 2, 0, canvas.width - sw), clamp(pos.y * px - sh * (big ? 0.5 : 0.6), 0, canvas.height - sh), sw, sh, 0, 0, w, h);
    const img = x.getImageData(0, 0, w, h), d = img.data, PITCH = 1.12, S = Math.SQRT1_2 * PITCH;
    // a blurred copy (shrunk to a stamp and blown up again) shows what is light or dark for its
    // surroundings; pushing that difference is what makes a monster stand out from the sky behind it
    const s = shot.s || (shot.s = document.createElement('canvas'));
    s.width = 40; s.height = 24;
    s.getContext('2d').drawImage(c, 0, 0, 40, 24);
    x.imageSmoothingQuality = 'high';
    x.drawImage(s, 0, 0, w, h);
    const soft = x.getImageData(0, 0, w, h).data;
    for (let i = 0; i < d.length; i += 4) { const a = (d[i] * 77 + d[i + 1] * 151 + d[i + 2] * 28) >> 8, m = (soft[i] * 77 + soft[i + 1] * 151 + soft[i + 2] * 28) >> 8; d[i] = d[i + 1] = d[i + 2] = clamp(a + (a - m) * 0.9, 0, 255); }
    // stretch the contrast to what is there, then dot by dot at 45 degrees
    const hist = new Uint32Array(256);
    for (let i = 0; i < d.length; i += 16) hist[(d[i] * 77 + d[i + 1] * 151 + d[i + 2] * 28) >> 8]++;
    let lo = 0, hi = 255, n = d.length / 16, a = 0;
    while (a < n * 0.02 && lo < 120) a += hist[lo++];
    a = 0;
    while (a < n * 0.04 && hi > 130) a += hist[hi--];
    for (let py = 0, i = 0; py < h; py++) for (let px = 0; px < w; px++, i += 4) {
      const l = clamp((((d[i] * 77 + d[i + 1] * 151 + d[i + 2] * 28) >> 8) - lo) / (hi - lo), 0, 1);
      const t = 0.5 + 0.25 * (Math.cos((px + py) * S) + Math.cos((px - py) * S));
      const v = clamp((l * 0.96 + 0.06 - t) * 3.4 + 0.5, 0, 1);
      d[i] = 34 + v * 209; d[i + 1] = 30 + v * 200; d[i + 2] = 44 + v * 160; d[i + 3] = 255;
    }
    x.putImageData(img, 0, 0);
    shot.ready = true;
    const to = $('r-photo');
    if (to) { to.getContext('2d').drawImage(c, 0, 0); to.classList.add('in'); }
  };

  function headline(r) {
    const b = BB.BIOMES[r.theme], k = b.boss.name, place = b.name, pick = function (a) { return a[(r.kills + r.level * 3 + r.metres) % a.length]; };
    if (r.mode !== 'campaign') {
      const day = r.mode === 'daily';
      if (r.record) return ['新記録', 'New record: ' + BB.fmt(r.metres) + ' metres', pick(['Nobody has ever held the bridge this long', 'Harbour master runs out of superlatives', 'Engineers ask for more bridge'])];
      return [day ? '本日ここまで' : '力尽きる', pick(['Brigade stopped on ' + place, k + ' has the last word', 'The road ends at ' + BB.fmt(r.metres) + ' metres']), r.best ? 'The record still stands at ' + BB.fmt(r.best) + ' metres' : plural(r.stage, 'bridge') + ' crossed, one squad short'];
    }
    if (r.win) return r.stars === 3
      ? ['大勝利', pick([k + ' flattened', k + ' sent packing', 'Flawless: ' + k + ' falls']), pick(['Brigade hardly has a scratch on it', 'Ferries back on time by lunch', 'Mayor orders a statue, then a bigger one'])]
      : r.stars === 2 ? ['怪獣撃破', pick([k + ' driven off ' + place, k + ' goes under', place + ' is ours again']), pick(['Traffic expected to resume shortly', 'Some helmets will need a polish', 'Residents asked to return borrowed boats'])]
        : ['辛勝', pick(['Bridge held, but only just', k + ' beaten by a whisker', 'Last few standing bring down ' + k]), pick(['Brigade is looking for new recruits', 'Witnesses still cannot believe it', 'Medics run out of plasters'])];
    if (r.bossLeft && r.bossLeft <= 25) return ['無念', 'So close: ' + k + ' had ' + r.bossLeft + '% left', 'One more go should do it, say experts'];
    if (r.bossLeft) return ['敗北', k + ' keeps the bridge', 'It still had ' + r.bossLeft + '% of its strength'];
    return ['橋旅団全滅', pick(['Brigade overrun on ' + place, 'Monsters take ' + place, 'Squad swept off the bridge']), 'They made it ' + r.progress + '% of the way to ' + k];
  }

  UI.showResult = function (r) {
    show(el.hud, false);
    clearRun();
    const b = BB.BIOMES[r.theme], h = headline(r), save = BB.Save.data, camp = r.mode === 'campaign';
    el.result.classList.toggle('win', r.win);
    el.result.classList.toggle('good', r.win || !!r.record);
    const facts = [[camp ? 'Distance' : 'Distance', BB.fmt(r.metres) + ' m'], ['Monsters', BB.fmt(r.kills)], ['Best combo', BB.fmt(r.combo)], ['Biggest squad', BB.fmt(r.peak)]];
    if (r.win) facts.push(['Still standing', BB.fmt(r.survivors)]); else if (!camp) facts.push(['Bridges', r.stage]);
    el.paper.innerHTML = '<header class="mast"><span class="jp extra">号外</span><b>Kaiju Gazette</b><span>No. ' + esc(Math.max(1, save.runs)) + '</span></header>' +
      '<div class="front"><div class="jp vhead">' + h[0] + '</div><div class="lead-story"><h2 id="r-head">' + esc(h[1]) + '</h2><p>' + esc(h[2]) + '</p></div>' +
      '<figure><canvas id="r-photo" width="' + shot.w + '" height="' + shot.h + '"></canvas><span class="jp stampit">' + (r.win ? 'つづく' : '完') + '</span></figure>' +
      '<dl>' + figures(facts) + '</dl></div>' +
      (r.win && camp ? '<div class="verdict" aria-label="' + plural(r.stars, 'star') + '">' + [0, 1, 2].map(function () { return '<span>' + I.svg('star') + '</span>'; }).join('') + '</div>' : '');
    if (shot.ready) { const p = $('r-photo'); p.getContext('2d').drawImage(shot.c, 0, 0); p.classList.add('in'); }
    shot.ready = false;

    const lo = BB.xpFor(r.rank0), hi = BB.xpFor(r.rank0 + 1), up = r.rank > r.rank0, lo1 = BB.xpFor(r.rank), hi1 = BB.xpFor(r.rank + 1), end = r.xp0 + r.xp, nx = nextUnlock(r.rank);
    const parts = [['Run', r.earned]];
    if (r.bonus) parts.push([r.mode === 'daily' ? 'Daily' : camp ? 'Bridge cleared' : 'Distance', r.bonus]);
    if (r.starBonus) parts.push(['New stars', r.starBonus]);
    if (r.missionCoins) parts.push(['Missions', r.missionCoins]);
    el.after.innerHTML =
      '<div class="haul"><span class="purse big"><i>' + I.svg('coins') + '</i><b id="r-coins">0</b></span><span class="parts">' + parts.map(function (p) { return '<span>' + p[0] + ' <b>' + BB.fmt(p[1]) + '</b></span>'; }).join('') + '</span></div>' +
      '<div class="climb"><span class="hanko" id="r-rank"><b>' + r.rank0 + '</b></span><div><b id="r-title">' + BB.rankTitle(r.rank0) + '</b><span class="bar"><i id="r-bar" style="--k:' + ((r.xp0 - lo) / (hi - lo)).toFixed(3) + '"></i></span><small>' + (nx ? 'Rank ' + nx.rank + ' brings ' + esc(unlockWord(nx)) : 'Top of the ladder') + '</small></div></div>' +
      (r.unlocks.length ? '<ul class="track won">' + r.unlocks.slice(0, 3).map(function (u) { return '<li>' + unlockArt(u) + '<div><small>' + u.what + '</small><b>' + esc(u.name) + '</b></div></li>'; }).join('') + '</ul>' : '') +
      '<ul class="missions">' + r.missions.map(missionRow).join('') + '</ul>' +
      '<div id="quick"></div>' +
      '<div class="row"><button class="btn main" id="b-again" data-do="next">' + (r.win ? 'Next bridge' : 'Try again') + '</button><button class="btn" data-do="menu">Menu</button></div>';
    quickShop();
    P.fill(el.after);
    show(el.result, true);
    again(el.result, 'enter');
    el.result.scrollTop = 0;
    readyAt = performance.now() + 700;
    later(720, function () { const a = $('b-again'); if (a && !touch) a.focus({ preventScroll: true }); });

    // stamps come down one after the other, then the coins count up and the rank bar climbs
    let t = 750;
    if (r.win && camp) for (let i = 0; i < r.stars; i++, t += 330) later(t, (function (n) { return function () { el.paper.querySelectorAll('.verdict span')[n].classList.add('on'); BB.Audio.star(n); }; })(i));
    later(t, function () {
      haul = { t: 0, total: r.total, node: $('r-coins') };
      const bar = $('r-bar');
      bar.style.setProperty('--k', up ? 1 : ((end - lo) / (hi - lo)).toFixed(3));
      if (up) later(650, function () {
        bar.classList.add('snap'); bar.style.setProperty('--k', 0); void bar.offsetWidth; bar.classList.remove('snap');
        bar.style.setProperty('--k', ((end - lo1) / (hi1 - lo1)).toFixed(3));
        $('r-rank').innerHTML = '<b>' + r.rank + '</b>'; again($('r-rank'), 'up'); $('r-title').textContent = BB.rankTitle(r.rank);
        BB.Audio.star(2);
      });
    });
  };
  UI.resultReady = function () { return performance.now() > readyAt; };

  // Spend what you just earned without leaving the page.
  function quickShop() {
    const box = $('quick'), s = BB.Save.data;
    if (!box) return;
    box.innerHTML = '<p>You have <b>' + I.svg('coins') + BB.fmt(s.coins) + '</b> to spend</p><ul>' + BB.UPGRADES.map(function (u) {
      const lvl = s.up[u.id], max = lvl >= u.max, cost = BB.upgradeCost(u, lvl);
      return '<li><button data-do="buy:' + u.id + '"' + (max || s.coins < cost ? ' disabled' : '') + ' aria-label="' + u.name + ', level ' + lvl + ', costs ' + cost + '"><span class="badge" style="--col:' + UPCOL[u.id] + '">' + I.svg(u.id) + '</span><small>' + u.name + '</small><b>' + (max ? 'Full' : BB.fmt(cost)) + '</b></button></li>';
    }).join('') + '</ul>';
  }

  // ---------- every frame ----------

  UI.update = function (G, dt) {
    if (G.state === 'menu' || G.state === 'result') {
      P.step();
      if (haul) {              // the coins of the run count up
        haul.t = Math.min(1, haul.t + dt / 0.9);
        haul.node.textContent = '+' + BB.fmt(haul.total * (1 - (1 - haul.t) * (1 - haul.t)));
        if (haul.t === 1) haul = null;
      }
      return;
    }
    if (G.state === 'boot') return;
    P.step(true);
    const s = G.squad, b = G.boss, run = G.run;
    if (tipT > 0 && (tipT -= dt) <= 0) el.tip.classList.remove('show');

    // the head-count is pinned to a point above the squad
    BB.World.project(s.x, 3.5, -s.d - s.hd * 0.4, pos);
    pulse = Math.max(0, pulse - dt * 4);
    el.count.style.transform = 'translate(' + pos.x.toFixed(1) + 'px,' + pos.y.toFixed(1) + 'px) translate(-50%,-100%) scale(' + (1 + pulse * 0.28).toFixed(3) + ')';
    text(el.countN, 'count', BB.fmt(s.count));
    const sh = Math.ceil(run.shield);
    if (cache.shield !== sh) { cache.shield = sh; show(el.countS, sh > 0); el.countSn.textContent = sh; }
    const vis = s.count > 0 && G.cine <= 0 && G.cut <= 0 && G.state !== 'ending' ? '1' : '0';
    css(el.count, 'badgeVis', 'opacity', vis);

    const prog = clamp(s.d / G.level.length, 0, 1).toFixed(3);
    if (cache.prog !== prog) { cache.prog = prog; el.route.style.setProperty('--p', prog); }
    text(el.hCoins, 'coins', BB.fmt(run.coins));
    if (run.mode !== 'campaign') text(el.hMetres, 'metres', BB.fmt(G.metres()) + ' m');

    // the combo shows up after a few kills in a row and drains while nothing dies
    const on = run.combo >= 5;
    if (cache.comboOn !== on || cache.tier !== run.tier) {
      cache.comboOn = on; cache.tier = run.tier;
      el.combo.classList.toggle('on', on);
      for (let i = 0; i < 5; i++) el.combo.classList.toggle('t' + i, i === run.tier);
      el.comboL.textContent = run.tier ? WORDS[run.tier] + ' +' + run.tier * 10 + '% coins' : 'in a row';
    }
    if (on) {
      if (cache.combo !== run.combo) { if (run.combo > (cache.combo || 0)) comboHit = Math.max(comboHit, 0.5); cache.combo = run.combo; el.comboN.textContent = run.combo; }
      css(el.comboBar, 'drain', 'transform', 'scaleX(' + clamp(run.comboT / G.COMBO_HOLD, 0, 1).toFixed(2) + ')');
    }
    if (comboHit > 0 || cache.comboSc) { comboHit = Math.max(0, comboHit - dt * 5); cache.comboSc = comboHit > 0; el.comboN.style.transform = 'scale(' + (1 + Math.min(1, comboHit) * 0.3).toFixed(3) + ')'; }

    const frz = run.freezeT > 0;
    if (cache.frz !== frz) { cache.frz = frz; el.frost.classList.toggle('on', frz); }
    css(el.special, 'sp', '--sp', (run.spOn > 0 ? clamp(run.spOn / 6, 0, 1) : run.sp).toFixed(2));

    if (b.active) {
      const f = clamp(b.hp / b.maxHp, 0, 1);
      late = late > f ? Math.max(f, late - dt * (0.06 + (late - f) * 1.6)) : f;
      css(el.bossFill, 'fill', '--k', f.toFixed(3)); css(el.bossLate, 'late', '--k', late.toFixed(3));
    }
  };
  const WORDS = ['', 'Nice!', 'Fierce!', 'Savage!', 'Unstoppable!'];
})(window.BB);
