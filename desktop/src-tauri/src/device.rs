use std::{
    collections::HashMap,
    fs,
    io::{self, Read},
    path::Path,
    process::{Command, ExitStatus, Stdio},
    thread,
    time::{Duration, Instant},
};

use serde::Serialize;
use serde_json::Value;

const PROBE_TIMEOUT: Duration = Duration::from_millis(900);
const MAX_PROBE_READ_BYTES: u64 = 512 * 1024;
const USB_SYSFS_ROOT: &str = "/sys/bus/usb/devices";
const HUION_VENDOR_ID: u16 = 0x256c;
const HS610_PRODUCT_IDS: [u16; 2] = [0x0064, 0x006d];
const HS610_PRODUCT_NAME: &str = "Huion Tablet_HS610";

#[derive(Clone, Debug, Default, Serialize)]
pub struct DeviceStatus {
    pub connected: bool,
    #[serde(rename = "filterLoaded")]
    pub filter_loaded: bool,
    #[serde(rename = "runningApps")]
    pub running_apps: Vec<String>,
}

pub fn probe_status() -> DeviceStatus {
    let filters = run_fixed("otd", &["getfilters", "Huion HS610"]);
    let clients = run_fixed("hyprctl", &["-j", "clients"]);

    DeviceStatus {
        connected: connected_from_sysfs(Path::new(USB_SYSFS_ROOT)),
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

fn connected_from_sysfs(root: &Path) -> bool {
    let Ok(entries) = fs::read_dir(root) else {
        return false;
    };

    entries
        .flatten()
        .any(|entry| usb_device_is_hs610(&entry.path()))
}

fn usb_device_is_hs610(path: &Path) -> bool {
    let Some(vendor) = read_hex_sysfs_value(&path.join("idVendor")) else {
        return false;
    };
    let Some(product) = read_hex_sysfs_value(&path.join("idProduct")) else {
        return false;
    };
    if vendor != HUION_VENDOR_ID || !HS610_PRODUCT_IDS.contains(&product) {
        return false;
    }

    // VID/PID pairs are shared by multiple Huion models. Require the exact USB
    // product descriptor before reporting an HS610, including for the official
    // alternate PID 006d. Missing or ambiguous descriptors are intentionally not
    // treated as a positive match.
    read_sysfs_value(&path.join("product"))
        .is_some_and(|name| name.eq_ignore_ascii_case(HS610_PRODUCT_NAME))
}

fn read_hex_sysfs_value(path: &Path) -> Option<u16> {
    u16::from_str_radix(read_sysfs_value(path)?.trim().trim_start_matches("0x"), 16).ok()
}

fn read_sysfs_value(path: &Path) -> Option<String> {
    fs::read_to_string(path)
        .ok()
        .map(|value| value.trim().to_string())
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
    fn direct_sysfs_probe_accepts_exact_hs610_descriptors_only() {
        let directory = tempfile::tempdir().unwrap();
        let device = directory.path().join("7-1");
        std::fs::create_dir(&device).unwrap();
        std::fs::write(device.join("idVendor"), "256c\n").unwrap();
        std::fs::write(device.join("idProduct"), "0064\n").unwrap();
        std::fs::write(device.join("product"), "Huion Tablet_HS610\n").unwrap();

        assert!(connected_from_sysfs(directory.path()));
    }

    #[test]
    fn direct_sysfs_probe_accepts_official_alternate_pid_with_exact_product() {
        let directory = tempfile::tempdir().unwrap();
        let device = directory.path().join("7-1");
        std::fs::create_dir(&device).unwrap();
        std::fs::write(device.join("idVendor"), "256C").unwrap();
        std::fs::write(device.join("idProduct"), "006D").unwrap();
        std::fs::write(device.join("product"), "Huion Tablet_HS610").unwrap();

        assert!(connected_from_sysfs(directory.path()));
    }

    #[test]
    fn direct_sysfs_probe_rejects_shared_ids_without_exact_model_evidence() {
        let directory = tempfile::tempdir().unwrap();
        let device = directory.path().join("7-1");
        std::fs::create_dir(&device).unwrap();
        std::fs::write(device.join("idVendor"), "256c").unwrap();
        std::fs::write(device.join("idProduct"), "0064").unwrap();
        std::fs::write(device.join("product"), "Huion Tablet_1060").unwrap();

        assert!(!connected_from_sysfs(directory.path()));
        assert!(!connected_from_sysfs(&directory.path().join("detached")));
    }

    #[test]
    fn direct_sysfs_probe_is_daemon_independent() {
        let directory = tempfile::tempdir().unwrap();
        assert!(!connected_from_sysfs(directory.path()));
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
