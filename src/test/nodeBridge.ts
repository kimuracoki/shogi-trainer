import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { type Bridge, ProcessHub } from "../lib/bridge";

/** 結合テスト用。Rust の代わりに Node で子プロセスを動かす（引数は src-tauri/src/lib.rs の coach_run と同じ） */
export function createNodeBridge(): Bridge {
  const hub = new ProcessHub();
  const children = new Map<string, ChildProcessWithoutNullStreams>();
  const data = new Map<string, string>();

  function start(id: string, program: string, args: string[], cwd: string) {
    const child = spawn(program, args, { cwd });
    children.set(id, child);
    createInterface({ input: child.stdout }).on("line", (line) => hub.line(id, line));
    let stderr = "";
    child.stderr.on("data", (d) => {
      stderr += String(d);
    });
    child.on("exit", (code) => {
      children.delete(id);
      hub.exit(id, { code, stderr });
    });
    return child;
  }

  return {
    async engineStart(id, path) {
      start(id, path, [], path.replace(/\/[^/]+$/, ""));
    },
    async engineSend(id, line) {
      children.get(id)?.stdin.write(`${line}\n`);
    },
    async coachRun(r) {
      const args = [
        "-p",
        "--output-format",
        "stream-json",
        "--include-partial-messages",
        "--verbose",
        "--tools",
        "",
        "--no-session-persistence",
        "--setting-sources",
        "",
        "--strict-mcp-config",
        "--disable-slash-commands",
        "--model",
        r.model,
        "--effort",
        r.effort,
        "--system-prompt",
        r.system,
      ];
      if (r.jsonSchema) args.push("--json-schema", r.jsonSchema);
      const child = start(r.id, r.claudePath, args, "/tmp");
      child.stdin.end(`${r.prompt}\n`);
    },
    async kill(id) {
      children.get(id)?.kill();
    },
    subscribe: (id, onLine, onExit) => hub.subscribe(id, onLine, onExit),
    async findClaude() {
      return null;
    },
    async defaultEnginePath() {
      return null;
    },
    async dataRead(path) {
      return data.get(path) ?? null;
    },
    async dataWrite(path, text) {
      data.set(path, text);
    },
    async dataList() {
      return [];
    },
    async dataDir() {
      return "(memory)";
    },
  };
}
