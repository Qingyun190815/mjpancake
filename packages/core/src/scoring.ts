import Majiang from "@kobalab/majiang-core";
import type { Meld, RuleConfig, Tile } from "./types.js";

export interface ScoreContext {
  concealed: Tile[];
  melds: Meld[];
  winningTile: Tile;
  tsumo: boolean;
  winnerSeat: number;
  discarderSeat: number | null;
  dealerSeat: number;
  roundWind: number;
  riichi: boolean;
  doubleRiichi: boolean;
  ippatsu: boolean;
  rinshan: boolean;
  haitei: boolean;
  chankan: boolean;
  firstTurnWin: boolean;
  doraIndicators: Tile[];
  uraIndicators: Tile[];
  honba: number;
  riichiSticks: number;
  rules: RuleConfig;
}

export interface CompleteHandValue {
  yaku: string[];
  han: number;
  fu: number;
  score: number;
  payments: number[];
  yakuman: number;
  hasYaku: boolean;
}

function relativeSeat(dealer: number, seat: number): number {
  return (seat - dealer + 4) % 4;
}

function tileCode(tile: Tile): string {
  return `${tile.suit}${tile.red ? 0 : tile.rank}`;
}

function compactTiles(tiles: Tile[]): string {
  return (["m", "p", "s", "z"] as const).map((suit) => {
    const ranks = tiles.filter((tile) => tile.suit === suit)
      .sort((left, right) => left.rank - right.rank || Number(right.red) - Number(left.red))
      .map((tile) => tile.red ? "0" : String(tile.rank)).join("");
    return ranks ? `${suit}${ranks}` : "";
  }).join("");
}

function direction(from: number, to: number): "+" | "=" | "-" {
  const delta = (to - from + 4) % 4;
  return delta === 1 ? "+" : delta === 2 ? "=" : "-";
}

function meldCode(meld: Meld, owner: number): string {
  const sorted = [...meld.tiles].sort((left, right) => left.rank - right.rank);
  const suit = sorted[0]!.suit;
  const ranks = sorted.map((tile) => tile.red ? "0" : tile.rank).join("");
  if (!meld.open) return `${suit}${ranks}`;
  return `${suit}${ranks}${direction(owner, meld.from)}`;
}

const NAME_MAP: Record<string, string> = {
  "ダブル立直": "双立直", "一発": "一发", "海底摸月": "海底摸月", "河底撈魚": "河底捞鱼",
  "嶺上開花": "岭上开花", "槍槓": "抢杠", "門前清自摸和": "门前清自摸和", "場風 東": "场风 东",
  "場風 南": "场风 南", "場風 西": "场风 西", "場風 北": "场风 北", "自風 東": "自风 东",
  "自風 南": "自风 南", "自風 西": "自风 西", "自風 北": "自风 北", "翻牌 白": "役牌 白",
  "翻牌 發": "役牌 发", "翻牌 中": "役牌 中", "断幺九": "断幺九", "一盃口": "一杯口",
  "三色同順": "三色同顺", "一気通貫": "一气通贯", "混全帯幺九": "混全带幺九", "七対子": "七对子",
  "対々和": "对对和", "三暗刻": "三暗刻", "三槓子": "三杠子", "三色同刻": "三色同刻",
  "混老頭": "混老头", "小三元": "小三元", "純全帯幺九": "纯全带幺九", "混一色": "混一色",
  "二盃口": "二杯口", "清一色": "清一色", "国士無双": "国士无双", "四暗刻": "四暗刻",
  "大三元": "大三元", "小四喜": "小四喜", "大四喜": "大四喜", "字一色": "字一色",
  "緑一色": "绿一色", "清老頭": "清老头", "四槓子": "四杠子", "九蓮宝燈": "九莲宝灯",
  "天和": "天和", "地和": "地和", "ドラ": "宝牌", "赤ドラ": "赤宝牌", "裏ドラ": "里宝牌",
};

function translateYaku(name: string): string {
  return NAME_MAP[name] ?? name;
}

export function scoreCompleteHand(context: ScoreContext): CompleteHandValue | null {
  const winIndex = context.concealed.findIndex((tile) => tile.id === context.winningTile.id);
  const ready = [...context.concealed];
  if (winIndex >= 0) ready.splice(winIndex, 1);
  else {
    const sameType = ready.findIndex((tile) => tile.type === context.winningTile.type);
    if (sameType >= 0) ready.splice(sameType, 1);
  }

  const handString = `${compactTiles(ready)}${context.tsumo ? tileCode(context.winningTile) : ""}${context.melds.map((meld) => `,${meldCode(meld, context.winnerSeat)}`).join("")}`;
  const shoupai = Majiang.Shoupai.fromString(handString);
  const winnerWind = relativeSeat(context.dealerSeat, context.winnerSeat);
  const rongpai = context.tsumo || context.discarderSeat === null
    ? null
    : `${tileCode(context.winningTile)}${direction(context.winnerSeat, context.discarderSeat)}`;
  const rule = Majiang.rule({
    "連風牌は2符": false,
    "クイタンあり": true,
    "流し満貫あり": context.rules.nagashiMangan,
    "一発あり": context.rules.ippatsu,
    "裏ドラあり": context.rules.uraDora,
    "カンドラあり": context.rules.kanDora,
    "役満の複合あり": false,
    "ダブル役満あり": false,
    "数え役満あり": true,
    "切り上げ満貫あり": false,
  });
  const param = Majiang.Util.hule_param({
    rule,
    zhuangfeng: context.roundWind,
    menfeng: winnerWind,
    lizhi: context.doubleRiichi ? 2 : context.riichi ? 1 : 0,
    yifa: context.rules.ippatsu && context.ippatsu,
    lingshang: context.rinshan,
    qianggang: context.chankan,
    haidi: context.haitei ? (context.tsumo ? 1 : 2) : 0,
    tianhu: context.firstTurnWin ? (winnerWind === 0 ? 1 : 2) : 0,
    baopai: context.doraIndicators.map(tileCode),
    fubaopai: context.rules.uraDora && context.riichi ? context.uraIndicators.map(tileCode) : null,
    changbang: context.honba,
    lizhibang: context.riichiSticks,
  });
  const result = Majiang.Util.hule(shoupai, rongpai, param);
  if (!result || !result.hupai?.length || !result.fenpei) return null;

  const payments = [0, 0, 0, 0];
  for (let seat = 0; seat < 4; seat += 1) payments[seat] = result.fenpei[relativeSeat(context.dealerSeat, seat)] ?? 0;
  const yakuman = Math.min(1, result.damanguan ?? 0);
  return {
    yaku: result.hupai.map((item) => `${translateYaku(item.name)}${typeof item.fanshu === "number" && ["宝牌", "赤宝牌", "里宝牌"].includes(translateYaku(item.name)) ? ` ${item.fanshu}` : ""}`),
    han: yakuman ? 13 : result.fanshu ?? 0,
    fu: result.fu ?? 0,
    score: result.defen,
    payments,
    yakuman,
    hasYaku: result.hupai.some((item) => !["ドラ", "赤ドラ", "裏ドラ"].includes(item.name)),
  };
}
