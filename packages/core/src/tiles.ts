import type { Suit, Tile } from "./types.js";
import { SeededRandom } from "./random.js";

const SUITS: Suit[] = ["m", "p", "s", "z"];
const SUIT_ORDER: Record<Suit, number> = { m: 0, p: 1, s: 2, z: 3 };

export function tileType(suit: Suit, rank: number): number {
  return suit === "z" ? 27 + rank - 1 : SUIT_ORDER[suit] * 9 + rank - 1;
}

export function makeDeck(random: SeededRandom, redFives: 0 | 3 | 4 = 4): Tile[] {
  const deck: Tile[] = [];
  for (const suit of SUITS) {
    const max = suit === "z" ? 7 : 9;
    for (let rank = 1; rank <= max; rank += 1) {
      for (let copy = 0; copy < 4; copy += 1) {
        deck.push({
          id: `${suit}${rank}-${copy}`,
          type: tileType(suit, rank),
          suit,
          rank,
          red: suit !== "z" && rank === 5 && (
            (redFives >= 3 && copy === 0) || (redFives === 4 && suit === "m" && copy === 1)
          ),
        });
      }
    }
  }
  return random.shuffle(deck);
}

export function compareTiles(left: Tile, right: Tile): number {
  return left.type - right.type || Number(right.red) - Number(left.red) || left.id.localeCompare(right.id);
}

export function tileLabel(tile: Pick<Tile, "suit" | "rank" | "red">): string {
  if (tile.suit === "z") return ["东", "南", "西", "北", "白", "发", "中"][tile.rank - 1] ?? "?";
  const suit = tile.suit === "m" ? "万" : tile.suit === "p" ? "筒" : "索";
  return `${tile.red ? "赤" : tile.rank}${suit}`;
}

export function countsOf(tiles: Tile[]): number[] {
  const counts = Array<number>(34).fill(0);
  for (const tile of tiles) counts[tile.type] += 1;
  return counts;
}

export function doraType(indicatorType: number): number {
  if (indicatorType < 27) {
    const suitStart = Math.floor(indicatorType / 9) * 9;
    return suitStart + ((indicatorType - suitStart + 1) % 9);
  }
  if (indicatorType <= 30) return 27 + ((indicatorType - 27 + 1) % 4);
  return 31 + ((indicatorType - 31 + 1) % 3);
}

export function isTerminalOrHonor(type: number): boolean {
  return type >= 27 || type % 9 === 0 || type % 9 === 8;
}

export function isSimple(type: number): boolean {
  return !isTerminalOrHonor(type);
}
