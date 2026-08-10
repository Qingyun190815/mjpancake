import type { Character, CharacterId, CreateGameInput, GameReplay, GameSnapshot, RuleConfig, SubmitActionInput } from "../../../packages/core/src/types";
import type { ChineseHandValue, ChineseScoreContext, GeneratedHand, HandAnalysis, PracticeDeal } from "../../../packages/core/src/tools";

interface ApiErrorPayload {
  error?: { message?: string };
}

export interface RoomSeat {
  seat: number;
  name: string;
  character: CharacterId;
}

export interface RoomView {
  id: string;
  status: "waiting" | "playing" | "finished";
  hostSeat: 0;
  yourSeat: number;
  seats: Array<RoomSeat | null>;
  rules: RuleConfig;
  game: GameSnapshot | null;
  createdAt: string;
  updatedAt: string;
}

export interface RoomCredentials { token: string; room: RoomView }

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: { "content-type": "application/json", ...init?.headers },
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({})) as ApiErrorPayload;
    throw new Error(payload.error?.message ?? `请求失败 (${response.status})`);
  }
  return response.json() as Promise<T>;
}

export const api = {
  characters: () => request<{ characters: Character[] }>("/api/characters"),
  createGame: (input: CreateGameInput) => request<GameSnapshot>("/api/games", { method: "POST", body: JSON.stringify(input) }),
  submitAction: (gameId: string, input: SubmitActionInput) => request<GameSnapshot>(`/api/games/${gameId}/actions`, { method: "POST", body: JSON.stringify(input) }),
  predictAction: (gameId: string, action: SubmitActionInput["action"]) => request<GameSnapshot>(`/api/games/${gameId}/predictions`, { method: "POST", body: JSON.stringify({ action }) }),
  replay: (gameId: string) => request<GameReplay>(`/api/games/${gameId}/replay`),
  importReplay: (replay: GameReplay) => request<GameSnapshot>("/api/replays", { method: "POST", body: JSON.stringify(replay) }),
  replaySnapshot: (replay: GameReplay, index: number) => request<GameSnapshot>("/api/replays/snapshot", { method: "POST", body: JSON.stringify({ replay, index }) }),
  analyzeHand: (hand: string) => request<HandAnalysis>("/api/tools/analyze", { method: "POST", body: JSON.stringify({ hand }) }),
  generateHand: (input: { fu: number; han: number; selfWind: number; roundWind: number; ron: boolean; seed?: number }) => request<GeneratedHand>("/api/tools/generate", { method: "POST", body: JSON.stringify(input) }),
  rooms: () => request<{ rooms: Array<Omit<RoomView, "yourSeat" | "game"> & { occupied: number }> }>("/api/rooms"),
  createRoom: (input: { name: string; character: CharacterId; rules?: Partial<RuleConfig> }) => request<RoomCredentials>("/api/rooms", { method: "POST", body: JSON.stringify(input) }),
  joinRoom: (id: string, input: { name: string; character: CharacterId }) => request<RoomCredentials>(`/api/rooms/${id}/join`, { method: "POST", body: JSON.stringify(input) }),
  room: (id: string, token: string) => request<RoomView>(`/api/rooms/${id}`, { headers: { authorization: `Bearer ${token}` } }),
  startRoom: (id: string, token: string) => request<RoomView>(`/api/rooms/${id}/start`, { method: "POST", headers: { authorization: `Bearer ${token}` } }),
  roomAction: (id: string, token: string, input: SubmitActionInput) => request<RoomView>(`/api/rooms/${id}/actions`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(input) }),
  roomPrediction: (id: string, token: string, action: SubmitActionInput["action"]) => request<GameSnapshot>(`/api/rooms/${id}/predictions`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ action }) }),
  practiceDeal: (seed?: number, redFives: 0 | 3 | 4 = 4) => request<PracticeDeal>("/api/tools/practice/deal", { method: "POST", body: JSON.stringify({ ...(seed === undefined ? {} : { seed }), redFives }) }),
  scoreChinese: (hand: string, context: ChineseScoreContext = {}) => request<ChineseHandValue>("/api/tools/score-gb", { method: "POST", body: JSON.stringify({ hand, ...context }) }),
};
