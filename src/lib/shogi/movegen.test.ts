import { Position } from "tsshogi";
import { describe, expect, it } from "vitest";
import { legalMoves } from "./movegen";

describe("legalMoves", () => {
  it("初期局面は 30 手", () => {
    const position = Position.newBySFEN("lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1");
    expect(position && legalMoves(position)).toHaveLength(30);
  });
  it("詰んでいる局面は 0 手", () => {
    // 後手玉 1一、先手の金 1二・銀 2三（頭金で詰み）
    const position = Position.newBySFEN("8k/8G/7S1/9/9/9/9/9/4K4 w - 1");
    expect(position && legalMoves(position)).toHaveLength(0);
  });
  it("成れる手は成・不成の両方を返す", () => {
    const position = Position.newBySFEN("4k4/9/9/2P6/9/9/9/9/4K4 b - 1");
    const usi = position ? legalMoves(position).map((m) => m.usi) : [];
    expect(usi).toContain("7d7c");
    expect(usi).toContain("7d7c+");
  });
});
