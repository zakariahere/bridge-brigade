// Shared namespace + small helpers used by every other file.
window.BB = window.BB || {};

(function (BB) {
  'use strict';

  // Phones and tablets get a lighter picture and fewer things on screen.
  BB.LITE = /Android|iPhone|iPad|iPod|Mobi/i.test(navigator.userAgent);

  BB.clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  BB.lerp = function (a, b, t) { return a + (b - a) * t; };
  BB.rand = function (a, b) { return a + Math.random() * (b - a); };

  // Frame-rate independent smoothing: moves `cur` towards `target`, faster for a higher `rate`.
  BB.damp = function (cur, target, rate, dt) { return target + (cur - target) * Math.exp(-rate * dt); };

  // Seeded PRNG, so level N is laid out identically every time it is played.
  BB.mulberry32 = function (seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  // 1234 -> "1234", 12345 -> "12.3K", 2500000 -> "2.5M"
  BB.fmt = function (n) {
    n = Math.floor(n);
    if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M';
    if (n >= 1e4) return (n / 1e3).toFixed(n >= 1e5 ? 0 : 1) + 'K';
    return String(n);
  };

  const KEY = 'bridgeBrigade.v1';
  function defaults() {
    return {
      level: 1, coins: 0, kills: 0, sfx: true, music: true, fx: true,
      stars: {},                       // best rating (1-3) per cleared level, keyed by level number
      up: { squad: 0, dmg: 0, rate: 0, armor: 0, income: 0 },
      xp: -1,                          // -1: a save from before ranks existed (see load)
      skin: 'patrol', cmd: 'sarge',
      missions: [], missionsDone: 0, lastMission: '',
      bosses: {},                      // how many times each kaiju has been beaten, by its number
      best: { metres: 0, stage: 0 },   // furthest in endless
      daily: { day: 0, best: 0, streak: 0, last: 0 },
      tips: {}, rankSeen: 1, runs: 0
    };
  }

  // A level cleared before ratings existed has no entry: clearing it is worth one star by definition.
  BB.starsOf = function (save, lv) { return save.stars[lv] || (lv < save.level ? 1 : 0); };
  BB.totalStars = function (save) {
    let n = save.level - 1;
    for (const k in save.stars) n += Math.max(0, save.stars[k] - 1);
    return n;
  };

  BB.Save = {
    data: defaults(),
    load: function () {
      try {
        const raw = localStorage.getItem(KEY);
        if (raw) this.data = this.clean(JSON.parse(raw));
      } catch (e) { /* private mode or corrupt save: fall back to defaults */ }
      this.settle();
      return this.data;
    },
    // Never trust what comes back from storage: copy only known fields and force them to sane
    // values, so a corrupt or hand-edited save cannot break the maths or the menu HTML.
    clean: function (stored) {
      const d = defaults();
      if (!stored || typeof stored !== 'object') return d;
      const obj = function (v) { return v && typeof v === 'object' ? v : {}; };
      // an object is no number: asking it for one runs whatever it calls its toString
      const num = function (v, min, max) { v = typeof v === 'number' || typeof v === 'string' ? Math.floor(Number(v)) : NaN; return isFinite(v) && v >= min ? Math.min(v, max || 1e12) : min; };
      // in the table itself: every object also answers to names like "constructor"
      const known = function (table, name) { return typeof name === 'string' && Object.prototype.hasOwnProperty.call(table, name); };
      const word = function (v, or) { return typeof v === 'string' && /^[a-z]{1,16}$/.test(v) ? v : or; };
      d.level = num(stored.level, 1, 9999);
      d.coins = num(stored.coins, 0);
      d.kills = num(stored.kills, 0);
      ['sfx', 'music', 'fx'].forEach(function (k) { d[k] = stored[k] !== false; });
      const su = obj(stored.up), ss = obj(stored.stars), sb = obj(stored.bosses), st = obj(stored.tips);
      BB.UPGRADES.forEach(function (u) { d.up[u.id] = num(su[u.id], 0, u.max); });
      for (const k in ss) {
        const lv = num(k, 0), s = num(ss[k], 0, 3);
        if (lv >= 1 && lv < d.level && s > 0) d.stars[lv] = s;   // only levels that were really cleared
      }
      for (let i = 0; i < 6; i++) if (sb[i]) d.bosses[i] = num(sb[i], 0);
      for (const k in st) if (word(k, '')) d.tips[k] = 1;
      d.xp = stored.xp === undefined ? -1 : num(stored.xp, 0);
      d.skin = word(stored.skin, d.skin); d.cmd = word(stored.cmd, d.cmd);
      d.missionsDone = num(stored.missionsDone, 0); d.lastMission = word(stored.lastMission, '');
      d.runs = num(stored.runs, 0); d.rankSeen = num(stored.rankSeen, 1);
      (Array.isArray(stored.missions) ? stored.missions : []).slice(0, 3).forEach(function (m) {
        m = obj(m);
        if (known(BB.MISSIONS, m.id)) d.missions.push({ id: m.id, goal: num(m.goal, 1), p: num(m.p, 0), coins: num(m.coins, 0, 5000) });
      });
      const be = obj(stored.best), dy = obj(stored.daily);
      d.best.metres = num(be.metres, 0); d.best.stage = num(be.stage, 0);
      for (const k in d.daily) d.daily[k] = num(dy[k], 0);
      return d;
    },
    // Fills in what a new or older save is missing.
    settle: function () {
      const d = this.data;
      if (d.xp < 0) {                 // progress made before there were ranks counts towards one
        d.xp = Math.round(d.kills * 0.25 + (d.level - 1) * 60 + BB.totalStars(d) * 20);
        d.rankSeen = BB.rankOf(d.xp);
      }
      const rank = BB.rankOf(d.xp), own = function (list, id) { const x = BB.byId(list, id); return x.id === id && x.rank <= rank ? id : list[0].id; };
      d.skin = own(BB.SKINS, d.skin); d.cmd = own(BB.COMMANDERS, d.cmd);
      BB.fillMissions(d);
    },
    save: function () {
      try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch (e) { /* storage unavailable */ }
    },
    reset: function () {
      const keep = { sfx: this.data.sfx, music: this.data.music, fx: this.data.fx };
      this.data = Object.assign(defaults(), keep);
      this.data.xp = 0;
      this.settle();
      this.save();
    },
    // A save as a line of text, to carry over to another browser or computer.
    code: function () { return btoa(unescape(encodeURIComponent(JSON.stringify(this.data)))); },
    fromCode: function (text) {
      let d = null;
      try {
        const o = JSON.parse(decodeURIComponent(escape(atob(String(text).trim()))));
        if (!o || typeof o !== 'object' || !o.up || !o.level) return false;
        d = this.clean(o);
      } catch (e) { return false; }       // whatever is wrong with it, the progress there is stays as it was
      this.data = d;
      this.settle();
      this.save();
      return true;
    }
  };
})(window.BB);
