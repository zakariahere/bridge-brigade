// The pictograms: one small drawing per perk, barrel, upgrade and button. Each is a few flat shapes
// with a thick ink line around the lot, like a sticker. They are kept as path strings, so the same
// drawing can go into the page (as SVG) and into the 3D world (painted on to a canvas).
(function (BB) {
  'use strict';

  const I = BB.Icons = {};
  const INK = I.INK = '#1b1a2e';
  const COL = { w: '#fff8e6', k: INK, y: '#ffc81e', r: '#e8352b', c: '#35c8ea', b: '#2f6fd8', g: '#25a35a', o: '#ff7a1e', s: '#aeb8cc', d: '#5a6479', t: '#1fb5a8', p: '#8f6bff', m: '#ff5a8a', n: '#f0bd8e' };

  // ---------- shapes on a 64 x 64 grid ----------

  const n = function (v) { return Math.round(v * 10) / 10; };
  const disc = function (x, y, r) { return 'M' + n(x - r) + ' ' + y + 'a' + r + ' ' + r + ' 0 1 0 ' + 2 * r + ' 0a' + r + ' ' + r + ' 0 1 0 ' + -2 * r + ' 0z'; };
  const box = function (x, y, w, h, r) { r = r || 0; return 'M' + (x + r) + ' ' + y + 'h' + (w - 2 * r) + 'q' + r + ' 0 ' + r + ' ' + r + 'v' + (h - 2 * r) + 'q0 ' + r + ' ' + -r + ' ' + r + 'h' + -(w - 2 * r) + 'q' + -r + ' 0 ' + -r + ' ' + -r + 'v' + -(h - 2 * r) + 'q0 ' + -r + ' ' + r + ' ' + -r + 'z'; };
  const star = function (x, y, k, R, r, turn) {
    let d = '';
    for (let i = 0; i < k * 2; i++) { const a = (i / k - 0.5) * Math.PI + (turn || 0), q = i % 2 ? r : R; d += (i ? 'L' : 'M') + n(x + Math.cos(a) * q) + ' ' + n(y + Math.sin(a) * q); }
    return d + 'z';
  };
  const FLAME = 'M32 5C35 17 51 24 51 41C51 53 42 59 32 59C22 59 13 53 13 41C13 32 19 28 21 19C26 22 28 26 28 30C32 24 34 15 32 5z';
  const FLAME2 = 'M32 33C36 40 42 42 42 49C42 55 37 58 32 58C27 58 22 55 22 49C22 43 29 41 32 33z';
  const BOLT = 'M37 4L13 36H27L23 60L51 25H36L45 4z';
  const SHIELD = 'M32 5L54 13V31C54 45 45 54 32 60C19 54 10 45 10 31V13z';
  const FLAKE = 'M32 7V57M10.4 19.5L53.6 44.5M10.4 44.5L53.6 19.5M25 11L32 18L39 11M25 53L32 46L39 53M12 28L20 26L18 17M52 36L44 38L46 47M12 36L20 38L18 47M52 28L44 26L46 17';
  const ROCKET = [['o', 'M25 42H39L32 61z'], ['r', 'M22 27L10 47L23 43zM42 27L54 47L41 43z'], ['w', 'M32 3C43 12 45 27 42 43H22C19 27 21 12 32 3z'], ['!c', disc(32, 23, 5.5)], ['!r', 'M32 3C36 6.500 38.500 10 40 14H24C25.500 10 28 6.500 32 3z']];
  const TORII = [['b', 'M4 11Q32 18 60 11L57 21Q32 26 7 21z'], ['b', box(12, 27, 40, 6, 1)], ['b', 'M17 22h8l-1 36h-8zM39 22h8l1 36h-8z']];
  const HELMET = [['g', 'M7 42C7 22 18 11 32 11C46 11 57 22 57 42z'], ['g', box(3, 40, 58, 9, 4)], ['!w', star(32, 28, 5, 9, 3.900)]];
  const FOOT = [['t', 'M32 28C44 28 50 38 48 48C46 58 38 60 32 60C26 60 18 58 16 48C14 38 20 28 32 28z'], ['t', 'M12 10C18 12 21 20 19 28C13 28 9 22 12 10zM32 4C38 9 38 20 32 25C26 20 26 9 32 4zM52 10C46 12 43 20 45 28C51 28 55 22 52 10z']];
  const COIN = [['y', disc(32, 32, 26)], ['!o|3.5', disc(32, 32, 18.500)], ['!w', star(32, 33, 5, 12, 5.200)]];
  const SNOWDOME = [['c', 'M8 45A24 26 0 0 1 56 45z'], ['w', box(4, 45, 56, 10, 4)], ['!w|4.5', 'M17 37A17 18 0 0 1 28 25']];
  // a round nose, a brass case; points right, drawn around (0, 0)
  const ROUND = [['s', 'M2 -7C12 -7 20 -4 23 0C20 4 12 7 2 7z'], ['y', 'M-20 -7H3V7H-20z'], ['!o', 'M-20 -7H-15V7H-20z']];
  const round = function (x, y, turn, s) { return ROUND.map(function (l) { return l.concat([x, y, turn, s]); }); };
  const ART = {
    // perks
    rico: [['c|6.5', 'M8 12L24 50L40 18L50 40'], ['c', 'M39 41L59 35L56 57z'], ['y', disc(24, 51, 6)]],
    crit: [['r', disc(32, 32, 27)], ['!w', disc(32, 32, 19)], ['!r', disc(32, 32, 12)], ['y', star(33, 31, 5, 17, 7.500)]],
    fire: [['o', FLAME], ['!y', FLAME2]],
    gate: TORII.concat([['y', 'M29 38h6v6h6v6h-6v6h-6v-6h-6v-6h6z']]),
    medic: [['w', box(6, 13, 52, 42, 9)], ['w', 'M22 13V8Q22 5 25 5H39Q42 5 42 8V13'], ['!g', 'M27 21h10v9h9v10h-9v9H27v-9h-9V30h9z']],
    coin: COIN,
    pierce: [['s', 'M4 20H24L61 32L24 44H4z'], ['!d|4.5', 'M27 21L22 44M38 25L33 41M48 28L44 37'], ['r', box(3, 17, 11, 30, 3)]],
    ice: [['c|7', FLAKE]],
    boom: [['r', star(32, 32, 11, 30, 19, 0.1)], ['!o', star(32, 32, 10, 23, 14)], ['!y', star(32, 32, 9, 16, 9)], ['!w', disc(32, 32, 6)]],
    tesla: [['y', BOLT], ['!w', 'M35 10L22 32H29L37 10z']],
    rocket: ROCKET.map(function (l) { return l.concat([32, -13.25, Math.PI / 4]); }),      // tipped over to the right, about its middle
    drone: [['d|5', 'M12 20L26 31M52 20L38 31M14 46L26 36M50 46L38 36'], ['t', box(20, 24, 24, 19, 7)], ['!y', disc(32, 33, 5)], ['w|5', 'M3 18H21M43 18H61M5 47H22M42 47H59']],
    blade: [['s', star(32, 32, 12, 29, 21, 0.13)], ['!w', disc(32, 32, 17)], ['r', disc(32, 32, 9)], ['!k', disc(32, 32, 3.200)]],
    orbital: [['y', 'M27 22H37L50 61H14z'], ['!w', 'M30 22H34L39 61H25z'], ['b', box(2, 7, 18, 11, 2)], ['b', box(44, 7, 18, 11, 2)], ['w', box(22, 3, 20, 19, 4)], ['!r', disc(32, 13, 4.500)]],
    dome: SNOWDOME,
    rage: [['r', 'M32 58C8 42 4 28 9 18C14 8 27 9 32 20C37 9 50 8 55 18C60 28 56 42 32 58z'], ['!w|4.5', 'M8 33H21L27 21L36 45L42 33H56']],
    mech: [['d', box(17, 40, 10, 19, 3)], ['d', box(37, 40, 10, 19, 3)], ['g', box(12, 9, 38, 32, 8)], ['!k', box(18, 17, 26, 10, 4)], ['!y', disc(25, 22, 3)], ['!y', disc(37, 22, 3)], ['s', box(42, 27, 20, 9, 3)]],
    flame: [['o', 'M20 25C34 8 44 18 61 9C54 21 63 27 56 32C63 38 54 43 61 55C44 47 34 56 20 39z'], ['!y', 'M22 29C33 20 38 27 49 24C45 30 48 32 44 33C48 36 45 38 49 42C38 38 33 44 22 36z'], ['d', box(3, 22, 21, 20, 4)]],
    wind: [['o', 'M32 60C21 50 26 41 19 36C8 35 4 23 5 9C13 19 22 18 27 28C27 18 29 10 32 3C35 10 37 18 37 28C42 18 51 19 59 9C60 23 56 35 45 36C38 41 43 50 32 60z'], ['!y', 'M32 51C27 44 29 38 27 33C31 35 31 28 32 20C33 28 33 35 37 33C35 38 37 44 32 51z']],
    over: [['g', 'M7 35L32 9L57 35L48 44L32 28L16 44z'], ['y', 'M12 56L32 35L52 56L44 62L32 51L20 62z']],
    pact: FOOT,
    storm: [['p|5', 'M12 14L52 12L54 50L14 52zM12 14L54 50M52 12L14 52'], ['p', disc(12, 14, 6) + disc(52, 12, 6) + disc(54, 50, 6) + disc(14, 52, 6)], ['y', BOLT, 9, 9, 0, 0.72]],
    napalm: [['o', FLAME], ['!y', FLAME2], ['r', 'M32 12C39 17 40 26 39 35H25C24 26 25 17 32 12z'], ['r', 'M24 31L17 41H47L40 31z']],
    zero: [['b', star(32, 32, 12, 30, 22, 0.13)], ['!w|5', FLAKE, 9.500, 9.500, 0, 0.7]],
    aegis: [['s', star(32, 32, 14, 31, 25)], ['y', SHIELD, 9, 8.500, 0, 0.72], ['!w', star(32, 31, 5, 10, 4.300)]],
    suns: [['o', star(22, 24, 9, 21, 14)], ['y', disc(22, 24, 11)], ['r', star(44, 42, 9, 19, 13)], ['y', disc(44, 42, 10)]],
    dragon: [['o', 'M34 34C44 28 50 34 62 28C57 36 63 40 58 45C62 49 57 53 61 60C49 55 43 60 33 52z'], ['g', 'M6 20L14 5L22 14L30 5L36 17H46Q51 18 50 25L47 33H24L22 52H8z'], ['!y', disc(27, 22, 4)], ['!k', disc(28, 22, 1.800)], ['!w', 'M30 33L33 40L36 33zM39 33L42 39L45 33z']],
    // barrels
    rate: round(24, 15, 0, 1).concat(round(30, 32, 0, 1), round(36, 49, 0, 1)),
    dmg: [['r', star(32, 32, 9, 30, 19, 0.15)]].concat(round(31, 32, -0.785, 1.05)),
    multi: round(29, 32, 0, 0.95).concat(round(30, 13, -0.4, 0.95), round(30, 51, 0.4, 0.95)),
    troops: HELMET, coins: COIN, freeze: [['c|7', FLAKE]], shield: SNOWDOME, kaiju: FOOT,
    nuke: [['k', disc(28, 38, 22)], ['d', box(30, 9, 15, 13, 3), 0, 0, 0, 1], ['!w', disc(21, 30, 5)], ['o|5', 'M41 11C44 4 52 5 53 11'], ['y', star(55, 14, 6, 9, 4)]],
    // upgrades
    squad: HELMET, armor: [['b', SHIELD], ['!c', 'M32 12L47 17.500V31C47 41 41 48 32 52.500z']],
    income: [['y', 'M24 18C10 28 6 40 8 49C10 58 20 60 32 60C44 60 54 58 56 49C58 40 54 28 40 18z'], ['y', 'M22 6C28 10 36 10 42 6L40 17H24z'], ['r|4.5', 'M22 18H42'], ['!o', star(32, 41, 5, 12, 5)]],
    // buttons and badges
    sound: [['w', 'M6 24H17L32 11V53L17 40H6z'], ['w|5.5', 'M41 22C46 28 46 36 41 42M49 14C58 24 58 40 49 50']],
    music: [['w', disc(17, 49, 10) + disc(47, 43, 10)], ['w', 'M20 14L57 6V44H50V20L27 25V50H20z']],
    fx: [['y', 'M26 8C28 24 32 28 48 30C32 32 28 36 26 52C24 36 20 32 4 30C20 28 24 24 26 8z'], ['w', 'M50 36C51 45 53 47 61 48C53 49 51 51 50 60C49 51 47 49 39 48C47 47 49 45 50 36z']],
    pause: [['w', box(15, 11, 12, 42, 3)], ['w', box(37, 11, 12, 42, 3)]],
    play: [['w', 'M16 9L54 32L16 55z']],
    left: [['w', 'M46 8V56L10 32z']], right: [['w', 'M18 8V56L54 32z']],
    star: [['y', star(32, 34, 5, 30, 13.500)]], star0: [['d', star(32, 34, 5, 30, 13.500)]],
    lock: [['s|7', 'M20 30V20C20 6 44 6 44 20V30'], ['y', box(12, 28, 40, 30, 7)], ['!k', disc(32, 41, 4.500)], ['!k', box(30, 42, 4, 9, 1)]],
    medal: [['r', 'M16 4H30L36 26H24z'], ['b', 'M48 4H34L28 26H40z'], ['y', disc(32, 41, 18)], ['!w', star(32, 42, 5, 11, 4.800)]],
    book: [['r', 'M8 8H30Q34 8 34 13V58Q34 54 29 54H8z'], ['w', 'M56 8H36Q31 8 31 13V58Q31 54 36 54H56z'], ['!s|3', 'M38 19H50M38 28H50M38 37H47']],
    endless: [['c|9', 'M18 21C2 21 2 43 18 43C32 43 32 21 46 21C62 21 62 43 46 43C32 43 32 21 18 21z']],
    daily: [['w', box(6, 10, 52, 48, 7)], ['r', 'M6 24V17Q6 10 13 10H51Q58 10 58 17V24z'], ['k|5', 'M20 5V15M44 5V15'], ['!r', disc(32, 41, 10)]],
    campaign: TORII,
    skull: [['w', 'M32 5C48 5 57 16 57 29C57 38 52 43 46 45V57H18V45C12 43 7 38 7 29C7 16 16 5 32 5z'], ['!k', disc(21, 30, 7) + disc(43, 30, 7)], ['!k', 'M32 38L36 45H28z'], ['!k|3', 'M27 50V57M37 50V57']],
    gear: [['s', 'M25.3 13.1L26.4 4.6L37.6 4.6L38.7 13.1L40.6 14.0L47.5 8.7L55.3 16.5L50.0 23.4L50.9 25.3L59.4 26.4L59.4 37.6L50.9 38.7L50.0 40.6L55.3 47.5L47.5 55.3L40.6 50.0L38.7 50.9L37.6 59.4L26.4 59.4L25.3 50.9L23.4 50.0L16.5 55.3L8.7 47.5L14.0 40.6L13.1 38.7L4.6 37.6L4.6 26.4L13.1 25.3L14.0 23.4L8.7 16.5L16.5 8.7L23.4 14.0z'], ['!k', disc(32, 32, 9)]],
    cross: [['w|9', 'M17 17L47 47M47 17L17 47']],
    check: [['g|10', 'M14 34L27 47L51 18']],
    shirt: [['r', 'M22 7C26 14 38 14 42 7L60 18L52 32L46 28V57H18V28L12 32L4 18z'], ['!y', star(32, 34, 5, 9, 4)]],
    clock: [['w', disc(32, 32, 26)], ['!k|5', 'M32 16V33L43 40']],
    copy: [['s', box(20, 6, 34, 40, 5)], ['w', box(8, 18, 34, 40, 5)], ['!d|3.5', 'M16 30H34M16 39H34M16 48H28']]
  };
  I.has = function (name) { return !!ART[name]; };

  // A layer is [colour, path, x, y, turn, size]. "!" in front of the colour = a detail on top, with no
  // ink line of its own; "|4" behind it = draw it as a line that wide instead of filling it.
  function parse(l) {
    const detail = l[0][0] === '!', k = (detail ? l[0].slice(1) : l[0]).split('|');
    return { col: COL[k[0]] || k[0], w: k[1] ? +k[1] : 0, detail: detail, d: l[1], x: l[2] || 0, y: l[3] || 0, a: l[4] || 0, s: l[5] || 1 };
  }
  const LINE = 6.5;

  // ---------- into the page ----------

  I.svg = function (name, cls) {
    const ls = (ART[name] || []).map(parse), t = function (l) { return l.x || l.y || l.a || l.s !== 1 ? ' transform="translate(' + n(l.x) + ' ' + n(l.y) + ') rotate(' + n(l.a * 57.2958) + ') scale(' + l.s + ')"' : ''; };
    let out = '<svg class="ic ' + (cls || '') + '" viewBox="-3 -3 70 70" aria-hidden="true" stroke-linejoin="round" stroke-linecap="round">';
    ls.forEach(function (l) { if (!l.detail) out += '<path d="' + l.d + '"' + t(l) + ' fill="' + (l.w ? 'none' : INK) + '" stroke="' + INK + '" stroke-width="' + (l.w + LINE) / l.s + '"/>'; });
    ls.forEach(function (l) { out += '<path d="' + l.d + '"' + t(l) + (l.w ? ' fill="none" stroke="' + l.col + '" stroke-width="' + l.w + '"' : ' fill="' + l.col + '"') + '/>'; });
    return out + '</svg>';
  };

  // ---------- on to a canvas ----------

  I.paint = function (ctx, name, x, y, size) {
    const ls = (ART[name] || []).map(parse);
    ctx.save();
    ctx.translate(x, y); ctx.scale(size / 70, size / 70); ctx.translate(3, 3);
    ctx.lineJoin = ctx.lineCap = 'round';
    for (let pass = 0; pass < 2; pass++) ls.forEach(function (l) {
      if (!pass && l.detail) return;
      const p = new Path2D(l.d);
      ctx.save(); ctx.translate(l.x, l.y); ctx.rotate(l.a); ctx.scale(l.s, l.s);
      ctx.strokeStyle = pass ? l.col : INK; ctx.fillStyle = pass ? l.col : INK;
      if (!pass) { ctx.lineWidth = (l.w + LINE) / l.s; ctx.stroke(p); if (!l.w) ctx.fill(p); }
      else if (l.w) { ctx.lineWidth = l.w; ctx.stroke(p); } else ctx.fill(p);
      ctx.restore();
    });
    ctx.restore();
  };
  // The same drawing on a round, ringed badge in the perk's own colour, for use out on the bridge.
  I.badge = function (ctx, name, size, hex) {
    const c = size / 2, col = typeof hex === 'number' ? '#' + ('000000' + hex.toString(16)).slice(-6) : hex;
    ctx.fillStyle = INK; ctx.beginPath(); ctx.arc(c, c, c - 2, 0, 6.2832); ctx.fill();
    ctx.fillStyle = '#fff8e6'; ctx.beginPath(); ctx.arc(c, c, c - 6, 0, 6.2832); ctx.fill();
    ctx.fillStyle = col; ctx.beginPath(); ctx.arc(c, c, c - 13, 0, 6.2832); ctx.fill();
    ctx.save(); ctx.clip();                                   // rays behind the picture
    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    for (let i = 0; i < 9; i++) { const a = i / 9 * 6.2832; ctx.beginPath(); ctx.moveTo(c, c); ctx.arc(c, c, c, a, a + 0.35); ctx.fill(); }
    ctx.restore();
    I.paint(ctx, name, size * 0.17, size * 0.17, size * 0.66);
  };
})(window.BB);
