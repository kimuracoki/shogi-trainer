import type { GameListItem } from "./types";

export type OpeningRecord = { name: string; win: number; lose: number; draw: number };

/** 自分の戦型ごとの勝ち負け。対局数の多い順 */
export function openingRecords(games: Pick<GameListItem, "strategy" | "result">[]): OpeningRecord[] {
  const map = new Map<string, OpeningRecord>();
  for (const g of games) {
    const entry = map.get(g.strategy.own) ?? { name: g.strategy.own, win: 0, lose: 0, draw: 0 };
    entry[g.result]++;
    map.set(g.strategy.own, entry);
  }
  return [...map.values()].sort((a, b) => b.win + b.lose + b.draw - (a.win + a.lose + a.draw));
}
