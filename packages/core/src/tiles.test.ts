import { describe, expect, it } from "vitest";
import { SeededRandom } from "./random.js";
import { doraType, makeDeck } from "./tiles.js";

describe("tile model", () => {
  it("builds one complete physical tile set", () => {
    const deck = makeDeck(new SeededRandom(42));
    expect(deck).toHaveLength(136);
    expect(new Set(deck.map((tile) => tile.id)).size).toBe(136);
    for (let type = 0; type < 34; type += 1) {
      expect(deck.filter((tile) => tile.type === type)).toHaveLength(4);
    }
    expect(deck.filter((tile) => tile.red)).toHaveLength(4);
  });

  it("wraps dora indicators by suit and honor group", () => {
    expect(doraType(8)).toBe(0);
    expect(doraType(30)).toBe(27);
    expect(doraType(33)).toBe(31);
  });
});
