import { bridge } from "../bridge";
import { type BestMove, type PvLine, parseBestMove, parseInfo, parseOption, type UsiOption } from "./protocol";

export type SearchLimit = { nodes: number } | { movetimeMs: number };

export type SearchRequest = {
  /** "position" の後ろに続く部分（例: "startpos moves 7g7f 3c3d"） */
  position: string;
  limit: SearchLimit;
  multiPV: number;
  onUpdate?: (lines: PvLine[]) => void;
};

export type SearchResult = {
  bestMove: BestMove;
  /** multipv の番号順。先頭が最善。 */
  lines: PvLine[];
};

type Pending = {
  request: SearchRequest;
  resolve: (result: SearchResult) => void;
  reject: (error: Error) => void;
};

/**
 * USI エンジン 1 つを動かす。探索は 1 度に 1 つで、新しい探索を頼むと今の探索を止めてから始める
 * （USI では bestmove を受け取るまで次の position を送れないため）。
 */
export class UsiEngine {
  private lines = new Map<number, PvLine>();
  private current: Pending | null = null;
  private queued: Pending | null = null;
  private waiters: { match: (line: string) => boolean; resolve: () => void; reject: (e: Error) => void }[] = [];
  private unsubscribe: (() => void) | null = null;
  private exited: string | null = null;
  options: UsiOption[] = [];
  name = "";

  constructor(
    readonly id: string,
    private readonly path: string,
  ) {}

  async start(settings: Record<string, string | number>): Promise<void> {
    this.unsubscribe = bridge().subscribe(
      this.id,
      (line) => this.onLine(line),
      (exit) => this.onExit(exit.stderr || `終了コード ${exit.code ?? "不明"}`),
    );
    await bridge().engineStart(this.id, this.path);
    const usiOk = this.waitFor((l) => l === "usiok");
    await this.send("usi");
    await usiOk;
    for (const [name, value] of Object.entries(settings)) {
      if (this.options.some((o) => o.name === name)) {
        await this.send(`setoption name ${name} value ${value}`);
      }
    }
    const ready = this.waitFor((l) => l === "readyok");
    await this.send("isready");
    await ready;
    await this.send("usinewgame");
  }

  search(request: SearchRequest): Promise<SearchResult> {
    return new Promise((resolve, reject) => {
      if (this.exited) {
        reject(new Error(`エンジンが止まっています: ${this.exited}`));
        return;
      }
      const pending = { request, resolve, reject };
      if (this.current) {
        this.queued?.reject(new SearchCancelled());
        this.queued = pending;
        void this.send("stop");
      } else {
        void this.begin(pending);
      }
    });
  }

  /** 今の探索を止める。止めた探索も、そこまでの結果で解決する。 */
  async stop(): Promise<void> {
    this.queued?.reject(new SearchCancelled());
    this.queued = null;
    if (this.current) await this.send("stop");
  }

  async quit(): Promise<void> {
    this.unsubscribe?.();
    if (!this.exited) {
      await this.send("quit").catch(() => undefined);
      await bridge()
        .kill(this.id)
        .catch(() => undefined);
    }
  }

  private async begin(pending: Pending): Promise<void> {
    this.current = pending;
    this.lines.clear();
    const { request } = pending;
    const go = "nodes" in request.limit ? `go nodes ${request.limit.nodes}` : `go movetime ${request.limit.movetimeMs}`;
    try {
      await this.send(`setoption name MultiPV value ${request.multiPV}`);
      await this.send(`position ${request.position}`);
      await this.send(go);
    } catch (error) {
      this.current = null;
      pending.reject(error instanceof Error ? error : new Error(String(error)));
    }
  }

  private onLine(line: string): void {
    const option = parseOption(line);
    if (option) this.options.push(option);
    if (line.startsWith("id name ")) this.name = line.slice(8);

    const info = parseInfo(line);
    if (info && this.current) {
      // 新しい深さの 1 番目が来たら、それより浅い候補は古いので捨てる
      if (info.multipv === 1) {
        for (const [k, v] of this.lines) if (v.depth < info.depth && k !== 1) this.lines.delete(k);
      }
      this.lines.set(info.multipv, info);
      this.current.request.onUpdate?.(this.sortedLines());
    }

    const best = parseBestMove(line);
    if (best && this.current) {
      const done = this.current;
      this.current = null;
      done.resolve({ bestMove: best, lines: this.sortedLines() });
      const next = this.queued;
      this.queued = null;
      if (next) void this.begin(next);
    }

    this.waiters = this.waiters.filter((w) => {
      if (!w.match(line)) return true;
      w.resolve();
      return false;
    });
  }

  private onExit(reason: string): void {
    this.exited = reason;
    const error = new Error(`エンジンが止まりました: ${reason}`);
    this.current?.reject(error);
    this.queued?.reject(error);
    this.current = null;
    this.queued = null;
    for (const w of this.waiters) w.reject(error);
    this.waiters = [];
  }

  private sortedLines(): PvLine[] {
    return [...this.lines.values()].sort((a, b) => a.multipv - b.multipv);
  }

  private waitFor(match: (line: string) => boolean, timeoutMs = 30_000): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("エンジンが応答しません")), timeoutMs);
      this.waiters.push({
        match,
        resolve: () => {
          clearTimeout(timer);
          resolve();
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
    });
  }

  private send(line: string): Promise<void> {
    return bridge().engineSend(this.id, line);
  }
}

export class SearchCancelled extends Error {
  constructor() {
    super("探索を取り消しました");
  }
}
