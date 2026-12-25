import { bridge } from "../bridge";
import type { GameListItem, PlayerProfile, SavedGame, Settings } from "./types";

const SETTINGS = "settings.json";
const PROFILE = "profile.json";
const GAME_INDEX = "games/index.json";

export const defaultSettings: Settings = {
  version: 1,
  enginePath: null,
  engineThreads: 4,
  engineHashMb: 256,
  claudePath: null,
  coachSpeed: "balanced",
  theme: "system",
  lastGame: { userSide: "black", level: 4, mode: "guided" },
};

/** 保存ファイルは外との境界なので、壊れていたら読めた所まで使わず、はっきり失敗させる。 */
function parse<T extends { version: number }>(path: string, text: string): T {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error(`${path} が壊れています。データフォルダのこのファイルを確かめてください。`);
  }
  if (typeof value !== "object" || value === null || (value as { version?: unknown }).version !== 1) {
    throw new Error(`${path} の形式が読めません。`);
  }
  return value as T;
}

export async function loadSettings(): Promise<Settings> {
  const text = await bridge().dataRead(SETTINGS);
  if (!text) return defaultSettings;
  const saved = parse<Settings>(SETTINGS, text);
  return { ...defaultSettings, ...saved, lastGame: { ...defaultSettings.lastGame, ...saved.lastGame } };
}

export function saveSettings(settings: Settings): Promise<void> {
  return bridge().dataWrite(SETTINGS, JSON.stringify(settings, null, 2));
}

export async function loadProfile(): Promise<PlayerProfile | null> {
  const text = await bridge().dataRead(PROFILE);
  return text ? parse<PlayerProfile>(PROFILE, text) : null;
}

export function saveProfile(profile: PlayerProfile): Promise<void> {
  return bridge().dataWrite(PROFILE, JSON.stringify(profile, null, 2));
}

export async function listGames(): Promise<GameListItem[]> {
  const text = await bridge().dataRead(GAME_INDEX);
  if (!text) return [];
  return parse<{ version: 1; games: GameListItem[] }>(GAME_INDEX, text).games;
}

export async function loadGame(id: string): Promise<SavedGame> {
  const path = `games/${id}.json`;
  const text = await bridge().dataRead(path);
  if (!text) throw new Error("この対局の記録が見つかりません。");
  return parse<SavedGame>(path, text);
}

export function toListItem(game: SavedGame): GameListItem {
  const { id, startedAt, userSide, level, mode, result, endReason, strategy, stats } = game;
  return { id, startedAt, userSide, level, mode, result, endReason, strategy, stats, plyCount: game.plies.length };
}

/** 対局の記録（と KIF）を書き、一覧を更新する。同じ id なら上書き。KIF を渡さなければ前の KIF を残す。 */
export async function saveGame(game: SavedGame, kif?: string): Promise<void> {
  await bridge().dataWrite(`games/${game.id}.json`, JSON.stringify(game));
  if (kif !== undefined) await bridge().dataWrite(`games/${game.id}.kif`, kif);
  const games = (await listGames()).filter((g) => g.id !== game.id);
  games.push(toListItem(game));
  games.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  await bridge().dataWrite(GAME_INDEX, JSON.stringify({ version: 1, games }));
}

/** ファイル名に使える、時刻順に並ぶ id */
export function newGameId(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}
