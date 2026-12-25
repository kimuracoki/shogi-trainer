import { useEffect, useRef, useState } from "react";
import { Color, type Move } from "tsshogi";
import { Banner, Button, ConfirmDialog, Field, GradeLabel, Segmented } from "../../components/ui";
import type { CoachMode, Side } from "../../lib/data/types";
import { formatScore, gradeLabel } from "../../lib/shogi/evaluation";
import { patternLabel } from "../../lib/shogi/features";
import { LEVELS, levelConfig } from "../../lib/shogi/opponent";
import { useNavigation } from "../../navigation";
import { Board, type BoardArrow } from "../board/Board";
import { useLibrary } from "../history/libraryStore";
import { useSettings } from "../settings/settingsStore";
import styles from "./PlayView.module.css";
import { currentRecord, type FeedItem, usePlay } from "./playStore";

export function PlayView() {
  const play = usePlay();
  usePlay((s) => s.version);
  const record = currentRecord();
  const position = record.position;
  const userColor = play.userSide === "black" ? Color.BLACK : Color.WHITE;
  const last = record.current.move;
  const lastMove = "type" in last ? null : last;

  const best = play.analysis?.lines[0]?.pv[0];
  const bestMove = best ? position.createMoveByUSI(best) : null;
  const showHint = play.turn === "user" && play.phase === "playing" && bestMove;
  const hintFrom = showHint && play.hint.level >= 2 ? bestMove.from : null;
  const arrow: BoardArrow | null = showHint && play.hint.level >= 3 ? { from: bestMove.from, to: bestMove.to } : null;

  return (
    <div className={styles.layout}>
      <section className={styles.boardArea} aria-label="盤面">
        <Board
          position={position}
          flipped={play.userSide === "white"}
          lastMove={lastMove}
          movableColor={play.phase === "playing" && play.turn === "user" ? userColor : null}
          onMove={(move: Move) => void play.playUserMove(move)}
          hintFrom={hintFrom}
          arrow={arrow}
          handLabels={play.userSide === "black" ? { black: "あなた", white: "AI" } : { black: "AI", white: "あなた" }}
        />
      </section>
      <aside className={styles.panel} aria-label="指南">
        {play.phase === "setup" || play.phase === "starting" ? <SetupPanel /> : <CoachPanel />}
      </aside>
    </div>
  );
}

function SetupPanel() {
  const { settings, update } = useSettings();
  const { startGame, phase, error } = usePlay();
  const go = useNavigation((s) => s.go);
  const [side, setSide] = useState<Side | "random">(settings.lastGame.userSide);
  const [level, setLevel] = useState(settings.lastGame.level);
  const [mode, setMode] = useState<CoachMode>(settings.lastGame.mode);

  async function start() {
    await update({ lastGame: { userSide: side, level, mode } });
    const userSide: Side = side === "random" ? (Math.random() < 0.5 ? "black" : "white") : side;
    await startGame({ userSide, level, mode });
  }

  return (
    <div className={styles.setup}>
      <h1 className={styles.title}>新しい対局</h1>
      <Field label="手番">
        <Segmented
          label="手番"
          value={side}
          onChange={setSide}
          options={[
            { value: "black", label: "先手" },
            { value: "white", label: "後手" },
            { value: "random", label: "ランダム" },
          ]}
        />
      </Field>
      <Field label="AI の強さ" help={`${level} / 10　${levelConfig(level).label}`}>
        <input
          type="range"
          className={styles.slider}
          aria-label="AI の強さ"
          min={1}
          max={10}
          step={1}
          value={level}
          aria-valuetext={`${level} ${LEVELS[level]?.label ?? ""}`}
          onChange={(e) => setLevel(Number(e.target.value))}
        />
      </Field>
      <Field
        label="指南"
        help={
          mode === "guided"
            ? "一手ごとに判定が出て、悪い手には解説が付きます。ヒントと待ったも使えます。"
            : "解説は出ません。終局後にまとめて振り返ります。"
        }
      >
        <Segmented
          label="指南"
          value={mode}
          onChange={setMode}
          options={[
            { value: "guided", label: "指南あり" },
            { value: "practice", label: "実戦" },
          ]}
        />
      </Field>
      {mode === "guided" && !settings.claudePath && (
        <Banner info>
          <span>Claude Code が見つからないため、判定は出ますが言葉の解説は出ません。</span>
          <Button variant="quiet" onClick={() => go({ name: "settings" })}>
            設定を開く
          </Button>
        </Banner>
      )}
      {error && (
        <Banner>
          <span>{error}</span>
          <Button variant="quiet" onClick={() => go({ name: "settings" })}>
            設定を開く
          </Button>
        </Banner>
      )}
      <Button
        variant="primary"
        onClick={() => void start()}
        busy={phase === "starting"}
        disabled={phase === "starting"}
      >
        対局を始める
      </Button>
    </div>
  );
}

function CoachPanel() {
  const play = usePlay();
  const go = useNavigation((s) => s.go);
  const reloadLibrary = useLibrary((s) => s.load);
  const [confirmResign, setConfirmResign] = useState(false);
  const feedRef = useRef<HTMLOListElement>(null);
  const guided = play.mode === "guided";
  const best = play.analysis?.lines[0];
  const canTakeback = play.phase === "playing" && play.turn === "user" && play.feed.some((f) => f.byUser);

  // 新しい手・解説が来たら、いちばん下まで送る
  const lastComment = play.feed.at(-1)?.comment;
  // biome-ignore lint/correctness/useExhaustiveDependencies: 手数と解説の文が変わったときに送るための依存
  useEffect(() => {
    feedRef.current?.scrollTo({ top: feedRef.current.scrollHeight });
  }, [play.feed.length, lastComment]);

  const postGameDone = play.postGame.state === "done";
  useEffect(() => {
    if (postGameDone) void reloadLibrary();
  }, [postGameDone, reloadLibrary]);

  return (
    <div className={styles.coach}>
      <header className={styles.status}>
        <StatusLine />
        {guided && best && play.phase === "playing" && play.turn === "user" && (
          <span className={`${styles.eval} tabular`}>評価値 {formatScore(best.score)}</span>
        )}
      </header>

      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: スクロールする欄をキーボードで送れるようにする（WCAG 2.1.1、axe の scrollable-region-focusable） */}
      <ol className={styles.feed} ref={feedRef} aria-live="polite" aria-label="指し手と解説" tabIndex={0}>
        {play.feed.length === 0 && (
          <li className={styles.feedEmpty}>
            {play.userSide === "black" ? "あなたの先手です。駒を選んで指してください。" : "AI の先手です。"}
          </li>
        )}
        {play.feed.map((item, i) => (
          <FeedRow key={item.ply} item={item} guided={guided} latest={i === play.feed.length - 1} />
        ))}
      </ol>

      {play.error && (
        <div className={styles.panelBanner}>
          <Banner>
            <span>{play.error}</span>
          </Banner>
        </div>
      )}

      {play.phase === "playing" ? (
        <footer className={styles.actions}>
          {guided && <HintArea />}
          <div className={styles.buttons}>
            {guided && (
              <Button
                onClick={play.requestHint}
                disabled={play.turn !== "user" || !best || play.hint.level >= 3}
                title={
                  play.turn !== "user" ? "あなたの手番で使えます" : !best ? "読みが終わるまでお待ちください" : undefined
                }
              >
                {play.hint.level === 0 ? "ヒント" : "次のヒント"}
              </Button>
            )}
            {guided && (
              <Button
                onClick={play.takeback}
                disabled={!canTakeback}
                title={canTakeback ? "自分の直前の手を指し直す" : "あなたの手番で、指した手があるときに使えます"}
              >
                待った
              </Button>
            )}
            <span className={styles.spacer} />
            <Button variant="danger" onClick={() => setConfirmResign(true)}>
              投了
            </Button>
          </div>
        </footer>
      ) : (
        <ResultArea onReview={(id) => go({ name: "review", gameId: id })} onNewGame={play.backToSetup} />
      )}

      <ConfirmDialog
        open={confirmResign}
        onOpenChange={setConfirmResign}
        title="投了しますか？"
        body="この対局は負けとして記録され、振り返りに進みます。"
        confirmLabel="投了する"
        onConfirm={play.resign}
      />
    </div>
  );
}

function StatusLine() {
  const { phase, turn, result } = usePlay();
  if (phase === "finished" && result) {
    const resultName = { win: "勝ち", lose: "負け", draw: "引き分け" }[result.result];
    const reasonName = {
      resign: "投了",
      mate: "詰み",
      repetition: "千日手",
      perpetualCheck: "連続王手の千日手",
      enteringKing: "持将棋",
      abort: "中断",
    }[result.reason];
    return (
      <h1 className={styles.statusText}>
        {resultName}（{reasonName}）
      </h1>
    );
  }
  return (
    <h1 className={styles.statusText}>
      {turn === "user" ? "あなたの番" : <span className={styles.thinking}>AI が考えています</span>}
    </h1>
  );
}

function FeedRow({ item, guided, latest }: { item: FeedItem; guided: boolean; latest: boolean }) {
  const explain = usePlay((s) => s.explain);
  const claudePath = useSettings((s) => s.settings.claudePath);
  const canAsk =
    guided && !!claudePath && item.canExplain && (item.commentState === "none" || item.commentState === "error");
  const notes = [item.bestNotation && item.grade !== "best" ? `最善は ${item.bestNotation}` : null]
    .concat((item.patterns ?? []).map((p) => patternLabel[p]))
    .filter(Boolean)
    .join("・");
  return (
    <li className={`${styles.feedItem} ${item.byUser ? "" : styles.feedOpponent} ${latest ? styles.latest : ""}`}>
      <div className={styles.feedHead}>
        <span className={`${styles.ply} tabular`}>{item.ply}</span>
        <span className={styles.notation}>{item.notation}</span>
        {!item.byUser && <span className={styles.who}>AI</span>}
        {canAsk && (
          <button
            type="button"
            className={styles.ask}
            onClick={() => explain(item.ply)}
            aria-label={`${item.notation} の解説を聞く`}
          >
            なぜ？
          </button>
        )}
        <span className={styles.spacer} />
        {guided && item.byUser && item.grade && (
          <GradeLabel grade={item.grade}>
            {gradeLabel[item.grade]}
            {item.grade !== "best" && item.lossPoints !== undefined && (
              <span className="tabular"> −{item.lossPoints.toFixed(1)}</span>
            )}
          </GradeLabel>
        )}
        {guided && item.byUser && !item.grade && <span className={styles.pending}>判定中</span>}
      </div>
      {guided && item.byUser && item.grade && notes && <p className={styles.bestLine}>{notes}</p>}
      {guided && item.recurringWeakness && <p className={styles.recurring}>前にも出た課題: {item.recurringWeakness}</p>}
      {guided && item.commentState !== "none" && (
        <p className={`${styles.comment} selectable`}>
          {item.comment ||
            (item.commentState === "loading" ? <span className={styles.pending}>解説を書いています…</span> : null)}
          {item.commentState === "error" && <span className={styles.commentError}>{item.commentError}</span>}
        </p>
      )}
    </li>
  );
}

function HintArea() {
  const { hint } = usePlay();
  if (hint.level === 0) return null;
  const step = hint.level === 2 ? "動かす駒を盤に示しました。" : hint.level === 3 ? "指す手を矢印で示しました。" : "";
  return (
    <div className={styles.hint} role="status">
      <span className={styles.hintStep}>ヒント {hint.level}/3</span>
      {(hint.text || hint.state === "loading") && (
        <p className="selectable">{hint.text || <span className={styles.pending}>考えています…</span>}</p>
      )}
      {hint.state === "error" && <p className={styles.commentError}>{hint.error}</p>}
      {step && <p>{step}</p>}
    </div>
  );
}

function ResultArea({ onReview, onNewGame }: { onReview: (id: string) => void; onNewGame: () => void }) {
  const { postGame } = usePlay();
  const gameId = postGame.state === "done" || postGame.state === "error" ? postGame.gameId : undefined;
  return (
    <footer className={styles.actions}>
      {postGame.state === "analyzing" && (
        <p className={styles.progress}>
          全部の手を検討しています{" "}
          <span className="tabular">
            {postGame.done} / {postGame.total}
          </span>
          <progress value={postGame.done} max={postGame.total} />
        </p>
      )}
      {postGame.state === "summarizing" && <p className={styles.progress}>講評を書いています…</p>}
      {postGame.state === "error" && (
        <Banner>
          <span>{postGame.message}</span>
        </Banner>
      )}
      <div className={styles.buttons}>
        <Button
          variant="primary"
          disabled={!gameId}
          title={gameId ? undefined : "検討が終わると振り返れます"}
          onClick={() => gameId && onReview(gameId)}
        >
          振り返る
        </Button>
        <Button onClick={onNewGame}>もう一局</Button>
      </div>
    </footer>
  );
}
