import { Color, Position } from "tsshogi";
import { describe, expect, it } from "vitest";
import { detectPatterns, gameFeatures, kingGuards, materialBalance } from "./features";
import { positionsOf, recordFromUsi } from "./notation";

const START = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
const pos = (sfen: string) => {
  const p = Position.newBySFEN(sfen);
  if (!p) throw new Error(sfen);
  return p;
};
const cp = (value: number) => ({ kind: "cp", value }) as const;

describe("detectPatterns", () => {
  it("指した後に角をただで取られる手が残ったら、駒取りの見落とし", () => {
    // 角道が通った局面で、先手が角を守らずに端歩を突く → 後手は △8八角成 で角を取れる
    const before = pos("lnsgkgsnl/1r5b1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL b - 1");
    const patterns = detectPatterns({
      before,
      played: "1g1f",
      bestPv: ["8h2b+"],
      bestScore: cp(0),
      replyPv: ["2b8h+"],
      playedScore: cp(-900),
      ply: 3,
    });
    expect(patterns).toContain("missedThreat");
  });

  it("詰みがあるのに詰ませなかったら、詰みの逃し", () => {
    const before = pos("8k/9/7G1/9/9/9/9/9/4K4 b G 1");
    const patterns = detectPatterns({
      before,
      played: "5i4h",
      bestPv: ["G*1b"],
      bestScore: { kind: "mate", plies: 1 },
      replyPv: [],
      playedScore: cp(2000),
      ply: 80,
    });
    expect(patterns).toContain("missedMate");
  });

  it("玉のそばの金を玉から遠ざけたら、玉の守りを崩す", () => {
    const patterns = detectPatterns({
      before: pos(START),
      played: "6i7h",
      bestPv: ["7g7f"],
      bestScore: cp(50),
      replyPv: ["3c3d"],
      playedScore: cp(-80),
      ply: 1,
    });
    expect(patterns).toContain("weakenedKing");
  });

  it("当てはまる型が無ければ空", () => {
    const patterns = detectPatterns({
      before: pos(START),
      played: "1g1f",
      bestPv: ["7g7f"],
      bestScore: cp(50),
      replyPv: ["3c3d"],
      playedScore: cp(0),
      ply: 1,
    });
    expect(patterns).toEqual([]);
  });
});

describe("駒の損得と玉の堅さ", () => {
  it("初期局面は駒の損得 0、玉のそばの金銀は 4", () => {
    expect(materialBalance(pos(START), Color.BLACK)).toBe(0);
    expect(kingGuards(pos(START), Color.BLACK)).toBe(4);
  });
  it("相手の角を取って持ち駒にしたら、角 2 枚分の差", () => {
    expect(materialBalance(pos("lnsgkgsnl/1r7/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b B 1"), Color.BLACK)).toBe(16);
  });
});

describe("gameFeatures", () => {
  it("美濃囲いが完成した手数と、駒を取った場所を数える", () => {
    const usi = "startpos moves 7g7f 3c3d 6g6f 8c8d 2h6h 8d8e 8h7g 7a6b 5i4h 5a4b 4h3h 4b3b 3h2h 6a5b 3i3h";
    const record = recordFromUsi(usi);
    const positions = positionsOf(record);
    const moves = usi.split(" ").slice(2);
    const f = gameFeatures(positions, moves, Color.BLACK);
    expect(f.castleReadyPly).toBe(15);
    expect(f.worstMaterial).toBe(0);
  });
});
