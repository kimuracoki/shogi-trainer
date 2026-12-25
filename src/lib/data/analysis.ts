import type { Color, ImmutablePosition } from "tsshogi";
import type { MoveGrade } from "../shogi/evaluation";
import { detectPatterns, type MistakePattern } from "../shogi/features";
import type { GameStats, PlyAnalysis, Side } from "./types";

/** 序盤・中盤・終盤の境目（手数） */
export const PHASE_BOUNDS = { openingEnd: 40, middleEnd: 90 } as const;

export function phaseOf(ply: number): "opening" | "middle" | "endgame" {
  if (ply <= PHASE_BOUNDS.openingEnd) return "opening";
  if (ply <= PHASE_BOUNDS.middleEnd) return "middle";
  return "endgame";
}

/** 間違いの型を調べ、課題として数える判定。緩手までは型を付けない（小さな損まで課題にすると数が膨らむ） */
export function isCountedMistake(grade: MoveGrade): boolean {
  return grade === "dubious" || grade === "mistake";
}

export function computeStats(plies: PlyAnalysis[], userSide: Side, hintsUsed: number, takebacks: number): GameStats {
  const own = plies.filter((p) => p.side === userSide);
  const gradeCounts: Record<MoveGrade, number> = { best: 0, good: 0, inaccuracy: 0, dubious: 0, mistake: 0 };
  const patternCounts: Partial<Record<MistakePattern, number>> = {};
  const sums = { opening: { total: 0, count: 0 }, middle: { total: 0, count: 0 }, endgame: { total: 0, count: 0 } };
  for (const p of own) {
    gradeCounts[p.grade]++;
    const bucket = sums[phaseOf(p.ply)];
    bucket.total += p.lossPoints;
    bucket.count += 1;
    for (const pattern of p.patterns) patternCounts[pattern] = (patternCounts[pattern] ?? 0) + 1;
  }
  const avg = (b: { total: number; count: number }) => (b.count ? b.total / b.count : 0);
  return {
    hintsUsed,
    takebacks,
    averageLoss: { opening: avg(sums.opening), middle: avg(sums.middle), endgame: avg(sums.endgame) },
    gradeCounts,
    patternCounts,
  };
}

/**
 * 生徒の疑問手・悪手に、間違いの型を付ける。指した後の相手の最善の読み筋には、
 * 次の手（相手の手）の検討で出た最善の読み筋を使う。
 * @param positions 開始局面から 1 手ずつ進めた局面（positions[i] で plies[i] を指す）
 */
export function patternsFor(
  plies: Omit<PlyAnalysis, "patterns">[],
  index: number,
  positions: ImmutablePosition[],
  userColor: Color,
): MistakePattern[] {
  const ply = plies[index];
  const before = positions[index];
  if (!ply || !before || before.color !== userColor || !isCountedMistake(ply.grade)) return [];
  return detectPatterns({
    before,
    played: ply.move,
    bestPv: ply.bestPv,
    bestScore: ply.bestScore,
    replyPv: plies[index + 1]?.bestPv ?? [],
    playedScore: ply.playedScore,
    ply: ply.ply,
  });
}
