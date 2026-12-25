import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { beforeAll, describe, expect, it } from "vitest";
import { setBridgeForTest } from "../lib/bridge";
import { askCoach } from "../lib/coach/claude";
import { moveCoachSystem, userMovePrompt } from "../lib/coach/prompts";
import { flip, judgeMove, scoreToCp } from "../lib/shogi/evaluation";
import { boardDiagramAt, pvToJapanese, recordFromUsi } from "../lib/shogi/notation";
import { chooseMove, levelConfig } from "../lib/shogi/opponent";
import { UsiEngine } from "../lib/usi/engine";
import { createNodeBridge } from "./nodeBridge";

/**
 * 本物のエンジンと Claude Code を使う結合テスト。手元で `pnpm test:integration` で回す（CI では回さない）。
 */
const ENGINE = new URL("../../engine/Suisho5_YaneuraOu-macos11-clang++-tournament-applem1", import.meta.url).pathname;
const CLAUDE = `${homedir()}/.local/bin/claude`;

describe.runIf(process.env.INTEGRATION === "1")("結合（エンジンと Claude Code）", () => {
  let engine: UsiEngine;

  beforeAll(async () => {
    expect(existsSync(ENGINE), "scripts/setup-engine.sh でエンジンを取得してください").toBe(true);
    setBridgeForTest(createNodeBridge());
    engine = new UsiEngine("it-engine", ENGINE);
    await engine.start({ Threads: 2, USI_Hash: 64, USI_OwnBook: "false" });
  }, 30_000);

  it("候補手を 3 つ読み、弱い設定では候補から選ぶ", async () => {
    const result = await engine.search({ position: "startpos", limit: { nodes: 300_000 }, multiPV: 3 });
    expect(result.lines).toHaveLength(3);
    const move = chooseMove(result.lines, levelConfig(1).temperatureCp);
    expect(result.lines.map((l) => l.pv[0])).toContain(move);
  }, 30_000);

  it("指した手を判定し、Claude Code が読み筋をもとに解説する", async () => {
    // 角道を開け合った局面で、急がない端歩を突く
    const position = "startpos moves 7g7f 3c3d";
    const before = await engine.search({ position, limit: { nodes: 1_000_000 }, multiPV: 1 });
    const played = "1g1f";
    const after = await engine.search({
      position: `${position} moves ${played}`,
      limit: { nodes: 1_000_000 },
      multiPV: 1,
    });
    const best = before.lines[0];
    const reply = after.lines[0];
    expect(best && reply).toBeTruthy();
    if (!best || !reply) return;
    const verdict = judgeMove(scoreToCp(best.score), scoreToCp(flip(reply.score)), best.pv[0] === played);

    const record = recordFromUsi(position);
    const text = await askCoach({
      claudePath: CLAUDE,
      speed: "fast",
      system: moveCoachSystem(null),
      prompt: userMovePrompt({
        diagram: boardDiagramAt(position, 2),
        recentMoves: "▲７六歩 △３四歩",
        userSideName: "先手",
        played: "▲１六歩",
        grade: verdict.grade,
        lossPoints: verdict.lossPoints,
        bestMove: pvToJapanese(record.position, best.pv, 1),
        bestPv: pvToJapanese(record.position, best.pv),
        replyPv: "（省略）",
        patterns: [],
        recurringWeakness: null,
      }),
    });
    process.stdout.write(`判定: ${verdict.grade} ${verdict.lossPoints.toFixed(1)} / 解説: ${text.text}\n`);
    expect(text.text.length).toBeGreaterThan(10);
  }, 90_000);
});
