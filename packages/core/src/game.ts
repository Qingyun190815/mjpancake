import { randomUUID } from "node:crypto";
import { CHARACTER_IDS, CHARACTERS, DEFAULT_CUSTOM_CHARACTER } from "./characters.js";
import { abilityDrawWeight, beginAbilityRound, createAbilityRuntime, type AbilityRuntime } from "./abilities.js";
import { isWinningHand, shanten, waitsFor } from "./hand.js";
import { SeededRandom } from "./random.js";
import { resolveRules } from "./rules.js";
import { scoreCompleteHand, type CompleteHandValue } from "./scoring.js";
import { formatTileNotation, scoreChineseGameHand } from "./tools.js";
import { compareTiles, countsOf, doraType, isTerminalOrHonor, makeDeck, tileLabel } from "./tiles.js";
import { WINDS, type ActionOption, type CharacterId, type CreateGameInput, type CustomCharacterConfig, type GameAction, type GameParticipant, type GameReplay, type GameSnapshot, type MatchResult, type Meld, type PlayerState, type RoundResult, type RuleConfig, type Tile } from "./types.js";

interface ReactionOption extends ActionOption {
  seat: number;
}

interface PendingReaction {
  discarder: number;
  tile: Tile;
  options: ReactionOption[];
  kind: "discard" | "kakan" | "ankan";
  meldIndex?: number;
  kanTileIds?: string[];
  responses: Map<number, ReactionOption | undefined>;
}

export class GameRuleError extends Error {
  constructor(message: string, readonly code = "ILLEGAL_ACTION") {
    super(message);
  }
}

function relativeSeat(from: number, to: number): number {
  return (to - from + 4) % 4;
}

export class MahjongGame {
  readonly id = randomUUID();
  version = 1;

  private readonly random: SeededRandom;
  private readonly rules: RuleConfig;
  private liveWall: Tile[] = [];
  private deadWall: Tile[] = [];
  private players: PlayerState[];
  private phase: GameSnapshot["phase"] = "playing";
  private round = 0;
  private handNumber = 1;
  private honba = 0;
  private riichiSticks = 0;
  private dealer: number;
  private turn: number;
  private kanCount = 0;
  private lastDrawIds: Array<string | null> = [null, null, null, null];
  private lastDrawRinshan = [false, false, false, false];
  private lastDiscard: { seat: number; tile: Tile } | null = null;
  private daiminkanPaoSeat: number | null = null;
  private pendingReaction: PendingReaction | null = null;
  private roundAbilityQueue: number[] = [];
  private pendingAbilitySeat: number | null = null;
  private result: RoundResult | null = null;
  private matchResult: MatchResult | null = null;
  private dealerRepeats = false;
  private totalDiscards = 0;
  private anyCall = false;
  private firstRiichiSeat: number | null = null;
  private forbiddenDiscardTypes: Array<Set<number>> = [new Set(), new Set(), new Set(), new Set()];
  private abilityStates: AbilityRuntime[] = [];
  private readonly seed: number;
  private readonly environmentHour: number;
  private readonly replayActions: Array<{ seat: number; action: GameAction }> = [];
  private readonly initialCharacter: CreateGameInput["character"];
  private readonly initialOpponents: CreateGameInput["opponents"];
  private readonly humanSeats: Set<number>;
  private readonly participants: GameParticipant[];
  private readonly customCharacter: CustomCharacterConfig | null;
  private log: string[] = [];

  constructor(
    input: CreateGameInput,
    environmentHour = new Date().getHours(),
    participants?: GameParticipant[],
  ) {
    const seed = input.seed ?? Date.now();
    this.seed = seed;
    this.environmentHour = environmentHour;
    this.initialCharacter = input.character;
    this.initialOpponents = input.opponents ? [...input.opponents] : undefined;
    this.customCharacter = input.character === "custom" ? structuredClone(input.customCharacter ?? DEFAULT_CUSTOM_CHARACTER) : null;
    const resolvedParticipants = participants ?? [{
      seat: 0,
      name: input.character === "custom" ? this.customCharacter!.name : CHARACTERS[input.character].name,
      character: input.character,
    }];
    this.participants = structuredClone(resolvedParticipants);
    this.humanSeats = new Set(resolvedParticipants.map((participant) => participant.seat));
    this.random = new SeededRandom(seed);
    this.rules = resolveRules(input.rules);
    this.dealer = this.random.int(4);
    this.turn = this.dealer;
    const participantBySeat = new Map(resolvedParticipants.map((participant) => [participant.seat, participant]));
    const selectedCharacters = new Set([
      ...resolvedParticipants.map((participant) => participant.character),
      ...(input.opponents ?? []).filter((character): character is CharacterId => character !== null),
    ]);
    const aiCharacters = this.random.shuffle([...CHARACTER_IDS].filter((character) => !selectedCharacters.has(character)));
    let randomAiIndex = 0;
    this.players = Array.from({ length: 4 }, (_, seat): PlayerState => {
      const participant = participantBySeat.get(seat);
      const assignedOpponent = seat > 0 ? input.opponents?.[seat - 1] : null;
      const character = participant?.character ?? assignedOpponent ?? aiCharacters[randomAiIndex++ % aiCharacters.length]!;
      return {
        seat,
        name: participant?.name ?? CHARACTERS[character].name,
        character,
        score: this.rules.startingPoints,
        hand: [],
        melds: [],
        river: [],
        riichi: false,
        doubleRiichi: false,
        ippatsu: false,
        temporaryFuriten: false,
        riichiFuriten: false,
        isHuman: this.humanSeats.has(seat),
        abilityActive: true,
      };
    });
    this.abilityStates = this.players.map((player) => {
      const state = createAbilityRuntime();
      if (player.character === "kasumi") state.irsActive = false;
      return state;
    });
    const yuuki = this.players.find((player) => player.character === "yuuki");
    if (yuuki && this.random.next() < 0.9) {
      this.dealer = yuuki.seat;
      this.turn = this.dealer;
    }
    this.startRound();
    this.advanceUntilHuman();
  }

  snapshot(viewer = 0): GameSnapshot {
    return {
      id: this.id,
      version: this.version,
      phase: this.phase,
      round: this.round,
      roundWind: WINDS[this.round % 4]!,
      handNumber: this.handNumber,
      honba: this.honba,
      riichiSticks: this.riichiSticks,
      dealer: this.dealer,
      turn: this.turn,
      humanSeat: viewer,
      wallRemaining: this.liveWall.length,
      doraIndicators: this.getDoraIndicators(),
      players: this.players.map((player) => ({
        ...player,
        hand: player.seat === viewer ? [...player.hand] : [],
        handCount: player.hand.length,
        melds: player.melds.map((meld) => ({ ...meld, tiles: [...meld.tiles] })),
        river: [...player.river],
      })),
      actions: this.humanSeats.has(viewer) ? this.actionOptionsFor(viewer) : [],
      lastDiscard: this.lastDiscard,
      result: this.result,
      matchResult: this.matchResult,
      allLast: this.isAllLast(),
      log: this.log.slice(-18),
      rules: this.rules,
      customCharacter: this.customCharacter,
    };
  }

  submit(version: number, action: GameAction): GameSnapshot {
    return this.submitFor(0, version, action);
  }

  submitFor(seat: number, version: number, action: GameAction): GameSnapshot {
    if (!this.humanSeats.has(seat)) throw new GameRuleError("该座位不是人工玩家", "INVALID_SEAT");
    if (version !== this.version) throw new GameRuleError("牌局状态已更新，请刷新后重试", "VERSION_CONFLICT");
    const legal = this.actionOptionsFor(seat);
    const option = legal.find((candidate) => this.matches(candidate, action));
    if (!option) throw new GameRuleError("当前不能执行这个操作");
    if (action.useAbility) {
      const player = this.players[seat]!;
      const cost = action.abilityCost ?? 0;
      if (player.character !== "toki" || this.phase !== "playing" || seat !== this.turn
        || this.abilityStates[seat]!.tokiCooldown > 0 || !Number.isInteger(cost) || cost < 0 || cost > 12 || cost % 2 !== 0) {
        throw new GameRuleError("当前不能使用未来视", "ABILITY_UNAVAILABLE");
      }
    }

    if (action.type === "ability") {
      this.applyAbilityChoice(seat, action.choice);
    } else if (this.phase === "round-end" && action.type === "next-round") {
      if (seat !== 0) throw new GameRuleError("只有房主可以开始下一局");
      this.beginNextRound();
    } else if (this.phase === "reaction") {
      this.pendingReaction!.responses.set(seat, action.type === "pass" ? undefined : { ...option, seat });
      this.resolveReaction();
    } else {
      this.applyTurnAction(seat, action);
    }
    if (action.useAbility) {
      this.abilityStates[seat]!.tokiCooldown = action.abilityCost ?? 0;
      this.players[seat]!.abilityActive = this.abilityStates[seat]!.tokiCooldown === 0;
    } else if (action.type !== "ability" && this.players[seat]!.character === "toki" && this.abilityStates[seat]!.tokiCooldown > 0) {
      this.abilityStates[seat]!.tokiCooldown -= 1;
      this.players[seat]!.abilityActive = this.abilityStates[seat]!.tokiCooldown === 0;
    }
    this.advanceUntilHuman();
    this.replayActions.push({ seat, action: structuredClone(action) });
    this.version += 1;
    return this.snapshot();
  }

  predictFor(seat: number, action: GameAction): GameSnapshot {
    if (!this.humanSeats.has(seat)) throw new GameRuleError("该座位不是人工玩家", "INVALID_SEAT");
    const legal = this.actionOptionsFor(seat);
    if (!legal.some((candidate) => this.matches(candidate, action))) throw new GameRuleError("当前不能预见这个行动", "ILLEGAL_ACTION");
    const future = MahjongGame.fromReplay(this.exportReplay());
    return future.submitFor(seat, future.version, action);
  }

  exportReplay(): GameReplay {
    return {
      formatVersion: 1,
      createdAt: new Date().toISOString(),
      environmentHour: this.environmentHour,
      humanSeats: [...this.humanSeats],
      setup: {
        character: this.initialCharacter,
        seed: this.seed,
        rules: this.rules,
        participants: structuredClone(this.participants),
        ...(this.initialOpponents ? { opponents: structuredClone(this.initialOpponents) } : {}),
        ...(this.customCharacter ? { customCharacter: structuredClone(this.customCharacter) } : {}),
      },
      actions: structuredClone(this.replayActions),
    };
  }

  static fromReplay(replay: GameReplay): MahjongGame {
    if (replay.formatVersion !== 1) throw new GameRuleError("不支持的牌谱版本", "BAD_REPLAY");
    const game = new MahjongGame(replay.setup, replay.environmentHour, replay.setup.participants);
    for (const step of replay.actions) game.submitFor(step.seat, game.version, step.action);
    return game;
  }

  private matches(option: ActionOption, action: GameAction): boolean {
    if (option.type !== action.type) return false;
    if (action.type === "discard") return option.tileId === action.tileId && Boolean(option.riichi) === Boolean(action.riichi);
    if (action.type === "kakan") return option.meldIndex === action.meldIndex && option.tileId === action.tileId;
    if (action.type === "ability") return option.choice === action.choice;
    if (action.type === "chi" || action.type === "pon" || action.type === "kan") {
      return [...(option.tileIds ?? [])].sort().join("|") === [...action.tileIds].sort().join("|");
    }
    return true;
  }

  private startRound(): void {
    this.deadWall = [];
    this.liveWall = [];
    this.kanCount = 0;
    this.lastDiscard = null;
    this.daiminkanPaoSeat = null;
    this.pendingReaction = null;
    this.roundAbilityQueue = [];
    this.pendingAbilitySeat = null;
    this.result = null;
    this.matchResult = null;
    this.phase = "playing";
    this.turn = this.dealer;
    this.lastDrawIds = [null, null, null, null];
    this.lastDrawRinshan = [false, false, false, false];
    this.totalDiscards = 0;
    this.anyCall = false;
    this.firstRiichiSeat = null;
    this.forbiddenDiscardTypes = [new Set(), new Set(), new Set(), new Set()];

    const ranks = new Map([...this.players]
      .sort((left, right) => right.score - left.score || left.seat - right.seat)
      .map((player, index) => [player.seat, index + 1]));
    for (const player of this.players) {
      player.hand = [];
      player.melds = [];
      player.river = [];
      player.riichi = false;
      player.doubleRiichi = false;
      player.ippatsu = false;
      player.temporaryFuriten = false;
      player.riichiFuriten = false;
      const state = this.abilityStates[player.seat]!;
      if (player.isHuman && player.character === "awai") state.irsActive = false;
      beginAbilityRound(
        player.character,
        state,
        () => this.random.next(),
        this.rules.roundLimit - (this.round * 4 + this.handNumber) + 1,
        { isDealer: player.seat === this.dealer, rank: ranks.get(player.seat) ?? 4, decide: !player.isHuman },
      );
      if (player.character === "sumire" && state.targetSeat !== null) state.targetSeat = (player.seat + state.targetSeat) % 4;
      player.abilityActive = player.character === "kuro" ? !state.dormant
        : player.character === "suzu" ? state.exploded
          : player.character === "toki" ? state.tokiCooldown === 0
            : player.character === "kasumi" || player.character === "awai" ? state.irsActive
              : player.character === "sawaya" ? state.redCloud || state.whiteCloud
                : true;
    }

    this.roundAbilityQueue = this.players.filter((player) => {
      if (!player.isHuman) return false;
      const state = this.abilityStates[player.seat]!;
      if (player.character === "kasumi") return !state.irsActive;
      if (player.character === "awai") return true;
      return player.character === "sawaya" && player.seat === this.dealer && (!state.redCloudUsed || !state.whiteCloudUsed);
    }).map((player) => player.seat);
    this.pendingAbilitySeat = this.roundAbilityQueue.shift() ?? null;
    if (this.pendingAbilitySeat !== null) {
      this.phase = "ability";
      this.log = [`${WINDS[this.round % 4]}${this.handNumber}局 · 能力选择`];
      return;
    }
    this.dealRound();
  }

  private dealRound(): void {
    this.phase = "playing";
    let deck = makeDeck(this.random, this.rules.redFives);
    this.deadWall = deck.splice(0, 14);
    this.liveWall = deck;
    for (let tile = 0; tile < 13; tile += 1) {
      for (let seat = 0; seat < 4; seat += 1) this.players[seat]!.hand.push(this.drawFor(seat));
    }
    for (let attempt = 0; attempt < 100 && !this.players.every((player) => this.validInitialHand(player, attempt)); attempt += 1) {
      deck = makeDeck(this.random, this.rules.redFives);
      this.deadWall = deck.splice(0, 14);
      this.liveWall = deck;
      for (const player of this.players) player.hand = [];
      for (let tile = 0; tile < 13; tile += 1) {
        for (let seat = 0; seat < 4; seat += 1) this.players[seat]!.hand.push(this.liveWall.shift()!);
      }
    }
    this.drawTile(this.dealer);
    this.log = [`${WINDS[this.round % 4]}${this.handNumber}局 · ${this.honba}本场`, `${this.players[this.dealer]!.name}坐庄`];
  }

  private validInitialHand(player: PlayerState, attempt: number): boolean {
    const counts = countsOf(player.hand);
    const pairs = counts.filter((count) => count === 2).length;
    const hasTriplet = counts.some((count) => count >= 3);
    const yaoCount = player.hand.filter((tile) => isTerminalOrHonor(tile.type)).length;
    const yaoPairs = counts.filter((count, type) => count === 2 && isTerminalOrHonor(type)).length;
    const step = shanten(player.hand);
    const seatWind = 27 + ((player.seat - this.dealer + 4) % 4);
    const roundWind = 27 + (this.round % 4);
    const hasYakuhaiPair = [seatWind, roundWind, 31, 32, 33].some((type) => counts[type]! >= 2);
    const hatsumi = this.players.find((candidate) => candidate.character === "hatsumi");
    const awai = this.players.find((candidate) => candidate.character === "awai");
    if (hatsumi && hatsumi.seat !== player.seat && ((hatsumi.seat - this.dealer + 4) % 4) === 3 && attempt < 80) {
      if (counts[27]! > 1 || counts[30]! > 1) return false;
    }
    if (awai && awai.seat !== player.seat && attempt < 70 && step < 4) return false;
    switch (player.character) {
      case "kuro": {
        if (!player.abilityActive || attempt > 80) return true;
        const doraCount = this.getDoraTypes().reduce((sum, type) => sum + counts[type]!, 0);
        const redCount = player.hand.filter((tile) => tile.red).length;
        return doraCount >= 1 && doraCount <= 2 && redCount >= 1 && redCount <= 3;
      }
      case "sumire": return attempt > 80 || hasYakuhaiPair || yaoCount <= 3;
      case "seiko": return attempt > 80 || (!hasTriplet && yaoPairs >= 2);
      case "toki": return attempt > 10 || step <= 4;
      case "yuuki": return this.round !== 0 || this.honba >= 3 || attempt > 10 || step <= 3;
      case "kasumi": return !player.abilityActive || attempt > 80 || (step >= 2 && player.hand.filter((tile) => tile.suit === "z").length <= 5);
      case "sawaya": return !this.abilityStates[player.seat]!.whiteCloud || attempt > 80 || player.hand.filter((tile) => tile.suit === "s").length >= 8;
      case "suzu": return attempt > 10 || !counts.some((count) => count === 4);
      case "kyouko": return attempt > 30 || (step <= 2 && (yaoCount < 3 || hasYakuhaiPair));
      case "shino": return attempt > 80 || (!hasTriplet && pairs <= 2);
      case "awai": return !player.abilityActive || attempt > 50 || step <= 1;
      default: return true;
    }
  }

  private getDoraIndicators(): Tile[] {
    const indicators: Tile[] = [];
    const count = this.rules.kanDora ? this.kanCount : 0;
    for (let index = 0; index <= count; index += 1) {
      const tile = this.deadWall[4 + index * 2];
      if (tile) indicators.push(tile);
    }
    return indicators;
  }

  private getUraIndicators(): Tile[] {
    return this.getDoraIndicators().map((_, index) => this.deadWall[5 + index * 2]).filter((tile): tile is Tile => Boolean(tile));
  }

  private getDoraTypes(): number[] {
    return this.getDoraIndicators().map((indicator) => doraType(indicator.type));
  }

  private drawFor(seat: number): Tile {
    if (this.liveWall.length === 0) throw new GameRuleError("牌山已空");
    const player = this.players[seat]!;
    const doraTypes = this.getDoraTypes();
    const currentShanten = shanten(player.hand, player.melds.length);
    const effectiveByType = new Map<number, boolean>();
    const weights = this.liveWall.map((tile) => {
      let effective = effectiveByType.get(tile.type);
      if (effective === undefined) {
        effective = shanten([...player.hand, tile], player.melds.length) < currentShanten;
        effectiveByType.set(tile.type, effective);
      }
      return abilityDrawWeight({
        ownerSeat: seat, drawingSeat: seat, character: player.character, tile, hand: player.hand,
        melds: player.melds, riverLength: player.river.length, round: this.round, handNumber: this.handNumber,
        roundLimit: this.rules.roundLimit, dealer: this.dealer, doraTypes, effective,
        state: this.abilityStates[seat]!, allPlayers: this.players, allStates: this.abilityStates,
        firstRiichiSeat: this.firstRiichiSeat, hour: this.environmentHour,
        ...(this.customCharacter ? { customCharacter: this.customCharacter } : {}),
      });
    });
    const index = this.random.weightedIndex(weights);
    return this.liveWall.splice(index, 1)[0]!;
  }

  private drawTile(seat: number): void {
    if (this.liveWall.length === 0) {
      this.finishDraw();
      return;
    }
    const tile = this.drawFor(seat);
    this.players[seat]!.hand.push(tile);
    this.players[seat]!.temporaryFuriten = false;
    this.forbiddenDiscardTypes[seat]!.clear();
    this.lastDrawIds[seat] = tile.id;
    this.lastDrawRinshan[seat] = false;
    this.turn = seat;
  }

  private drawRinshan(seat: number): void {
    const tile = this.deadWall[this.kanCount - 1];
    if (!tile || this.liveWall.length === 0) {
      this.finishDraw();
      return;
    }
    this.liveWall.pop();
    this.players[seat]!.hand.push(tile);
    this.players[seat]!.temporaryFuriten = false;
    this.lastDrawIds[seat] = tile.id;
    this.lastDrawRinshan[seat] = true;
    this.turn = seat;
  }

  private roundAbilityOptions(seat: number): ActionOption[] {
    if (seat !== this.pendingAbilitySeat) return [];
    const player = this.players[seat]!;
    const state = this.abilityStates[seat]!;
    if (player.character === "kasumi") return [
      { type: "ability", choice: "kasumi-on", label: "降神 · 启用绝一门" },
      { type: "ability", choice: "kasumi-off", label: "本局不降神" },
    ];
    if (player.character === "awai") return [
      { type: "ability", choice: "awai-on", label: "启用双立直支配" },
      { type: "ability", choice: "awai-off", label: "本局关闭支配" },
    ];
    if (player.character === "sawaya") {
      const options: ActionOption[] = [];
      if (!state.redCloudUsed) {
        options.push({ type: "ability", choice: "sawaya-red-rivals", label: "红云 · 封锁他家字牌" });
        options.push({ type: "ability", choice: "sawaya-red-self", label: "红云 · 封锁自己字牌" });
      }
      if (!state.whiteCloudUsed) options.push({ type: "ability", choice: "sawaya-white", label: "白云 · 索子支配" });
      options.push({ type: "ability", choice: "sawaya-cloud-off", label: "本局不用云牌" });
      return options;
    }
    return [];
  }

  private drawnAbilityOptions(seat: number): ActionOption[] {
    const player = this.players[seat]!;
    if (!player.isHuman || seat !== this.turn) return [];
    const state = this.abilityStates[seat]!;
    if (player.character === "sumire" && state.targetSeat === null && state.abilityPromptedAt !== this.totalDiscards) {
      const base = player.hand.filter((tile) => tile.id !== this.lastDrawIds[seat]);
      const firstReady = waitsFor(base, player.melds.length).length > 0 && this.players.every((rival) => rival.seat === seat || waitsFor(rival.hand, rival.melds.length).length === 0);
      if (firstReady && player.melds.every((meld) => !meld.open) && !player.riichi) return [
        { type: "ability", choice: "sumire-right", label: "神箭手 · 瞄准下家" },
        { type: "ability", choice: "sumire-cross", label: "神箭手 · 瞄准对家" },
        { type: "ability", choice: "sumire-left", label: "神箭手 · 瞄准上家" },
        { type: "ability", choice: "sumire-off", label: "暂不瞄准" },
      ];
    }
    if (player.character === "sawaya" && state.abilityPromptedAt !== this.totalDiscards) {
      const options: ActionOption[] = [];
      if (!state.atKorUsed) options.push({ type: "ability", choice: "sawaya-at-kor", label: "神威 · 万子与红中" });
      if (state.huriUses < 2) options.push({ type: "ability", choice: "sawaya-huri", label: "神威 · 客风成对" });
      const base = player.hand.filter((tile) => tile.id !== this.lastDrawIds[seat]);
      if (!state.paKorUsed && waitsFor(base, player.melds.length).length > 0) {
        options.push({ type: "ability", choice: "sawaya-pa-kor-right", label: "神威 · 炮饵下家" });
        options.push({ type: "ability", choice: "sawaya-pa-kor-cross", label: "神威 · 炮饵对家" });
        options.push({ type: "ability", choice: "sawaya-pa-kor-left", label: "神威 · 炮饵上家" });
      }
      return options;
    }
    return [];
  }

  private applyAbilityChoice(seat: number, choice: string): void {
    const player = this.players[seat]!;
    const state = this.abilityStates[seat]!;
    if (choice === "kasumi-on") {
      state.irsActive = true;
      state.suit ??= (["m", "p", "s"] as const)[this.random.int(3)]!;
    } else if (choice === "kasumi-off") state.irsActive = false;
    else if (choice === "awai-on") state.irsActive = true;
    else if (choice === "awai-off") state.irsActive = false;
    else if (choice === "sawaya-red-rivals" || choice === "sawaya-red-self") {
      state.redCloud = true; state.redCloudRivals = choice === "sawaya-red-rivals"; state.redCloudUsed = true;
    } else if (choice === "sawaya-white") {
      state.whiteCloud = true; state.whiteCloudUsed = true;
    } else if (choice.startsWith("sumire-")) {
      const offsets: Record<string, number> = { "sumire-right": 1, "sumire-cross": 2, "sumire-left": 3 };
      state.targetSeat = offsets[choice] === undefined ? null : (seat + offsets[choice]!) % 4;
      state.abilityPromptedAt = this.totalDiscards;
    } else if (choice === "sawaya-at-kor") {
      state.atKor = true; state.atKorUsed = true; state.abilityPromptedAt = this.totalDiscards;
    } else if (choice === "sawaya-huri") {
      state.huri = true; state.huriUses += 1; state.abilityPromptedAt = this.totalDiscards;
    } else if (choice.startsWith("sawaya-pa-kor-")) {
      const offset = choice.endsWith("right") ? 1 : choice.endsWith("cross") ? 2 : 3;
      state.paKorTarget = (seat + offset) % 4; state.paKorUsed = true; state.abilityPromptedAt = this.totalDiscards;
    }
    player.abilityActive = player.character === "kasumi" || player.character === "awai" ? state.irsActive
      : player.character === "sawaya" ? state.redCloud || state.whiteCloud || state.atKor || state.huri || state.paKorTarget !== null
        : player.character === "sumire" ? state.targetSeat !== null : player.abilityActive;
    this.log.push(`${player.name} 选择能力：${choice}`);

    if (this.phase === "ability") {
      this.pendingAbilitySeat = this.roundAbilityQueue.shift() ?? null;
      if (this.pendingAbilitySeat === null) this.dealRound();
    }
  }

  private actionOptionsFor(seat: number): ActionOption[] {
    if (this.phase === "ability") return this.roundAbilityOptions(seat);
    if (this.phase === "round-end") return seat === 0 ? [{ type: "next-round", label: "下一局" }] : [];
    if (this.phase === "match-end") return [];
    if (this.phase === "reaction") {
      if (!this.pendingReaction || this.pendingReaction.responses.has(seat)) return [];
      const options = this.pendingReaction.options.filter((option) => option.seat === seat).map(({ seat: _seat, ...option }) => option);
      return options.length > 0 ? [...options, { type: "pass", label: "跳过" }] : [];
    }
    if (seat !== this.turn) return [];

    const player = this.players[seat]!;
    const options: ActionOption[] = this.drawnAbilityOptions(seat);
    if (isWinningHand(player.hand, player.melds.length)) {
      const value = this.valueHand(seat, player.hand, true);
      const drawn = player.hand.find((tile) => tile.id === this.lastDrawIds[seat]);
      const chineseLegal = player.character !== "huiyu" || scoreChineseGameHand(player.hand, player.melds, {
        tsumo: true,
        selfWind: (1 + ((seat - this.dealer + 4) % 4)) as 1 | 2 | 3 | 4,
        roundWind: (1 + (this.round % 4)) as 1 | 2 | 3 | 4,
        ...(drawn ? { winningTile: formatTileNotation([drawn]) } : {}),
        duringKan: this.lastDrawRinshan[seat]!, emptyWall: this.liveWall.length === 0,
        lastCopy: drawn ? this.liveWall.every((candidate) => candidate.type !== drawn.type) : false,
      }).legal;
      if (value.hasYaku && chineseLegal) options.push({ type: "tsumo", label: "自摸" });
    }

    if (!this.anyCall && player.river.length === 0) {
      const terminals = new Set(player.hand.filter((tile) => tile.type >= 27 || tile.rank === 1 || tile.rank === 9).map((tile) => tile.type));
      if (terminals.size >= 9) options.push({ type: "abort-nine-terminals", label: "九种九牌" });
    }

    const groups = new Map<number, Tile[]>();
    for (const tile of player.hand) groups.set(tile.type, [...(groups.get(tile.type) ?? []), tile]);
    for (const tiles of groups.values()) {
      if (tiles.length === 4) {
        const after = player.hand.filter((tile) => !tiles.some((quad) => quad.id === tile.id));
        const allowedAfterRiichi = !player.riichi || (
          tiles.some((tile) => tile.id === this.lastDrawIds[seat])
          && this.sameWaits(
            player.hand.filter((tile) => tile.id !== this.lastDrawIds[seat]), player.melds.length,
            after, player.melds.length + 1,
          )
        );
        if (allowedAfterRiichi) options.push({ type: "kan", tileIds: tiles.map((tile) => tile.id), label: `暗杠 ${tileLabel(tiles[0]!)}` });
      }
    }
    if (!player.riichi) {
      player.melds.forEach((meld, meldIndex) => {
        if (meld.kind !== "pon") return;
        const tile = player.hand.find((candidate) => candidate.type === meld.tiles[0]!.type);
        if (tile) options.push({ type: "kakan", meldIndex, tileId: tile.id, label: `加杠 ${tileLabel(tile)}` });
      });
    }

    const candidates = player.riichi
      ? player.hand.filter((tile) => tile.id === this.lastDrawIds[seat])
      : player.hand.filter((tile) => !this.forbiddenDiscardTypes[seat]!.has(tile.type));
    for (const tile of candidates) {
      options.push({ type: "discard", tileId: tile.id, label: `打 ${tileLabel(tile)}` });
      if (!player.riichi && player.melds.every((meld) => !meld.open) && player.score >= 1_000) {
        const after = player.hand.filter((candidate) => candidate.id !== tile.id);
        if (waitsFor(after, player.melds.length).length > 0) {
          options.push({ type: "discard", tileId: tile.id, riichi: true, label: `立直 · ${tileLabel(tile)}` });
        }
      }
    }
    return options;
  }

  private applyTurnAction(seat: number, action: GameAction): void {
    if (action.type === "tsumo") {
      this.finishWin(seat, null);
      return;
    }
    if (action.type === "kan") {
      this.concealedKan(seat, action.tileIds);
      return;
    }
    if (action.type === "kakan") {
      this.startAddedKan(seat, action.meldIndex, action.tileId);
      return;
    }
    if (action.type === "abort-nine-terminals") {
      this.finishAbort("九种九牌");
      return;
    }
    if (action.type !== "discard") throw new GameRuleError("这不是摸牌阶段的操作");
    this.discard(seat, action.tileId, Boolean(action.riichi));
  }

  private discard(seat: number, tileId: string, riichi: boolean): void {
    const player = this.players[seat]!;
    const wasRiichi = player.riichi;
    const index = player.hand.findIndex((tile) => tile.id === tileId);
    if (index < 0) throw new GameRuleError("手牌中没有这张牌");
    const tile = player.hand.splice(index, 1)[0]!;
    this.daiminkanPaoSeat = null;
    if (riichi) {
      player.riichi = true;
      player.doubleRiichi = player.river.length === 0 && !this.anyCall;
      player.ippatsu = this.rules.ippatsu;
      player.score -= 1_000;
      this.riichiSticks += 1;
      this.log.push(`${player.name} 宣告立直`);
      if (this.firstRiichiSeat === null) this.firstRiichiSeat = seat;
    }
    if (player.character === "kuro" && player.abilityActive && this.getDoraTypes().includes(tile.type)) {
      player.abilityActive = false;
      this.abilityStates[seat]!.dormant = true;
      this.log.push(`${player.name}舍弃宝牌，「龙王」沉寂`);
    }
    player.river.push({ ...tile, called: false, riichi });
    if (player.character === "takami" && player.river.length === 1 && this.round * 4 + this.handNumber < this.rules.roundLimit && this.abilityStates[seat]!.seeds.length < 13) {
      this.abilityStates[seat]!.seeds.push(tile.type);
    }
    this.forbiddenDiscardTypes[seat]!.clear();
    this.totalDiscards += 1;
    if (wasRiichi) player.ippatsu = false;
    this.lastDrawIds[seat] = null;
    this.lastDiscard = { seat, tile };
    this.log.push(`${player.name} 打出 ${tileLabel(tile)}`);
    this.openReactionWindow(seat, tile);
  }

  private concealedKan(seat: number, tileIds: string[]): void {
    const player = this.players[seat]!;
    const tiles = tileIds.map((id) => player.hand.find((tile) => tile.id === id));
    if (tiles.some((tile) => !tile) || new Set(tiles.map((tile) => tile!.type)).size !== 1) throw new GameRuleError("暗杠牌组无效");
    this.openKanReaction(seat, tiles[0]!, "ankan", undefined, tileIds);
  }

  private openReactionWindow(discarder: number, tile: Tile): void {
    const options: ReactionOption[] = [];
    for (let offset = 1; offset < 4; offset += 1) {
      const seat = (discarder + offset) % 4;
      const player = this.players[seat]!;
      const withPick = [...player.hand, tile];
      if (isWinningHand(withPick, player.melds.length)) {
        const value = this.valueHand(seat, withPick, false);
        const chineseLegal = player.character !== "huiyu" || scoreChineseGameHand(withPick, player.melds, {
          tsumo: false,
          selfWind: (1 + ((seat - this.dealer + 4) % 4)) as 1 | 2 | 3 | 4,
          roundWind: (1 + (this.round % 4)) as 1 | 2 | 3 | 4,
          winningTile: formatTileNotation([tile]),
          lastCopy: this.liveWall.every((candidate) => candidate.type !== tile.type),
        }).legal;
        if (value.hasYaku && chineseLegal && !this.isFuriten(seat, tile.type)) options.push({ seat, type: "ron", label: "荣和" });
      }
      if (player.riichi) continue;
      const same = player.hand.filter((candidate) => candidate.type === tile.type);
      if (same.length >= 2) options.push({ seat, type: "pon", tileIds: same.slice(0, 2).map((item) => item.id), label: `碰 ${tileLabel(tile)}` });
      if (same.length >= 3) options.push({ seat, type: "kan", tileIds: same.slice(0, 3).map((item) => item.id), label: `杠 ${tileLabel(tile)}` });
      if (seat === (discarder + 1) % 4 && tile.suit !== "z") {
        for (const pair of this.chiPairs(player.hand, tile)) {
          options.push({ seat, type: "chi", tileIds: pair.map((item) => item.id), label: `吃 ${pair.map(tileLabel).join("·")}` });
        }
      }
    }
    this.pendingReaction = { discarder, tile, options, kind: "discard", responses: new Map() };
    this.phase = "reaction";
    this.resolveReaction();
  }

  private chiPairs(hand: Tile[], pick: Tile): Tile[][] {
    const byRank = (rank: number) => hand.filter((tile) => tile.suit === pick.suit && tile.rank === rank);
    const patterns = [[pick.rank - 2, pick.rank - 1], [pick.rank - 1, pick.rank + 1], [pick.rank + 1, pick.rank + 2]];
    const pairs: Tile[][] = [];
    for (const [left, right] of patterns) {
      if (!left || !right || left < 1 || right > 9) continue;
      const first = byRank(left)[0];
      const second = byRank(right)[0];
      if (first && second) pairs.push([first, second]);
    }
    return pairs;
  }

  private resolveReaction(): void {
    const pending = this.pendingReaction;
    if (!pending) return;
    const waiting = new Set(pending.options.filter((option) => this.players[option.seat]!.isHuman).map((option) => option.seat));
    if ([...waiting].some((seat) => !pending.responses.has(seat))) return;
    for (const seat of waiting) {
      const passedRon = pending.options.some((option) => option.seat === seat && option.type === "ron") && pending.responses.get(seat)?.type !== "ron";
      if (!passedRon) continue;
      const player = this.players[seat]!;
      if (player.riichi) player.riichiFuriten = true;
      else player.temporaryFuriten = true;
    }
    const claims: ReactionOption[] = [];
    for (const response of pending.responses.values()) if (response) claims.push(response);
    const seats = new Set(pending.options.map((option) => option.seat));
    for (const seat of seats) {
      if (this.players[seat]!.isHuman) continue;
      const choice = this.chooseAiReaction(seat, pending.options.filter((option) => option.seat === seat));
      if (choice) claims.push(choice);
    }
    const priority: Record<string, number> = { ron: 3, kan: 2, pon: 2, chi: 1 };
    claims.sort((left, right) => (priority[right.type] ?? 0) - (priority[left.type] ?? 0) || relativeSeat(pending.discarder, left.seat) - relativeSeat(pending.discarder, right.seat));
    const winner = claims[0];
    this.pendingReaction = null;

    if (!winner) {
      if (pending.kind === "discard") {
        this.phase = "playing";
        if (this.checkAbortAfterDiscard()) return;
        this.drawTile((pending.discarder + 1) % 4);
      } else {
        this.finishKanAfterPass(pending);
      }
      return;
    }
    if (winner.type === "ron") {
      const rons = claims.filter((claim) => claim.type === "ron");
      if (!this.rules.headJump && rons.length === 3) {
        this.finishAbort("三家和了");
      } else {
        const selected = this.rules.headJump ? [winner] : rons;
        this.finishMultiRon(selected.map((claim) => claim.seat), pending.discarder, pending.kind !== "discard");
      }
      return;
    }
    this.applyCall(winner, pending);
  }

  private chooseAiReaction(seat: number, options: ReactionOption[]): ReactionOption | undefined {
    const ron = options.find((option) => option.type === "ron");
    if (ron) return ron;
    const player = this.players[seat]!;
    if (player.character === "kuro" || player.character === "toyone") return undefined;
    if (this.aiThreats(seat).length > 0) return undefined;
    const before = shanten(player.hand, player.melds.length);
    const calls = options.filter((option) => option.type === "pon" || option.type === "chi" || option.type === "kan");
    if (player.character === "seiko") {
      const kan = calls.find((option) => option.type === "kan");
      if (kan) return kan;
    }
    const northHatsumi = player.character === "hatsumi" && ((seat - this.dealer + 4) % 4) === 3;
    const pickedType = this.pendingReaction?.tile.type;
    if (northHatsumi && [27, 30].includes(pickedType ?? -1)) {
      const kan = calls.find((option) => option.type === "kan");
      if (kan) return kan;
    }
    const seatWind = 27 + ((seat - this.dealer + 4) % 4);
    const roundWind = 27 + (this.round % 4);
    const yakuhai = pickedType !== undefined && [seatWind, roundWind, 31, 32, 33].includes(pickedType);
    const alreadyOpen = player.melds.some((meld) => meld.open);
    const candidates = calls
      .filter((option) => player.character !== "seiko" || option.type !== "chi")
      .map((option) => ({ option, step: this.postCallShanten(player, option) }))
      .filter(({ step }) => step <= before)
      .sort((left, right) => left.step - right.step || (right.option.type === "kan" ? 1 : 0) - (left.option.type === "kan" ? 1 : 0));
    if (northHatsumi && [27, 30].includes(pickedType ?? -1)) {
      return candidates.find(({ option }) => option.type === "pon")?.option;
    }
    if (player.character === "seiko") return candidates.find(({ option }) => option.type === "pon")?.option;
    return alreadyOpen || yakuhai ? candidates[0]?.option : undefined;
  }

  private applyCall(claim: ReactionOption, pending: PendingReaction): void {
    const player = this.players[claim.seat]!;
    const consumed = (claim.tileIds ?? []).map((id) => player.hand.find((tile) => tile.id === id));
    if (consumed.some((tile) => !tile)) throw new GameRuleError("副露牌组已失效");
    player.hand = player.hand.filter((tile) => !(claim.tileIds ?? []).includes(tile.id));
    const calledRiver = this.players[pending.discarder]!.river.at(-1);
    if (calledRiver) calledRiver.called = true;
    const kind = claim.type as Meld["kind"];
    player.melds.push({ kind, tiles: [...(consumed as Tile[]), pending.tile].sort(compareTiles), from: pending.discarder, open: true });
    this.anyCall = true;
    this.phase = "playing";
    this.turn = claim.seat;
    this.lastDiscard = null;
    this.breakIppatsu();
    this.log.push(`${player.name} ${claim.type === "chi" ? "吃" : claim.type === "pon" ? "碰" : "杠"}`);
    this.setKuikae(claim.seat, claim, pending.tile);
    if (claim.type === "kan") {
      this.daiminkanPaoSeat = pending.discarder;
      this.kanCount = Math.min(4, this.kanCount + 1);
      if (this.shouldAbortFourKans()) {
        this.finishAbort("四杠散了");
        return;
      }
      this.drawRinshan(claim.seat);
    }
  }

  private sameWaits(before: Tile[], beforeMelds: number, after: Tile[], afterMelds: number): boolean {
    const left = waitsFor(before, beforeMelds).sort((a, b) => a - b);
    const right = waitsFor(after, afterMelds).sort((a, b) => a - b);
    return left.length > 0 && left.join(",") === right.join(",");
  }

  private startAddedKan(seat: number, meldIndex: number, tileId: string): void {
    const player = this.players[seat]!;
    const meld = player.melds[meldIndex];
    const tile = player.hand.find((candidate) => candidate.id === tileId);
    if (!meld || meld.kind !== "pon" || !tile || meld.tiles[0]?.type !== tile.type) throw new GameRuleError("加杠牌组无效");
    this.openKanReaction(seat, tile, "kakan", meldIndex, [tileId]);
  }

  private openKanReaction(seat: number, tile: Tile, kind: "kakan" | "ankan", meldIndex?: number, kanTileIds?: string[]): void {
    const options: ReactionOption[] = [];
    this.lastDiscard = { seat, tile };
    for (let offset = 1; offset < 4; offset += 1) {
      const otherSeat = (seat + offset) % 4;
      const player = this.players[otherSeat]!;
      const withPick = [...player.hand, tile];
      if (!isWinningHand(withPick, player.melds.length) || this.isFuriten(otherSeat, tile.type)) continue;
      const value = this.valueHand(otherSeat, withPick, false, 0, true);
      if (!value.hasYaku) continue;
      if (player.character === "huiyu" && !scoreChineseGameHand(withPick, player.melds, {
        tsumo: false,
        selfWind: (1 + ((otherSeat - this.dealer + 4) % 4)) as 1 | 2 | 3 | 4,
        roundWind: (1 + (this.round % 4)) as 1 | 2 | 3 | 4,
        winningTile: formatTileNotation([tile]), duringKan: true,
        lastCopy: this.liveWall.every((candidate) => candidate.type !== tile.type),
      }).legal) continue;
      if (kind === "ankan" && !value.yaku.includes("国士无双")) continue;
      options.push({ seat: otherSeat, type: "ron", label: "抢杠" });
    }
    this.pendingReaction = {
      discarder: seat, tile, options, kind,
      responses: new Map(),
      ...(meldIndex !== undefined ? { meldIndex } : {}),
      ...(kanTileIds ? { kanTileIds } : {}),
    };
    this.phase = "reaction";
    this.resolveReaction();
  }

  private finishKanAfterPass(pending: PendingReaction): void {
    const player = this.players[pending.discarder]!;
    if (pending.kind === "ankan") {
      const tileIds = pending.kanTileIds ?? [];
      const tiles = tileIds.map((id) => player.hand.find((tile) => tile.id === id));
      if (tiles.some((tile) => !tile) || tiles.length !== 4) throw new GameRuleError("暗杠牌组已失效");
      player.hand = player.hand.filter((tile) => !tileIds.includes(tile.id));
      player.melds.push({ kind: "kan", tiles: tiles as Tile[], from: pending.discarder, open: false });
      this.log.push(`${player.name} 暗杠 ${tileLabel(pending.tile)}`);
    } else {
      const meld = player.melds[pending.meldIndex ?? -1];
      const tileId = pending.kanTileIds?.[0];
      const tile = player.hand.find((candidate) => candidate.id === tileId);
      if (!meld || meld.kind !== "pon" || !tile) throw new GameRuleError("加杠牌组已失效");
      player.hand = player.hand.filter((candidate) => candidate.id !== tile.id);
      meld.kind = "kan";
      meld.tiles.push(tile);
      this.log.push(`${player.name} 加杠 ${tileLabel(tile)}`);
    }
    this.anyCall = true;
    this.kanCount = Math.min(4, this.kanCount + 1);
    this.breakIppatsu();
    this.phase = "playing";
    this.turn = pending.discarder;
    this.lastDiscard = null;
    if (this.shouldAbortFourKans()) {
      this.finishAbort("四杠散了");
      return;
    }
    this.drawRinshan(pending.discarder);
  }

  private shouldAbortFourKans(): boolean {
    const kanOwners = this.players.filter((candidate) => candidate.melds.some((meld) => meld.kind === "kan")).length;
    return this.kanCount >= 4 && kanOwners > 1;
  }

  private setKuikae(seat: number, claim: ReactionOption, picked: Tile): void {
    const forbidden = this.forbiddenDiscardTypes[seat]!;
    forbidden.clear();
    forbidden.add(picked.type);
    if (claim.type !== "chi") return;
    const sequence = this.players[seat]!.melds.at(-1)!.tiles.map((tile) => tile.rank).sort((a, b) => a - b);
    if (picked.rank === sequence[0] && picked.rank + 3 <= 9) forbidden.add(picked.type + 3);
    if (picked.rank === sequence[2] && picked.rank - 3 >= 1) forbidden.add(picked.type - 3);
  }

  private checkAbortAfterDiscard(): boolean {
    if (this.totalDiscards === 4 && !this.anyCall) {
      const first = this.players.map((player) => player.river[0]?.type);
      if (first[0] !== undefined && first[0] >= 27 && first[0] <= 30 && first.every((type) => type === first[0])) {
        this.finishAbort("四风连打");
        return true;
      }
    }
    if (this.players.every((player) => player.riichi)) {
      this.finishAbort("四家立直");
      return true;
    }
    return false;
  }

  private finishAbort(title: string): void {
    this.dealerRepeats = true;
    this.result = {
      kind: "abort", winner: null, winners: [], from: null, title,
      detail: "途中流局", yaku: [], han: 0, fu: 0, payments: [0, 0, 0, 0],
    };
    this.log.push(`${title}，途中流局`);
    this.finishRoundState();
  }

  private breakIppatsu(): void {
    for (const player of this.players) player.ippatsu = false;
  }

  private isFuriten(seat: number, _winningType: number): boolean {
    const player = this.players[seat]!;
    if (player.temporaryFuriten || player.riichiFuriten) return true;
    const waits = new Set(waitsFor(player.hand, player.melds.length));
    return player.river.some((tile) => waits.has(tile.type));
  }

  private valueHand(seat: number, tiles: Tile[], tsumo: boolean, scoringSticks = this.riichiSticks, chankan = false): CompleteHandValue {
    const player = this.players[seat]!;
    const winningTile = tsumo
      ? tiles.find((tile) => tile.id === this.lastDrawIds[seat]) ?? tiles.at(-1)!
      : this.lastDiscard?.tile ?? tiles.at(-1)!;
    return scoreCompleteHand({
      concealed: tiles,
      melds: player.melds,
      winningTile,
      tsumo,
      winnerSeat: seat,
      discarderSeat: tsumo ? null : this.lastDiscard?.seat ?? null,
      dealerSeat: this.dealer,
      roundWind: this.round % 4,
      riichi: player.riichi,
      doubleRiichi: player.doubleRiichi,
      ippatsu: player.ippatsu,
      rinshan: this.lastDrawRinshan[seat],
      haitei: this.liveWall.length === 0,
      chankan,
      firstTurnWin: this.totalDiscards === 0 && !this.anyCall,
      doraIndicators: this.getDoraIndicators(),
      uraIndicators: this.getUraIndicators(),
      honba: this.honba,
      riichiSticks: scoringSticks,
      rules: this.rules,
    }) ?? { yaku: [], han: 0, fu: 0, score: 0, payments: [0, 0, 0, 0], yakuman: 0, hasYaku: false };
  }

  private finishWin(winner: number, from: number | null): void {
    const player = this.players[winner]!;
    const tiles = from === null ? player.hand : [...player.hand, this.lastDiscard!.tile];
    const value = this.valueHand(winner, tiles, from === null);
    const han = value.han;
    let payments = value.payments;
    if (from === null && this.rules.daiminkanPao && this.lastDrawRinshan[winner] && this.daiminkanPaoSeat !== null) {
      const winnerGain = payments[winner]!;
      const liableLoss = winnerGain - this.riichiSticks * 1_000;
      payments = [0, 0, 0, 0];
      payments[winner] = winnerGain;
      payments[this.daiminkanPaoSeat] = -liableLoss;
    }
    for (let seat = 0; seat < 4; seat += 1) this.players[seat]!.score += payments[seat]!;
    this.riichiSticks = 0;
    this.dealerRepeats = winner === this.dealer;
    this.result = {
      kind: from === null ? "tsumo" : "ron",
      winner,
      winners: [winner],
      from,
      title: `${player.name} ${from === null ? "自摸" : "荣和"}`,
      detail: value.yakuman ? "役满" : `${value.fu}符 ${han}翻 · ${value.score.toLocaleString("zh-CN")}点`,
      yaku: value.yaku,
      han,
      fu: value.fu,
      payments,
    };
    this.log.push(this.result.title);
    this.finishRoundState();
  }

  private finishMultiRon(winners: number[], from: number, chankan: boolean): void {
    const ordered = [...winners].sort((left, right) => relativeSeat(from, left) - relativeSeat(from, right));
    const payments = [0, 0, 0, 0];
    const values = ordered.map((winner, index) => {
      const player = this.players[winner]!;
      const tiles = [...player.hand, this.lastDiscard!.tile];
      const value = this.valueHand(winner, tiles, false, index === 0 ? this.riichiSticks : 0, chankan);
      for (let seat = 0; seat < 4; seat += 1) payments[seat] += value.payments[seat]!;
      return value;
    });
    for (let seat = 0; seat < 4; seat += 1) this.players[seat]!.score += payments[seat]!;
    this.riichiSticks = 0;
    this.dealerRepeats = ordered.includes(this.dealer);
    const first = values[0]!;
    this.result = {
      kind: "ron", winner: ordered[0]!, winners: ordered, from,
      title: `${ordered.map((seat) => this.players[seat]!.name).join("、")} ${chankan ? "抢杠" : "荣和"}`,
      detail: ordered.length > 1 ? `${ordered.length}家和了` : first.yakuman ? "役满" : `${first.fu}符 ${first.han}翻 · ${first.score.toLocaleString("zh-CN")}点`,
      yaku: first.yaku, han: first.han, fu: first.fu, payments,
    };
    this.log.push(this.result.title);
    this.finishRoundState();
  }

  private finishDraw(): void {
    if (this.rules.nagashiMangan) {
      const winners = this.players.filter((player) => player.river.length > 0 && player.river.every((tile) => !tile.called && (tile.type >= 27 || tile.rank === 1 || tile.rank === 9))).map((player) => player.seat);
      if (winners.length > 0) {
        this.finishNagashi(winners);
        return;
      }
    }
    const tenpai = this.players.map((player) => waitsFor(player.hand, player.melds.length).length > 0);
    const count = tenpai.filter(Boolean).length;
    const payments = [0, 0, 0, 0];
    if (count > 0 && count < 4) {
      for (let seat = 0; seat < 4; seat += 1) payments[seat] = tenpai[seat] ? 3_000 / count : -3_000 / (4 - count);
      for (let seat = 0; seat < 4; seat += 1) this.players[seat]!.score += payments[seat]!;
    }
    this.dealerRepeats = Boolean(tenpai[this.dealer]);
    this.result = {
      kind: "draw", winner: null, winners: [], from: null, title: "荒牌流局",
      detail: count === 0 ? "全员未听" : `${count}家听牌`, yaku: [], han: 0, fu: 0, payments,
    };
    this.log.push("牌山耗尽，荒牌流局");
    this.finishRoundState();
  }

  private finishNagashi(winners: number[]): void {
    const payments = [0, 0, 0, 0];
    for (const winner of winners) {
      for (let seat = 0; seat < 4; seat += 1) {
        if (seat === winner) continue;
        const amount = winner === this.dealer ? 4_000 : seat === this.dealer ? 4_000 : 2_000;
        payments[seat] -= amount + this.honba * 100;
        payments[winner] += amount + this.honba * 100;
      }
    }
    payments[winners[0]!] += this.riichiSticks * 1_000;
    for (let seat = 0; seat < 4; seat += 1) this.players[seat]!.score += payments[seat]!;
    this.riichiSticks = 0;
    this.dealerRepeats = winners.includes(this.dealer);
    this.result = {
      kind: "nagashi", winner: winners[0]!, winners, from: null,
      title: `${winners.map((seat) => this.players[seat]!.name).join("、")} 流局满贯`,
      detail: "满贯", yaku: ["流局满贯"], han: 5, fu: 0, payments,
    };
    this.log.push(this.result.title);
    this.finishRoundState();
  }

  private finishRoundState(): void {
    this.pendingReaction = null;
    const someoneBusted = this.rules.fly && this.players.some((player) => player.score < 0);
    const topSeat = [...this.players].sort((left, right) => right.score - left.score || left.seat - right.seat)[0]!.seat;
    const someoneReachedReturn = this.players.some((player) => player.score > this.rules.returnPoints);
    const naturalEnd = this.isAllLast()
      && someoneReachedReturn
      && (!this.dealerRepeats || topSeat === this.dealer);
    this.phase = naturalEnd || someoneBusted ? "match-end" : "round-end";
    if (this.phase === "match-end") this.finishMatch();
  }

  private isAllLast(): boolean {
    return this.round * 4 + this.handNumber >= this.rules.roundLimit;
  }

  private finishMatch(): void {
    if (this.riichiSticks > 0) {
      const top = [...this.players].sort((left, right) => right.score - left.score || left.seat - right.seat)[0]!;
      top.score += this.riichiSticks * 1_000;
      this.riichiSticks = 0;
    }
    const ranked = [...this.players].sort((left, right) => right.score - left.score || left.seat - right.seat);
    this.matchResult = {
      rankings: ranked.map((player, index) => {
        const adjusted = player.score + (index === 0 ? this.rules.hill : 0) - this.rules.returnPoints;
        const magnitude = Math.floor(Math.abs(adjusted) / 1_000) + (Math.abs(adjusted) % 1_000 >= 600 ? 1 : 0);
        return {
          seat: player.seat,
          rank: index + 1,
          points: player.score,
          score: adjusted < 0 ? -magnitude : magnitude,
        };
      }),
    };
  }

  private beginNextRound(): void {
    if (this.dealerRepeats) {
      this.honba += 1;
    } else {
      this.honba = 0;
      this.dealer = (this.dealer + 1) % 4;
      this.handNumber += 1;
      if (this.handNumber > 4) {
        this.handNumber = 1;
        this.round += 1;
      }
    }
    this.startRound();
  }

  private tileProbe(type: number): Tile {
    const suit = type >= 27 ? "z" : type < 9 ? "m" : type < 18 ? "p" : "s";
    const rank = type >= 27 ? type - 26 : (type % 9) + 1;
    return { id: `ai-probe-${type}`, type, suit, rank, red: false };
  }

  private visibleCount(type: number, seat: number): number {
    const own = this.players[seat]!.hand.filter((tile) => tile.type === type).length;
    const rivers = this.players.reduce((sum, player) => sum + player.river.filter((tile) => tile.type === type).length, 0);
    const melds = this.players.reduce((sum, player) => sum + player.melds.flatMap((meld) => meld.tiles).filter((tile) => tile.type === type).length, 0);
    const indicators = this.getDoraIndicators().filter((tile) => tile.type === type).length;
    return own + rivers + melds + indicators;
  }

  private effectiveRemaining(tiles: Tile[], meldCount: number, seat: number): number {
    const step = shanten(tiles, meldCount);
    const counts = countsOf(tiles);
    let remaining = 0;
    for (let type = 0; type < 34; type += 1) {
      if (counts[type]! >= 4) continue;
      if (shanten([...tiles, this.tileProbe(type)], meldCount) < step) {
        remaining += Math.max(0, 4 - this.visibleCount(type, seat));
      }
    }
    return remaining;
  }

  private aiThreats(seat: number): PlayerState[] {
    const self = this.players[seat]!;
    if (self.riichi || self.river.length < 6) return [];
    const threats = this.players.filter((player) => player.seat !== seat && (
      player.riichi
      || (player.river.length > 5 && player.melds.length >= 2)
      || (player.river.length > 12 && player.melds.length >= 1)
    ));
    if (threats.length === 0) return [];
    const ownDora = self.hand.filter((tile) => tile.red || this.getDoraTypes().includes(tile.type)).length;
    return shanten(self.hand, self.melds.length) > 1 || ownDora < 1 ? threats : [];
  }

  private aiDanger(type: number, threats: PlayerState[], seat: number): number {
    let danger = 0;
    for (const threat of threats) {
      if (threat.river.some((tile) => tile.type === type)) continue;
      const related = [type];
      if (type < 27) {
        const rank = type % 9;
        if (rank > 0) related.push(type - 1);
        if (rank > 1) related.push(type - 2);
        if (rank < 7) related.push(type + 2);
        if (rank < 8) related.push(type + 1);
      }
      danger = Math.max(danger, related.reduce((sum, relatedType) => sum + Math.max(0, 4 - this.visibleCount(relatedType, seat)), 0));
    }
    return danger;
  }

  private antiHatsumiMissingType(seat: number): number | null {
    const hatsumi = this.players.find((player) => player.seat !== seat
      && player.character === "hatsumi"
      && ((player.seat - this.dealer + 4) % 4) === 3);
    if (!hatsumi || hatsumi.melds.length < 1 || hatsumi.melds.length > 2) return null;
    const hasEast = hatsumi.melds.some((meld) => meld.tiles[0]?.type === 27);
    const hasNorth = hatsumi.melds.some((meld) => meld.tiles[0]?.type === 30);
    return hasEast === hasNorth ? null : hasEast ? 30 : 27;
  }

  private aiRiichiAllowed(seat: number, discarded: Tile): boolean {
    const player = this.players[seat]!;
    if (player.character === "kuro" || player.character === "huiyu") return false;
    if (player.character === "nodoka") return true;
    if (this.antiHatsumiMissingType(seat) !== null) return false;
    const menzenToyone = this.players.some((rival) => rival.seat !== seat && rival.character === "toyone" && rival.melds.every((meld) => !meld.open));
    if (menzenToyone) return false;
    if (player.character === "toyone") return true;
    const valuable = player.hand.filter((tile) => tile.id !== discarded.id)
      .filter((tile) => tile.red || this.getDoraTypes().includes(tile.type)).length;
    return valuable < 4;
  }

  private postCallShanten(player: PlayerState, option: ReactionOption): number {
    const afterCall = player.hand.filter((tile) => !(option.tileIds ?? []).includes(tile.id));
    if (afterCall.length === 0) return Number.POSITIVE_INFINITY;
    return Math.min(...afterCall.map((out) => shanten(afterCall.filter((tile) => tile.id !== out.id), player.melds.length + 1)));
  }

  private chooseAiDiscard(seat: number): GameAction {
    const player = this.players[seat]!;
    const options = this.actionOptionsFor(seat);
    if (options.some((option) => option.type === "tsumo")) return { type: "tsumo" };
    const abort = options.find((option) => option.type === "abort-nine-terminals");
    if (abort && shanten(player.hand, player.melds.length) >= 4) return { type: "abort-nine-terminals" };
    const kan = options.find((option) => option.type === "kakan")
      ?? (player.character === "kuro" ? undefined : options.find((option) => option.type === "kan"));
    if (kan) {
      const current = shanten(player.hand, player.melds.length);
      const afterKan = kan.type === "kan"
        ? player.hand.filter((tile) => !(kan.tileIds ?? []).includes(tile.id))
        : player.hand.filter((tile) => tile.id !== kan.tileId);
      const next = shanten(afterKan, player.melds.length + (kan.type === "kan" ? 1 : 0));
      if (next <= current) {
        if (kan.type === "kan") return { type: "kan", tileIds: kan.tileIds ?? [] };
        return { type: "kakan", meldIndex: kan.meldIndex!, tileId: kan.tileId! };
      }
    }
    const discardOptions = options.filter((option) => option.type === "discard" && !option.riichi);
    let best = discardOptions[0];
    let bestScore = Number.POSITIVE_INFINITY;
    const threats = this.aiThreats(seat);
    const hatsumiMissing = player.character === "nodoka" ? null : this.antiHatsumiMissingType(seat);
    for (const option of discardOptions) {
      const after = player.hand.filter((tile) => tile.id !== option.tileId);
      const discarded = player.hand.find((item) => item.id === option.tileId)!;
      let score = shanten(after, player.melds.length) * 1_000;
      score -= this.effectiveRemaining(after, player.melds.length, seat) * 10;
      const copies = after.filter((tile) => tile.type === discarded.type).length;
      score += copies * 4;
      if (player.character === "nodoka" && copies > 0) score += 18;
      if (player.character === "kuro" && (discarded.red || this.getDoraTypes().includes(discarded.type))) score += 10_000;
      if (player.character === "hatsumi" && ((seat - this.dealer + 4) % 4) === 3 && discarded.suit === "z") score += 5_000;
      if (player.character === "sawaya" && this.abilityStates[seat]!.redCloud && player.river.length <= 3 && discarded.suit === "z") score += 5_000;
      if (hatsumiMissing === discarded.type) score += 10_000;
      if (player.character === "takami" && player.river.length === 0 && !this.isAllLast()) {
        const seeded = this.abilityStates[seat]!.seeds.filter((type) => type === discarded.type).length;
        const sowingValue = Number(discarded.suit === "z") + Number(discarded.type >= 31) + (discarded.type >= 31 ? Math.max(0, 3 - seeded) : 0);
        score -= sowingValue * 5_000;
      }
      if (threats.length > 0) score += this.aiDanger(discarded.type, threats, seat) * 10_000;
      score += this.random.next() * 3;
      if (score < bestScore) { bestScore = score; best = option; }
    }
    if (!best?.tileId) throw new GameRuleError("AI 无牌可打");
    const after = player.hand.filter((tile) => tile.id !== best!.tileId);
    const discarded = player.hand.find((tile) => tile.id === best!.tileId)!;
    const riichi = !player.riichi && player.melds.every((meld) => !meld.open) && player.score >= 1_000
      && waitsFor(after, player.melds.length).length > 0 && this.aiRiichiAllowed(seat, discarded);
    return { type: "discard", tileId: best.tileId, ...(riichi ? { riichi: true } : {}) };
  }

  private advanceUntilHuman(): void {
    let safety = 0;
    while (safety < 400) {
      safety += 1;
      if (this.phase === "ability" || this.phase === "round-end" || this.phase === "match-end") return;
      if (this.phase === "reaction") {
        if (this.pendingReaction?.options.some((option) => this.players[option.seat]!.isHuman && !this.pendingReaction!.responses.has(option.seat))) return;
        this.resolveReaction();
        continue;
      }
      if (this.players[this.turn]!.isHuman) return;
      const action = this.chooseAiDiscard(this.turn);
      this.applyTurnAction(this.turn, action);
    }
    throw new GameRuleError("牌局自动推进超过安全上限", "ENGINE_STALLED");
  }
}
