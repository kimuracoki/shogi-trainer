import { Record } from "tsshogi";
import { type Bridge, ProcessHub } from "../bridge";
import { legalMoves } from "../shogi/movegen";

/**
 * ブラウザで画面だけを開いたとき（開発・画面の撮影）に使う見本。
 * エンジンは合法手からそれらしく選ぶだけ、Claude は決まった文を少しずつ返すだけで、将棋の強さは無い。
 */
export function createMockBridge(): Bridge {
  const hub = new ProcessHub();
  const engines = new Map<string, { position: string; multiPV: number }>();
  const store = window.localStorage;
  const key = (path: string) => `shogi-trainer:${path}`;

  function emit(id: string, lines: string[], delayMs: number) {
    for (const [i, line] of lines.entries()) setTimeout(() => hub.line(id, line), delayMs * (i + 1));
  }

  function search(id: string) {
    const state = engines.get(id);
    if (!state) return;
    const record = Record.newByUSI(`position ${state.position}`);
    if (record instanceof Error) return;
    const moves = legalMoves(record.position);
    if (moves.length === 0) {
      emit(id, ["bestmove resign"], 50);
      return;
    }
    const picks = moves.slice(0, Math.max(1, state.multiPV)).sort(() => Math.random() - 0.5);
    const base = Math.round(Math.random() * 300 - 150);
    const infos = picks.map(
      (m, i) => `info depth 12 multipv ${i + 1} score cp ${base - i * 40} nodes 100000 pv ${m.usi}`,
    );
    emit(id, [...infos, `bestmove ${picks[0]?.usi}`], 60);
  }

  return {
    async engineStart(id) {
      engines.set(id, { position: "startpos", multiPV: 1 });
    },
    async engineSend(id, line) {
      const state = engines.get(id);
      if (!state) return;
      if (line === "usi") emit(id, ["id name 見本エンジン", "option name MultiPV type spin default 1", "usiok"], 10);
      else if (line === "isready") emit(id, ["readyok"], 10);
      else if (line.startsWith("position ")) state.position = line.slice(9);
      else if (line.startsWith("setoption name MultiPV value ")) state.multiPV = Number(line.split(" ").at(-1));
      else if (line.startsWith("go")) search(id);
    },
    async coachRun(request) {
      const text = "見本の解説です。実際のアプリでは、エンジンの読み筋をもとに Claude がこの局面の狙いを説明します。";
      const chunks = text.match(/.{1,6}/g) ?? [];
      const lines = chunks.map((c) =>
        JSON.stringify({
          type: "stream_event",
          event: { type: "content_block_delta", delta: { type: "text_delta", text: c } },
        }),
      );
      const structured = request.jsonSchema ? MOCK_SUMMARY : undefined;
      lines.push(
        JSON.stringify({
          type: "result",
          subtype: "success",
          is_error: false,
          result: text,
          structured_output: structured,
        }),
      );
      emit(request.id, lines, 40);
    },
    async kill() {},
    subscribe: (id, onLine, onExit) => hub.subscribe(id, onLine, onExit),
    async findClaude() {
      return "/mock/claude";
    },
    async defaultEnginePath() {
      return "/mock/engine";
    },
    async dataRead(path) {
      return store.getItem(key(path));
    },
    async dataWrite(path, text) {
      store.setItem(key(path), text);
    },
    async dataList(dir) {
      const prefix = key(`${dir}/`);
      return Object.keys(store)
        .filter((k) => k.startsWith(prefix))
        .map((k) => k.slice(prefix.length))
        .sort();
    },
    async dataDir() {
      return "（ブラウザの見本: localStorage）";
    },
  };
}

/** 講評と棋風メモの見本（画面の確認用。実際の内容は Claude が対局ごとに書く） */
const MOCK_SUMMARY = {
  review:
    "序盤は四間飛車から美濃囲いまで手順よく組めました。中盤で角交換のあとに飛車を浮いた手が緩く、相手に端から攻める時間を与えています。終盤は受けに回る判断が遅れました。",
  goodPoints: ["美濃囲いを早めに完成させ、玉を安全にしてから戦いを始めた", "駒得を確実に拾い、無理な攻めをしなかった"],
  improvements: ["角交換のあとは、打ち込まれる隙を先に消す", "相手の攻めが速いときは、攻め合いより先に受けを考える"],
  profile: {
    style: "振り飛車で玉を固めてから戦う、手堅い棋風です。駒得を重視し、攻めは慎重です。",
    strengths: ["囲いの組み方が安定している", "駒損をしない"],
    weaknesses: [
      {
        title: "角交換後の隙",
        detail: "角を打ち込まれる場所を残したまま駒組みを進めがち",
        pattern: "missedThreat",
        status: "improving",
        evidence: "駒取りの見落とし 最近5局 0.4回/局、その前 1.2回/局",
      },
      {
        title: "攻守の切り替え",
        detail: "相手の攻めが速いときに受けへ回るのが一手遅れる",
        pattern: "kingDanger",
        status: "persisting",
        evidence: "王手・寄せの見落とし 最近5局 0.8回/局、その前 0.8回/局",
      },
    ],
    focus: "角交換のあとは、自陣の打ち込みの隙を確かめてから次の手を考える",
    openingSuggestions: [{ name: "石田流三間飛車", reason: "囲いを固めつつ、飛車を軽くさばく形が今の棋風に合う" }],
  },
};
