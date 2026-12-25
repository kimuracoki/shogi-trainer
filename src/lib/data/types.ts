import type { MoveGrade } from "../shogi/evaluation";
import type { GameFeatures, MistakePattern } from "../shogi/features";
import type { UsiScore } from "../usi/protocol";

export type Side = "black" | "white";
export type CoachMode = "guided" | "practice";
export type GameResult = "win" | "lose" | "draw";
export type EndReason = "resign" | "mate" | "repetition" | "perpetualCheck" | "enteringKing" | "abort";

/** 1 手ごとの検討結果。手番側から見た値で持つ。 */
export type PlyAnalysis = {
  /** 何手目か（1 始まり） */
  ply: number;
  side: Side;
  /** USI 形式の指した手 */
  move: string;
  /** 日本語の表記（例: ▲７六歩） */
  notation: string;
  /** 指す前の局面の最善の評価（指す側から見る） */
  bestScore: UsiScore;
  bestMove: string;
  bestPv: string[];
  /** 指した後の評価（指した側から見る） */
  playedScore: UsiScore;
  grade: MoveGrade;
  lossPoints: number;
  /** 損をした手の、間違いの型（生徒の手だけ） */
  patterns: MistakePattern[];
  /** 対局中・振り返りで書かれた指南の文 */
  comment?: string;
};

export type GameStats = {
  hintsUsed: number;
  takebacks: number;
  /** 序盤・中盤・終盤それぞれの、自分の手の平均の勝率損失 */
  averageLoss: { opening: number; middle: number; endgame: number };
  gradeCounts: Record<MoveGrade, number>;
  /** 疑問手・悪手になった自分の手の、間違いの型ごとの数 */
  patternCounts: Partial<Record<MistakePattern, number>>;
};

export type GameSummary = {
  /** 講評の本文 */
  review: string;
  goodPoints: string[];
  improvements: string[];
};

export type SavedGame = {
  version: 2;
  id: string;
  startedAt: string;
  endedAt: string;
  userSide: Side;
  level: number;
  mode: CoachMode;
  result: GameResult;
  endReason: EndReason;
  /** "startpos moves ..." の形の棋譜 */
  usi: string;
  plies: PlyAnalysis[];
  stats: GameStats;
  strategy: { own: string; opponent: string; ownCastle: string | null; opponentCastle: string | null };
  features: GameFeatures;
  summary?: GameSummary;
};

export type GameListItem = Pick<
  SavedGame,
  "id" | "startedAt" | "userSide" | "level" | "mode" | "result" | "endReason" | "strategy" | "stats" | "features"
> & { plyCount: number };

/** 対局を重ねるごとにコーチが書き直す、本人の棋風と課題のメモ */
export type PlayerProfile = {
  version: 2;
  updatedAt: string;
  gamesConsidered: number;
  /** 棋風のまとめ（2〜3 文） */
  style: string;
  strengths: string[];
  weaknesses: Weakness[];
  /** 次の対局で意識すること */
  focus: string;
  openingSuggestions: { name: string; reason: string }[];
};

export type WeaknessStatus = "new" | "persisting" | "improving" | "resolved";

export type Weakness = {
  title: string;
  detail: string;
  /** コードで数えられる間違いの型に当たるとき、その型（対局中にこの型の手を指したら、課題として指摘する） */
  pattern: MistakePattern | null;
  status: WeaknessStatus;
  /** 根拠（何局で何回、など） */
  evidence: string;
};

export type Theme = "system" | "light" | "dark";
export type CoachSpeed = "fast" | "balanced";

export type Settings = {
  version: 1;
  enginePath: string | null;
  engineThreads: number;
  engineHashMb: number;
  claudePath: string | null;
  coachSpeed: CoachSpeed;
  theme: Theme;
  lastGame: { userSide: Side | "random"; level: number; mode: CoachMode };
};
