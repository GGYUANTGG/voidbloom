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
(RT also fires), A dashes, LB triggers overload bloom when the bar is
full, Start pauses, and X / Y / B pick the three upgrade cards.
Endless mode can be picked from the title screen, and clearing wave 10
also offers to keep the same run going — waves keep coming, boss
every five.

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
achievements, and settings for sticks, screen shake, flash, particle
amount, vibration, auto-fire, aim assist, separate music and sound
effect volumes, and Chinese/English language.

| | |
|---|---|
| ![Title screen](screenshots/1-title.jpg) | ![Choosing an upgrade](screenshots/3-upgrade.jpg) |
| ![The Hollow Bloom](screenshots/4-boss.jpg) | |

The screenshots above are from an earlier build — the current game has
painted creature sprites, a nebula backdrop, and a different HUD.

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

Everything is plain ES modules and canvas, about 20,000 lines across
35 modules under `game/src/`. Sound is synthesized with WebAudio, so
there are no audio files. The creature sprites are generated art,
chroma-keyed and embedded as webp data in three priority chunks
(`assets-data.js` / `assets-data-mid.js` / `assets-data-late.js`,
about 1.4 MB total, imported across idle slices after the first paint), so there are no separate image
files to fetch either. There is a web app manifest but no service
worker and no icon set yet, so it does not install or reopen offline.

- `config.js` — every balance number in one place
- `world.js` — game state, waves, kills, shards, win/lose
- `enemies.js` / `weapons.js` / `player.js` — the things that move and shoot
- `render.js` / `hud.js` / `screens.js` — drawing, plus the clickable
  buttons the menus and HUD register for `main.js` to route
- `input.js` — keyboard, mouse, and the twin touch sticks
- `audio.js` — synthesized effects and the background arpeggio
- `art.js` / `painted.js` / `assets-data*.js` — the painted creature sprites
  (generated art, chroma-keyed and embedded as webp) with procedural
  vector art as the loading fallback
- `backdrop.js` — layered nebula backdrop, energy boundary, quality tiers
- `icons.js` / `fullscreen.js` — HUD icon set and fullscreen toggle
- `sprites.js` / `particles.js` / `upgrades.js` / `random.js` — glow
  sprites drawn at startup, particles, the level-up draft, seeded RNG
- `builds.js` — the eight schools, their abilities, and fusions
- `rigged.js` / `anim.js` — part-based creature animation (petals,
  tentacles, armour plates move relative to each other) and the
  animation test scene
- `resonance.js` — the ecology resonance streak mechanic
- `meta.js` / `tutorial.js` / `settings.js` — codex, achievements,
  first-run hints, and saved settings
- `i18n.js` — Chinese/English text
- `shots.js` — staged scenes for screenshots and headless checks
  (loaded only in `?shot=` mode)
- `preload.js` / `sound-lazy.js` / `tutorial-lazy.js` — idle preload gate
  and lazy facades so audio, upgrades and tutorial stay out of the
  first-paint module graph; instant-start never waits on them
- `main.js` — boot, the fixed-step loop, and input routing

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
checked. The screenshots in this README predate the current art. If
something breaks for you, open an issue with your browser and screen
size.

## 中文说明

一个能在浏览器里直接玩的双摇杆竞技场射击小游戏。打完 10 波，
第 3、5、8、10 波各有一个 Boss，12 种普通敌人加精英变体。升级
三选一，八个流派可以融合，花会随等级进化五个阶段。连杀不同物种
会触发「生态共鸣」：回血、敌人减速、满屏碎片飞过来。

操作：电脑 WASD/方向键移动、鼠标瞄准按住开火、Shift/空格冲刺、
Q 满条绽放、P/Esc 暂停、M 静音、1/2/3 选升级卡。手机左右虚拟
摇杆移动和开火，有冲刺和绽放按钮。手柄左摇杆移动、右摇杆瞄准
开火、A 冲刺、LB 绽放、Start 暂停。

模式有标准、无尽、挑战（锁定流派）、练习四种，标题屏就能选；
还有图鉴、成就，以及震屏、粒子、震动、自动开火、瞄准辅助、
音乐/音效分开音量、中英文切换等设置。

在线玩：https://ggyuantgg.github.io/voidbloom/ 。本地跑的话
`npm start` 就行，没有依赖，不用构建。音效是 WebAudio 合成的，
生物贴图是生成美术、内嵌在代码里，没有单独的图片文件；目前没有
service worker，不能离线重开。玩出 bug 欢迎开 issue，说一下浏览器
和屏幕大小就好。

## License

MIT — see [LICENSE](LICENSE). The game started as a make.fun bounty
entry, which is where the original copyright line in the license came
from; the current code and generated sprite art in this repo are
maintained by GGYUANTGG under the same MIT terms.
