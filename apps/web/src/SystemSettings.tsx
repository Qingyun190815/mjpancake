import { useCallback, useEffect, useRef, useState } from "react";
import type { Character, CharacterId } from "../../../packages/core/src/types";

export type TableCloth = "midnight" | "jade" | "sakura" | "violet" | "custom";

export interface SystemSettingsState {
  tableCloth: TableCloth;
  tableImageName: string | null;
  bgmName: string | null;
  bgmVolume: number;
  bgmLoop: boolean;
  portraitNames: Partial<Record<CharacterId, string>>;
}

export interface SystemSettingsController {
  settings: SystemSettingsState;
  tableImageUrl: string | null;
  bgmUrl: string | null;
  bgmPlaying: boolean;
  portraitUrls: Partial<Record<CharacterId, string>>;
  update: (patch: Partial<SystemSettingsState>) => void;
  replaceTableImage: (file: File) => Promise<void>;
  removeTableImage: () => Promise<void>;
  replaceBgm: (file: File) => Promise<void>;
  removeBgm: () => Promise<void>;
  toggleBgm: () => Promise<boolean>;
  replacePortrait: (character: CharacterId, file: File) => Promise<void>;
  removePortrait: (character: CharacterId) => Promise<void>;
}

export const TABLE_CLOTHS: Array<{ id: Exclude<TableCloth, "custom">; name: string; note: string; background: string }> = [
  { id: "midnight", name: "星夜蓝", note: "默认布景", background: "radial-gradient(circle at 50% 46%, #426178, #26394f 52%, #141e31 86%)" },
  { id: "jade", name: "翡翠青", note: "传统牌桌", background: "radial-gradient(circle at 50% 46%, #568976, #285b55 52%, #123536 86%)" },
  { id: "sakura", name: "绯樱红", note: "暖色布景", background: "radial-gradient(circle at 50% 46%, #bd8678, #875566 52%, #3c263e 86%)" },
  { id: "violet", name: "月影紫", note: "深色布景", background: "radial-gradient(circle at 50% 46%, #776f9e, #4d426f 52%, #282540 86%)" },
];

const DEFAULT_SETTINGS: SystemSettingsState = {
  tableCloth: "midnight",
  tableImageName: null,
  bgmName: null,
  bgmVolume: 0.45,
  bgmLoop: true,
  portraitNames: {},
};
const SETTINGS_KEY = "mjpancake-system-settings";
const DB_NAME = "mjpancake-local-media";
const STORE_NAME = "media";
const TABLE_IMAGE_KEY = "table-cloth";
const BGM_KEY = "background-music";
const portraitKey = (character: CharacterId) => `portrait-${character}`;

function loadSettings(): SystemSettingsState {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "null") as Partial<SystemSettingsState> | null;
    const tableCloth = saved?.tableCloth && ["midnight", "jade", "sakura", "violet", "custom"].includes(saved.tableCloth) ? saved.tableCloth : DEFAULT_SETTINGS.tableCloth;
    return {
      ...DEFAULT_SETTINGS,
      ...saved,
      tableCloth,
      bgmVolume: Math.max(0, Math.min(1, Number(saved?.bgmVolume ?? DEFAULT_SETTINGS.bgmVolume))),
      bgmLoop: saved?.bgmLoop ?? DEFAULT_SETTINGS.bgmLoop,
      portraitNames: saved?.portraitNames && typeof saved.portraitNames === "object" ? saved.portraitNames : {},
    };
  } catch { return DEFAULT_SETTINGS; }
}

function openMediaDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("无法打开本地媒体库"));
  });
}

async function readMedia(key: string): Promise<Blob | null> {
  const db = await openMediaDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(key);
    request.onsuccess = () => { db.close(); resolve(request.result instanceof Blob ? request.result : null); };
    request.onerror = () => { db.close(); reject(request.error ?? new Error("读取本地媒体失败")); };
  });
}

async function writeMedia(key: string, file: Blob): Promise<void> {
  const db = await openMediaDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE_NAME, "readwrite").objectStore(STORE_NAME).put(file, key);
    request.onsuccess = () => { db.close(); resolve(); };
    request.onerror = () => { db.close(); reject(request.error ?? new Error("保存本地媒体失败")); };
  });
}

async function deleteMedia(key: string): Promise<void> {
  const db = await openMediaDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE_NAME, "readwrite").objectStore(STORE_NAME).delete(key);
    request.onsuccess = () => { db.close(); resolve(); };
    request.onerror = () => { db.close(); reject(request.error ?? new Error("删除本地媒体失败")); };
  });
}

export function useSystemSettings(): SystemSettingsController {
  const [settings, setSettings] = useState(loadSettings);
  const [tableImageUrl, setTableImageUrl] = useState<string | null>(null);
  const [bgmUrl, setBgmUrl] = useState<string | null>(null);
  const [bgmPlaying, setBgmPlaying] = useState(false);
  const [portraitUrls, setPortraitUrls] = useState<Partial<Record<CharacterId, string>>>({});
  const tableUrlRef = useRef<string | null>(null);
  const bgmUrlRef = useRef<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const portraitUrlRefs = useRef<Partial<Record<CharacterId, string>>>({});
  const initialPortraitIds = useRef(Object.keys(settings.portraitNames) as CharacterId[]);

  const setMediaUrl = useCallback((kind: "table" | "bgm", blob: Blob | null) => {
    const reference = kind === "table" ? tableUrlRef : bgmUrlRef;
    if (reference.current) URL.revokeObjectURL(reference.current);
    const next = blob ? URL.createObjectURL(blob) : null;
    reference.current = next;
    if (kind === "table") setTableImageUrl(next); else setBgmUrl(next);
  }, []);

  const setPortraitUrl = useCallback((character: CharacterId, blob: Blob | null) => {
    const current = portraitUrlRefs.current[character];
    if (current) URL.revokeObjectURL(current);
    const next = blob ? URL.createObjectURL(blob) : undefined;
    portraitUrlRefs.current = { ...portraitUrlRefs.current, [character]: next };
    setPortraitUrls((urls) => ({ ...urls, [character]: next }));
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.all([readMedia(TABLE_IMAGE_KEY), readMedia(BGM_KEY)]).then(([table, music]) => {
      if (!active) return;
      setMediaUrl("table", table);
      setMediaUrl("bgm", music);
    }).catch(() => undefined);
    for (const character of initialPortraitIds.current) {
      void readMedia(portraitKey(character)).then((portrait) => { if (active) setPortraitUrl(character, portrait); }).catch(() => undefined);
    }
    return () => { active = false; };
  }, [setMediaUrl, setPortraitUrl]);

  useEffect(() => {
    const audio = new Audio();
    audio.preload = "metadata";
    const onPlay = () => setBgmPlaying(true);
    const onPause = () => setBgmPlaying(false);
    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("ended", onPause);
    audioRef.current = audio;
    return () => {
      audio.pause();
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("pause", onPause);
      audio.removeEventListener("ended", onPause);
      audioRef.current = null;
    };
  }, []);

  useEffect(() => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    if (audioRef.current) {
      audioRef.current.volume = settings.bgmVolume;
      audioRef.current.loop = settings.bgmLoop;
    }
  }, [settings]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.pause();
    if (bgmUrl) { audio.src = bgmUrl; audio.load(); }
    else { audio.removeAttribute("src"); audio.load(); }
  }, [bgmUrl]);

  useEffect(() => () => {
    if (tableUrlRef.current) URL.revokeObjectURL(tableUrlRef.current);
    if (bgmUrlRef.current) URL.revokeObjectURL(bgmUrlRef.current);
    for (const url of Object.values(portraitUrlRefs.current)) if (url) URL.revokeObjectURL(url);
  }, []);

  const update = useCallback((patch: Partial<SystemSettingsState>) => setSettings((current) => ({ ...current, ...patch })), []);

  const replaceTableImage = useCallback(async (file: File) => {
    if (!file.type.startsWith("image/")) throw new Error("请选择图片文件");
    if (file.size > 15 * 1024 * 1024) throw new Error("牌布图片不能超过 15 MB");
    await writeMedia(TABLE_IMAGE_KEY, file);
    setMediaUrl("table", file);
    update({ tableCloth: "custom", tableImageName: file.name });
  }, [setMediaUrl, update]);

  const removeTableImage = useCallback(async () => {
    await deleteMedia(TABLE_IMAGE_KEY);
    setMediaUrl("table", null);
    update({ tableCloth: "midnight", tableImageName: null });
  }, [setMediaUrl, update]);

  const replaceBgm = useCallback(async (file: File) => {
    if (!file.type.startsWith("audio/")) throw new Error("请选择音频文件");
    if (file.size > 80 * 1024 * 1024) throw new Error("背景音乐不能超过 80 MB");
    audioRef.current?.pause();
    await writeMedia(BGM_KEY, file);
    setMediaUrl("bgm", file);
    update({ bgmName: file.name });
  }, [setMediaUrl, update]);

  const removeBgm = useCallback(async () => {
    audioRef.current?.pause();
    await deleteMedia(BGM_KEY);
    setMediaUrl("bgm", null);
    update({ bgmName: null });
  }, [setMediaUrl, update]);

  const toggleBgm = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio || !bgmUrl) return false;
    if (!audio.paused) { audio.pause(); return false; }
    audio.volume = settings.bgmVolume;
    audio.loop = settings.bgmLoop;
    await audio.play();
    return true;
  }, [bgmUrl, settings.bgmLoop, settings.bgmVolume]);

  const replacePortrait = useCallback(async (character: CharacterId, file: File) => {
    if (!file.type.startsWith("image/")) throw new Error("请选择图片文件");
    if (file.size > 15 * 1024 * 1024) throw new Error("角色立绘不能超过 15 MB");
    await writeMedia(portraitKey(character), file);
    setPortraitUrl(character, file);
    update({ portraitNames: { ...settings.portraitNames, [character]: file.name } });
  }, [setPortraitUrl, settings.portraitNames, update]);

  const removePortrait = useCallback(async (character: CharacterId) => {
    await deleteMedia(portraitKey(character));
    setPortraitUrl(character, null);
    const nextNames = { ...settings.portraitNames };
    delete nextNames[character];
    update({ portraitNames: nextNames });
  }, [setPortraitUrl, settings.portraitNames, update]);

  return { settings, tableImageUrl, bgmUrl, bgmPlaying, portraitUrls, update, replaceTableImage, removeTableImage, replaceBgm, removeBgm, toggleBgm, replacePortrait, removePortrait };
}

export function SystemSettingsPanel({ system, characters }: { system: SystemSettingsController; characters: Character[] }) {
  const [message, setMessage] = useState<string | null>(null);
  const [portraitCharacter, setPortraitCharacter] = useState<CharacterId>(characters[0]?.id ?? "kuro");
  const currentPortraitCharacter = characters.find((character) => character.id === portraitCharacter) ?? characters[0];
  const currentCustomPortraitUrl = currentPortraitCharacter ? system.portraitUrls[currentPortraitCharacter.id] : undefined;
  const currentPortraitUrl = currentCustomPortraitUrl ?? currentPortraitCharacter?.portraitUrl;
  const selectedPreset = TABLE_CLOTHS.find((cloth) => cloth.id === system.settings.tableCloth);
  const clothBackground = system.settings.tableCloth === "custom" && system.tableImageUrl
    ? `linear-gradient(rgba(5,12,28,.28), rgba(5,12,28,.48)), url("${system.tableImageUrl}") center / cover`
    : selectedPreset?.background ?? TABLE_CLOTHS[0]!.background;

  const run = async (task: () => Promise<void>, success: string) => {
    try { await task(); setMessage(success); }
    catch (reason) { setMessage(reason instanceof Error ? reason.message : "设置失败"); }
  };

  return <section className="tool-card system-settings-card">
    <header><span>SYSTEM SETTINGS</span><h2>系统设置</h2><p>自定义牌桌布景与背景音乐；媒体仅保存在当前浏览器中，不会上传到服务器。</p></header>
    <div className="system-settings-grid">
      <section className="setting-section">
        <header><div><span>01</span><h3>牌布</h3></div><small>TABLE CLOTH</small></header>
        <div className="cloth-preview" style={{ background: clothBackground }}><span>{system.settings.tableCloth === "custom" ? system.settings.tableImageName : selectedPreset?.name}</span></div>
        <div className="cloth-presets">
          {TABLE_CLOTHS.map((cloth) => <button key={cloth.id} type="button" className={system.settings.tableCloth === cloth.id ? "is-selected" : ""} onClick={() => system.update({ tableCloth: cloth.id })}><i style={{ background: cloth.background }} /><span><b>{cloth.name}</b><small>{cloth.note}</small></span></button>)}
          {system.tableImageUrl && <button type="button" className={system.settings.tableCloth === "custom" ? "is-selected" : ""} onClick={() => system.update({ tableCloth: "custom" })}><i style={{ backgroundImage: `url("${system.tableImageUrl}")` }} /><span><b>自定义</b><small>{system.settings.tableImageName}</small></span></button>}
        </div>
        <div className="setting-actions"><label>{system.tableImageUrl ? "替换牌布图片" : "导入牌布图片"}<input type="file" accept="image/*" onChange={(event) => { const file = event.target.files?.[0]; if (file) void run(() => system.replaceTableImage(file), "牌布已替换并应用到牌桌。"); event.target.value = ""; }} /></label>{system.tableImageUrl && <button type="button" onClick={() => void run(system.removeTableImage, "已恢复默认牌布。")}>移除自定义</button>}</div>
      </section>

      <section className="setting-section music-setting">
        <header><div><span>02</span><h3>背景音乐</h3></div><small>BACKGROUND MUSIC</small></header>
        <div className={`music-now ${system.bgmPlaying ? "is-playing" : ""}`}><i>{system.bgmPlaying ? "Ⅱ" : "♪"}</i><div><small>{system.bgmPlaying ? "NOW PLAYING" : system.bgmUrl ? "READY" : "NO TRACK"}</small><strong>{system.settings.bgmName ?? "尚未配置音乐"}</strong></div></div>
        <div className="music-controls">
          <button type="button" className="music-play" disabled={!system.bgmUrl} onClick={() => void system.toggleBgm().catch((reason: Error) => setMessage(reason.message))}>{system.bgmPlaying ? "暂停" : "播放"}</button>
          <label className="music-volume"><span>音乐音量</span><input type="range" min="0" max="1" step="0.01" value={system.settings.bgmVolume} aria-label="背景音乐音量" onChange={(event) => system.update({ bgmVolume: Number(event.target.value) })} /><output>{Math.round(system.settings.bgmVolume * 100)}%</output></label>
          <button type="button" className={`music-loop ${system.settings.bgmLoop ? "is-on" : ""}`} aria-pressed={system.settings.bgmLoop} onClick={() => system.update({ bgmLoop: !system.settings.bgmLoop })}>循环播放 <b>{system.settings.bgmLoop ? "开启" : "关闭"}</b></button>
        </div>
        <div className="setting-actions"><label>{system.bgmUrl ? "替换背景音乐" : "导入背景音乐"}<input type="file" accept="audio/*" onChange={(event) => { const file = event.target.files?.[0]; if (file) void run(() => system.replaceBgm(file), "背景音乐已替换，可以开始播放。"); event.target.value = ""; }} /></label>{system.bgmUrl && <button type="button" onClick={() => void run(system.removeBgm, "背景音乐已移除。")}>移除音乐</button>}</div>
        <p className="setting-hint">支持浏览器可播放的 MP3、OGG、WAV、M4A 等格式，最大 80 MB。</p>
      </section>

      <section className="setting-section portrait-setting">
        <header><div><span>03</span><h3>局内立绘</h3></div><small>CHARACTER PORTRAIT</small></header>
        <div className="portrait-setting__body">
          <div className={`portrait-setting__preview ${currentPortraitUrl ? "has-image" : ""}`} style={{ "--character-color": currentPortraitCharacter?.color ?? "#d6b56e", ...(currentPortraitUrl ? { backgroundImage: `linear-gradient(180deg, transparent 48%, rgba(6,13,31,.88)), url("${currentPortraitUrl}")` } : {}) } as React.CSSProperties}><strong>{currentPortraitCharacter?.name.slice(-1) ?? "雀"}</strong><span>{currentPortraitCharacter?.name ?? "选择角色"}</span></div>
          <div className="portrait-setting__controls">
            <label>选择角色<select aria-label="立绘角色" value={portraitCharacter} onChange={(event) => setPortraitCharacter(event.target.value as CharacterId)}>{characters.map((character) => <option key={character.id} value={character.id}>{character.school} · {character.name}</option>)}</select></label>
            <p>推荐使用竖版 PNG/WebP，透明背景或半身立绘效果最佳。图片只保存在当前浏览器。</p>
            <div className="setting-actions"><label>{currentPortraitUrl ? "替换角色立绘" : "导入角色立绘"}<input type="file" accept="image/*" onChange={(event) => { const file = event.target.files?.[0]; if (file && currentPortraitCharacter) void run(() => system.replacePortrait(currentPortraitCharacter.id, file), `${currentPortraitCharacter.name}的局内立绘已更新。`); event.target.value = ""; }} /></label>{currentCustomPortraitUrl && currentPortraitCharacter && <button type="button" onClick={() => void run(() => system.removePortrait(currentPortraitCharacter.id), currentPortraitCharacter.portraitUrl ? "已恢复内置立绘。" : "已恢复大字占位。")}>恢复内置</button>}</div>
          </div>
        </div>
      </section>
    </div>
    {message && <p className="editor-message" role="status">{message}</p>}
  </section>;
}
