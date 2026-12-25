import { describe, expect, it } from "vitest";
import { openingPerformance, patternTrends } from "./trends";
import type { GameListItem } from "./types";

function game(id: number, own: string, result: "win" | "lose", missedThreat: number): GameListItem {
  return {
    id: String(id),
    startedAt: `2026-12-${String(id).padStart(2, "0")}`,
    userSide: "black",
    level: 4,
    mode: "guided",
    result,
    endReason: "resign",
    strategy: { own, opponent: "居飛車", ownCastle: null, opponentCastle: null },
    stats: {
      hintsUsed: 0,
      takebacks: 0,
      averageLoss: { opening: 1, middle: 2, endgame: 3 },
      gradeCounts: { best: 0, good: 0, inaccuracy: 0, dubious: 0, mistake: 0 },
      patternCounts: { missedThreat },
    },
    features: {
      castleReadyPly: 20,
      firstBigCapturePly: null,
      middleKingGuards: null,
      materialAt40: null,
      materialAt90: null,
      worstMaterial: 0,
      activity: { right: 0, center: 0, left: 0 },
    },
    plyCount: 100,
  };
}

describe("patternTrends", () => {
  it("最近 5 局とその前の 5 局の 1 局あたりの回数を比べる（新しい順の一覧）", () => {
    const games = [
      ...Array.from({ length: 5 }, (_, i) => game(10 - i, "四間飛車", "win", 0)),
      ...Array.from({ length: 5 }, (_, i) => game(5 - i, "四間飛車", "lose", 2)),
    ];
    const [trend] = patternTrends(games);
    expect(trend).toMatchObject({ pattern: "missedThreat", recent: 0, previous: 2, total: 10 });
  });

  it("一度も出ていない型は出さない", () => {
    expect(patternTrends([game(1, "居飛車", "win", 0)])).toEqual([]);
  });
});

describe("openingPerformance", () => {
  it("戦型ごとに勝ち負けと囲いの手数をまとめる", () => {
    const result = openingPerformance([
      game(1, "四間飛車", "win", 0),
      game(2, "四間飛車", "lose", 0),
      game(3, "居飛車", "win", 0),
    ]);
    expect(result[0]).toMatchObject({ name: "四間飛車", games: 2, win: 1, lose: 1, castleReadyPly: 20 });
  });
});
