import type { PvLine } from "../usi/protocol";
import { scoreToCp } from "./evaluation";

export type LevelConfig = {
  /** 1 手に読む局面の数 */
  nodes: number;
  /** 候補手の数。1 なら常に最善手を指す */
  multiPV: number;
  /**
   * 候補手を選ぶときのばらつき（評価値の単位）。大きいほど、最善より劣る手を選びやすい。
   * 読む量を減らすだけでは強すぎるので、弱い段階ではわざと次善以下の手も指させる。
   */
  temperatureCp: number;
};

export const LEVELS: Record<number, LevelConfig & { label: string }> = {
  1: { label: "入門", nodes: 300, multiPV: 6, temperatureCp: 400 },
  2: { label: "入門", nodes: 1_000, multiPV: 5, temperatureCp: 280 },
  3: { label: "初級", nodes: 3_000, multiPV: 5, temperatureCp: 200 },
  4: { label: "初級", nodes: 10_000, multiPV: 4, temperatureCp: 140 },
  5: { label: "中級", nodes: 30_000, multiPV: 4, temperatureCp: 90 },
  6: { label: "中級", nodes: 100_000, multiPV: 3, temperatureCp: 55 },
  7: { label: "上級", nodes: 300_000, multiPV: 3, temperatureCp: 30 },
  8: { label: "上級", nodes: 1_000_000, multiPV: 2, temperatureCp: 12 },
  9: { label: "強い", nodes: 3_000_000, multiPV: 1, temperatureCp: 0 },
  10: { label: "最強", nodes: 10_000_000, multiPV: 1, temperatureCp: 0 },
};

export function levelConfig(level: number): LevelConfig & { label: string } {
  const config = LEVELS[Math.min(10, Math.max(1, Math.round(level)))];
  if (!config) throw new Error(`強さ ${level} は使えません`);
  return config;
}

/**
 * 候補手から 1 つを選ぶ。最善との差が小さい手ほど選ばれやすい（ソフトマックス）。
 * 詰みが見えている手は、ばらつきに関わらず必ず指す（勝ちを逃す相手は練習にならないため）。
 */
export function chooseMove(lines: PvLine[], temperatureCp: number, random: () => number = Math.random): string | null {
  const candidates = lines.filter((l) => l.pv[0]);
  const best = candidates[0];
  if (!best?.pv[0]) return null;
  if (temperatureCp <= 0 || candidates.length === 1) return best.pv[0];
  if (best.score.kind === "mate" && best.score.plies > 0) return best.pv[0];

  const bestCp = scoreToCp(best.score);
  const weights = candidates.map((l) => Math.exp((scoreToCp(l.score) - bestCp) / temperatureCp));
  const total = weights.reduce((a, b) => a + b, 0);
  let r = random() * total;
  for (let i = 0; i < candidates.length; i++) {
    r -= weights[i] ?? 0;
    if (r <= 0) return candidates[i]?.pv[0] ?? best.pv[0];
  }
  return best.pv[0];
}
