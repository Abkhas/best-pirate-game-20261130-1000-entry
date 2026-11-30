# SALTCHART — The Smuggler's Ledger

A 3D pirate smuggling game for the make.fun bounty
`best-pirate-game-20261130-1000`. You are Captain MARLOWE of the brig
*Saltchart*, running contraband tea and spice between three charted
islands while the revenue cutter *HMS Vigilant* hunts you on an
intercept course. The wind is the game.

## The leg

Sail from home anchorage to Spice Isle. The wind gusts, backs and
veers; tacking through it is the skill — sail too close to the wind
and you are in irons. The hold is 24 slots: tea crates, spice crates,
cannon and crew berths all compete for the same space. Throw a crate
over the side mid-leg and you gain +2 kn for 8 seconds; every crate
kept is money at the far end.

*HMS Vigilant* sails an intercept course and fires when you cross her
arc. Fire back with a broadside — the amber fan on the water is your
cannon arc. Cross her stern and the broadside becomes a **rake**:
triple sail damage. The storm front advances on the horizon; if it
catches you, the leg is lost.

A leg is won by delivering cargo to Spice Isle. Gold pays per crate
(tea 25, spice 40). The next leg starts further from home, with the
storm nearer and the cutter closer.

## Controls

| Key | Action |
| --- | ------ |
| A / D or ← / → | Helm (turn to port / starboard) |
| W / S | Sail trim (full / half / reefed) |
| Q | Port broadside |
| E | Starboard broadside |
| J | Jettison one crate (+2 kn for 8 s) |
| Esc / P | Pause |
| M | Mute |
| Mouse | Menus (title, loadout, ledger, end of leg) |

The loadout screen before each leg is the hold editor: move crates,
cannon and berths between the 24 slots. The ledger (hold panel) can be
opened mid-leg to see the same grid.

## The HUD

Hull and sail bars (chunked, with damage ghosting), the cutter's sail
bar, a wind rose that turns with the wind and says BACKING or VEERING,
the cargo line (`TEA · SPICE · CREW · GOLD`), distance to Spice Isle
and to the storm, trim + reload bar, speed + heel, and the graded
callout banner — the largest text on screen — for rakes, tacks and
arrivals.

## How to run

Playable in any browser with WebGL: serve the `game/` directory over
HTTP (ES modules do not run from `file://`) and open `index.html`.

```sh
cd game && python3 -m http.server 8000
# open http://localhost:8000/
```

## How to verify (deterministic)

The seeded captain plays leg 1 headless and writes `record.json`:

```sh
node capture.mjs --record --seed=7
```

Seed 7 delivers in 53.7 s, 26 events, gold 390 (12 crates delivered,
2 jettisoned). Two runs are byte-identical.

The four dossier screenshots (1280×800, each under 256 KiB) are taken
from frozen staged moments:

```sh
node capture.mjs --shots --seed=7
```

01-cover is the raking broadside; 02-tack is close-hauled past Wreck
Reef; 03-ledger is the hold panel open mid-leg; 04-run is full sail
downwind to the anchorage with the cutter falling behind.

## Files

```
game/index.html          the page + HUD + menus
game/src/util.js         seeded RNG + math helpers
game/src/ships.js        the two ships (brig vs cutter) + trim + points of sail
game/src/sea.js          wind (gusts, backing/veering) + swell + depth/colour
game/src/cannons.js      broadside arcs, rakes, balls, plumes, smoke
game/src/cargo.js        the 24-slot hold + jettison + prices
game/src/ai.js           the cutter's intercept brain + the captain (record mode)
game/src/world.js        islands, route, reef gap, storm front
game/src/render.js       Three.js scene, canvas textures, ships, sea, arc, HUD sync
game/src/ui.js           HUD, wind rose, loadout grid, callouts, leg-end screen
game/src/sound.js        generated WebAudio (boom, flap, creak, gulls, wash)
game/src/input.js        keyboard + pointer
game/src/main.js         game loop, staged shots, headless record
game/vendor/three.min.js Three.js r150+ UMD (library, vendored)
main.ts                  the dossier entrypoint (copies game/ + screenshots/)
capture.mjs              the shot + record harness (Playwright, swiftshader)
record.json              the seeded leg-1 record (seed 7)
checks.json              the 8/8 verification record
screenshots/             the four dossier shots
vendor/makefun-game.ts   the kit's dossier library (unchanged)
```

## Verification

`checks.json` records 8/8 PASS: source syntax, screenshots,
dossier shape, cover freeze, record match, textures + outlines,
judge-scale renders (cover 768×480, smalls 256×160, grayscale,
silhouette), and freshness (every entry file written fresh for this
bounty — nothing copied from a prior entry).

## Honest notes

- The leg is short (54 s on seed 7 with a fair wind) — later legs
  start further out with the storm nearer and the cutter closer, but
  the first leg is a quick one.
- The storm is a visible timer, not a full weather system: it advances
  on the horizon and ends the leg if it catches the brig.
- The captain AI (record mode) plays a clean leg; it is not a
  difficulty benchmark for a human player.
