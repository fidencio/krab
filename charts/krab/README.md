# KRAB Helm chart

KRAB is an umbrella chart for a Kata Containers reference architecture.

## Dependencies

| Dependency | Scope |
| --- | --- |
| node-feature-discovery | Enabled by default; override `node-feature-discovery.enabled` |
| kata-deploy | Enabled by default; override `kata-deploy.enabled` |
| kata-device-plugin | Override `kata-device-plugin.enabled`; falls back to `nvidia.enabled` |
| kata-device-provisioner | Override `kata-device-provisioner.enabled`; falls back to `nvidia.enabled` |

KRAB owns the shared NFD installation, so
`kata-deploy.node-feature-discovery.enabled` and
`kata-device-provisioner.node-feature-discovery.enabled` must remain `false`.

The device plugin's default NVSwitch fabric admission policy requires Kubernetes
1.30 or later. It restricts requests for `nvidia.com/nvswitch-fabric` to
namespaces listed in `kata-device-plugin.fabricOwnerNamespaces`.

Every dependency can be enabled or disabled independently. For example, use
`--set kata-deploy.enabled=false` to manage the remaining components without
installing Kata. Use `--set kata-device-plugin.enabled=false` to omit only the
device plugin from a GPU deployment. Explicit component switches take precedence
over the legacy `nvidia.enabled` default.

The device plugin selects NVIDIA GPU hardware using NFD's
`feature.node.kubernetes.io/pci-0302_10de.present=true` label. This works with
VFIO-bound GPUs and independently of Kata installation. With shared NFD
disabled, an existing NFD installation must supply that label. KRAB clears the
upstream chart's `katacontainers.io/kata-runtime` selector during Helm merging.

When Kata deployment is disabled, KRAB installs the pinned Kata CPU feature
rules if shared NFD is enabled or the NFD API already exists in the cluster.
NFD sets the AMD SNP and Intel TDX capability labels and advertises their key
counts before provisioning selects nodes. These are ordinary chart resources;
the provisioner's post-install dispatcher waits for NFD to publish the labels.
When Kata deployment is enabled, Kata continues to own those rules.

Disabling an already installed component during `helm upgrade` removes it through
Helm's normal lifecycle, including the component's cleanup hooks.

## NVLink fabric partitions

Profiles that bind the NVSwitch fabric for a Service VM require a published
Fabric Manager view before the device plugin advertises tenant GPUs. The chart
deploys one Service VM pod per node labeled
`kata.feature.node.kubernetes.io/managed-fabric=true` when enabled. The
pod holds the whole fabric and runs `fmclient` inside the Service VM.

KRAB enables the Service VM and `bindFabric` by default for HGX Hx00
passthrough, HGX Bx00 passthrough and CC, and HGX Rx00 passthrough and CC.
Turning off the Service VM leaves the fabric on the host and makes new
GPU-only deployments request individual GPUs. Protected PCIe profiles
manage their fabric independently.

When switching existing nodes to GPU-only use, drain their GPU workloads
and stop the Service VM before reprovisioning. The device plugin persists
the published view independently of fabric binding. Clear the saved
`/var/run/kata-device-plugin/fabric-view.json` on each affected node while
the plugin is stopped before restarting it in GPU-only mode.

The builder selects one GPU mode per hardware family in a deployment.
Fabric Manager can activate multiple non-overlapping partitions on a node.
The Service VM publishes those partitions in one view.

Review the Service VM settings after selecting an eligible GPU profile.
They appear in the web builder's NVLink section and in the terminal's
Advanced settings. KRAB defaults to the distroless glibc
image `ghcr.io/kata-containers/krab-fmclient:0.1.0-rc.1` and creates the
`<release>-fabric` RuntimeClass for the Service VM. Generated values
include the image, the partition layout, and the name of the class KRAB
creates under `fabricService.managedRuntimeClassName`. The builder enables
the NVIDIA CPU base profile and installs a KRAB-only
`kata-qemu-nvidia-fabric-runtime-rs` handler for this class. It does not enable
the GPU passthrough handler solely for fabric management. The fabric class is
restricted to the infrastructure namespace and has no GPU CC readiness selector.
The Service VM claims management devices and requests zero GPUs. Tenant pods
use their own GPU RuntimeClass, including SNP or TDX for confidential VMs.

Kubernetes does not allow changing the handler of an existing RuntimeClass.
If an upgrade requires a different handler, delete the RuntimeClass named in
the error message and retry the upgrade. For example, run
`kubectl delete runtimeclass krab-fabric`.

Helm recreates the RuntimeClass with the new handler. Existing pods continue
running, but new pods that require this RuntimeClass cannot start until it is
recreated. Restart existing pods to use the new handler.

Offline `helm template` runs cannot detect handler changes.

The **EROFS snapshotter is a hard dependency for NVIDIA deployments using the
fabric service, including when tenant GPU workloads use Nydus**. KRAB configures
EROFS for the service VM independently of the tenant snapshotter. Every node
hosting the service VM needs the host EROFS prerequisites. Disabling KRAB's EROFS
utility installation means those utilities must already be provided.

The Service VM pod requests and limits are `2` CPU and `4Gi` of memory, based
on NVIDIA's [reference sizing]. With the CPU profile tested for Kata 4.5.0,
the guest boots with three vCPUs and 4,224 MiB after Kata adds its guest overhead
and rounds up the vCPU count. Kubernetes counts RuntimeClass pod overhead
separately when placing the pod. For a custom RuntimeClass, verify the guest
size with that handler.

The CPU base supplies the NVIDIA guest image. KRAB's node stage adds the matching
NVIDIA kernel, measured GPU extension, and management-device cold-plug settings
before CRI registration. It also inherits the NVIDIA agent initialization
timeouts: the fabric stack starts before the agent, so the CPU base's short
connection budget is insufficient. The extension supplies Fabric Manager, NVLSM, and their
required modules and libraries. NVRC starts Fabric Manager in shared NVSwitch mode when
it detects the fabric-only PCI topology. The container runs `fmclient` with
a Fabric Manager SDK that matches the version in the guest.

For direct Helm installs, use `kata-deploy.deploymentMode: job`. The chart
enables the Service VM when an enabled
non-Protected-PCIe provisioner profile sets `bindFabric: true`. Include Kata
Deploy's `qemu-nvidia-cpu-runtime-rs` shim values and enable the EROFS snapshotter.
KRAB installs the GPU extension for its private fabric handler. For GPU-only passthrough
with hand-authored values, set `bindFabric: false` on the affected profiles.
The generated RuntimeClass uses Kubernetes 1.30 or later and is restricted
to the release namespace. KRAB's generated values authorize that namespace
in the device plugin. For hand-authored Helm values in another namespace,
set `kata-device-plugin.fabricOwnerNamespaces` to include it.

For an existing Kata installation, set `fabricService.runtimeClassName`
to a class whose guest runs Fabric Manager in shared NVSwitch mode.
`fabricService.image` can override KRAB's image. Supply a glibc image
with a long-running entrypoint, `/usr/local/bin/fmclient`, and an SDK
matching Fabric Manager in the guest. For the image built from the
upstream [fmclient Dockerfile], set `fabricService.command: [sleep, infinity]`.

Select an NVLink layout in the builder or set `fabricService.partitionLayout`
to `"8"`, `"4,4"`, `"4,2,2"`, `"2,2,2,2"`, or `"1,1,1,1,1,1,1,1"`.
The default is `"8"`, one partition with all eight GPUs. Each Service VM
in the release applies the same layout whenever it starts, including after
a node reboot. The bundled client looks up the node's supported partitions,
reuses any compatible active partitions, activates the rest, and publishes
the complete layout. The startup hook fails if the layout conflicts with
active partitions or the node does not support it. Image overrides must
include an `fmclient` with `--activate-layout` support.

A workload requests one unit of the advertised resource to get the whole
partition. Check the node's allocatable resources before submitting the
workload. For example, an active four-GPU partition uses:

```yaml
resources:
  limits:
    nvidia.com/nvlink-4gpu: 1
```

Use `nvidia.com/gpu: 1` for an advertised single-GPU partition.
Use `nvidia.com/nvlink-2gpu` or `nvidia.com/nvlink-8gpu` for an advertised
two- or eight-GPU partition. Fabric Manager determines which sizes and IDs are
available. Drain workloads on affected GPUs before regrouping their
partitions or replacing the Service VM pod. The chart uses an OnDelete update
strategy so an upgrade does not automatically replace the fabric holder.

[reference sizing]: https://docs.nvidia.com/datacenter/tesla/fabric-manager-user-guide/#preparing-the-service-virtual-machine
[fmclient Dockerfile]: https://github.com/kata-containers/kata-device-plugin/blob/v0.3.0/crates/fmclient/Dockerfile

## NVIDIA profiles

The chart expects kata-device-provisioner to support multiple profiles in one
release:

```yaml
nvidia:
  enabled: true

kata-device-provisioner:
  profiles:
    HGX-Hx00-PPCIE-TDX:
      enabled: true
      ccMode: ppcie
      nodeSelector:
        kata.feature.node.kubernetes.io/nvidia-hopper: "true"
        kata.feature.node.kubernetes.io/nvidia-nvswitch: "true"
        intel.feature.node.kubernetes.io/tdx: "true"
```

## Installation

KRAB uses generated-values format 2. Regenerate values
with this builder; format 1 and unversioned values are not imported.

Install the chart with:

```sh
helm upgrade --install krab \
  oci://ghcr.io/kata-containers/krab \
  --version 0.5.0-rc.1 \
  --namespace kata-system \
  --create-namespace \
  --values values.yaml
```

The conditional NVIDIA dependencies are consumed from their published
prereleases.

For TDX deployments, generated values enable the pinned
[`intel-tdx-qgs`](https://github.com/intel/confidential-computing.tee.dcap.k8s.qgs)
dependency, including its Intel SGX device plugin. Both target nodes labeled
`intel.feature.node.kubernetes.io/tdx=true`. QGS is disabled by default and for
selections without a TDX runtime.

The upstream default is Offline certificate provisioning. To retrieve
certificates from Intel PCS, configure Online mode in your values:

```yaml
intel-tdx-qgs:
  enabled: true
  tdxQuoteGenerationService:
    mode: Online
  pcsApiKey:
    secretName: intel-pcs-api-key
```

An optional PCS API key belongs in an existing Secret in the release namespace,
under the `api-key` data key. Online mode also supports anonymous requests.
Offline and External modes require certificates supplied separately, as described
in the upstream documentation. If an SGX device plugin is already installed, set
`intel-tdx-qgs.intel-sgx-plugin.enabled=false`.

The builder exposes QGS as an independent Deploy/Skip component. When enabled,
Advanced deployment configuration lets you choose the certificate provisioning
mode, an existing PCS API key secret, and whether to deploy the SGX plugin. These
settings also apply to Custom deployments and survive values import.
