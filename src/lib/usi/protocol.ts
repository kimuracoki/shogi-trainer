/** USI の score は「手番側から見た値」。詰みは手数で表される。 */
export type UsiScore = { kind: "cp"; value: number } | { kind: "mate"; plies: number };

export type PvLine = {
  multipv: number;
  depth: number;
  nodes: number;
  score: UsiScore;
  /** USI 形式の指し手（例: 7g7f） */
  pv: string[];
};

export type BestMove = { move: string; ponder?: string } | { special: "resign" | "win" };

export function parseInfo(line: string): PvLine | null {
  if (!line.startsWith("info ")) return null;
  const tokens = line.split(/\s+/);
  let multipv = 1;
  let depth = 0;
  let nodes = 0;
  let score: UsiScore | null = null;
  let pv: string[] = [];
  for (let i = 1; i < tokens.length; i++) {
    const token = tokens[i];
    const next = tokens[i + 1];
    switch (token) {
      case "multipv":
        multipv = Number(next);
        i++;
        break;
      case "depth":
        depth = Number(next);
        i++;
        break;
      case "nodes":
        nodes = Number(next);
        i++;
        break;
      case "score": {
        const kind = next;
        const value = tokens[i + 2] ?? "";
        if (kind === "cp") score = { kind: "cp", value: Number(value) };
        if (kind === "mate") score = { kind: "mate", plies: parseMate(value) };
        i += 2;
        // lowerbound / upperbound は途中経過の目安なので読み飛ばす
        if (tokens[i + 1] === "lowerbound" || tokens[i + 1] === "upperbound") i++;
        break;
      }
      case "pv":
        pv = tokens.slice(i + 1);
        i = tokens.length;
        break;
      case "string":
        return null;
    }
  }
  if (!score || pv.length === 0) return null;
  return { multipv, depth, nodes, score, pv };
}

/** "mate +" / "mate -" は手数不明の詰み。勝ち負けの向きだけ残す。 */
function parseMate(value: string): number {
  if (value === "+") return 1;
  if (value === "-") return -1;
  const n = Number(value);
  // "mate -0" は既に詰んでいる局面（手番側の負け）
  if (n === 0) return value.startsWith("-") ? -0.5 : 0.5;
  return n;
}

export function parseBestMove(line: string): BestMove | null {
  if (!line.startsWith("bestmove")) return null;
  const tokens = line.split(/\s+/);
  const move = tokens[1];
  if (!move) return null;
  if (move === "resign" || move === "win") return { special: move };
  const ponderIndex = tokens.indexOf("ponder");
  const ponder = ponderIndex > 0 ? tokens[ponderIndex + 1] : undefined;
  return ponder ? { move, ponder } : { move };
}

export type UsiOption = { name: string; type: string; default?: string };

export function parseOption(line: string): UsiOption | null {
  const match = /^option name (.+?) type (\S+)(?: default (\S*))?/.exec(line);
  if (!match?.[1] || !match[2]) return null;
  return { name: match[1], type: match[2], default: match[3] };
}
