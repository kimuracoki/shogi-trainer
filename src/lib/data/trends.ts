import { type GameFeatures, type MistakePattern, patternLabel } from "../shogi/features";
import type { GameListItem } from "./types";

/** 課題の増減を見るときの、1 つの区切りの局数（最近 N 局と、その前の N 局を比べる） */
export const TREND_WINDOW = 5;

export type PatternTrend = {
  pattern: MistakePattern;
  label: string;
  /** 1 局あたりの回数 */
  recent: number;
  previous: number | null;
  total: number;
};

/** 間違いの型ごとに、最近 N 局とその前の N 局の 1 局あたりの回数を比べる。games は新しい順 */
export function patternTrends(games: GameListItem[], window = TREND_WINDOW): PatternTrend[] {
  const recent = games.slice(0, window);
  const previous = games.slice(window, window * 2);
  const rate = (list: GameListItem[], p: MistakePattern) =>
    list.length ? list.reduce((a, g) => a + (g.stats.patternCounts[p] ?? 0), 0) / list.length : 0;
  return (Object.keys(patternLabel) as MistakePattern[])
    .map((pattern) => ({
      pattern,
      label: patternLabel[pattern],
      recent: rate(recent, pattern),
      previous: previous.length ? rate(previous, pattern) : null,
      total: games.reduce((a, g) => a + (g.stats.patternCounts[pattern] ?? 0), 0),
    }))
    .filter((t) => t.total > 0)
    .sort((a, b) => b.recent - a.recent);
}

export type OpeningPerformance = {
  name: string;
  games: number;
  win: number;
  lose: number;
  draw: number;
  /** 1 手あたりの勝率損失の平均（ポイント） */
  loss: { opening: number; middle: number; endgame: number };
  /** 囲いが完成した手数の平均（組めた局だけ） */
  castleReadyPly: number | null;
};

/** 自分の戦型ごとの成績と、局面ごとの損失。対局数の多い順 */
export function openingPerformance(games: GameListItem[]): OpeningPerformance[] {
  const groups = new Map<string, GameListItem[]>();
  for (const g of games) groups.set(g.strategy.own, [...(groups.get(g.strategy.own) ?? []), g]);
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  return [...groups.entries()]
    .map(([name, list]) => {
      const castled = list.map((g) => g.features.castleReadyPly).filter((x): x is number => x !== null);
      return {
        name,
        games: list.length,
        win: list.filter((g) => g.result === "win").length,
        lose: list.filter((g) => g.result === "lose").length,
        draw: list.filter((g) => g.result === "draw").length,
        loss: {
          opening: avg(list.map((g) => g.stats.averageLoss.opening)),
          middle: avg(list.map((g) => g.stats.averageLoss.middle)),
          endgame: avg(list.map((g) => g.stats.averageLoss.endgame)),
        },
        castleReadyPly: castled.length ? avg(castled) : null,
      };
    })
    .sort((a, b) => b.games - a.games);
}

function activityText(a: GameFeatures["activity"]): string {
  const total = a.right + a.center + a.left;
  if (!total) return "駒を取る・成る・打つ手がほとんど無い";
  const pct = (n: number) => Math.round((n / total) * 100);
  return `駒を取る・成る・打つ場所 右${pct(a.right)}%・中央${pct(a.center)}%・左${pct(a.left)}%（自分から見て）`;
}

/** 1 局分の棋風の数字の文 */
export function featuresText(f: GameFeatures): string {
  const material = (v: number | null) => (v === null ? "—" : v > 0 ? `+${v}` : String(v));
  return (
    `棋風の数字: 囲いの完成 ${f.castleReadyPly === null ? "組まず" : `${f.castleReadyPly}手目`}、` +
    `最初に銀以上の駒がぶつかった手 ${f.firstBigCapturePly === null ? "なし" : `${f.firstBigCapturePly}手目`}、` +
    `中盤の玉のそばの金銀 ${f.middleKingGuards === null ? "—" : `${f.middleKingGuards.toFixed(1)}枚`}、` +
    `駒の損得（歩=1） 40手目 ${material(f.materialAt40)}・90手目 ${material(f.materialAt90)}・最大の駒損 ${f.worstMaterial}、` +
    activityText(f.activity)
  );
}

function averageFeatures(games: GameListItem[]): string {
  const avg = (xs: (number | null)[]) => {
    const v = xs.filter((x): x is number => x !== null);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };
  const fs = games.map((g) => g.features);
  const castle = avg(fs.map((f) => f.castleReadyPly));
  const capture = avg(fs.map((f) => f.firstBigCapturePly));
  const guards = avg(fs.map((f) => f.middleKingGuards));
  const activity = fs.reduce(
    (a, f) => ({
      right: a.right + f.activity.right,
      center: a.center + f.activity.center,
      left: a.left + f.activity.left,
    }),
    { right: 0, center: 0, left: 0 },
  );
  return `・囲いの完成 平均${castle === null ? "—" : `${Math.round(castle)}手目`}（組まなかった局 ${fs.filter((f) => f.castleReadyPly === null).length}）
・最初に銀以上の駒がぶつかった手 平均${capture === null ? "—" : `${Math.round(capture)}手目`}
・中盤の玉のそばの金銀 平均${guards === null ? "—" : `${guards.toFixed(1)}枚`}
・${activityText(activity)}`;
}

/** Claude に渡す、何局分もの集計の文。数えたものだけを並べる */
export function trendsText(games: GameListItem[]): string {
  const trends = patternTrends(games)
    .map(
      (t) =>
        `・${t.label}（${t.pattern}）: 最近${Math.min(games.length, TREND_WINDOW)}局 ${t.recent.toFixed(1)}回/局` +
        (t.previous === null ? "" : `、その前 ${t.previous.toFixed(1)}回/局`) +
        `、通算 ${t.total}回`,
    )
    .join("\n");
  const openings = openingPerformance(games)
    .map(
      (o) =>
        `・${o.name}: ${o.games}局 ${o.win}勝${o.lose}敗${o.draw ? `${o.draw}分` : ""}、` +
        `損失 序盤${o.loss.opening.toFixed(1)}/中盤${o.loss.middle.toFixed(1)}/終盤${o.loss.endgame.toFixed(1)}` +
        (o.castleReadyPly === null
          ? "、囲いを組まないことが多い"
          : `、囲い完成 平均${Math.round(o.castleReadyPly)}手目`),
    )
    .join("\n");
  return `間違いの型（疑問手・悪手になった手）:
${trends || "・まだありません"}

戦型ごとの成績:
${openings || "・まだありません"}

棋風の数字（最近${Math.min(games.length, 10)}局）:
${averageFeatures(games.slice(0, 10))}`;
}
