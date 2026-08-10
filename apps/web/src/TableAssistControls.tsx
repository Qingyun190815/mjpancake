import { useEffect, useState } from "react";
import type { ActionOption } from "../../../packages/core/src/types";

export interface TableAssistSettings {
  autoSort: boolean;
  autoWin: boolean;
  noCalls: boolean;
  autoDiscard: boolean;
}

export type TableAssistKey = keyof TableAssistSettings;

const STORAGE_KEY = "mjpancake-table-assists";
const DEFAULT_SETTINGS: TableAssistSettings = {
  autoSort: true,
  autoWin: false,
  noCalls: false,
  autoDiscard: false,
};

function loadSettings(): TableAssistSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as Partial<TableAssistSettings> | null;
    return { ...DEFAULT_SETTINGS, ...saved };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function useTableAssistSettings() {
  const [settings, setSettings] = useState(loadSettings);
  useEffect(() => localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)), [settings]);
  const toggle = (key: TableAssistKey) => setSettings((current) => ({ ...current, [key]: !current[key] }));
  return { settings, toggle };
}

const CALL_ACTIONS = new Set<ActionOption["type"]>(["chi", "pon", "kan"]);

export function chooseAutomaticTableAction(
  settings: TableAssistSettings,
  actions: ActionOption[],
  drawnTileId: string | null,
): ActionOption | null {
  const win = actions.find((action) => action.type === "ron" || action.type === "tsumo");
  if (win) return settings.autoWin ? win : null;

  if (settings.noCalls && actions.some((action) => CALL_ACTIONS.has(action.type))) {
    return actions.find((action) => action.type === "pass") ?? null;
  }

  if (settings.autoDiscard && drawnTileId) {
    return actions.find((action) => action.type === "discard" && !action.riichi && action.tileId === drawnTileId) ?? null;
  }

  return null;
}

const ASSISTS: Array<{ key: TableAssistKey; glyph: string; label: string; enabled: string; disabled: string }> = [
  { key: "autoSort", glyph: "理", label: "自动理牌", enabled: "自动整理", disabled: "保持牌序" },
  { key: "autoWin", glyph: "和", label: "自动和牌", enabled: "自动确认", disabled: "手动确认" },
  { key: "noCalls", glyph: "鸣", label: "不鸣牌", enabled: "跳过鸣牌", disabled: "允许鸣牌" },
  { key: "autoDiscard", glyph: "切", label: "自动切牌", enabled: "自动摸切", disabled: "手动出牌" },
];

export function TableAssistControls({ settings, onToggle }: { settings: TableAssistSettings; onToggle: (key: TableAssistKey) => void }) {
  return <aside className="table-assists" aria-label="牌局辅助设置">
    {ASSISTS.map((assist) => <button
      key={assist.key}
      type="button"
      className={settings[assist.key] ? "is-on" : ""}
      aria-pressed={settings[assist.key]}
      aria-label={assist.label}
      title={`${assist.label}：${settings[assist.key] ? assist.enabled : assist.disabled}`}
      onClick={() => onToggle(assist.key)}
    >
      <b>{assist.glyph}</b><span>{settings[assist.key] ? "ON" : "OFF"}</span>
    </button>)}
  </aside>;
}
