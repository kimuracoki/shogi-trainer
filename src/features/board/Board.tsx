import { useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Color,
  handPieceTypes,
  type ImmutablePosition,
  type Move,
  type PieceType,
  promotedPieceType,
  reverseColor,
  Square,
} from "tsshogi";
import { dropsOf, movesFrom } from "../../lib/shogi/movegen";
import styles from "./Board.module.css";
import { isPromotedType, pieceChar, pieceName } from "./pieces";

export type BoardArrow = { from: Square | PieceType; to: Square };

type Props = {
  position: ImmutablePosition;
  /** 後手を下にして見る */
  flipped: boolean;
  lastMove?: Move | null;
  /** 動かせる側。null なら見るだけ */
  movableColor?: Color | null;
  onMove?: (move: Move) => void;
  /** ヒントで示す「動かす駒」 */
  hintFrom?: Square | PieceType | null;
  arrow?: BoardArrow | null;
  handLabels: { black: string; white: string };
};

const FILE_CHARS = ["９", "８", "７", "６", "５", "４", "３", "２", "１"];
const RANK_CHARS = ["一", "二", "三", "四", "五", "六", "七", "八", "九"];
/** 実物の盤のマスは縦にやや長い */
const CELL_RATIO = 1.09;
/** 盤・筋と段の数字・両方の駒台を合わせた大きさを、マスの幅の何個分で持つか */
const LAYOUT_CELLS = { width: 9.9, height: 9 * CELL_RATIO + 0.7 + 2 * 1.35 + 0.5 };

type Selection = { from: Square | PieceType; targets: Move[] } | null;

export function Board(props: Props) {
  const { position, flipped, lastMove, movableColor = null, onMove, hintFrom, arrow, handLabels } = props;
  const stageRef = useRef<HTMLDivElement>(null);
  const [cell, setCell] = useState(48);
  const [selection, setSelection] = useState<Selection>(null);
  const [promotion, setPromotion] = useState<{ plain: Move; promoted: Move } | null>(null);
  const dragging = useRef(false);

  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const { width, height } = entry.contentRect;
      setCell(Math.max(24, Math.floor(Math.min(width / LAYOUT_CELLS.width, height / LAYOUT_CELLS.height))));
    });
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  // 局面が変わったら、選んでいた駒を外す
  const sfen = position.sfen;
  const [shownSfen, setShownSfen] = useState(sfen);
  if (shownSfen !== sfen) {
    setShownSfen(sfen);
    setSelection(null);
    setPromotion(null);
  }

  const interactive = movableColor !== null && position.color === movableColor;
  const topColor = flipped ? Color.BLACK : Color.WHITE;
  const bottomColor = reverseColor(topColor);

  const squares = useMemo(() => {
    const list: Square[] = [];
    for (let row = 0; row < 9; row++) {
      for (let col = 0; col < 9; col++) {
        list.push(flipped ? new Square(col + 1, 9 - row) : new Square(9 - col, row + 1));
      }
    }
    return list;
  }, [flipped]);

  function select(from: Square | PieceType) {
    const targets = from instanceof Square ? movesFrom(position, from) : dropsOf(position, from);
    setSelection(targets.length ? { from, targets } : null);
  }

  function tryMoveTo(to: Square): boolean {
    if (!selection) return false;
    const candidates = selection.targets.filter((m) => m.to.equals(to));
    if (candidates.length === 0) return false;
    const plain = candidates.find((m) => !m.promote);
    const promoted = candidates.find((m) => m.promote);
    if (plain && promoted) {
      setPromotion({ plain, promoted });
    } else {
      const move = promoted ?? plain;
      if (move) onMove?.(move);
      setSelection(null);
    }
    return true;
  }

  function onSquarePointerDown(square: Square) {
    if (!interactive || promotion) return;
    if (tryMoveTo(square)) return;
    const piece = position.board.at(square);
    if (piece?.color === movableColor) {
      select(square);
      dragging.current = true;
    } else {
      setSelection(null);
    }
  }

  function onSquarePointerUp(square: Square) {
    if (!dragging.current) return;
    dragging.current = false;
    if (selection?.from instanceof Square && !selection.from.equals(square)) tryMoveTo(square);
  }

  const isTarget = (square: Square) => selection?.targets.some((m) => m.to.equals(square)) ?? false;
  const isSelected = (square: Square) => selection?.from instanceof Square && selection.from.equals(square);
  const isLast = (square: Square) => lastMove?.to.equals(square) ?? false;
  const isHint = (square: Square) => hintFrom instanceof Square && hintFrom.equals(square);

  const cellH = cell * CELL_RATIO;
  const boardWidth = cell * 9;
  const boardHeight = cellH * 9;

  function centerOf(square: Square) {
    const index = squares.findIndex((s) => s.equals(square));
    return { x: (index % 9) * cell + cell / 2, y: Math.floor(index / 9) * cellH + cellH / 2 };
  }

  return (
    <div ref={stageRef} className={styles.stage}>
      <div className={styles.layout} style={{ ["--cell" as string]: `${cell}px` }}>
        <Hand
          position={position}
          color={topColor}
          label={topColor === Color.BLACK ? handLabels.black : handLabels.white}
          align="start"
          interactive={interactive && movableColor === topColor}
          selected={selection && !(selection.from instanceof Square) ? selection.from : null}
          hint={hintFrom instanceof Square ? null : (hintFrom ?? null)}
          onSelect={select}
        />
        <div className={styles.boardRow}>
          <div className={styles.files} style={{ width: boardWidth }} aria-hidden>
            {(flipped ? [...FILE_CHARS].reverse() : FILE_CHARS).map((f) => (
              <span key={f}>{f}</span>
            ))}
          </div>
          <div className={styles.boardWithRanks}>
            <section className={styles.board} style={{ width: boardWidth, height: boardHeight }} aria-label="将棋盤">
              {squares.map((square) => {
                const piece = position.board.at(square);
                const classes = [
                  styles.square,
                  isLast(square) && styles.last,
                  isSelected(square) && styles.selected,
                  isHint(square) && styles.hint,
                ]
                  .filter(Boolean)
                  .join(" ");
                return (
                  <button
                    type="button"
                    key={square.index}
                    aria-label={`${square.file}${RANK_CHARS[square.rank - 1]} ${piece ? `${piece.color === Color.BLACK ? "先手" : "後手"}の${pieceName[piece.type]}` : "空き"}`}
                    className={classes}
                    style={{ width: cell, height: cellH }}
                    onPointerDown={() => onSquarePointerDown(square)}
                    onPointerUp={() => onSquarePointerUp(square)}
                  >
                    {piece && <PieceView type={piece.type} color={piece.color} upsideDown={piece.color === topColor} />}
                    {isTarget(square) && <span className={piece ? styles.captureMark : styles.targetMark} />}
                  </button>
                );
              })}
              {arrow && (
                <svg className={styles.arrowLayer} width={boardWidth} height={boardHeight} aria-hidden>
                  <defs>
                    <marker id="arrowhead" markerWidth="4" markerHeight="4" refX="2.2" refY="2" orient="auto">
                      <path d="M0,0 L4,2 L0,4 z" className={styles.arrowHead} />
                    </marker>
                  </defs>
                  {arrow.from instanceof Square ? (
                    <line
                      {...(() => {
                        const a = centerOf(arrow.from);
                        const b = centerOf(arrow.to);
                        return { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
                      })()}
                      className={styles.arrow}
                      strokeWidth={cell * 0.16}
                      markerEnd="url(#arrowhead)"
                    />
                  ) : (
                    <circle
                      {...(({ x, y }) => ({ cx: x, cy: y }))(centerOf(arrow.to))}
                      r={cell * 0.42}
                      className={styles.dropRing}
                      strokeWidth={cell * 0.08}
                    />
                  )}
                </svg>
              )}
              {promotion && (
                <PromotionChooser
                  at={centerOf(promotion.plain.to)}
                  cell={cell}
                  boardHeight={boardHeight}
                  color={promotion.plain.color}
                  plain={promotion.plain}
                  promoted={promotion.promoted}
                  upsideDown={promotion.plain.color === topColor}
                  onChoose={(move) => {
                    setPromotion(null);
                    setSelection(null);
                    if (move) onMove?.(move);
                  }}
                />
              )}
            </section>
            <div className={styles.ranks} style={{ height: boardHeight }} aria-hidden>
              {(flipped ? [...RANK_CHARS].reverse() : RANK_CHARS).map((r) => (
                <span key={r}>{r}</span>
              ))}
            </div>
          </div>
        </div>
        <Hand
          position={position}
          color={bottomColor}
          label={bottomColor === Color.BLACK ? handLabels.black : handLabels.white}
          align="end"
          interactive={interactive && movableColor === bottomColor}
          selected={selection && !(selection.from instanceof Square) ? selection.from : null}
          hint={hintFrom instanceof Square ? null : (hintFrom ?? null)}
          onSelect={select}
        />
      </div>
    </div>
  );
}

function PieceView({ type, color, upsideDown }: { type: PieceType; color: Color; upsideDown: boolean }) {
  return (
    <svg viewBox="0 0 100 110" className={`${styles.piece} ${upsideDown ? styles.upsideDown : ""}`} aria-hidden>
      <path d="M50 4 L84 18 L94 106 L6 106 L16 18 Z" className={styles.pieceBody} />
      <text
        x="50"
        y="60"
        textAnchor="middle"
        dominantBaseline="central"
        className={`${styles.pieceText} ${isPromotedType(type) ? styles.promoted : ""}`}
      >
        {pieceChar(type, color)}
      </text>
    </svg>
  );
}

type HandProps = {
  position: ImmutablePosition;
  color: Color;
  label: string;
  align: "start" | "end";
  interactive: boolean;
  selected: PieceType | null;
  hint: PieceType | null;
  onSelect: (type: PieceType) => void;
};

function Hand({ position, color, label, align, interactive, selected, hint, onSelect }: HandProps) {
  const hand = position.hand(color);
  const pieces = handPieceTypes.filter((t) => hand.count(t) > 0);
  const isTurn = position.color === color;
  return (
    <div className={`${styles.hand} ${align === "end" ? styles.handEnd : ""}`}>
      <span className={`${styles.handLabel} ${isTurn ? styles.handLabelTurn : ""}`}>
        {color === Color.BLACK ? "☗" : "☖"} {label}
      </span>
      <div className={styles.handPieces}>
        {pieces.length === 0 && <span className={styles.handEmpty}>持ち駒なし</span>}
        {pieces.map((type) => {
          const count = hand.count(type);
          const classes = [
            styles.handPiece,
            selected === type && interactive && styles.selected,
            hint === type && isTurn && styles.hint,
          ]
            .filter(Boolean)
            .join(" ");
          return (
            <button
              key={type}
              type="button"
              className={classes}
              disabled={!interactive}
              aria-label={`持ち駒の${pieceName[type]} ${count}枚`}
              onPointerDown={() => interactive && onSelect(type)}
            >
              <PieceView type={type} color={color} upsideDown={false} />
              {count > 1 && <span className={styles.handCount}>{count}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

type ChooserProps = {
  at: { x: number; y: number };
  cell: number;
  boardHeight: number;
  color: Color;
  plain: Move;
  promoted: Move;
  upsideDown: boolean;
  onChoose: (move: Move | null) => void;
};

function PromotionChooser({ at, cell, boardHeight, color, plain, promoted, upsideDown, onChoose }: ChooserProps) {
  const height = cell * CELL_RATIO * 2 + 8;
  const top = Math.min(Math.max(at.y - height / 2, 0), boardHeight - height);
  return (
    <div className={styles.chooserBackdrop} onPointerDown={() => onChoose(null)}>
      <div
        className={styles.chooser}
        role="dialog"
        aria-label="成りますか"
        style={{ left: at.x - cell / 2 - 4, top }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className={styles.chooserButton}
          onClick={() => onChoose(promoted)}
          aria-label="成る"
          ref={(el) => el?.focus()}
        >
          <PieceView type={promotedPieceType(plain.pieceType)} color={color} upsideDown={upsideDown} />
        </button>
        <button type="button" className={styles.chooserButton} onClick={() => onChoose(plain)} aria-label="成らない">
          <PieceView type={plain.pieceType} color={color} upsideDown={upsideDown} />
        </button>
      </div>
    </div>
  );
}
