#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde_json::Value;
use std::{
    fs,
    io::{ErrorKind, Write},
    path::PathBuf,
    sync::Mutex,
};
use tauri::{AppHandle, Manager, State};
mod training;

#[derive(Default)]
struct CatalogLock(Mutex<()>);

fn path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("catalog.json"))
}

#[tauri::command]
fn load_catalog(app: AppHandle) -> Result<Option<Value>, String> {
    match fs::read(path(&app)?) {
        Ok(bytes) => serde_json::from_slice(&bytes)
            .map(Some)
            .map_err(|e| e.to_string()),
        Err(err) if err.kind() == ErrorKind::NotFound => Ok(None),
        Err(err) => Err(err.to_string()),
    }
}

#[tauri::command]
fn save_catalog(
    app: AppHandle,
    lock: State<'_, CatalogLock>,
    catalog: Value,
) -> Result<(), String> {
    let _guard = lock.0.lock().map_err(|e| e.to_string())?;
    let data = serde_json::to_vec(&catalog).map_err(|e| e.to_string())?;
    if data.len() > 16 * 1024 * 1024 || catalog.get("version") != Some(&Value::from(1)) {
        return Err("项目册格式错误或超过 16 MiB".into());
    }
    let file = path(&app)?;
    let directory = file.parent().ok_or("项目目录无效")?;
    fs::create_dir_all(directory).map_err(|e| e.to_string())?;
    let temporary = file.with_extension("tmp");
    {
        let mut output = fs::File::create(&temporary).map_err(|e| e.to_string())?;
        output.write_all(&data).map_err(|e| e.to_string())?;
        output.sync_all().map_err(|e| e.to_string())?;
    }
    fs::rename(temporary, file).map_err(|e| e.to_string())
}

fn main() {
    tauri::Builder::default()
        .manage(CatalogLock::default())
        .manage(training::Training::default())
        .invoke_handler(tauri::generate_handler![
            load_catalog,
            save_catalog,
            training::labor_status,
            training::start_b2_labor,
            training::start_supermimic,
            training::stop_robot_training
        ])
        .build(tauri::generate_context!())
        .expect("Research platform setup failed")
        .run(|app, event| {
            if matches!(event, tauri::RunEvent::Exit) {
                training::close(app);
            }
        });
}
