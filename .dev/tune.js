// Test-only: the balance bench. Load after autopilot.js.
//   __sweep([{dial: value}, {}], runs, n)   n whole careers per set of dials (BB.TUNE), human and sloppy pilots
//   __deaths(levels, n, opts)               where runs end, level by level, with the upgrades you would have by then
//   __kaiju(levels, n, opts)                the six bosses against each other on the same bridges
(function () {
  window.__up = function (lv) { return { squad: Math.round(lv * 0.85), dmg: Math.round(lv * 0.9), rate: Math.round(lv * 0.65), armor: Math.round(lv * 0.45), income: 0 }; };
  window.__sweep = function (list, runs, n) {
    const out = [], base = JSON.parse(JSON.stringify(BB.TUNE));
    list.forEach(function (v) {
      Object.assign(BB.TUNE, base, v);
      [['human ', { human: true }], ['sloppy', { human: false, sloppy: true }]].forEach(function (p) {
        let wins = 0, tot = 0, lv = 0, bossT = 0, hot = 0, kept = 0;
        const lost = {}, ends = [];
        for (let i = 0; i < n; i++) {
          const r = __career(runs, p[1]);
          lv += r.level;
          r.runs.forEach(function (s) {
            tot++;
            const L = +s.match(/L(\d+)/)[1];
            hot += +s.match(/hot (\d+)%/)[1];
            if (s.indexOf('WIN') > 0) { wins++; bossT += +s.match(/boss (\d+)s/)[1]; kept += s.match(/left (\d+)/)[1] / s.match(/peak (\d+)/)[1]; return; }
            lost[L] = (lost[L] || 0) + 1;
            const h = s.match(/hp (\d+)%/);
            ends.push(h ? 'b' + h[1] : s.match(/at (\d+)%/)[1] + '%');
          });
        }
        out.push(p[0] + ' wins ' + Math.round(wins / tot * 100) + '% reaches L' + (lv / n).toFixed(1) + ' boss ' + Math.round(bossT / wins) + 's kept ' + Math.round(kept / wins * 100) + '% hot ' + Math.round(hot / tot) + '% lost at ' + JSON.stringify(lost).replace(/"/g, '') + ' ' + ends.slice(0, 20).join(' '));
      });
      out.push('   ^ ' + JSON.stringify(v));
    });
    Object.assign(BB.TUNE, base);
    return out;
  };
  window.__deaths = function (levels, n, opts) {
    const o = {};
    levels.forEach(function (lv) {
      const w = [];
      let wins = 0;
      for (let i = 0; i < n; i++) {
        const r = __auto(lv, Object.assign({ human: true, up: __up(lv) }, opts || {}));
        if (r.result === 'win') { wins++; continue; }
        let s = r.plan[0], e = 0;
        r.plan.forEach(function (q, k) { if (+q.split('@')[1] <= r.d + 12) { s = q; e = Math.round(BB.Game.level.ests[k]); } });
        const hp = r.bossHp.split('/');
        w.push(r.boss ? 'BOSS' + Math.round(100 * hp[0] / hp[1]) + '%' : s + ' est' + e + ' peak' + r.peak);
      }
      o[lv] = wins + '/' + n + ' ' + w.join(', ');
    });
    return o;
  };
  window.__kaiju = function (levels, n, opts) {
    const was = BB.biomeOf, out = {}, G = BB.Game, hook = G.update;
    for (let th = 0; th < 6; th++) {
      BB.biomeOf = function () { return th; };
      let wins = 0, tot = 0, lost = 0, T = 0;
      levels.forEach(function (lv) {
        for (let i = 0; i < n; i++) {
          let c0 = 0, f = 0;
          G.update = function (dt) { const r = hook.call(G, dt); if (G.boss.active && G.cine <= 0 && !G.boss.dead) { if (!c0) c0 = G.squad.count; f += dt; } return r; };
          const r = __auto(lv, Object.assign({ human: true, up: __up(lv) }, opts || {}));
          if (!c0) continue;
          tot++; T += f; lost += 1 - r.count / Math.max(c0, r.count);
          if (r.result === 'win') wins++;
        }
      });
      out[BB.BIOMES[th].boss.name] = wins + '/' + tot + ' lost ' + Math.round(100 * lost / tot) + '% in ' + Math.round(T / tot) + 's';
    }
    BB.biomeOf = was; G.update = hook;
    return out;
  };
})();
