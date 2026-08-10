import { useCallback, useEffect, useState } from "react";
import type { Character, CharacterId, CustomCharacterConfig, GameAction, GameReplay, GameSnapshot, RuleConfig } from "../../../packages/core/src/types";
import { api } from "./api";
import { GameTable } from "./GameTable";
import { OnlineLobby } from "./OnlineLobby";
import { StartScreen, type OpponentSelection } from "./StartScreen";
import { useSystemSettings } from "./SystemSettings";
import { ToolsHub } from "./ToolsHub";

export function App() {
  const system = useSystemSettings();
  const [characters, setCharacters] = useState<Character[]>([]);
  const [game, setGame] = useState<GameSnapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showTools, setShowTools] = useState(false);
  const [toolsInitialTab, setToolsInitialTab] = useState<"analyze" | "settings">("analyze");
  const [showOnline, setShowOnline] = useState(false);
  const [roomAuth, setRoomAuth] = useState<{ id: string; token: string } | null>(null);

  useEffect(() => {
    api.characters().then(({ characters: result }) => setCharacters(result)).catch((reason: Error) => setError(reason.message));
  }, []);

  useEffect(() => {
    if (!game?.customCharacter) return;
    setCharacters((current) => current.map((entry) => entry.id === "custom" ? game.customCharacter! : entry));
  }, [game?.customCharacter]);

  useEffect(() => {
    if (!roomAuth || !game) return undefined;
    const poll = window.setInterval(() => {
      api.room(roomAuth.id, roomAuth.token).then((room) => {
        if (room.game) setGame((current) => !current || room.game!.version > current.version ? room.game : current);
      }).catch((reason: Error) => setError(reason.message));
    }, 1_200);
    return () => window.clearInterval(poll);
  }, [roomAuth?.id, roomAuth?.token, Boolean(game)]);

  const start = async (character: CharacterId, rules: RuleConfig, opponents: OpponentSelection) => {
    setBusy(true);
    setError(null);
    try {
      const saved = character === "custom" ? localStorage.getItem("mjpancake-custom-character") : null;
      const customCharacter = saved ? JSON.parse(saved) as CustomCharacterConfig : undefined;
      setRoomAuth(null);
      setGame(await api.createGame({ character, opponents, rules, ...(customCharacter ? { customCharacter } : {}) }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "无法创建牌局");
    } finally {
      setBusy(false);
    }
  };

  const act = async (action: GameAction) => {
    if (!game || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (roomAuth) {
        const room = await api.roomAction(roomAuth.id, roomAuth.token, { version: game.version, action });
        if (room.game) setGame(room.game);
      } else {
        setGame(await api.submitAction(game.id, { version: game.version, action }));
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "操作失败");
    } finally {
      setBusy(false);
    }
  };

  const predict = async (action: GameAction): Promise<GameSnapshot> => {
    if (!game) throw new Error("牌局不存在");
    return roomAuth ? api.roomPrediction(roomAuth.id, roomAuth.token, action) : api.predictAction(game.id, action);
  };

  const importReplay = async (replay: GameReplay) => {
    setBusy(true);
    setError(null);
    try {
      setRoomAuth(null);
      setGame(await api.importReplay(replay));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "牌谱导入失败");
    } finally {
      setBusy(false);
    }
  };

  const exportReplay = async () => {
    if (!game || roomAuth) return;
    try {
      const replay = await api.replay(game.id);
      const url = URL.createObjectURL(new Blob([JSON.stringify(replay, null, 2)], { type: "application/json" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `mjpancake-${game.id.slice(0, 8)}.json`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "牌谱导出失败");
    }
  };

  const enterOnlineGame = useCallback((auth: { id: string; token: string }, nextGame: GameSnapshot) => {
    setRoomAuth(auth);
    setGame(nextGame);
    setShowOnline(false);
  }, []);

  return (
    <>
      {showTools
        ? <ToolsHub key={toolsInitialTab} initialTab={toolsInitialTab} system={system} characters={characters} onBack={() => setShowTools(false)} onCustomSaved={(custom) => setCharacters((current) => current.map((entry) => entry.id === "custom" ? custom : entry))} />
        : showOnline
          ? <OnlineLobby characters={characters} onBack={() => setShowOnline(false)} onEnter={enterOnlineGame} />
          : game
            ? <GameTable game={game} characters={characters} onAction={act} onPredict={predict} onExit={() => { setGame(null); setRoomAuth(null); }} onSettings={() => { setToolsInitialTab("settings"); setShowTools(true); }} system={system} {...(roomAuth ? {} : { onExport: exportReplay })} roomLabel={roomAuth ? `联机 · ${roomAuth.id}` : "单人练习桌"} busy={busy} />
            : <StartScreen characters={characters} portraitUrls={system.portraitUrls} onStart={start} onImport={importReplay} onTools={() => { setToolsInitialTab("analyze"); setShowTools(true); }} onSettings={() => { setToolsInitialTab("settings"); setShowTools(true); }} onOnline={() => setShowOnline(true)} loading={busy} />}
      {error && <div className="toast" role="alert"><span>!</span>{error}<button type="button" onClick={() => setError(null)}>×</button></div>}
    </>
  );
}
