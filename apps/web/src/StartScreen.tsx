import { useMemo, useState } from "react";
import type { Character, CharacterId, GameReplay, RuleConfig } from "../../../packages/core/src/types";

const DEFAULT_RULES: RuleConfig = {
  fly: true, headJump: true, nagashiMangan: true, ippatsu: true, uraDora: true, kanDora: true,
  daiminkanPao: true, redFives: 4, startingPoints: 25_000, returnPoints: 30_000, hill: 20_000, roundLimit: 8,
};

export type OpponentSelection = [CharacterId | null, CharacterId | null, CharacterId | null];

interface StartScreenProps {
  characters: Character[];
  portraitUrls: Partial<Record<CharacterId, string>>;
  onStart: (id: CharacterId, rules: RuleConfig, opponents: OpponentSelection) => void;
  onImport: (replay: GameReplay) => void;
  onTools: () => void;
  onSettings: () => void;
  onOnline: () => void;
  loading: boolean;
}

export function StartScreen({ characters, portraitUrls, onStart, onImport, onTools, onSettings, onOnline, loading }: StartScreenProps) {
  const [selected, setSelected] = useState<CharacterId>("kuro");
  const [opponents, setOpponents] = useState<OpponentSelection>([null, null, null]);
  const [rules, setRules] = useState(DEFAULT_RULES);
  const toggle = (key: keyof RuleConfig) => setRules((current) => ({ ...current, [key]: !current[key] }));
  const current = characters.find((character) => character.id === selected) ?? characters[0];
  const portraitFor = (character: Character | undefined) => character ? portraitUrls[character.id] ?? character.portraitUrl : undefined;
  const currentPortraitUrl = portraitFor(current);
  const characterGroups = useMemo(() => {
    const grouped = new Map<string, Character[]>();
    for (const character of characters) grouped.set(character.school, [...(grouped.get(character.school) ?? []), character]);
    return [...grouped].map(([school, members]) => ({ school, members }));
  }, [characters]);
  const choosePlayer = (id: CharacterId) => {
    setSelected(id);
    setOpponents((currentOpponents) => currentOpponents.map((character) => character === id ? null : character) as OpponentSelection);
  };
  const chooseOpponent = (index: number, id: CharacterId | null) => {
    setOpponents((currentOpponents) => currentOpponents.map((character, seatIndex) => seatIndex === index ? id : character) as OpponentSelection);
  };
  const toggles = ([['fly', '击飞结束'], ['headJump', '头跳'], ['uraDora', '里宝牌'], ['kanDora', '杠宝牌'], ['ippatsu', '一发'], ['nagashiMangan', '流局满贯'], ['daiminkanPao', '大明杠包牌']] as Array<[keyof RuleConfig, string]>);
  return (
    <main className="room-screen">
      <div className="room-screen__stars" aria-hidden="true" />
      <section className="room-frame">
        <header className="room-header">
          <button type="button" className="room-brand" onClick={onTools}>松饼<span>麻雀</span></button>
          <div className="room-number"><small>PRIVATE MATCH</small><strong>No. SOLO-01</strong></div>
          <button type="button" className="room-online" onClick={onOnline}><span>●</span> 联机房间</button>
        </header>

        <div className="room-layout">
          <aside className="room-profile" style={{ "--character-color": current?.color ?? "#d6b56e" } as React.CSSProperties}>
            <span className="room-kicker">SELECTED PLAYER</span>
            <div className={`room-portrait ${currentPortraitUrl ? "has-image" : ""}`} style={currentPortraitUrl ? { backgroundImage: `linear-gradient(180deg, transparent 58%, rgba(7,15,37,.88)), url("${currentPortraitUrl}")` } : undefined}>
              <span className="room-portrait__orbit" />
              <strong>{current?.name.slice(-1) ?? "雀"}</strong>
              <i>{current?.school ?? "角色档案"}</i>
            </div>
            <div className="room-profile__copy">
              <small>{current?.school}</small>
              <h1>{current?.name ?? "选择角色"}</h1>
              <b>{current?.ability ?? "能力待命"}</b>
              <p>{current?.description ?? "从中间的角色列表选择本局角色。"}</p>
            </div>
          </aside>

          <section className="room-roster">
            <header className="room-section-title"><div><span>01</span><small>CHARACTER ROSTER</small><h2>选择出战角色</h2></div><b>{Math.max(0, characters.length - 1)} 名内置 + 自定义</b></header>
            <div className="room-character-groups">
              {characterGroups.map(({ school, members }) => (
                <section className="room-character-group" key={school} aria-label={`${school}角色`}>
                  <h3><span>{school}</span><small>{members.length}</small></h3>
                  <div className="room-character-grid">
                    {members.map((character) => {
                      const avatarUrl = portraitFor(character) ?? character.avatarUrl;
                      return (
                      <button
                        key={character.id}
                        type="button"
                        aria-label={`选择${character.name}`}
                        title={`${character.school} · ${character.name} · ${character.ability}`}
                        className={selected === character.id ? "is-selected" : ""}
                        style={{ "--character-color": character.color } as React.CSSProperties}
                        onClick={() => choosePlayer(character.id)}
                      >
                        <span className={avatarUrl ? "has-avatar" : ""} style={avatarUrl ? { backgroundImage: `url("${avatarUrl}")` } : undefined}>{avatarUrl ? "" : character.name.slice(-1)}</span>
                        <small>{character.name}</small>
                      </button>
                    );})}
                  </div>
                </section>
              ))}
            </div>

            <div className="room-seat-heading"><span>02</span><div><small>TABLE FORMATION</small><h2>四人席位</h2></div></div>
            <div className="room-preview-seats">
              <article className="is-player" style={{ "--character-color": current?.color ?? "#d6b56e" } as React.CSSProperties}>
                <i>东</i><strong>{current?.name ?? "玩家"}</strong><small>PLAYER · 你</small>
              </article>
              {(["南", "西", "北"] as const).map((wind, index) => {
                const assigned = characters.find((character) => character.id === opponents[index]);
                return (
                  <article key={wind} className={assigned ? "is-assigned" : ""} style={{ "--character-color": assigned?.color ?? "#4a5f89" } as React.CSSProperties}>
                    <i>{wind}</i><strong>{assigned?.name ?? "随机角色"}</strong>
                    <select aria-label={`${wind}家角色`} value={opponents[index] ?? ""} onChange={(event) => chooseOpponent(index, event.target.value ? event.target.value as CharacterId : null)}>
                      <option value="">随机角色</option>
                      {characterGroups.map(({ school, members }) => (
                        <optgroup label={school} key={school}>
                          {members.filter((character) => character.id !== "custom").map((character) => (
                            <option key={character.id} value={character.id} disabled={character.id === selected || opponents.some((opponent, seatIndex) => seatIndex !== index && opponent === character.id)}>{character.name}</option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                    <small>CPU 0{index + 1} · {assigned?.school ?? "自动补位"}</small>
                  </article>
                );
              })}
            </div>
          </section>

          <aside className="room-settings">
            <header><span>03</span><div><small>MATCH SETTINGS</small><h2>牌局规则</h2></div></header>
            <label><span>比赛长度</span><select value={rules.roundLimit} onChange={(event) => setRules({ ...rules, roundLimit: Number(event.target.value) as 4 | 8 })}><option value={4}>东风战</option><option value={8}>东南战</option></select></label>
            <label><span>配给原点</span><select value={rules.startingPoints} onChange={(event) => { const points = Number(event.target.value); setRules({ ...rules, startingPoints: points, returnPoints: points === 25_000 ? 30_000 : points, hill: points === 25_000 ? 20_000 : 0 }); }}><option value={25000}>25,000</option><option value={100000}>100,000</option></select></label>
            <label><span>赤宝牌</span><select value={rules.redFives} onChange={(event) => setRules({ ...rules, redFives: Number(event.target.value) as 0 | 3 | 4 })}><option value={0}>关闭</option><option value={3}>3 枚</option><option value={4}>4 枚</option></select></label>
            <div className="room-rule-toggles">
              {toggles.map(([key, label]) => <button key={key} type="button" className={rules[key] ? "is-on" : ""} onClick={() => toggle(key)}><span>{label}</span><b>{rules[key] ? "开启" : "关闭"}</b></button>)}
            </div>
          </aside>
        </div>

        <footer className="room-footer">
          <div className="room-secondary-actions">
            <label>导入牌谱<input type="file" accept="application/json,.json" onChange={(event) => { const file = event.target.files?.[0]; if (file) file.text().then((text) => onImport(JSON.parse(text) as GameReplay)); }} /></label>
            <button type="button" onClick={onTools}>麻将工具</button>
            <button type="button" onClick={onSettings}>系统设置</button>
          </div>
          <button className="room-start" type="button" disabled={loading || characters.length === 0} onClick={() => onStart(selected, rules, opponents)}><span>✦</span>{loading ? "正在洗牌…" : "开始游戏"}<span>✦</span></button>
          <small>NODE AUTHORITY · 四人立直麻将 · AI 补位</small>
        </footer>
      </section>
    </main>
  );
}
