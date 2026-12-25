use std::fs;
use std::path::{Component, Path, PathBuf};

use tauri::{AppHandle, Manager, Runtime};

/// 対局の記録・プロフィール・設定は、アプリのデータフォルダの中のファイルとして持つ。
/// KIF も並べて置くので、ShogiHome など他のソフトでそのまま開ける。
fn root<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    app.path().app_data_dir().map_err(|e| e.to_string())
}

/// 画面から渡る相対パスを、データフォルダの外に出られない形に限る。
fn resolve(app: &AppHandle, rel: &str) -> Result<PathBuf, String> {
    if !is_safe_relative(rel) {
        return Err(format!("使えないパスです: {rel}"));
    }
    Ok(root(app)?.join(rel))
}

fn is_safe_relative(rel: &str) -> bool {
    !rel.is_empty()
        && Path::new(rel)
            .components()
            .all(|c| matches!(c, Component::Normal(_)))
}

pub fn coach_workdir<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    let dir = root(app)?.join("coach-workdir");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

#[tauri::command]
pub fn data_dir(app: AppHandle) -> Result<String, String> {
    Ok(root(&app)?.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn data_read(app: AppHandle, path: String) -> Result<Option<String>, String> {
    let file = resolve(&app, &path)?;
    match fs::read_to_string(&file) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("{path} を読めません: {e}")),
    }
}

/// 書きかけで落ちても前の内容が残るよう、別名に書いてから置き換える。
#[tauri::command]
pub fn data_write(app: AppHandle, path: String, text: String) -> Result<(), String> {
    let file = resolve(&app, &path)?;
    if let Some(parent) = file.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let tmp = file.with_extension("tmp-write");
    fs::write(&tmp, text).map_err(|e| format!("{path} に書けません: {e}"))?;
    fs::rename(&tmp, &file).map_err(|e| format!("{path} に書けません: {e}"))
}

#[tauri::command]
pub fn data_list(app: AppHandle, dir: String) -> Result<Vec<String>, String> {
    let folder = resolve(&app, &dir)?;
    let entries = match fs::read_dir(&folder) {
        Ok(entries) => entries,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(format!("{dir} を読めません: {e}")),
    };
    let mut names: Vec<String> = entries
        .filter_map(Result::ok)
        .filter(|e| e.path().is_file())
        .filter_map(|e| e.file_name().into_string().ok())
        .collect();
    names.sort();
    Ok(names)
}

#[cfg(test)]
mod tests {
    use super::is_safe_relative as is_safe;

    #[test]
    fn rejects_paths_leaving_the_data_folder() {
        assert!(is_safe("games/2026-12-25.json"));
        assert!(!is_safe("../secret"));
        assert!(!is_safe("/etc/passwd"));
        assert!(!is_safe("games/../../x"));
        assert!(!is_safe(""));
    }
}
