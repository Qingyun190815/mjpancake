import { shanten, waitsFor } from "./hand.js";
import { SeededRandom } from "./random.js";
import { scoreCompleteHand, type CompleteHandValue } from "./scoring.js";
import { compareTiles, countsOf, doraType, makeDeck, tileLabel, tileType } from "./tiles.js";
import { DEFAULT_RULES } from "./rules.js";
import type { Meld, Suit, Tile } from "./types.js";

export interface DiscardAnalysis {
  tile: Tile;
  shanten: number;
  effectiveTypes: number[];
  remaining: number;
}

export interface HandAnalysis {
  tiles: Tile[];
  shanten: number;
  waits: number[];
  effectiveTypes: number[];
  decompositions: string[][];
  discards: DiscardAnalysis[];
}

export interface GeneratedHand {
  tiles: Tile[];
  winningTile: Tile;
  doraIndicators: Tile[];
  value: CompleteHandValue;
  tsumo: boolean;
  selfWind: number;
  roundWind: number;
}

export interface PracticeDeal {
  seed: number;
  hand: Tile[];
  draws: Tile[];
  doraIndicator: Tile;
}

export interface ChineseHandValue {
  fan: number;
  fans: Array<{ name: string; value: number }>;
  legal: boolean;
}

export interface ChineseScoreContext {
  tsumo?: boolean | undefined;
  selfWind?: 1 | 2 | 3 | 4 | undefined;
  roundWind?: 1 | 2 | 3 | 4 | undefined;
  winningTile?: string | undefined;
  duringKan?: boolean | undefined;
  emptyWall?: boolean | undefined;
  lastCopy?: boolean | undefined;
}

function makeTile(suit: Suit, rank: number, red: boolean, index: number): Tile {
  return { id: `tool-${suit}${red ? 0 : rank}-${index}`, type: tileType(suit, rank), suit, rank, red };
}

export function parseTileNotation(input: string): Tile[] {
  const compact = input.replaceAll(/\s|,/g, "").toLowerCase();
  const groups = [...compact.matchAll(/([0-9]+)([mpsz])/g)];
  if (groups.map((match) => match[0]).join("") !== compact) throw new Error("牌谱格式无效，请使用 123m456p789s12344z");
  const tiles: Tile[] = [];
  for (const match of groups) {
    const suit = match[2] as Suit;
    for (const digit of match[1]!) {
      const value = Number(digit);
      const red = value === 0;
      const rank = red ? 5 : value;
      const max = suit === "z" ? 7 : 9;
      if (rank < 1 || rank > max || (suit === "z" && red)) throw new Error(`非法麻将牌：${digit}${suit}`);
      tiles.push(makeTile(suit, rank, red, tiles.length));
    }
  }
  if (tiles.length === 0) throw new Error("未输入有效手牌");
  if (tiles.length > 14) throw new Error("手牌不能超过 14 张");
  const counts = countsOf(tiles);
  if (counts.some((count) => count > 4)) throw new Error("同一种牌不能超过 4 张");
  return tiles.sort(compareTiles);
}

export function formatTileNotation(tiles: Tile[]): string {
  return (["m", "p", "s", "z"] as Suit[]).map((suit) => {
    const digits = tiles.filter((tile) => tile.suit === suit).sort(compareTiles)
      .map((tile) => tile.red ? "0" : String(tile.rank)).join("");
    return digits ? `${digits}${suit}` : "";
  }).join("");
}

function probeTile(type: number, index: number): Tile {
  const suit: Suit = type >= 27 ? "z" : type < 9 ? "m" : type < 18 ? "p" : "s";
  const rank = type >= 27 ? type - 26 : (type % 9) + 1;
  return makeTile(suit, rank, false, 10_000 + index);
}

function effectiveFor(tiles: Tile[]): number[] {
  const current = shanten(tiles);
  const counts = countsOf(tiles);
  const result: number[] = [];
  for (let type = 0; type < 34; type += 1) {
    if (counts[type]! >= 4) continue;
    if (shanten([...tiles, probeTile(type, type)]) < current) result.push(type);
  }
  return result;
}

function remainingCount(types: number[], visible: Tile[]): number {
  const counts = countsOf(visible);
  return types.reduce((sum, type) => sum + Math.max(0, 4 - counts[type]!), 0);
}

function groupLabel(types: number[]): string {
  return types.map((type) => tileLabel(probeTile(type, type))).join("");
}

export function decomposeWinningHand(tiles: Tile[]): string[][] {
  if (tiles.length !== 14) return [];
  const counts = countsOf(tiles);
  const forms = new Set<string>();
  if (counts.filter((count) => count === 2).length === 7) {
    forms.add(counts.flatMap((count, type) => count === 2 ? [`${groupLabel([type, type])}（对子）`] : []).join(" | "));
  }
  const orphans = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
  if (orphans.every((type) => counts[type]! >= 1) && orphans.some((type) => counts[type]! >= 2)) {
    forms.add("国士无双");
  }
  const search = (work: number[], groups: string[]): void => {
    const first = work.findIndex((count) => count > 0);
    if (first < 0) {
      forms.add(groups.join(" | "));
      return;
    }
    if (work[first]! >= 3) {
      work[first] -= 3;
      search(work, [...groups, groupLabel([first, first, first])]);
      work[first] += 3;
    }
    if (first < 27 && first % 9 <= 6 && work[first + 1]! > 0 && work[first + 2]! > 0) {
      work[first] -= 1; work[first + 1] -= 1; work[first + 2] -= 1;
      search(work, [...groups, groupLabel([first, first + 1, first + 2])]);
      work[first] += 1; work[first + 1] += 1; work[first + 2] += 1;
    }
  };
  for (let pair = 0; pair < 34; pair += 1) {
    if (counts[pair]! < 2) continue;
    const work = [...counts];
    work[pair] -= 2;
    search(work, [`${groupLabel([pair, pair])}（雀头）`]);
  }
  return [...forms].map((form) => form.split(" | "));
}

function standardTypeForms(counts: number[]): Array<{ pair: number; groups: number[][] }> {
  const results: Array<{ pair: number; groups: number[][] }> = [];
  const search = (work: number[], groups: number[][], pair: number): void => {
    const first = work.findIndex((count) => count > 0);
    if (first < 0) { results.push({ pair, groups }); return; }
    if (work[first]! >= 3) {
      work[first] -= 3; search(work, [...groups, [first, first, first]], pair); work[first] += 3;
    }
    if (first < 27 && first % 9 <= 6 && work[first + 1]! > 0 && work[first + 2]! > 0) {
      work[first] -= 1; work[first + 1] -= 1; work[first + 2] -= 1;
      search(work, [...groups, [first, first + 1, first + 2]], pair);
      work[first] += 1; work[first + 1] += 1; work[first + 2] += 1;
    }
  };
  for (let pair = 0; pair < 34; pair += 1) {
    if (counts[pair]! < 2) continue;
    const work = [...counts]; work[pair] -= 2; search(work, [], pair);
  }
  return results;
}

export function scoreChineseHand(input: string, tsumoOrContext: boolean | ChineseScoreContext = true): ChineseHandValue {
  const tiles = parseTileNotation(input);
  if (tiles.length !== 14 || shanten(tiles) !== -1) throw new Error("国标计分需要输入 14 张完整和牌");
  const context: {
    tsumo: boolean;
    selfWind: 1 | 2 | 3 | 4;
    roundWind: 1 | 2 | 3 | 4;
    winningTile: string | undefined;
    duringKan: boolean;
    emptyWall: boolean;
    lastCopy: boolean;
  } = {
    tsumo: typeof tsumoOrContext === "boolean" ? tsumoOrContext : tsumoOrContext.tsumo ?? true,
    selfWind: typeof tsumoOrContext === "boolean" ? 1 : tsumoOrContext.selfWind ?? 1,
    roundWind: typeof tsumoOrContext === "boolean" ? 1 : tsumoOrContext.roundWind ?? 1,
    winningTile: typeof tsumoOrContext === "boolean" ? undefined : tsumoOrContext.winningTile,
    duringKan: typeof tsumoOrContext === "boolean" ? false : tsumoOrContext.duringKan ?? false,
    emptyWall: typeof tsumoOrContext === "boolean" ? false : tsumoOrContext.emptyWall ?? false,
    lastCopy: typeof tsumoOrContext === "boolean" ? false : tsumoOrContext.lastCopy ?? false,
  };
  const tsumo = context.tsumo;
  const counts = countsOf(tiles);
  const allTypes = tiles.map((tile) => tile.type);
  const numbered = allTypes.filter((type) => type < 27);
  const suits = new Set(numbered.map((type) => Math.floor(type / 9)));
  const honors = allTypes.filter((type) => type >= 27);
  const rank = (type: number) => (type % 9) + 1;
  const isTerminal = (type: number) => type < 27 && (rank(type) === 1 || rank(type) === 9);
  const isYao = (type: number) => type >= 27 || isTerminal(type);
  const allNumericalIn = (minimum: number, maximum: number) => honors.length === 0 && numbered.every((type) => rank(type) >= minimum && rank(type) <= maximum);
  const winningType = context.winningTile ? parseTileNotation(context.winningTile)[0]?.type : undefined;
  const waitTiles = winningType === undefined ? [] : waitsFor(tiles.filter((tile, index) => tile.type !== winningType || index !== tiles.findIndex((candidate) => candidate.type === winningType)));
  const uniqueWait = winningType !== undefined && waitTiles.length === 1;
  const addPick = (fans: Array<{ name: string; value: number }>) => {
    if (context.duringKan) fans.push({ name: tsumo ? "杠上开花" : "抢杠和", value: 8 });
    if (context.emptyWall) fans.push({ name: tsumo ? "妙手回春" : "海底捞月", value: 8 });
    if (context.lastCopy) fans.push({ name: "和绝张", value: 4 });
  };
  const finalize = (fans: Array<{ name: string; value: number }>): ChineseHandValue => {
    if (fans.length === 0) fans.push({ name: "无番和", value: 8 });
    const fan = fans.reduce((sum, item) => sum + item.value, 0);
    return { fan, fans, legal: fan >= 8 };
  };

  const orphans = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
  if (orphans.every((type) => counts[type]! >= 1) && orphans.some((type) => counts[type]! >= 2)) {
    const fans = [{ name: "十三幺", value: 88 }];
    addPick(fans);
    if (tsumo) fans.push({ name: "自摸", value: 1 });
    return finalize(fans);
  }
  if (counts.filter((count) => count === 2).length === 7) {
    const pairTypes = counts.flatMap((count, type) => count === 2 ? [type] : []);
    const fans: Array<{ name: string; value: number }> = [];
    const pureDoubleDragon = pairTypes.length === 7 && pairTypes.every((type) => type < 27 && Math.floor(type / 9) === Math.floor(pairTypes[0]! / 9))
      && pairTypes.map(rank).join() === "1,2,3,5,7,8,9";
    if (pureDoubleDragon) {
      fans.push({ name: "一色双龙会", value: 64 });
      fans.push({ name: tsumo ? "不求人" : "门前清", value: tsumo ? 4 : 2 });
      addPick(fans);
      return finalize(fans);
    }
    const consecutive = pairTypes.length === 7 && pairTypes.every((type, index) => index === 0 || type === pairTypes[0]! + index) && pairTypes[0]! < 27 && pairTypes[6]! < Math.floor(pairTypes[0]! / 9) * 9 + 9;
    if (consecutive) fans.push({ name: "连七对", value: 88 });
    else fans.push({ name: "七对", value: 24 });
    if (!consecutive && suits.size === 1 && honors.length === 0) fans.push({ name: "清一色", value: 24 });
    if (allNumericalIn(7, 9)) fans.push({ name: "全大", value: 24 });
    else if (allNumericalIn(4, 6)) fans.push({ name: "全中", value: 24 });
    else if (allNumericalIn(1, 3)) fans.push({ name: "全小", value: 24 });
    else if (allNumericalIn(6, 9)) fans.push({ name: "大于五", value: 12 });
    else if (allNumericalIn(1, 4)) fans.push({ name: "小于五", value: 12 });
    const tumbler = new Set([9, 10, 11, 12, 13, 16, 17, 19, 21, 22, 23, 25, 26, 31]);
    if (allTypes.every((type) => tumbler.has(type))) fans.push({ name: "推不倒", value: 8 });
    const categories = new Set(allTypes.map((type) => type < 27 ? Math.floor(type / 9) : type <= 30 ? 3 : 4));
    if (categories.size === 5) fans.push({ name: "五门齐", value: 6 });
    if (honors.length > 0 && suits.size === 1) fans.push({ name: "混一色", value: 6 });
    if (!fans.some((fan) => ["全中", "全大", "全小"].includes(fan.name)) && allTypes.every((type) => !isYao(type))) fans.push({ name: "断幺", value: 2 });
    for (const count of counts) if (count === 4) fans.push({ name: "四归一", value: 2 });
    if (!fans.some((fan) => ["连七对", "清一色", "全大", "全中", "全小", "大于五", "小于五", "断幺"].includes(fan.name)) && honors.length === 0) fans.push({ name: "无字", value: 1 });
    if (!fans.some((fan) => fan.name === "推不倒") && suits.size === 2) fans.push({ name: "缺一门", value: 1 });
    addPick(fans);
    if (tsumo) fans.push({ name: "自摸", value: 1 });
    return finalize(fans);
  }

  let best: ChineseHandValue | null = null;
  for (const form of standardTypeForms(counts)) {
    const fans: Array<{ name: string; value: number }> = [];
    const has = (...names: string[]) => fans.some((fan) => names.includes(fan.name));
    const add = (condition: boolean, name: string, value: number) => { if (condition) fans.push({ name, value }); };
    const triplets = form.groups.filter((group) => group[0] === group[1]).map((group) => group[0]!);
    const sequences = form.groups.filter((group) => group[0] !== group[1]).map((group) => group[0]!).sort((left, right) => left - right);
    const windTriplets = triplets.filter((type) => type >= 27 && type <= 30);
    const dragonTriplets = triplets.filter((type) => type >= 31);
    const concealedTriplets = triplets.length - Number(!tsumo && winningType !== undefined && triplets.includes(winningType));
    const choose3 = (types: number[], predicate: (left: number, middle: number, right: number) => boolean) => {
      for (let a = 0; a < types.length - 2; a += 1) for (let b = a + 1; b < types.length - 1; b += 1) for (let c = b + 1; c < types.length; c += 1) {
        if (predicate(types[a]!, types[b]!, types[c]!)) return true;
      }
      return false;
    };
    const allGreenTypes = new Set([19, 20, 21, 23, 25, 32]);
    add(allTypes.every((type) => allGreenTypes.has(type)), "绿一色", 88);
    add(windTriplets.length === 4, "大四喜", 88);
    if (!has("大四喜")) add(windTriplets.length === 3 && form.pair >= 27 && form.pair <= 30, "小四喜", 64);
    add(dragonTriplets.length === 3, "大三元", 88);
    if (!has("大三元")) add(dragonTriplets.length === 2 && form.pair >= 31, "小三元", 64);
    const nineGates = honors.length === 0 && suits.size === 1 && [3, 1, 1, 1, 1, 1, 1, 1, 3].every((minimum, index) => counts[Math.floor(numbered[0]! / 9) * 9 + index]! >= minimum);
    add(nineGates, "九莲宝灯", 88);
    add(honors.length === 14, "字一色", 64);
    add(honors.length === 0 && allTypes.every(isTerminal), "清幺九", 64);
    add(concealedTriplets === 4, "四暗刻", 64);
    const pureDoubleDragon = sequences.length === 4 && form.pair < 27 && rank(form.pair) === 5
      && sequences.every((head) => Math.floor(head / 9) === Math.floor(form.pair / 9))
      && sequences.filter((head) => rank(head) === 1).length === 2 && sequences.filter((head) => rank(head) === 7).length === 2;
    add(pureDoubleDragon, "一色双龙会", 64);

    add(sequences.length === 4 && sequences.every((head) => head === sequences[0]), "一色四同顺", 48);
    const sortedPungs = [...triplets].sort((left, right) => left - right);
    add(sortedPungs.length === 4 && sortedPungs.every((type) => type < 27 && Math.floor(type / 9) === Math.floor(sortedPungs[0]! / 9))
      && sortedPungs.every((type, index) => index === 0 || rank(type) === rank(sortedPungs[0]!) + index), "一色四节高", 48);
    const pureFourStep = sequences.length === 4 && sequences.every((head) => Math.floor(head / 9) === Math.floor(sequences[0]! / 9))
      && ([1, 2].some((step) => sequences.every((head, index) => index === 0 || rank(head) === rank(sequences[0]!) + step * index)));
    add(pureFourStep, "一色四步高", 32);
    add(!has("清幺九", "字一色") && honors.length > 0 && numbered.length > 0 && allTypes.every(isYao), "混幺九", 32);

    add(triplets.length === 4 && allTypes.every((type) => type < 27 && rank(type) % 2 === 0), "全双刻", 24);
    add(!has("九莲宝灯", "一色双龙会") && honors.length === 0 && suits.size === 1, "清一色", 24);
    add(!has("一色四同顺") && sequences.some((head) => sequences.filter((candidate) => candidate === head).length >= 3), "一色三同顺", 24);
    add(!has("一色四节高") && choose3(sortedPungs, (a, b, c) => a < 27 && Math.floor(a / 9) === Math.floor(c / 9) && rank(b) === rank(a) + 1 && rank(c) === rank(b) + 1), "一色三节高", 24);
    add(allNumericalIn(7, 9), "全大", 24);
    add(allNumericalIn(4, 6), "全中", 24);
    add(allNumericalIn(1, 3), "全小", 24);

    const pureStraight = choose3(sequences, (a, b, c) => Math.floor(a / 9) === Math.floor(c / 9) && rank(a) === 1 && rank(b) === 4 && rank(c) === 7);
    add(pureStraight, "清龙", 16);
    const threeSuitDoubleDragon = sequences.length === 4 && form.pair < 27 && rank(form.pair) === 5
      && new Set(sequences.map((head) => Math.floor(head / 9))).size === 2
      && [...new Set(sequences.map((head) => Math.floor(head / 9)))].every((suit) => sequences.some((head) => Math.floor(head / 9) === suit && rank(head) === 1) && sequences.some((head) => Math.floor(head / 9) === suit && rank(head) === 7))
      && !sequences.some((head) => Math.floor(head / 9) === Math.floor(form.pair / 9));
    add(threeSuitDoubleDragon, "三色双龙会", 16);
    add(!has("一色四步高") && choose3(sequences, (a, b, c) => Math.floor(a / 9) === Math.floor(c / 9)
      && ((rank(b) === rank(a) + 1 && rank(c) === rank(b) + 1) || (rank(b) === rank(a) + 2 && rank(c) === rank(b) + 2))), "一色三步高", 16);
    add(rank(form.pair) === 5 && sequences.every((head) => [3, 4, 5].includes(rank(head))) && triplets.every((type) => rank(type) === 5), "全带五", 16);
    add(choose3(triplets, (a, b, c) => a < 27 && b < 27 && c < 27 && new Set([Math.floor(a / 9), Math.floor(b / 9), Math.floor(c / 9)]).size === 3 && rank(a) === rank(b) && rank(b) === rank(c)), "三同刻", 16);
    add(!has("四暗刻") && concealedTriplets === 3, "三暗刻", 16);

    add(!has("全大") && allNumericalIn(6, 9), "大于五", 12);
    add(!has("全小") && allNumericalIn(1, 4), "小于五", 12);
    add(!has("小四喜") && windTriplets.length === 3, "三风刻", 12);

    const mixedStraight = choose3([...sequences].sort((a, b) => rank(a) - rank(b)), (a, b, c) => new Set([Math.floor(a / 9), Math.floor(b / 9), Math.floor(c / 9)]).size === 3 && rank(a) === 1 && rank(b) === 4 && rank(c) === 7);
    add(mixedStraight, "花龙", 8);
    const tumbler = new Set([9, 10, 11, 12, 13, 16, 17, 19, 21, 22, 23, 25, 26, 31]);
    add(allTypes.every((type) => tumbler.has(type)), "推不倒", 8);
    add(choose3(sequences, (a, b, c) => new Set([Math.floor(a / 9), Math.floor(b / 9), Math.floor(c / 9)]).size === 3 && rank(a) === rank(b) && rank(b) === rank(c)), "三色三同顺", 8);
    add(choose3([...triplets].sort((a, b) => rank(a) - rank(b)), (a, b, c) => a < 27 && b < 27 && c < 27 && new Set([Math.floor(a / 9), Math.floor(b / 9), Math.floor(c / 9)]).size === 3 && rank(b) === rank(a) + 1 && rank(c) === rank(b) + 1), "三色三节高", 8);
    addPick(fans);

    add(!has("大四喜", "清幺九", "字一色", "四暗刻", "一色四节高", "混幺九", "全双刻") && triplets.length === 4, "碰碰和", 6);
    add(!has("绿一色") && honors.length > 0 && suits.size === 1, "混一色", 6);
    add(choose3([...sequences].sort((a, b) => rank(a) - rank(b)), (a, b, c) => new Set([Math.floor(a / 9), Math.floor(b / 9), Math.floor(c / 9)]).size === 3 && rank(b) === rank(a) + 1 && rank(c) === rank(b) + 1), "三色三步高", 6);
    const categories = new Set(allTypes.map((type) => type < 27 ? Math.floor(type / 9) : type <= 30 ? 3 : 4));
    add(categories.size === 5, "五门齐", 6);
    add(!has("小三元") && dragonTriplets.length === 2, "双箭刻", 6);

    add(!has("清幺九", "字一色", "混幺九") && isYao(form.pair)
      && sequences.every((head) => [1, 7].includes(rank(head))) && triplets.every(isYao), "全带幺", 4);
    add(tsumo && !has("九莲宝灯", "四暗刻"), "不求人", 4);

    if (!has("大三元", "小三元", "双箭刻")) for (const type of dragonTriplets) add(type >= 31, "箭刻", 2);
    if (!has("大四喜")) {
      add(windTriplets.includes(26 + context.roundWind), "圈风刻", 2);
      add(windTriplets.includes(26 + context.selfWind), "门风刻", 2);
    }
    add(!tsumo && !has("九莲宝灯", "四暗刻"), "门前清", 2);
    add(!has("一色双龙会", "三色双龙会") && sequences.length === 4 && form.pair < 27, "平和", 2);
    for (const count of counts) if (count === 4) fans.push({ name: "四归一", value: 2 });
    if (!has("清幺九", "三同刻")) {
      for (let a = 0; a < triplets.length - 1; a += 1) for (let b = a + 1; b < triplets.length; b += 1) {
        if (triplets[a]! < 27 && triplets[b]! < 27 && Math.floor(triplets[a]! / 9) !== Math.floor(triplets[b]! / 9) && rank(triplets[a]!) === rank(triplets[b]!)) fans.push({ name: "双同刻", value: 2 });
      }
    }
    add(!has("三暗刻", "四暗刻") && concealedTriplets === 2, "双暗刻", 2);
    add(!has("全双刻", "全中", "全带五") && allTypes.every((type) => !isYao(type)), "断幺", 2);

    const sequenceEdges: Array<{ left: number; right: number; name: string }> = [];
    for (let left = 0; left < sequences.length - 1; left += 1) for (let right = left + 1; right < sequences.length; right += 1) {
      const a = sequences[left]!; const b = sequences[right]!;
      if (!has("一色双龙会", "一色四同顺", "一色三同顺") && a === b) sequenceEdges.push({ left, right, name: "一般高" });
      else if (!has("三色双龙会", "三色三同顺") && Math.floor(a / 9) !== Math.floor(b / 9) && rank(a) === rank(b)) sequenceEdges.push({ left, right, name: "喜相逢" });
      else if (!has("清龙") && Math.floor(a / 9) === Math.floor(b / 9) && Math.abs(rank(a) - rank(b)) === 3) sequenceEdges.push({ left, right, name: "连六" });
      else if (!has("一色双龙会", "清龙", "三色双龙会") && Math.floor(a / 9) === Math.floor(b / 9) && [rank(a), rank(b)].sort((x, y) => x - y).join() === "1,7") sequenceEdges.push({ left, right, name: "老少副" });
    }
    const usedSequences = new Set<number>();
    for (const edge of sequenceEdges) {
      if (usedSequences.has(edge.left) || usedSequences.has(edge.right)) continue;
      fans.push({ name: edge.name, value: 1 }); usedSequences.add(edge.left); usedSequences.add(edge.right);
    }
    if (!has("大四喜", "九莲宝灯", "清幺九", "字一色", "混幺九")) {
      for (const type of triplets) {
        const valueWind = type === 26 + context.selfWind || type === 26 + context.roundWind;
        if (isTerminal(type) || (type >= 27 && type <= 30 && !valueWind)) fans.push({ name: "幺九刻", value: 1 });
      }
    }
    if (!has("小三元", "小四喜", "一色四同顺", "一色四节高", "一色四步高", "三风刻", "推不倒") && suits.size === 2) fans.push({ name: "缺一门", value: 1 });
    if (!has("清幺九", "一色双龙会", "全双刻", "清一色", "全大", "全中", "全小", "三色双龙会", "全带五", "大于五", "小于五", "断幺", "平和") && honors.length === 0) fans.push({ name: "无字", value: 1 });
    if (uniqueWait && winningType !== undefined) {
      if (winningType === form.pair) fans.push({ name: "单钓将", value: 1 });
      else {
        const winRank = rank(winningType);
        const waitSequence = sequences.find((head) => Math.floor(head / 9) === Math.floor(winningType / 9) && winRank >= rank(head) && winRank <= rank(head) + 2);
        if (waitSequence !== undefined && winRank === rank(waitSequence) + 1) fans.push({ name: "坎张", value: 1 });
        else if (waitSequence !== undefined && ((rank(waitSequence) === 1 && winRank === 3) || (rank(waitSequence) === 7 && winRank === 7))) fans.push({ name: "边张", value: 1 });
      }
    }
    if (tsumo && !has("不求人")) fans.push({ name: "自摸", value: 1 });
    const value = finalize(fans);
    if (!best || value.fan > best.fan) best = value;
  }
  return best ?? finalize([]);
}

export function scoreChineseGameHand(concealed: Tile[], melds: Meld[], context: ChineseScoreContext = {}): ChineseHandValue {
  const normalized = [...concealed, ...melds.flatMap((meld) => meld.tiles.slice(0, 3))];
  const value = scoreChineseHand(formatTileNotation(normalized), context);
  if (melds.length === 0) return value;

  const fans = value.fans.filter((fan) => !["不求人", "门前清", "四暗刻", "三暗刻", "双暗刻"].includes(fan.name));
  const concealedCounts = countsOf(concealed);
  const closedTriplets = concealedCounts.filter((count) => count >= 3).length
    + melds.filter((meld) => !meld.open && meld.kind !== "chi").length;
  if (closedTriplets >= 4) fans.push({ name: "四暗刻", value: 64 });
  else if (closedTriplets === 3) fans.push({ name: "三暗刻", value: 16 });
  else if (closedTriplets === 2) fans.push({ name: "双暗刻", value: 2 });

  const concealedKans = melds.filter((meld) => meld.kind === "kan" && !meld.open).length;
  const openKans = melds.filter((meld) => meld.kind === "kan" && meld.open).length;
  const kans = concealedKans + openKans;
  if (kans === 4) fans.push({ name: "四杠", value: 88 });
  else if (kans === 3) fans.push({ name: "三杠", value: 32 });
  else if (concealedKans === 2) fans.push({ name: "双暗杠", value: 6 });
  else if (concealedKans === 1 && openKans === 1) fans.push({ name: "明暗杠", value: 5 });
  else if (openKans === 2) fans.push({ name: "双明杠", value: 4 });
  else if (concealedKans === 1) fans.push({ name: "暗杠", value: 2 });
  else if (openKans === 1) fans.push({ name: "明杠", value: 1 });

  if (melds.length === 4 && melds.every((meld) => meld.open) && context.tsumo === false) fans.push({ name: "全求人", value: 6 });
  const fan = fans.reduce((sum, item) => sum + item.value, 0);
  return { fan, fans, legal: fan >= 8 };
}

export function analyzeHand(input: string): HandAnalysis {
  const tiles = parseTileNotation(input);
  if (tiles.length % 3 === 0) throw new Error("手牌张数不自然，应为 3n+1 或 3n+2 张");
  const currentShanten = shanten(tiles);
  const effectiveTypes = tiles.length % 3 === 1 ? effectiveFor(tiles) : [];
  const discards: DiscardAnalysis[] = [];
  if (tiles.length % 3 === 2) {
    const seen = new Set<string>();
    for (const tile of tiles) {
      const key = `${tile.type}-${tile.red}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const after = tiles.filter((candidate) => candidate.id !== tile.id);
      const effective = effectiveFor(after);
      discards.push({ tile, shanten: shanten(after), effectiveTypes: effective, remaining: remainingCount(effective, tiles) });
    }
    discards.sort((left, right) => left.shanten - right.shanten || right.remaining - left.remaining || compareTiles(left.tile, right.tile));
  }
  return {
    tiles,
    shanten: currentShanten,
    waits: tiles.length % 3 === 1 && currentShanten === 0 ? waitsFor(tiles) : [],
    effectiveTypes,
    decompositions: decomposeWinningHand(tiles),
    discards,
  };
}

function inverseDora(type: number): number {
  for (let indicator = 0; indicator < 34; indicator += 1) if (doraType(indicator) === type) return indicator;
  return 0;
}

function makeRandomCompleteHand(random: SeededRandom): Tile[] | null {
  const types: number[] = [];
  const pair = random.int(34);
  types.push(pair, pair);
  for (let group = 0; group < 4; group += 1) {
    if (random.next() < 0.67) {
      const suitStart = random.int(3) * 9;
      const head = suitStart + random.int(7);
      types.push(head, head + 1, head + 2);
    } else {
      const type = random.int(34);
      types.push(type, type, type);
    }
  }
  const counts = Array<number>(34).fill(0);
  for (const type of types) counts[type] += 1;
  if (counts.some((count) => count > 4)) return null;
  return types.sort((left, right) => left - right).map((type, index) => probeTile(type, 20_000 + index));
}

function doraIndicatorsForDifference(tiles: Tile[], difference: number): Tile[] | null {
  if (difference === 0) return [];
  const counts = countsOf(tiles);
  const choices = counts.map((count, type) => ({ type, count })).filter((entry) => entry.count > 0)
    .filter((entry, index, all) => all.findIndex((candidate) => candidate.count === entry.count) === index);
  const search = (remain: number, used: number[]): number[] | null => {
    if (remain === 0) return used;
    if (used.length === 5 || remain < 0) return null;
    for (const choice of choices) {
      const found = search(remain - choice.count, [...used, choice.type]);
      if (found) return found;
    }
    return null;
  };
  const targets = search(difference, []);
  return targets?.map((type, index) => probeTile(inverseDora(type), 30_000 + index)) ?? null;
}

export function generateFuHanHand(input: {
  fu: number;
  han: number;
  selfWind: number;
  roundWind: number;
  ron: boolean;
  seed?: number | undefined;
}): GeneratedHand {
  const random = new SeededRandom(input.seed ?? Date.now());
  const winnerSeat = 0;
  const dealerSeat = (winnerSeat - (input.selfWind - 1) + 4) % 4;
  for (let attempt = 0; attempt < 120_000; attempt += 1) {
    const tiles = makeRandomCompleteHand(random);
    if (!tiles) continue;
    const winningTile = tiles[random.int(tiles.length)]!;
    for (const riichi of [false, true]) {
      const base = scoreCompleteHand({
        concealed: tiles, melds: [], winningTile, tsumo: !input.ron,
        winnerSeat, discarderSeat: input.ron ? 1 : null, dealerSeat,
        roundWind: input.roundWind - 1, riichi, doubleRiichi: false, ippatsu: false,
        rinshan: false, haitei: false, chankan: false, firstTurnWin: false,
        doraIndicators: [], uraIndicators: [], honba: 0, riichiSticks: 0, rules: DEFAULT_RULES,
      });
      if (!base || base.han > input.han || (input.fu !== 0 && base.fu !== input.fu)) continue;
      const doraIndicators = doraIndicatorsForDifference(tiles, input.han - base.han);
      if (!doraIndicators) continue;
      const value = scoreCompleteHand({
        concealed: tiles, melds: [], winningTile, tsumo: !input.ron,
        winnerSeat, discarderSeat: input.ron ? 1 : null, dealerSeat,
        roundWind: input.roundWind - 1, riichi, doubleRiichi: false, ippatsu: false,
        rinshan: false, haitei: false, chankan: false, firstTurnWin: false,
        doraIndicators, uraIndicators: [], honba: 0, riichiSticks: 0, rules: DEFAULT_RULES,
      });
      if (value && value.han === input.han && (input.fu === 0 || value.fu === input.fu)) {
        return { tiles: [...tiles].sort(compareTiles), winningTile, doraIndicators, value, tsumo: !input.ron, selfWind: input.selfWind, roundWind: input.roundWind };
      }
    }
  }
  throw new Error("未能生成该符番组合，请调整条件后重试");
}

export function createPracticeDeal(seed = Date.now(), redFives: 0 | 3 | 4 = 4): PracticeDeal {
  const deck = makeDeck(new SeededRandom(seed), redFives);
  const doraIndicator = deck.pop()!;
  return {
    seed,
    hand: deck.splice(0, 13).sort(compareTiles),
    draws: deck.splice(0, 27),
    doraIndicator,
  };
}
