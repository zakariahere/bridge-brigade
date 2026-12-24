// Test-only, for node: reads the tunes out of js/audio.js and lists the melody notes that rub against
// the chord under them (a semitone above one of its notes, held for a beat or longer).
const src = require('fs').readFileSync(__dirname + '/../js/audio.js', 'utf8');
const TUNES = eval(src.match(/const TUNES = (\[[\s\S]*?\n  \]);/)[1]);
const pick = function (n) { return eval(src.match(new RegExp('const ' + n + ' = (\\[[^;]*\\]);'))[1]); };
const DREAD = pick('DREAD'), up = function (s, n) { const k = s.length, o = Math.floor(n / k); return s[n - o * k] + 12 * o; };
function check(name, scale, bars, chords) {
  let held = 0, home = 0;
  const bad = [], odd = [];
  bars.forEach(function (bar, b) {
    if (bar.length !== 16) odd.push('bar ' + (b + 1) + ' has ' + bar.length + ' steps');
    for (let i = 0; i < 16; i++) {
      if (bar[i] === '-' || bar[i] === '.') continue;
      let n = 1; while (i + n < 16 && bar[i + n] === '-') n++;
      const p = ((up(scale, parseInt(bar[i], 36)) % 12) + 12) % 12, ch = chords[b].map(function (c) { return ((c % 12) + 12) % 12; });
      if (i % 4 === 0 && n >= 2) { held++; if (ch.indexOf(p) >= 0) home++; }
      if (n >= 4 && ch.indexOf(p) < 0 && ch.some(function (c) { return (p - c + 12) % 12 === 1; })) bad.push((b + 1) + '.' + i + ' (' + bar[i] + ' = +' + p + ' over ' + ch.join(',') + ', ' + n + ' long)');
    }
  });
  console.log(name.padEnd(10), 'on-beat notes in the chord:', home + '/' + held, bad.length ? ' RUBS: ' + bad.join('; ') : '', odd.join('; '));
}
TUNES.forEach(function (T, i) {
  check('tune ' + i, T.scale, T.lead, T.chords);
  ['riff', 'bass', 'kick', 'taiko'].forEach(function (k) { if (T[k].length !== 16) console.log('  ', k, 'has', T[k].length); });
});
check('march', DREAD, pick('MARCH'), pick('GLOOM'));
check('horns', DREAD, pick('HORNS'), pick('GLOOM'));
