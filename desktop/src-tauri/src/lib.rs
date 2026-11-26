mod device;
mod settings;

use std::sync::{Arc, Mutex};

use serde::Serialize;
use tauri::State;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum AppError {
    #[error("{0}")]
    Message(String),
    #[error("stale settings revision (expected {expected}, found {actual})")]
    StaleRevision { expected: String, actual: String },
    #[error("settings file does not exist: {0}")]
    NotFound(String),
}

impl Serialize for AppError {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        serializer.serialize_str(&self.to_string())
    }
}

#[derive(Default)]
pub struct AppState {
    save_lock: Arc<Mutex<()>>,
}

#[tauri::command]
async fn load_settings() -> Result<settings::SettingsResponse, AppError> {
    tauri::async_runtime::spawn_blocking(settings::load_default)
        .await
        .map_err(|error| AppError::Message(format!("settings load task failed: {error}")))?
}

#[tauri::command]
async fn save_settings(
    state: State<'_, AppState>,
    settings: settings::Settings,
    revision: String,
) -> Result<settings::SettingsResponse, AppError> {
    let save_lock = Arc::clone(&state.save_lock);
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = save_lock
            .lock()
            .map_err(|_| AppError::Message("settings save lock is poisoned".to_string()))?;
        settings::save_default(settings, revision)
    })
    .await
    .map_err(|error| AppError::Message(format!("settings save task failed: {error}")))?
}

#[tauri::command]
async fn get_device_status() -> device::DeviceStatus {
    tauri::async_runtime::spawn_blocking(device::probe_status)
        .await
        .unwrap_or_default()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            load_settings,
            save_settings,
            get_device_status
        ])
        .run(tauri::generate_context!())
        .expect("error while running HS610 Controls");
}
