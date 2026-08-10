import { describe, expect, it } from "vitest";
import type { Tile } from "../../../packages/core/src/types";
import { collectDiscardEvents, findDrawnTileId, type PresentationSnapshot } from "./GamePresentation";

const tile = (id: string, type: number, suit: Tile["suit"], rank: number): Tile => ({ id, type, suit, rank, red: false });
const blank = (seat: number, name: string) => ({ seat, name, hand: [] as Tile[], river: [] as Tile[] });

describe("game presentation sequencing", () => {
  it("orders simultaneous snapshot additions by authoritative log order", () => {
    const east = tile("east", 27, "z", 1);
    const south = tile("south", 28, "z", 2);
    const previous: PresentationSnapshot = { turn: 0, humanSeat: 0, log: [], players: [blank(0, "玩家"), blank(1, "下家"), blank(2, "对家"), blank(3, "上家")] };
    const next: PresentationSnapshot = {
      ...previous,
      log: ["下家 打出 南", "玩家 打出 东"],
      players: [{ ...blank(0, "玩家"), river: [east] }, { ...blank(1, "下家"), river: [south] }, blank(2, "对家"), blank(3, "上家")],
    };
    expect(collectDiscardEvents(previous, next).map((event) => event.tile.id)).toEqual(["south", "east"]);
  });

  it("identifies the physical tile newly drawn by the human player", () => {
    const one = tile("one", 0, "m", 1);
    const drawn = tile("drawn", 8, "m", 9);
    const previous: PresentationSnapshot = { turn: 0, humanSeat: 0, log: [], players: [{ ...blank(0, "玩家"), hand: [one] }] };
    const next: PresentationSnapshot = { ...previous, players: [{ ...blank(0, "玩家"), hand: [one, drawn] }] };
    expect(findDrawnTileId(previous, next)).toBe("drawn");
  });
});
