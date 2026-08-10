import type { MouseEvent } from "react";
import type { Tile } from "../../../packages/core/src/types";
import { tileFaceAssetUrl } from "./tile-assets";

const HONORS = ["东", "南", "西", "北", "白", "发", "中"];

export function tileLabel(tile: Tile): string {
  if (tile.suit === "z") return HONORS[tile.rank - 1] ?? "?";
  const suit = tile.suit === "m" ? "万" : tile.suit === "p" ? "筒" : "索";
  return `${tile.red ? "赤5" : tile.rank}${suit}`;
}

export function TileFace({ tile, disabled = false, selected = false, onClick, small = false, back = false, className = "" }: {
  tile?: Tile;
  disabled?: boolean;
  selected?: boolean;
  onClick?: (event: MouseEvent<HTMLButtonElement>) => void;
  small?: boolean;
  back?: boolean;
  className?: string;
}) {
  if (back || !tile) return <span className={`tile tile--back ${small ? "tile--small" : ""} ${className}`} aria-hidden="true" />;
  const label = tileLabel(tile);
  return (
    <button
      type="button"
      className={`tile tile--${tile.suit} ${tile.red ? "tile--red" : ""} ${selected ? "is-selected" : ""} ${small ? "tile--small" : ""} ${className}`}
      disabled={disabled || !onClick}
      onClick={onClick}
      title={label}
      aria-label={label}
      data-tile-id={tile.id}
    >
      <img className="tile__face" src={tileFaceAssetUrl(tile)} alt="" draggable={false} aria-hidden="true" />
    </button>
  );
}
