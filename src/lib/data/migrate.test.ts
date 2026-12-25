import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { migrateGame, migrateProfile } from "./migrate";

const v1 = {
  version: 1,
  id: "20261225-000000",
  startedAt: "2026-12-25T00:00:00.000Z",
  endedAt: "2026-12-25T00:10:00.000Z",
  userSide: "black",
  level: 4,
  mode: "guided",
  result: "lose",
  endReason: "resign",
  usi: "startpos moves 7g7f 3c3d 1g1f 2b8h+",
  plies: [
    {
      ply: 1,
      side: "black",
      move: "7g7f",
      notation: "☗７六歩",
      bestScore: { kind: "cp", value: 50 },
      bestMove: "7g7f",
      bestPv: ["7g7f"],
      playedScore: { kind: "cp", value: 50 },
      grade: "best",
      lossPoints: 0,
    },
    {
      ply: 2,
      side: "white",
      move: "3c3d",
      notation: "☖３四歩",
      bestScore: { kind: "cp", value: -50 },
      bestMove: "3c3d",
      bestPv: ["3c3d"],
      playedScore: { kind: "cp", value: -50 },
      grade: "best",
      lossPoints: 0,
    },
    {
      ply: 3,
      side: "black",
      move: "1g1f",
      notation: "☗１六歩",
      bestScore: { kind: "cp", value: 50 },
      bestMove: "8h2b+",
      bestPv: ["8h2b+"],
      playedScore: { kind: "cp", value: -900 },
      grade: "mistake",
      lossPoints: 40,
    },
    {
      ply: 4,
      side: "white",
      move: "2b8h+",
      notation: "☖８八角成",
      bestScore: { kind: "cp", value: 900 },
      bestMove: "2b8h+",
      bestPv: ["2b8h+", "7i8h"],
      playedScore: { kind: "cp", value: 900 },
      grade: "best",
      lossPoints: 0,
    },
  ],
  stats: {
    hintsUsed: 1,
    takebacks: 2,
    averageLoss: { opening: 20, middle: 0, endgame: 0 },
    gradeCounts: { best: 1, good: 0, inaccuracy: 0, dubious: 0, mistake: 1 },
  },
  strategy: { own: "居飛車", opponent: "居飛車", ownCastle: null, opponentCastle: null },
};

describe("migrateGame", () => {
  it("版 1 の記録に、間違いの型と棋風の数字を計算して足す", () => {
    const game = migrateGame(v1);
    expect(game.version).toBe(2);
    expect(game.plies[2]?.patterns).toContain("missedThreat");
    expect(game.plies[0]?.patterns).toEqual([]);
    expect(game.stats.patternCounts.missedThreat).toBe(1);
    expect(game.stats).toMatchObject({ hintsUsed: 1, takebacks: 2 });
    expect(game.features.firstBigCapturePly).toBe(4);
  });

  // 手元に本物の記録があるときだけ（SHOGI_V1_GAME に版 1 の記録の場所を渡す）
  it.runIf(!!process.env.SHOGI_V1_GAME && existsSync(process.env.SHOGI_V1_GAME ?? ""))(
    "本物の版 1 の記録を移せる",
    () => {
      const game = migrateGame(JSON.parse(readFileSync(process.env.SHOGI_V1_GAME ?? "", "utf8")));
      process.stdout.write(`${JSON.stringify({ patternCounts: game.stats.patternCounts, features: game.features })}\n`);
      expect(game.plies.every((p) => Array.isArray(p.patterns))).toBe(true);
    },
  );
});

describe("migrateProfile", () => {
  it("版 1 の課題を、型なし・続いているとして残す", () => {
    const p = migrateProfile({
      version: 1,
      updatedAt: "",
      gamesConsidered: 1,
      style: "",
      strengths: [],
      weaknesses: [{ title: "a", detail: "b" }],
      focus: "",
      openingSuggestions: [],
    });
    expect(p.weaknesses[0]).toMatchObject({ title: "a", pattern: null, status: "persisting" });
  });
});
