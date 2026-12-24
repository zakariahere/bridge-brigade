// Test-only: one call that loads all the helpers, stops the clock and hides the interface.
window.__boot = async function (keepUI) {
  while (!(window.BB && BB.ready)) await new Promise(function (go) { setTimeout(go, 30); });
  for (const f of ['autopilot', 'tune', 'view', 'stage', 'lab', 'cost', 'boom', 'shots']) (0, eval)(await (await fetch('/.dev/' + f + '.js?' + Date.now())).text());
  await __studio();
  if (!keepUI) __hideUI(true);
  window.__info = [];
};
