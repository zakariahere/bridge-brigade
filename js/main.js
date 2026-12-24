// Boot, the frame loop and player input.
(function (BB) {
  'use strict';

  // Something the game cannot do without is missing: say what, instead of leaving the curtain shut.
  function fatal(title, text) {
    const f = document.getElementById('fatal');
    if (title) { f.querySelector('h2').textContent = title; f.querySelector('p').textContent = text; }
    f.classList.remove('hidden');
  }
  if (!window.THREE) { fatal(); return; }                // the page's own words are about this one

  const G = BB.Game, UI = BB.UI, W = BB.World;
  BB.Save.load();
  BB.Audio.setSfx(BB.Save.data.sfx);
  BB.Audio.setMusic(BB.Save.data.music);

  // ---------- input ----------
  // Mouse: the squad goes to wherever the cursor is over the bridge (no button needed); a click lets
  // the special go. Touch: relative drag, so your thumb does not have to cover the squad.
  // Keyboard: A/D or the arrow keys to steer, 1 2 3 to head for a door, Space for the special.

  const p0 = { x: 0, y: 0 }, p1 = { x: 0, y: 0 };
  const keys = {};
  let dragging = false, lastX = 0, mouseX = -1, mouseMode = false;

  // Where the two edges of the bridge are on screen at the squad's depth, in pixels.
  function bridgeEdges() {
    const z = -G.squad.d;
    W.project(-BB.CFG.HALF_W, 0, z, p0);
    W.project(BB.CFG.HALF_W, 0, z, p1);
  }

  function followMouse() {
    bridgeEdges();
    const t = (mouseX - p0.x) / Math.max(1, p1.x - p0.x);
    G.squad.tx = -BB.CFG.HALF_W + 2 * BB.CFG.HALF_W * t;
  }

  // Walk to x and stay there until the player steers again.
  BB.steerTo = function (x) { mouseMode = false; dragging = false; G.squad.tx = x; };

  window.addEventListener('pointerdown', function (e) {
    BB.Audio.init();
    if (e.target !== W.renderer.domElement) return;       // something on top of the picture was pressed
    dragging = true;
    lastX = e.clientX;
    if (e.pointerType !== 'mouse') return;
    mouseMode = true; mouseX = e.clientX;
    if (e.button === 0) G.special();
  });

  window.addEventListener('pointermove', function (e) {
    if (e.pointerType === 'mouse') {
      if (e.movementX || e.movementY || mouseMode) mouseMode = true;      // a mouse lying still does not take over from the keys
      mouseX = e.clientX;
    } else if (dragging && G.state === 'playing') {
      mouseMode = false;
      bridgeEdges();
      G.squad.tx += (e.clientX - lastX) * (2 * BB.CFG.HALF_W / Math.max(1, p1.x - p0.x)) * 1.35;
      lastX = e.clientX;
    }
  });

  window.addEventListener('pointerup', function () { dragging = false; });
  window.addEventListener('pointercancel', function () { dragging = false; });

  window.addEventListener('keydown', function (e) {
    if (!BB.ready || e.ctrlKey || e.metaKey || e.altKey || e.target.id === 'save-code') return;
    const c = e.code, go = c === 'Enter' || c === 'Space', onButton = e.target.closest && e.target.closest('button');
    if (e.repeat) { if (c === 'Space' && !onButton) e.preventDefault(); return; }
    keys[c] = true;
    if (c === 'Escape' && UI.isOpen()) UI.sheet('');
    else if (c === 'Escape' || c === 'KeyP') { if (G.state === 'playing') G.pause(); else if (G.state === 'paused') G.resume(); }
    else if (G.state === 'playing') {
      if (c === 'Space') { BB.Audio.init(); G.special(); }
      const lane = ['Digit1', 'Digit2', 'Digit3', 'Numpad1', 'Numpad2', 'Numpad3'].indexOf(c);
      if (lane >= 0) BB.steerTo((lane % 3 - 1) * 3.85);
    } else if (G.state === 'result') {
      if (UI.resultReady() && (c === 'KeyR' || (go && !onButton))) { BB.Audio.init(); G.start(); }
    } else if (G.state === 'menu' && !UI.isOpen()) {
      if (go && !onButton) { BB.Audio.init(); G.start(); }
      if (c === 'ArrowLeft' || c === 'ArrowRight') G.select(c === 'ArrowLeft' ? -1 : 1);
    }
    if (c.indexOf('Arrow') === 0 || (c === 'Space' && !onButton)) e.preventDefault();
  });
  window.addEventListener('keyup', function (e) { keys[e.code] = false; });
  window.addEventListener('blur', function () { for (const k in keys) keys[k] = false; });
  document.addEventListener('visibilitychange', function () { if (document.hidden) G.pause(); });

  function input(dt) {
    if (G.state !== 'playing') return;
    const dir = (keys.ArrowRight || keys.KeyD ? 1 : 0) - (keys.ArrowLeft || keys.KeyA ? 1 : 0);
    if (dir) { mouseMode = false; G.squad.tx += dir * 18 * dt; }
    // Re-evaluated every frame, not just on mouse events: the camera pans as the squad moves,
    // so the world point under a stationary cursor keeps changing.
    else if (mouseMode && mouseX >= 0) followMouse();
  }

  // ---------- frame loop ----------

  // One frame: input -> simulate -> move camera -> draw actors -> overlay UI -> render.
  BB.tick = function (dt) {
    input(dt);
    const simDt = G.update(dt);
    // Visual-only animation still runs on the menu and behind a victory page (the squad cheers and
    // the fireworks keep going), but freezes while paused or after a defeat.
    const won = G.run.result === 'win';
    const animDt = (G.state === 'playing' || G.state === 'ending') ? simDt
      : (G.state === 'menu' || (G.state === 'result' && won)) ? dt : 0;
    if (won && (G.state === 'ending' || G.state === 'result')) BB.Actors.celebrate(dt, G);
    const boss = G.boss.active && G.run.result !== 'lose' && G.squad.d > G.level.length - 20 ? 1 : 0;
    W.update(dt, G.squad.x, -G.squad.d, boss);
    BB.Actors.sync(G, animDt, dt);
    UI.update(G, dt);
    BB.Audio.follow(G, dt);
    // sounds are drawn and the next monster is sculpted a little at a time, while you look at something else
    const spare = G.state === 'playing' ? 1.2 : 3;
    if (!BB.Audio.work(spare)) BB.Kaiju.work(spare);
    W.render(dt);
    // The picture for the front page has to be copied in the same frame it was drawn in.
    if (G.snap) { G.snap = false; UI.photo(W.renderer.domElement); }
  };

  // If the picture cannot keep up with 60 frames a second, the expensive parts are given up one at a time,
  // the least missed first. It is judged over 90 frames of real play, so one hitch never triggers it, and
  // the very long frames of a tab left in the background are not counted at all.
  let full = null;
  const LADDER = [
    function (off) { W.deckMirror = full.deck && !off; },          // reflections in the wet road
    function (off) { W.setScale(off ? 0.85 : 1); },
    function (off) { W.mirror = full.sea && !off; },               // the sea's mirror image
    function (off) { BB.Post.aoOn = full.ao && !off; },            // soft shadows in the corners
    function (off) { W.setScale(off ? 0.7 : 0.85); }
  ];
  let seen = 0, slow = 0, sum = 0, step = 0, first = 0, capped = false;
  function watch(ms) {
    if (capped || G.state !== 'playing' || document.hidden || ms > 200) return;
    seen++; sum += ms;
    if (ms > 20) slow++;
    if (seen < 90) return;
    const mean = sum / seen, bad = slow > 30;
    seen = slow = sum = 0;
    if (!bad) return;
    if (!full) full = { deck: W.deckMirror, sea: W.mirror, ao: BB.Post.aoOn };
    if (step < LADDER.length) {
      if (!step) first = mean;
      LADDER[step++](true);
    } else if (mean > first * 0.93) {
      // Everything is off and it made no difference: a 30 Hz screen or a power-saving mode sets the pace,
      // not this game. So it may as well look its best.
      while (step) LADDER[--step](false);
      capped = true;
    }
  }

  let last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    watch(now - last);
    const dt = Math.min(0.05, (now - last) / 1000);   // clamp so a stalled tab cannot teleport things
    last = now;
    BB.tick(dt);
  }

  // ---------- curtain up ----------

  // Stage by stage, with a breath in between for the browser to draw the curtain. Eight steps lead to the title.
  const curtain = document.getElementById('curtain'), feet = curtain.querySelectorAll('.step');
  function walked(k) { for (let i = 0; i < feet.length; i++) if (i < k) feet[i].classList.add('on'); }
  function breathe(fn) {
    let gone = false;
    const go = function () { if (!gone) { gone = true; fn(); } };
    requestAnimationFrame(function () { setTimeout(go, 0); });
    setTimeout(go, 150);                                 // a tab in the background is never asked to draw
  }
  const STAGES = [
    function () {
      try { W.init(document.getElementById('c')); } catch (e) {
        fatal('This browser can\'t draw the game', 'It needs WebGL, which is switched off or missing here. Turn on hardware acceleration in the browser\'s settings and reload, or try another browser.');
        throw e;
      }
      BB.Post.enabled = BB.Save.data.fx;
    },
    function () { BB.Actors.init(W.scene); BB.Crowd.wear(BB.byId(BB.SKINS, BB.Save.data.skin)); UI.init(); },
    function () { G.toMenu(); UI.rehearse(true); }
  ];
  (function stage(i) {
    walked(i + 1);
    breathe(function () {
      if (i < STAGES.length) { STAGES[i](); stage(i + 1); return; }
      BB.Post.warm(W.scene, W.camera, function () { BB.tick(0); }, function (k) { walked(4 + 3 * k); }, function () {
        walked(8);
        setTimeout(function () {                         // the last footstep lands, then the mouth opens
          UI.rehearse(false);
          BB.ready = true;
          last = performance.now();
          requestAnimationFrame(frame);
          curtain.classList.add('open');
          setTimeout(function () { curtain.remove(); }, 1000);
        }, 180);
      });
    });
  })(0);
})(window.BB);
