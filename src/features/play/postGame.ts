import { Color, exportKIF, type Move, RecordMetadataKey, type Record as ShogiRecord } from "tsshogi";
import { askCoach } from "../../lib/coach/claude";
import { summaryPrompt, summarySchema, summarySystem } from "../../lib/coach/prompts";
import { listGames, newGameId, saveGame, saveProfile } from "../../lib/data/repository";
import { openingRecords } from "../../lib/data/stats";
import type {
  CoachMode,
  EndReason,
  GameListItem,
  GameResult,
  GameStats,
  GameSummary,
  PlayerProfile,
  PlyAnalysis,
  SavedGame,
  Side,
} from "../../lib/data/types";
import { flip, judgeMove, type MoveGrade, scoreToCp } from "../../lib/shogi/evaluation";
import { moveToJapanese, positionsOf } from "../../lib/shogi/notation";
import { detectStrategy } from "../../lib/shogi/strategy";
import type { UsiScore } from "../../lib/usi/protocol";
import { useSettings } from "../settings/settingsStore";
import { ensureEngines } from "./engines";
import type { FeedItem, PostGameState } from "./playStore";

/** 対局後の全手の検討で 1 局面に読む量。対局中の判定より軽くし、1 局を数十秒で終える */
const REVIEW_NODES = 1_000_000;

/** 序盤・中盤・終盤の境目（手数）。駒の損得で分ける方法もあるが、まずは手数で揃える */
export const PHASE_BOUNDS = { openingEnd: 40, middleEnd: 90 } as const;

export function phaseOf(ply: number): "opening" | "middle" | "endgame" {
  if (ply <= PHASE_BOUNDS.openingEnd) return "opening";
  if (ply <= PHASE_BOUNDS.middleEnd) return "middle";
  return "endgame";
}

export function computeStats(plies: PlyAnalysis[], userSide: Side, hintsUsed: number, takebacks: number): GameStats {
  const own = plies.filter((p) => p.side === userSide);
  const gradeCounts: Record<MoveGrade, number> = { best: 0, good: 0, inaccuracy: 0, dubious: 0, mistake: 0 };
  const sums = { opening: [0, 0], middle: [0, 0], endgame: [0, 0] } as Record<string, [number, number]>;
  for (const p of own) {
    gradeCounts[p.grade]++;
    const bucket = sums[phaseOf(p.ply)];
    if (bucket) {
      bucket[0] += p.lossPoints;
      bucket[1] += 1;
    }
  }
  const avg = (k: string) => {
    const [total, count] = sums[k] ?? [0, 0];
    return count ? total / count : 0;
  };
  return {
    hintsUsed,
    takebacks,
    averageLoss: { opening: avg("opening"), middle: avg("middle"), endgame: avg("endgame") },
    gradeCounts,
  };
}

export function openingStatsText(games: Pick<GameListItem, "strategy" | "result">[]): string {
  return openingRecords(games)
    .map((r) => `${r.name}: ${r.win}勝${r.lose}敗${r.draw ? `${r.draw}分` : ""}`)
    .join("\n");
}

type PostGameInput = {
  record: ShogiRecord;
  startedAt: string;
  userSide: Side;
  level: number;
  mode: CoachMode;
  result: GameResult;
  reason: EndReason;
  feed: FeedItem[];
  hintsUsed: number;
  takebacks: number;
  profile: PlayerProfile | null;
  onProgress(state: PostGameState): void;
  onProfile(profile: PlayerProfile): void;
};

export async function runPostGame(input: PostGameInput): Promise<void> {
  const id = newGameId(new Date(input.startedAt));
  try {
    const game = await analyzeGame(input, id);
    const kif = exportKifWithNames(input.record, input.userSide);
    await saveGame(game, kif);

    const { claudePath } = useSettings.getState().settings;
    if (!claudePath) {
      input.onProgress({ state: "done", gameId: id });
      return;
    }
    input.onProgress({ state: "summarizing" });
    const profile = await writeSummary(game, input.profile, claudePath);
    input.onProfile(profile);
    input.onProgress({ state: "done", gameId: id });
  } catch (error) {
    input.onProgress({
      state: "error",
      message: error instanceof Error ? error.message : String(error),
      gameId: id,
    });
  }
}

/** 講評を書いて対局の記録に足し、棋風メモを更新する。記録の画面から作り直すときも使う。 */
export async function writeSummary(
  game: SavedGame,
  profile: PlayerProfile | null,
  claudePath: string,
): Promise<PlayerProfile> {
  const previous = (await listGames()).filter((g) => g.id !== game.id);
  const result = await summarize(game, previous, profile, claudePath);
  await saveGame({ ...game, summary: result.summary });
  await saveProfile(result.profile);
  return result.profile;
}

function exportKifWithNames(record: ShogiRecord, userSide: Side): string {
  record.metadata.setStandardMetadata(RecordMetadataKey.BLACK_NAME, userSide === "black" ? "あなた" : "AI");
  record.metadata.setStandardMetadata(RecordMetadataKey.WHITE_NAME, userSide === "white" ? "あなた" : "AI");
  return exportKIF(record);
}

async function analyzeGame(input: PostGameInput, id: string): Promise<SavedGame> {
  const { record } = input;
  const moves = record.moves
    .slice(1)
    .map((n) => n.move)
    .filter((m): m is Move => !("type" in m));
  const usiMoves = moves.map((m) => m.usi);
  const positions = positionsOf(record).slice(0, moves.length + 1);
  const { analyst } = await ensureEngines(useSettings.getState().settings);

  // 局面 i を手番側から見た評価と最善手
  const evals: { score: UsiScore; bestMove: string; pv: string[] }[] = [];
  for (let i = 0; i <= moves.length; i++) {
    input.onProgress({ state: "analyzing", done: i, total: moves.length + 1 });
    const position = i === 0 ? "startpos" : `startpos moves ${usiMoves.slice(0, i).join(" ")}`;
    const result = await analyst.search({ position, limit: { nodes: REVIEW_NODES }, multiPV: 1 });
    const line = result.lines[0];
    evals.push(
      line
        ? { score: line.score, bestMove: line.pv[0] ?? "", pv: line.pv }
        : // 合法手が無い（詰んでいる）局面
          { score: { kind: "mate", plies: -0.5 }, bestMove: "", pv: [] },
    );
  }

  const feedByPly = new Map(input.feed.map((f) => [f.ply, f]));
  const plies: PlyAnalysis[] = moves.map((move, index) => {
    const ply = index + 1;
    const before = evals[index];
    const after = evals[index + 1];
    const position = positions[index];
    const fromPlay = feedByPly.get(ply);
    const side: Side = move.color === Color.BLACK ? "black" : "white";
    const notation = fromPlay?.notation ?? (position ? moveToJapanese(position, move.usi) : move.usi);
    // 対局中に判定した生徒の手は、その判定を残す（対局中に見た判定と振り返りで食い違わないように）
    if (fromPlay?.grade && fromPlay.bestScore && fromPlay.playedScore && fromPlay.bestMove) {
      return {
        ply,
        side,
        move: move.usi,
        notation,
        bestScore: fromPlay.bestScore,
        bestMove: fromPlay.bestMove,
        bestPv: fromPlay.bestPv ?? [],
        playedScore: fromPlay.playedScore,
        grade: fromPlay.grade,
        lossPoints: fromPlay.lossPoints ?? 0,
        comment: fromPlay.comment || undefined,
      };
    }
    const bestScore = before?.score ?? { kind: "cp", value: 0 };
    const playedScore = after ? flip(after.score) : bestScore;
    const verdict = judgeMove(scoreToCp(bestScore), scoreToCp(playedScore), before?.bestMove === move.usi);
    return {
      ply,
      side,
      move: move.usi,
      notation,
      bestScore,
      bestMove: before?.bestMove ?? "",
      bestPv: before?.pv ?? [],
      playedScore,
      grade: verdict.grade,
      lossPoints: verdict.lossPoints,
      comment: fromPlay?.comment || undefined,
    };
  });

  const userColor = input.userSide === "black" ? Color.BLACK : Color.WHITE;
  const opponentColor = input.userSide === "black" ? Color.WHITE : Color.BLACK;
  const own = detectStrategy(positions, userColor);
  const opponent = detectStrategy(positions, opponentColor);

  return {
    version: 1,
    id,
    startedAt: input.startedAt,
    endedAt: new Date().toISOString(),
    userSide: input.userSide,
    level: input.level,
    mode: input.mode,
    result: input.result,
    endReason: input.reason,
    usi: usiMoves.length ? `startpos moves ${usiMoves.join(" ")}` : "startpos",
    plies,
    stats: computeStats(plies, input.userSide, input.hintsUsed, input.takebacks),
    strategy: { own: own.opening, opponent: opponent.opening, ownCastle: own.castle, opponentCastle: opponent.castle },
  };
}

async function summarize(
  game: SavedGame,
  previous: GameListItem[],
  profile: PlayerProfile | null,
  claudePath: string,
): Promise<{ summary: GameSummary; profile: PlayerProfile }> {
  const mistakes = game.plies
    .filter((p) => p.side === game.userSide && (p.grade === "mistake" || p.grade === "dubious"))
    .sort((a, b) => b.lossPoints - a.lossPoints)
    .slice(0, 5)
    .map((p) => `${p.ply}手目 ${p.notation}（勝率 -${p.lossPoints.toFixed(1)}、最善は ${p.bestMove}）`)
    .join("\n");
  const resultName = { win: "勝ち", lose: "負け", draw: "引分" };
  const recent = previous.slice(0, 10).map((g) => ({
    date: g.startedAt.slice(0, 10),
    result: resultName[g.result],
    opening: g.strategy.own,
    castle: g.strategy.ownCastle,
    mistakes: g.stats.gradeCounts.mistake,
  }));
  const reply = await askCoach({
    claudePath,
    speed: "balanced",
    thorough: true,
    system: summarySystem,
    prompt: summaryPrompt({
      game,
      mistakesText: mistakes,
      recent,
      openingStats: openingStatsText([...previous, game]),
      profile,
    }),
    jsonSchema: summarySchema,
  });
  const out = reply.structured as
    | {
        review: string;
        goodPoints: string[];
        improvements: string[];
        profile: Omit<PlayerProfile, "version" | "updatedAt" | "gamesConsidered">;
      }
    | undefined;
  if (!out?.review || !out.profile) throw new Error("講評を受け取れませんでした。記録の画面からもう一度作れます。");
  return {
    summary: { review: out.review, goodPoints: out.goodPoints, improvements: out.improvements },
    profile: {
      version: 1,
      updatedAt: new Date().toISOString(),
      gamesConsidered: previous.length + 1,
      ...out.profile,
    },
  };
}
