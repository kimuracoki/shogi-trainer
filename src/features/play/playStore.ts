import { Color, type ImmutablePosition, type Move, Record, SpecialMoveType } from "tsshogi";
import { create } from "zustand";
import { askCoach } from "../../lib/coach/claude";
import { hintPrompt, moveCoachSystem, opponentMovePrompt, userMovePrompt } from "../../lib/coach/prompts";
import { isCountedMistake } from "../../lib/data/analysis";
import type { CoachMode, EndReason, GameResult, PlayerProfile, Side } from "../../lib/data/types";
import { flip, judgeMove, type MoveGrade, scoreToCp, winRate } from "../../lib/shogi/evaluation";
import { detectPatterns, type MistakePattern } from "../../lib/shogi/features";
import { legalMoves } from "../../lib/shogi/movegen";
import { boardDiagramAt, moveToJapanese, pvToJapanese } from "../../lib/shogi/notation";
import { chooseMove, levelConfig } from "../../lib/shogi/opponent";
import { SearchCancelled, type SearchResult } from "../../lib/usi/engine";
import type { UsiScore } from "../../lib/usi/protocol";
import { useSettings } from "../settings/settingsStore";
import { ensureEngines } from "./engines";
import { runPostGame } from "./postGame";

/** 生徒の手番で、ヒントや判定の元になる読みの量 */
const ANALYSIS_NODES = 2_500_000;
/** 相手が一瞬で指すと手が追えないので、最低これだけ待ってから指す */
const MIN_OPPONENT_DELAY_MS = 600;
/** これを超えたら引き分けにする（入玉で終わらない対局を止める） */
const MAX_PLIES = 320;

export type CommentState = "none" | "loading" | "done" | "error";

export type FeedItem = {
  ply: number;
  side: Side;
  byUser: boolean;
  notation: string;
  move: string;
  grade?: MoveGrade;
  lossPoints?: number;
  /** 生徒の手のとき、エンジンの最善手（日本語） */
  bestNotation?: string;
  bestMove?: string;
  bestScore?: UsiScore;
  bestPv?: string[];
  playedScore?: UsiScore;
  /** 生徒の疑問手・悪手の、間違いの型 */
  patterns?: MistakePattern[];
  /** 型が一致した、メモにある課題の見出し */
  recurringWeakness?: string | null;
  /** 「なぜ？」で解説を頼めるか（頼むための読みがそろったら true） */
  canExplain?: boolean;
  comment: string;
  commentState: CommentState;
  commentError?: string;
};

export type HintState = { level: 0 | 1 | 2 | 3; text: string; state: CommentState; error?: string };

export type Phase = "setup" | "starting" | "playing" | "finished";

export type PostGameState =
  | { state: "idle" }
  | { state: "analyzing"; done: number; total: number }
  | { state: "summarizing" }
  | { state: "done"; gameId: string }
  | { state: "error"; message: string; gameId?: string };

type PlayState = {
  phase: Phase;
  error: string | null;
  userSide: Side;
  level: number;
  mode: CoachMode;
  /** 盤面が変わるたびに増える。tsshogi の Record は中身が書き換わるので、描き直しの合図に使う */
  version: number;
  turn: "user" | "opponent";
  /** 生徒の手番の局面の読み（ヒントと判定に使う） */
  analysis: SearchResult | null;
  feed: FeedItem[];
  hint: HintState;
  hintsUsed: number;
  takebacks: number;
  result: { result: GameResult; reason: EndReason } | null;
  postGame: PostGameState;
  startedAt: string;

  startGame(options: { userSide: Side; level: number; mode: CoachMode }): Promise<void>;
  playUserMove(move: Move): Promise<void>;
  requestHint(): void;
  /** その手の解説を頼む（自動では解説しない手のため） */
  explain(ply: number): void;
  takeback(): void;
  resign(): void;
  backToSetup(): void;
  setMode(mode: CoachMode): void;
};

let record = new Record();
/** 進行中の探索や指南を、局面が変わったら捨てるための世代番号 */
let generation = 0;
let profile: PlayerProfile | null = null;
let analysisPromise: Promise<SearchResult | null> | null = null;
const commentControllers = new Set<AbortController>();
/** 手ごとの、解説を頼む指示文の作り方。読みがそろった時点の局面で作り、頼まれたときに呼ぶ */
const explainPrompts = new Map<number, () => string>();

export function currentRecord(): Record {
  return record;
}

export function setCoachProfile(p: PlayerProfile | null): void {
  profile = p;
}

const colorOf = (side: Side) => (side === "black" ? Color.BLACK : Color.WHITE);
const sideOf = (color: Color): Side => (color === Color.BLACK ? "black" : "white");

function positionArg(): string {
  return record.usi.replace(/^position /, "");
}

function recentMoves(count: number): string {
  const moves = record.moves.slice(1, record.current.ply + 1);
  return moves
    .slice(-count)
    .map((n) => n.displayText)
    .join(" ");
}

function situationText(score: UsiScore | undefined): string {
  if (!score) return "不明";
  if (score.kind === "mate") return score.plies > 0 ? "詰みがある" : "詰まされそう";
  const rate = winRate(score.value);
  if (rate > 0.8) return "優勢";
  if (rate > 0.6) return "やや有利";
  if (rate >= 0.4) return "互角";
  if (rate >= 0.2) return "やや不利";
  return "劣勢";
}

export const usePlay = create<PlayState>((set, get) => {
  function touch() {
    set((s) => ({ version: s.version + 1 }));
  }

  function updateFeed(ply: number, patch: Partial<FeedItem>) {
    set((s) => ({ feed: s.feed.map((f) => (f.ply === ply ? { ...f, ...patch } : f)) }));
  }

  function cancelComments() {
    for (const c of commentControllers) c.abort();
    commentControllers.clear();
  }

  function coachEnabled(): boolean {
    const { claudePath } = useSettings.getState().settings;
    return get().mode === "guided" && !!claudePath;
  }

  async function comment(ply: number, prompt: string) {
    const { claudePath, coachSpeed } = useSettings.getState().settings;
    if (!claudePath) return;
    const controller = new AbortController();
    commentControllers.add(controller);
    updateFeed(ply, { commentState: "loading", comment: "" });
    try {
      const reply = await askCoach({
        claudePath,
        speed: coachSpeed,
        system: moveCoachSystem(profile),
        prompt,
        signal: controller.signal,
        onText: (text) => updateFeed(ply, { comment: text }),
      });
      updateFeed(ply, { comment: reply.text.trim(), commentState: "done" });
    } catch (error) {
      if (controller.signal.aborted) return;
      updateFeed(ply, { commentState: "error", commentError: error instanceof Error ? error.message : String(error) });
    } finally {
      commentControllers.delete(controller);
    }
  }

  function finish(result: GameResult, reason: EndReason) {
    generation++;
    cancelComments();
    set({ phase: "finished", result: { result, reason }, analysis: null });
    touch();
    const s = get();
    void runPostGame({
      record,
      startedAt: s.startedAt,
      userSide: s.userSide,
      level: s.level,
      mode: s.mode,
      result,
      reason,
      feed: s.feed,
      hintsUsed: s.hintsUsed,
      takebacks: s.takebacks,
      profile,
      onProgress: (postGame) => set({ postGame }),
      onProfile: (p) => {
        profile = p;
      },
    });
  }

  /** 指した直後に、終局かどうかを調べる。終局なら true。 */
  function checkGameEnd(): boolean {
    const { userSide } = get();
    const toMove = sideOf(record.position.color);
    if (record.repetition) {
      const checker = record.perpetualCheck;
      if (checker) {
        // 連続王手の千日手は、王手をかけ続けた側の負け
        finish(sideOf(checker) === userSide ? "lose" : "win", "perpetualCheck");
      } else {
        finish("draw", "repetition");
      }
      return true;
    }
    if (legalMoves(record.position).length === 0) {
      record.append(SpecialMoveType.MATE);
      finish(toMove === userSide ? "lose" : "win", "mate");
      return true;
    }
    if (record.current.ply >= MAX_PLIES) {
      finish("draw", "enteringKing");
      return true;
    }
    return false;
  }

  async function startUserTurn() {
    const gen = generation;
    set({ turn: "user", analysis: null, hint: { level: 0, text: "", state: "none" } });
    const { analyst } = await ensureEngines(useSettings.getState().settings);
    analysisPromise = analyst
      .search({ position: positionArg(), limit: { nodes: ANALYSIS_NODES }, multiPV: 3 })
      .then((result) => {
        if (gen === generation) set({ analysis: result });
        return result;
      })
      .catch((error: unknown) => {
        if (error instanceof SearchCancelled) return null;
        if (gen === generation) set({ error: error instanceof Error ? error.message : String(error) });
        return null;
      });
    const result = await analysisPromise;
    if (!result || gen !== generation) return;

    // 相手の手は自動では解説しない。生徒の手番の読みがそろったら「なぜ？」で頼めるようにする
    const last = get().feed.at(-1);
    if (last && !last.byUser) {
      const best = result.lines[0];
      const before = record.position.clone();
      const opponentPv = last.bestPv ?? [];
      const diagram = boardDiagramAt(positionArg(), record.current.ply);
      const recent = recentMoves(6);
      const userSideName = get().userSide === "black" ? "先手" : "後手";
      explainPrompts.set(last.ply, () =>
        opponentMovePrompt({
          diagram,
          recentMoves: recent,
          userSideName,
          played: last.notation,
          expectedPv: pvToJapanese(before, opponentPv.slice(1)),
          bestReplyPv: best ? pvToJapanese(before, best.pv) : "",
          situation: situationText(best?.score),
        }),
      );
      updateFeed(last.ply, { canExplain: true });
    }
  }

  async function startOpponentTurn() {
    const gen = generation;
    set({ turn: "opponent" });
    const { opponent } = await ensureEngines(useSettings.getState().settings);
    const config = levelConfig(get().level);
    const startedAt = Date.now();
    let result: SearchResult;
    try {
      result = await opponent.search({
        position: positionArg(),
        limit: { nodes: config.nodes },
        multiPV: config.multiPV,
      });
    } catch (error) {
      if (error instanceof SearchCancelled || gen !== generation) return;
      set({ error: error instanceof Error ? error.message : String(error) });
      return;
    }
    if (gen !== generation) return;
    if ("special" in result.bestMove) {
      finish(
        result.bestMove.special === "resign" ? "win" : "lose",
        result.bestMove.special === "resign" ? "resign" : "enteringKing",
      );
      return;
    }
    const usi = chooseMove(result.lines, config.temperatureCp) ?? result.bestMove.move;
    const wait = MIN_OPPONENT_DELAY_MS - (Date.now() - startedAt);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    if (gen !== generation) return;

    const move = record.position.createMoveByUSI(usi);
    if (!move || !record.position.isValidMove(move)) {
      set({ error: `エンジンが指せない手を返しました: ${usi}` });
      return;
    }
    const chosenLine = result.lines.find((l) => l.pv[0] === usi);
    const notation = moveToJapanese(record.position, usi, lastMove());
    record.append(move);
    const ply = record.current.ply;
    set((s) => ({
      feed: [
        ...s.feed,
        {
          ply,
          side: sideOf(move.color),
          byUser: false,
          notation,
          move: usi,
          bestPv: chosenLine?.pv ?? [usi],
          comment: "",
          commentState: "none",
        },
      ],
    }));
    touch();
    if (checkGameEnd()) return;
    await startUserTurn();
  }

  function lastMove(): Move | undefined {
    const m = record.current.move;
    return "type" in m ? undefined : m;
  }

  async function judgeUserMove(ply: number, before: ImmutablePosition, pre: SearchResult | null, usi: string) {
    const gen = generation;
    const best = pre?.lines[0];
    if (!best?.pv[0]) return;
    // 相手の手が先に指されても、生徒が指した直後の局面で判定する
    const positionAfter = positionArg();
    const afterPosition = record.position.clone();
    const recent = recentMoves(7).split(" ").slice(0, -1).join(" ");
    const { analyst } = await ensureEngines(useSettings.getState().settings);
    let after: SearchResult;
    try {
      after = await analyst.search({ position: positionAfter, limit: { nodes: ANALYSIS_NODES }, multiPV: 1 });
    } catch {
      return;
    }
    if (gen !== generation) return;
    const afterLine = after.lines[0];
    // 指した後の局面に合法手が無い（詰ませた）ときは、エンジンは読み筋を返さない
    const playedScore: UsiScore = afterLine ? flip(afterLine.score) : { kind: "mate", plies: 1 };
    const verdict = judgeMove(scoreToCp(best.score), scoreToCp(playedScore), best.pv[0] === usi);
    const item = get().feed.find((f) => f.ply === ply);
    if (!item) return;
    const mistake = isCountedMistake(verdict.grade);
    const patterns = mistake
      ? detectPatterns({
          before,
          played: usi,
          bestPv: best.pv,
          bestScore: best.score,
          replyPv: afterLine?.pv ?? [],
          playedScore,
          ply,
        })
      : [];
    const recurring =
      profile?.weaknesses.find((w) => w.pattern && w.status !== "resolved" && patterns.includes(w.pattern)) ?? null;
    updateFeed(ply, {
      grade: verdict.grade,
      lossPoints: verdict.lossPoints,
      bestMove: best.pv[0],
      bestNotation: moveToJapanese(before, best.pv[0]),
      bestScore: best.score,
      bestPv: best.pv,
      playedScore,
      patterns,
      recurringWeakness: recurring?.title ?? null,
      canExplain: true,
    });
    const facts = {
      diagram: boardDiagramAt(positionAfter, ply - 1),
      recentMoves: recent,
      userSideName: get().userSide === "black" ? ("先手" as const) : ("後手" as const),
      played: item.notation,
      grade: verdict.grade,
      lossPoints: verdict.lossPoints,
      bestMove: moveToJapanese(before, best.pv[0]),
      bestPv: pvToJapanese(before, best.pv),
      replyPv: afterLine ? pvToJapanese(afterPosition, afterLine.pv) : "（詰み）",
      patterns,
      recurringWeakness: recurring?.title ?? null,
    };
    explainPrompts.set(ply, () => userMovePrompt(facts));
    // 自動で解説するのは、疑問手・悪手だけ。判定と最善手は言葉にしなくても画面で分かる
    if (mistake && coachEnabled()) void comment(ply, userMovePrompt(facts));
  }

  return {
    phase: "setup",
    error: null,
    userSide: "black",
    level: 4,
    mode: "guided",
    version: 0,
    turn: "user",
    analysis: null,
    feed: [],
    hint: { level: 0, text: "", state: "none" },
    hintsUsed: 0,
    takebacks: 0,
    result: null,
    postGame: { state: "idle" },
    startedAt: new Date().toISOString(),

    async startGame({ userSide, level, mode }) {
      if (get().phase === "starting") return;
      generation++;
      cancelComments();
      explainPrompts.clear();
      record = new Record();
      set({
        phase: "starting",
        error: null,
        userSide,
        level,
        mode,
        feed: [],
        analysis: null,
        hint: { level: 0, text: "", state: "none" },
        hintsUsed: 0,
        takebacks: 0,
        result: null,
        postGame: { state: "idle" },
        startedAt: new Date().toISOString(),
      });
      touch();
      try {
        await ensureEngines(useSettings.getState().settings);
      } catch (error) {
        set({ phase: "setup", error: error instanceof Error ? error.message : String(error) });
        return;
      }
      set({ phase: "playing" });
      if (userSide === "black") await startUserTurn();
      else await startOpponentTurn();
    },

    async playUserMove(move) {
      const s = get();
      if (s.phase !== "playing" || s.turn !== "user" || move.color !== colorOf(s.userSide)) return;
      if (!record.position.isValidMove(move)) return;
      // 読みの完了を待つ間に次の手を受け付けないよう、先に手番を相手に移す
      set({ turn: "opponent" });
      const pre = await analysisPromise;
      const before = record.position.clone();
      const notation = moveToJapanese(before, move.usi, lastMove());
      generation++;
      if (!record.append(move)) {
        set({ turn: "user", error: `指せない手です: ${notation}` });
        return;
      }
      const ply = record.current.ply;
      set((st) => ({
        hint: { level: 0, text: "", state: "none" },
        feed: [
          ...st.feed,
          { ply, side: s.userSide, byUser: true, notation, move: move.usi, comment: "", commentState: "none" },
        ],
      }));
      touch();
      void judgeUserMove(ply, before, pre, move.usi);
      if (checkGameEnd()) return;
      await startOpponentTurn();
    },

    requestHint() {
      const s = get();
      const best = s.analysis?.lines[0];
      if (s.turn !== "user" || !best?.pv[0] || s.hint.level >= 3) return;
      const level = (s.hint.level + 1) as 1 | 2 | 3;
      set({ hint: { ...s.hint, level }, hintsUsed: s.hint.level === 0 ? s.hintsUsed + 1 : s.hintsUsed });
      if (level !== 1) return;
      const { claudePath, coachSpeed } = useSettings.getState().settings;
      if (!claudePath) {
        // 言葉のヒントが出せないときは、動かす駒を示す段から始める
        set({ hint: { level: 2, text: "", state: "none" } });
        return;
      }
      const gen = generation;
      const position = record.position.clone();
      set({ hint: { level: 1, text: "", state: "loading" } });
      askCoach({
        claudePath,
        speed: coachSpeed,
        system: moveCoachSystem(profile),
        prompt: hintPrompt({
          diagram: boardDiagramAt(positionArg(), record.current.ply),
          recentMoves: recentMoves(6),
          userSideName: s.userSide === "black" ? "先手" : "後手",
          bestMove: moveToJapanese(position, best.pv[0]),
          bestPv: pvToJapanese(position, best.pv),
          situation: situationText(best.score),
        }),
        onText: (text) => gen === generation && set((st) => ({ hint: { ...st.hint, text } })),
      })
        .then(
          (reply) =>
            gen === generation && set((st) => ({ hint: { ...st.hint, text: reply.text.trim(), state: "done" } })),
        )
        .catch(
          (error: unknown) =>
            gen === generation &&
            set((st) => ({
              hint: { ...st.hint, state: "error", error: error instanceof Error ? error.message : String(error) },
            })),
        );
    },

    explain(ply) {
      const build = explainPrompts.get(ply);
      const item = get().feed.find((f) => f.ply === ply);
      if (!build || !item || item.commentState === "loading" || item.commentState === "done") return;
      void comment(ply, build());
    },

    takeback() {
      const s = get();
      if (s.phase !== "playing") return;
      const userMoves = s.feed.filter((f) => f.byUser);
      const lastUser = userMoves.at(-1);
      if (!lastUser) return;
      generation++;
      cancelComments();
      void ensureEngines(useSettings.getState().settings).then(({ opponent, analyst }) =>
        Promise.all([opponent.stop(), analyst.stop()]),
      );
      const target = lastUser.ply - 1;
      record.goto(target);
      record.removeNextMove();
      set({ feed: s.feed.filter((f) => f.ply <= target), takebacks: s.takebacks + 1, error: null });
      touch();
      void startUserTurn();
    },

    resign() {
      if (get().phase !== "playing") return;
      record.append(SpecialMoveType.RESIGN);
      finish("lose", "resign");
    },

    backToSetup() {
      generation++;
      cancelComments();
      set({ phase: "setup", error: null });
    },

    setMode(mode) {
      set({ mode });
    },
  };
});
