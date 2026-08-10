import { describe, expect, it } from "vitest";
import { analyzeHand, createPracticeDeal, formatTileNotation, generateFuHanHand, parseTileNotation, scoreChineseGameHand, scoreChineseHand } from "./tools.js";
import type { Meld } from "./types.js";

describe("mahjong tools", () => {
  it("parses Tenhou notation and rejects a fifth copy", () => {
    expect(formatTileNotation(parseTileNotation("123m 405p 77z"))).toBe("123m405p77z");
    expect(() => parseTileNotation("11111m")).toThrow(/4 张/);
  });

  it("reports shanten, waits and every complete decomposition", () => {
    const ready = analyzeHand("123456789m1234p");
    expect(ready.shanten).toBe(0);
    expect(ready.waits).toEqual([9, 12]);

    const complete = analyzeHand("11223344556677m");
    expect(complete.shanten).toBe(-1);
    expect(complete.decompositions.some((form) => form.some((group) => group.includes("对子")))).toBe(true);
  });

  it("generates a hand matching a requested common fu-han pair", () => {
    const generated = generateFuHanHand({ fu: 30, han: 1, selfWind: 2, roundWind: 1, ron: true, seed: 8848 });
    expect(generated.value.fu).toBe(30);
    expect(generated.value.han).toBe(1);
    expect(generated.tiles).toHaveLength(14);
  }, 15_000);

  it("deals a deterministic 27-turn efficiency exercise without duplicate physical tiles", () => {
    const deal = createPracticeDeal(42);
    expect(deal.hand).toHaveLength(13);
    expect(deal.draws).toHaveLength(27);
    expect(new Set([...deal.hand, ...deal.draws, deal.doraIndicator].map((tile) => tile.id)).size).toBe(41);
    expect(createPracticeDeal(42)).toEqual(deal);
  });

  it("scores Chinese Official patterns and enforces the eight-fan minimum", () => {
    const kokushi = scoreChineseHand("119m19p19s1234567z");
    expect(kokushi.fans.some((fan) => fan.name === "十三幺" && fan.value === 88)).toBe(true);
    expect(kokushi.legal).toBe(true);

    const low = scoreChineseHand("123456m234789p55s", false);
    expect(low.fan).toBeLessThan(8);
    expect(low.legal).toBe(false);
  });

  it.each([
    ["11122233344455z", "大四喜", 88],
    ["111m22p555666777z", "大三元", 88],
    ["22233344466688s", "绿一色", 88],
    ["11123455678999m", "九莲宝灯", 88],
    ["11223355778899m", "一色双龙会", 64],
    ["111122223333m55p", "一色四同顺", 48],
    ["222444m66688p888s", "全双刻", 24],
  ])("recognizes %s as %s", (hand, name, fan) => {
    const value = scoreChineseHand(hand);
    expect(value.fans).toContainEqual({ name, value: fan });
  });

  it("adds Chinese Official win-context fans", () => {
    const value = scoreChineseHand("12344m456p789s123m", {
      tsumo: false, winningTile: "4m", duringKan: true, emptyWall: true, lastCopy: true,
    });
    expect(value.fans).toEqual(expect.arrayContaining([
      { name: "抢杠和", value: 8 },
      { name: "海底捞月", value: 8 },
      { name: "和绝张", value: 4 },
    ]));
  });

  it("scores open and concealed kong combinations from a live game hand", () => {
    const melds: Meld[] = ["1111m", "2222p", "3333s", "1111z"].map((notation, index) => ({
      kind: "kan", tiles: parseTileNotation(notation), from: index, open: index > 0,
    }));
    const value = scoreChineseGameHand(parseTileNotation("55m"), melds, { tsumo: true, winningTile: "5m" });
    expect(value.fans).toContainEqual({ name: "四杠", value: 88 });
    expect(value.legal).toBe(true);
  });
});
