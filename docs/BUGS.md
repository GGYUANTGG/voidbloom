# BUGS

## 已修复（2026-12-25，Gemini 审查发现、逐项核实后修复）

- 穿刺子弹对同一敌人连续帧重复扣血（weapons.js）→ 子弹记录已命中集合，有测试
- iOS/Safari 音频不解锁、`new AudioContext` 没用 fallback（audio.js/main.js）
  → 手势回调里建上下文，修 fallback，切后台自动暂停并挂起音频
- 帮助页打开时点击穿透到底层按钮、Esc 关不掉（screens.js/main.js）
- 手机升级卡片溢出屏幕、标题/HUD 窄屏重叠（screens.js/hud.js）
- HiDPI 发糊（main.js）→ 按 devicePixelRatio 缩放，上限 2
- Boss 第 5/10 波同血量、冲锋零预警且速度叠加 5.2 倍（enemies.js）
  → 1200/2600 血，0.55 秒蓄力 + 红色虚线预警
- 触屏玩家无法暂停/静音（hud.js）→ 屏幕右上角按钮
- 顶边刷怪 y 恒为 0、Brute 分裂不吃波次缩放（world.js）
- 环绕刃和玩家同贴图（render.js）→ 换独立贴图
- 仓库里有赏金赛钱包地址文件 → 已从仓库移除（历史里仍在，属公开信息）

## 已知未修

- 竞技场大小 = 窗口大小，不同屏幕难度不一致（P2，设计问题，
  改固定场地+相机是大事，先听玩家反馈）
- 窄屏手机升级卡片偏小；无手柄支持（第一轮在做）
- CI 工作流文件推不上：GitHub App 缺 workflows 权限（P3，
  本地 npm test 兜底，或老大在网页端手动加）
- 真机帧率、手感未验证：本机无浏览器实测条件，靠模拟+老大试玩
