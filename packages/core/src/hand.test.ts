import { describe, expect, it } from "vitest";
import { isWinningHand, shanten, waitsFor } from "./hand.js";
import { tileType } from "./tiles.js";
import type { Suit, Tile } from "./types.js";

function tiles(pattern: string): Tile[] {
  const result: Tile[] = [];
  for (const token of pattern.split(/\s+/)) {
    const suit = token.at(-1) as Suit;
    for (const rankText of token.slice(0, -1)) {
      const rank = Number(rankText);
      result.push({ id: `${suit}${rank}-${result.length}`, suit, rank, red: false, type: tileType(suit, rank) });
    }
  }
  return result;
}

describe("hand solver", () => {
  it("recognises a standard four-meld hand", () => {
    expect(isWinningHand(tiles("123m 456m 789p 111s 22z"))).toBe(true);
    expect(shanten(tiles("123m 456m 789p 111s 22z"))).toBe(-1);
  });

  it("recognises seven pairs", () => {
    expect(isWinningHand(tiles("1122m 3344p 5566s 77z"))).toBe(true);
  });

  it("lists the two-sided waits of a ready hand", () => {
    const hand = tiles("123m 456m 789p 11s 23s");
    expect(waitsFor(hand)).toEqual([18, 21]);
  });

  it("rejects a disconnected hand", () => {
    expect(isWinningHand(tiles("147m 258p 369s 1234z 5z"))).toBe(false);
  });
});
