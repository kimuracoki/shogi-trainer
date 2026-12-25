import type { UsiScore } from "../usi/protocol";

/** 詰みを評価値の端に置くための大きさ。詰みまでの手数が短いほど大きくする。 */
const MATE_CP = 30_000;

/** 手番側から見た評価値（センチポーン）。詰みは ±MATE_CP 付近に置く。 */
export function scoreToCp(score: UsiScore): number {
  if (score.kind === "cp") return score.value;
  const sign = score.plies > 0 ? 1 : -1;
  return sign * (MATE_CP - Math.min(Math.abs(score.plies), 1000));
}

/**
 * 評価値を勝率（0〜1）に直す。係数 600 は将棋ソフトで広く使われている換算（Ponanza 由来）。
 * 指し手の良し悪しを評価値の差ではなく勝率の差で測るのは、大差の局面での数百点の上下を悪手と呼ばないため。
 */
export function winRate(cp: number): number {
  return 1 / (1 + Math.exp(-cp / 600));
}

export type MoveGrade = "best" | "good" | "inaccuracy" | "dubious" | "mistake";

export const gradeLabel: Record<MoveGrade, string> = {
  best: "最善手",
  good: "次善手",
  inaccuracy: "緩手",
  dubious: "疑問手",
  mistake: "悪手",
};

/**
 * 勝率の下がり幅（ポイント）が、この値より小さければその判定。10 以上は悪手。
 * 互角の局面で、およそ 25 点未満の損を最善手、70 点で次善手の上限、150 点で疑問手、250 点以上で悪手になる。
 */
export const GRADE_UPPER_BOUNDS = { best: 1, good: 3, inaccuracy: 6, dubious: 10 } as const;

export type MoveVerdict = {
  grade: MoveGrade;
  /** 指した側から見た勝率の下がり幅（0〜100 のポイント） */
  lossPoints: number;
  /** 指した側から見た、指す前の最善の評価値と、指した後の評価値 */
  bestCp: number;
  playedCp: number;
};

/**
 * @param bestCp 指す前の局面で、指す側から見た最善の評価値
 * @param playedCp 指した後の局面を、指した側から見た評価値
 * @param isEngineBest 指した手がエンジンの最善手と同じか
 */
export function judgeMove(bestCp: number, playedCp: number, isEngineBest: boolean): MoveVerdict {
  const lossPoints = Math.max(0, (winRate(bestCp) - winRate(playedCp)) * 100);
  let grade: MoveGrade;
  if (isEngineBest || lossPoints < GRADE_UPPER_BOUNDS.best) grade = "best";
  else if (lossPoints < GRADE_UPPER_BOUNDS.good) grade = "good";
  else if (lossPoints < GRADE_UPPER_BOUNDS.inaccuracy) grade = "inaccuracy";
  else if (lossPoints < GRADE_UPPER_BOUNDS.dubious) grade = "dubious";
  else grade = "mistake";
  return { grade, lossPoints, bestCp, playedCp };
}

/** 画面に出す評価値の文字。詰みは「詰み」と手数で言う。 */
export function formatScore(score: UsiScore): string {
  if (score.kind === "mate") {
    const n = Math.abs(score.plies);
    const plies = n < 1 ? "" : `${Math.round(n)}手`;
    return score.plies > 0 ? `${plies}詰みあり` : `${plies}詰まされる`;
  }
  return score.value > 0 ? `+${score.value}` : String(score.value);
}

export function flip(score: UsiScore): UsiScore {
  return score.kind === "cp" ? { kind: "cp", value: -score.value } : { kind: "mate", plies: -score.plies };
}
