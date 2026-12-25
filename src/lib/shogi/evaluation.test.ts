import { describe, expect, it } from "vitest";
import { formatScore, judgeMove, scoreToCp, winRate } from "./evaluation";

describe("winRate", () => {
  it("0 点で 50%、正なら有利", () => {
    expect(winRate(0)).toBe(0.5);
    expect(winRate(600)).toBeCloseTo(0.731, 3);
    expect(winRate(-600)).toBeCloseTo(0.269, 3);
  });
});

describe("judgeMove", () => {
  it("最善手と同じなら損失にかかわらず最善手", () => {
    expect(judgeMove(100, 60, true).grade).toBe("best");
  });
  it("互角からの 300 点の損は悪手", () => {
    const verdict = judgeMove(0, -300, false);
    expect(verdict.lossPoints).toBeCloseTo(12.2, 1);
    expect(verdict.grade).toBe("mistake");
  });
  it("大差の局面での同じ 300 点の損は緩手どまり", () => {
    expect(judgeMove(3000, 2700, false).grade).toBe("best");
    expect(judgeMove(1500, 1200, false).grade).toBe("inaccuracy");
  });
  it("境目の段階をたどる", () => {
    expect(judgeMove(0, -10, false).grade).toBe("best");
    expect(judgeMove(0, -40, false).grade).toBe("good");
    expect(judgeMove(0, -100, false).grade).toBe("inaccuracy");
    expect(judgeMove(0, -180, false).grade).toBe("dubious");
  });
});

describe("scoreToCp / formatScore", () => {
  it("詰みは短いほど大きい", () => {
    expect(scoreToCp({ kind: "mate", plies: 3 })).toBeGreaterThan(scoreToCp({ kind: "mate", plies: 9 }));
    expect(scoreToCp({ kind: "mate", plies: -3 })).toBeLessThan(-20_000);
  });
  it("詰みと評価値を日本語で出す", () => {
    expect(formatScore({ kind: "mate", plies: 5 })).toBe("5手詰みあり");
    expect(formatScore({ kind: "mate", plies: -0.5 })).toBe("詰まされる");
    expect(formatScore({ kind: "cp", value: 120 })).toBe("+120");
  });
});
