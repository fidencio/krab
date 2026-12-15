//! Fabric management needs NVIDIA modules without GPU workload defaults.
// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 NVIDIA CORPORATION
use toml::{Table, Value};

fn absolute(value: &Value, key: &str, directory: &str) -> Result<Value, String> {
    let path = value
        .get(key)
        .and_then(Value::as_str)
        .filter(|s| s.starts_with('/') && !s.split('/').any(|p| p == ".."))
        .ok_or_else(|| format!("Fabric reference {key} must be an absolute path"))?;
    Ok(Value::String(match path.strip_prefix("/opt/kata/") {
        Some(rest) => format!("{directory}/{rest}"),
        None => path.to_string(),
    }))
}

/// The GPU reference supplies a kernel matching the measured module extension.
pub fn derive(
    source: &str,
    directory: &str,
    kubelet_override: Option<&str>,
) -> Result<String, String> {
    if !directory.starts_with('/') || directory.split('/').any(|p| p == "..") {
        return Err("The Kata installation directory must be an absolute path".into());
    }
    let reference: Value =
        toml::from_str(source).map_err(|e| format!("Invalid fabric reference: {e}"))?;
    let qemu = reference
        .get("hypervisor")
        .and_then(|h| h.get("qemu"))
        .ok_or("Fabric reference has no QEMU configuration")?;
    if qemu.get("confidential_guest").and_then(Value::as_bool) == Some(true) {
        return Err("Fabric reference must be non-confidential".into());
    }
    let extensions = qemu
        .get("guest_extension_images")
        .and_then(Value::as_array)
        .ok_or("Fabric reference has no guest extensions")?;
    let gpu: Vec<_> = extensions
        .iter()
        .filter(|entry| entry.get("name").and_then(Value::as_str) == Some("gpu"))
        .collect();
    if gpu.len() != 1 {
        return Err("Fabric reference must contain exactly one GPU extension".into());
    }
    let mut extension = gpu[0].as_table().ok_or("Invalid GPU extension")?.clone();
    if extension
        .keys()
        .any(|key| !["name", "path", "verity_params"].contains(&key.as_str()))
    {
        return Err("Unsupported GPU extension fields".into());
    }
    if extension
        .get("verity_params")
        .and_then(Value::as_str)
        .is_none_or(|v| v.trim().is_empty())
    {
        return Err("GPU extension integrity metadata is missing".into());
    }
    extension.insert("path".into(), absolute(gpu[0], "path", directory)?);
    let mut hypervisor = Table::new();
    hypervisor.insert("kernel".into(), absolute(qemu, "kernel", directory)?);
    hypervisor.insert("cold_plug_vfio".into(), Value::String("root-port".into()));
    hypervisor.insert("hot_plug_vfio".into(), Value::String("no-port".into()));
    let ports = qemu
        .get("pcie_root_port")
        .filter(|v| v.as_integer().is_some_and(|n| n > 0))
        .ok_or("Fabric reference has no PCIe root ports")?;
    hypervisor.insert("pcie_root_port".into(), ports.clone());
    let overridden: Value = toml::from_str(kubelet_override.unwrap_or(""))
        .map_err(|e| format!("Invalid kubelet override: {e}"))?;
    let runtime = overridden
        .get("runtime")
        .filter(|v| v.get("pod_resource_api_sock").is_some())
        .or_else(|| reference.get("runtime"))
        .ok_or("Fabric reference has no runtime configuration")?;
    let socket = absolute(runtime, "pod_resource_api_sock", directory)?;
    let reference_agent = reference
        .get("agent")
        .and_then(|a| a.get("kata"))
        .ok_or("Fabric reference has no Kata agent configuration")?;
    let mut agent = Table::new();
    for key in [
        "dial_timeout_ms",
        "reconnect_timeout_ms",
        "create_container_timeout",
        "launch_process_timeout",
    ] {
        let value = reference_agent
            .get(key)
            .filter(|v| v.as_integer().is_some_and(|n| n > 0))
            .ok_or_else(|| format!("Fabric reference has no positive {key}"))?;
        agent.insert(key.into(), value.clone());
    }
    hypervisor.insert(
        "guest_extension_images".into(),
        Value::Array(vec![Value::Table(extension)]),
    );
    let data = Value::Table(Table::from_iter([
        (
            "agent".into(),
            Value::Table(Table::from_iter([("kata".into(), Value::Table(agent))])),
        ),
        (
            "hypervisor".into(),
            Value::Table(Table::from_iter([(
                "qemu".into(),
                Value::Table(hypervisor),
            )])),
        ),
        (
            "runtime".into(),
            Value::Table(Table::from_iter([
                ("vfio_mode".into(), Value::String("guest-kernel".into())),
                ("pod_resource_api_sock".into(), socket),
            ])),
        ),
    ]));
    toml::to_string(&data).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    const REFERENCE: &str = "[hypervisor.qemu]\nkernel='/opt/kata/nvidia-kernel'\npcie_root_port=8\n[runtime]\npod_resource_api_sock='/var/lib/kubelet/pod-resources/kubelet.sock'\n[[hypervisor.qemu.guest_extension_images]]\nname='gpu'\npath='/opt/kata/gpu.img'\nverity_params='root_hash=measured salt=trusted'\n[agent.kata]\ndial_timeout_ms=1000\nreconnect_timeout_ms=1200000\ncreate_container_timeout=1200\nlaunch_process_timeout=15\n";

    #[test]
    fn fabric_uses_cpu_base_with_matching_kernel_and_measured_fabric_stack() {
        let derived = derive(REFERENCE, "/prefix/opt/kata-test", None).unwrap();
        let parsed: Value = toml::from_str(&derived).unwrap();
        let qemu = &parsed["hypervisor"]["qemu"];
        assert_eq!(
            qemu["kernel"].as_str(),
            Some("/prefix/opt/kata-test/nvidia-kernel")
        );
        assert_eq!(
            qemu["guest_extension_images"][0]["path"].as_str(),
            Some("/prefix/opt/kata-test/gpu.img")
        );
        assert_eq!(
            qemu["guest_extension_images"][0]["verity_params"].as_str(),
            Some("root_hash=measured salt=trusted")
        );
        assert_eq!(qemu["cold_plug_vfio"].as_str(), Some("root-port"));
        assert_eq!(
            parsed["runtime"]["vfio_mode"].as_str(),
            Some("guest-kernel")
        );
        assert!(qemu.get("image").is_none());
        assert!(qemu.get("kernel_params").is_none());
        assert_eq!(
            parsed["agent"]["kata"]["reconnect_timeout_ms"].as_integer(),
            Some(1200000)
        );
    }

    #[test]
    fn preserves_the_distributions_kubelet_socket() {
        let derived = derive(REFERENCE, "/opt/kata", Some("[runtime]\npod_resource_api_sock='/var/lib/k0s/kubelet/pod-resources/kubelet.sock'\n")).unwrap();
        let parsed: Value = toml::from_str(&derived).unwrap();
        assert_eq!(
            parsed["runtime"]["pod_resource_api_sock"].as_str(),
            Some("/var/lib/k0s/kubelet/pod-resources/kubelet.sock")
        );
        assert!(parsed["hypervisor"]["qemu"]
            .get("pod_resource_api_sock")
            .is_none());
    }

    #[test]
    fn incomplete_or_confidential_references_fail_before_installation() {
        for reference in [
            REFERENCE.replace("root_hash=measured salt=trusted", ""),
            REFERENCE.replace("name='gpu'", "name='other'"),
            REFERENCE.replace(
                "[hypervisor.qemu]",
                "[hypervisor.qemu]\nconfidential_guest=true",
            ),
            REFERENCE.replace("'/opt/kata/gpu.img'", "'../gpu.img'"),
            REFERENCE.replace("reconnect_timeout_ms=1200000", "reconnect_timeout_ms=0"),
        ] {
            assert!(derive(&reference, "/opt/kata", None).is_err());
        }
    }
}
