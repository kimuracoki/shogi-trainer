import { describe, expect, it } from "vitest";
import { parseBestMove, parseInfo, parseOption } from "./protocol";

describe("parseInfo", () => {
  it("multipv と評価値と読み筋を読む", () => {
    const line = "info depth 10 seldepth 13 score cp -97 multipv 2 nodes 232219 nps 5529023 time 42 pv 3c3d 2g2f 8c8d";
    expect(parseInfo(line)).toEqual({
      multipv: 2,
      depth: 10,
      nodes: 232219,
      score: { kind: "cp", value: -97 },
      pv: ["3c3d", "2g2f", "8c8d"],
    });
  });

  it("詰みの手数を読み、lowerbound を読み飛ばす", () => {
    const info = parseInfo("info depth 5 score mate 7 lowerbound nodes 10 pv 2b3c+");
    expect(info?.score).toEqual({ kind: "mate", plies: 7 });
    expect(info?.pv).toEqual(["2b3c+"]);
  });

  it("mate -0 は詰まされている向きにする", () => {
    expect(parseInfo("info depth 1 score mate -0 pv resign")?.score).toEqual({ kind: "mate", plies: -0.5 });
  });

  it("info string や読み筋の無い行は無視する", () => {
    expect(parseInfo("info string loading eval")).toBeNull();
    expect(parseInfo("info depth 3 nodes 100")).toBeNull();
    expect(parseInfo("bestmove 7g7f")).toBeNull();
  });
});

describe("parseBestMove", () => {
  it("指し手と ponder を読む", () => {
    expect(parseBestMove("bestmove 3c3d ponder 2g2f")).toEqual({ move: "3c3d", ponder: "2g2f" });
    expect(parseBestMove("bestmove 7g7f")).toEqual({ move: "7g7f" });
  });
  it("投了と入玉宣言を区別する", () => {
    expect(parseBestMove("bestmove resign")).toEqual({ special: "resign" });
    expect(parseBestMove("bestmove win")).toEqual({ special: "win" });
  });
});

describe("parseOption", () => {
  it("空白を含む名前と既定値を読む", () => {
    expect(parseOption("option name USI_Hash type spin default 1024 min 1 max 33554432")).toEqual({
      name: "USI_Hash",
      type: "spin",
      default: "1024",
    });
  });
});
