use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::path::Path;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::Mutex;
use std::thread;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, Runtime};

/// 子プロセスの標準出力を 1 行ずつイベントとして画面に流す。
/// 将棋エンジン（USI）と Claude Code の CLI の両方がこれを使う。
#[derive(Default)]
pub struct ProcessTable {
    children: Mutex<HashMap<String, Running>>,
}

struct Running {
    child: Child,
    stdin: Option<ChildStdin>,
}

#[derive(Clone, Serialize)]
struct LineEvent<'a> {
    id: &'a str,
    line: &'a str,
}

#[derive(Clone, Serialize)]
struct ExitEvent<'a> {
    id: &'a str,
    code: Option<i32>,
    stderr: &'a str,
}

pub struct Spawn<'a> {
    pub id: &'a str,
    pub program: &'a Path,
    pub args: &'a [String],
    pub cwd: &'a Path,
    pub line_event: &'static str,
    pub exit_event: &'static str,
}

impl ProcessTable {
    pub fn spawn<R: Runtime>(&self, app: &AppHandle<R>, spec: Spawn) -> Result<(), String> {
        let mut children = self.children.lock().map_err(|e| e.to_string())?;
        if children.contains_key(spec.id) {
            return Err(format!("{} は既に起動しています", spec.id));
        }
        let mut child = Command::new(spec.program)
            .args(spec.args)
            .current_dir(spec.cwd)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| format!("{} を起動できません: {e}", spec.program.display()))?;

        let stdout = child.stdout.take().ok_or("標準出力を開けません")?;
        let stderr = child.stderr.take().ok_or("標準エラーを開けません")?;
        let stdin = child.stdin.take();

        let id = spec.id.to_string();
        let line_event = spec.line_event;
        let exit_event = spec.exit_event;
        let app_out = app.clone();
        let stderr_reader = thread::spawn(move || {
            let mut text = String::new();
            for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                // エラー全文は大きくなりうるので、末尾だけ持つ
                if text.len() < 8_000 {
                    text.push_str(&line);
                    text.push('\n');
                }
            }
            text
        });
        thread::spawn(move || {
            for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                let _ = app_out.emit(
                    line_event,
                    LineEvent {
                        id: &id,
                        line: &line,
                    },
                );
            }
            let stderr_text = stderr_reader.join().unwrap_or_default();
            // ロックを持ったまま wait しない（kill がロックを待って止まるため）
            let running = app_out
                .state::<ProcessTable>()
                .children
                .lock()
                .ok()
                .and_then(|mut c| c.remove(&id));
            let code = running
                .and_then(|mut r| r.child.wait().ok())
                .and_then(|s| s.code());
            let _ = app_out.emit(
                exit_event,
                ExitEvent {
                    id: &id,
                    code,
                    stderr: &stderr_text,
                },
            );
        });

        children.insert(spec.id.to_string(), Running { child, stdin });
        Ok(())
    }

    pub fn write_line(&self, id: &str, line: &str) -> Result<(), String> {
        let mut children = self.children.lock().map_err(|e| e.to_string())?;
        let running = children
            .get_mut(id)
            .ok_or(format!("{id} は起動していません"))?;
        let stdin = running.stdin.as_mut().ok_or("標準入力は閉じています")?;
        writeln!(stdin, "{line}").map_err(|e| e.to_string())?;
        stdin.flush().map_err(|e| e.to_string())
    }

    /// 標準入力を閉じる。Claude Code はプロンプトを読み終えたと判断して処理を始める。
    pub fn close_stdin(&self, id: &str) -> Result<(), String> {
        let mut children = self.children.lock().map_err(|e| e.to_string())?;
        if let Some(running) = children.get_mut(id) {
            running.stdin.take();
        }
        Ok(())
    }

    pub fn kill(&self, id: &str) -> Result<(), String> {
        let mut children = self.children.lock().map_err(|e| e.to_string())?;
        if let Some(running) = children.get_mut(id) {
            running.stdin.take();
            running.child.kill().map_err(|e| e.to_string())?;
        }
        Ok(())
    }

    pub fn kill_all(&self) {
        if let Ok(mut children) = self.children.lock() {
            for running in children.values_mut() {
                let _ = running.child.kill();
            }
        }
    }
}
