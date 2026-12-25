import { bridge } from "../bridge";
import { migrateGame, migrateProfile } from "./migrate";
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
function parseVersioned(path: string, text: string, versions: number[]): { version: number } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error(`${path} が壊れています。データフォルダのこのファイルを確かめてください。`);
  }
  const version = typeof value === "object" && value !== null ? (value as { version?: unknown }).version : undefined;
  if (typeof version !== "number" || !versions.includes(version)) {
    throw new Error(`${path} の形式が読めません（版 ${String(version)}）。`);
  }
  return value as { version: number };
}

function parse<T extends { version: number }>(path: string, text: string): T {
  return parseVersioned(path, text, [1]) as T;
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
  if (!text) return null;
  const value = parseVersioned(PROFILE, text, [1, 2]);
  return value.version === 1 ? migrateProfile(value) : (value as PlayerProfile);
}

export function saveProfile(profile: PlayerProfile): Promise<void> {
  return bridge().dataWrite(PROFILE, JSON.stringify(profile, null, 2));
}

const INDEX_VERSION = 2;

/** 一覧は記録から作り直せる。版が古ければ、記録を読み直して作り直す */
export async function listGames(): Promise<GameListItem[]> {
  const text = await bridge().dataRead(GAME_INDEX);
  if (!text) return [];
  const index = parseVersioned(GAME_INDEX, text, [1, INDEX_VERSION]) as { version: number; games: GameListItem[] };
  if (index.version === INDEX_VERSION) return index.games;
  const games = await Promise.all(index.games.map(async (g) => toListItem(await loadGame(g.id))));
  await writeIndex(games);
  return games;
}

export async function loadGame(id: string): Promise<SavedGame> {
  const path = `games/${id}.json`;
  const text = await bridge().dataRead(path);
  if (!text) throw new Error("この対局の記録が見つかりません。");
  const value = parseVersioned(path, text, [1, 2]);
  if (value.version === 2) return value as SavedGame;
  const game = migrateGame(value);
  await bridge().dataWrite(path, JSON.stringify(game));
  return game;
}

function writeIndex(games: GameListItem[]): Promise<void> {
  games.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  return bridge().dataWrite(GAME_INDEX, JSON.stringify({ version: INDEX_VERSION, games }));
}

export function toListItem(game: SavedGame): GameListItem {
  const { id, startedAt, userSide, level, mode, result, endReason, strategy, stats, features } = game;
  return {
    id,
    startedAt,
    userSide,
    level,
    mode,
    result,
    endReason,
    strategy,
    stats,
    features,
    plyCount: game.plies.length,
  };
}

/** 対局の記録（と KIF）を書き、一覧を更新する。同じ id なら上書き。KIF を渡さなければ前の KIF を残す。 */
export async function saveGame(game: SavedGame, kif?: string): Promise<void> {
  await bridge().dataWrite(`games/${game.id}.json`, JSON.stringify(game));
  if (kif !== undefined) await bridge().dataWrite(`games/${game.id}.kif`, kif);
  const games = (await listGames()).filter((g) => g.id !== game.id);
  games.push(toListItem(game));
  await writeIndex(games);
}

/** ファイル名に使える、時刻順に並ぶ id */
export function newGameId(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}
