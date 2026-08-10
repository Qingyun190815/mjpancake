import { useEffect, useState } from "react";
import type { ChineseHandValue, GeneratedHand, HandAnalysis, PracticeDeal } from "../../../packages/core/src/tools";
import type { Character, CustomCharacterConfig, GameReplay, GameSnapshot, Tile } from "../../../packages/core/src/types";
import { api } from "./api";
import { SystemSettingsPanel, type SystemSettingsController } from "./SystemSettings";
import { TileFace } from "./TileFace";

function tileText(tile: Tile): string {
  if (tile.suit === "z") return ["东", "南", "西", "北", "白", "发", "中"][tile.rank - 1] ?? "?";
  return `${tile.red ? "0" : tile.rank}${tile.suit}`;
}

function MiniTiles({ tiles, winningId }: { tiles: Tile[]; winningId?: string }) {
  return <div className="tool-tiles">{tiles.map((tile) => <TileFace key={tile.id} tile={tile} small className={tile.id === winningId ? "winning" : ""} />)}</div>;
}

function notation(tiles: Tile[]): string {
  return (["m", "p", "s", "z"] as const).map((suit) => {
    const digits = tiles.filter((tile) => tile.suit === suit).sort((left, right) => left.type - right.type || Number(right.red) - Number(left.red)).map((tile) => tile.red ? "0" : tile.rank).join("");
    return digits ? `${digits}${suit}` : "";
  }).join("");
}

function Analyzer() {
  const [hand, setHand] = useState("123456789m1234p");
  const [result, setResult] = useState<HandAnalysis | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const analyze = async () => {
    setBusy(true); setError(null);
    try { setResult(await api.analyzeHand(hand)); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "分析失败"); }
    finally { setBusy(false); }
  };
  return <section className="tool-card">
    <header><span>HAND PARSER</span><h2>牌形分解器</h2><p>支持天凤 m/p/s/z 记法，列出向听数、听牌、有效牌和最优切牌。</p></header>
    <div className="tool-input-row"><input value={hand} onChange={(event) => setHand(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void analyze(); }} aria-label="手牌" /><button type="button" onClick={() => void analyze()} disabled={busy}>{busy ? "分析中" : "分析"}</button></div>
    {error && <p className="tool-error">{error}</p>}
    {result && <div className="analysis-result">
      <MiniTiles tiles={result.tiles} />
      <div className="analysis-summary"><b>{result.shanten < 0 ? "和牌" : result.shanten === 0 ? "听牌" : `${result.shanten} 向听`}</b><span>{result.waits.length ? `等待 ${result.waits.length} 种牌` : `有效 ${result.effectiveTypes.length} 种牌`}</span></div>
      {result.discards.length > 0 && <div className="discard-table"><div className="discard-table__head"><span>切牌</span><span>向听</span><span>有效种类</span><span>剩余枚数</span></div>{result.discards.slice(0, 12).map((entry) => <div key={`${entry.tile.type}-${entry.tile.red}`}><strong>{tileText(entry.tile)}</strong><span>{entry.shanten}</span><span>{entry.effectiveTypes.length}</span><span>{entry.remaining}</span></div>)}</div>}
      {result.decompositions.length > 0 && <div className="forms"><h3>全部分解</h3>{result.decompositions.map((form, index) => <p key={index}>{form.join(" · ")}</p>)}</div>}
    </div>}
  </section>;
}

function Generator() {
  const [fu, setFu] = useState(30);
  const [han, setHan] = useState(1);
  const [ron, setRon] = useState(true);
  const [result, setResult] = useState<GeneratedHand | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const generate = async () => {
    setBusy(true); setError(null);
    try { setResult(await api.generateHand({ fu, han, selfWind: 2, roundWind: 1, ron })); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "生成失败"); }
    finally { setBusy(false); }
  };
  return <section className="tool-card">
    <header><span>FU / HAN GENERATOR</span><h2>手役生成器</h2><p>按指定符番、和牌方式生成真实可计分的完整手牌与役种。</p></header>
    <div className="generator-controls">
      <label>符<select value={fu} onChange={(event) => setFu(Number(event.target.value))}>{[20, 25, 30, 40, 50, 60, 70, 80, 90, 100, 110].map((value) => <option key={value}>{value}</option>)}</select></label>
      <label>番<select value={han} onChange={(event) => setHan(Number(event.target.value))}>{Array.from({ length: 13 }, (_, index) => index + 1).map((value) => <option key={value}>{value}</option>)}</select></label>
      <label>方式<select value={ron ? "ron" : "tsumo"} onChange={(event) => setRon(event.target.value === "ron")}><option value="tsumo">自摸</option><option value="ron">荣和</option></select></label>
      <button type="button" onClick={() => void generate()} disabled={busy}>{busy ? "生成中" : "生成手牌"}</button>
    </div>
    {error && <p className="tool-error">{error}</p>}
    {result && <div className="generated-result">
      <MiniTiles tiles={result.tiles} winningId={result.winningTile.id} />
      {result.doraIndicators.length > 0 && <div className="generated-dora"><span>宝牌指示牌</span><MiniTiles tiles={result.doraIndicators} /></div>}
      <h3>{result.value.fu} 符 {result.value.han} 番 · {result.value.score.toLocaleString("zh-CN")} 点</h3>
      <p>{result.value.yaku.join(" · ")}</p>
    </div>}
  </section>;
}

function Practice({ gb = false }: { gb?: boolean }) {
  const [deal, setDeal] = useState<PracticeDeal | null>(null);
  const [hand, setHand] = useState<Tile[]>([]);
  const [river, setRiver] = useState<Tile[]>([]);
  const [turn, setTurn] = useState(0);
  const [analysis, setAnalysis] = useState<HandAnalysis | null>(null);
  const [showAnswer, setShowAnswer] = useState(false);
  const [finished, setFinished] = useState(false);
  const [rounds, setRounds] = useState(0);
  const [wins, setWins] = useState(0);
  const [winTurns, setWinTurns] = useState<number[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [gbResult, setGbResult] = useState<ChineseHandValue | null>(null);

  const begin = async () => {
    setError(null); setAnalysis(null); setShowAnswer(false); setFinished(false); setGbResult(null);
    try {
      const next = await api.practiceDeal(undefined, gb ? 0 : 4);
      setDeal(next); setHand([...next.hand, next.draws[0]!]); setRiver([]); setTurn(1);
      setRounds((value) => value + 1);
      setAnalysis(await api.analyzeHand(notation([...next.hand, next.draws[0]!])));
    } catch (reason) { setError(reason instanceof Error ? reason.message : "发牌失败"); }
  };

  const discard = async (tile: Tile) => {
    if (!deal || finished) return;
    const after = hand.filter((candidate) => candidate.id !== tile.id);
    setRiver((current) => [...current, tile]);
    setShowAnswer(false);
    if (turn >= deal.draws.length) {
      setHand(after); setAnalysis(null); setFinished(true); return;
    }
    const nextHand = [...after, deal.draws[turn]!];
    setTurn((value) => value + 1); setHand(nextHand);
    try { setAnalysis(await api.analyzeHand(notation(nextHand))); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "分析失败"); }
  };

  const win = async () => {
    if (gb) {
      try {
        const winningTile = deal?.draws[turn - 1];
        const value = await api.scoreChinese(notation(hand), { tsumo: true, ...(winningTile ? { winningTile: notation([winningTile]) } : {}) });
        setGbResult(value);
        if (!value.legal) { setFinished(true); return; }
      } catch (reason) { setError(reason instanceof Error ? reason.message : "国标计分失败"); return; }
    }
    setWins((value) => value + 1); setWinTurns((value) => [...value, turn]); setFinished(true);
  };
  const best = analysis?.discards.filter((entry) => entry.shanten === analysis.discards[0]?.shanten && entry.remaining === analysis.discards[0]?.remaining) ?? [];
  const bestTypes = new Set(best.map((entry) => entry.tile.type));
  const averageTurn = winTurns.length ? winTurns.reduce((sum, value) => sum + value, 0) / winTurns.length : 0;

  return <section className="tool-card practice-card">
    <header><span>{gb ? "CHINESE OFFICIAL" : "TILE EFFICIENCY"}</span><h2>{gb ? "国标练习" : "牌效练习"}</h2><p>每局 27 巡。{gb ? "无赤牌，和牌后按国标番种验算八番起和。" : "完成切牌后连续摸牌，可随时查看当前向听与最优有效牌答案。"}</p></header>
    {!deal ? <button type="button" className="practice-start" onClick={() => void begin()}>开始练习</button> : <>
      <div className="practice-status"><span>第 {rounds} 局 · {turn} / 27 巡</span><span>{gb ? <b>八番起和</b> : <>DORA <b>{tileText(deal.doraIndicator)}</b></>}</span><span>和牌率 {rounds ? ((wins / rounds) * 100).toFixed(1) : "0.0"}% · 平均 {averageTurn.toFixed(1)} 巡</span></div>
      <div className="practice-river"><small>舍牌</small><MiniTiles tiles={river} /></div>
      <div className="practice-hand">{hand.map((tile) => <TileFace key={tile.id} tile={tile} disabled={finished} selected={showAnswer && bestTypes.has(tile.type)} onClick={() => void discard(tile)} />)}</div>
      {analysis && <div className="practice-actions"><b>{analysis.shanten < 0 ? "已和牌" : analysis.shanten === 0 ? "听牌" : `${analysis.shanten} 向听`}</b>{analysis.shanten < 0 && !finished && <button type="button" onClick={() => void win()}>自摸</button>}<button type="button" onClick={() => setShowAnswer((value) => !value)}>求解</button></div>}
      {showAnswer && best.length > 0 && <p className="practice-answer">建议切 {best.map((entry) => tileText(entry.tile)).join(" / ")}，剩余有效牌 {best[0]!.remaining} 枚。</p>}
      {gbResult && <p className={`practice-answer ${gbResult.legal ? "is-legal" : "is-illegal"}`}>{gbResult.fan} 番 · {gbResult.fans.map((fan) => `${fan.name} ${fan.value}`).join(" / ")} · {gbResult.legal ? "和牌成立" : "不足八番，错和"}</p>}
      {finished && <div className="practice-finished"><strong>{analysis?.shanten === -1 ? "和了" : "流局"}</strong><button type="button" onClick={() => void begin()}>下一局</button></div>}
    </>}
    {error && <p className="tool-error">{error}</p>}
  </section>;
}

function ReplayViewer() {
  const [replay, setReplay] = useState<GameReplay | null>(null);
  const [snapshot, setSnapshot] = useState<GameSnapshot | null>(null);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const go = async (nextStep: number, source = replay) => {
    if (!source) return;
    const safe = Math.max(0, Math.min(nextStep, source.actions.length));
    try { setSnapshot(await api.replaySnapshot(source, safe)); setStep(safe); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "牌谱读取失败"); setPlaying(false); }
  };

  useEffect(() => {
    if (!playing || !replay) return undefined;
    const timer = window.setInterval(() => {
      setStep((current) => {
        if (current >= replay.actions.length) { setPlaying(false); return current; }
        const next = current + 1;
        void api.replaySnapshot(replay, next).then(setSnapshot).catch((reason: Error) => { setError(reason.message); setPlaying(false); });
        return next;
      });
    }, 650);
    return () => window.clearInterval(timer);
  }, [playing, replay]);

  const load = async (file: File) => {
    setError(null); setPlaying(false);
    try {
      const parsed = JSON.parse(await file.text()) as GameReplay;
      setReplay(parsed); setStep(0); setSnapshot(await api.replaySnapshot(parsed, 0));
    } catch (reason) { setError(reason instanceof Error ? reason.message : "牌谱格式无效"); }
  };

  return <section className="tool-card replay-card">
    <header><span>DETERMINISTIC REPLAY</span><h2>牌谱时间轴</h2><p>从种子和逐席动作重演任意时刻；可逐手前后移动或连续播放。</p></header>
    {!replay ? <label className="replay-drop">选择牌谱文件<input type="file" accept="application/json,.json" onChange={(event) => { const file = event.target.files?.[0]; if (file) void load(file); }} /></label> : <>
      <div className="replay-controls"><button type="button" onClick={() => void go(0)}>⏮</button><button type="button" onClick={() => void go(step - 1)}>◀</button><button type="button" onClick={() => setPlaying((value) => !value)}>{playing ? "暂停" : "播放"}</button><button type="button" onClick={() => void go(step + 1)}>▶</button><button type="button" onClick={() => void go(replay.actions.length)}>⏭</button><span>{step} / {replay.actions.length}</span></div>
      <input className="replay-range" type="range" min={0} max={replay.actions.length} value={step} onChange={(event) => void go(Number(event.target.value))} />
      {snapshot && <div className="replay-board">
        <div className="replay-round"><b>{snapshot.roundWind}{snapshot.handNumber}局</b><span>{snapshot.honba} 本场 · 余 {snapshot.wallRemaining} 枚</span></div>
        <div className="replay-players">{snapshot.players.map((player) => <article key={player.seat} className={snapshot.turn === player.seat ? "is-turn" : ""}><strong>{player.name}</strong><b>{player.score.toLocaleString("zh-CN")}</b><div>{player.river.map((tile) => <TileFace key={tile.id} tile={tile} small />)}</div></article>)}</div>
        <div className="replay-hand"><span>视点手牌</span><MiniTiles tiles={snapshot.players[snapshot.humanSeat]!.hand} /></div>
        <p className="replay-action">{step === 0 ? "牌局开始" : `${snapshot.players[replay.actions[step - 1]!.seat]?.name ?? "玩家"} · ${replay.actions[step - 1]!.action.type}`}</p>
      </div>}
    </>}
    {error && <p className="tool-error">{error}</p>}
  </section>;
}

const DEFAULT_EDITOR: CustomCharacterConfig = {
  id: "custom", name: "自定义角色", school: "人物编辑器", ability: "牌山标记",
  description: "按自己的策略修改物理牌山的抽取权重。", color: "#b58a62",
  weights: { effective: 1.8, dora: 1.3, red: 1.2, honor: 1, pair: 1.2, triplet: 1.1, early: 1.1, late: 1.4 },
};

const WEIGHT_LABELS: Array<[keyof CustomCharacterConfig["weights"], string, string]> = [
  ["effective", "有效牌", "降低向听数的牌"], ["dora", "宝牌", "当前全部宝牌"],
  ["red", "赤牌", "赤五万/筒/索"], ["honor", "字牌", "风牌与三元牌"],
  ["pair", "对子", "手中已有一枚"], ["triplet", "刻子", "手中已有两枚"],
  ["early", "序盘", "前六巡整体倍率"], ["late", "终盘", "第七巡后整体倍率"],
];

function CharacterEditor({ onSaved }: { onSaved?: ((config: CustomCharacterConfig) => void) | undefined }) {
  const [config, setConfig] = useState<CustomCharacterConfig>(() => {
    try { return JSON.parse(localStorage.getItem("mjpancake-custom-character") ?? "null") as CustomCharacterConfig ?? DEFAULT_EDITOR; }
    catch { return DEFAULT_EDITOR; }
  });
  const [message, setMessage] = useState<string | null>(null);
  const updateWeight = (key: keyof CustomCharacterConfig["weights"], value: number) => setConfig((current) => ({ ...current, weights: { ...current.weights, [key]: value } }));
  const save = () => {
    localStorage.setItem("mjpancake-custom-character", JSON.stringify(config));
    onSaved?.(config); setMessage("已保存；在主菜单选择“自定义角色”即可使用。");
  };
  const exportConfig = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(config, null, 2)], { type: "application/json" }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = "mjpancake-character.json"; anchor.click(); URL.revokeObjectURL(url);
  };
  const importConfig = async (file: File) => {
    try {
      const next = JSON.parse(await file.text()) as CustomCharacterConfig;
      if (next.id !== "custom" || !next.weights) throw new Error("不是人物配置文件");
      setConfig(next); setMessage("配置已载入，请确认后保存。");
    } catch (reason) { setMessage(reason instanceof Error ? reason.message : "导入失败"); }
  };
  return <section className="tool-card editor-card">
    <header><span>CUSTOM GIRL</span><h2>人物编辑器</h2><p>安全的声明式能力配置：所有效果只调整真实剩余牌的权重，不会复制或凭空制造牌。</p></header>
    <div className="editor-meta">
      <label>姓名<input value={config.name} maxLength={24} onChange={(event) => setConfig({ ...config, name: event.target.value })} /></label>
      <label>所属<input value={config.school} maxLength={32} onChange={(event) => setConfig({ ...config, school: event.target.value })} /></label>
      <label>能力名<input value={config.ability} maxLength={32} onChange={(event) => setConfig({ ...config, ability: event.target.value })} /></label>
      <label>主题色<input type="color" value={config.color} onChange={(event) => setConfig({ ...config, color: event.target.value })} /></label>
      <label className="editor-description">说明<input value={config.description} maxLength={160} onChange={(event) => setConfig({ ...config, description: event.target.value })} /></label>
    </div>
    <div className="weight-editor">{WEIGHT_LABELS.map(([key, label, note]) => <label key={key}><span><b>{label}</b><small>{note}</small></span><input type="range" min="0.1" max="5" step="0.1" value={config.weights[key]} onChange={(event) => updateWeight(key, Number(event.target.value))} /><output>{config.weights[key].toFixed(1)}×</output></label>)}</div>
    <div className="editor-preview" style={{ borderColor: config.color }}><span style={{ color: config.color }}>{config.name.slice(-1)}</span><div><small>{config.school}</small><strong>{config.name}</strong><b style={{ color: config.color }}>{config.ability}</b><p>{config.description}</p></div></div>
    <div className="editor-actions"><button type="button" className="lobby-primary" onClick={save}>保存人物</button><button type="button" onClick={exportConfig}>导出</button><label>导入<input type="file" accept="application/json,.json" onChange={(event) => { const file = event.target.files?.[0]; if (file) void importConfig(file); }} /></label></div>
    {message && <p className="editor-message">{message}</p>}
  </section>;
}

export function ToolsHub({ onBack, onCustomSaved, system, characters, initialTab = "analyze" }: { onBack: () => void; onCustomSaved?: (config: CustomCharacterConfig) => void; system: SystemSettingsController; characters: Character[]; initialTab?: "analyze" | "settings" }) {
  const [tab, setTab] = useState<"analyze" | "generate" | "practice" | "practiceGb" | "replay" | "editor" | "settings">(initialTab);
  return <main className="tools-shell">
    <header className="tools-header"><button type="button" className="wordmark" onClick={onBack}>松饼<span>麻将</span></button><div><span>MAHJONG LAB</span><b>麻将部备品</b></div><button type="button" className="exit-button" onClick={onBack}>返回</button></header>
    <nav className="tool-tabs"><button type="button" className={tab === "analyze" ? "is-active" : ""} onClick={() => setTab("analyze")}>牌形分解</button><button type="button" className={tab === "generate" ? "is-active" : ""} onClick={() => setTab("generate")}>手役生成</button><button type="button" className={tab === "practice" ? "is-active" : ""} onClick={() => setTab("practice")}>牌效练习</button><button type="button" className={tab === "practiceGb" ? "is-active" : ""} onClick={() => setTab("practiceGb")}>国标练习</button><button type="button" className={tab === "replay" ? "is-active" : ""} onClick={() => setTab("replay")}>牌谱</button><button type="button" className={tab === "editor" ? "is-active" : ""} onClick={() => setTab("editor")}>人物编辑</button><button type="button" className={tab === "settings" ? "is-active" : ""} onClick={() => setTab("settings")}>系统设置</button></nav>
    <div className="tools-content">{tab === "analyze" ? <Analyzer /> : tab === "generate" ? <Generator /> : tab === "practice" ? <Practice key="riichi" /> : tab === "practiceGb" ? <Practice key="gb" gb /> : tab === "replay" ? <ReplayViewer /> : tab === "editor" ? <CharacterEditor onSaved={onCustomSaved} /> : <SystemSettingsPanel system={system} characters={characters} />}</div>
  </main>;
}
