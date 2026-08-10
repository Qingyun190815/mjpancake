import type { Character, CharacterId, CustomCharacterConfig } from "./types.js";

export const CHARACTER_IDS = [
  "teru", "sumire", "takami", "seiko", "awai",
  "kuro", "yuu", "ako", "toki", "sera",
  "hatsumi", "kasumi", "toyone", "saki", "yuuki", "mako", "nodoka", "hisa",
  "kazue", "suzu", "kyouko", "sawaya", "huiyu",
  "kyouka", "shino", "yue", "uta", "rio", "yui",
] as const satisfies readonly CharacterId[];

export const PLAYABLE_CHARACTER_IDS = [...CHARACTER_IDS, "custom"] as const;

export const DEFAULT_CUSTOM_CHARACTER: CustomCharacterConfig = {
  id: "custom",
  name: "自定义角色",
  school: "人物编辑器",
  ability: "牌山标记",
  description: "使用人物编辑器配置有效牌、宝牌、对子与巡目倾向。",
  color: "#b58a62",
  weights: { effective: 1.8, dora: 1.3, red: 1.2, honor: 1, pair: 1.2, triplet: 1.1, early: 1.1, late: 1.4 },
};

const characters: Character[] = [
  { id: "teru", name: "宫永照", school: "白糸台高中", ability: "连续和了", description: "连庄时牌势和火力持续上升。", color: "#8f6fb0" },
  { id: "sumire", name: "弘世堇", school: "白糸台高中", ability: "神箭手", description: "锁定目标后诱导其摸入危险牌。", color: "#6f78b8" },
  { id: "takami", name: "涩谷尧深", school: "白糸台高中", ability: "收获之时", description: "最终局收回此前各局播下的首张弃牌。", color: "#8a6d55" },
  { id: "seiko", name: "亦野诚子", school: "白糸台高中", ability: "钓鱼", description: "更容易获得碰牌机会，三副露后进张强化。", color: "#477d8c" },
  { id: "awai", name: "大星淡", school: "白糸台高中", ability: "序盘支配", description: "压制他家配牌，并以双立直和杠里宝牌进攻。", color: "#6ca7ca" },
  { id: "kuro", name: "松实玄", school: "阿知贺女子", ability: "龙王", description: "收集宝牌并封锁他家；舍弃宝牌后支配反转。", color: "#d97854" },
  { id: "yuu", name: "松实宥", school: "阿知贺女子", ability: "暖牌收集", description: "偏爱万子与红中等暖色牌，越温暖越容易靠近。", color: "#b85c6f" },
  { id: "ako", name: "新子憧", school: "阿知贺女子", ability: "速攻锻造", description: "食三色与食一通的鸣牌和进张更加顺畅。", color: "#c36a86" },
  { id: "toki", name: "园城寺怜", school: "千里山女子", ability: "未来视", description: "在行动分歧点预见固定牌山上的未来分支。", color: "#7c8dc3" },
  { id: "sera", name: "江口夕", school: "千里山女子", ability: "不明觉厉", description: "稳定获得较强的配牌和进张。", color: "#8771bd" },
  { id: "hatsumi", name: "薄墨初美", school: "永水女子", ability: "鬼门", description: "北家时以鬼门牌引导手牌向里鬼门发展。", color: "#805a96" },
  { id: "kasumi", name: "石户霞", school: "永水女子", ability: "形代", description: "降神后支配一种数牌，并令他家绝一门。", color: "#b7687f" },
  { id: "toyone", name: "姊带丰音", school: "宫守女子", ability: "友引·先负", description: "裸单骑自摸；追立直时压制先制者。", color: "#668db0" },
  { id: "saki", name: "宫永咲", school: "清澄高中", ability: "岭上开花", description: "容易集齐刻子与杠材，开杠后岭上进张显著强化。", color: "#a65d62", portraitUrl: "/assets/characters/kiyosumi/saki.jpg", avatarUrl: "/assets/characters/kiyosumi/saki.jpg" },
  { id: "yuuki", name: "片冈优希", school: "清澄高中", ability: "东风之神", description: "东场的配牌与进张更有气势，速攻倾向明显。", color: "#e59b3a", portraitUrl: "/assets/characters/kiyosumi/yuuki.png", avatarUrl: "/assets/characters/kiyosumi/yuuki.png" },
  { id: "mako", name: "染谷真子", school: "清澄高中", ability: "牌谱记忆", description: "凭借牌谱记忆稳定判断进张，越到中盘越不容易迷失。", color: "#62836f", portraitUrl: "/assets/characters/kiyosumi/mako.png", avatarUrl: "/assets/characters/kiyosumi/mako.png" },
  { id: "nodoka", name: "原村和", school: "清澄高中", ability: "这太不科学了", description: "倾向保留对子、发展七对子并抵抗运势干涉。", color: "#d77ea9", portraitUrl: "/assets/characters/kiyosumi/nodoka.jpg", avatarUrl: "/assets/characters/kiyosumi/nodoka.jpg" },
  { id: "hisa", name: "竹井久", school: "清澄高中", ability: "恶待", description: "擅长选择出人意料的听牌，边张与嵌张进张更有气势。", color: "#b86d5e", portraitUrl: "/assets/characters/kiyosumi/hisa.jpg", avatarUrl: "/assets/characters/kiyosumi/hisa.jpg" },
  { id: "kazue", name: "南浦数绘", school: "平泷高中", ability: "南风", description: "进入南场后牌运显著提升。", color: "#4e9a82" },
  { id: "suzu", name: "上重漫", school: "姬松高中", ability: "爆发", description: "随机爆发后强烈吸引六至九的数牌。", color: "#bd6a49" },
  { id: "kyouko", name: "末原恭子", school: "姬松高中", ability: "超速攻", description: "适合速攻时更容易在早巡鸣牌。", color: "#95636e" },
  { id: "sawaya", name: "狮子原爽", school: "有珠山高中", ability: "五色云·神威", description: "储存并消耗五色云和多种神威干涉牌局。", color: "#548a94" },
  { id: "huiyu", name: "郝慧宇", school: "临海女子", ability: "麻将", description: "以国标思路组织牌形，不足八番时不会错和。", color: "#9b584c" },
  { id: "kyouka", name: "稻村杏果", school: "新道寺女子", ability: "直向手", description: "容易摸到对子和暗刻。", color: "#6a8464" },
  { id: "shino", name: "白筑慕", school: "朝酌女子", ability: "南三奇迹", description: "终前局与最终局更容易形成逆转牌势。", color: "#526d91" },
  { id: "yue", name: "本藤悠慧", school: "瑞原高中", ability: "门混循环", description: "擅长以客风起手发展门前混一色。", color: "#8a6b54" },
  { id: "uta", name: "三寻木咏", school: "职业雀士", ability: "不知道", description: "无法预测的牌势偶尔带来惊喜。", color: "#a05c55" },
  { id: "rio", name: "多久和李绪", school: "职业雀士", ability: "早起", description: "序盘的配牌与进张更活跃。", color: "#b4824e" },
  { id: "yui", name: "揖野结衣", school: "奈良代表", ability: "对子潮", description: "偶尔会连续迎来对子。", color: "#7279a2" },
  DEFAULT_CUSTOM_CHARACTER,
];

export const CHARACTERS = Object.fromEntries(characters.map((character) => [character.id, character])) as Record<CharacterId, Character>;
export const CHARACTER_LIST = characters;
