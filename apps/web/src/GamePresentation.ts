import type { Tile } from "../../../packages/core/src/types";
import { tileLabel } from "./TileFace";

export type TableFlowPhase = "waiting" | "drawing" | "selecting" | "discarding" | "reaction" | "next-turn";

export interface DiscardPresentationEvent {
  seat: number;
  tile: Tile;
}

interface PresentationPlayer {
  seat: number;
  name: string;
  hand: Tile[];
  river: Tile[];
}

export interface PresentationSnapshot {
  turn: number;
  humanSeat: number;
  log: string[];
  players: PresentationPlayer[];
}

export const FLOW_LABELS: Record<TableFlowPhase, { code: string; label: string }> = {
  waiting: { code: "WAITING", label: "等待牌局" },
  drawing: { code: "DRAWING", label: "摸牌" },
  selecting: { code: "SELECTING", label: "选牌" },
  discarding: { code: "DISCARDING", label: "出牌" },
  reaction: { code: "REACTION", label: "碰 · 杠 · 和判断" },
  "next-turn": { code: "NEXT TURN", label: "下一回合" },
};

export function collectDiscardEvents(previous: PresentationSnapshot, next: PresentationSnapshot): DiscardPresentationEvent[] {
  const additions = next.players.flatMap((player) => {
    const previousIds = new Set(previous.players.find((entry) => entry.seat === player.seat)?.river.map((tile) => tile.id) ?? []);
    return player.river.filter((tile) => !previousIds.has(tile.id)).map((tile) => ({ seat: player.seat, tile }));
  });
  if (additions.length < 2) return additions;

  const unused = [...additions];
  const ordered: DiscardPresentationEvent[] = [];
  for (const line of next.log.slice(previous.log.length)) {
    const index = unused.findIndex(({ seat, tile }) => {
      const player = next.players.find((entry) => entry.seat === seat);
      return Boolean(player && line.includes(`${player.name} 打出 ${tileLabel(tile)}`));
    });
    if (index >= 0) ordered.push(unused.splice(index, 1)[0]!);
  }

  const seatOrder = Array.from({ length: 4 }, (_, offset) => (previous.turn + offset) % 4);
  unused.sort((left, right) => seatOrder.indexOf(left.seat) - seatOrder.indexOf(right.seat));
  return [...ordered, ...unused];
}

export function findDrawnTileId(previous: PresentationSnapshot, next: PresentationSnapshot): string | null {
  const previousHuman = previous.players.find((player) => player.seat === previous.humanSeat);
  const nextHuman = next.players.find((player) => player.seat === next.humanSeat);
  if (!previousHuman || !nextHuman) return null;
  const previousIds = new Set(previousHuman.hand.map((tile) => tile.id));
  return nextHuman.hand.find((tile) => !previousIds.has(tile.id))?.id ?? null;
}
