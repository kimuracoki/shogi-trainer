import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { NavIcon } from "../../components/icons";
import { Banner, Button, GradeLabel } from "../../components/ui";
import { askCoach } from "../../lib/coach/claude";
import { explainPrompt, moveCoachSystem } from "../../lib/coach/prompts";
import { loadGame, saveGame } from "../../lib/data/repository";
import type { SavedGame } from "../../lib/data/types";
import { gradeLabel } from "../../lib/shogi/evaluation";
import { patternLabel } from "../../lib/shogi/features";
import { boardDiagramAt, moveToJapanese, positionsOf, pvToJapanese, recordFromUsi } from "../../lib/shogi/notation";
import { useNavigation } from "../../navigation";
import { Board } from "../board/Board";
import { useLibrary } from "../history/libraryStore";
import { writeSummary } from "../play/postGame";
import { useSettings } from "../settings/settingsStore";
import { EvalGraph } from "./EvalGraph";
import styles from "./ReviewView.module.css";

type Load = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; game: SavedGame };

export function ReviewView({ gameId }: { gameId: string }) {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const go = useNavigation((s) => s.go);

  const reload = useCallback(() => {
    setLoad({ state: "loading" });
    loadGame(gameId)
      .then((game) => setLoad({ state: "ready", game }))
      .catch((error: unknown) =>
        setLoad({ state: "error", message: error instanceof Error ? error.message : String(error) }),
      );
  }, [gameId]);

  useEffect(reload, [reload]);

  if (load.state === "loading") return <p className={styles.center}>読み込んでいます…</p>;
  if (load.state === "error") {
    return (
      <div className={styles.center}>
        <Banner>
          <span>{load.message}</span>
          <Button variant="quiet" onClick={reload}>
            再試行
          </Button>
        </Banner>
        <Button onClick={() => go({ name: "history" })}>記録に戻る</Button>
      </div>
    );
  }
  return <Review game={load.game} onChange={(game) => setLoad({ state: "ready", game })} />;
}

function Review({ game, onChange }: { game: SavedGame; onChange: (game: SavedGame) => void }) {
  const go = useNavigation((s) => s.go);
  const record = useMemo(() => recordFromUsi(game.usi), [game.usi]);
  const positions = useMemo(() => positionsOf(record), [record]);
  const [ply, setPly] = useState(0);
  const [showBest, setShowBest] = useState(false);
  const listRef = useRef<HTMLOListElement>(null);
  const last = game.plies.length;

  const select = useCallback(
    (next: number) => {
      setPly(Math.min(last, Math.max(0, next)));
      setShowBest(false);
    },
    [last],
  );

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === "ArrowRight") select(ply + 1);
      if (e.key === "ArrowLeft") select(ply - 1);
      if (e.key === "Home") select(0);
      if (e.key === "End") select(last);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ply, last, select]);

  useEffect(() => {
    listRef.current?.querySelector(`[data-ply="${ply}"]`)?.scrollIntoView({ block: "nearest" });
  }, [ply]);

  const current = ply > 0 ? game.plies[ply - 1] : undefined;
  const boardPly = showBest && current ? ply - 1 : ply;
  const position = positions[boardPly] ?? positions[0];
  const before = positions[ply - 1];
  const lastMove = !showBest && current && before ? before.createMoveByUSI(current.move) : null;
  const bestMove = showBest && current && before ? before.createMoveByUSI(current.bestMove) : null;

  const resultName = { win: "勝ち", lose: "負け", draw: "引き分け" }[game.result];
  const date = new Date(game.startedAt);

  return (
    <div className={styles.layout}>
      <section className={styles.boardArea} aria-label="盤面">
        {position && (
          <Board
            position={position}
            flipped={game.userSide === "white"}
            lastMove={lastMove}
            arrow={bestMove ? { from: bestMove.from, to: bestMove.to } : null}
            handLabels={game.userSide === "black" ? { black: "あなた", white: "AI" } : { black: "AI", white: "あなた" }}
          />
        )}
        <div className={styles.nav}>
          <Button
            variant="quiet"
            className={styles.navButton}
            onClick={() => select(0)}
            aria-label="最初へ"
            disabled={ply === 0}
          >
            <NavIcon direction="first" />
          </Button>
          <Button
            variant="quiet"
            className={styles.navButton}
            onClick={() => select(ply - 1)}
            aria-label="1 手戻る"
            disabled={ply === 0}
          >
            <NavIcon direction="prev" />
          </Button>
          <span className={`${styles.navPly} tabular`}>
            {ply} / {last}
          </span>
          <Button
            variant="quiet"
            className={styles.navButton}
            onClick={() => select(ply + 1)}
            aria-label="1 手進む"
            disabled={ply === last}
          >
            <NavIcon direction="next" />
          </Button>
          <Button
            variant="quiet"
            className={styles.navButton}
            onClick={() => select(last)}
            aria-label="最後へ"
            disabled={ply === last}
          >
            <NavIcon direction="last" />
          </Button>
        </div>
      </section>

      <aside className={styles.panel} aria-label="振り返り">
        <header className={styles.header}>
          <Button variant="quiet" onClick={() => go({ name: "history" })}>
            ← 記録
          </Button>
          <h1 className={styles.title}>
            {date.getMonth() + 1}月{date.getDate()}日の対局　{resultName}
          </h1>
          <p className={styles.meta}>
            {game.userSide === "black" ? "先手" : "後手"}・{game.strategy.own}
            {game.strategy.ownCastle ? `（${game.strategy.ownCastle}）` : ""} 対 {game.strategy.opponent}・強さ{" "}
            {game.level}
          </p>
        </header>

        <div className={styles.graph}>
          <EvalGraph plies={game.plies} userSide={game.userSide} selected={ply} onSelect={select} />
        </div>

        {/* biome-ignore lint/a11y/noNoninteractiveTabindex: スクロールする欄をキーボードで送れるようにする（WCAG 2.1.1） */}
        <section className={styles.detail} tabIndex={0} aria-label="選んだ手の解説">
          {current && before ? (
            <MoveDetail
              key={ply}
              game={game}
              ply={ply}
              showBest={showBest}
              onToggleBest={() => setShowBest((v) => !v)}
              onChange={onChange}
            />
          ) : (
            <Summary game={game} onChange={onChange} />
          )}
        </section>

        <ol className={styles.moves} ref={listRef}>
          <li data-ply={0}>
            <button type="button" className={styles.moveRow} aria-current={ply === 0} onClick={() => select(0)}>
              <span className={`${styles.movePly} tabular`}>0</span>
              <span>開始局面・講評</span>
            </button>
          </li>
          {game.plies.map((p) => (
            <li key={p.ply} data-ply={p.ply}>
              <button
                type="button"
                className={styles.moveRow}
                aria-current={ply === p.ply}
                onClick={() => select(p.ply)}
              >
                <span className={`${styles.movePly} tabular`}>{p.ply}</span>
                <span className={p.side === game.userSide ? styles.ownMove : undefined}>{p.notation}</span>
                <span className={styles.spacer} />
                {p.side === game.userSide && p.grade !== "best" && p.grade !== "good" && (
                  <GradeLabel grade={p.grade}>{gradeLabel[p.grade]}</GradeLabel>
                )}
              </button>
            </li>
          ))}
        </ol>
      </aside>
    </div>
  );
}

type DetailProps = {
  game: SavedGame;
  ply: number;
  showBest: boolean;
  onToggleBest: () => void;
  onChange: (game: SavedGame) => void;
};

function MoveDetail({ game, ply, showBest, onToggleBest, onChange }: DetailProps) {
  const { claudePath, coachSpeed } = useSettings((s) => s.settings);
  const profile = useLibrary((s) => s.profile);
  const p = game.plies[ply - 1];
  const record = useMemo(() => recordFromUsi(game.usi), [game.usi]);
  const positions = useMemo(() => positionsOf(record), [record]);
  const before = positions[ply - 1];
  const after = positions[ply];
  const [text, setText] = useState("");
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const [error, setError] = useState("");
  if (!p || !before || !after) return null;
  const isOwn = p.side === game.userSide;
  const bestNotation = p.bestMove ? moveToJapanese(before, p.bestMove) : "";
  // 指した後の相手の最善の読み筋は、次の手の検討の読み筋
  const nextPly = game.plies[ply];
  const recurring = profile?.weaknesses.find((w) => w.pattern && p.patterns.includes(w.pattern));

  async function explain() {
    if (!claudePath || !p || !before || !after) return;
    setState("loading");
    setText("");
    try {
      const reply = await askCoach({
        claudePath,
        speed: coachSpeed,
        system: moveCoachSystem(profile),
        prompt: explainPrompt({
          diagram: boardDiagramAt(game.usi, ply - 1),
          recentMoves: game.plies
            .slice(Math.max(0, ply - 7), ply - 1)
            .map((x) => x.notation)
            .join(" "),
          userSideName: game.userSide === "black" ? "先手" : "後手",
          moverName: isOwn ? "生徒" : "相手（AI）",
          played: p.notation,
          grade: p.grade,
          lossPoints: p.lossPoints,
          bestMove: bestNotation,
          bestPv: pvToJapanese(before, p.bestPv),
          replyPv: nextPly ? pvToJapanese(after, nextPly.bestPv) : "（終局）",
          patterns: p.patterns,
          recurringWeakness: recurring?.title ?? null,
        }),
        onText: setText,
      });
      const plies = game.plies.map((x) => (x.ply === ply ? { ...x, comment: reply.text.trim() } : x));
      const next = { ...game, plies };
      await saveGame(next);
      onChange(next);
      setState("idle");
    } catch (e) {
      setState("error");
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <div className={styles.moveDetail}>
      <div className={styles.detailHead}>
        <span className={styles.detailMove}>
          {p.ply}手目 {p.notation}
        </span>
        {isOwn && <GradeLabel grade={p.grade}>{gradeLabel[p.grade]}</GradeLabel>}
        {p.lossPoints >= 1 && <span className={`${styles.meta} tabular`}>勝率 −{p.lossPoints.toFixed(1)}</span>}
      </div>
      {p.bestMove && p.bestMove !== p.move && p.grade !== "best" && (
        <div className={styles.bestRow}>
          <p className={styles.meta}>
            最善は {bestNotation}　{pvToJapanese(before, p.bestPv.slice(1), 5)}
          </p>
          <Button variant="quiet" onClick={onToggleBest} aria-pressed={showBest}>
            {showBest ? "指した手に戻す" : "盤で見る"}
          </Button>
        </div>
      )}
      {p.patterns.length > 0 && (
        <p className={styles.meta}>
          {p.patterns.map((x) => patternLabel[x]).join("・")}
          {recurring && `（課題「${recurring.title}」と同じ型）`}
        </p>
      )}
      {p.comment ? (
        <p className={`${styles.comment} selectable`}>{p.comment}</p>
      ) : state === "loading" ? (
        <p className={`${styles.comment} selectable`}>
          {text || <span className={styles.meta}>解説を書いています…</span>}
        </p>
      ) : (
        claudePath && (
          <Button onClick={() => void explain()} busy={false}>
            解説を聞く
          </Button>
        )
      )}
      {state === "error" && (
        <Banner>
          <span>{error}</span>
          <Button variant="quiet" onClick={() => void explain()}>
            再試行
          </Button>
        </Banner>
      )}
    </div>
  );
}

function Summary({ game, onChange }: { game: SavedGame; onChange: (game: SavedGame) => void }) {
  const claudePath = useSettings((s) => s.settings.claudePath);
  const library = useLibrary();
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const [error, setError] = useState("");
  const s = game.stats;

  async function create() {
    if (!claudePath) return;
    setState("loading");
    try {
      await writeSummary(game, library.profile, claudePath);
      await library.load();
      onChange(await loadGame(game.id));
      setState("idle");
    } catch (e) {
      setState("error");
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <div className={styles.summary}>
      <dl className={styles.stats}>
        <div>
          <dt>悪手</dt>
          <dd className="tabular">{s.gradeCounts.mistake}</dd>
        </div>
        <div>
          <dt>疑問手</dt>
          <dd className="tabular">{s.gradeCounts.dubious}</dd>
        </div>
        <div>
          <dt>緩手</dt>
          <dd className="tabular">{s.gradeCounts.inaccuracy}</dd>
        </div>
        <div>
          <dt>ヒント</dt>
          <dd className="tabular">{s.hintsUsed}</dd>
        </div>
        <div>
          <dt>待った</dt>
          <dd className="tabular">{s.takebacks}</dd>
        </div>
      </dl>
      {game.summary ? (
        <div className="selectable">
          <p className={styles.comment}>{game.summary.review}</p>
          {game.summary.goodPoints.length > 0 && (
            <>
              <h2 className={styles.subhead}>良かったところ</h2>
              <ul className={styles.list}>
                {game.summary.goodPoints.map((g) => (
                  <li key={g}>{g}</li>
                ))}
              </ul>
            </>
          )}
          {game.summary.improvements.length > 0 && (
            <>
              <h2 className={styles.subhead}>次に直すところ</h2>
              <ul className={styles.list}>
                {game.summary.improvements.map((g) => (
                  <li key={g}>{g}</li>
                ))}
              </ul>
            </>
          )}
        </div>
      ) : claudePath ? (
        <div className={styles.emptySummary}>
          <p className={styles.meta}>この対局の講評はまだありません。</p>
          <Button onClick={() => void create()} busy={state === "loading"} disabled={state === "loading"}>
            講評を書いてもらう
          </Button>
        </div>
      ) : (
        <p className={styles.meta}>講評は Claude Code が使えるときに書かれます。</p>
      )}
      {state === "error" && (
        <Banner>
          <span>{error}</span>
        </Banner>
      )}
    </div>
  );
}
