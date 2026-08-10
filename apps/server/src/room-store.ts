import { randomUUID } from "node:crypto";
import {
  GameRuleError,
  MahjongGame,
  resolveRules,
  type CharacterId,
  type GameAction,
  type GameParticipant,
  type GameSnapshot,
  type RuleConfig,
} from "../../../packages/core/src/index.js";

export interface RoomMember {
  seat: number;
  name: string;
  character: CharacterId;
  token: string;
}

interface RoomRecord {
  id: string;
  status: "waiting" | "playing" | "finished";
  seed: number;
  rules: RuleConfig;
  members: RoomMember[];
  game: MahjongGame | null;
  createdAt: string;
  updatedAt: string;
}

export interface RoomView {
  id: string;
  status: RoomRecord["status"];
  hostSeat: 0;
  yourSeat: number;
  seats: Array<Pick<RoomMember, "seat" | "name" | "character"> | null>;
  rules: RuleConfig;
  game: GameSnapshot | null;
  createdAt: string;
  updatedAt: string;
}

export interface RoomCredentials {
  token: string;
  room: RoomView;
}

export class RoomStore {
  private readonly rooms = new Map<string, RoomRecord>();

  list(): Array<Omit<RoomView, "yourSeat" | "game"> & { occupied: number }> {
    return [...this.rooms.values()]
      .filter((room) => room.status === "waiting")
      .map((room) => ({
        id: room.id,
        status: room.status,
        hostSeat: 0,
        seats: this.publicSeats(room),
        occupied: room.members.length,
        rules: room.rules,
        createdAt: room.createdAt,
        updatedAt: room.updatedAt,
      }));
  }

  create(input: {
    name: string;
    character: CharacterId;
    seed?: number | undefined;
    rules?: { [K in keyof RuleConfig]?: RuleConfig[K] | undefined } | undefined;
  }): RoomCredentials {
    const now = new Date().toISOString();
    const member: RoomMember = { seat: 0, name: input.name, character: input.character, token: randomUUID() };
    const room: RoomRecord = {
      id: this.createRoomId(),
      status: "waiting",
      seed: input.seed ?? Date.now(),
      rules: resolveRules(input.rules),
      members: [member],
      game: null,
      createdAt: now,
      updatedAt: now,
    };
    this.rooms.set(room.id, room);
    return { token: member.token, room: this.view(room, member) };
  }

  join(id: string, input: { name: string; character: CharacterId }): RoomCredentials {
    const room = this.requireRoom(id);
    if (room.status !== "waiting") throw new GameRuleError("牌局已经开始", "ROOM_STARTED");
    if (room.members.length >= 4) throw new GameRuleError("房间已满", "ROOM_FULL");
    if (room.members.some((member) => member.character === input.character)) {
      throw new GameRuleError("该角色已被选择", "CHARACTER_TAKEN");
    }
    const seat = [0, 1, 2, 3].find((candidate) => !room.members.some((member) => member.seat === candidate))!;
    const member: RoomMember = { seat, name: input.name, character: input.character, token: randomUUID() };
    room.members.push(member);
    room.updatedAt = new Date().toISOString();
    return { token: member.token, room: this.view(room, member) };
  }

  get(id: string, token: string): RoomView {
    const room = this.requireRoom(id);
    return this.view(room, this.requireMember(room, token));
  }

  start(id: string, token: string): RoomView {
    const room = this.requireRoom(id);
    const member = this.requireMember(room, token);
    if (member.seat !== 0) throw new GameRuleError("只有房主可以开始牌局", "NOT_HOST");
    if (room.status !== "waiting") throw new GameRuleError("牌局已经开始", "ROOM_STARTED");
    if (room.members.length < 2) throw new GameRuleError("至少需要两名玩家", "ROOM_NEEDS_PLAYERS");
    const participants: GameParticipant[] = room.members.map(({ seat, name, character }) => ({ seat, name, character }));
    room.game = new MahjongGame(
      { character: room.members[0]!.character, seed: room.seed, rules: room.rules },
      new Date().getHours(),
      participants,
    );
    room.status = "playing";
    room.updatedAt = new Date().toISOString();
    return this.view(room, member);
  }

  submit(id: string, token: string, version: number, action: GameAction): RoomView {
    const room = this.requireRoom(id);
    const member = this.requireMember(room, token);
    if (!room.game || room.status === "waiting") throw new GameRuleError("牌局尚未开始", "ROOM_NOT_STARTED");
    room.game.submitFor(member.seat, version, action);
    if (room.game.snapshot(member.seat).phase === "match-end") room.status = "finished";
    room.updatedAt = new Date().toISOString();
    return this.view(room, member);
  }

  predict(id: string, token: string, action: GameAction): GameSnapshot {
    const room = this.requireRoom(id);
    const member = this.requireMember(room, token);
    if (!room.game || room.status === "waiting") throw new GameRuleError("牌局尚未开始", "ROOM_NOT_STARTED");
    return room.game.predictFor(member.seat, action);
  }

  private view(room: RoomRecord, member: RoomMember): RoomView {
    return {
      id: room.id,
      status: room.status,
      hostSeat: 0,
      yourSeat: member.seat,
      seats: this.publicSeats(room),
      rules: room.rules,
      game: room.game?.snapshot(member.seat) ?? null,
      createdAt: room.createdAt,
      updatedAt: room.updatedAt,
    };
  }

  private publicSeats(room: RoomRecord): RoomView["seats"] {
    return Array.from({ length: 4 }, (_, seat) => {
      const member = room.members.find((candidate) => candidate.seat === seat);
      return member ? { seat: member.seat, name: member.name, character: member.character } : null;
    });
  }

  private requireRoom(id: string): RoomRecord {
    const room = this.rooms.get(id.toUpperCase());
    if (!room) throw new GameRuleError("房间不存在或已过期", "ROOM_NOT_FOUND");
    return room;
  }

  private requireMember(room: RoomRecord, token: string): RoomMember {
    const member = room.members.find((candidate) => candidate.token === token);
    if (!member) throw new GameRuleError("房间令牌无效", "UNAUTHORIZED");
    return member;
  }

  private createRoomId(): string {
    let id = "";
    do id = randomUUID().replaceAll("-", "").slice(0, 6).toUpperCase();
    while (this.rooms.has(id));
    return id;
  }
}
