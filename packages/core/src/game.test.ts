import { describe, expect, it } from "vitest";
import { MahjongGame } from "./game.js";
import { CHARACTERS, DEFAULT_CUSTOM_CHARACTER } from "./characters.js";
import type { ActionOption, GameAction } from "./types.js";

function asAction(option: ActionOption): GameAction {
  if (option.type === "discard") return { type: "discard", tileId: option.tileId!, ...(option.riichi ? { riichi: true } : {}) };
  if (option.type === "chi" || option.type === "pon" || option.type === "kan") return { type: option.type, tileIds: option.tileIds! };
  if (option.type === "ability") return { type: "ability", choice: option.choice! };
  return { type: option.type } as GameAction;
}

describe("authoritative game state", () => {
  it("uses the selected character names consistently for a solo table and its log", () => {
    const game = new MahjongGame({ character: "teru", seed: 20260804 });
    const view = game.snapshot();
    expect(view.players.map((player) => player.name)).toEqual(
      view.players.map((player) => CHARACTERS[player.character].name),
    );
    expect(view.log).toContain(`${view.players[view.dealer]!.name}坐庄`);

    const roomGame = new MahjongGame(
      { character: "teru", seed: 20260804 },
      12,
      [{ seat: 0, name: "房间玩家", character: "teru" }],
    ).snapshot();
    expect(roomGame.players[0]!.name).toBe("房间玩家");
    expect(roomGame.players.slice(1).every((player) => player.name === CHARACTERS[player.character].name)).toBe(true);
  });

  it("keeps manually assigned opponents in their selected seats and replay", () => {
    const game = new MahjongGame({
      character: "kuro",
      opponents: ["teru", null, "yuu"],
      seed: 20260805,
    });
    const view = game.snapshot();
    expect(view.players.map((player) => player.character)).toEqual(["kuro", "teru", expect.any(String), "yuu"]);
    expect(new Set(view.players.map((player) => player.character)).size).toBe(4);
    expect(view.players.map((player) => player.name)).toEqual(view.players.map((player) => CHARACTERS[player.character].name));
    expect(game.exportReplay().setup.opponents).toEqual(["teru", null, "yuu"]);

    const restored = MahjongGame.fromReplay(game.exportReplay()).snapshot();
    expect(restored.players.map((player) => player.character)).toEqual(view.players.map((player) => player.character));
  });

  it("hides opponents' hands and exposes only legal human actions", () => {
    const game = new MahjongGame({ character: "kuro", seed: 7 });
    const view = game.snapshot();
    expect(view.players[0]!.hand.length).toBe(view.players[0]!.handCount);
    expect(view.players.slice(1).every((player) => player.hand.length === 0 && player.handCount >= 10)).toBe(true);
    expect(view.actions.length).toBeGreaterThan(0);
  });

  it("rejects stale versions", () => {
    const game = new MahjongGame({ character: "yuu", seed: 11 });
    const view = game.snapshot();
    const option = view.actions.find((candidate) => candidate.type === "pass") ?? view.actions.find((candidate) => candidate.type === "discard")!;
    game.submit(view.version, asAction(option));
    expect(() => game.submit(view.version, asAction(option))).toThrow(/状态已更新/);
  });

  it("can autonomously progress a deterministic match without stalling", () => {
    const game = new MahjongGame({ character: "nodoka", seed: 20260803 });
    let view = game.snapshot();
    for (let step = 0; step < 220 && view.phase !== "match-end"; step += 1) {
      const option = view.actions.find((candidate) => candidate.type === "tsumo" || candidate.type === "ron")
        ?? view.actions.find((candidate) => candidate.type === "next-round")
        ?? view.actions.find((candidate) => candidate.type === "pass")
        ?? view.actions.find((candidate) => candidate.type === "discard" && !candidate.riichi)
        ?? view.actions[0];
      expect(option, `step ${step} should offer an action`).toBeDefined();
      view = game.submit(view.version, asAction(option!));
      expect(view.wallRemaining).toBeGreaterThanOrEqual(0);
      expect(view.players).toHaveLength(4);
    }
    expect(["playing", "reaction", "round-end", "match-end"]).toContain(view.phase);
  }, 15_000);

  it("replays recorded actions into the same authoritative state", () => {
    const game = new MahjongGame({ character: "toki", seed: 19450423 }, 19);
    let view = game.snapshot();
    for (let step = 0; step < 24; step += 1) {
      const option = view.actions.find((candidate) => candidate.type === "next-round")
        ?? view.actions.find((candidate) => candidate.type === "pass")
        ?? view.actions.find((candidate) => candidate.type === "discard" && !candidate.riichi)
        ?? view.actions[0];
      expect(option).toBeDefined();
      view = game.submit(view.version, asAction(option!));
    }

    const restored = MahjongGame.fromReplay(game.exportReplay()).snapshot();
    expect({ ...restored, id: "replay" }).toEqual({ ...view, id: "replay" });
  });

  it("ends at all-last and publishes ranked final scores", () => {
    const game = new MahjongGame({
      character: "yui",
      seed: 7727,
      rules: { roundLimit: 1, returnPoints: 0, hill: 20_000 },
    });
    let view = game.snapshot();
    for (let step = 0; step < 500 && view.phase !== "match-end"; step += 1) {
      const option = view.actions.find((candidate) => candidate.type === "tsumo" || candidate.type === "ron")
        ?? view.actions.find((candidate) => candidate.type === "next-round")
        ?? view.actions.find((candidate) => candidate.type === "pass")
        ?? view.actions.find((candidate) => candidate.type === "discard" && !candidate.riichi)
        ?? view.actions[0];
      expect(option).toBeDefined();
      view = game.submit(view.version, asAction(option!));
    }
    expect(view.phase).toBe("match-end");
    expect(view.allLast).toBe(true);
    expect(view.matchResult?.rankings.map((entry) => entry.rank)).toEqual([1, 2, 3, 4]);
  }, 15_000);

  it("embeds an edited custom character in state and replay", () => {
    const custom = { ...DEFAULT_CUSTOM_CHARACTER, name: "测试雀士", weights: { ...DEFAULT_CUSTOM_CHARACTER.weights, dora: 4.2 } };
    const game = new MahjongGame({ character: "custom", customCharacter: custom, seed: 81 });
    expect(game.snapshot().customCharacter).toEqual(custom);
    expect(game.snapshot().players[0]!.character).toBe("custom");
    expect(game.exportReplay().setup.customCharacter).toEqual(custom);
  });

  it("previews Toki's chosen branch without mutating the live table", () => {
    const game = new MahjongGame({ character: "toki", seed: 3110 });
    const before = game.snapshot();
    const option = before.actions.find((candidate) => candidate.type === "discard" && !candidate.riichi)!;
    const action = asAction(option);
    const future = game.predictFor(0, action);
    expect(game.snapshot()).toEqual(before);
    const actual = game.submit(before.version, action);
    expect({ ...future, id: "same" }).toEqual({ ...actual, id: "same" });
  });

  it("records future sight use and starts Toki's branch-order cooldown deterministically", () => {
    const game = new MahjongGame({ character: "toki", seed: 3110 });
    const before = game.snapshot();
    const option = before.actions.find((candidate) => candidate.type === "discard" && !candidate.riichi)!;
    const action = { ...asAction(option), useAbility: true, abilityCost: 2 } as GameAction;
    const future = game.predictFor(0, action);
    expect(game.snapshot()).toEqual(before);
    expect(future.players[0]!.abilityActive).toBe(false);
    const actual = game.submit(before.version, action);
    expect({ ...future, id: "same" }).toEqual({ ...actual, id: "same" });
    expect({ ...MahjongGame.fromReplay(game.exportReplay()).snapshot(), id: "same" }).toEqual({ ...actual, id: "same" });
  });

  it("lets a human choose Kasumi and Awai IRS before the deal", () => {
    const kasumi = new MahjongGame({ character: "kasumi", seed: 2201 });
    const beforeKasumi = kasumi.snapshot();
    expect(beforeKasumi.phase).toBe("ability");
    expect(beforeKasumi.players[0]!.handCount).toBe(0);
    const kasumiOn = beforeKasumi.actions.find((option) => option.choice === "kasumi-on")!;
    const afterKasumi = kasumi.submit(beforeKasumi.version, asAction(kasumiOn));
    expect(afterKasumi.players[0]!.abilityActive).toBe(true);
    expect(afterKasumi.players[0]!.handCount).toBeGreaterThanOrEqual(13);
    expect({ ...MahjongGame.fromReplay(kasumi.exportReplay()).snapshot(), id: "same" }).toEqual({ ...afterKasumi, id: "same" });

    const awai = new MahjongGame({ character: "awai", seed: 2202 });
    const beforeAwai = awai.snapshot();
    expect(beforeAwai.phase).toBe("ability");
    const awaiOff = beforeAwai.actions.find((option) => option.choice === "awai-off")!;
    const afterAwai = awai.submit(beforeAwai.version, asAction(awaiOff));
    expect(afterAwai.players[0]!.abilityActive).toBe(false);
  });

  it("offers Sawaya's cloud and one Kamuy choice per draw", () => {
    let game = new MahjongGame({ character: "sawaya", seed: 3300 });
    let view = game.snapshot();
    for (let seed = 3301; view.phase !== "ability" && seed < 3360; seed += 1) {
      game = new MahjongGame({ character: "sawaya", seed });
      view = game.snapshot();
    }
    expect(view.phase).toBe("ability");
    const cloud = view.actions.find((option) => option.choice === "sawaya-red-rivals")!;
    view = game.submit(view.version, asAction(cloud));
    const kamuy = view.actions.find((option) => option.choice === "sawaya-at-kor")!;
    expect(kamuy).toBeDefined();
    view = game.submit(view.version, asAction(kamuy));
    expect(view.actions.some((option) => option.type === "ability")).toBe(false);
    expect(view.players[0]!.abilityActive).toBe(true);
  });
});
