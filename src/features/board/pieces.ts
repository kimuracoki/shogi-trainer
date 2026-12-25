import { Color, PieceType } from "tsshogi";

/** 駒の字。玉将は先手を「玉」、後手を「王」にする（盤面図の慣例）。成駒は一文字の略字。 */
export function pieceChar(type: PieceType, color: Color): string {
  switch (type) {
    case PieceType.KING:
      return color === Color.BLACK ? "玉" : "王";
    case PieceType.ROOK:
      return "飛";
    case PieceType.BISHOP:
      return "角";
    case PieceType.GOLD:
      return "金";
    case PieceType.SILVER:
      return "銀";
    case PieceType.KNIGHT:
      return "桂";
    case PieceType.LANCE:
      return "香";
    case PieceType.PAWN:
      return "歩";
    case PieceType.DRAGON:
      return "龍";
    case PieceType.HORSE:
      return "馬";
    case PieceType.PROM_SILVER:
      return "全";
    case PieceType.PROM_KNIGHT:
      return "圭";
    case PieceType.PROM_LANCE:
      return "杏";
    case PieceType.PROM_PAWN:
      return "と";
  }
}

export function isPromotedType(type: PieceType): boolean {
  return [
    PieceType.DRAGON,
    PieceType.HORSE,
    PieceType.PROM_SILVER,
    PieceType.PROM_KNIGHT,
    PieceType.PROM_LANCE,
    PieceType.PROM_PAWN,
  ].includes(type);
}

/** 読み上げ用の駒の名前 */
export const pieceName: Record<PieceType, string> = {
  [PieceType.KING]: "玉",
  [PieceType.ROOK]: "飛車",
  [PieceType.BISHOP]: "角",
  [PieceType.GOLD]: "金",
  [PieceType.SILVER]: "銀",
  [PieceType.KNIGHT]: "桂馬",
  [PieceType.LANCE]: "香車",
  [PieceType.PAWN]: "歩",
  [PieceType.DRAGON]: "龍",
  [PieceType.HORSE]: "馬",
  [PieceType.PROM_SILVER]: "成銀",
  [PieceType.PROM_KNIGHT]: "成桂",
  [PieceType.PROM_LANCE]: "成香",
  [PieceType.PROM_PAWN]: "と金",
};
