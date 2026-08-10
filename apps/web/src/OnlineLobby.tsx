import { useEffect, useState } from "react";
import type { Character, CharacterId, GameSnapshot, RuleConfig } from "../../../packages/core/src/types";
import { api, type RoomCredentials, type RoomView } from "./api";

const ROOM_RULES: Partial<RuleConfig> = {
  roundLimit: 8,
  startingPoints: 25_000,
  returnPoints: 30_000,
  hill: 20_000,
};

function saveSession(credentials: RoomCredentials) {
  localStorage.setItem("mjpancake-room", JSON.stringify({ id: credentials.room.id, token: credentials.token }));
}

export function OnlineLobby({ characters, onBack, onEnter }: {
  characters: Character[];
  onBack: () => void;
  onEnter: (auth: { id: string; token: string }, game: GameSnapshot) => void;
}) {
  const [name, setName] = useState("雀士");
  const [character, setCharacter] = useState<CharacterId>("sawaya");
  const [roomCode, setRoomCode] = useState("");
  const [session, setSession] = useState<RoomCredentials | null>(null);
  const [publicRooms, setPublicRooms] = useState<Array<{ id: string; occupied: number }>>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshRooms = () => api.rooms().then(({ rooms }) => setPublicRooms(rooms.map(({ id, occupied }) => ({ id, occupied })))).catch(() => undefined);
  useEffect(() => { void refreshRooms(); }, []);

  useEffect(() => {
    if (!session) return undefined;
    const poll = window.setInterval(() => {
      api.room(session.room.id, session.token).then((room) => {
        setSession((current) => current ? { ...current, room } : current);
        if (room.game) onEnter({ id: room.id, token: session.token }, room.game);
      }).catch((reason: Error) => setError(reason.message));
    }, 1_200);
    return () => window.clearInterval(poll);
  }, [session?.room.id, session?.token, onEnter]);

  const run = async (operation: () => Promise<RoomCredentials>) => {
    setBusy(true); setError(null);
    try {
      const credentials = await operation();
      saveSession(credentials);
      setSession(credentials);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "房间操作失败"); }
    finally { setBusy(false); }
  };

  const reconnect = async () => {
    const saved = localStorage.getItem("mjpancake-room");
    if (!saved) { setError("没有保存的房间令牌"); return; }
    setBusy(true); setError(null);
    try {
      const auth = JSON.parse(saved) as { id: string; token: string };
      const room = await api.room(auth.id, auth.token);
      if (room.game) onEnter(auth, room.game);
      else setSession({ token: auth.token, room });
    } catch (reason) { setError(reason instanceof Error ? reason.message : "重连失败"); }
    finally { setBusy(false); }
  };

  const start = async () => {
    if (!session) return;
    setBusy(true); setError(null);
    try {
      const room = await api.startRoom(session.room.id, session.token);
      setSession({ ...session, room });
      if (room.game) onEnter({ id: room.id, token: session.token }, room.game);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "开局失败"); }
    finally { setBusy(false); }
  };

  if (session) return <main className="lobby-shell">
    <header className="tools-header"><button type="button" className="wordmark" onClick={onBack}>松饼<span>麻将</span></button><div><span>ONLINE ROOM</span><b>房间 {session.room.id}</b></div><button type="button" className="exit-button" onClick={onBack}>返回</button></header>
    <section className="waiting-room">
      <span className="waiting-room__code">ROOM CODE <b>{session.room.id}</b></span>
      <h1>{session.room.status === "waiting" ? "等待雀士入席" : "牌局准备中"}</h1>
      <div className="room-seats">{session.room.seats.map((seat, index) => <article key={index} className={seat ? "is-filled" : ""}><span>{index + 1}</span>{seat ? <><strong>{seat.name}</strong><small>{characters.find((entry) => entry.id === seat.character)?.name}</small>{seat.seat === 0 && <i>HOST</i>}</> : <><strong>空席</strong><small>等待加入</small></>}</article>)}</div>
      {session.room.yourSeat === 0 ? <button type="button" className="lobby-primary" disabled={busy || session.room.seats.filter(Boolean).length < 2} onClick={() => void start()}>开始牌局</button> : <p className="waiting-hint">房主开局后将自动进入牌桌，可使用保存的令牌断线重连。</p>}
      {error && <p className="tool-error">{error}</p>}
    </section>
  </main>;

  return <main className="lobby-shell">
    <header className="tools-header"><button type="button" className="wordmark" onClick={onBack}>松饼<span>麻将</span></button><div><span>ONLINE LOBBY</span><b>联机大厅</b></div><button type="button" className="exit-button" onClick={onBack}>返回</button></header>
    <section className="lobby-content">
      <div className="lobby-form">
        <header><span>MULTIPLAYER</span><h1>四人联机</h1><p>服务端权威状态、逐席隐藏信息、乐观版本控制与房间令牌重连。</p></header>
        <label>昵称<input value={name} maxLength={24} onChange={(event) => setName(event.target.value)} /></label>
        <label>角色<select value={character} onChange={(event) => setCharacter(event.target.value as CharacterId)}>{characters.map((entry) => <option key={entry.id} value={entry.id}>{entry.school} · {entry.name}</option>)}</select></label>
        <div className="lobby-actions"><button type="button" className="lobby-primary" disabled={busy || !name.trim()} onClick={() => void run(() => api.createRoom({ name, character, rules: ROOM_RULES }))}>创建房间</button><button type="button" disabled={busy} onClick={() => void reconnect()}>断线重连</button></div>
        {error && <p className="tool-error">{error}</p>}
      </div>
      <aside className="join-panel">
        <h2>加入房间</h2>
        <div><input value={roomCode} maxLength={6} placeholder="6 位房间码" onChange={(event) => setRoomCode(event.target.value.toUpperCase())} /><button type="button" disabled={busy || roomCode.length !== 6 || !name.trim()} onClick={() => void run(() => api.joinRoom(roomCode, { name, character }))}>加入</button></div>
        <h3>公开候场</h3>
        {publicRooms.length === 0 ? <p>暂无公开房间</p> : publicRooms.map((room) => <button key={room.id} type="button" className="public-room" onClick={() => setRoomCode(room.id)}><b>{room.id}</b><span>{room.occupied} / 4</span></button>)}
      </aside>
    </section>
  </main>;
}
