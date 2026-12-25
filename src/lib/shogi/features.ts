import { Color, type ImmutablePosition, PieceType, Square } from "tsshogi";
import type { UsiScore } from "../usi/protocol";
import { detectCastle } from "./strategy";

/**
 * 棋風と間違いの型を、盤面とエンジンの読みからコードで取り出す。
 * Claude に盤面から推測させず、数えられるものは数えてから渡すため。
 */

/** 間違いの型。局をまたいで数え、課題が直ってきたかを追う単位にする */
export type MistakePattern =
  "missedThreat" | "kingDanger" | "missedCapture" | "missedMate" | "weakenedKing" | "hastyAttack";

export const patternLabel: Record<MistakePattern, string> = {
  missedThreat: "駒取りの見落とし",
  kingDanger: "王手・寄せの見落とし",
  missedCapture: "取れる駒の見逃し",
  missedMate: "詰みの逃し",
  weakenedKing: "玉の守りを崩す",
  hastyAttack: "囲いが未完成のまま仕掛ける",
};

export const patternDescription: Record<MistakePattern, string> = {
  missedThreat: "指した後、相手に銀以上の駒をただで取られる手が残った",
  kingDanger: "指した後、相手に王手や詰みにつながる手が残った",
  missedCapture: "最善手は銀以上の駒を取る手だったのに、取らなかった",
  missedMate: "詰みがあったのに、詰ませに行かなかった",
  weakenedKing: "玉のそばの金銀を、玉から遠ざけた",
  hastyAttack: "囲いを組む前に駒をぶつけた",
};

const VALUE: Record<PieceType, number> = {
  [PieceType.PAWN]: 1,
  [PieceType.LANCE]: 3,
  [PieceType.KNIGHT]: 4,
  [PieceType.SILVER]: 5,
  [PieceType.GOLD]: 6,
  [PieceType.BISHOP]: 8,
  [PieceType.ROOK]: 10,
  [PieceType.KING]: 0,
  [PieceType.PROM_PAWN]: 6,
  [PieceType.PROM_LANCE]: 6,
  [PieceType.PROM_KNIGHT]: 6,
  [PieceType.PROM_SILVER]: 6,
  [PieceType.HORSE]: 10,
  [PieceType.DRAGON]: 12,
};

/** これ以上の価値の駒（銀以上）の取り合いを「大きい」とみなす */
const BIG_PIECE = 5;

function distance(a: Square, b: Square): number {
  return Math.max(Math.abs(a.file - b.file), Math.abs(a.rank - b.rank));
}

function capturedValue(position: ImmutablePosition, usi: string | undefined): number {
  if (!usi) return 0;
  const move = position.createMoveByUSI(usi);
  return move?.capturedPieceType ? VALUE[move.capturedPieceType] : 0;
}

function givesCheck(position: ImmutablePosition, usi: string | undefined): boolean {
  if (!usi) return false;
  const move = position.createMoveByUSI(usi);
  if (!move || !position.isValidMove(move)) return false;
  const next = position.clone();
  next.doMove(move);
  return next.checked;
}

export type PatternInput = {
  /** 指す前の局面（生徒の手番） */
  before: ImmutablePosition;
  played: string;
  bestPv: string[];
  bestScore: UsiScore;
  /** 指した後の局面での、相手の最善の読み筋 */
  replyPv: string[];
  playedScore: UsiScore;
  ply: number;
};

/** 損をした手が、どの型の間違いかを返す（当てはまらなければ空） */
export function detectPatterns(input: PatternInput): MistakePattern[] {
  const { before, played, bestPv, bestScore, replyPv, playedScore, ply } = input;
  const move = before.createMoveByUSI(played);
  if (!move) return [];
  const after = before.clone();
  after.doMove(move);
  const patterns: MistakePattern[] = [];

  if (bestScore.kind === "mate" && bestScore.plies > 0 && !(playedScore.kind === "mate" && playedScore.plies > 0)) {
    patterns.push("missedMate");
  }
  if ((playedScore.kind === "mate" && playedScore.plies < 0) || givesCheck(after, replyPv[0])) {
    patterns.push("kingDanger");
  } else if (capturedValue(after, replyPv[0]) >= BIG_PIECE) {
    patterns.push("missedThreat");
  }
  if (capturedValue(before, bestPv[0]) >= BIG_PIECE && !move.capturedPieceType) {
    patterns.push("missedCapture");
  }

  const king = before.board.findKing(before.color);
  if (king && move.from instanceof Square) {
    const type = move.pieceType;
    const guard = type === PieceType.GOLD || type === PieceType.SILVER;
    if (guard && distance(move.from, king) <= 1 && distance(move.to, king) > distance(move.from, king)) {
      patterns.push("weakenedKing");
    }
  }

  const castle = detectCastle(before, before.color);
  if (ply <= 60 && move.capturedPieceType && (castle === null || castle === "居玉")) {
    patterns.push("hastyAttack");
  }
  return patterns;
}

/** 駒の損得（color から見て）。盤上と持ち駒の価値の差 */
export function materialBalance(position: ImmutablePosition, color: Color): number {
  let total = 0;
  for (const square of position.board.listNonEmptySquares()) {
    const piece = position.board.at(square);
    if (piece) total += piece.color === color ? VALUE[piece.type] : -VALUE[piece.type];
  }
  for (const c of [Color.BLACK, Color.WHITE]) {
    for (const { type, count } of position.hand(c).counts) {
      total += (c === color ? 1 : -1) * VALUE[type] * count;
    }
  }
  return total;
}

/** 玉から 2 マス以内にいる自分の金銀の数（玉の堅さのめやす） */
export function kingGuards(position: ImmutablePosition, color: Color): number {
  const king = position.board.findKing(color);
  if (!king) return 0;
  let count = 0;
  for (const square of position.board.listNonEmptySquares()) {
    const piece = position.board.at(square);
    if (piece?.color !== color) continue;
    if (piece.type !== PieceType.GOLD && piece.type !== PieceType.SILVER) continue;
    if (distance(square, king) <= 2) count++;
  }
  return count;
}

export type GameFeatures = {
  /** 囲いが最初に完成した手数（組まなかったら null） */
  castleReadyPly: number | null;
  /** 銀以上の駒が初めて取られた手数（仕掛けのめやす。無ければ null） */
  firstBigCapturePly: number | null;
  /** 中盤（41〜90 手）の、玉のそばの金銀の平均数 */
  middleKingGuards: number | null;
  /** 序盤の終わり（40 手）と中盤の終わり（90 手）の駒の損得 */
  materialAt40: number | null;
  materialAt90: number | null;
  /** 対局中に最も駒損した量（0 以下） */
  worstMaterial: number;
  /** 自分が駒を取った・成った・打った場所の筋の分布（自分から見て右・中央・左） */
  activity: { right: number; center: number; left: number };
};

/**
 * @param positions 開始局面から 1 手ずつ進めた局面（先頭が開始局面）
 * @param moves 指し手（USI）。positions[i] で moves[i] を指すと positions[i+1]
 */
export function gameFeatures(positions: ImmutablePosition[], moves: string[], color: Color): GameFeatures {
  let castleReadyPly: number | null = null;
  let firstBigCapturePly: number | null = null;
  let worstMaterial = 0;
  const guards: number[] = [];
  const activity = { right: 0, center: 0, left: 0 };

  positions.forEach((position, ply) => {
    if (castleReadyPly === null && ply <= 60) {
      const castle = detectCastle(position, color);
      if (castle && castle !== "居玉") castleReadyPly = ply;
    }
    worstMaterial = Math.min(worstMaterial, materialBalance(position, color));
    if (ply >= 41 && ply <= 90) guards.push(kingGuards(position, color));
  });

  moves.forEach((usi, index) => {
    const position = positions[index];
    const move = position?.createMoveByUSI(usi);
    if (!position || !move) return;
    if (firstBigCapturePly === null && move.capturedPieceType && VALUE[move.capturedPieceType] >= BIG_PIECE) {
      firstBigCapturePly = index + 1;
    }
    if (move.color !== color) return;
    if (!(move.capturedPieceType || move.promote || !(move.from instanceof Square))) return;
    const file = color === Color.BLACK ? move.to.file : 10 - move.to.file;
    if (file <= 3) activity.right++;
    else if (file <= 6) activity.center++;
    else activity.left++;
  });

  const at = (ply: number) => {
    const p = positions[ply];
    return p ? materialBalance(p, color) : null;
  };
  return {
    castleReadyPly,
    firstBigCapturePly,
    middleKingGuards: guards.length ? guards.reduce((a, b) => a + b, 0) / guards.length : null,
    materialAt40: at(40),
    materialAt90: at(90),
    worstMaterial,
    activity,
  };
}
