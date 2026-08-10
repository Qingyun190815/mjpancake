import express, { type NextFunction, type Request, type Response } from "express";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { analyzeHand, CHARACTER_LIST, createPracticeDeal, GameRuleError, generateFuHanHand, MahjongGame, PLAYABLE_CHARACTER_IDS, scoreChineseHand } from "../../../packages/core/src/index.js";
import { RoomStore } from "./room-store.js";
import { GameStore } from "./store.js";

const characterId = z.enum(PLAYABLE_CHARACTER_IDS);
const customCharacter = z.object({
  id: z.literal("custom"),
  name: z.string().trim().min(1).max(24),
  school: z.string().trim().min(1).max(32),
  ability: z.string().trim().min(1).max(32),
  description: z.string().trim().min(1).max(160),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  weights: z.object({
    effective: z.number().min(0.01).max(20), dora: z.number().min(0.01).max(20),
    red: z.number().min(0.01).max(20), honor: z.number().min(0.01).max(20),
    pair: z.number().min(0.01).max(20), triplet: z.number().min(0.01).max(20),
    early: z.number().min(0.01).max(20), late: z.number().min(0.01).max(20),
  }),
});
const action = z.discriminatedUnion("type", [
  z.object({ type: z.literal("discard"), tileId: z.string().min(1), riichi: z.boolean().optional() }),
  z.object({ type: z.literal("chi"), tileIds: z.array(z.string()).length(2) }),
  z.object({ type: z.literal("pon"), tileIds: z.array(z.string()).length(2) }),
  z.object({ type: z.literal("kan"), tileIds: z.array(z.string()).min(3).max(4) }),
  z.object({ type: z.literal("kakan"), meldIndex: z.number().int().nonnegative(), tileId: z.string().min(1) }),
  z.object({ type: z.literal("tsumo") }),
  z.object({ type: z.literal("ron") }),
  z.object({ type: z.literal("abort-nine-terminals") }),
  z.object({ type: z.literal("pass") }),
  z.object({ type: z.literal("next-round") }),
  z.object({ type: z.literal("ability"), choice: z.string().trim().min(1).max(64) }),
]).and(z.object({
  useAbility: z.boolean().optional(),
  abilityCost: z.number().int().min(0).max(12).optional(),
}));

const rules = z.object({
  fly: z.boolean().optional(), headJump: z.boolean().optional(), nagashiMangan: z.boolean().optional(),
  ippatsu: z.boolean().optional(), uraDora: z.boolean().optional(), kanDora: z.boolean().optional(),
  daiminkanPao: z.boolean().optional(), redFives: z.union([z.literal(0), z.literal(3), z.literal(4)]).optional(),
  startingPoints: z.number().int().min(0).max(1_000_000).optional(),
  returnPoints: z.number().int().min(0).max(1_000_000).optional(), hill: z.number().int().min(0).max(1_000_000).optional(),
  roundLimit: z.number().int().min(1).max(64).optional(),
}).optional();
const fullRules = z.object({
  fly: z.boolean(), headJump: z.boolean(), nagashiMangan: z.boolean(), ippatsu: z.boolean(),
  uraDora: z.boolean(), kanDora: z.boolean(), daiminkanPao: z.boolean(),
  redFives: z.union([z.literal(0), z.literal(3), z.literal(4)]),
  startingPoints: z.number().int().min(0).max(1_000_000),
  returnPoints: z.number().int().min(0).max(1_000_000), hill: z.number().int().min(0).max(1_000_000),
  roundLimit: z.number().int().min(1).max(64),
});
const replaySchema = z.object({
  formatVersion: z.literal(1), createdAt: z.string(), environmentHour: z.number().int().min(0).max(23),
  humanSeats: z.array(z.number().int().min(0).max(3)).min(1).max(4),
  setup: z.object({
    character: characterId,
    seed: z.number().int(),
    rules: fullRules,
    opponents: z.tuple([characterId.nullable(), characterId.nullable(), characterId.nullable()]).optional(),
    participants: z.array(z.object({
      seat: z.number().int().min(0).max(3),
      name: z.string().trim().min(1).max(24),
      character: characterId,
    })).min(1).max(4),
    customCharacter: customCharacter.optional(),
  }),
  actions: z.array(z.object({
    seat: z.number().int().min(0).max(3),
    action,
  })).max(10_000),
});

function roomToken(request: Request): string {
  const authorization = request.header("authorization");
  if (authorization?.startsWith("Bearer ")) return authorization.slice(7);
  const token = request.header("x-room-token");
  if (token) return token;
  throw new GameRuleError("缺少房间令牌", "UNAUTHORIZED");
}

export function createApp(store = new GameStore(), rooms = new RoomStore()) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "32kb" }));

  app.get("/api/health", (_request, response) => {
    response.json({ status: "ok", service: "mjpancake-web", now: new Date().toISOString() });
  });

  app.get("/api/characters", (_request, response) => {
    response.json({ characters: CHARACTER_LIST });
  });

  app.post("/api/games", (request, response) => {
    const input = z.object({
      character: characterId,
      opponents: z.tuple([characterId.nullable(), characterId.nullable(), characterId.nullable()]).optional(),
      seed: z.number().int().optional(),
      rules,
      customCharacter: customCharacter.optional(),
    }).parse(request.body);
    const game = store.create(input);
    response.status(201).json(game.snapshot());
  });

  app.get("/api/games/:id", (request, response) => {
    const game = store.get(request.params.id);
    if (!game) return response.status(404).json({ error: { code: "NOT_FOUND", message: "牌局不存在或已过期" } });
    return response.json(game.snapshot());
  });

  app.get("/api/games/:id/replay", (request, response) => {
    const game = store.get(request.params.id);
    if (!game) return response.status(404).json({ error: { code: "NOT_FOUND", message: "牌局不存在或已过期" } });
    return response.json(game.exportReplay());
  });

  app.post("/api/games/:id/actions", (request, response) => {
    const game = store.get(request.params.id);
    if (!game) return response.status(404).json({ error: { code: "NOT_FOUND", message: "牌局不存在或已过期" } });
    const input = z.object({ version: z.number().int().positive(), action }).parse(request.body);
    return response.json(game.submit(input.version, input.action));
  });

  app.post("/api/games/:id/predictions", (request, response) => {
    const game = store.get(request.params.id);
    if (!game) return response.status(404).json({ error: { code: "NOT_FOUND", message: "牌局不存在或已过期" } });
    const input = z.object({ action }).parse(request.body);
    return response.json(game.predictFor(0, input.action));
  });

  app.post("/api/replays", (request, response) => {
    const replay = replaySchema.parse(request.body);
    const game = store.import(replay);
    return response.status(201).json(game.snapshot());
  });

  app.post("/api/replays/snapshot", (request, response) => {
    const input = z.object({ replay: replaySchema, index: z.number().int().min(0) }).parse(request.body);
    const actionCount = Math.min(input.index, input.replay.actions.length);
    const game = MahjongGame.fromReplay({ ...input.replay, actions: input.replay.actions.slice(0, actionCount) });
    const viewer = input.replay.humanSeats[0] ?? 0;
    return response.json(game.snapshot(viewer));
  });

  app.post("/api/tools/analyze", (request, response) => {
    const input = z.object({ hand: z.string().trim().min(1).max(80) }).parse(request.body);
    try {
      return response.json(analyzeHand(input.hand));
    } catch (error) {
      throw new GameRuleError(error instanceof Error ? error.message : "牌形分析失败", "INVALID_HAND");
    }
  });

  app.post("/api/tools/generate", (request, response) => {
    const input = z.object({
      fu: z.number().int().min(0).max(110),
      han: z.number().int().min(1).max(13),
      selfWind: z.number().int().min(1).max(4),
      roundWind: z.number().int().min(1).max(4),
      ron: z.boolean(),
      seed: z.number().int().optional(),
    }).parse(request.body);
    try {
      return response.json(generateFuHanHand(input));
    } catch (error) {
      throw new GameRuleError(error instanceof Error ? error.message : "手役生成失败", "GENERATION_FAILED");
    }
  });

  app.post("/api/tools/practice/deal", (request, response) => {
    const input = z.object({
      seed: z.number().int().optional(),
      redFives: z.union([z.literal(0), z.literal(3), z.literal(4)]).default(4),
    }).parse(request.body ?? {});
    return response.json(createPracticeDeal(input.seed, input.redFives));
  });

  app.post("/api/tools/score-gb", (request, response) => {
    const input = z.object({
      hand: z.string().trim().min(1).max(80), tsumo: z.boolean().default(true),
      selfWind: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).optional(),
      roundWind: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).optional(),
      winningTile: z.string().trim().min(2).max(3).optional(),
      duringKan: z.boolean().optional(), emptyWall: z.boolean().optional(), lastCopy: z.boolean().optional(),
    }).parse(request.body);
    try { return response.json(scoreChineseHand(input.hand, input)); }
    catch (error) { throw new GameRuleError(error instanceof Error ? error.message : "国标计分失败", "INVALID_HAND"); }
  });

  const roomIdentity = z.object({ name: z.string().trim().min(1).max(24), character: characterId });

  app.get("/api/rooms", (_request, response) => {
    response.json({ rooms: rooms.list() });
  });

  app.post("/api/rooms", (request, response) => {
    const input = roomIdentity.extend({ seed: z.number().int().optional(), rules }).parse(request.body);
    return response.status(201).json(rooms.create(input));
  });

  app.post("/api/rooms/:id/join", (request, response) => {
    const input = roomIdentity.parse(request.body);
    return response.status(201).json(rooms.join(request.params.id, input));
  });

  app.get("/api/rooms/:id", (request, response) => {
    return response.json(rooms.get(request.params.id, roomToken(request)));
  });

  app.post("/api/rooms/:id/start", (request, response) => {
    return response.json(rooms.start(request.params.id, roomToken(request)));
  });

  app.post("/api/rooms/:id/actions", (request, response) => {
    const input = z.object({ version: z.number().int().positive(), action }).parse(request.body);
    return response.json(rooms.submit(request.params.id, roomToken(request), input.version, input.action));
  });

  app.post("/api/rooms/:id/predictions", (request, response) => {
    const input = z.object({ action }).parse(request.body);
    return response.json(rooms.predict(request.params.id, roomToken(request), input.action));
  });

  const webRoot = join(process.cwd(), "apps", "web", "dist");
  if (existsSync(webRoot)) {
    app.use(express.static(webRoot, { index: false, maxAge: "1h" }));
    app.get("/{*splat}", (_request, response) => response.sendFile(join(webRoot, "index.html")));
  }

  app.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
    if (error instanceof z.ZodError) {
      return response.status(400).json({ error: { code: "BAD_REQUEST", message: "请求格式不正确", details: z.treeifyError(error) } });
    }
    if (error instanceof GameRuleError) {
      const status = error.code === "UNAUTHORIZED" ? 401
        : error.code === "ROOM_NOT_FOUND" ? 404
          : ["VERSION_CONFLICT", "ROOM_STARTED", "ROOM_FULL", "CHARACTER_TAKEN"].includes(error.code) ? 409
            : 422;
      return response.status(status).json({ error: { code: error.code, message: error.message } });
    }
    console.error(error);
    return response.status(500).json({ error: { code: "INTERNAL_ERROR", message: "服务端发生未知错误" } });
  });

  return app;
}
