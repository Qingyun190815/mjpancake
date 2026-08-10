import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { compareTiles } from "../../../packages/core/src/tiles";
import type { ActionOption, Character, CharacterId, GameAction, GameSnapshot, PublicPlayerState, Tile } from "../../../packages/core/src/types";
import { collectDiscardEvents, findDrawnTileId, FLOW_LABELS, type DiscardPresentationEvent, type TableFlowPhase } from "./GamePresentation";
import type { SystemSettingsController } from "./SystemSettings";
import { chooseAutomaticTableAction, TableAssistControls, useTableAssistSettings } from "./TableAssistControls";
import { TileFace, tileLabel } from "./TileFace";

const WIND_LABELS = ["东", "南", "西", "北"];

function shortTile(tile: Tile): string {
  return tileLabel(tile);
}

function CharacterMark({ character, characters, active }: { character: CharacterId; characters: Character[]; active: boolean }) {
  const data = characters.find((item) => item.id === character);
  return (
    <span className={`character-mark ${active ? "" : "is-dormant"}`} style={{ "--character-color": data?.color } as React.CSSProperties}>
      <span>{data?.name.slice(-1) ?? "?"}</span>
    </span>
  );
}

function TableCharacterCard({ player, characters, dealer, active, reacting, position, portraitUrl }: { player: PublicPlayerState; characters: Character[]; dealer: number; active: boolean; reacting: boolean; position: "left-top" | "left-bottom" | "right-top" | "right-bottom"; portraitUrl?: string | undefined }) {
  const character = characters.find((item) => item.id === player.character);
  return <article className={`table-character-card table-character-card--${position} ${active ? "is-active" : ""} ${reacting ? "is-reacting" : ""}`} style={{ "--character-color": character?.color ?? "#d6b56e" } as React.CSSProperties}>
    <div className={`table-character-card__portrait ${portraitUrl ? "has-image" : ""}`} style={portraitUrl ? { backgroundImage: `linear-gradient(180deg, transparent 50%, rgba(6,13,31,.76)), url("${portraitUrl}")` } : undefined}><span>{character?.name.slice(-1) ?? "雀"}</span><i>{character?.school ?? "参赛雀士"}</i></div>
    <footer><small>{WIND_LABELS[(player.seat - dealer + 4) % 4]}家 · {player.seat === dealer ? "庄家" : "闲家"}</small><strong>{player.name}</strong><b>{player.score.toLocaleString("zh-CN")}</b><p>{character?.ability ?? "能力待命"}</p></footer>
  </article>;
}

function TableWall({ position, remaining }: { position: "top" | "right" | "bottom" | "left"; remaining: number }) {
  const visibleStacks = Math.max(0, Math.min(17, Math.ceil(remaining / 4)));
  return <div className={`table-wall table-wall--${position}`} aria-hidden="true">
    {Array.from({ length: 17 }, (_, index) => <i key={index} className={index >= visibleStacks ? "is-spent" : ""}><span /><span /></i>)}
  </div>;
}

function PlayerPanel({ player, position, characters, dealer, active, reacting, pendingRiverIds, settlingTileId }: {
  player: PublicPlayerState;
  position: string;
  characters: Character[];
  dealer: number;
  active: boolean;
  reacting: boolean;
  pendingRiverIds: ReadonlySet<string>;
  settlingTileId: string | null;
}) {
  return (
    <section className={`player player--${position} ${active ? "is-active" : ""} ${reacting ? "is-reacting" : ""}`}>
      <header className="player__header">
        <CharacterMark character={player.character} characters={characters} active={player.abilityActive} />
        <div>
          <div className="player__name">{player.name} {player.seat === dealer && <b className="dealer-badge">庄</b>}</div>
          <div className="player__score">{player.score.toLocaleString("zh-CN")} <span>{WIND_LABELS[(player.seat - dealer + 4) % 4]}</span></div>
        </div>
        {player.riichi && <span className="riichi-badge">立直</span>}
      </header>
      <div className="opponent-hand" aria-label={`${player.handCount}张手牌`}>
        {Array.from({ length: player.handCount }, (_, index) => <TileFace key={index} small back />)}
      </div>
      {player.melds.length > 0 && <div className="melds">{player.melds.flatMap((meld, meldIndex) => meld.tiles.map((tile) => <TileFace key={`${meldIndex}-${tile.id}`} tile={tile} small />))}</div>}
      <div className="river">{player.river.map((tile) => <TileFace key={tile.id} tile={tile} small className={pendingRiverIds.has(tile.id) ? "tile--pending-river" : settlingTileId === tile.id ? "tile--settling" : ""} />)}</div>
    </section>
  );
}

const waitFor = (milliseconds: number) => new Promise<void>((resolve) => window.setTimeout(resolve, milliseconds));
const nextPaint = () => new Promise<void>((resolve) => window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve())));

function relativePosition(seat: number, humanSeat: number): "bottom" | "left" | "top" | "right" {
  return (["bottom", "left", "top", "right"] as const)[(seat - humanSeat + 4) % 4]!;
}

function targetForNewRiverTile(river: Element): DOMRect {
  const probe = document.createElement("span");
  probe.className = "tile tile--small discard-target-probe";
  river.appendChild(probe);
  const target = probe.getBoundingClientRect();
  probe.remove();
  return target;
}

async function flyTileBetween(sourceRect: DOMRect, targetRect: DOMRect, face: HTMLElement): Promise<void> {
  const ghost = face.cloneNode(true) as HTMLElement;
  ghost.classList.remove("is-selected", "tile--pending-river", "tile--settling", "tile--drawn");
  ghost.classList.add("tile--flying");
  ghost.removeAttribute("disabled");
  Object.assign(ghost.style, {
    left: `${sourceRect.left}px`, top: `${sourceRect.top}px`, width: `${sourceRect.width}px`, height: `${sourceRect.height}px`,
  });
  document.body.appendChild(ghost);
  const dx = targetRect.left - sourceRect.left;
  const dy = targetRect.top - sourceRect.top;
  const sx = targetRect.width / Math.max(1, sourceRect.width);
  const sy = targetRect.height / Math.max(1, sourceRect.height);
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  try {
    await ghost.animate([
      { transform: "translate(0, 0) scale(1)", filter: "brightness(1)", opacity: 1, offset: 0 },
      { transform: "translate(0, -18px) scale(1.12)", filter: "brightness(1.3)", opacity: 1, offset: 0.22 },
      { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, filter: "brightness(1)", opacity: 1, offset: 1 },
    ], { duration: reducedMotion ? 80 : 380, easing: "cubic-bezier(.18,.8,.22,1)", fill: "forwards" }).finished;
  } catch { /* Animation cancellation is safe during navigation. */ }
  ghost.remove();
}

async function animateHumanDiscard(source: HTMLButtonElement): Promise<void> {
  const river = document.querySelector(".river--human");
  if (!river) return;
  const animation = flyTileBetween(source.getBoundingClientRect(), targetForNewRiverTile(river), source);
  source.classList.add("tile--discard-origin");
  await animation;
  source.classList.remove("tile--discard-origin");
}

async function animateSnapshotDiscard(event: DiscardPresentationEvent, humanSeat: number): Promise<void> {
  const position = relativePosition(event.seat, humanSeat);
  const target = document.querySelector(`.river [data-tile-id="${CSS.escape(event.tile.id)}"]`) as HTMLElement | null;
  if (!target) return;
  const panel = document.querySelector(`.player--${position}`);
  const source = panel?.querySelector(".opponent-hand .tile--back:last-child") as HTMLElement | null;
  const fallback = document.querySelector(`.table-character-card--${position === "left" ? "left-top" : position === "top" ? "left-bottom" : position === "right" ? "right-top" : "right-bottom"} .table-character-card__portrait`) as HTMLElement | null;
  const sourceRect = (source ?? fallback)?.getBoundingClientRect() ?? target.getBoundingClientRect();
  await flyTileBetween(sourceRect, target.getBoundingClientRect(), target);
}

function ResultOverlay({ game, onAction, onExit, busy }: { game: GameSnapshot; onAction: (action: GameAction) => void; onExit: () => void; busy: boolean }) {
  if (!game.result) return null;
  const result = game.result;
  return (
    <div className="result-scrim">
      <section className="result-card">
        <span className="result-card__eyebrow">ROUND RESULT</span>
        <h2>{result.title}</h2>
        <p className="result-card__detail">{result.detail}</p>
        {result.yaku.length > 0 && <div className="yaku-list">{result.yaku.map((yaku) => <span key={yaku}>{yaku}</span>)}</div>}
        <div className="payment-list">
          {game.players.map((player) => <div key={player.seat}><span>{player.name}</span><b className={result.payments[player.seat]! >= 0 ? "positive" : "negative"}>{result.payments[player.seat]! > 0 ? "+" : ""}{result.payments[player.seat]!.toLocaleString("zh-CN")}</b></div>)}
        </div>
        {game.phase === "round-end" ? (
          <button type="button" disabled={busy} onClick={() => onAction({ type: "next-round" })}>下一局 <span>→</span></button>
        ) : (
          <button type="button" disabled={busy} onClick={onExit}>返回角色选择 <span>→</span></button>
        )}
      </section>
    </div>
  );
}

export function GameTable({ game, characters, onAction, onPredict, onExit, onExport, onSettings, system, roomLabel = "单人练习桌", busy }: {
  game: GameSnapshot;
  characters: Character[];
  onAction: (action: GameAction) => Promise<void>;
  onPredict?: ((action: GameAction) => Promise<GameSnapshot>) | undefined;
  onExit: () => void;
  onExport?: () => void;
  onSettings: () => void;
  system: SystemSettingsController;
  roomLabel?: string;
  busy: boolean;
}) {
  const human = game.players[game.humanSeat]!;
  const [riichiMode, setRiichiMode] = useState(false);
  const [predictionMode, setPredictionMode] = useState(false);
  const [prediction, setPrediction] = useState<{ action: GameAction; game: GameSnapshot } | null>(null);
  const [predicting, setPredicting] = useState(false);
  const [predictionError, setPredictionError] = useState<string | null>(null);
  const [predictionCount, setPredictionCount] = useState(0);
  const [flowPhase, setFlowPhase] = useState<TableFlowPhase>("waiting");
  const [drawnTileId, setDrawnTileId] = useState<string | null>(null);
  const [pendingRiverIds, setPendingRiverIds] = useState<ReadonlySet<string>>(new Set());
  const [settlingTileId, setSettlingTileId] = useState<string | null>(null);
  const [animatedSeat, setAnimatedSeat] = useState(game.turn);
  const [reactingSeat, setReactingSeat] = useState<number | null>(null);
  const [presentationBusy, setPresentationBusy] = useState(false);
  const { settings: assists, toggle: toggleAssist } = useTableAssistSettings();
  const previousGameRef = useRef(game);
  const presentationTokenRef = useRef(0);
  const mountedPresentationRef = useRef(false);
  const preAnimatedDiscardRef = useRef<string | null>(null);
  const automaticActionRef = useRef<string | null>(null);
  const latestGameVersionRef = useRef(game.version);
  latestGameVersionRef.current = game.version;
  const discardOptions = game.actions.filter((option) => option.type === "discard");
  const normalDiscards = new Set(discardOptions.filter((option) => !option.riichi).map((option) => option.tileId));
  const riichiDiscards = new Set(discardOptions.filter((option) => option.riichi).map((option) => option.tileId));
  const specialActions = game.actions.filter((option) => option.type !== "discard" && option.type !== "next-round");
  const visibleSpecialActions = specialActions.filter((option) => !assists.noCalls || !["chi", "pon", "kan"].includes(option.type));
  const hasRiichi = riichiDiscards.size > 0;
  const interactionLocked = busy || predicting || presentationBusy;

  useLayoutEffect(() => {
    const previous = previousGameRef.current;
    const initial = !mountedPresentationRef.current;
    mountedPresentationRef.current = true;
    previousGameRef.current = game;
    const token = ++presentationTokenRef.current;
    const events = initial ? [] : collectDiscardEvents(previous, game);
    const nextDrawnTileId = initial ? human.hand.at(-1)?.id ?? null : findDrawnTileId(previous, game);
    const preAnimatedId = preAnimatedDiscardRef.current;
    const hiddenIds = new Set(events.filter((event) => event.tile.id !== preAnimatedId).map((event) => event.tile.id));
    setPendingRiverIds(hiddenIds);

    const isCurrent = () => presentationTokenRef.current === token;
    const finalPhase = (): TableFlowPhase => {
      if (game.phase === "reaction") return "reaction";
      if (game.turn === game.humanSeat && game.actions.some((option) => option.type === "discard")) return "selecting";
      return "waiting";
    };

    void (async () => {
      const hasOpeningDraw = initial && game.turn === game.humanSeat && game.actions.some((option) => option.type === "discard");
      if (events.length === 0 && !nextDrawnTileId && !hasOpeningDraw) {
        setFlowPhase(finalPhase());
        setAnimatedSeat(game.turn);
        setPresentationBusy(false);
        return;
      }

      setPresentationBusy(true);
      await nextPaint();
      for (const event of events) {
        if (!isCurrent()) return;
        setAnimatedSeat(event.seat);
        if (event.tile.id !== preAnimatedId) {
          setFlowPhase("drawing");
          await waitFor(170);
          if (!isCurrent()) return;
          setFlowPhase("discarding");
          await animateSnapshotDiscard(event, game.humanSeat);
        }
        if (!isCurrent()) return;
        setPendingRiverIds((current) => {
          const next = new Set(current);
          next.delete(event.tile.id);
          return next;
        });
        setSettlingTileId(event.tile.id);
        setReactingSeat(event.seat);
        setFlowPhase("reaction");
        await waitFor(240);
        if (!isCurrent()) return;
        setSettlingTileId(null);
        setReactingSeat(null);
        setFlowPhase("next-turn");
        await waitFor(150);
      }

      if (preAnimatedId && events.some((event) => event.tile.id === preAnimatedId)) preAnimatedDiscardRef.current = null;
      if (!isCurrent()) return;
      if (nextDrawnTileId && game.turn === game.humanSeat) {
        setAnimatedSeat(game.humanSeat);
        setDrawnTileId(nextDrawnTileId);
        setFlowPhase("drawing");
        await waitFor(330);
      }
      if (!isCurrent()) return;
      setFlowPhase(finalPhase());
      setAnimatedSeat(game.turn);
      setPresentationBusy(false);
      window.setTimeout(() => { if (presentationTokenRef.current === token) setDrawnTileId(null); }, 420);
    })();

    return () => {
      if (presentationTokenRef.current === token) presentationTokenRef.current += 1;
    };
  }, [game.version]);

  useEffect(() => {
    setRiichiMode(false);
    setPredictionMode(false);
    setPrediction(null);
    setPredictionError(null);
    setPredictionCount(0);
  }, [game.version]);

  const positions = useMemo(() => ({
    left: game.players[(game.humanSeat + 1) % 4]!,
    top: game.players[(game.humanSeat + 2) % 4]!,
    right: game.players[(game.humanSeat + 3) % 4]!,
  }), [game]);

  const displayHand = useMemo(() => {
    if (!assists.autoSort) return human.hand;
    const drawnTile = drawnTileId ? human.hand.find((tile) => tile.id === drawnTileId) : undefined;
    const concealedTiles = human.hand.filter((tile) => tile.id !== drawnTileId).sort(compareTiles);
    return drawnTile ? [...concealedTiles, drawnTile] : concealedTiles;
  }, [assists.autoSort, drawnTileId, human.hand]);

  const centerScores = [
    { position: "top", player: positions.top },
    { position: "right", player: positions.right },
    { position: "bottom", player: human },
    { position: "left", player: positions.left },
  ] as const;

  const playOption = (option: ActionOption) => {
    let action: GameAction | null = null;
    if (option.type === "chi" || option.type === "pon" || option.type === "kan") action = { type: option.type, tileIds: option.tileIds ?? [] };
    else if (option.type === "kakan") action = { type: "kakan", meldIndex: option.meldIndex!, tileId: option.tileId! };
    else if (option.type === "ability") action = { type: "ability", choice: option.choice! };
    else if (option.type === "ron" || option.type === "tsumo" || option.type === "pass" || option.type === "abort-nine-terminals") action = { type: option.type };
    if (!action) return;
    if (predictionMode && onPredict) void runPrediction(action);
    else void onAction(action);
  };

  const performDiscard = (tile: Tile, action: GameAction, sourceElement?: HTMLButtonElement | null) => {
    if (interactionLocked) return;

    const source = sourceElement ?? document.querySelector(`.human-hand [data-tile-id="${CSS.escape(tile.id)}"]`) as HTMLButtonElement | null;
    const submittedVersion = game.version;
    preAnimatedDiscardRef.current = tile.id;
    setPresentationBusy(true);
    setAnimatedSeat(game.humanSeat);
    setFlowPhase("discarding");
    void (async () => {
      if (source) await animateHumanDiscard(source);
      setReactingSeat(game.humanSeat);
      setFlowPhase("reaction");
      await waitFor(180);
      setReactingSeat(null);
      setFlowPhase("waiting");
      await onAction(action);
      await nextPaint();
      if (latestGameVersionRef.current === submittedVersion) {
        preAnimatedDiscardRef.current = null;
        setPresentationBusy(false);
        setFlowPhase("selecting");
      }
    })();
  };

  const chooseDiscard = (tile: Tile, action: GameAction, event: ReactMouseEvent<HTMLButtonElement>) => {
    if (predictionMode) { void runPrediction(action); return; }
    performDiscard(tile, action, event.currentTarget);
  };

  const runPrediction = async (action: GameAction) => {
    if (!onPredict || predicting) return;
    const abilityAction = { ...action, useAbility: true, abilityCost: predictionCount * 2 } as GameAction;
    setPredicting(true);
    setPredictionError(null);
    try {
      setPrediction({ action: abilityAction, game: await onPredict(abilityAction) });
      setPredictionCount((value) => value + 1);
    }
    catch (reason) { setPredictionError(reason instanceof Error ? reason.message : "未来视失败"); }
    finally { setPredicting(false); }
  };

  useEffect(() => {
    if (interactionLocked || predictionMode || game.result) return;
    const automaticDrawnTileId = drawnTileId ?? (
      game.phase === "playing" && game.turn === game.humanSeat && discardOptions.length > 0
        ? human.hand.at(-1)?.id ?? null
        : null
    );
    const option = chooseAutomaticTableAction(assists, game.actions, automaticDrawnTileId);
    if (!option) return;
    const actionKey = `${game.version}:${option.type}:${option.tileId ?? option.tileIds?.join("-") ?? "action"}`;
    if (automaticActionRef.current === actionKey) return;
    automaticActionRef.current = actionKey;

    if (option.type === "discard" && option.tileId) {
      const tile = human.hand.find((item) => item.id === option.tileId);
      if (tile) performDiscard(tile, { type: "discard", tileId: tile.id });
      return;
    }
    playOption(option);
  }, [assists, drawnTileId, game.actions, game.phase, game.result, game.turn, game.version, interactionLocked, predictionMode]);

  return (
    <main className="game-shell">
      <header className="game-header">
        <button type="button" className="wordmark" onClick={onExit}>松饼<span>麻雀</span></button>
        <div className="game-header__meta"><span>ROOM</span><b>{roomLabel}</b><i>LIVE</i></div>
        <div className="header-actions"><button type="button" className="exit-button" onClick={onSettings}>系统设置</button>{onExport && <button type="button" className="exit-button" onClick={onExport}>导出牌谱</button>}<button type="button" className="exit-button" onClick={onExit}>退出牌局</button></div>
      </header>
      <section className={`table-stage table-cloth--${system.settings.tableCloth}`} style={system.settings.tableCloth === "custom" && system.tableImageUrl ? { backgroundImage: `linear-gradient(rgba(5,12,28,.22), rgba(5,12,28,.5)), url("${system.tableImageUrl}")` } : undefined}>
        <div className="table-character-rails">
          <TableCharacterCard player={positions.left} characters={characters} dealer={game.dealer} active={animatedSeat === positions.left.seat} reacting={reactingSeat === positions.left.seat} position="left-top" portraitUrl={system.portraitUrls[positions.left.character] ?? characters.find((character) => character.id === positions.left.character)?.portraitUrl} />
          <TableCharacterCard player={positions.top} characters={characters} dealer={game.dealer} active={animatedSeat === positions.top.seat} reacting={reactingSeat === positions.top.seat} position="left-bottom" portraitUrl={system.portraitUrls[positions.top.character] ?? characters.find((character) => character.id === positions.top.character)?.portraitUrl} />
          <TableCharacterCard player={positions.right} characters={characters} dealer={game.dealer} active={animatedSeat === positions.right.seat} reacting={reactingSeat === positions.right.seat} position="right-top" portraitUrl={system.portraitUrls[positions.right.character] ?? characters.find((character) => character.id === positions.right.character)?.portraitUrl} />
          <TableCharacterCard player={human} characters={characters} dealer={game.dealer} active={animatedSeat === human.seat} reacting={reactingSeat === human.seat} position="right-bottom" portraitUrl={system.portraitUrls[human.character] ?? characters.find((character) => character.id === human.character)?.portraitUrl} />
        </div>
        <div className="mahjong-arena">
          <TableWall position="top" remaining={game.wallRemaining} />
          <TableWall position="left" remaining={game.wallRemaining} />
          <TableWall position="right" remaining={game.wallRemaining} />
          <TableWall position="bottom" remaining={game.wallRemaining} />
          <PlayerPanel player={positions.top} position="top" characters={characters} dealer={game.dealer} active={animatedSeat === positions.top.seat} reacting={reactingSeat === positions.top.seat} pendingRiverIds={pendingRiverIds} settlingTileId={settlingTileId} />
          <PlayerPanel player={positions.left} position="left" characters={characters} dealer={game.dealer} active={animatedSeat === positions.left.seat} reacting={reactingSeat === positions.left.seat} pendingRiverIds={pendingRiverIds} settlingTileId={settlingTileId} />
          <PlayerPanel player={positions.right} position="right" characters={characters} dealer={game.dealer} active={animatedSeat === positions.right.seat} reacting={reactingSeat === positions.right.seat} pendingRiverIds={pendingRiverIds} settlingTileId={settlingTileId} />

          <div className={`game-flow game-flow--${flowPhase}`} role="status" aria-live="polite">
            <span>{FLOW_LABELS[flowPhase].code}</span><b>{FLOW_LABELS[flowPhase].label}</b><small>{game.players[animatedSeat]?.name ?? "牌局准备中"}</small>
          </div>

          <section className={`center-board ${flowPhase === "next-turn" ? "is-pulsing" : ""}`} aria-label="中央计分盘">
            {centerScores.map(({ position, player }) => <div key={position} className={`center-score center-score--${position} ${animatedSeat === player.seat ? "is-current" : ""}`}>
              <span>{WIND_LABELS[(player.seat - game.dealer + 4) % 4]}</span>
              <b>{player.score.toLocaleString("zh-CN")}</b>
            </div>)}
            <div className="center-core">
              <strong>{game.roundWind}{game.handNumber}局</strong>
              <b>{game.wallRemaining}</b>
              <small>余牌</small>
            </div>
            <div className="center-sticks"><span>本场 {game.honba}</span><span>供托 {game.riichiSticks}</span></div>
            {game.lastDiscard && <div className="center-last-action">{game.players[game.lastDiscard.seat]!.name} · {shortTile(game.lastDiscard.tile)}</div>}
          </section>

          <aside className="dora-panel" aria-label="宝牌指示牌">
            <span>DORA</span>
            <div>{game.doraIndicators.map((tile) => <TileFace key={tile.id} tile={tile} small />)}</div>
            <small>宝牌指示牌</small>
          </aside>

          <section className={`player player--bottom ${animatedSeat === human.seat ? "is-active" : ""} ${reactingSeat === human.seat ? "is-reacting" : ""}`}>
          <header className="player__header player__header--human">
            <CharacterMark character={human.character} characters={characters} active={human.abilityActive} />
            <div><div className="player__name">{human.name} {human.seat === game.dealer && <b className="dealer-badge">庄</b>}</div><div className="player__score">{human.score.toLocaleString("zh-CN")} <span>{WIND_LABELS[(human.seat - game.dealer + 4) % 4]}</span></div></div>
            <div className="ability-caption"><span>{characters.find((item) => item.id === human.character)?.ability}</span><small>{human.abilityActive ? "能力生效中" : "能力已沉寂"}</small></div>
          </header>
          <div className="human-zone">
            {human.melds.length > 0 && <div className="melds">{human.melds.flatMap((meld, index) => meld.tiles.map((tile) => <TileFace key={`${index}-${tile.id}`} tile={tile} small />))}</div>}
            <div className="human-hand">
              {displayHand.map((tile) => {
                const canDiscard = riichiMode ? riichiDiscards.has(tile.id) : normalDiscards.has(tile.id);
                const action: GameAction = { type: "discard", tileId: tile.id, ...(riichiMode ? { riichi: true } : {}) };
                return <TileFace key={tile.id} tile={tile} disabled={interactionLocked || !canDiscard} selected={(riichiMode && riichiDiscards.has(tile.id)) || predictionMode} className={drawnTileId === tile.id ? "tile--drawn" : ""} {...(canDiscard ? { onClick: (event: ReactMouseEvent<HTMLButtonElement>) => chooseDiscard(tile, action, event) } : {})} />;
              })}
            </div>
          </div>
          <div className="river river--human">{human.river.map((tile) => <TileFace key={tile.id} tile={tile} small className={pendingRiverIds.has(tile.id) ? "tile--pending-river" : settlingTileId === tile.id ? "tile--settling" : ""} />)}</div>
          </section>

          <aside className="action-panel">
          {human.character === "toki" && onPredict && game.phase === "playing" && game.turn === human.seat && <button type="button" className={`action-button action-button--predict ${predictionMode ? "is-on" : ""}`} disabled={interactionLocked || !human.abilityActive} onClick={() => { setPredictionMode((value) => !value); setRiichiMode(false); }}>{predicting ? "预见中" : human.abilityActive ? "未来视" : "未来视冷却"}<small>FUTURE</small></button>}
          {hasRiichi && <button type="button" className={`action-button action-button--riichi ${riichiMode ? "is-on" : ""}`} disabled={interactionLocked} onClick={() => setRiichiMode((value) => !value)}>立直<small>{riichiMode ? "选择舍牌" : "宣告"}</small></button>}
          {visibleSpecialActions.map((option, index) => <button key={`${option.type}-${index}`} type="button" className={`action-button action-button--${option.type}`} disabled={interactionLocked} onClick={() => playOption(option)}>{option.label}<small>{option.type === "pass" ? "PASS" : "ACTION"}</small></button>)}
          {predictionError && <p className="prediction-error">{predictionError}</p>}
          </aside>

          <TableAssistControls settings={assists} onToggle={toggleAssist} />

          <aside className="game-log"><span>牌局记录</span>{game.log.slice(-5).reverse().map((line, index) => <p key={`${line}-${index}`}>{line}</p>)}</aside>
        </div>
      </section>
      {!presentationBusy && <ResultOverlay game={game} onAction={onAction} onExit={onExit} busy={busy} />}
      {prediction && <div className="prediction-scrim"><section className="prediction-card"><span>ONE TURN AHEAD</span><h2>未来视</h2><p>{prediction.game.result?.title ?? `行动后进入 ${prediction.game.players[prediction.game.turn]!.name} 的回合`}</p><div>{prediction.game.log.slice(-6).map((line, index) => <small key={`${line}-${index}`}>{line}</small>)}</div><footer><button type="button" onClick={() => setPrediction(null)}>返回现在</button><button type="button" className="lobby-primary" onClick={() => { void onAction(prediction.action); setPrediction(null); }}>选择此未来</button></footer></section></div>}
    </main>
  );
}
