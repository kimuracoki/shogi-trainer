import { useMemo } from "react";
import { Banner, Button } from "../../components/ui";
import { statusLabel } from "../../lib/coach/prompts";
import { openingPerformance, patternTrends, TREND_WINDOW } from "../../lib/data/trends";
import { useNavigation } from "../../navigation";
import styles from "./HistoryView.module.css";
import { useLibrary } from "./libraryStore";

const RESULT = { win: "勝ち", lose: "負け", draw: "引き分け" } as const;

export function HistoryView() {
  const { games, profile, state, error, load } = useLibrary();
  const go = useNavigation((s) => s.go);
  const openings = useMemo(() => openingPerformance(games), [games]);
  const trends = useMemo(() => patternTrends(games), [games]);

  if (state === "loading") return <p className={styles.page}>読み込んでいます…</p>;
  if (state === "error") {
    return (
      <div className={styles.page}>
        <Banner>
          <span>{error}</span>
          <Button variant="quiet" onClick={() => void load()}>
            再試行
          </Button>
        </Banner>
      </div>
    );
  }
  if (games.length === 0) {
    return (
      <div className={`${styles.page} ${styles.empty}`}>
        <h1 className={styles.title}>まだ対局がありません</h1>
        <p className={styles.muted}>対局すると、ここに棋譜と成績、コーチのメモがたまっていきます。</p>
        <Button variant="primary" onClick={() => go({ name: "play" })}>
          対局する
        </Button>
      </div>
    );
  }

  const wins = games.filter((g) => g.result === "win").length;
  const decided = games.filter((g) => g.result !== "draw").length;
  const recent = games.slice(0, 10);
  const mistakesPerGame = recent.reduce((a, g) => a + g.stats.gradeCounts.mistake, 0) / recent.length;

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>記録</h1>

      <dl className={styles.stats}>
        <div>
          <dt>対局</dt>
          <dd className="tabular">{games.length}</dd>
        </div>
        <div>
          <dt>勝率</dt>
          <dd className="tabular">{decided ? Math.round((wins / decided) * 100) : 0}%</dd>
        </div>
        <div>
          <dt>悪手（最近10局の平均）</dt>
          <dd className="tabular">{mistakesPerGame.toFixed(1)}</dd>
        </div>
      </dl>

      {profile && (
        <section className={styles.section} aria-labelledby="profile-heading">
          <h2 id="profile-heading" className={styles.heading}>
            コーチのメモ
          </h2>
          <p className={`${styles.focus} selectable`}>{profile.focus}</p>
          <p className="selectable">{profile.style}</p>
          <div className={styles.columns}>
            {profile.weaknesses.length > 0 && (
              <div>
                <h3 className={styles.subhead}>課題</h3>
                <ul className={`${styles.list} selectable`}>
                  {profile.weaknesses.map((w) => (
                    <li key={w.title}>
                      <strong>{w.title}</strong>
                      <span className={styles.status} data-status={w.status}>
                        {statusLabel[w.status]}
                      </span>
                      <br />
                      {w.detail}
                      {w.evidence && <span className={styles.evidence}>{w.evidence}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {profile.strengths.length > 0 && (
              <div>
                <h3 className={styles.subhead}>強み</h3>
                <ul className={`${styles.list} selectable`}>
                  {profile.strengths.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          {profile.openingSuggestions.length > 0 && (
            <div>
              <h3 className={styles.subhead}>試してみる戦法</h3>
              <ul className={`${styles.list} selectable`}>
                {profile.openingSuggestions.map((o) => (
                  <li key={o.name}>
                    <strong>{o.name}</strong>　{o.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className={styles.muted}>{profile.gamesConsidered} 局をもとに更新</p>
        </section>
      )}

      {trends.length > 0 && (
        <section className={styles.section} aria-labelledby="trends-heading">
          <h2 id="trends-heading" className={styles.heading}>
            間違いの型
          </h2>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">型</th>
                <th scope="col" className={styles.num}>
                  最近{TREND_WINDOW}局
                </th>
                <th scope="col" className={styles.num}>
                  その前の{TREND_WINDOW}局
                </th>
                <th scope="col" className={styles.num}>
                  通算
                </th>
              </tr>
            </thead>
            <tbody>
              {trends.map((t) => (
                <tr key={t.pattern}>
                  <td>{t.label}</td>
                  <td className={`${styles.num} tabular`}>{t.recent.toFixed(1)} 回/局</td>
                  <td className={`${styles.num} tabular`}>
                    {t.previous === null ? "—" : `${t.previous.toFixed(1)} 回/局`}
                  </td>
                  <td className={`${styles.num} tabular`}>{t.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {openings.length > 0 && (
        <section className={styles.section} aria-labelledby="openings-heading">
          <h2 id="openings-heading" className={styles.heading}>
            戦型ごとの成績
          </h2>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">戦型</th>
                <th scope="col" className={styles.num}>
                  勝
                </th>
                <th scope="col" className={styles.num}>
                  負
                </th>
                <th scope="col" className={styles.num}>
                  勝率
                </th>
                <th scope="col" className={styles.num}>
                  囲いの完成
                </th>
              </tr>
            </thead>
            <tbody>
              {openings.map((o) => (
                <tr key={o.name}>
                  <td>{o.name}</td>
                  <td className={`${styles.num} tabular`}>{o.win}</td>
                  <td className={`${styles.num} tabular`}>{o.lose}</td>
                  <td className={`${styles.num} tabular`}>
                    {o.win + o.lose ? `${Math.round((o.win / (o.win + o.lose)) * 100)}%` : "—"}
                  </td>
                  <td className={`${styles.num} tabular`}>
                    {o.castleReadyPly === null ? "組まず" : `${Math.round(o.castleReadyPly)}手目`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section className={styles.section} aria-labelledby="games-heading">
        <h2 id="games-heading" className={styles.heading}>
          対局
        </h2>
        <table className={`${styles.table} ${styles.games}`}>
          <thead>
            <tr>
              <th scope="col">日時</th>
              <th scope="col">結果</th>
              <th scope="col">戦型</th>
              <th scope="col" className={styles.num}>
                手数
              </th>
              <th scope="col" className={styles.num}>
                悪手
              </th>
              <th scope="col" className={styles.num}>
                強さ
              </th>
            </tr>
          </thead>
          <tbody>
            {games.map((g) => {
              const d = new Date(g.startedAt);
              return (
                <tr key={g.id} onClick={() => go({ name: "review", gameId: g.id })}>
                  <td className="tabular">
                    <button
                      type="button"
                      className={styles.rowButton}
                      onClick={() => go({ name: "review", gameId: g.id })}
                    >
                      {d.getMonth() + 1}/{d.getDate()} {String(d.getHours()).padStart(2, "0")}:
                      {String(d.getMinutes()).padStart(2, "0")}
                    </button>
                  </td>
                  <td className={g.result === "win" ? styles.win : undefined}>{RESULT[g.result]}</td>
                  <td>
                    {g.userSide === "black" ? "☗" : "☖"} {g.strategy.own}
                    {g.strategy.ownCastle ? `・${g.strategy.ownCastle}` : ""}
                    <span className={styles.muted}> 対 {g.strategy.opponent}</span>
                  </td>
                  <td className={`${styles.num} tabular`}>{g.plyCount}</td>
                  <td className={`${styles.num} tabular`}>{g.stats.gradeCounts.mistake}</td>
                  <td className={`${styles.num} tabular`}>{g.level}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </div>
  );
}
