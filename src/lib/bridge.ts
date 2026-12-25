import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export type ProcessExit = { code: number | null; stderr: string };

type LineHandler = (line: string) => void;
type ExitHandler = (exit: ProcessExit) => void;

export type CoachRunRequest = {
  id: string;
  claudePath: string;
  model: string;
  effort: string;
  system: string;
  prompt: string;
  jsonSchema?: string;
};

/**
 * 画面と、エンジン・Claude Code・保存先をつなぐ口。
 * Tauri の中では Rust のコマンドに、ブラウザで開いたとき（画面の撮影・開発）は見本の実装につなぐ。
 */
export type Bridge = {
  engineStart(id: string, path: string): Promise<void>;
  engineSend(id: string, line: string): Promise<void>;
  coachRun(request: CoachRunRequest): Promise<void>;
  kill(id: string): Promise<void>;
  /** 1 つのプロセスの出力を受け取る。戻り値で受け取りをやめる。 */
  subscribe(id: string, onLine: LineHandler, onExit: ExitHandler): () => void;
  findClaude(): Promise<string | null>;
  defaultEnginePath(): Promise<string | null>;
  dataRead(path: string): Promise<string | null>;
  dataWrite(path: string, text: string): Promise<void>;
  dataList(dir: string): Promise<string[]>;
  dataDir(): Promise<string>;
};

type Listener = { onLine: LineHandler; onExit: ExitHandler };

/** 出力を id ごとに配る。Tauri の実装と見本の実装で共通。 */
export class ProcessHub {
  private listeners = new Map<string, Listener>();

  subscribe(id: string, onLine: LineHandler, onExit: ExitHandler): () => void {
    this.listeners.set(id, { onLine, onExit });
    return () => {
      if (this.listeners.get(id)?.onLine === onLine) this.listeners.delete(id);
    };
  }

  line(id: string, line: string): void {
    this.listeners.get(id)?.onLine(line);
  }

  exit(id: string, exit: ProcessExit): void {
    this.listeners.get(id)?.onExit(exit);
  }
}

function createTauriBridge(): Bridge {
  const hub = new ProcessHub();
  type LinePayload = { id: string; line: string };
  type ExitPayload = { id: string; code: number | null; stderr: string };
  for (const kind of ["engine", "coach"]) {
    void listen<LinePayload>(`${kind}://line`, (e) => hub.line(e.payload.id, e.payload.line));
    void listen<ExitPayload>(`${kind}://exit`, (e) =>
      hub.exit(e.payload.id, { code: e.payload.code, stderr: e.payload.stderr }),
    );
  }
  return {
    engineStart: (id, path) => invoke("engine_start", { id, path }),
    engineSend: (id, line) => invoke("engine_send", { id, line }),
    coachRun: (request) => invoke("coach_run", { request }),
    kill: (id) => invoke("process_kill", { id }),
    subscribe: (id, onLine, onExit) => hub.subscribe(id, onLine, onExit),
    findClaude: () => invoke<string | null>("find_claude"),
    defaultEnginePath: () => invoke<string | null>("default_engine_path"),
    dataRead: (path) => invoke<string | null>("data_read", { path }),
    dataWrite: (path, text) => invoke("data_write", { path, text }),
    dataList: (dir) => invoke<string[]>("data_list", { dir }),
    dataDir: () => invoke<string>("data_dir"),
  };
}

export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

let instance: Bridge | null = null;

/** 起動時に 1 回だけ呼ぶ。見本の実装はブラウザで開いたときだけ読み込む。 */
export async function initBridge(): Promise<void> {
  if (isTauri) {
    instance = createTauriBridge();
  } else {
    const { createMockBridge } = await import("./mock/mockBridge");
    instance = createMockBridge();
  }
}

/** テストから、実装を差し替える */
export function setBridgeForTest(b: Bridge): void {
  instance = b;
}

export function bridge(): Bridge {
  if (!instance) throw new Error("initBridge() を先に呼んでください");
  return instance;
}
