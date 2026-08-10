export const WINDS = ["东", "南", "西", "北"] as const;

export type Wind = (typeof WINDS)[number];
export type Suit = "m" | "p" | "s" | "z";
export type GamePhase = "ability" | "playing" | "reaction" | "round-end" | "match-end";
export type MeldKind = "chi" | "pon" | "kan";
export type CharacterId =
  | "teru" | "sumire" | "takami" | "seiko" | "awai"
  | "kuro" | "yuu" | "ako" | "toki" | "sera"
  | "hatsumi" | "kasumi" | "toyone" | "saki" | "yuuki" | "mako" | "nodoka" | "hisa"
  | "kazue" | "suzu" | "kyouko" | "sawaya" | "huiyu"
  | "kyouka" | "shino" | "yue" | "uta" | "rio" | "yui"
  | "custom";

export interface RuleConfig {
  fly: boolean;
  headJump: boolean;
  nagashiMangan: boolean;
  ippatsu: boolean;
  uraDora: boolean;
  kanDora: boolean;
  daiminkanPao: boolean;
  redFives: 0 | 3 | 4;
  startingPoints: number;
  returnPoints: number;
  hill: number;
  roundLimit: number;
}

export interface Tile {
  id: string;
  type: number;
  suit: Suit;
  rank: number;
  red: boolean;
}

export interface Meld {
  kind: MeldKind;
  tiles: Tile[];
  from: number;
  open: boolean;
}

export interface RiverTile extends Tile {
  called: boolean;
  riichi: boolean;
}

export interface Character {
  id: CharacterId;
  name: string;
  school: string;
  ability: string;
  description: string;
  color: string;
  portraitUrl?: string;
  avatarUrl?: string;
}

export interface CustomCharacterConfig extends Character {
  id: "custom";
  weights: {
    effective: number;
    dora: number;
    red: number;
    honor: number;
    pair: number;
    triplet: number;
    early: number;
    late: number;
  };
}

export interface PlayerState {
  seat: number;
  name: string;
  character: CharacterId;
  score: number;
  hand: Tile[];
  melds: Meld[];
  river: RiverTile[];
  riichi: boolean;
  doubleRiichi: boolean;
  ippatsu: boolean;
  temporaryFuriten: boolean;
  riichiFuriten: boolean;
  isHuman: boolean;
  abilityActive: boolean;
}

type GameActionPayload =
  | { type: "discard"; tileId: string; riichi?: boolean | undefined }
  | { type: "chi"; tileIds: string[] }
  | { type: "pon"; tileIds: string[] }
  | { type: "kan"; tileIds: string[] }
  | { type: "kakan"; meldIndex: number; tileId: string }
  | { type: "tsumo" }
  | { type: "ron" }
  | { type: "abort-nine-terminals" }
  | { type: "ability"; choice: string }
  | { type: "pass" }
  | { type: "next-round" };

export type GameAction = GameActionPayload & { useAbility?: boolean | undefined; abilityCost?: number | undefined };

export interface ActionOption {
  type: GameAction["type"];
  tileId?: string;
  tileIds?: string[];
  meldIndex?: number;
  choice?: string;
  riichi?: boolean;
  label: string;
}

export interface RoundResult {
  kind: "tsumo" | "ron" | "draw" | "abort" | "nagashi";
  winner: number | null;
  winners: number[];
  from: number | null;
  title: string;
  detail: string;
  yaku: string[];
  han: number;
  fu: number;
  payments: number[];
}

export interface MatchResult {
  rankings: Array<{ seat: number; rank: number; points: number; score: number }>;
}

export interface PublicPlayerState extends Omit<PlayerState, "hand"> {
  hand: Tile[];
  handCount: number;
}

export interface GameSnapshot {
  id: string;
  version: number;
  phase: GamePhase;
  round: number;
  roundWind: Wind;
  handNumber: number;
  honba: number;
  riichiSticks: number;
  dealer: number;
  turn: number;
  humanSeat: number;
  wallRemaining: number;
  doraIndicators: Tile[];
  players: PublicPlayerState[];
  actions: ActionOption[];
  lastDiscard: { seat: number; tile: Tile } | null;
  result: RoundResult | null;
  matchResult: MatchResult | null;
  allLast: boolean;
  log: string[];
  rules: RuleConfig;
  customCharacter: CustomCharacterConfig | null;
}

export interface CreateGameInput {
  character: CharacterId;
  opponents?: [CharacterId | null, CharacterId | null, CharacterId | null] | undefined;
  seed?: number | undefined;
  rules?: { [K in keyof RuleConfig]?: RuleConfig[K] | undefined } | undefined;
  customCharacter?: CustomCharacterConfig | undefined;
}

export interface GameParticipant {
  seat: number;
  name: string;
  character: CharacterId;
}

export interface SubmitActionInput {
  version: number;
  action: GameAction;
}

export interface GameReplay {
  formatVersion: 1;
  createdAt: string;
  environmentHour: number;
  humanSeats: number[];
  setup: Required<Pick<CreateGameInput, "character" | "seed">> & {
    rules: RuleConfig;
    participants: GameParticipant[];
    opponents?: [CharacterId | null, CharacterId | null, CharacterId | null] | undefined;
    customCharacter?: CustomCharacterConfig | undefined;
  };
  actions: Array<{ seat: number; action: GameAction }>;
}
