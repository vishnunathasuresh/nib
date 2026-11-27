use std::{
    fs::{self, File, OpenOptions},
    io::{self, Read, Write},
    path::{Path, PathBuf},
    time::SystemTime,
};

use fs2::FileExt;
use indexmap::IndexMap;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use sha2::{Digest, Sha256};
use tempfile::NamedTempFile;

use crate::AppError;

const MAX_SETTINGS_BYTES: usize = 262_144;
const MAX_APP_ID_BYTES: usize = 200;
const MAX_BINDING_ID_BYTES: usize = 64;
const MAX_ACTION_BYTES: usize = 200;
const DEFAULT_PRESS_KEYS: bool = false;
const DEFAULT_SOFT_KEYS: bool = false;
const DEFAULT_TOUCH_RING: bool = false;
const DEFAULT_PRESSURE_GAMMA: f64 = 1.0;
const DEFAULT_SOFT_ZONES_ENABLED: bool = false;
const DEFAULT_SOFT_ZONE_HEIGHT_PERCENT: f64 = 6.0;
const DEFAULT_SOFT_ZONE_ARM_PEN_BUTTON: i32 = 1;
const RING_ZOOM_CW: &str = "ring.zoom.cw";
const RING_ZOOM_CCW: &str = "ring.zoom.ccw";
const RING_BRUSH_CW: &str = "ring.brush.cw";
const RING_BRUSH_CCW: &str = "ring.brush.ccw";
const RING_SCROLL_CW: &str = "ring.scroll.cw";
const RING_SCROLL_CCW: &str = "ring.scroll.ccw";
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
pub struct Settings {
    pub enabled: bool,
    pub global: Profile,
    pub apps: IndexMap<String, Profile>,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Default)]
pub struct Profile {
    #[serde(rename = "pressKeys", skip_serializing_if = "Option::is_none")]
    pub press_keys: Option<bool>,
    #[serde(rename = "softKeys", skip_serializing_if = "Option::is_none")]
    pub soft_keys: Option<bool>,
    #[serde(rename = "touchRing", skip_serializing_if = "Option::is_none")]
    pub touch_ring: Option<bool>,
    #[serde(rename = "pressureGamma", skip_serializing_if = "Option::is_none")]
    pub pressure_gamma: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bindings: Option<IndexMap<String, String>>,
    #[serde(rename = "softZones", skip_serializing_if = "Option::is_none")]
    pub soft_zones: Option<SoftZones>,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
pub struct SoftZones {
    pub enabled: Option<bool>,
    #[serde(rename = "heightPercent")]
    pub height_percent: Option<f64>,
    #[serde(rename = "armPenButton")]
    pub arm_pen_button: Option<i32>,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

#[derive(Clone, Debug, Serialize)]
pub struct SettingsResponse {
    pub settings: Settings,
    pub revision: String,
}

#[derive(Clone, Debug, PartialEq)]
pub struct EffectiveProfile {
    pub press_keys: bool,
    pub soft_keys: bool,
    pub touch_ring: bool,
    pub pressure_gamma: f64,
    pub bindings: IndexMap<String, String>,
    pub soft_zones: EffectiveSoftZones,
}

#[derive(Clone, Debug, PartialEq)]
pub struct EffectiveSoftZones {
    pub enabled: bool,
    pub height_percent: f64,
    pub arm_pen_button: i32,
}

pub fn load_default() -> Result<SettingsResponse, AppError> {
    load_at(&default_settings_path()?)
}

pub fn save_default(
    settings: Settings,
    expected_revision: String,
) -> Result<SettingsResponse, AppError> {
    let path = default_settings_path()?;
    save_at(&path, settings, expected_revision)
}

#[allow(dead_code)]
pub fn resolve_profile(settings: &Settings, app_id: Option<&str>) -> EffectiveProfile {
    let app = app_id.and_then(|id| find_app(settings, id));
    let global = &settings.global;
    let soft_zones = global.soft_zones.as_ref();

    let mut bindings = global.bindings.clone().unwrap_or_default();
    if let Some(app_bindings) = app.and_then(|profile| profile.bindings.as_ref()) {
        for (app_key, app_value) in app_bindings {
            if let Some((_global_key, global_value)) = bindings
                .iter_mut()
                .find(|(global_key, _)| global_key.eq_ignore_ascii_case(app_key))
            {
                *global_value = app_value.clone();
            } else {
                bindings.insert(app_key.clone(), app_value.clone());
            }
        }
    }

    set_effective_binding(
        &mut bindings,
        RING_ZOOM_CW,
        effective_profile_binding(app, global, RING_ZOOM_CW).unwrap_or("Plus"),
    );
    set_effective_binding(
        &mut bindings,
        RING_ZOOM_CCW,
        effective_profile_binding(app, global, RING_ZOOM_CCW).unwrap_or("Minus"),
    );
    set_effective_binding(
        &mut bindings,
        RING_BRUSH_CW,
        effective_profile_binding(app, global, RING_BRUSH_CW).unwrap_or("RightBracket"),
    );
    set_effective_binding(
        &mut bindings,
        RING_BRUSH_CCW,
        effective_profile_binding(app, global, RING_BRUSH_CCW).unwrap_or("LeftBracket"),
    );
    set_effective_binding(
        &mut bindings,
        RING_SCROLL_CW,
        effective_profile_binding(app, global, RING_SCROLL_CW)
            .or_else(|| effective_profile_binding(app, global, "ring.cw"))
            .unwrap_or("ScrollUp"),
    );
    set_effective_binding(
        &mut bindings,
        RING_SCROLL_CCW,
        effective_profile_binding(app, global, RING_SCROLL_CCW)
            .or_else(|| effective_profile_binding(app, global, "ring.ccw"))
            .unwrap_or("ScrollDown"),
    );

    EffectiveProfile {
        press_keys: app
            .and_then(|profile| profile.press_keys)
            .or(global.press_keys)
            .unwrap_or(DEFAULT_PRESS_KEYS),
        soft_keys: app
            .and_then(|profile| profile.soft_keys)
            .or(global.soft_keys)
            .unwrap_or(DEFAULT_SOFT_KEYS),
        touch_ring: app
            .and_then(|profile| profile.touch_ring)
            .or(global.touch_ring)
            .unwrap_or(DEFAULT_TOUCH_RING),
        pressure_gamma: app
            .and_then(|profile| profile.pressure_gamma)
            .or(global.pressure_gamma)
            .unwrap_or(DEFAULT_PRESSURE_GAMMA),
        bindings,
        soft_zones: EffectiveSoftZones {
            enabled: soft_zones
                .and_then(|zones| zones.enabled)
                .unwrap_or(DEFAULT_SOFT_ZONES_ENABLED),
            height_percent: soft_zones
                .and_then(|zones| zones.height_percent)
                .unwrap_or(DEFAULT_SOFT_ZONE_HEIGHT_PERCENT),
            arm_pen_button: soft_zones
                .and_then(|zones| zones.arm_pen_button)
                .unwrap_or(DEFAULT_SOFT_ZONE_ARM_PEN_BUTTON),
        },
    }
}

pub fn load_at(path: &Path) -> Result<SettingsResponse, AppError> {
    let bytes = read_stable(path)?;
    let settings = parse_settings(&bytes)?;
    Ok(SettingsResponse {
        settings,
        revision: revision_for(&bytes),
    })
}

pub fn save_at(
    path: &Path,
    settings: Settings,
    expected_revision: String,
) -> Result<SettingsResponse, AppError> {
    validate_settings(&settings)?;

    let encoded = serialize_settings(&settings)?;
    let parent = path
        .parent()
        .ok_or_else(|| AppError::Message("settings path has no parent directory".to_string()))?;
    fs::create_dir_all(parent).map_err(|error| io_error("create settings directory", error))?;

    let lock_path = path.with_file_name(format!(
        ".{}.lock",
        path.file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("settings.json")
    ));
    let lock_file = open_private_lock(&lock_path)?;
    lock_file
        .lock_exclusive()
        .map_err(|error| io_error("lock settings file", error))?;

    let current = match fs::read(path) {
        Ok(bytes) => Some(bytes),
        Err(error) if error.kind() == io::ErrorKind::NotFound => None,
        Err(error) => return Err(io_error("read settings file", error)),
    };
    let actual_revision = current.as_deref().map(revision_for).unwrap_or_default();
    if actual_revision != expected_revision {
        return Err(AppError::StaleRevision {
            expected: expected_revision,
            actual: actual_revision,
        });
    }

    atomic_write(path, &encoded)?;
    let revision = revision_for(&encoded);
    Ok(SettingsResponse { settings, revision })
}

fn default_settings_path() -> Result<PathBuf, AppError> {
    let config_home = std::env::var_os("XDG_CONFIG_HOME")
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|home| PathBuf::from(home).join(".config")))
        .ok_or_else(|| AppError::Message("XDG_CONFIG_HOME or HOME is not set".to_string()))?;
    Ok(config_home.join("hs610-controls").join("settings.json"))
}

fn parse_settings(bytes: &[u8]) -> Result<Settings, AppError> {
    if bytes.len() > MAX_SETTINGS_BYTES {
        return Err(AppError::Message(format!(
            "settings file exceeds {MAX_SETTINGS_BYTES} bytes"
        )));
    }
    let settings: Settings = serde_json::from_slice(bytes)
        .map_err(|error| AppError::Message(format!("invalid settings JSON: {error}")))?;
    validate_settings(&settings)?;
    Ok(settings)
}

fn serialize_settings(settings: &Settings) -> Result<Vec<u8>, AppError> {
    let mut bytes = serde_json::to_vec_pretty(settings)
        .map_err(|error| AppError::Message(format!("could not serialize settings: {error}")))?;
    bytes.push(b'\n');
    if bytes.len() > MAX_SETTINGS_BYTES {
        return Err(AppError::Message(format!(
            "settings file exceeds {MAX_SETTINGS_BYTES} bytes"
        )));
    }
    Ok(bytes)
}

fn read_stable(path: &Path) -> Result<Vec<u8>, AppError> {
    let mut last_signature = None;
    for _ in 0..3 {
        let before = file_signature(path)?;
        let file = File::open(path).map_err(|error| {
            if error.kind() == io::ErrorKind::NotFound {
                AppError::NotFound(path.display().to_string())
            } else {
                io_error("open settings file", error)
            }
        })?;
        let mut bytes = Vec::new();
        file.take((MAX_SETTINGS_BYTES + 1) as u64)
            .read_to_end(&mut bytes)
            .map_err(|error| io_error("read settings file", error))?;
        let after = file_signature(path)?;
        if before == after {
            return Ok(bytes);
        }
        last_signature = Some((before, after));
    }
    Err(AppError::Message(format!(
        "settings file changed while reading ({last_signature:?})"
    )))
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct FileSignature {
    len: u64,
    modified: Option<SystemTime>,
}

fn file_signature(path: &Path) -> Result<FileSignature, AppError> {
    let metadata = fs::metadata(path).map_err(|error| {
        if error.kind() == io::ErrorKind::NotFound {
            AppError::NotFound(path.display().to_string())
        } else {
            io_error("stat settings file", error)
        }
    })?;
    Ok(FileSignature {
        len: metadata.len(),
        modified: metadata.modified().ok(),
    })
}

fn atomic_write(path: &Path, bytes: &[u8]) -> Result<(), AppError> {
    let parent = path
        .parent()
        .ok_or_else(|| AppError::Message("settings path has no parent directory".to_string()))?;
    let mut temporary = NamedTempFile::new_in(parent)
        .map_err(|error| io_error("create temporary settings file", error))?;
    set_private_permissions(temporary.as_file())?;
    temporary
        .write_all(bytes)
        .map_err(|error| io_error("write temporary settings file", error))?;
    temporary
        .as_file()
        .sync_all()
        .map_err(|error| io_error("sync temporary settings file", error))?;
    temporary
        .persist(path)
        .map_err(|error| io_error("replace settings file", error.error))?;

    // Syncing the containing directory makes the rename durable on filesystems
    // that support directory fsync, while remaining harmless on others.
    if let Ok(directory) = File::open(parent) {
        let _ = directory.sync_all();
    }
    Ok(())
}

fn open_private_lock(path: &Path) -> Result<File, AppError> {
    let file = OpenOptions::new()
        .create(true)
        .read(true)
        .write(true)
        .open(path)
        .map_err(|error| io_error("open settings lock", error))?;
    set_private_permissions(&file)?;
    Ok(file)
}

#[cfg(unix)]
fn set_private_permissions(file: &File) -> Result<(), AppError> {
    use std::os::unix::fs::PermissionsExt;
    let mut permissions = file
        .metadata()
        .map_err(|error| io_error("inspect private file permissions", error))?
        .permissions();
    permissions.set_mode(0o600);
    file.set_permissions(permissions)
        .map_err(|error| io_error("set private file permissions", error))
}

#[cfg(not(unix))]
fn set_private_permissions(_file: &File) -> Result<(), AppError> {
    Ok(())
}

fn revision_for(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    digest.iter().map(|byte| format!("{byte:02x}")).collect()
}

fn validate_settings(settings: &Settings) -> Result<(), AppError> {
    validate_profile(&settings.global, "global")?;
    let mut app_ids = std::collections::HashSet::new();
    for (app_id, profile) in &settings.apps {
        if app_id.is_empty() || app_id.len() > MAX_APP_ID_BYTES || has_control(app_id) {
            return Err(AppError::Message(format!(
                "apps.{app_id} must be a non-empty class name of at most {MAX_APP_ID_BYTES} bytes"
            )));
        }
        if !app_ids.insert(app_id.to_lowercase()) {
            return Err(AppError::Message(format!(
                "duplicate app class differing only by case: {app_id}"
            )));
        }
        validate_profile(profile, &format!("apps.{app_id}"))?;
    }
    Ok(())
}

fn validate_profile(profile: &Profile, path: &str) -> Result<(), AppError> {
    if let Some(gamma) = profile.pressure_gamma {
        if !gamma.is_finite() || gamma <= 0.0 {
            return Err(AppError::Message(format!(
                "{path}.pressureGamma must be a positive finite number"
            )));
        }
    }
    if let Some(soft_zones) = &profile.soft_zones {
        if let Some(height_percent) = soft_zones.height_percent {
            if !height_percent.is_finite() || height_percent <= 0.0 {
                return Err(AppError::Message(format!(
                    "{path}.softZones.heightPercent must be a positive finite number"
                )));
            }
        }
        if let Some(arm_pen_button) = soft_zones.arm_pen_button {
            if !(1..=2).contains(&arm_pen_button) {
                return Err(AppError::Message(format!(
                    "{path}.softZones.armPenButton must be between 1 and 2"
                )));
            }
        }
    }
    if let Some(bindings) = &profile.bindings {
        for (control_id, action) in bindings {
            if control_id.is_empty()
                || control_id.len() > MAX_BINDING_ID_BYTES
                || has_control(control_id)
            {
                return Err(AppError::Message(format!(
                    "{path}.bindings contains an invalid control id"
                )));
            }
            validate_action(action, &format!("{path}.bindings.{control_id}"))?;
        }
    }
    Ok(())
}

fn validate_action(action: &str, path: &str) -> Result<(), AppError> {
    if action.len() > MAX_ACTION_BYTES || has_control(action) {
        return Err(AppError::Message(format!(
            "{path} must be an OTD key/chord or a supported mouse/scroll action"
        )));
    }
    if action.trim().is_empty() {
        return Ok(());
    }
    if [
        "MouseLeft",
        "MouseMiddle",
        "MouseRight",
        "ScrollUp",
        "ScrollDown",
    ]
    .iter()
    .any(|allowed| action.trim().eq_ignore_ascii_case(allowed))
    {
        return Ok(());
    }
    for token in action.split('+').map(str::trim) {
        if token.is_empty()
            || !token
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_')
        {
            return Err(AppError::Message(format!(
                "{path} contains an invalid OTD key name"
            )));
        }
    }
    Ok(())
}

fn has_control(value: &str) -> bool {
    value.chars().any(char::is_control)
}

#[allow(dead_code)]
pub fn effective_binding<'a>(
    global: &'a Profile,
    app: Option<&'a Profile>,
    control_id: &str,
) -> Option<&'a str> {
    let binding = effective_profile_binding(app, global, control_id);
    if binding.is_some() {
        return binding;
    }

    if control_id.eq_ignore_ascii_case(RING_ZOOM_CW) {
        return Some("Plus");
    }
    if control_id.eq_ignore_ascii_case(RING_ZOOM_CCW) {
        return Some("Minus");
    }
    if control_id.eq_ignore_ascii_case(RING_BRUSH_CW) {
        return Some("RightBracket");
    }
    if control_id.eq_ignore_ascii_case(RING_BRUSH_CCW) {
        return Some("LeftBracket");
    }
    if control_id.eq_ignore_ascii_case(RING_SCROLL_CW) {
        return effective_profile_binding(app, global, "ring.cw").or(Some("ScrollUp"));
    }
    if control_id.eq_ignore_ascii_case(RING_SCROLL_CCW) {
        return effective_profile_binding(app, global, "ring.ccw").or(Some("ScrollDown"));
    }
    None
}

fn binding_for<'a>(profile: &'a Profile, control_id: &str) -> Option<&'a str> {
    profile.bindings.as_ref().and_then(|bindings| {
        bindings
            .iter()
            .find(|(key, _)| key.to_lowercase() == control_id.to_lowercase())
            .map(|(_, value)| value.as_str())
    })
}

fn effective_profile_binding<'a>(
    app: Option<&'a Profile>,
    global: &'a Profile,
    control_id: &str,
) -> Option<&'a str> {
    app.and_then(|profile| binding_for(profile, control_id))
        .or_else(|| binding_for(global, control_id))
}

fn set_effective_binding(bindings: &mut IndexMap<String, String>, control_id: &str, value: &str) {
    if let Some((_, stored)) = bindings
        .iter_mut()
        .find(|(key, _)| key.eq_ignore_ascii_case(control_id))
    {
        *stored = value.to_string();
    } else {
        bindings.insert(control_id.to_string(), value.to_string());
    }
}

#[allow(dead_code)]
pub fn find_app<'a>(settings: &'a Settings, app_id: &str) -> Option<&'a Profile> {
    settings
        .apps
        .iter()
        .find(|(key, _)| key.to_lowercase() == app_id.to_lowercase())
        .map(|(_, profile)| profile)
}

fn io_error(action: &str, error: io::Error) -> AppError {
    AppError::Message(format!("could not {action}: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs, os::unix::fs::PermissionsExt};
    use tempfile::tempdir;

    fn sample_json() -> &'static [u8] {
        br#"{
          "enabled": true,
          "global": {
            "pressKeys": true,
            "bindings": {"express.1": "Control+Z", "ring.center": "Space", "future.99": "VendorAction"},
            "futureProfile": {"kept": [1, 2, 3]}
          },
          "apps": {
            "Krita": {"bindings": {"express.1": "", "pen.1": "MouseLeft"}, "future": "kept"}
          },
          "futureRoot": {"nested": true}
        }
        "#
    }

    #[test]
    fn load_preserves_unknown_fields_and_returns_revision_without_writing() {
        let directory = tempdir().unwrap();
        let path = directory.path().join("settings.json");
        fs::write(&path, sample_json()).unwrap();
        let before = fs::read(&path).unwrap();

        let response = load_at(&path).unwrap();

        assert_eq!(response.revision, revision_for(&before));
        assert_eq!(response.settings.extra["futureRoot"]["nested"], true);
        assert_eq!(
            response.settings.global.extra["futureProfile"]["kept"][1],
            2
        );
        assert_eq!(response.settings.apps["Krita"].extra["future"], "kept");
        assert_eq!(fs::read(&path).unwrap(), before);
    }

    #[test]
    fn app_binding_empty_string_suppresses_inherited_action_case_insensitively() {
        let settings: Settings = serde_json::from_slice(sample_json()).unwrap();
        let app = find_app(&settings, "kRiTa");
        assert_eq!(
            effective_binding(&settings.global, app, "express.1"),
            Some("")
        );
        assert_eq!(
            effective_binding(&settings.global, app, "ring.center"),
            Some("Space")
        );
    }

    #[test]
    fn effective_profile_uses_current_defaults_and_per_field_inheritance() {
        let settings: Settings = serde_json::from_str(
            r#"{
              "enabled": true,
              "global": {"pressKeys": true, "bindings": {"express.1": "Control+Z"}},
              "apps": {"Krita": {"touchRing": true, "bindings": {"express.1": ""}}}
            }"#,
        )
        .unwrap();

        let effective = resolve_profile(&settings, Some("KRITA"));
        assert!(effective.press_keys);
        assert!(effective.touch_ring);
        assert!(!effective.soft_keys);
        assert_eq!(effective.pressure_gamma, 1.0);
        assert_eq!(effective.soft_zones.height_percent, 6.0);
        assert_eq!(effective.soft_zones.arm_pen_button, 1);
        assert_eq!(effective.bindings["express.1"], "");
    }

    #[test]
    fn ring_bindings_use_factory_defaults_and_legacy_scroll_fallback() {
        let settings: Settings = serde_json::from_str(
            r#"{
              "enabled": true,
              "global": {"bindings": {"ring.cw": "LegacyUp", "ring.ccw": "LegacyDown"}},
              "apps": {"Krita": {"bindings": {"ring.scroll.cw": "", "ring.zoom.cw": "AppZoom"}}}
            }"#,
        )
        .unwrap();

        let effective = resolve_profile(&settings, Some("krita"));
        assert_eq!(effective.bindings[RING_ZOOM_CW], "AppZoom");
        assert_eq!(effective.bindings[RING_ZOOM_CCW], "Minus");
        assert_eq!(effective.bindings[RING_BRUSH_CW], "RightBracket");
        assert_eq!(effective.bindings[RING_BRUSH_CCW], "LeftBracket");
        assert_eq!(effective.bindings[RING_SCROLL_CW], "");
        assert_eq!(effective.bindings[RING_SCROLL_CCW], "LegacyDown");
    }

    #[test]
    fn save_rejects_stale_revision_and_keeps_file_unchanged() {
        let directory = tempdir().unwrap();
        let path = directory.path().join("settings.json");
        fs::write(&path, sample_json()).unwrap();
        let original = fs::read(&path).unwrap();
        let settings: Settings = serde_json::from_slice(sample_json()).unwrap();
        let error = save_at(&path, settings, "stale".to_string()).unwrap_err();
        assert!(error.to_string().contains("stale settings revision"));
        assert_eq!(fs::read(&path).unwrap(), original);
    }

    #[test]
    fn save_is_atomic_and_private() {
        let directory = tempdir().unwrap();
        let path = directory.path().join("settings.json");
        fs::write(&path, sample_json()).unwrap();
        let response = load_at(&path).unwrap();
        let mut settings = response.settings;
        settings.enabled = false;
        let saved = save_at(&path, settings.clone(), response.revision).unwrap();
        assert_eq!(saved.settings, settings);
        assert_eq!(load_at(&path).unwrap().revision, saved.revision);
        assert_eq!(
            fs::metadata(&path).unwrap().permissions().mode() & 0o777,
            0o600
        );
        assert_eq!(
            fs::metadata(path.with_file_name(".settings.json.lock"))
                .unwrap()
                .permissions()
                .mode()
                & 0o777,
            0o600
        );
    }

    #[test]
    fn validation_accepts_otd_and_pointer_actions_but_rejects_shell_like_text() {
        assert!(validate_action("Control+Shift+Z", "x").is_ok());
        assert!(validate_action("MouseRight", "x").is_ok());
        assert!(validate_action("ScrollDown", "x").is_ok());
        assert!(validate_action("Control||rm", "x").is_err());
        assert!(validate_action("Control+", "x").is_err());
    }

    #[test]
    fn soft_zone_members_are_compatible_with_driver_defaults_when_omitted() {
        let settings: Settings = serde_json::from_str(
            r#"{"enabled":true,"global":{"softZones":{"enabled":true}},"apps":{}}"#,
        )
        .unwrap();
        let soft_zones = settings.global.soft_zones.unwrap();
        assert_eq!(soft_zones.enabled, Some(true));
        assert_eq!(soft_zones.height_percent, None);
        assert_eq!(soft_zones.arm_pen_button, None);
    }
}
