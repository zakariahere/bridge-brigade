# Bridge Brigade

**Grow the squad. Hold the bridge. Slay the kaiju.**

A 3D crowd-runner that lives in a browser tab. Your squad runs up a suspension bridge and fires on
its own. All you do is steer: through the gates that grow it, into the door with the perk you want,
and out of the way when the kaiju at the end of the bridge opens its mouth.

No install, no build step, no network. Open it and play.

![The title screen: a grinning, glowing Duskmaw looms over the bridge behind a small squad and its flag](docs/screenshots/01-menu.jpg)

## Play

```sh
node serve.js
```

Then open the address it prints. That is <http://localhost:8765>, or the next free port if something
else is using that one.

Node is only there to serve the folder. Any static file server does the job, and there is nothing
to install: three.js and the two fonts are in the repository, so the game works offline.

Every tagged version is also on the [Releases page](https://github.com/zakariahere/bridge-brigade/releases)
as a zip you can unpack and run the same way.

### Controls

| | |
|---|---|
| **Mouse** | Move the cursor and the squad follows it. Click for your special. |
| **Touch** | Drag anywhere to steer. Tap the round button for your special, or tap a perk card to walk to its door. |
| **Keyboard** | `A` / `D` or `←` / `→` to steer, `1` `2` `3` to pick a door, `Space` for your special, `Esc` or `P` to pause |
| **Menu** | `Enter` or `Space` to play, `←` / `→` to pick a level |

## What's in it

**On the bridge**

- **Gates.** Blue ones grow the squad (`+8`, `×2`), red ones shrink it. Some start red and climb as
  you shoot them. From level 4 some pairs slide, so the good gate keeps getting wider and narrower.
- **Hordes of up to 170**: walkers, runners, brutes, bloaters that take their friends with them,
  bulwarks behind a shell that has to crack first, and spitters that lob acid. Now and then a golden
  runner sprints ahead of you with its pockets full.
- **Barrels.** Shoot the number down to zero for what is inside: firepower, recruits, coins, a bomb,
  a drone, a deep freeze, a shield, or a caged kaiju called Riku who fights on your side.
- **A kaiju on every bridge.** Six of them, each with its own moves: beams that rake half the road,
  fireballs, shockwaves, tentacles, lightning that follows you. At half health it gets angry. After a
  big attack it is worn out, and every hit counts double.

**In every run**

- **27 perks, behind doors.** Each set of doors offers three and you run through one: ricochets, saw
  blades, a tesla coil, a beam from orbit, a walking mech. Most can be taken three times.
- **Six fusions.** Hold the right two perks and a door may offer to melt them together. Rockets and
  fire rounds make napalm. A mech with flame jets becomes a dragon.
- **A special that charges as you fight**, a different one for each of the five commanders. Sarge
  carpet-bombs the bridge. Frost freezes all of it. Little Riku calls in a full-size kaiju.
- **Combos.** Kills in a row pay up to 40% more coins, and every step up adds another layer to the
  music. Three seconds without a kill and it is gone.

**Between runs**

- **Five upgrades** to spend coins on, right there on the results page.
- **Three missions at a time**, and **ranks** that open new perks, commanders, uniforms and modes.
- **Endless**, bridge after bridge until the squad falls, and a **daily bridge** with its own twist,
  the same for everybody that day.
- **A front page for every run.** The Kaiju Gazette prints how it went, with a photo of the moment.
- **A scrapbook** of every monster and kaiju you have met.

Levels are generated from a seed, so they never run out and level 12 is the same level 12 every
time. Any level you have reached can be replayed for more stars. Progress is kept in the browser, and
Settings has a code to carry it to another one.

## Screenshots

| | |
|---|---|
| ![A squad of forty fires fire rounds and rockets into a horde on a bright blue morning, with a kaiju wading in the bay](docs/screenshots/02-horde.jpg) | ![Three perk cards float above three glowing doors at sunset](docs/screenshots/03-perk-doors.jpg) |
| Sunny Strait, level 13. The one in the bay is waiting for you at the far end. | Lucky shots, Ricochet or Golden touch? You have about two seconds. |
| ![Umbrax, a purple tentacled kaiju, rakes one side of the bridge with a beam at night](docs/screenshots/04-umbrax-beam.jpg) | ![Rain on a green-grey sea, a wall of plus-one gates and a combo of over a hundred and fifty](docs/screenshots/05-stormfront.jpg) |
| Midnight Crossing. Umbrax takes the right half of the road, so be on the left half. | Stormfront, and a combo worth protecting. |
| ![Cinderking, a horned and winged dragon, stands over the road above a sea of lava, facing a squad of a hundred and fifty](docs/screenshots/06-cinderking.jpg) | ![The results page: a newspaper front page with a halftone photo, next to coins, rank, missions and upgrades](docs/screenshots/07-front-page.jpg) |
| Cinder Sea. A hundred and fifty soldiers, a mech, a drone, and Cinderking. | The Kaiju Gazette. Medics run out of plasters. |

## How it is built

Plain JavaScript and [three.js](https://threejs.org) r149, loaded with ordinary `<script>` tags.
There is no bundler and no dependency to install.

Apart from code, the only files the game loads are two fonts. Soldiers, monsters and kaiju are
sculpted from formulas at start-up, textures are painted onto canvases or worked out in shaders, and
every sound, the music included, is synthesised with WebAudio.

### How the picture is made

- **Kaiju with skin.** Each one is a list of soft shapes, balls and tapered limbs, melted into a
  single smooth surface and hung on a skeleton. Scales, cracks and glowing veins are drawn by the
  shader. The next kaiju is sculpted in the background, a millisecond or so per frame.
- **A crowd in a handful of draw calls.** Soldiers and small monsters are instanced, and the graphics
  card swings their arms and legs. Shadows and reflections use a rougher copy with a sixth of the
  triangles, which nobody can tell from the real one.
- **Light you can see.** The whole picture is worked out in high dynamic range, so fire, tracers and
  lava are really brighter than white. A film curve brings it back, with bloom, ambient occlusion,
  a grade per biome, and depth of field for the menu and the kaiju's entrance.
- **Two mirrors.** The sea reflects the bridge, the ships and the kaiju, bent by its own waves. When
  the road is wet, so does the road.
- **Smoothness first.** A machine that cannot hold 60 frames a second gives up the wet road, a little
  resolution, the sea mirror and the occlusion, in that order, and gets them back if that did not
  help. Phones start with a lighter picture. All seventy or so shaders are built side by side while
  the curtain is down, so nothing stutters the first time it explodes.

### How the menus are made

The menus, perk cards and results look like something printed: a monster film poster, a rubber stamp,
a picture card, and the extra edition of a newspaper.

- **Plain HTML and CSS over the canvas**, without a single image file. The pictograms are drawn in
  code, the little portraits are the game's own models, and the cards, stamps and zigzag curtain are CSS.
- **A real photo on the front page.** When a run ends, the game takes the picture on screen, crops it
  to the kaiju or the squad, pushes the contrast and prints it in dots, like a newspaper would.
- **Few colours, named once.** Ink, paper, red, yellow and the rest stand at the top of `style.css`.
- **Two typefaces, cut down to 44 KB.** They hold basic Latin and the characters the game uses. After
  adding any other character, run `python .dev/fonts.py` with the folder that has the two original
  `.ttf` files, or the browser borrows the character from another font.

### How it sounds

There are six tunes, one per biome, and they build with your combo: first the drums, then the melody,
then the brass. The kaiju gets a faster version of its own, and in slow motion everything sounds as
if it were under water. Loud things push the music down for a moment, so a hundred rifles and an
explosion never turn to mush.

### Files

| File | What it does |
|---|---|
| `js/config.js` | Tunables, upgrades, monsters, biomes and the level generator. Data only. |
| `js/meta.js` | Perks, commanders, uniforms, ranks, missions and the daily bridge. Data only. |
| `js/game.js` | The simulation: squad, bullets, monsters, gates, perks, kaiju. No rendering. |
| `js/world.js` | Renderer, camera, light and the bridge. |
| `js/sky.js`, `js/sea.js`, `js/scenery.js`, `js/themes.js` | Sky, water and mirrors, everything around the bridge, and the art direction of each biome. |
| `js/crowd.js`, `js/sculpt.js`, `js/kaiju.js`, `js/props.js` | Soldiers and monsters, the sculpting itself, the six kaiju and Riku, and things on the road. |
| `js/actors.js`, `js/fx.js` | Draws what the simulation says is there, and everything that burns, sparks or explodes. |
| `js/gfx.js`, `js/post.js` | Materials and colour, and what happens to the picture after it is drawn. |
| `js/audio.js` | Sound effects and music. |
| `js/ui.js`, `js/icons.js`, `js/portraits.js` | Menus, HUD and results as plain DOM over the canvas, the pictograms, and the little portraits. |
| `js/main.js`, `js/util.js` | Boot, the frame loop and input. Small helpers and the save. |

The simulation never touches three.js. It says what happened, and the rest of the code shows it.
That split is what makes the game testable without drawing a single frame.

## Testing with the autopilot

`.dev/` holds the tools the game was tuned with. None of them ship in a release. Load them from the
browser console while the game is open:

```js
(0, eval)(await (await fetch('/.dev/boot.js')).text());
await __boot(true);

__auto(5);                         // play level 5 without rendering, return a summary
__career(12).runs;                 // play from a fresh save, buying upgrades, with human reactions
__play(7, g => g.boss.active);     // stop level 7 the moment the kaiju shows up, and look around
await __cost(30);                  // where does the time of a frame go?
```

A run without a picture takes a few dozen milliseconds, which makes it practical to measure win
rates before and after a balance change. Loading the helpers switches saving off in that tab, so
test runs never touch real progress.

What the tools are for:

| Tool | What it does |
|---|---|
| `autopilot.js` | Plays the game by itself, with or without a picture, and says how it went. |
| `tune.js` | The balance bench: whole careers for each setting, and where runs end. |
| `cost.js` | Draws one moment over and over with a part switched off, to show what that part costs. |
| `stage.js`, `view.js`, `boom.js` | Close-ups of a model, stills of any moment, an explosion step by step. |
| `listen.js`, `harmony.js` | Play the soundtrack without a loudspeaker and measure how loud it is, and find notes that rub against their chord. |
| `shots.js`, `studio.js` | Take the pictures on this page, and play in real time in an invisible Chrome. |
| `boot.js`, `lab.js` | Load the helpers into the page, with shortcuts for the console. |
| `fonts.py` | Cuts the two typefaces down to the characters in use. |

The pictures on this page are taken the same way, by a script that drives an invisible Chrome. With
the game being served, `node .dev/studio.js photos` takes them again. `node .dev/studio.js play 3`
is the dress rehearsal: three runs from an empty save, in real time, with real clicks on the real
buttons, and a report on every frame that came late.

## Releasing

Push a version tag and the [release workflow](.github/workflows/release.yml) does the rest:

```sh
git tag v1.2.0
git push origin v1.2.0
```

It checks that every script parses, packages the game into a zip, stamps the version into the menu,
and publishes a GitHub Release with generated notes. Running the workflow by hand from the Actions
tab does a dry run: same checks and packaging, nothing published.

## Credits

- [three.js](https://threejs.org) r149, MIT licensed, vendored in `js/vendor/`.
- [Dela Gothic One](https://fonts.google.com/specimen/Dela+Gothic+One) and
  [M PLUS Rounded 1c](https://fonts.google.com/specimen/M+PLUS+Rounded+1c), under the SIL Open Font
  License (in `fonts/`), cut down to the characters the game uses.
- Written with [Claude Code](https://claude.com/claude-code).
