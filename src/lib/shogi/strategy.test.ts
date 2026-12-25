import { Color, type ImmutablePosition, Record } from "tsshogi";
import { describe, expect, it } from "vitest";
import { detectStrategy, matchupName } from "./strategy";

function positionsOf(usi: string): ImmutablePosition[] {
  const record = Record.newByUSI(usi);
  if (record instanceof Error) throw record;
  record.goto(0);
  const positions: ImmutablePosition[] = [record.position.clone()];
  while (record.goForward()) positions.push(record.position.clone());
  return positions;
}

describe("detectStrategy", () => {
  it("先手の四間飛車・片美濃と、後手の居飛車・舟囲いを見分ける", () => {
    const positions = positionsOf(
      "position startpos moves 7g7f 3c3d 6g6f 8c8d 2h6h 8d8e 8h7g 7a6b 5i4h 5a4b 4h3h 4b3b 3h2h 6a5b 3i3h 5c5d 4i4h",
    );
    expect(detectStrategy(positions, Color.BLACK)).toEqual({ opening: "四間飛車", castle: "片美濃囲い" });
    expect(detectStrategy(positions, Color.WHITE).opening).toBe("居飛車");
  });

  it("飛車が通り過ぎただけの筋は戦型にしない", () => {
    const positions = positionsOf("position startpos moves 7g7f 3c3d 2h5h 4a3b 5h7h 5a4b 7h7g");
    expect(detectStrategy(positions, Color.BLACK).opening).not.toBe("中飛車");
  });
});

describe("matchupName", () => {
  it("組み合わせの呼び名", () => {
    expect(matchupName("四間飛車", "居飛車")).toBe("対抗形");
    expect(matchupName("居飛車", "居飛車")).toBe("相居飛車");
    expect(matchupName("三間飛車", "向かい飛車")).toBe("相振り飛車");
  });
});
