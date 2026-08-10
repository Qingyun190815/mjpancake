import { describe, expect, it } from "vitest";
import { CHARACTER_IDS, DEFAULT_CUSTOM_CHARACTER } from "./characters.js";
import { abilityDrawWeight, beginAbilityRound, createAbilityRuntime } from "./abilities.js";
import type { CharacterId, PlayerState, Tile } from "./types.js";

const tile: Tile = { id: "p5-0", type: 13, suit: "p", rank: 5, red: true };

function player(seat: number, character: CharacterId): PlayerState {
  return {
    seat, name: `P${seat}`, character, score: 25_000, hand: [], melds: [], river: [],
    riichi: false, doubleRiichi: false, ippatsu: false, temporaryFuriten: false,
    riichiFuriten: false, isHuman: seat === 0, abilityActive: true,
  };
}

function weight(character: CharacterId): number {
  const players = [player(0, character), player(1, "teru"), player(2, "teru"), player(3, "teru")];
  const states = players.map(() => createAbilityRuntime());
  return abilityDrawWeight({
    ownerSeat: 0, drawingSeat: 0, character, tile, hand: [], melds: [], riverLength: 0,
    round: 0, handNumber: 1, roundLimit: 8, dealer: 0, doraTypes: [13], effective: true,
    state: states[0]!, allPlayers: players, allStates: states, firstRiichiSeat: null, hour: 7,
    ...(character === "custom" ? { customCharacter: DEFAULT_CUSTOM_CHARACTER } : {}),
  });
}

describe("character ability coverage", () => {
  it("evaluates every built-in and edited character as a finite physical-tile weight", () => {
    for (const character of [...CHARACTER_IDS, "custom"] as CharacterId[]) {
      expect(weight(character), character).toBeGreaterThan(0);
      expect(Number.isFinite(weight(character)), character).toBe(true);
    }
  });

  it("keeps Teru's upstream TODO draw hook neutral", () => {
    expect(weight("teru")).toBe(1);
  });

  it("consumes Sawaya's available cloud choices across rounds", () => {
    const state = createAbilityRuntime();
    beginAbilityRound("sawaya", state, () => 0, 8);
    expect(state.redCloud).toBe(true);
    expect(state.redCloudUsed).toBe(true);
    beginAbilityRound("sawaya", state, () => 1, 7);
    expect(state.whiteCloud).toBe(true);
    expect(state.whiteCloudUsed).toBe(true);
  });

  it("matches upstream AI activation choices for Awai and Kasumi", () => {
    const awai = createAbilityRuntime();
    beginAbilityRound("awai", awai, () => 0, 8, { isDealer: false, rank: 1 });
    expect(awai.irsActive).toBe(false);
    beginAbilityRound("awai", awai, () => 0, 7, { isDealer: false, rank: 2 });
    expect(awai.irsActive).toBe(true);

    const kasumi = createAbilityRuntime();
    kasumi.irsActive = false;
    beginAbilityRound("kasumi", kasumi, () => 0, 5, { isDealer: false, rank: 2 });
    expect(kasumi.irsActive).toBe(false);
    beginAbilityRound("kasumi", kasumi, () => 0, 4, { isDealer: false, rank: 2 });
    expect(kasumi.irsActive).toBe(true);
  });

  it("applies every declared custom multiplier", () => {
    const custom = { ...DEFAULT_CUSTOM_CHARACTER, weights: { effective: 2, dora: 2, red: 2, honor: 1, pair: 1, triplet: 1, early: 2, late: 1 } };
    const players = [player(0, "custom"), player(1, "teru"), player(2, "teru"), player(3, "teru")];
    const states = players.map(() => createAbilityRuntime());
    const result = abilityDrawWeight({
      ownerSeat: 0, drawingSeat: 0, character: "custom", tile, hand: [], melds: [], riverLength: 0,
      round: 0, handNumber: 1, roundLimit: 8, dealer: 0, doraTypes: [13], effective: true,
      state: states[0]!, allPlayers: players, allStates: states, firstRiichiSeat: null, hour: 12,
      customCharacter: custom,
    });
    expect(result).toBe(16);
  });
});
