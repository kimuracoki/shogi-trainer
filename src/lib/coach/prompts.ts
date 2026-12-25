import type { PlayerProfile, SavedGame, WeaknessStatus } from "../data/types";
import { gradeLabel, type MoveGrade } from "../shogi/evaluation";
import { type MistakePattern, patternDescription, patternLabel } from "../shogi/features";

/**
 * Claude への頼み方。将棋の判断（どの手が良いか、どう進むか）はエンジンに任せ、
 * Claude には「その読み筋が何を狙っているか」を言葉にすることだけを頼む。
 * 言葉の上手さに引きずられて、読み筋に無い変化や間違った駒の位置を書かせないため。
 */

const RULES = `守ること:
- 判断はすべて、渡されたエンジンの評価と読み筋に基づく。読み筋に無い変化や手順を作らない。
- 駒の位置や利きは、局面図で確かめてから書く。確かめられないことは書かない。
- 指し手は「７六歩」「同銀」のように書く。評価値や勝率の数字は書かない（画面に出ている）。
- 前置き・挨拶・見出し・箇条書き・Markdown を使わない。
- 生徒の課題に関わる場面では、そのことに触れる。
- 生徒に直接話しかける。生徒を「あなた」と呼び、「生徒」「生徒さん」と書かない。`;

export const statusLabel: Record<WeaknessStatus, string> = {
  new: "新しく見つかった",
  persisting: "続いている",
  improving: "直ってきた",
  resolved: "克服した",
};

export function profileBlock(profile: PlayerProfile | null): string {
  if (!profile) return "生徒について: まだ記録がありません。";
  const weaknesses = profile.weaknesses
    .map(
      (w) =>
        `・${w.title}（${statusLabel[w.status]}${w.pattern ? `、型: ${w.pattern}` : ""}）: ${w.detail}${w.evidence ? `［根拠: ${w.evidence}］` : ""}`,
    )
    .join("\n");
  return `生徒について（これまでの対局から）:
棋風: ${profile.style}
課題:
${weaknesses || "・まだありません"}
今の目標: ${profile.focus}`;
}

export function moveCoachSystem(profile: PlayerProfile | null): string {
  return `あなたは将棋の指導者です。生徒は AI と対局中です。判定と最善手は画面に出ているので、繰り返さずに「なぜそうなのか」だけを 2〜3 文、120 字以内で書きます。

${RULES}

${profileBlock(profile)}`;
}

export type PositionFacts = {
  /** 局面図（BOD） */
  diagram: string;
  /** 直前までの数手（日本語） */
  recentMoves: string;
  userSideName: "先手" | "後手";
};

function header(facts: PositionFacts): string {
  return `生徒は${facts.userSideName}です。

${facts.diagram}

直前の手順: ${facts.recentMoves || "（開始局面）"}`;
}

export type UserMoveFacts = PositionFacts & {
  played: string;
  grade: MoveGrade;
  lossPoints: number;
  bestMove: string;
  bestPv: string;
  /** 指した手に対する相手の最善の応手からの読み筋 */
  replyPv: string;
  /** コードで判定した間違いの型 */
  patterns: MistakePattern[];
  /** 型が一致した、メモにある課題の見出し */
  recurringWeakness: string | null;
};

function patternLines(f: UserMoveFacts): string {
  const lines = f.patterns.map((p) => `間違いの型: ${patternLabel[p]}（${patternDescription[p]}）`);
  if (f.recurringWeakness) lines.push(`これは生徒の課題「${f.recurringWeakness}」と同じ型の間違いです。`);
  return lines.join("\n");
}

export function userMovePrompt(f: UserMoveFacts): string {
  const isGood = f.grade === "best" || f.grade === "good";
  const task = isGood
    ? "この手が良い理由を、読み筋から一言で伝えてください。"
    : f.recurringWeakness
      ? "前にも出た課題と同じ間違いであることに触れ、この手で相手に何を許したのか、最善手は何を狙っていたのかを読み筋から説明してください。"
      : "この手で相手に何を許したのか、最善手は何を狙っていたのかを読み筋から説明してください。";
  return `${header(f)}

生徒が ${f.played} と指しました（局面図はこの手を指す前のものです）。
判定: ${gradeLabel[f.grade]}（勝率が ${f.lossPoints.toFixed(1)} ポイント下がった）
エンジンの最善手: ${f.bestMove}
最善手の読み筋: ${f.bestPv}
指した手の後に予想される進行: ${f.replyPv}
${patternLines(f)}

${task}`;
}

export type OpponentMoveFacts = PositionFacts & {
  played: string;
  /** 相手の手の後の、相手が予想している進行 */
  expectedPv: string;
  /** 生徒の最善の応手からの読み筋（答えは書かせず、気をつけることを導くため） */
  bestReplyPv: string;
  /** 生徒から見た今の形勢 */
  situation: string;
};

export function opponentMovePrompt(f: OpponentMoveFacts): string {
  return `${header(f)}

相手（AI）が ${f.played} と指しました（局面図はこの手を指した後のものです）。
相手が予想している進行: ${f.expectedPv}
生徒の最善の応手からの読み筋: ${f.bestReplyPv}
生徒から見た形勢: ${f.situation}

相手の手の狙いと、生徒が気をつけることを伝えてください。生徒が自分で考えられるよう、最善の応手そのもの（どの駒をどこへ）は書かないでください。`;
}

export type HintFacts = PositionFacts & { bestMove: string; bestPv: string; situation: string };

export function hintPrompt(f: HintFacts): string {
  return `${header(f)}

生徒の手番です。生徒はヒントを求めています。
エンジンの最善手: ${f.bestMove}
読み筋: ${f.bestPv}
生徒から見た形勢: ${f.situation}

この局面で何を目指すべきかを 1〜2 文で伝えてください。指し手そのもの（どの駒をどこへ）は書かないでください。`;
}

export function explainPrompt(f: UserMoveFacts & { moverName: string }): string {
  return `${header(f)}

振り返りです。${f.moverName}が ${f.played} と指しました（局面図はこの手を指す前のものです）。
判定: ${gradeLabel[f.grade]}（勝率が ${f.lossPoints.toFixed(1)} ポイント下がった）
エンジンの最善手: ${f.bestMove}
最善手の読み筋: ${f.bestPv}
指した手の後に予想される進行: ${f.replyPv}
${patternLines(f)}

この手の意味と、最善手との違いを 3〜4 文で解説してください。`;
}

const PATTERN_KEYS = Object.keys(patternLabel) as MistakePattern[];

export const summarySchema = {
  type: "object",
  properties: {
    review: { type: "string", description: "この対局の講評。3〜5 文。" },
    goodPoints: { type: "array", items: { type: "string" }, maxItems: 3 },
    improvements: { type: "array", items: { type: "string" }, maxItems: 3 },
    profile: {
      type: "object",
      properties: {
        style: { type: "string", description: "棋風のまとめ。2〜3 文。棋風の数字を根拠にする。" },
        strengths: { type: "array", items: { type: "string" }, maxItems: 4 },
        weaknesses: {
          type: "array",
          maxItems: 4,
          items: {
            type: "object",
            properties: {
              title: { type: "string" },
              detail: { type: "string", description: "次の対局で意識できる具体的な形で。" },
              pattern: {
                anyOf: [{ type: "string", enum: PATTERN_KEYS }, { type: "null" }],
                description: "間違いの型の集計に当たる課題なら、その型。当たらなければ null。",
              },
              status: { type: "string", enum: ["new", "persisting", "improving", "resolved"] },
              evidence: { type: "string", description: "根拠の数字（何局で何回、最近と前の比較など）。" },
            },
            required: ["title", "detail", "pattern", "status", "evidence"],
          },
        },
        focus: { type: "string", description: "次の対局で意識すること。1 文。" },
        openingSuggestions: {
          type: "array",
          maxItems: 3,
          items: {
            type: "object",
            properties: { name: { type: "string" }, reason: { type: "string" } },
            required: ["name", "reason"],
          },
        },
      },
      required: ["style", "strengths", "weaknesses", "focus", "openingSuggestions"],
    },
  },
  required: ["review", "goodPoints", "improvements", "profile"],
} as const;

export const summarySystem = `あなたは将棋の指導者です。生徒の対局の記録を何局分も見て、今回の講評を書き、生徒の棋風と課題のメモを書き直します。
生徒が対局を重ねるほど、生徒に合った指導になるようにするのがあなたの役目です。

守ること:
- 根拠は、渡されたエンジンの判定、コードで数えた数字（間違いの型、棋風の数字、戦型ごとの成績）、これまでのメモだけ。渡されていない手順や局面を作らない。
- 1 局だけで決めつけない。数字が何局分の傾向かを見て書く。
- 課題は前回のメモと突き合わせ、状況を決める。最近の回数が前より減っていれば improving、最近 5 局で一度も出ていなければ resolved、新しく目立つものは new。evidence に比べた数字を書く。
- 課題は次の対局で意識できる具体的な形で書く（「終盤が弱い」ではなく「囲いが未完成のまま角交換に応じる」など）。
- 戦法の提案は、戦型ごとの成績・局面ごとの損失・囲いの手数を根拠にし、理由を 1 文で添える。
- Markdown を使わない。`;

export function summaryPrompt(input: {
  game: SavedGame;
  mistakesText: string;
  featuresText: string;
  trendsText: string;
  gamesCount: number;
  profile: PlayerProfile | null;
}): string {
  const { game } = input;
  const resultName = { win: "勝ち", lose: "負け", draw: "引き分け" }[game.result];
  const s = game.stats;
  return `今回の対局:
生徒は${game.userSide === "black" ? "先手" : "後手"}、相手は AI（強さ ${game.level}/10）。結果: ${resultName}（${game.plies.length} 手）
生徒の戦型: ${game.strategy.own}${game.strategy.ownCastle ? `・${game.strategy.ownCastle}` : ""} ／ 相手: ${game.strategy.opponent}${game.strategy.opponentCastle ? `・${game.strategy.opponentCastle}` : ""}
平均の勝率損失（ポイント/手）: 序盤 ${s.averageLoss.opening.toFixed(1)}、中盤 ${s.averageLoss.middle.toFixed(1)}、終盤 ${s.averageLoss.endgame.toFixed(1)}
判定の数: 最善手 ${s.gradeCounts.best}、次善手 ${s.gradeCounts.good}、緩手 ${s.gradeCounts.inaccuracy}、疑問手 ${s.gradeCounts.dubious}、悪手 ${s.gradeCounts.mistake}
ヒント ${s.hintsUsed} 回、待った ${s.takebacks} 回
${input.featuresText}

大きく損をした手:
${input.mistakesText || "なし"}

これまでの ${input.gamesCount} 局（今回を含む）の集計:
${input.trendsText}

${profileBlock(input.profile)}

講評を書き、メモ（profile）を書き直してください。`;
}
