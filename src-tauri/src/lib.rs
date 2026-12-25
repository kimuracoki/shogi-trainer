mod data;
mod process;

use std::path::{Path, PathBuf};

use process::{ProcessTable, Spawn};
use tauri::{AppHandle, Manager, RunEvent, State};

const ENGINE_LINE: &str = "engine://line";
const ENGINE_EXIT: &str = "engine://exit";
const COACH_LINE: &str = "coach://line";
const COACH_EXIT: &str = "coach://exit";

/// 同梱を想定するエンジンの実行ファイル名（scripts/setup-engine.sh が engine/ に置く）
const BUNDLED_ENGINE: &str = "Suisho5_YaneuraOu-macos11-clang++-tournament-applem1";

#[tauri::command]
fn engine_start(
    app: AppHandle,
    table: State<ProcessTable>,
    id: String,
    path: String,
) -> Result<(), String> {
    let program = PathBuf::from(&path);
    if !program.is_file() {
        return Err(format!("エンジンが見つかりません: {path}"));
    }
    // やねうら王は評価関数や定跡を実行ファイルからの相対パスで探す
    let cwd = program.parent().unwrap_or(Path::new("/")).to_path_buf();
    table.spawn(
        &app,
        Spawn {
            id: &id,
            program: &program,
            args: &[],
            cwd: &cwd,
            line_event: ENGINE_LINE,
            exit_event: ENGINE_EXIT,
        },
    )
}

#[tauri::command]
fn engine_send(table: State<ProcessTable>, id: String, line: String) -> Result<(), String> {
    table.write_line(&id, &line)
}

#[tauri::command]
fn process_kill(table: State<ProcessTable>, id: String) -> Result<(), String> {
    table.kill(&id)
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct CoachRequest {
    id: String,
    claude_path: String,
    model: String,
    effort: String,
    system: String,
    prompt: String,
    json_schema: Option<String>,
}

/// Claude Code を、道具も設定も読まない素の状態で 1 回だけ動かす。
/// 本人の CLAUDE.md・MCP・hook を読ませないのは、解説が本人の開発用の設定に引きずられないようにするため。
#[tauri::command]
fn coach_run(
    app: AppHandle,
    table: State<ProcessTable>,
    request: CoachRequest,
) -> Result<(), String> {
    let program = PathBuf::from(&request.claude_path);
    if !program.is_file() {
        return Err(format!(
            "Claude Code が見つかりません: {}",
            request.claude_path
        ));
    }
    let cwd = data::coach_workdir(&app)?;
    let mut args: Vec<String> = [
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
    ]
    .iter()
    .map(|s| s.to_string())
    .collect();
    args.extend([
        "--model".into(),
        request.model,
        "--effort".into(),
        request.effort,
        "--system-prompt".into(),
        request.system,
    ]);
    if let Some(schema) = request.json_schema {
        args.extend(["--json-schema".into(), schema]);
    }
    table.spawn(
        &app,
        Spawn {
            id: &request.id,
            program: &program,
            args: &args,
            cwd: &cwd,
            line_event: COACH_LINE,
            exit_event: COACH_EXIT,
        },
    )?;
    table.write_line(&request.id, &request.prompt)?;
    table.close_stdin(&request.id)
}

/// GUI のアプリはログインシェルの PATH を引き継がないので、よくある置き場所とログインシェルの両方で探す。
#[tauri::command]
fn find_claude() -> Option<String> {
    let home = std::env::var("HOME").unwrap_or_default();
    let candidates = [
        format!("{home}/.local/bin/claude"),
        format!("{home}/.claude/local/claude"),
        "/opt/homebrew/bin/claude".into(),
        "/usr/local/bin/claude".into(),
    ];
    if let Some(found) = candidates.iter().find(|p| Path::new(p).is_file()) {
        return Some(found.clone());
    }
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
    let output = std::process::Command::new(shell)
        .args(["-lc", "command -v claude"])
        .output()
        .ok()?;
    let path = String::from_utf8(output.stdout).ok()?.trim().to_string();
    Path::new(&path).is_file().then_some(path)
}

/// 同梱のエンジンの場所。配布版はリソースの中、開発中はリポジトリの engine/。
#[tauri::command]
fn default_engine_path(app: AppHandle) -> Option<String> {
    let mut candidates = Vec::new();
    if let Ok(dir) = app.path().resource_dir() {
        candidates.push(dir.join("engine").join(BUNDLED_ENGINE));
    }
    if cfg!(debug_assertions) {
        candidates.push(
            Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("..")
                .join("engine")
                .join(BUNDLED_ENGINE),
        );
    }
    candidates
        .into_iter()
        .find(|p| p.is_file())
        .and_then(|p| p.canonicalize().ok())
        .map(|p| p.to_string_lossy().into_owned())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(ProcessTable::default())
        .invoke_handler(tauri::generate_handler![
            engine_start,
            engine_send,
            process_kill,
            coach_run,
            find_claude,
            default_engine_path,
            data::data_read,
            data::data_write,
            data::data_list,
            data::data_dir,
        ])
        .build(tauri::generate_context!())
        .expect("アプリを起動できませんでした");

    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            handle.state::<ProcessTable>().kill_all();
        }
    });
}
