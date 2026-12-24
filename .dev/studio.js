// Dev-only: an invisible Chrome with its own empty profile, for what the preview pane is bad at:
// pictures of an exact size, and long runs at a true 60 frames a second. Needs Node 22 or newer,
// and the game being served (node serve.js). It is muted and never sees anybody's save.
//   node .dev/studio.js photos            the README pictures, into docs/screenshots
//   node .dev/studio.js photos beam menu  only these
//   node .dev/studio.js play 3            three runs from an empty save at real speed, with real clicks
//   PORT=8766 node .dev/studio.js ...     when the game is not on 8765
'use strict';
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const PORT = process.env.PORT || 8765, ROOT = path.join(__dirname, '..');
const nap = function (ms) { return new Promise(function (go) { setTimeout(go, ms); }); };

const CHROME = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(function (f) { return f && fs.existsSync(f); });

async function open(o) {
  o = Object.assign({ w: 1280, h: 720, scale: 1, mobile: false, url: 'http://localhost:' + PORT + '/' }, o);
  if (!CHROME) throw new Error('No Chrome found: set CHROME to its path');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-studio-'));
  const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + home, '--mute-audio', '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--disable-background-networking', '--disable-sync', '--hide-scrollbars', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required',
    '--window-size=' + o.w + ',' + o.h, 'about:blank'], { stdio: 'ignore' });
  const portFile = path.join(home, 'DevToolsActivePort');
  for (let i = 0; i < 100 && !fs.existsSync(portFile); i++) await nap(100);
  await nap(200);
  const debug = fs.readFileSync(portFile, 'utf8').split('\n')[0].trim();
  const page = (await (await fetch('http://127.0.0.1:' + debug + '/json/list')).json()).find(function (t) { return t.type === 'page'; });

  const ws = new WebSocket(page.webSocketDebuggerUrl), waiting = {}, errors = [];
  await new Promise(function (go, no) { ws.onopen = go; ws.onerror = no; });
  let n = 0, loaded = null;
  ws.onmessage = function (e) {
    const m = JSON.parse(e.data);
    if (m.id) { const w = waiting[m.id]; delete waiting[m.id]; if (m.error) w.no(new Error(m.error.message)); else w.go(m.result); return; }
    if (m.method === 'Page.loadEventFired' && loaded) loaded();
    if (m.method === 'Runtime.exceptionThrown') { const d = m.params.exceptionDetails; errors.push((d.exception && d.exception.description) || d.text); }
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(m.params.entry.text + ' ' + (m.params.entry.url || ''));
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map(function (a) { return a.value || a.description; }).join(' '));
  };
  const send = function (method, params) { return new Promise(function (go, no) { const id = ++n; waiting[id] = { go: go, no: no }; ws.send(JSON.stringify({ id: id, method: method, params: params || {} })); }); };

  const s = {
    errors: errors, send: send, nap: nap, ws: ws,
    size: function (w, h, scale, mobile) { return send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: scale || 1, mobile: !!mobile }).then(function () { return send('Emulation.setTouchEmulationEnabled', { enabled: !!mobile, maxTouchPoints: mobile ? 5 : 1 }); }); },
    go: async function (url) {
      await new Promise(function (go) { loaded = go; send('Page.navigate', { url: url || o.url }); });
      for (let i = 0; i < 400 && !(await s.run('!window.BB || !!BB.ready || !document.getElementById("curtain")')); i++) await nap(50);
    },
    run: async function (code) {     // evaluates code (which may await) in the page and returns the value of its last expression
      const r = await send('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true, replMode: true, userGesture: true });
      if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text);
      return r.result.value;
    },
    helpers: function (show) { return s.run("(0, eval)(await (await fetch('/.dev/boot.js?' + Date.now())).text()); await __boot(" + (show !== false) + ')'); },
    photo: async function (file, quality) {
      const png = /\.png$/.test(file), r = await send('Page.captureScreenshot', png ? { format: 'png' } : { format: 'jpeg', quality: quality || 88 });
      fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
      return Math.round(fs.statSync(file).size / 1024) + ' KB';
    },
    key: async function (key, code, vk, ms) {
      const k = { key: key, code: code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
      await send('Input.dispatchKeyEvent', Object.assign({ type: 'keyDown', text: key.length === 1 ? key : undefined }, k)); await nap(ms || 40);
      await send('Input.dispatchKeyEvent', Object.assign({ type: 'keyUp' }, k));
    },
    mouse: function (type, x, y, down) { return send('Input.dispatchMouseEvent', { type: type, x: x, y: y, button: down ? 'left' : 'none', buttons: down ? 1 : 0, clickCount: down ? 1 : 0 }); },
    click: async function (x, y) { await s.mouse('mouseMoved', x, y); await s.mouse('mousePressed', x, y, true); await nap(60); await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x, y: y, button: 'left', buttons: 0, clickCount: 1 }); },
    close: async function () {
      try { await send('Browser.close'); } catch (e) { chrome.kill(); }
      await nap(600);
      try { fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch (e) { /* Windows may still hold a file for a moment; it is only a temp folder */ }
    }
  };
  await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
  await s.size(o.w, o.h, o.scale, o.mobile);
  await s.go();
  if (/^http/.test(o.url) && !(await s.run('!!window.BB'))) {       // port 8765 may well belong to something else, and then serve.js has moved on
    await s.close();
    throw new Error('That is not Bridge Brigade at ' + o.url + '. Start it with "node serve.js" and set PORT to the number it prints.');
  }
  return s;
}

// The pictures in the README. The scenes themselves are in shots.js.
const PHOTOS = [
  ['menu', '01-menu'], ['horde', '02-horde'], ['doors', '03-perk-doors'], ['beam', '04-umbrax-beam'],
  ['storm', '05-stormfront'], ['lava', '06-cinderking'], ['paper', '07-front-page']
];
async function photos(names, dir) {
  const s = await open({ scale: 1.25 });
  try {
    for (const p of PHOTOS) {
      if (names.length && names.indexOf(p[0]) < 0) continue;
      let st = '', tries = 0;
      do {
        await s.go(); await s.helpers(true);
        st = await s.run("JSON.stringify(await __shot('" + p[0] + "', { hold: 0" + (tries ? ', seed: ' + (100 + tries) : '') + " }))");
      } while (!JSON.parse(st).met && ++tries < 15);
      await nap(900);
      console.log(p[1], await s.photo(path.join(dir, p[1] + '.jpg')), st);
    }
    if (s.errors.length) console.log('page errors:', s.errors);
  } finally { await s.close(); }
}

// The game as a new player meets it: its own clock, its own saving, its own buttons. Only the steering
// is done by the autopilot, through mouse events. Prints what each run gave and how even the frames were.
async function play(runs, dir) {
  const s = await open({}), log = function () { console.log.apply(console, arguments); };
  const press = async function (what) {      // clicks the middle of an element, like a hand would
    const p = JSON.parse(await s.run("(function () { const e = document.querySelector('" + what + "'), r = e && e.getBoundingClientRect(); return JSON.stringify(r && r.width ? [r.left + r.width / 2, r.top + r.height / 2, document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === e || e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))] : null); })()"));
    if (!p) return 'missing';
    await s.click(p[0], p[1]);
    return p[2] ? 'ok' : 'covered';
  };
  try {
    log('gpu', await s.run("(function () { const g = BB.World.renderer.getContext(), x = g.getExtension('WEBGL_debug_renderer_info'); return x ? g.getParameter(x.UNMASKED_RENDERER_WEBGL) : '?'; })()"));
    await s.run("window.__real = [BB.Save.save, BB.Save.reset, BB.Audio.init]; (0, eval)(await (await fetch('/.dev/autopilot.js')).text()); BB.Save.save = __real[0]; BB.Save.reset = __real[1]; BB.Audio.init = __real[2]; BB.Audio.setSfx(true); BB.Audio.setMusic(true); document.getElementById('test-badge').remove(); window.__ft = []; window.__slow = []; (function f(t) { const G = BB.Game, d = t - f.t; if (f.t && G.state === 'playing') { __ft.push(d); if (d > 25) __slow.push(Math.round(d) + ' ms at ' + G.time.toFixed(1) + ' s' + (G.boss.active ? ' (kaiju)' : '')); } f.t = t; requestAnimationFrame(f); })(0); 1");
    await nap(1500);
    if (dir) await s.photo(path.join(dir, 'play-0-menu.jpg'));
    for (let i = 1; i <= runs; i++) {
      const how = await press(i === 1 ? '#b-play' : '#b-again');
      await s.mouse('mouseMoved', 700, 500); await s.mouse('mouseMoved', 640, 480);      // a real hand on a real mouse: that is what makes the squad follow it
      await s.run("__ft.length = __slow.length = 0; __live(true, { human: true }); 1");
      const t0 = Date.now();
      let st = '';
      while (Date.now() - t0 < 300000) {
        await nap(500);
        st = await s.run("BB.Game.state");
        if (st === 'result') break;
        if (dir && i === 1 && Date.now() - t0 > 2500 && !play.first) { play.first = true; await s.photo(path.join(dir, 'play-1-start.jpg')); }
      }
      await s.run("__live(false); 1");
      await nap(6500);
      if (dir) await s.photo(path.join(dir, 'play-' + i + '-result.jpg'));
      log('run ' + i, how, st, await s.run(`(function () { const G = BB.Game, r = G.run, d = BB.Save.data, f = __ft.slice().sort(function (a, b) { return a - b; }), q = function (k) { return f.length ? f[Math.min(f.length - 1, Math.floor(f.length * k))].toFixed(1) : '-'; };
        return JSON.stringify({ result: r.result, level: G.level.level, secs: Math.round(G.time), kills: r.kills, combo: r.bestCombo, peak: r.peak, left: G.squad.count, coins: d.coins, xp: d.xp, rank: BB.rankOf(d.xp), missions: d.missions.map(function (m) { return m.id + ' ' + Math.round(m.p) + '/' + m.goal; }), done: d.missionsDone, frames: f.length, ms: 'median ' + q(0.5) + ' p95 ' + q(0.95) + ' p99 ' + q(0.99) + ' worst ' + q(1) + ' over 25: ' + f.filter(function (x) { return x > 25; }).length }); })()`));
      log('   slow frames:', await s.run("__slow.join(', ') || 'none'"));
      // spend it all, the cheapest first, on the results page itself
      let bought = 0;
      for (let k = 0; k < 14; k++) {
        const b = await s.run("(function () { const s = BB.Save.data, l = BB.UPGRADES.map(function (u) { return [BB.upgradeCost(u, s.up[u.id]), u.id, s.up[u.id] < u.max]; }).filter(function (q) { return q[2] && q[0] <= s.coins && q[1] !== 'income'; }).sort(function (a, b) { return a[0] - b[0]; }); return l.length ? l[0][1] : ''; })()");
        if (!b) break;
        const was = await s.run('BB.Save.data.coins'), hit = await press('#quick [data-do="buy:' + b + '"]');
        await nap(260);
        if (await s.run('BB.Save.data.coins') < was) bought++; else { log('   could not buy', b, hit); break; }
      }
      log('   bought ' + bought, await s.run("JSON.stringify([BB.Save.data.up, 'coins ' + BB.Save.data.coins])"));
    }
    const before = await s.run("JSON.stringify([BB.Save.data.coins, BB.Save.data.xp, BB.Save.data.up, BB.Save.data.level])");
    await s.go(); await nap(1500);
    const after = await s.run("JSON.stringify([BB.Save.data.coins, BB.Save.data.xp, BB.Save.data.up, BB.Save.data.level])");
    log('kept after a reload:', before === after, after);
    if (dir) await s.photo(path.join(dir, 'play-9-menu.jpg'));
    log('page errors:', s.errors.length ? s.errors : 'none');
  } finally { await s.close(); }
}

module.exports = { open: open, nap: nap };
if (require.main === module) {
  const what = process.argv[2], rest = process.argv.slice(3);
  if (what === 'photos') {
    const dir = process.env.OUT || path.join(ROOT, 'docs', 'screenshots');
    photos(rest, dir).catch(function (e) { console.error(e); process.exit(1); });
  } else if (what === 'play') play(+rest[0] || 3, process.env.OUT).catch(function (e) { console.error(e); process.exit(1); });
  else console.log('node .dev/studio.js photos [names] | play [runs]');
}
