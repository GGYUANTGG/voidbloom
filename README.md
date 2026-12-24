# Voidbloom

voidbloom is a small twin-stick shooter that runs in the browser. You
hold a garden arena for ten waves, collect shards from enemies, and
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
| Dash | Shift or Space | Double-tap the left half |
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

The five regular enemies each do one annoying thing: Drifters just
chase you, Darters weave, Spitters keep their distance and shoot,
Weavers orbit, and Brutes split into Darters when they die. The boss
fires rings of petals, summons help, and charges — watch for the red
dashed line, that is where it is about to go.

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

Everything is plain ES modules and canvas, about 2,200 lines under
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

Known rough edges: on a narrow phone screen the upgrade cards get
small, and the arena is the size of your window, so a big monitor
is an easier game than a phone. If something breaks for
you, open an issue with your browser and screen size.

## 中文说明

一个能在浏览器里直接玩的双摇杆竞技场射击小游戏。守住花园，打完
10 波，升级时三选一拿新武器，第 5 波和第 10 波打 Boss。电脑用
WASD + 鼠标，手机用左右两个虚拟摇杆，左半屏双击是冲刺。在线玩：
https://ggyuantgg.github.io/voidbloom/ 。本地跑的话 `npm start`
就行，没有依赖，不用构建。玩出 bug 欢迎开 issue，说一下浏览器和
屏幕大小就好。

## License

MIT — see [LICENSE](LICENSE).
