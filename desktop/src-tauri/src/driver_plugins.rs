use std::{
    collections::HashSet,
    ffi::OsString,
    fs::{self, File},
    io::{self, Read},
    path::{Path, PathBuf},
    process::{Command, ExitStatus, Stdio},
    sync::mpsc,
    thread,
    time::{Duration, Instant},
};

use serde::{Deserialize, Serialize};
use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;
use tempfile::Builder as TempFileBuilder;

use crate::AppError;

const OTD_BINARY: &str = "otd";
const TABLET_NAME: &str = "Huion HS610";
const COMMAND_TIMEOUT: Duration = Duration::from_secs(5);
const INSTALL_TIMEOUT: Duration = Duration::from_secs(20);
const MAX_COMMAND_OUTPUT_BYTES: usize = 1024 * 1024;
const MAX_EXPORT_BYTES: usize = 512 * 1024;
const MAX_CHANGES: usize = 64;
const MAX_DRIVER_ID_BYTES: usize = 256;
const MAX_PLUGIN_ARCHIVE_BYTES: u64 = 64 * 1024 * 1024;

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "lowercase")]
pub enum DriverPluginKind {
    Filter,
    Tool,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
pub struct DriverPluginChange {
    pub kind: DriverPluginKind,
    pub id: String,
    pub enabled: bool,
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct DriverPluginEntry {
    pub id: String,
    pub name: String,
    pub enabled: bool,
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct DriverPluginSnapshot {
    pub packages: Vec<String>,
    pub filters: Vec<DriverPluginEntry>,
    pub tools: Vec<DriverPluginEntry>,
    #[serde(rename = "tabletProfileAvailable")]
    pub tablet_profile_available: bool,
}

#[derive(Debug)]
struct OtdOutput {
    status: ExitStatus,
    stdout: Vec<u8>,
    stderr: Vec<u8>,
}

#[derive(Debug, Deserialize)]
struct OtdExport {
    #[serde(rename = "Profiles", default)]
    profiles: Vec<OtdProfile>,
    #[serde(rename = "Tools", default)]
    tools: Vec<OtdSetting>,
}

#[derive(Debug, Deserialize)]
struct OtdProfile {
    #[serde(rename = "Tablet")]
    tablet: String,
    #[serde(rename = "Filters", default)]
    filters: Vec<OtdSetting>,
}

#[derive(Debug, Deserialize)]
struct OtdSetting {
    #[serde(rename = "Path")]
    path: String,
    #[serde(rename = "Enable", default)]
    enabled: bool,
}

pub fn list_driver_plugins() -> Result<DriverPluginSnapshot, AppError> {
    discover_snapshot()
}

pub fn set_driver_plugins(
    changes: &[DriverPluginChange],
) -> Result<DriverPluginSnapshot, AppError> {
    let current = discover_snapshot()?;
    validate_changes(&current, changes)?;
    if changes.is_empty() {
        return Ok(current);
    }

    let groups = grouped_changes(changes);
    for (label, args) in groups {
        if args.is_empty() {
            continue;
        }
        if let Err(error) = run_otd(&args, COMMAND_TIMEOUT) {
            return Err(partial_update_error(
                &format!("{label} failed"),
                error,
                changes,
            ));
        }
    }

    let refreshed = match discover_snapshot() {
        Ok(snapshot) => snapshot,
        Err(error) => {
            return Err(partial_update_error(
                "driver plugin readback failed",
                error,
                changes,
            ));
        }
    };
    let mismatches = verify_changes(&refreshed, changes);
    if !mismatches.is_empty() {
        return Err(partial_update_error(
            &format!(
                "driver plugin readback did not match: {}",
                mismatches.join(", ")
            ),
            AppError::Message("readback verification failed".to_string()),
            changes,
        ));
    }

    if let Err(error) = run_otd(&[OsString::from("save-defaults")], COMMAND_TIMEOUT) {
        return Err(AppError::Message(format!(
            "driver plugin changes are active but defaults were not saved: {error}"
        )));
    }

    Ok(refreshed)
}

pub async fn pick_plugin_archive(app: &AppHandle) -> Result<Option<PathBuf>, AppError> {
    let (sender, receiver) = mpsc::sync_channel(1);
    let dialog_app = app.clone();
    app.run_on_main_thread(move || {
        dialog_app
            .dialog()
            .file()
            .set_title("Install OpenTabletDriver plugin")
            .add_filter("OpenTabletDriver plugin archive", &["zip"])
            .pick_file(move |selected| {
                let result: Result<Option<PathBuf>, AppError> = match selected {
                    None => Ok(None),
                    Some(file_path) => file_path.into_path().map(Some).map_err(|error| {
                        AppError::Message(format!(
                            "selected plugin path is not accessible: {error:?}"
                        ))
                    }),
                };
                let _ = sender.send(result);
            });
    })
    .map_err(|error| AppError::Message(format!("could not open plugin file picker: {error}")))?;

    tauri::async_runtime::spawn_blocking(move || {
        receiver
            .recv()
            .map_err(|_| AppError::Message("plugin file picker closed unexpectedly".to_string()))?
    })
    .await
    .map_err(|error| AppError::Message(format!("plugin file picker task failed: {error}")))?
}

pub fn install_driver_plugin(path: &Path) -> Result<Option<DriverPluginSnapshot>, AppError> {
    let expected_package = validate_plugin_archive(path)?;
    let mut args = vec![OsString::from("installplugin")];
    args.push(path.as_os_str().to_os_string());

    let installed = run_otd(&args, INSTALL_TIMEOUT).and_then(|output| {
        if String::from_utf8_lossy(&output.stdout)
            .lines()
            .any(|line| line.trim() == "Unable to install plugin")
        {
            return Err(AppError::Message(
                "OpenTabletDriver declined the archive".into(),
            ));
        }
        Ok(())
    });
    if let Err(error) = installed {
        let readback = discover_snapshot()
            .map(|snapshot| format!(" current packages: {}.", snapshot.packages.join(", ")))
            .unwrap_or_else(|readback_error| format!(" readback also failed: {readback_error}."));
        return Err(AppError::Message(format!(
            "plugin installation failed; it may have partially completed; defaults were not changed: {error}.{readback}"
        )));
    }

    let snapshot = discover_snapshot().map_err(|error| {
        AppError::Message(format!(
            "plugin installation may have completed, but updated plugin discovery failed: {error}"
        ))
    })?;
    if !snapshot
        .packages
        .iter()
        .any(|package| package == &expected_package)
    {
        return Err(AppError::Message(format!(
            "OTD accepted the plugin command, but installed package '{expected_package}' was not listed; defaults were not changed"
        )));
    }

    Ok(Some(snapshot))
}

fn discover_snapshot() -> Result<DriverPluginSnapshot, AppError> {
    let packages =
        parse_packages(&run_otd(&[OsString::from("listplugins")], COMMAND_TIMEOUT)?.stdout)?;
    let filters =
        parse_type_list(&run_otd(&[OsString::from("listfilters")], COMMAND_TIMEOUT)?.stdout)?;
    let tools = parse_type_list(&run_otd(&[OsString::from("listtools")], COMMAND_TIMEOUT)?.stdout)?;
    let export = read_otd_export()?;
    let tablet_profile = export
        .profiles
        .iter()
        .find(|profile| profile.tablet.eq_ignore_ascii_case(TABLET_NAME));

    Ok(DriverPluginSnapshot {
        packages,
        filters: entries_with_state(filters, tablet_profile.map(|profile| &profile.filters)),
        tools: entries_with_state(tools, Some(&export.tools)),
        tablet_profile_available: tablet_profile.is_some(),
    })
}

fn read_otd_export() -> Result<OtdExport, AppError> {
    let temporary = TempFileBuilder::new()
        .prefix("hs610-controls-otd-")
        .tempfile()
        .map_err(|error| {
            AppError::Message(format!("could not create private OTD export: {error}"))
        })?;
    let path = temporary.path().as_os_str().to_os_string();
    run_otd(&[OsString::from("save"), path], COMMAND_TIMEOUT)?;

    let mut file = File::open(temporary.path()).map_err(|error| {
        AppError::Message(format!("could not open private OTD export: {error}"))
    })?;
    let bytes = read_limited(&mut file, MAX_EXPORT_BYTES).map_err(|error| {
        AppError::Message(format!("could not read private OTD export: {error}"))
    })?;
    serde_json::from_slice(&bytes)
        .map_err(|error| AppError::Message(format!("OTD export was not valid JSON: {error}")))
}

fn entries_with_state(
    types: Vec<(String, String)>,
    settings: Option<&Vec<OtdSetting>>,
) -> Vec<DriverPluginEntry> {
    types
        .into_iter()
        .map(|(id, name)| DriverPluginEntry {
            enabled: settings.is_some_and(|values| {
                values
                    .iter()
                    .any(|setting| setting.path == id && setting.enabled)
            }),
            id,
            name,
        })
        .collect()
}

fn parse_packages(bytes: &[u8]) -> Result<Vec<String>, AppError> {
    let text = std::str::from_utf8(bytes)
        .map_err(|error| AppError::Message(format!("OTD package list was not UTF-8: {error}")))?;
    text.lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .map(validate_driver_id)
        .collect()
}

fn parse_type_list(bytes: &[u8]) -> Result<Vec<(String, String)>, AppError> {
    let text = std::str::from_utf8(bytes)
        .map_err(|error| AppError::Message(format!("OTD plugin list was not UTF-8: {error}")))?;
    if text.trim() == "No types found" {
        return Ok(Vec::new());
    }

    text.lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .map(|line| {
            let (id, name) = line
                .strip_suffix(']')
                .and_then(|line| line.rsplit_once(" ["))
                .unwrap_or((line, line));
            Ok((validate_driver_id(id)?, name.to_string()))
        })
        .collect()
}

fn validate_changes(
    snapshot: &DriverPluginSnapshot,
    changes: &[DriverPluginChange],
) -> Result<(), AppError> {
    if changes.len() > MAX_CHANGES {
        return Err(AppError::Message(format!(
            "at most {MAX_CHANGES} driver plugin changes may be submitted at once"
        )));
    }

    let mut seen = HashSet::new();
    for change in changes {
        validate_driver_id(&change.id)?;
        if !seen.insert((change.kind.clone(), change.id.clone())) {
            return Err(AppError::Message(format!(
                "duplicate driver plugin change for '{}'",
                change.id
            )));
        }

        let available = match change.kind {
            DriverPluginKind::Filter => &snapshot.filters,
            DriverPluginKind::Tool => &snapshot.tools,
        };
        if !available.iter().any(|entry| entry.id == change.id) {
            return Err(AppError::Message(format!(
                "unknown {} type '{}'; no changes were applied",
                match change.kind {
                    DriverPluginKind::Filter => "filter",
                    DriverPluginKind::Tool => "tool",
                },
                change.id
            )));
        }
        if change.kind == DriverPluginKind::Filter && !snapshot.tablet_profile_available {
            return Err(AppError::Message(format!(
                "tablet profile '{TABLET_NAME}' is unavailable; no changes were applied"
            )));
        }
    }
    Ok(())
}

fn grouped_changes(changes: &[DriverPluginChange]) -> Vec<(&'static str, Vec<OsString>)> {
    let mut filter_enable = Vec::new();
    let mut filter_disable = Vec::new();
    let mut tool_enable = Vec::new();
    let mut tool_disable = Vec::new();

    for change in changes {
        let target = match (&change.kind, change.enabled) {
            (DriverPluginKind::Filter, true) => &mut filter_enable,
            (DriverPluginKind::Filter, false) => &mut filter_disable,
            (DriverPluginKind::Tool, true) => &mut tool_enable,
            (DriverPluginKind::Tool, false) => &mut tool_disable,
        };
        target.push(OsString::from(&change.id));
    }

    vec![
        (
            "enabling tablet filters",
            prepend_args("enabletabletfilters", true, filter_enable),
        ),
        (
            "disabling tablet filters",
            prepend_args("disabletabletfilters", true, filter_disable),
        ),
        (
            "enabling tools",
            prepend_args("enabletools", false, tool_enable),
        ),
        (
            "disabling tools",
            prepend_args("disabletools", false, tool_disable),
        ),
    ]
}

fn prepend_args(command: &str, needs_tablet: bool, ids: Vec<OsString>) -> Vec<OsString> {
    if ids.is_empty() {
        return Vec::new();
    }
    let mut args = vec![OsString::from(command)];
    if needs_tablet {
        args.push(OsString::from(TABLET_NAME));
    }
    args.extend(ids);
    args
}

fn verify_changes(snapshot: &DriverPluginSnapshot, changes: &[DriverPluginChange]) -> Vec<String> {
    changes
        .iter()
        .filter_map(|change| {
            let entries = match change.kind {
                DriverPluginKind::Filter => &snapshot.filters,
                DriverPluginKind::Tool => &snapshot.tools,
            };
            let actual = entries
                .iter()
                .find(|entry| entry.id == change.id)
                .map(|entry| entry.enabled);
            (actual != Some(change.enabled)).then(|| {
                format!(
                    "{} '{}' expected enabled={}, observed {:?}",
                    match change.kind {
                        DriverPluginKind::Filter => "filter",
                        DriverPluginKind::Tool => "tool",
                    },
                    change.id,
                    change.enabled,
                    actual
                )
            })
        })
        .collect()
}

fn partial_update_error(action: &str, error: AppError, changes: &[DriverPluginChange]) -> AppError {
    let readback = discover_snapshot()
        .map(|snapshot| {
            format!(
                " Current target state: {}.",
                target_state_summary(&snapshot, changes)
            )
        })
        .unwrap_or_else(|readback_error| format!(" Readback also failed: {readback_error}."));
    AppError::Message(format!(
        "{action}: {error}; some changes may have been applied; defaults were not saved.{readback}"
    ))
}

fn target_state_summary(snapshot: &DriverPluginSnapshot, changes: &[DriverPluginChange]) -> String {
    changes
        .iter()
        .map(|change| {
            let entries = match change.kind {
                DriverPluginKind::Filter => &snapshot.filters,
                DriverPluginKind::Tool => &snapshot.tools,
            };
            let value = entries
                .iter()
                .find(|entry| entry.id == change.id)
                .map(|entry| entry.enabled.to_string())
                .unwrap_or_else(|| "unavailable".to_string());
            format!("{}={}", change.id, value)
        })
        .collect::<Vec<_>>()
        .join(", ")
}

fn validate_plugin_archive(path: &Path) -> Result<String, AppError> {
    if !path.is_absolute() {
        return Err(AppError::Message(
            "selected plugin path must be absolute".to_string(),
        ));
    }
    if path.extension().and_then(|extension| extension.to_str()) != Some("zip") {
        return Err(AppError::Message(
            "choose an OpenTabletDriver plugin with a .zip extension".to_string(),
        ));
    }
    let metadata = fs::symlink_metadata(path).map_err(|error| {
        AppError::Message(format!("could not inspect selected plugin: {error}"))
    })?;
    if metadata.file_type().is_symlink() || !metadata.file_type().is_file() {
        return Err(AppError::Message(
            "selected plugin is not a regular file".to_string(),
        ));
    }
    if metadata.len() == 0 || metadata.len() > MAX_PLUGIN_ARCHIVE_BYTES {
        return Err(AppError::Message(format!(
            "selected plugin must be between 1 byte and {MAX_PLUGIN_ARCHIVE_BYTES} bytes"
        )));
    }
    let file_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or_else(|| {
            AppError::Message("selected plugin filename is not valid UTF-8".to_string())
        })?;
    let package = file_name
        .strip_suffix(".zip")
        .filter(|stem| !stem.is_empty())
        .ok_or_else(|| {
            AppError::Message("selected plugin filename has no package name".to_string())
        })?;
    validate_driver_id(package)
}

fn validate_driver_id(value: &str) -> Result<String, AppError> {
    if value.is_empty()
        || value.len() > MAX_DRIVER_ID_BYTES
        || value.starts_with('-')
        || value.chars().any(char::is_control)
    {
        return Err(AppError::Message(format!(
            "OTD returned an unsafe plugin identifier: '{value}'"
        )));
    }
    Ok(value.to_string())
}

fn run_otd(args: &[OsString], timeout: Duration) -> Result<OtdOutput, AppError> {
    let mut child = Command::new(OTD_BINARY)
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| AppError::Message(format!("could not start OTD: {error}")))?;
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| AppError::Message("could not capture OTD stdout".to_string()))?;
    let stderr = child
        .stderr
        .take()
        .ok_or_else(|| AppError::Message("could not capture OTD stderr".to_string()))?;
    let stdout_reader = thread::spawn(move || {
        let mut stdout = stdout;
        read_limited(&mut stdout, MAX_COMMAND_OUTPUT_BYTES)
    });
    let stderr_reader = thread::spawn(move || {
        let mut stderr = stderr;
        read_limited(&mut stderr, MAX_COMMAND_OUTPUT_BYTES)
    });
    let deadline = Instant::now() + timeout;
    let mut timed_out = false;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(10)),
            Ok(None) => {
                timed_out = true;
                let _ = child.kill();
                break child.wait().map_err(|error| {
                    AppError::Message(format!("could not reap timed-out OTD: {error}"))
                })?;
            }
            Err(error) => {
                let _ = child.kill();
                let _ = child.wait();
                let _ = stdout_reader.join();
                let _ = stderr_reader.join();
                return Err(AppError::Message(format!("could not monitor OTD: {error}")));
            }
        }
    };
    let stdout = stdout_reader
        .join()
        .map_err(|_| AppError::Message("OTD stdout reader panicked".to_string()))?
        .map_err(|error| AppError::Message(format!("could not read OTD stdout: {error}")))?;
    let stderr = stderr_reader
        .join()
        .map_err(|_| AppError::Message("OTD stderr reader panicked".to_string()))?
        .map_err(|error| AppError::Message(format!("could not read OTD stderr: {error}")))?;

    if timed_out {
        return Err(AppError::Message(format!(
            "OTD command '{}' timed out after {} seconds",
            format_args(args),
            timeout.as_secs()
        )));
    }
    let output = OtdOutput {
        status,
        stdout,
        stderr,
    };
    if !output.status.success() {
        return Err(AppError::Message(format!(
            "OTD command '{}' failed ({}): {}",
            format_args(args),
            output.status,
            command_error_detail(&output)
        )));
    }
    Ok(output)
}

fn format_args(args: &[OsString]) -> String {
    args.iter()
        .map(|arg| arg.to_string_lossy().into_owned())
        .collect::<Vec<_>>()
        .join(" ")
}

fn command_error_detail(output: &OtdOutput) -> String {
    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
    if !stderr.is_empty() {
        return truncate_detail(stderr);
    }
    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if !stdout.is_empty() {
        return truncate_detail(stdout);
    }
    "no diagnostic output".to_string()
}

fn truncate_detail(detail: String) -> String {
    const MAX_DETAIL_CHARS: usize = 600;
    if detail.chars().count() <= MAX_DETAIL_CHARS {
        return detail;
    }
    let truncated: String = detail.chars().take(MAX_DETAIL_CHARS).collect();
    format!("{truncated}…")
}

fn read_limited<R: Read>(reader: &mut R, max_bytes: usize) -> io::Result<Vec<u8>> {
    let mut bytes = Vec::new();
    reader
        .take((max_bytes + 1) as u64)
        .read_to_end(&mut bytes)?;
    if bytes.len() > max_bytes {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            format!("output exceeds {max_bytes} bytes"),
        ));
    }
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::fs;
    use tempfile::tempdir;

    fn fixture_snapshot() -> DriverPluginSnapshot {
        DriverPluginSnapshot {
            packages: vec!["Hs610Controls".to_string()],
            filters: vec![DriverPluginEntry {
                id: "Hs610Controls.Hs610ControlsFilter".to_string(),
                name: "HS610 Controls".to_string(),
                enabled: true,
            }],
            tools: Vec::new(),
            tablet_profile_available: true,
        }
    }

    #[test]
    fn ipc_snapshot_uses_the_requested_shape() {
        assert_eq!(
            serde_json::to_value(fixture_snapshot()).unwrap(),
            json!({
                "packages": ["Hs610Controls"],
                "filters": [{
                    "id": "Hs610Controls.Hs610ControlsFilter",
                    "name": "HS610 Controls",
                    "enabled": true
                }],
                "tools": [],
                "tabletProfileAvailable": true
            })
        );
    }

    #[test]
    fn parser_uses_exact_type_id_and_exported_enable_state() {
        let types =
            parse_type_list(b"Hs610Controls.Hs610ControlsFilter [HS610 Controls]\n").unwrap();
        assert_eq!(types[0].0, "Hs610Controls.Hs610ControlsFilter");
        assert_eq!(types[0].1, "HS610 Controls");

        let export: OtdExport = serde_json::from_value(json!({
            "Profiles": [{
                "Tablet": "Huion HS610",
                "Filters": [{"Path": "Hs610Controls.Hs610ControlsFilter", "Enable": false}]
            }],
            "Tools": []
        }))
        .unwrap();
        let profile = export.profiles.first().unwrap();
        let entries = entries_with_state(types, Some(&profile.filters));
        assert!(!entries[0].enabled);
    }

    #[test]
    fn validation_rejects_display_name_and_missing_tablet_profile_before_writes() {
        let display_name = [DriverPluginChange {
            kind: DriverPluginKind::Filter,
            id: "HS610 Controls".to_string(),
            enabled: true,
        }];
        assert!(validate_changes(&fixture_snapshot(), &display_name)
            .unwrap_err()
            .to_string()
            .contains("unknown filter type"));

        let mut without_profile = fixture_snapshot();
        without_profile.tablet_profile_available = false;
        let exact_id = [DriverPluginChange {
            kind: DriverPluginKind::Filter,
            id: "Hs610Controls.Hs610ControlsFilter".to_string(),
            enabled: true,
        }];
        assert!(validate_changes(&without_profile, &exact_id)
            .unwrap_err()
            .to_string()
            .contains("profile 'Huion HS610' is unavailable"));
    }

    #[test]
    fn archive_validation_rejects_non_zip_and_accepts_bounded_regular_zip() {
        let directory = tempdir().unwrap();
        let bad = directory.path().join("plugin.dll");
        fs::write(&bad, b"x").unwrap();
        assert!(validate_plugin_archive(&bad)
            .unwrap_err()
            .to_string()
            .contains(".zip extension"));

        let good = directory.path().join("Hs610Controls.zip");
        fs::write(&good, b"zip fixture").unwrap();
        assert_eq!(validate_plugin_archive(&good).unwrap(), "Hs610Controls");
    }
}
