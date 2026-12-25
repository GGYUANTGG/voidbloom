# Voidbloom

voidbloom is a small twin-stick shooter that runs in the browser. You
hold a fixed arena for ten waves, collect shards from enemies, and
pick a new weapon or upgrade each time you level up. It's plain
JavaScript modules and canvas — no engine, no build step, and the
sound effects are generated with WebAudio. A full run takes about five
minutes.

**Play it here: https://ggyuantgg.github.io/voidbloom/**

![Fighting through a wave](screenshots/2-play.jpg)

## How to play

| | Keyboard + mouse | Touch |
|---|---|---|
| Move | WASD or arrow keys | Left thumb |
| Aim and fire | Mouse, hold to fire | Right thumb (push to fire) |
| Dash | Shift or Space | Dash button (or double-tap left half) |
| Overload bloom | Q when the bar is full | Bloom button |
| Pause | P or Esc | ❚❚ button, top right |
| Mute | M | ♪ button, top right |
| Pick an upgrade | Click, or press 1 / 2 / 3 | Tap a card |

A gamepad works too: left stick moves, right stick aims and fires
(RT also fires), A dashes, Start pauses, and X / Y / B pick the
three upgrade cards. Clear wave 10 and the victory screen offers
Endless mode — same run, waves keep coming, boss every five.

Dashing makes you untouchable for a moment, so save it for when a
Darter is already in your face. Dead enemies drop light shards; walking
over them fills your level bar. Each level offers three cards — a new
weapon (homing missiles, orbiting blades, a chain-lightning coil), a
level-up for one you already carry, or a passive like more speed or
armour. Hearts drop now and then and heal 22.

There are twelve regular enemies — drifters, darters, spitters, weavers,
brutes, rooters, prisms, siphons, splitters, shielders, menders and
snipers — plus elite variants, and a different boss on waves 3, 5, 8
and 10. Each biome has its own backdrop and battlefield hazard. Level-up
cards lean into eight build schools (lightning, gravity, crystal
funnels, prism laser, life drain, spores, star-ring blades, magma
overload) with fusion picks when two schools meet, and your flower
visibly evolves through five stages as you level. Killing several
different species in one streak triggers an ecology resonance: a heal,
slowed enemies, and every shard on screen flies to you. Modes: standard,
endless, challenge (locked school), and practice. There is a codex,
achievements, and settings for sticks, shake, flash and volume.

| | |
|---|---|
| ![Title screen](screenshots/1-title.jpg) | ![Choosing an upgrade](screenshots/3-upgrade.jpg) |
| ![The Hollow Bloom](screenshots/4-boss.jpg) | |

## Run it locally

No build step and no dependencies. You just need something to serve
the folder, because browsers will not load ES modules from `file://`:

```sh
npm start          # node serve.mjs, then open http://localhost:8080
# or
python3 -m http.server -d game 8080
```

Tests (Node's built-in runner, still no dependencies):

```sh
npm test
```

## How the code is laid out

Everything is plain ES modules and canvas, about 9,000 lines under
`game/src/`. Sound is synthesized with WebAudio, so there are no audio
or image assets to load and the game works offline once the page is open.

- `config.js` — every balance number in one place
- `world.js` — game state, waves, kills, shards, win/lose
- `enemies.js` / `weapons.js` / `player.js` — the things that move and shoot
- `render.js` / `hud.js` / `screens.js` — drawing, plus the clickable
  buttons the menus and HUD register for `main.js` to route
- `input.js` — keyboard, mouse, and the twin touch sticks
- `audio.js` — synthesized effects and the background arpeggio
- `art.js` / `painted.js` / `assets-data.js` — the painted creature sprites
  (generated art, chroma-keyed and embedded as webp) with procedural
  vector art as the loading fallback
- `backdrop.js` — layered nebula backdrop, energy boundary, quality tiers
- `icons.js` / `fullscreen.js` — HUD icon set and fullscreen toggle
- `sprites.js` / `particles.js` / `upgrades.js` / `random.js` — glow
  sprites drawn at startup, particles, the level-up draft, seeded RNG

`main.ts` and `vendor/` at the repo root are the packaging shim from
the original bounty entry; the game itself does not need them.
`shots.json` lists the staged scenes the screenshots were taken from.

The simulation runs on a fixed 60 Hz step, so a run plays the same on a
60 Hz laptop and a 144 Hz monitor. If you want to mess with the feel,
start in `config.js`; if you want a new enemy, copy one in
`enemies.js` and add it to the wave tables in `world.js`.

## Where this came from

This started in November 2026 as an entry for a make.fun game bounty,
then sat untouched for about a month. I picked it back up in December,
fixed the bugs I had shipped with it (piercing shots hitting the same
enemy twice, the help screen letting clicks through, no sound on iOS,
upgrade cards running off the edge of phone screens), and put it online
properly.

Known rough edges: it has mostly been tested headless and on desktop
browsers, so touch feel and frame rate on real tablets are still being
checked. If something breaks for you, open an issue with your browser
and screen size.

## 中文说明

一个能在浏览器里直接玩的双摇杆竞技场射击小游戏。打完 10 波，
第 3、5、8、10 波各有一个 Boss，12 种普通敌人加精英变体。升级
三选一，八个流派可以融合，花会随等级进化五个阶段。电脑用
WASD + 鼠标，手机用左右两个虚拟摇杆，有冲刺和绽放按钮。在线玩：
https://ggyuantgg.github.io/voidbloom/ 。本地跑的话 `npm start`
就行，没有依赖，不用构建。玩出 bug 欢迎开 issue，说一下浏览器和
屏幕大小就好。

## License

MIT — see [LICENSE](LICENSE).
