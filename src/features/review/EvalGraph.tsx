import type { PlyAnalysis, Side } from "../../lib/data/types";
import { scoreToCp, winRate } from "../../lib/shogi/evaluation";
import styles from "./EvalGraph.module.css";

type Props = {
  plies: PlyAnalysis[];
  userSide: Side;
  selected: number;
  onSelect: (ply: number) => void;
};

const WIDTH = 400;
const HEIGHT = 120;

/** あなたから見た勝率の推移。上ほどあなたが有利。 */
export function userWinRates(plies: PlyAnalysis[], userSide: Side): number[] {
  const first = plies[0];
  const start = first ? winRate(scoreToCp(first.bestScore)) : 0.5;
  // 開始局面の評価は先手から見た値。後手ならひっくり返す
  const rates = [userSide === "black" ? start : 1 - start];
  for (const p of plies) {
    const mover = winRate(scoreToCp(p.playedScore));
    rates.push(p.side === userSide ? mover : 1 - mover);
  }
  return rates;
}

export function EvalGraph({ plies, userSide, selected, onSelect }: Props) {
  const rates = userWinRates(plies, userSide);
  const n = Math.max(1, rates.length - 1);
  const x = (i: number) => (i / n) * WIDTH;
  const y = (r: number) => (1 - r) * HEIGHT;
  const line = rates.map((r, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(r).toFixed(1)}`).join(" ");
  const area = `${line} L${x(rates.length - 1)},${HEIGHT / 2} L0,${HEIGHT / 2} Z`;

  return (
    <figure className={styles.figure}>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="none"
        className={styles.svg}
        role="img"
        aria-label="あなたから見た勝率の推移。クリックでその手に移ります"
        onPointerDown={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          onSelect(Math.round(((e.clientX - rect.left) / rect.width) * n));
        }}
      >
        <path d={area} className={styles.area} />
        <line x1={0} x2={WIDTH} y1={HEIGHT / 2} y2={HEIGHT / 2} className={styles.mid} />
        <path d={line} className={styles.line} vectorEffect="non-scaling-stroke" />
        <line
          x1={x(selected)}
          x2={x(selected)}
          y1={0}
          y2={HEIGHT}
          className={styles.cursor}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <div className={styles.marks} aria-hidden>
        {plies
          .filter((p) => p.side === userSide && (p.grade === "mistake" || p.grade === "dubious"))
          .map((p) => (
            <span
              key={p.ply}
              className={p.grade === "mistake" ? styles.markCritical : styles.markCaution}
              style={{ left: `${(p.ply / n) * 100}%`, top: `${(1 - (rates[p.ply] ?? 0.5)) * 100}%` }}
            />
          ))}
      </div>
      <figcaption className={styles.caption}>
        <span>この局面のあなたの勝率</span>
        <span className="tabular">{Math.round((rates[selected] ?? 0.5) * 100)}%</span>
      </figcaption>
    </figure>
  );
}
