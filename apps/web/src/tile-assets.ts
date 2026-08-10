import type { Tile } from "../../../packages/core/src/types";

export const TILE_ASSET_ROOT = "/assets/tiles/riichi";

const HONOR_FILES = ["Ton", "Nan", "Shaa", "Pei", "Haku", "Hatsu", "Chun"] as const;
const SUIT_PREFIX = { m: "Man", p: "Pin", s: "Sou" } as const;

export function tileFaceAssetFile(tile: Tile): string {
  if (tile.suit === "z") {
    const honor = HONOR_FILES[tile.rank - 1];
    if (!honor) throw new RangeError("honor rank must be between 1 and 7");
    return `${honor}.svg`;
  }

  if (tile.rank < 1 || tile.rank > 9) throw new RangeError("suited tile rank must be between 1 and 9");
  const redDoraSuffix = tile.red && tile.rank === 5 ? "-Dora" : "";
  return `${SUIT_PREFIX[tile.suit]}${tile.rank}${redDoraSuffix}.svg`;
}

export function tileFaceAssetUrl(tile: Tile): string {
  return `${TILE_ASSET_ROOT}/${tileFaceAssetFile(tile)}`;
}
