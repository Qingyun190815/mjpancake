import { describe, expect, it } from "vitest";
import type { ActionOption } from "../../../packages/core/src/types";
import { chooseAutomaticTableAction, type TableAssistSettings } from "./TableAssistControls";

const defaults: TableAssistSettings = {
  autoSort: true,
  autoWin: false,
  noCalls: false,
  autoDiscard: false,
};

function action(type: ActionOption["type"], extras: Partial<ActionOption> = {}): ActionOption {
  return { type, label: type, ...extras };
}

describe("chooseAutomaticTableAction", () => {
  it("prioritises an enabled automatic win over every other assist", () => {
    const actions = [action("discard", { tileId: "5p-1" }), action("tsumo")];
    expect(chooseAutomaticTableAction({ ...defaults, autoWin: true, autoDiscard: true }, actions, "5p-1")?.type).toBe("tsumo");
  });

  it("never passes a winning reaction when automatic win is disabled", () => {
    const actions = [action("ron"), action("pon"), action("pass")];
    expect(chooseAutomaticTableAction({ ...defaults, noCalls: true }, actions, null)).toBeNull();
  });

  it("passes calls and otherwise discards only the newly drawn tile", () => {
    const reaction = [action("pon"), action("pass")];
    expect(chooseAutomaticTableAction({ ...defaults, noCalls: true }, reaction, null)?.type).toBe("pass");

    const discards = [action("discard", { tileId: "1m-1" }), action("discard", { tileId: "9s-4" })];
    expect(chooseAutomaticTableAction({ ...defaults, autoDiscard: true }, discards, "9s-4")?.tileId).toBe("9s-4");
  });
});
