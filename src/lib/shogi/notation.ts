import { exportBOD, formatMove, type ImmutablePosition, type Move, Record } from "tsshogi";

export function recordFromUsi(usi: string): Record {
  const record = Record.newByUSI(usi.startsWith("position ") ? usi : `position ${usi}`);
  if (record instanceof Error) throw new Error(`棋譜を読めません: ${record.message}`);
  return record;
}

/** USI の指し手の列を「▲２六歩 △８四歩 …」に直す。途中で指せない手があればそこで止める。 */
export function pvToJapanese(position: ImmutablePosition, usiMoves: string[], limit = 8): string {
  const pos = position.clone();
  const parts: string[] = [];
  let last: Move | undefined;
  for (const usi of usiMoves.slice(0, limit)) {
    const move = pos.createMoveByUSI(usi);
    if (!move || !pos.isValidMove(move)) break;
    parts.push(formatMove(pos, move, { lastMove: last }));
    pos.doMove(move);
    last = move;
  }
  return parts.join(" ");
}

export function moveToJapanese(position: ImmutablePosition, usi: string, lastMove?: Move): string {
  const move = position.createMoveByUSI(usi);
  return move ? formatMove(position, move, { lastMove }) : usi;
}

/** 開始局面から ply 手目まで進めた局面図（BOD 形式）。Claude に盤面を正確に渡すために使う。 */
export function boardDiagramAt(usi: string, ply: number): string {
  const record = recordFromUsi(usi);
  record.goto(ply);
  return exportBOD(record).trim();
}

/** 開始局面から ply 手目までの局面の列 */
export function positionsOf(record: Record): ImmutablePosition[] {
  const current = record.current.ply;
  record.goto(0);
  const positions: ImmutablePosition[] = [record.position.clone()];
  while (record.goForward()) positions.push(record.position.clone());
  record.goto(current);
  return positions;
}
