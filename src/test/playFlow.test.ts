import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { describe, expect, it } from "vitest";
import { shutdownEngines } from "../features/play/engines";
import { currentRecord, usePlay } from "../features/play/playStore";
import { useSettings } from "../features/settings/settingsStore";
import { type Bridge, setBridgeForTest } from "../lib/bridge";
import { defaultSettings, listGames, loadGame, loadProfile } from "../lib/data/repository";
import { legalMoves } from "../lib/shogi/movegen";
import { createNodeBridge } from "./nodeBridge";

/**
 * 画面と同じ対局の処理（playStore → 終局後の検討と講評）を、本物のエンジンと Claude Code で通す。
 * 手元で `pnpm test:integration` で回す（CI では回さない。Claude の利用枠を使う）。
 */
const ENGINE = new URL("../../engine/Suisho5_YaneuraOu-macos11-clang++-tournament-applem1", import.meta.url).pathname;
const CLAUDE = `${homedir()}/.local/bin/claude`;

async function until(check: () => boolean, timeoutMs: number, what: string): Promise<void> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error(`待ちきれませんでした: ${what}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

describe.runIf(process.env.INTEGRATION === "1")("対局の流れ（エンジンと Claude Code）", () => {
  it("Claude を呼ぶのは疑問手・悪手と頼まれた手と講評だけで、講評でメモができる", async () => {
    expect(existsSync(ENGINE), "scripts/setup-engine.sh でエンジンを取得してください").toBe(true);
    const node = createNodeBridge();
    const coachCalls: string[] = [];
    const counting: Bridge = {
      ...node,
      coachRun(request) {
        coachCalls.push(
          request.jsonSchema
            ? "summary"
            : (request.prompt.split("\n").find((l) => l.startsWith("生徒が") || l.startsWith("相手")) ?? "?"),
        );
        return node.coachRun(request);
      },
    };
    setBridgeForTest(counting);
    useSettings.setState({
      settings: { ...defaultSettings, enginePath: ENGINE, claudePath: CLAUDE, coachSpeed: "fast", engineThreads: 2 },
      loaded: true,
    });

    const play = usePlay.getState;
    await play().startGame({ userSide: "black", level: 1, mode: "guided" });
    // わざと乱暴に指す（最初の手は最善、あとは合法手から無作為）
    for (let i = 0; i < 6; i++) {
      await until(() => play().turn === "user" && play().analysis !== null, 60_000, "生徒の手番の読み");
      const moves = legalMoves(currentRecord().position);
      const best = play().analysis?.lines[0]?.pv[0];
      const pick = i === 0 ? moves.find((m) => m.usi === best) : moves[Math.floor(Math.random() * moves.length)];
      if (!pick) throw new Error("指す手がありません");
      await play().playUserMove(pick);
      if (play().phase === "finished") break;
    }
    await until(
      () =>
        play()
          .feed.filter((f) => f.byUser)
          .every((f) => f.grade),
      60_000,
      "判定",
    );
    await until(() => play().feed.every((f) => f.commentState !== "loading"), 90_000, "解説");

    const own = play().feed.filter((f) => f.byUser);
    const mistakes = own.filter((f) => f.grade === "dubious" || f.grade === "mistake");
    for (const f of own) {
      process.stdout.write(
        `${f.ply} ${f.notation} ${f.grade} 型:${(f.patterns ?? []).join(",") || "-"} 解説:${f.comment || f.commentError || "-"}\n`,
      );
    }
    expect(coachCalls).toHaveLength(mistakes.length);
    for (const f of own) {
      expect(f.commentState === "done", `${f.ply}手目 ${f.grade}`).toBe(mistakes.includes(f));
    }

    // 頼んだ手だけ解説される
    const opponentMove = play().feed.find((f) => !f.byUser && f.canExplain);
    expect(opponentMove).toBeTruthy();
    if (opponentMove) {
      play().explain(opponentMove.ply);
      await until(
        () => play().feed.find((f) => f.ply === opponentMove.ply)?.commentState !== "loading",
        90_000,
        "頼んだ解説",
      );
      expect(play().feed.find((f) => f.ply === opponentMove.ply)?.commentState).toBe("done");
    }

    play().resign();
    await until(() => ["done", "error"].includes(play().postGame.state), 600_000, "終局後の検討と講評");
    expect(play().postGame).toMatchObject({ state: "done" });
    const [item] = await listGames();
    expect(item).toBeTruthy();
    if (!item) return;
    const game = await loadGame(item.id);
    expect(game.version).toBe(2);
    expect(game.summary?.review.length).toBeGreaterThan(20);
    const profile = await loadProfile();
    expect(profile?.version).toBe(2);
    process.stdout.write(`講評: ${game.summary?.review}\nメモ: ${JSON.stringify(profile, null, 1)}\n`);
    expect(coachCalls.filter((c) => c === "summary")).toHaveLength(1);
    await shutdownEngines();
  }, 900_000);
});
