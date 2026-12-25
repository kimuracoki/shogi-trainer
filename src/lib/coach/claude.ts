import { bridge } from "../bridge";
import type { CoachSpeed } from "../data/types";

export type CoachCall = {
  claudePath: string;
  speed: CoachSpeed;
  system: string;
  prompt: string;
  /** 指定すると、文ではなくこの形の JSON を返させる */
  jsonSchema?: object;
  /** 長い講評など、時間をかけてよい頼み */
  thorough?: boolean;
  onText?: (textSoFar: string) => void;
  signal?: AbortSignal;
};

export type CoachReply = { text: string; structured?: unknown };

/** 速さ重視は 1 手ごとの短い指南向け。講評は速さに関わらず Sonnet で考えさせる。 */
function modelFor(call: CoachCall): { model: string; effort: string } {
  if (call.thorough) return { model: "sonnet", effort: "medium" };
  return call.speed === "fast" ? { model: "haiku", effort: "low" } : { model: "sonnet", effort: "low" };
}

/** Claude Code の stream-json 1 行を読み、文の続きか最終結果を取り出す。 */
export function readStreamLine(line: string): { delta?: string; result?: CoachReply; error?: string } {
  let event: unknown;
  try {
    event = JSON.parse(line);
  } catch {
    return {};
  }
  if (typeof event !== "object" || event === null) return {};
  const e = event as Record<string, unknown>;
  if (e.type === "stream_event") {
    const inner = e.event as { type?: string; delta?: { type?: string; text?: string } } | undefined;
    if (inner?.type === "content_block_delta" && inner.delta?.type === "text_delta" && inner.delta.text) {
      return { delta: inner.delta.text };
    }
    return {};
  }
  if (e.type === "result") {
    if (e.is_error === true || e.subtype !== "success") {
      return { error: typeof e.result === "string" ? e.result : "Claude Code が失敗しました" };
    }
    return { result: { text: typeof e.result === "string" ? e.result : "", structured: e.structured_output } };
  }
  return {};
}

let sequence = 0;

export function askCoach(call: CoachCall): Promise<CoachReply> {
  const id = `coach-${++sequence}`;
  const { model, effort } = modelFor(call);
  return new Promise((resolve, reject) => {
    let text = "";
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      unsubscribe();
      fn();
    };
    const unsubscribe = bridge().subscribe(
      id,
      (line) => {
        const read = readStreamLine(line);
        if (read.delta) {
          text += read.delta;
          call.onText?.(text);
        }
        if (read.result) {
          const reply = read.result;
          finish(() => resolve({ text: reply.text || text, structured: reply.structured }));
        }
        if (read.error) {
          const message = read.error;
          finish(() => reject(new Error(message)));
        }
      },
      (exit) => {
        finish(() => reject(new Error(explainExit(exit.code, exit.stderr))));
      },
    );
    call.signal?.addEventListener("abort", () => {
      void bridge().kill(id);
      finish(() => reject(new DOMException("取り消しました", "AbortError")));
    });
    bridge()
      .coachRun({
        id,
        claudePath: call.claudePath,
        model,
        effort,
        system: call.system,
        prompt: call.prompt,
        jsonSchema: call.jsonSchema ? JSON.stringify(call.jsonSchema) : undefined,
      })
      .catch((error: unknown) => finish(() => reject(error instanceof Error ? error : new Error(String(error)))));
  });
}

function explainExit(code: number | null, stderr: string): string {
  if (/log ?in|auth|credential/i.test(stderr)) {
    return "Claude Code にログインしていません。ターミナルで claude を一度起動してログインしてください。";
  }
  if (/limit/i.test(stderr)) return "Claude の利用上限に達しました。時間をおいてから試してください。";
  const tail = stderr.trim().split("\n").slice(-2).join(" ");
  return `Claude Code が途中で終了しました（${code ?? "不明"}）。${tail}`;
}
