import { describe, expect, it } from "vitest";
import { DEFAULT_RULES } from "./rules.js";
import { scoreCompleteHand, type ScoreContext } from "./scoring.js";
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

function context(concealed: Tile[], overrides: Partial<ScoreContext> = {}): ScoreContext {
  return {
    concealed, melds: [], winningTile: concealed.at(-1)!, tsumo: true,
    winnerSeat: 1, discarderSeat: null, dealerSeat: 0, roundWind: 0,
    riichi: false, doubleRiichi: false, ippatsu: false, rinshan: false,
    haitei: false, chankan: false, firstTurnWin: false,
    doraIndicators: [], uraIndicators: [], honba: 0, riichiSticks: 0,
    rules: DEFAULT_RULES, ...overrides,
  };
}

describe("complete Japanese scoring adapter", () => {
  it("calculates fu, yaku and dealer/non-dealer tsumo payments", () => {
    const hand = tiles("345567m 234p 33789s");
    const result = scoreCompleteHand(context(hand));
    expect(result).not.toBeNull();
    expect(result!.fu).toBe(20);
    expect(result!.han).toBe(2);
    expect(result!.yaku).toEqual(expect.arrayContaining(["门前清自摸和", "平和"]));
    expect(result!.payments).toEqual([-700, 1500, -400, -400]);
  });

  it("caps compound yakuman to the upstream single-yakuman rule", () => {
    const hand = tiles("19m 19p 19s 1234567z 1m");
    const result = scoreCompleteHand(context(hand, { winnerSeat: 0, firstTurnWin: true }));
    expect(result).not.toBeNull();
    expect(result!.yakuman).toBe(1);
    expect(result!.score).toBe(48_000);
  });

  it("does not treat dora alone as a legal yaku", () => {
    const hand = tiles("123456m 123p 789s 22z");
    const indicator = tiles("1m")[0]!;
    const result = scoreCompleteHand(context(hand, { tsumo: false, discarderSeat: 2, doraIndicators: [indicator] }));
    expect(result?.hasYaku ?? false).toBe(false);
  });
});
