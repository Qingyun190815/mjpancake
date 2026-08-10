import type { Server } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "./app.js";

let server: Server | undefined;

afterEach(() => new Promise<void>((resolve) => server?.close(() => resolve()) ?? resolve()));

describe("HTTP API", () => {
  it("accepts a pre-deal IRS choice and records it in the replay", async () => {
    server = createApp().listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server!.once("listening", () => resolve()));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("missing test address");
    const base = `http://127.0.0.1:${address.port}`;

    const created = await fetch(`${base}/api/games`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ character: "kasumi", seed: 2201 }),
    });
    const game = await created.json() as { id: string; version: number; phase: string; players: Array<{ handCount: number }>; actions: Array<{ type: string; choice?: string }> };
    expect(game.phase).toBe("ability");
    expect(game.players[0]!.handCount).toBe(0);

    const chosen = game.actions.find((option) => option.choice === "kasumi-on")!;
    const submitted = await fetch(`${base}/api/games/${game.id}/actions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ version: game.version, action: { type: chosen.type, choice: chosen.choice } }),
    });
    const after = await submitted.json() as { players: Array<{ handCount: number; abilityActive: boolean }> };
    expect(submitted.status).toBe(200);
    expect(after.players[0]!.handCount).toBeGreaterThanOrEqual(13);
    expect(after.players[0]!.abilityActive).toBe(true);

    const replay = await (await fetch(`${base}/api/games/${game.id}/replay`)).json() as { actions: Array<{ action: { type: string; choice: string } }> };
    expect(replay.actions[0]!.action).toEqual({ type: "ability", choice: "kasumi-on" });
  });

  it("creates a game and validates optimistic versions", async () => {
    server = createApp().listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server!.once("listening", () => resolve()));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("missing test address");
    const base = `http://127.0.0.1:${address.port}`;

    const created = await fetch(`${base}/api/games`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ character: "yuuki", opponents: ["teru", null, "kuro"], seed: 9 }),
    });
    expect(created.status).toBe(201);
    const game = await created.json() as { id: string; version: number; players: Array<{ character: string }>; actions: Array<{ type: string; tileId?: string }> };
    expect(game.id).toBeTruthy();
    expect(game.players[1]!.character).toBe("teru");
    expect(game.players[3]!.character).toBe("kuro");

    const discard = game.actions.find((option) => option.type === "discard");
    const pass = game.actions.find((option) => option.type === "pass");
    const chosen = pass ? { type: "pass" } : { type: "discard", tileId: discard!.tileId };
    const first = await fetch(`${base}/api/games/${game.id}/actions`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: game.version, action: chosen }),
    });
    expect(first.status).toBe(200);
    const stale = await fetch(`${base}/api/games/${game.id}/actions`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: game.version, action: chosen }),
    });
    expect(stale.status).toBe(409);

    const replayResponse = await fetch(`${base}/api/games/${game.id}/replay`);
    const replay = await replayResponse.json();
    const replayed = await fetch(`${base}/api/replays/snapshot`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ replay, index: 1 }),
    });
    expect(replayed.status).toBe(200);
    expect((await replayed.json() as { version: number }).version).toBe(2);
  });

  it("supports token-authenticated rooms, per-seat views and reconnect", async () => {
    server = createApp().listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server!.once("listening", () => resolve()));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("missing test address");
    const base = `http://127.0.0.1:${address.port}`;

    const created = await fetch(`${base}/api/rooms`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "宫永咲", character: "sawaya", seed: 20260803 }),
    });
    const host = await created.json() as { token: string; room: { id: string } };
    expect(created.status).toBe(201);

    const joined = await fetch(`${base}/api/rooms/${host.room.id}/join`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "原村和", character: "nodoka" }),
    });
    const guest = await joined.json() as { token: string; room: { yourSeat: number } };
    expect(guest.room.yourSeat).toBe(1);

    const started = await fetch(`${base}/api/rooms/${host.room.id}/start`, {
      method: "POST",
      headers: { authorization: `Bearer ${host.token}` },
    });
    expect(started.status).toBe(200);

    const reconnect = await fetch(`${base}/api/rooms/${host.room.id}`, {
      headers: { authorization: `Bearer ${guest.token}` },
    });
    const room = await reconnect.json() as {
      yourSeat: number;
      game: { humanSeat: number; players: Array<{ hand: unknown[]; handCount: number }> };
    };
    expect(room.yourSeat).toBe(1);
    expect(room.game.humanSeat).toBe(1);
    expect(room.game.players[1]!.hand).toHaveLength(room.game.players[1]!.handCount);
    expect(room.game.players[0]!.hand).toHaveLength(0);

    const anonymous = await fetch(`${base}/api/rooms/${host.room.id}`);
    expect(anonymous.status).toBe(401);
  });
});
