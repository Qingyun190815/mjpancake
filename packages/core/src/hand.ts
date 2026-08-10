import type { Meld, Tile } from "./types.js";
import { countsOf, isSimple, isTerminalOrHonor } from "./tiles.js";

const ORPHANS = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];

function canMakeMelds(counts: number[], needed: number, start = 0): boolean {
  if (needed === 0) return counts.every((count) => count === 0);
  let index = start;
  while (index < 34 && counts[index] === 0) index += 1;
  if (index >= 34) return false;

  if (counts[index]! >= 3) {
    counts[index] -= 3;
    if (canMakeMelds(counts, needed - 1, index)) {
      counts[index] += 3;
      return true;
    }
    counts[index] += 3;
  }

  if (index < 27 && index % 9 <= 6 && counts[index + 1]! > 0 && counts[index + 2]! > 0) {
    counts[index] -= 1;
    counts[index + 1] -= 1;
    counts[index + 2] -= 1;
    if (canMakeMelds(counts, needed - 1, index)) {
      counts[index] += 1;
      counts[index + 1] += 1;
      counts[index + 2] += 1;
      return true;
    }
    counts[index] += 1;
    counts[index + 1] += 1;
    counts[index + 2] += 1;
  }
  return false;
}

export function isWinningHand(tiles: Tile[], meldCount = 0): boolean {
  const neededMelds = 4 - meldCount;
  if (tiles.length !== neededMelds * 3 + 2) return false;
  const counts = countsOf(tiles);

  if (meldCount === 0 && counts.filter((count) => count === 2).length === 7) return true;
  if (
    meldCount === 0 &&
    ORPHANS.every((type) => counts[type]! >= 1) &&
    ORPHANS.some((type) => counts[type]! >= 2)
  ) return true;

  for (let pair = 0; pair < 34; pair += 1) {
    if (counts[pair]! < 2) continue;
    counts[pair] -= 2;
    if (canMakeMelds(counts, neededMelds)) {
      counts[pair] += 2;
      return true;
    }
    counts[pair] += 2;
  }
  return false;
}

export function waitsFor(tiles: Tile[], meldCount = 0): number[] {
  const counts = countsOf(tiles);
  const waits: number[] = [];
  for (let type = 0; type < 34; type += 1) {
    if (counts[type]! >= 4) continue;
    const suit = type >= 27 ? "z" : type < 9 ? "m" : type < 18 ? "p" : "s";
    const rank = type >= 27 ? type - 26 : (type % 9) + 1;
    const probe: Tile = { id: `probe-${type}`, type, suit, rank, red: false };
    if (isWinningHand([...tiles, probe], meldCount)) waits.push(type);
  }
  return waits;
}

function standardShanten(counts: number[], meldsOpen: number): number {
  let best = 8;
  const search = (index: number, melds: number, pairs: number, taatsu: number): void => {
    while (index < 34 && counts[index] === 0) index += 1;
    if (index >= 34) {
      const cappedTaatsu = Math.min(taatsu, 4 - melds - meldsOpen);
      best = Math.min(best, 8 - 2 * (melds + meldsOpen) - cappedTaatsu - Math.min(1, pairs));
      return;
    }
    if (melds + meldsOpen > 4 || taatsu > 4) return;

    const count = counts[index]!;
    if (count >= 3) {
      counts[index] -= 3;
      search(index, melds + 1, pairs, taatsu);
      counts[index] += 3;
    }
    if (index < 27 && index % 9 <= 6 && counts[index + 1]! && counts[index + 2]!) {
      counts[index] -= 1; counts[index + 1] -= 1; counts[index + 2] -= 1;
      search(index, melds + 1, pairs, taatsu);
      counts[index] += 1; counts[index + 1] += 1; counts[index + 2] += 1;
    }
    if (count >= 2) {
      counts[index] -= 2;
      search(index, melds, pairs + 1, taatsu);
      counts[index] += 2;
    }
    if (index < 27 && index % 9 <= 7 && counts[index + 1]!) {
      counts[index] -= 1; counts[index + 1] -= 1;
      search(index, melds, pairs, taatsu + 1);
      counts[index] += 1; counts[index + 1] += 1;
    }
    if (index < 27 && index % 9 <= 6 && counts[index + 2]!) {
      counts[index] -= 1; counts[index + 2] -= 1;
      search(index, melds, pairs, taatsu + 1);
      counts[index] += 1; counts[index + 2] += 1;
    }
    counts[index] -= 1;
    search(index, melds, pairs, taatsu);
    counts[index] += 1;
  };
  search(0, 0, 0, 0);
  return best;
}

export function shanten(tiles: Tile[], meldCount = 0): number {
  const counts = countsOf(tiles);
  let result = standardShanten([...counts], meldCount);
  if (meldCount === 0) {
    const pairs = counts.filter((count) => count >= 2).length;
    const unique = counts.filter((count) => count > 0).length;
    result = Math.min(result, 6 - pairs + Math.max(0, 7 - unique));
    const orphanUnique = ORPHANS.filter((type) => counts[type]! > 0).length;
    const orphanPair = ORPHANS.some((type) => counts[type]! >= 2) ? 1 : 0;
    result = Math.min(result, 13 - orphanUnique - orphanPair);
  }
  return result;
}

export interface HandValue {
  yaku: string[];
  han: number;
}

export function evaluateYaku(params: {
  tiles: Tile[];
  melds: Meld[];
  riichi: boolean;
  tsumo: boolean;
  seatWindType: number;
  roundWindType: number;
  doraTypes: number[];
}): HandValue {
  const all = [...params.tiles, ...params.melds.flatMap((meld) => meld.tiles)];
  const counts = countsOf(params.tiles);
  const yaku: string[] = [];
  let han = 0;
  const closed = params.melds.every((meld) => !meld.open);

  const isKokushi = params.melds.length === 0
    && ORPHANS.every((type) => counts[type]! >= 1)
    && ORPHANS.some((type) => counts[type]! >= 2);
  if (isKokushi) return { yaku: ["国士无双"], han: 13 };

  if (params.riichi) { yaku.push("立直"); han += 1; }
  if (params.tsumo && closed) { yaku.push("门前清自摸和"); han += 1; }
  if (all.every((tile) => isSimple(tile.type))) { yaku.push("断幺九"); han += 1; }
  if (closed && counts.filter((count) => count === 2).length === 7) { yaku.push("七对子"); han += 2; }

  if (params.melds.every((meld) => meld.kind !== "chi")) {
    const concealedAllTriplets = counts.some((count, pair) => {
      if (count < 2) return false;
      return counts.every((other, type) => (other - (type === pair ? 2 : 0)) % 3 === 0);
    });
    if (concealedAllTriplets) { yaku.push("对对和"); han += 2; }
  }

  const numberedSuits = new Set(all.filter((tile) => tile.suit !== "z").map((tile) => tile.suit));
  if (numberedSuits.size === 1) {
    if (all.some((tile) => tile.suit === "z")) {
      yaku.push("混一色"); han += closed ? 3 : 2;
    } else {
      yaku.push("清一色"); han += closed ? 6 : 5;
    }
  }

  const yakuhai = [params.seatWindType, params.roundWindType, 31, 32, 33];
  for (const type of yakuhai) {
    const inHand = counts[type] ?? 0;
    const inMeld = params.melds.some((meld) => meld.tiles[0]?.type === type && meld.kind !== "chi");
    if (inHand >= 3 || inMeld) {
      const label = type === params.seatWindType ? "自风牌" : type === params.roundWindType ? "场风牌" : ["白", "发", "中"][type - 31]!;
      yaku.push(label); han += 1;
    }
  }
  if (all.every((tile) => isTerminalOrHonor(tile.type))) { yaku.push("混老头"); han += 2; }

  const dora = all.reduce((sum, tile) => sum + params.doraTypes.filter((type) => type === tile.type).length + Number(tile.red), 0);
  if (dora > 0) { yaku.push(`宝牌 ${dora}`); han += dora; }
  return { yaku, han };
}
