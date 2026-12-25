import { Color } from "tsshogi";
import { gameFeatures } from "../shogi/features";
import { positionsOf, recordFromUsi } from "../shogi/notation";
import { computeStats, patternsFor } from "./analysis";
import type { PlayerProfile, PlyAnalysis, SavedGame } from "./types";

/**
 * 版 1 の記録を版 2 に上げる。版 2 で足した間違いの型と棋風の数字は、
 * 棋譜と保存済みの読み筋だけから計算し直せるので、推測で埋めずに計算する。
 */
export function migrateGame(raw: unknown): SavedGame {
  const v1 = raw as Omit<SavedGame, "version" | "features" | "plies"> & {
    version: 1;
    plies: Omit<PlyAnalysis, "patterns">[];
  };
  const positions = positionsOf(recordFromUsi(`position ${v1.usi}`));
  const userColor = v1.userSide === "black" ? Color.BLACK : Color.WHITE;
  const plies: PlyAnalysis[] = v1.plies.map((p, i) => ({
    ...p,
    patterns: patternsFor(v1.plies, i, positions, userColor),
  }));
  const moves = v1.usi.split(" ").slice(2);
  return {
    ...v1,
    version: 2,
    plies,
    stats: computeStats(plies, v1.userSide, v1.stats.hintsUsed, v1.stats.takebacks),
    features: gameFeatures(positions, moves, userColor),
  };
}

/** 版 1 のメモの課題には型と状況が無い。型は分からないので「型なし」「続いている」として残す */
export function migrateProfile(raw: unknown): PlayerProfile {
  const v1 = raw as Omit<PlayerProfile, "version" | "weaknesses"> & {
    version: 1;
    weaknesses: { title: string; detail: string }[];
  };
  return {
    ...v1,
    version: 2,
    weaknesses: v1.weaknesses.map((w) => ({ ...w, pattern: null, status: "persisting", evidence: "" })),
  };
}
