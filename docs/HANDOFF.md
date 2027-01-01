# HANDOFF — 接力信息
更新: 2026-12-26 n版 (?v=20261226o)。
n修(老大反馈发射冲击弱,Neon staging主Claude审查): 根因art.js firing/fired/firedCount被并入i-frame注释行,玩家后坐全死;另同tick shake衰减吃掉射击震屏、open慢弹簧使kick迟钝。修复传参+方向性屏幕后坐(射2.8px/命中1.4/暴3.0,尊重shake设置)+后坐加大(0.21size)+枪口闪120ms/48px+子弹r6速720拖尾13+命中火花/冲击环+普通击杀微hitstop15ms(220ms冷却)+音效瞬态。25测试过。
m修(五小陈k清单,Neon staging主Claude审查合入): 共鸣每次触发中央大横幅(刷新不排队)+青色边缘脉冲屏效(fxOff/flash设置尊重,hitStop下realDt衰减); UI残影清: 非playing抑制瞬态战斗物(弹/激光/电索/飘字/预警/危害/粒子),结算over/win只留背景氛围(敌/玩家/激光全抑制),升级veil加深0.78-0.92,clearTransientCombatState统一清startRun/endless/title; 飘字数字全整数(sanitizeFloaterText守卫+调用点round); 大敌压HUD: 顶/底HUD scrim渐变; 日常WASD持续拉伸(stepAccelStretch速度分量+0.10巡航保持,松开平滑衰减,dash跳过); 重抽锁卡(Q/W/E或点锁定徽章锁1张,金边已锁定)+稀有度不降(rerollChoices同槽tier>=旧卡,池耗尽保留旧卡,武器卡显式稀有度)。22测试过,截图upgrade/boss目检正常。待五小陈m动态复审,真机未验。
l修: 根目录跳转透传query+hash(fps/hud/cap不再丢),noscript meta兜底。17测试过。
k修: Boss lag三次死区巡航层间4.33px+idle抖动0.55px同时成立; 熔核open专属慢弹簧接线; dash碎片内聚进弹簧目标删绘制层软钳。17测试过。待动态复审,真机未验。
j修: Boss lag限速绝对1.85px/帧@60Hz(消size缩放2.16超标)+软死区降小信号增益(斜率@0.02约6.95,巡航层间约4.11px); 水母转速3.6; 红晶角速度单源(rig.angVel=darterAngVel); open慢弹簧刚度20/14/18/12; 受击scale相位延迟(玩家+四Boss内0.04/核0.08,外即时)。17测试过。待五小陈/小小小陈j动态复审,真机未验。
i调参: 共鸣阈值W1=2/W2-5=3/W6-10=4(Boss波同,令牌补),Boss令牌75%血+阶段变化各一(独立物种),重复+0.5s,W6+窗口5s,冷却8s(sim10种子冷却6s中位16次>15按规格升8s后中位15次,目标12-15达标;首共鸣13.7s,首升17.7s); 光晶3s未拾自动飞回; 接触击退敌140/玩家90互换(Boss免疫); W1-2无敌帧0.7s; 教程共鸣步移到升级步前; 卡池定向(已投流派权重1+owned*1.1,融合提示件+1.2,融合3,已持武器升级1.6,通用0.8)+每局2次重抽(R键/按钮)。17测试过;升级截图重抽按钮目检正常。
h修: Boss lag软饱和tanh+巡航归一boost+Boss像素限速(≤1.85px/帧@250); final-bloom视线平滑+限速(≤1.45px/帧); 水母转速专属4.8; 碎片避让进弹簧目标; 红晶角速度改实际渲染朝向; Boss旋转角速度弹簧(终焉外/内/核+熔核核,转向耦合,dt=0冻结); open专属弹簧(玩家/虚空之眼/深渊母体/终焉之花); 受击相位延迟外0/内0.04/核0.08s(玩家+四Boss)。16测试过(新增3组纯函数数值锁定); 无头截图boss/play目检无接缝爆炸,FPS60.6(非真机)。
待办追加: 五小陈/小小小陈h版动态复审; 共鸣20次/局频次待真人判断; 小陈g版性能复测。
状态: Neon y版7.83/10(静态),五小陈v约6.63(动态),目标V4 8.5/V5 9.0未达,如实保留。
v修: Boss羽化底衬消缝/红晶碎片钳制/dash凝聚/触须根弧线/急停收敛/受击弧上层堆叠/全卡行为优先/公告队列/Boss出生分离/自动开火+瞄准辅助设置/练习Boss血倍率/前期软化/?fps=1。11测试过。
待办: 五小陈复审y动态; Neon y复评; 真机触控/FPS/手柄未验; README截图二进制推不了; PWA图标未推; LICENSE侧栏未验。
推送: 整包game全部.js/.html/.webmanifest(push-files),升?v=,npm test先行,curl实查。批准被拒报父代理不重试。
o版: 五小陈n清单五项(火光减半/本体后坐4-8px/屏踢可感钳6px/升级暂停不透明背板/日常拉伸15%)。29测试过。待五小陈o动态复审;真机未验。

p/20261227a修: 后坐四向对称(去世界轴lean,heading轴变换);日常拉伸18%纵向+23.7%/横向-12.3%四向一致;结算屏全不透明背板+卡面;开局warmup前30s cap<=1.0/quality medium+背景精灵预热,30s后有余量升档,尊重cap/quality/shot锁。33测试过。待五小陈动态复审;真机未验。
q/20261228a修(Neon staging主Claude审查合入,审查修shot同步预建rigged atlas): 菜单冷启动spike: 预热改首帧后idle切片(backdrop→sprites→rigged atlas,懒缓存兜底,shot同步); 标题屏atlas每帧至多建一个。cap直达降档: EMA>26ms持续0.3s直达0.85、>30ms直达0.7(跳档,warmup内外均可,菜单独立menuEma可降不升不污染战斗EMA),升档仍须EMA<14持续10s。localStorage记settled cap(voidbloom-perf-cap-v1,锁cap/shot不写),settled为0.85/0.7下次直接该档开局。rigged预缩: W10锁cap0.85无头avg45.2ms>20ms条件成立(软件光栅非真机),部件按bucket预缩缓存(dest>=src/2用原图不糊Boss)。左向后坐核查: 本体+屏踢四向对称无真不对称,新增屏踢四向测试锁定。38测试过。待五小陈动态复审;真机未验。
r/20261228c修(Neon staging主Claude审查合入): 性能剖析(无头软件光栅1920x1080 dsf2非真机)菜单冷启动长任务311ms@233ms=assets-data 1.49MB模块解析+17白剪影同步生成;W10 cap0.7帧均42ms,每帧clip221/lineTo4692/gradient30/measureText58/drawImagePx11.9M。修: assets-data延至首绘后idle导入(shot立即),图片解码idle切片优先player/bg-violet/标题敌,白剪影懒生成;rigged扇区/圆裁预烘切片去clip,羽化盘烘一张,花瓣循环save/restore外提,触须medium/low subdiv2;hud/screens/art梯度与measureText缓存;backdrop边界几何缓存+绘画子矩形blit;render环境花瓣按quality封顶;main 16:9免letterbox clip。41测试过。复测ops: clip221->17,gradient30->0,measureText58->1,lineTo4692->3393,save641->435,drawImagePx11.9M->9.2M;软件光栅帧均未改善(fill-bound,42->47-50ms波动),不宣称帧率提升,真机待验。shot title/boss目检正常。
s/20261228c修(Neon chief staging,主Claude审查合入): 深剖(无头软件光栅1920x1080 dsf2非真机)菜单冷启动最坏longtask约150-290ms=模块图解析/首绘(assets已idle延后,资源约1s后到),JS self小、(program)光栅/合成占大头;W10密帧JS self drawImage/fillText/tentacle/updateEnemies均<20ms/s级,帧时由fill/合成主导。实证第一成本=HUD透明覆盖层写死1.6x逻辑,cap0.7时backing2048x1152=世界896x504的5.2倍像素,每帧clear+合成。消融:菜单稳态hud-on p50 33.3/avg27.1 vs hud=0 p50 16.7/avg16.9;W10升级屏hud-on avg46-51 vs hud=0 22-23。修: hudLogicalCap(renderCap)=min(1.6,max(1.0,cap*1.25))纯函数+测试,fitCanvas随自适应cap联动(cap0.7 HUD 1280x720,-61%像素;cap1.5不变1.6)。复测菜单稳态hud-on avg16.7-17.0/p50 16.7锁60,与hud=0齐平;Neon W10 avg50.4->35.2/p50 50->33.3(敌46->70,升级屏态)。42测试过。真机GPU合成成本低得多,收益幅度待真机验;冷启动模块解析longtask仍在。
boss血量轮/20261230b(Neon staging主Claude审查+sim迭代): BOSS_WAVE_HP_MUL{3:1.6,5:2.3,8:3.3,10:4.0}(指令锚W3x1.6/W10x2.5,30seed sim W10 TTK中位34.7未达60-90故比例上调至x4.0),标准HP1836/2835/5341/8840,无尽继承W10锚无断崖;练习倍率反向{1.5,2.2,1.5,2.25}保练习HP2754/6237/8012/19890。棱镜focus_charge上限2.0x->1.6x(W3两卡离群,W10不离群)。修P0:激光击杀终局Boss时finishRun置空world.laser崩溃。sim30seed TTK中位W3 30.8/W5 37.0/W8 39.0/W10 61.2,胜11/30。47测试过。含s轮本地改动一并上线。真机未验。

pulse-falloff/20261230b修(Neon staging主Claude审查合入): 脉冲炮多重射击同目标同轮衰减1st100%/2nd60%/3rd+40%(volleyId+per-enemy Map上限32,穿透不同目标各100%,下一轮重置,nova不受影响,飘字同步);含20261230a本地全部(boss血量+棱镜激光击杀终局Boss finishRun置空world.laser崩溃P0修复,本地引用laser)。待npm test/推送/五小陈复审;真机未验。

boss调参/20261230c(Neon staging主Claude审查合入): BOSS_WAVE_HP_MUL W8 3.3->2.7、W10 4.0->3.5,W3/W5与练习倍率不变;标准HP1836/2835/4370/7735,练习2754/6237/6555/17404,无尽继承3.5锚。sim30seed同种子前后:通关10/30->12/30,W8 TTK中位40.5->33.5s,W8击杀15/23->17/22,W10到达10->13。49测试过。真机未验。

- 20261231a repo audit fix: README corrected (embedded webp sprites, no offline/PWA claim, LB bloom, endless from title, full settings, 30-module layout, stale-screenshot note, expanded Chinese section); LICENSE adds GGYUANTGG copyright line, original make.fun bounty line kept.

cold-start/20261231a(Neon staging主Claude审查合入): assets-data拆三块core769KB/mid421KB/late298KB(21键字节一致),painted顺序idle导入+分块解码,getAssetsGate/ensureAssetsForWave(wave>=4强制mid,>=8强制late,W10前全就绪);backdrop peek-only+degrade梯度+idle切片建层,draw永不同步建层(shot除外),getBackdropBuildStats syncBuildsInGame恒0;shots仅shot动态导入,audio/upgrades/tutorial懒加载+preload gate idle预载,秒开局不等待(升级roll等模块就绪不丢)。无头验:秒开practice W10(modules idle/assets 0)成功,1.0s assets 21/21解码,syncBuildsInGame=0,degraded28帧后idle建层;longtask最大141ms(软件光栅非真机)。53测试过。真机未验。

pollen/20261231b(Neon chief, ported onto cold-start a): 花粉回路 every 3rd resonance 3 nodes triangle r280 7s, collect-all 60AoE+knockback heal6, 嫁接保底 next draft guaranteed fusion/complement gold card consumed once, HUD 3 petals, pillars/lines, tutorial step. 15 blooms=5 circuits (4-6/run). 61 tests pass. Unverified: real-device, dynamic review.

ui-controls/20261231c(Neon staging主Claude审查合入,移植两次避冷启动/花粉轮): HUD backing下限1.0->1.15(cap0.7/0.85 HUD 1472x828,cap0.7像素+32%仍比旧1.6省48%),HUD最小标签字号12px(HUD_MIN_LABEL_FONT_PX,左栏/模式副题/武器徽章/教程钳制,布局避让);瞄准辅助A/B埋点aimStats{on/off shots/hits}脉冲开火时打标+命中每敌一次,window.__voidbloomAimStats+fps overlay,startRun重置,无玩法改动。公告槽位/Boss条/设置清单/LB帮助/后坐四向测试此前已有核实不重做。63测试过。真机未验。

boss-phase/20261231d(Neon staging主Claude审查合入,sequential after cold-start a/pollen b/ui c): 四Boss阶段记忆形态,三拍1.15s(-0.15 recoil/1.12 overshoot/1.0 settle),void-eye50%眼睑剥离>=12px,magma50%六甲铰开>=16px核心面积>=12%,abyss50%口外翻+3囊轨道间隙>=20px,final66%外瓣脱离反轨/33%内瓣内折核心>=15%;核心明度带+35%非additive对比>=2:1,fxOff灰底可读(数值测试锁定,动态目检待五小陈)。65测试过。真机未验。

verify-gap/20270101b(Neon staging主Claude审查合入): perf.js帧时记录器常开(window.__voidbloomFrameStats/__voidbloom.frameStats,worst/p99 1%low/first3s,开局重置,?fps=1 overlay两行);?bossphase=2|3+__voidbloom.jumpBossPhase(n)阶段跳转(final P2 65%/P3 32%,余49%,无头验W10 final phase3 hp5569/17404);设置灰底背景+关闭特效(?grey=1/?fx=off同效,灰底跳backdrop/ambient/foreground/vignette);花粉拾取飞向玩家弧线+计数pop+专属pollen音。69测试过。真机未验。

art-baseline/20270101b(Neon chief,主Claude审查): Boss常开核心明度带+暗领+边缘压暗+四Boss/水母剪影突出部;敌人核心提亮体压暗剪影切分;地图violet压暗azure降饱和危险白描边;FX受击闪0.5共鸣金环敌弹红白核;HUD标签压暗scrim19%低血亮红闪升级图标暗底;菜单层级结算12.5px图鉴暗底标题花瓣;spitter/prism/rooter0.45s前摇半速;击杀级联60/100ms XP延迟150ms hitstop30/40ms。81测试过。真机未验。

form-pulse-cap/20270101c: prism/ring形态脉冲锁Lv2(weaponMaxLevelFor/PULSE_OFF_FORM_MAX_LEVEL=2,giveWeapon硬顶,升级池Lv2后不再出脉冲卡,防Lv3多重射击收敛成脉冲主C);形态武器升级权重3.6>=脉冲3.2且带协同标签(synergyTagFor weapon分支,脉冲形态自身亦带),副武器脉冲无标签。82测试过。真机/五小陈复审未验。

settlement-label/20270101d: compact结算标签11.5->12.5px(SETTLEMENT_LABEL_FONT_PX全档);菜单层级(大开始/练习文字链/次级链接)与标题花瓣签名核查已在。Boss阶段灰底0.25x动态验收待五小陈。
