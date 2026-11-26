use std::{
    collections::HashMap,
    io::{self, Read},
    process::{Command, ExitStatus, Stdio},
    thread,
    time::{Duration, Instant},
};

use serde::Serialize;
use serde_json::Value;

const PROBE_TIMEOUT: Duration = Duration::from_millis(900);
const MAX_PROBE_READ_BYTES: u64 = 512 * 1024;

#[derive(Clone, Debug, Default, Serialize)]
pub struct DeviceStatus {
    pub connected: bool,
    #[serde(rename = "filterLoaded")]
    pub filter_loaded: bool,
    #[serde(rename = "runningApps")]
    pub running_apps: Vec<String>,
}

pub fn probe_status() -> DeviceStatus {
    let diagnostics = run_fixed("otd", &["getdiagnostics"]);
    let filters = run_fixed("otd", &["getfilters", "Huion HS610"]);
    let clients = run_fixed("hyprctl", &["-j", "clients"]);

    DeviceStatus {
        // HID presence is physical connectivity. It is intentionally independent
        // from daemon/filter state, so a loaded filter does not imply a tablet is
        // currently connected.
        connected: diagnostics
            .as_ref()
            .is_some_and(|probe| probe.success() && diagnostics_has_hs610(&probe.stdout)),
        filter_loaded: filters.as_ref().is_some_and(|probe| {
            probe.success()
                && String::from_utf8_lossy(&probe.stdout)
                    .to_ascii_lowercase()
                    .contains("hs610 controls")
        }),
        running_apps: clients
            .as_ref()
            .and_then(|probe| probe.success().then(|| running_apps(&probe.stdout)))
            .unwrap_or_default(),
    }
}

#[derive(Debug)]
struct ProbeOutput {
    status: ExitStatus,
    stdout: Vec<u8>,
    #[allow(dead_code)]
    stderr: Vec<u8>,
}

impl ProbeOutput {
    fn success(&self) -> bool {
        self.status.success()
    }
}

fn run_fixed(program: &str, args: &[&str]) -> Option<ProbeOutput> {
    let mut child = Command::new(program)
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .ok()?;
    let stdout = child.stdout.take()?;
    let stderr = child.stderr.take()?;
    let stdout_reader = thread::spawn(|| read_limited(stdout));
    let stderr_reader = thread::spawn(|| read_limited(stderr));
    let deadline = Instant::now() + PROBE_TIMEOUT;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(10)),
            Ok(None) => {
                let _ = child.kill();
                break child.wait().ok()?;
            }
            Err(_) => {
                let _ = child.kill();
                return None;
            }
        }
    };
    let stdout = stdout_reader
        .join()
        .ok()
        .and_then(Result::ok)
        .unwrap_or_default();
    let stderr = stderr_reader
        .join()
        .ok()
        .and_then(Result::ok)
        .unwrap_or_default();
    Some(ProbeOutput {
        status,
        stdout,
        stderr,
    })
}

fn read_limited<R: Read>(reader: R) -> io::Result<Vec<u8>> {
    let mut bytes = Vec::new();
    reader.take(MAX_PROBE_READ_BYTES).read_to_end(&mut bytes)?;
    Ok(bytes)
}

fn diagnostics_has_hs610(bytes: &[u8]) -> bool {
    let Ok(root) = serde_json::from_slice::<Value>(bytes) else {
        return false;
    };
    let Some(devices) = root.get("HID Devices").and_then(Value::as_array) else {
        return false;
    };
    devices.iter().any(|device| {
        let vendor = device.get("VendorID").and_then(Value::as_u64);
        let product = device.get("ProductID").and_then(Value::as_u64);
        let names = ["ProductName", "FriendlyName", "Manufacturer"];
        let name_match = names.iter().any(|field| {
            device
                .get(*field)
                .and_then(Value::as_str)
                .is_some_and(|value| value.to_ascii_lowercase().contains("hs610"))
        });
        (vendor == Some(9580) && product == Some(100)) || name_match
    })
}

fn running_apps(bytes: &[u8]) -> Vec<String> {
    let Ok(clients) = serde_json::from_slice::<Value>(bytes) else {
        return Vec::new();
    };
    let Some(clients) = clients.as_array() else {
        return Vec::new();
    };
    let mut unique = HashMap::<String, String>::new();
    for client in clients {
        for field in ["class", "initialClass"] {
            let Some(value) = client.get(field).and_then(Value::as_str) else {
                continue;
            };
            if !value.is_empty() {
                unique
                    .entry(value.to_lowercase())
                    .or_insert_with(|| value.to_string());
            }
        }
    }
    let mut values: Vec<_> = unique.into_values().collect();
    values.sort_by(|left, right| {
        left.to_lowercase()
            .cmp(&right.to_lowercase())
            .then_with(|| left.cmp(right))
    });
    values
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn physical_hid_and_filter_status_are_independent() {
        let diagnostics = br#"{"HID Devices":[{"VendorID":9580,"ProductID":100,"ProductName":"Huion Tablet_HS610"}]}"#;
        assert!(diagnostics_has_hs610(diagnostics));
        assert!(!diagnostics_has_hs610(br#"{"HID Devices":[]}"#));
    }

    #[test]
    fn running_apps_collects_hyprland_classes_case_insensitively() {
        let clients = br#"[
          {"class":"Krita","initialClass":"krita"},
          {"class":"org.gnome.Terminal","initialClass":""},
          {"class":null}
        ]"#;
        assert_eq!(
            running_apps(clients),
            vec!["Krita".to_string(), "org.gnome.Terminal".to_string()]
        );
    }
}
