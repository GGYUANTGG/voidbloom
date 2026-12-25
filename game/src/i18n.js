// Central zh->en dictionary. Data tables (builds/meta/upgrades/world) stay
// Chinese in source; display code passes strings through L() so English
// mode is complete without duplicating every data row.
import { getSettings } from './settings.js?v=20261225u';

export function t(zh, en) { return getSettings().language === 'en' ? en : zh; }
export function isEn() { return getSettings().language === 'en'; }

const DICT = {
  // schools / evolution
  '雷霆连锁': 'Thunder Chain', '虚空引力': 'Void Gravity', '晶体浮游炮': 'Crystal Funnels',
  '棱镜激光': 'Prism Laser', '生命汲取': 'Life Drain', '孢子召唤': 'Spore Summons',
  '星环近战': 'Star-Ring Melee', '熔核过载': 'Core Overload',
  '初生种子': 'Seed', '萌芽': 'Sprout', '生长装甲': 'Armored Growth', '觉醒': 'Awakening', '终极绽放': 'Final Bloom',
  // abilities
  '导电标记': 'Conductive Mark', '命中给敌人叠电荷，满3层引爆连锁闪电': 'Hits stack charge; 3 stacks detonate chain lightning', '单体伤害不变': 'No single-target bonus',
  '电磁线圈': 'Storm Coil', '每4秒释放一次环形电弧': 'Ring arc every 4s', '冷却期间无增益': 'Nothing while cooling down',
  '电弧冲刺': 'Volt Dash', '冲刺路径留下电弧伤害敌人': 'Dash trail arcs damage enemies', '冲刺冷却+10%': 'Dash cooldown +10%',
  '雷霆之心': 'Thunder Heart', '暴击率+10%，暴击触发闪电': '+10% crit; crits call lightning', '生命上限-10': 'Max HP -10',
  '微型奇点': 'Micro Singularity', '每6秒在敌群中心生成引力井': 'Gravity well in the densest pack every 6s', '引力井也拉偏你的子弹': 'Wells bend your bullets too',
  '弹道弯曲': 'Bent Trajectory', '子弹轻微追踪最近敌人': 'Bullets curve toward the nearest enemy', '弹速-8%': 'Bullet speed -8%',
  '空间压缩': 'Space Compression', '敌人靠近你时减速25%': 'Enemies near you slow 25%', '移速-5%': 'Move speed -5%',
  '事件视界': 'Event Horizon', '擦弹充能翻倍，引力井伤害+50%': 'Graze charge x2, well damage +50%', '受伤+10%': 'Damage taken +10%',
  '浮游炮·一式': 'Funnel Mk.I', '1门浮游炮自动索敌射击': 'One auto-aiming funnel', '本体伤害-5%': 'Body damage -5%',
  '双联浮游炮': 'Twin Funnels', '浮游炮+1，射速+20%': '+1 funnel, +20% fire rate', '需要先有浮游炮': 'Needs a funnel first',
  '晶体重组': 'Crystal Reform', '浮游炮命中回充护盾': 'Funnel hits recharge shield', '护盾上限低': 'Low shield cap',
  '轨道炮阵': 'Orbit Array', '浮游炮环绕半径增大，齐射': 'Wider orbit, volley fire', '索敌距离缩短': 'Shorter acquire range',
  '棱镜光束': 'Prism Beam', '瞄准方向持续激光，穿透敌人': 'Piercing beam toward aim', '移动时激光伤害-30%': 'Beam -30% while moving',
  '折射透镜': 'Refract Lens', '激光折射到第2个敌人': 'Beam refracts to a 2nd enemy', '需要先有激光': 'Needs the beam first',
  '聚能核心': 'Focus Core', '激光持续命中伤害递增': 'Beam damage ramps on one target', '换目标重置': 'Resets on target swap',
  '光谱分裂': 'Spectrum Split', '激光附带随机元素伤害': 'Beam adds random element damage', '伤害波动大': 'Swingy damage',
  '生命虹吸': 'Siphon', '击杀回复1点生命': 'Kills heal 1 HP', '治疗道具效果-30%': 'Healing items -30%',
  '再生组织': 'Regen Tissue', '+1.2 HP/s regen': '+1.2 HP/s regen', '生命回复+1.2/秒': '+1.2 HP/s regen', '最大生命-15': 'Max HP -15',
  '血盾转换': 'Blood Shield', '溢出治疗转护盾': 'Overheal becomes shield', '护盾衰减快': 'Shield decays fast',
  '险境绽放': 'Risk Bloom', '生命越低伤害越高（最高+60%）': 'Lower HP, more damage (up to +60%)', '满血无增益': 'No bonus at full HP',
  '孢子荚': 'Spore Pod', '周期孵化共生体攻击敌人': 'Hatches symbionts that attack', '共生体生命低': 'Fragile symbionts',
  '感染传播': 'Infection', '共生体命中使敌人中毒扩散': 'Symbiont hits spread poison', '需要先有共生体': 'Needs symbionts first',
  '共生协作': 'Symbiosis', '共生体数量+1，移速+15%': '+1 symbiont, they move +15%', '本体移速-5%': 'Your speed -5%',
  '花园之心': 'Garden Heart', '共生体死亡爆炸并治疗你': 'Symbionts explode and heal you on death', '爆炸范围小': 'Small blast',
  '旋转晶刃': 'Ring Blades', '星环晶刃+2，半径+10': '+2 ring blades, +10 radius', '远程伤害-8%': 'Ranged damage -8%',
  '冲刺斩击': 'Dash Slash', '冲刺穿过敌人造成斩击伤害': 'Dash through enemies to slash', '冲刺距离-10%': 'Dash distance -10%',
  '精准格挡': 'Parry', '冲刺瞬间可反射敌弹': 'Dash start reflects enemy bullets', '时机窗口短': 'Tight timing window',
  '近身切割': 'Close Cuts', '近距离伤害+40%': '+40% damage up close', '远距离伤害-15%': 'Far damage -15%',
  '散热装甲': 'Heat Sink', '射击积热，满热爆发环形火焰': 'Shooting builds heat; full heat bursts flame', '过热时射速下降': 'Overheat slows fire rate',
  '临界强化': 'Critical Heat', '高热时伤害+35%': '+35% damage at high heat', '低热无增益': 'No bonus when cool',
  '熔融弹药': 'Molten Rounds', '子弹点燃敌人持续伤害': 'Bullets ignite enemies', '弹速-5%': 'Bullet speed -5%',
  '超新星': 'Supernova', '过载绽放范围与伤害+60%': 'Overload Bloom +60% area/damage', '充能需求不变': 'Same charge cost',
  // fusions
  '电磁奇点': 'EM Singularity', '引力井周期放电，连锁被吸入的敌人': 'Wells discharge, chaining pulled enemies',
  '多重棱镜': 'Multi-Prism', '浮游炮改为发射折射激光': 'Funnels fire refracting beams',
  '寄生花园': 'Parasite Garden', '共生体吸血并回馈给你': 'Symbionts drain life back to you',
  '空间切割': 'Space Cut', '冲刺斩击留下空间裂痕持续伤害': 'Dash slash leaves a damaging rift',
  '微型恒星': 'Mini Star', '引力井点燃敌人并周期爆发': 'Wells ignite enemies and burst',
  '轨道电网': 'Orbital Grid', '浮游炮之间连成电网伤害穿过敌人': 'Funnels link into a damage grid',
  '雷暴孢子': 'Storm Spores', '共生体带电，死亡释放闪电': 'Charged symbionts burst lightning',
  '血棱镜': 'Blood Prism', '激光吸血，低血时激光变粗': 'Beam drains life, thickens at low HP',
  '熔环': 'Molten Ring', '星环晶刃带火焰，冲刺留下火径': 'Flaming blades, dash leaves fire',
  '虚空花园': 'Void Garden', '共生体在引力井内加速繁殖': 'Symbionts breed faster in wells',
  '晶体之心': 'Crystal Heart', '护盾破裂时浮游炮齐射': 'Shield break triggers funnel volley',
  '棱镜风暴': 'Prism Storm', '激光命中周期触发连锁闪电': 'Beam hits periodically chain lightning',
  '可解锁融合：': 'Unlockable fusion: ', '融合·': 'Fusion · ', '融合:': 'Fusions: ',
  '件': ' pcs', '代价：': 'Cost: ',
  // modes / achievements / codex
  '标准模式': 'Standard', '10 波打穿四片生态，终焉之花收尾': '10 waves, four biomes, Final Bloom last',
  '无尽模式': 'Endless', '没有终点，敌人组合与精英词缀不断加码': 'No end; mixes and elite affixes keep scaling',
  '挑战模式': 'Challenge', '开局随机锁定一个流派，升级只出该流派与通用卡': 'One random school locked; only its cards + generics',
  '练习模式': 'Practice', '自选波次与 BOSS，死亡不计纪录，随便试构筑': 'Pick wave/BOSS, deaths unrecorded, test builds',
  '初次绽放': 'First Bloom', '完成第一次击杀': 'Score your first kill',
  '花海屠夫': 'Sea-of-Flowers Butcher', '累计击杀 500': '500 total kills',
  '虚空园丁': 'Void Gardener', '累计击杀 5000': '5000 total kills',
  '摘下巨眼': 'Eye Plucked', '击败任意 BOSS': 'Defeat any BOSS',
  '四境巡礼': 'Four Realms Tour', '击败四种生态 BOSS': 'Defeat all four biome BOSSes',
  '通关标准模式': 'Clear Standard mode',
  '异花嫁接': 'Cross-Graft', '达成一次技能融合': 'Achieve one fusion',
  '万花筒': 'Kaleidoscope', '累计达成 6 种融合': '6 fusion kinds total',
  '完全体': 'Perfect Form', '进化到第五阶段': 'Evolve to stage five',
  '贴身而过': 'Threading the Needle', '累计擦弹 100 次': 'Graze 100 bullets total',
  '毫发无伤': 'Untouchable', '完美冲刺 20 次': '20 perfect dashes',
  '连锁反应': 'Chain Reaction', '单局最高连杀达到 50': '50 combo in one run',
  '深渊访客': 'Abyss Visitor', '无尽模式到达 15 波': 'Reach Endless wave 15',
  '老园丁': 'Old Gardener', '完成 20 局': 'Finish 20 runs',
  '漂移水母': 'Drifter Jelly', '收缩喷射推进，触须拖在身后。贴近时它会聚能。': 'Pulse-jets forward, tentacles trailing. Charges up close.',
  '红晶突刺者': 'Red Crystal Darter', '蓄力收拢装甲，然后直线突进。看它脚下的方向线躲。': 'Folds armor, then lunges straight. Dodge the line.',
  '毒囊兽': 'Venom Beast', '囊体膨胀后喷吐毒弹，喷完有后坐硬直。': 'Inflates, spits venom, recoils open.',
  '月蛾': 'Moon Moth', '双翼拍打走曲线，别预判直线。': 'Flaps in curves; do not lead it straight.',
  '熔岩甲虫': 'Magma Beetle', '甲壳厚、走得慢，贴身伤害高。绕着打。': 'Thick shell, slow, brutal up close. Circle it.',
  '扎根者': 'Rooter', '钉在原地放根须封路，优先清掉。': 'Rooted in place, tendrils block paths. Kill first.',
  '棱镜体': 'Prism', '折射你的子弹，换角度或用激光打。': 'Refracts your bullets; flank or use beam.',
  '吸血体': 'Siphon', '贴上就吸血，冲刺拉开。': 'Drains on contact; dash away.',
  '分裂体': 'Splitter', '死后裂成两只小的，别在人群里打爆它。': 'Splits into two on death; not in a crowd.',
  '护盾体': 'Shieldbearer', '给周围同伴套盾，先杀它。': 'Shields its pack; kill it first.',
  '治疗体': 'Healer', '躲在后排回血，绕过去点掉。': 'Heals from the back; dive it.',
  '狙击体': 'Sniper', '远距离蓄力一发，红线亮起就横移。': 'Long charge shot; strafe when the line lights.',
  // bosses / elites / enemies
  '虚空之眼': 'Void Eye', '深渊母体': 'Abyss Mother', '熔核巨兽': 'Magma Beast', '终焉之花': 'Final Bloom',
  '迅捷': 'Swift ', '重甲': 'Armored ', '吸血': 'Vampiric ', '自爆': 'Explosive ', '护盾': 'Shielded ', '巨化': 'Giant ',
  '虚空敌人': 'Void enemy', '虚空 BOSS': 'Void BOSS', '精英': 'Elite ',
  // passives / weapons detail
  '跑得更快，拉开包围圈': 'Run faster, break the surround',
  '光晶隔老远就飞过来': 'Shards fly to you from afar',
  '更抗打，还回一口血': 'Tankier, and heal a chunk',
  '伤口自己慢慢长好': 'Wounds slowly close themselves',
  '所有武器打得更疼': 'Every weapon hits harder',
  '更容易打出暴击': 'Crit more often',
  '血条变长并立刻回血': 'Longer HP bar, heal now',
  '伤害': 'DMG', '射速': 'rate', '弹数': 'shots', '导弹': 'missiles', '枚': '', '刀刃': 'blades', '把': '',
  '连锁': 'chain', '个目标': ' targets', '移速加成': 'Speed bonus', '拾取范围': 'Pickup range',
  '护甲': 'Armor', '生命上限': 'Max HP', '回复': 'Regen', '伤害加成': 'Damage bonus', '暴击率': 'Crit chance',
  // hud / world / floaters / sources
  '过热': 'OVERHEAT', '热量': 'HEAT', '共鸣': 'Resonance', '连杀': ' combo',
  '挑战锁定 · ': 'Challenge lock · ', '练习模式 · 死亡不计纪录': 'Practice · deaths unrecorded',
  '生态共鸣!': 'Ecosystem Resonance!', '超新星过载': 'Supernova Overload', '过载绽放': 'Overload Bloom',
  '清除剩余敌人以进入下一波': 'Clear the rest to advance',
  '挑战锁定：': 'Challenge lock: ', '练习模式': 'Practice', '无尽模式 ∞': 'Endless ∞',
  '擦弹': 'Graze', '完美冲刺!': 'Perfect dash!', '敌方弹幕': 'Enemy barrage',
  '扎根者 根须缠绕': 'Rooter tendrils', '熔岩池灼烧': 'Lava pool', '赤红裂隙喷发': 'Crimson eruption',
  '引力奇点坍缩': 'Singularity collapse', '自爆精英 爆炸': 'Explosive elite blast',
  '自爆 -18!': 'Blast -18!', '爆炸!': 'Boom!', '自爆精英 破片': 'Explosive elite shards',
  '弹幕': ' barrage', '毒囊兽 毒弹': 'Venom bolt', '扎根者 荆棘弹': 'Rooter thorn',
  '棱镜体 折射弹': 'Prism refract', '吸血体 吸取': 'Siphon drain', '狙击体 狙击弹': 'Sniper shot',
  '触须横扫': ' tentacle sweep', '触须环': ' tentacle ring',
  '棱镜体 折射回弹': 'Prism rebound', '折射!': 'Refracted!',
  '散热爆发!': 'Heat burst!', '电荷引爆!': 'Charge detonation!', '晶体齐射!': 'Crystal volley!',
  '花园爆裂': ' garden burst', '进化 · ': 'Evolved · ', '格挡反射!': 'Parry reflect!',
  '死因：': 'Cause: ', '构筑总结：': 'Build: ', '虚空侵蚀': 'Void erosion', '无': 'None', '武器': 'Weapon', '通用': 'General',
  // screens
  '总局数': 'Runs', '通关次数': 'Wins', '累计击杀': 'Total kills', '击败 BOSS': 'BOSS kills',
  '最高分数': 'Best score', '最高波次': 'Best wave', '无尽最高波次': 'Best Endless wave',
  '单局最高连杀': 'Best combo', '最高进化': 'Best evolution', '技能融合': 'Fusions', '次': '', '种': ' kinds',
  '累计擦弹': 'Total grazes', '完美冲刺': 'Perfect dashes',
  '生存时间': 'Survived', '到达波次': 'Wave reached', '击杀数': 'Kills',
  '得分 / 纪录': 'Score / Best', '造成 / 承受伤害': 'Damage dealt / taken',
  '挑战模式 · 锁定流派：': 'Challenge · locked school: ',
  '练习模式 · 不计入生涯纪录': 'Practice · unrecorded',
  '↻  再来练习': '↻  Practice again',
  'WASD/左摇杆移动，鼠标/右摇杆瞄准射击，Shift/Space 冲刺无敌。': 'WASD/left stick move, mouse/right stick aim & fire, Shift/Space dash (i-frames).',
  '擦弹/完美冲刺/击杀积攒【绽放】，满能量按 Q 释放过载清弹并获增益。': 'Graze/perfect dash/kills charge BLOOM; at full, Q clears bullets and buffs you.',
  '连续击杀不同敌人触发【生态共鸣】回血吸取经验；升级构筑8流派与12融合。': 'Killing varied species triggers Resonance: heal + shard vacuum. Build 8 schools, 12 fusions.',
  '4种模式：标准10波四境BOSS · 无尽 · 挑战锁流派 · 练习自选波次。': '4 modes: Standard 10 waves · Endless · Challenge lock · Practice.',
  '移动：WASD / 方向键 / 左摇杆 · 瞄准射击：鼠标 / 右摇杆 · 冲刺：Shift / Space（无敌帧）。': 'Move: WASD/arrows/left stick · Aim & fire: mouse/right stick · Dash: Shift/Space (i-frames).',
  '过载绽放：擦弹、完美冲刺与击杀积攒能量，满 100% 按 Q / LB 释放清弹并获得 3 秒强化。': 'Overload Bloom: graze, perfect dash and kills charge it; at 100% press Q/LB to clear bullets + 3s buff.',
  '生态共鸣：不断连击杀多种不同敌人触发共鸣，减速全场、回复生命并强力吸取经验。': 'Resonance: combo-kill varied species to slow the field, heal, and vacuum shards.',
  '8 大流派与 12 种融合：雷霆/引力/晶体/棱镜/生命汲取/孢子/星环/熔核，进化改变外形与战力。': '8 schools, 12 fusions: Thunder/Gravity/Crystal/Prism/Drain/Spore/Ring/Core. Evolution reshapes you.',
  '12 种敌人各有机制：棱镜体正面折射子弹、狙击体红线预警、护盾体连线套盾、吸血体近身吸取。': '12 enemy kinds: Prism refracts, Sniper telegraphs, Shieldbearer links shields, Siphon drains.',
  '标准模式 10 波依次迎战四境 BOSS（W3/W5/W8/W10），另有无尽、挑战与练习模式。': 'Standard: 10 waves, four BOSSes (W3/W5/W8/W10), plus Endless, Challenge, Practice.',
};

const KEYS = Object.keys(DICT).sort((a, b) => b.length - a.length);

// Translate a display string in English mode; Chinese mode is identity.
export function L(s) {
  if (typeof s !== 'string' || !isEn()) return s;
  if (DICT[s]) return DICT[s];
  let out = s;
  for (const k of KEYS) {
    if (out.includes(k)) out = out.split(k).join(DICT[k]);
  }
  return out;
}
