import { describe, expect, it } from "vitest";
import type { Suit, Tile } from "../../../packages/core/src/types";
import { tileFaceAssetFile, tileFaceAssetUrl } from "./tile-assets";

function tile(type: number, suit: Suit, rank: number, red = false): Tile {
  return { id: `${type}-${red}`, type, suit, rank, red };
}

describe("FluffyStuff riichi tile assets", () => {
  it("maps the three numbered suits to their SVG names", () => {
    expect(tileFaceAssetFile(tile(0, "m", 1))).toBe("Man1.svg");
    expect(tileFaceAssetFile(tile(13, "p", 5))).toBe("Pin5.svg");
    expect(tileFaceAssetFile(tile(26, "s", 9))).toBe("Sou9.svg");
  });

  it("maps all seven honors in Japanese wind order", () => {
    expect([1, 2, 3, 4, 5, 6, 7].map((rank) => tileFaceAssetFile(tile(26 + rank, "z", rank)))).toEqual([
      "Ton.svg", "Nan.svg", "Shaa.svg", "Pei.svg", "Haku.svg", "Hatsu.svg", "Chun.svg",
    ]);
  });

  it("uses the dedicated red-five dora graphics", () => {
    expect(tileFaceAssetFile(tile(4, "m", 5, true))).toBe("Man5-Dora.svg");
    expect(tileFaceAssetFile(tile(13, "p", 5, true))).toBe("Pin5-Dora.svg");
    expect(tileFaceAssetUrl(tile(22, "s", 5, true))).toBe("/assets/tiles/riichi/Sou5-Dora.svg");
  });
});
