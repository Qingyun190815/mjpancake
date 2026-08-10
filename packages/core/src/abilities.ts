import type { CharacterId, CustomCharacterConfig, Meld, PlayerState, Suit, Tile } from "./types.js";
import { shanten, waitsFor } from "./hand.js";

export interface AbilityRuntime {
  irsActive: boolean;
  dormant: boolean;
  exploded: boolean;
  seeds: number[];
  suit: Suit | null;
  streak: number;
  targetSeat: number | null;
  tokiCooldown: number;
  redCloud: boolean;
  redCloudRivals: boolean;
  whiteCloud: boolean;
  redCloudUsed: boolean;
  whiteCloudUsed: boolean;
  atKor: boolean;
  atKorUsed: boolean;
  huri: boolean;
  huriUses: number;
  paKorTarget: number | null;
  paKorUsed: boolean;
  abilityPromptedAt: number;
}

export interface DrawAbilityContext {
  ownerSeat: number;
  drawingSeat: number;
  character: CharacterId;
  tile: Tile;
  hand: Tile[];
  melds: Meld[];
  riverLength: number;
  round: number;
  handNumber: number;
  roundLimit: number;
  dealer: number;
  doraTypes: number[];
  effective: boolean;
  state: AbilityRuntime;
  allPlayers: PlayerState[];
  allStates: AbilityRuntime[];
  firstRiichiSeat: number | null;
  hour: number;
  customCharacter?: CustomCharacterConfig | undefined;
}

export function createAbilityRuntime(): AbilityRuntime {
  return {
    irsActive: true, dormant: false, exploded: false, seeds: [], suit: null, streak: 0,
    targetSeat: null, tokiCooldown: 0, redCloud: false, redCloudRivals: true, whiteCloud: false,
    redCloudUsed: false, whiteCloudUsed: false, atKor: false, atKorUsed: false,
    huri: false, huriUses: 0, paKorTarget: null, paKorUsed: false, abilityPromptedAt: -1,
  };
}

export function beginAbilityRound(
  character: CharacterId,
  state: AbilityRuntime,
  random: () => number,
  remainingHands: number,
  auto: { isDealer: boolean; rank: number; decide?: boolean | undefined } = { isDealer: true, rank: 2 },
): void {
  const decide = auto.decide ?? true;
  if (character === "suzu" && !state.exploded) {
    const chance = remainingHands < 4 ? 0.25 : 0.1;
    if (random() < chance) state.exploded = true;
  }
  if (character === "kasumi" && decide) {
    if (!state.irsActive && remainingHands < 5 && auto.rank !== 1) state.irsActive = true;
    if (state.irsActive && state.suit === null) state.suit = (["m", "p", "s"] as Suit[])[Math.floor(random() * 3)]!;
  }
  if (character === "awai" && decide) state.irsActive = auto.rank !== 1;
  if (character === "sumire") state.targetSeat = decide ? 1 + Math.floor(random() * 3) : null;
  if (character === "sawaya") {
    state.redCloud = false;
    state.redCloudRivals = true;
    state.whiteCloud = false;
    state.atKor = false;
    state.huri = false;
    state.paKorTarget = null;
    if (decide && auto.isDealer && !state.redCloudUsed) {
      state.redCloud = true;
      state.redCloudUsed = true;
    } else if (decide && auto.isDealer && !state.whiteCloudUsed) {
      state.whiteCloud = true;
      state.whiteCloudUsed = true;
    }
  }
}

function countType(hand: Tile[], type: number): number {
  return hand.filter((tile) => tile.type === type).length;
}

function dominantSuit(hand: Tile[]): Suit | null {
  const counts = (["m", "p", "s"] as Suit[]).map((suit) => hand.filter((tile) => tile.suit === suit).length);
  const max = Math.max(...counts);
  return max > 0 ? (["m", "p", "s"] as Suit[])[counts.indexOf(max)]! : null;
}

function isGuestWind(type: number, dealer: number, seat: number, round: number): boolean {
  if (type < 27 || type > 30) return false;
  const selfWind = 27 + ((seat - dealer + 4) % 4);
  const roundWind = 27 + (round % 4);
  return type !== selfWind && type !== roundWind;
}

export function abilityDrawWeight(context: DrawAbilityContext): number {
  const { character, tile, hand, melds, riverLength, round, handNumber, roundLimit, doraTypes, effective, state } = context;
  const ownDraw = context.ownerSeat === context.drawingSeat;
  let weight = 1;

  // Cross-player fields are evaluated first: they remain physical-tile weights,
  // never fabricated tiles, matching Libsaki Mount's mark model.
  for (let seat = 0; seat < context.allPlayers.length; seat += 1) {
    if (seat === context.drawingSeat) continue;
    const rival = context.allPlayers[seat]!;
    const rivalState = context.allStates[seat]!;
    if (!rival.abilityActive) continue;
    if (rival.character === "kuro" && !rivalState.dormant && doraTypes.includes(tile.type)) weight *= 0.04;
    if (rival.character === "kasumi" && rivalState.suit && tile.suit === rivalState.suit) weight *= 0.08;
    if (rival.character === "sawaya" && rivalState.redCloud && rivalState.redCloudRivals && tile.suit === "z") weight *= 0.03;
    if (rival.character === "sawaya" && rivalState.atKor && tile.suit === "m" && !effective) weight *= 5;
    if (rival.character === "sawaya" && rivalState.paKorTarget === context.drawingSeat && effective) weight *= 12;
    if (rival.character === "awai" && hand.length < 13 && effective) weight *= 0.35;
    if (rival.character === "hatsumi" && ((seat - context.dealer + 4) % 4) === 3 && tile.type >= 27 && tile.type <= 30) {
      weight *= countType(hand, tile.type) > 0 ? 0.12 : 1.8;
    }
    if (rival.character === "sumire" && rivalState.targetSeat === context.drawingSeat) {
      const shooterWaits = waitsFor(rival.hand, rival.melds.length);
      const targetStep = shanten(hand, melds.length);
      const usefulToTarget = shanten([...hand, tile], melds.length) < targetStep;
      if (shooterWaits.includes(tile.type) && !usefulToTarget) weight *= 12;
      else if (!usefulToTarget) weight *= 0.75;
    }
  }

  if (!ownDraw) {
    if (character === "hatsumi" && ((context.ownerSeat - context.dealer + 4) % 4) === 3 && tile.type >= 27 && tile.type <= 30) {
      weight *= countType(hand, tile.type) > 0 ? 0.25 : 1.5;
    }
    return Math.max(0.001, weight);
  }

  if (!context.allPlayers[context.ownerSeat]!.abilityActive) return Math.max(0.001, weight);

  const copies = countType(hand, tile.type);
  switch (character) {
    case "teru":
      // Upstream draw hooks are intentionally TODO; only the previous gain is recorded.
      break;
    case "sumire":
      if (effective) weight *= 1.6;
      break;
    case "takami": {
      const allLast = (round * 4 + handNumber) >= roundLimit;
      const required = state.seeds.filter((type) => type === tile.type).length;
      if (allLast && required > copies) weight *= 30;
      break;
    }
    case "seiko":
      if (melds.filter((meld) => meld.kind !== "chi").length >= 3) weight *= effective ? 5 : 0.7;
      else if (copies === 1 && (tile.type >= 27 || tile.rank === 1 || tile.rank === 9 || tile.rank === 2 || tile.rank === 8)) weight *= 3.2;
      else if (copies === 2) weight *= 0.35;
      break;
    case "awai":
      if (riverLength === 0 && effective) weight *= 4;
      if (copies === 3 && riverLength < 4) weight *= 4;
      break;
    case "kuro":
      if (state.dormant) {
        if (doraTypes.includes(tile.type) || tile.red) weight *= 0.01;
      } else if (doraTypes.includes(tile.type)) weight *= riverLength < 6 && copies < 2 ? 6 : copies < 3 ? 9 : 1.5;
      else if (tile.red) weight *= copies < 2 ? 5 : 2;
      break;
    case "yuu": {
      const lv5 = tile.suit === "m" || tile.type === 33;
      const lv4 = [14, 15, 17, 26].includes(tile.type);
      const lv3 = [9, 11, 13, 18, 22, 24].includes(tile.type);
      weight *= lv5 ? 4 : lv4 ? 2.7 : lv3 ? 1.8 : 1;
      break;
    }
    case "ako":
      if (effective) weight *= 1.5;
      if (doraTypes.includes(tile.type) || tile.red) weight *= 1.7;
      if (melds.some((meld) => meld.kind === "chi") && tile.suit !== "z") weight *= 1.4;
      break;
    case "toki":
      if (effective) weight *= state.tokiCooldown === 0 ? 2.1 : 1.35;
      break;
    case "sera":
      weight *= effective ? 1.55 : 0.94;
      if (doraTypes.includes(tile.type) || tile.red) weight *= 1.7;
      break;
    case "hatsumi":
      if (((context.ownerSeat - context.dealer + 4) % 4) === 3) {
        if (tile.type === 27 || tile.type === 30) weight *= copies < 3 ? 4 : 8;
        if (melds.length >= 2 && (tile.type === 28 || tile.type === 29)) weight *= 7;
      }
      break;
    case "kasumi":
      if (state.suit) {
        if (tile.suit === state.suit) weight *= effective ? 5 : 2.2;
        else if (tile.suit !== "z") weight *= 0.015;
        else weight *= 0.7;
      }
      break;
    case "toyone":
      if (melds.length === 4 && effective) weight *= 12;
      if (context.firstRiichiSeat !== null && context.firstRiichiSeat !== context.ownerSeat && effective) weight *= 6;
      break;
    case "saki":
      if (copies >= 2) weight *= 3.2;
      if (melds.some((meld) => meld.kind === "kan") && effective) weight *= 7;
      else if (effective) weight *= 1.65;
      break;
    case "yuuki":
      weight *= round === 0 ? (effective ? 3.8 : 1) : round < 4 ? (effective ? 1.35 : 1) : (effective ? 0.85 : 1);
      break;
    case "mako":
      if (effective) weight *= riverLength >= 6 ? 2.1 : 1.55;
      break;
    case "nodoka":
      if (effective) weight *= 2.2;
      if (copies === 1) weight *= 1.9;
      break;
    case "hisa":
      if (effective && tile.suit !== "z" && (tile.rank === 3 || tile.rank === 7)) weight *= 2.7;
      else if (effective) weight *= 1.45;
      break;
    case "kazue":
      weight *= round >= 1 && effective ? 2.5 : round === 0 && effective ? 0.9 : 1;
      break;
    case "suzu":
      if (state.exploded && tile.suit !== "z" && tile.rank >= 6) weight *= [0, 0, 0, 0, 0, 0, 1.8, 2.3, 3.3, 4.3][tile.rank]!;
      if (state.exploded && tile.suit === "z") weight *= 1.6;
      break;
    case "kyouko":
      if (riverLength < 7 && effective) weight *= 3.5;
      break;
    case "sawaya":
      if (state.whiteCloud && tile.suit === "s") weight *= 5;
      if (state.redCloud && tile.suit === "z") weight *= 0.03;
      if (state.atKor && (tile.suit === "m" || tile.type === 33)) weight *= 8;
      if (state.huri && isGuestWind(tile.type, context.dealer, context.ownerSeat, round) && copies === 1) weight *= 9;
      if (state.paKorTarget === context.ownerSeat && effective) weight *= 12;
      if (effective) weight *= 1.3;
      break;
    case "huiyu":
      if (effective) weight *= 1.8;
      if (copies === 1 || copies === 2) weight *= 1.35;
      break;
    case "kyouka":
      weight *= copies === 1 ? 1.4 : copies === 2 ? 2.4 : 1;
      break;
    case "shino": {
      const remaining = roundLimit - (round * 4 + handNumber) + 1;
      if (remaining <= 2 && effective) weight *= 3;
      if (remaining <= 2 && (doraTypes.includes(tile.type) || tile.red)) weight *= 2;
      break;
    }
    case "yue": {
      const suit = dominantSuit(hand);
      if (isGuestWind(tile.type, context.dealer, context.ownerSeat, round)) weight *= copies < 3 ? 4 : 1;
      if (suit && tile.suit === suit) weight *= copies >= 2 ? 2.4 : 1.7;
      break;
    }
    case "uta": {
      const suit = dominantSuit(hand);
      if (riverLength >= 5 && suit && tile.suit === suit) weight *= 2.3;
      if (riverLength >= 5 && effective) weight *= 1.6;
      if (riverLength < 5 && effective) weight *= 0.75;
      break;
    }
    case "rio":
      if (context.hour >= 5 && context.hour <= 9 && effective) weight *= 3.3;
      break;
    case "yui":
      if (melds.length === 0 && copies === 1) weight *= riverLength < 6 ? 1.7 : 2.2;
      if (riverLength >= 6 && effective) weight *= 1.8;
      break;
    case "custom": {
      const custom = context.customCharacter;
      if (!custom) break;
      if (effective) weight *= custom.weights.effective;
      if (doraTypes.includes(tile.type)) weight *= custom.weights.dora;
      if (tile.red) weight *= custom.weights.red;
      if (tile.suit === "z") weight *= custom.weights.honor;
      if (copies === 1) weight *= custom.weights.pair;
      if (copies === 2) weight *= custom.weights.triplet;
      weight *= riverLength < 6 ? custom.weights.early : custom.weights.late;
      break;
    }
  }
  return Math.max(0.001, weight);
}
