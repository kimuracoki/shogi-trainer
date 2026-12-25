import { Color, type ImmutablePosition, PieceType, Square } from "tsshogi";

/**
 * 戦型と囲いを、駒の位置の決まった形から判定する。
 * 判定はすべて先手から見た座標で書き、後手は盤を 180 度回して同じ表で調べる。
 */

type Placement = { type: PieceType; file: number; rank: number };
type CastlePattern = { name: string; pieces: Placement[] };

const k = (file: number, rank: number): Placement => ({ type: PieceType.KING, file, rank });
const g = (file: number, rank: number): Placement => ({ type: PieceType.GOLD, file, rank });
const s = (file: number, rank: number): Placement => ({ type: PieceType.SILVER, file, rank });

/** 上ほど完成した形。最初に当てはまったものを採る。 */
const CASTLES: CastlePattern[] = [
  { name: "居飛車穴熊", pieces: [k(9, 9), s(8, 8), g(7, 9)] },
  { name: "振り飛車穴熊", pieces: [k(1, 9), s(2, 8), g(3, 9)] },
  { name: "銀冠", pieces: [k(2, 8), s(2, 7), g(3, 8)] },
  { name: "高美濃囲い", pieces: [k(2, 8), s(3, 8), g(4, 7), g(4, 9)] },
  { name: "本美濃囲い", pieces: [k(2, 8), s(3, 8), g(4, 9), g(5, 8)] },
  { name: "片美濃囲い", pieces: [k(2, 8), s(3, 8), g(4, 9)] },
  { name: "金矢倉", pieces: [k(8, 8), s(7, 7), g(7, 8), g(6, 7)] },
  { name: "銀矢倉", pieces: [k(8, 8), s(7, 7), g(7, 8), s(6, 7)] },
  { name: "左美濃", pieces: [k(8, 8), s(7, 8), g(6, 9)] },
  { name: "elmo囲い", pieces: [k(7, 8), s(7, 9), g(5, 8)] },
  { name: "舟囲い", pieces: [k(7, 8), g(5, 8), g(6, 9)] },
  { name: "金無双", pieces: [k(2, 8), g(4, 8), g(3, 8)] },
  { name: "居玉", pieces: [k(5, 9)] },
];

function toBlackView(color: Color, square: Square): { file: number; rank: number } {
  return color === Color.BLACK ? square : { file: 10 - square.file, rank: 10 - square.rank };
}

function at(position: ImmutablePosition, color: Color, p: Placement): boolean {
  const square = color === Color.BLACK ? new Square(p.file, p.rank) : new Square(10 - p.file, 10 - p.rank);
  const piece = position.board.at(square);
  return piece?.color === color && piece.type === p.type;
}

export function detectCastle(position: ImmutablePosition, color: Color): string | null {
  return CASTLES.find((c) => c.pieces.every((p) => at(position, color, p)))?.name ?? null;
}

const FURIBISHA_BY_FILE: Record<number, string> = {
  5: "中飛車",
  6: "四間飛車",
  7: "三間飛車",
  8: "向かい飛車",
};

function rookFile(position: ImmutablePosition, color: Color): number | null {
  for (const square of position.board.listNonEmptySquares()) {
    const piece = position.board.at(square);
    if (piece?.color === color && piece.type === PieceType.ROOK) return toBlackView(color, square).file;
  }
  return null;
}

export type StrategyReport = {
  /** 例: 「四間飛車」「居飛車」 */
  opening: string;
  /** 序盤のうちに組んだ囲い。組まなかったときは null */
  castle: string | null;
};

/** 序盤とみなす手数。これより後の駒の動きは戦型の判定に使わない。 */
const OPENING_PLIES = 50;

/**
 * @param positions 開始局面から 1 手ずつ進めた局面の列（先頭が開始局面）
 */
export function detectStrategy(positions: ImmutablePosition[], color: Color): StrategyReport {
  const opening = positions.slice(0, OPENING_PLIES + 1);
  let furibisha: string | null = null;
  let streakFile: number | null = null;
  let streak = 0;
  // 飛車が同じ筋に 3 局面続けて留まったら、そこに振ったとみなす（通り道の筋を拾わないため）
  for (const position of opening) {
    const file = rookFile(position, color);
    streak = file !== null && file === streakFile ? streak + 1 : 1;
    streakFile = file;
    if (file !== null && FURIBISHA_BY_FILE[file] && streak >= 3) {
      furibisha = FURIBISHA_BY_FILE[file] ?? null;
      break;
    }
  }

  let castle: string | null = null;
  for (const position of opening) {
    const found = detectCastle(position, color);
    if (found && found !== "居玉") castle = found;
  }
  if (!castle && opening.length > 20) {
    const last = opening[opening.length - 1];
    if (last && detectCastle(last, color) === "居玉") castle = "居玉";
  }
  return { opening: furibisha ?? "居飛車", castle };
}

/** 両者の戦型から、対局の形の呼び名（相居飛車・対抗形・相振り飛車）を作る。 */
export function matchupName(own: string, opponent: string): string {
  const ownFuri = own !== "居飛車";
  const oppFuri = opponent !== "居飛車";
  if (ownFuri && oppFuri) return "相振り飛車";
  if (ownFuri || oppFuri) return "対抗形";
  return "相居飛車";
}
