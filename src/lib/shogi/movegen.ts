import { handPieceTypes, type ImmutablePosition, type Move, Square } from "tsshogi";

/** その駒をそこから動かせる合法手（成・不成の両方を含む） */
export function movesFrom(position: ImmutablePosition, from: Square): Move[] {
  const piece = position.board.at(from);
  if (!piece || piece.color !== position.color) return [];
  const moves: Move[] = [];
  for (const to of Square.all) {
    const move = position.createMove(from, to);
    if (!move) continue;
    if (position.isValidMove(move)) moves.push(move);
    const promoted = move.withPromote();
    if (!move.promote && promoted.promote && position.isValidMove(promoted)) moves.push(promoted);
  }
  return moves;
}

export function dropsOf(position: ImmutablePosition, pieceType: (typeof handPieceTypes)[number]): Move[] {
  if (position.hand(position.color).count(pieceType) === 0) return [];
  const moves: Move[] = [];
  for (const to of Square.all) {
    const move = position.createMove(pieceType, to);
    if (move && position.isValidMove(move)) moves.push(move);
  }
  return moves;
}

/** 手番側の合法手すべて。0 なら詰み（または指せる手が無い）。 */
export function legalMoves(position: ImmutablePosition): Move[] {
  const moves: Move[] = [];
  for (const square of Square.all) moves.push(...movesFrom(position, square));
  for (const pieceType of handPieceTypes) moves.push(...dropsOf(position, pieceType));
  return moves;
}
