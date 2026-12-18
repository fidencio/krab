import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test, { after } from 'node:test'
import { parse, parseAllDocuments } from 'yaml'
import catalogData from '../src/generated/catalog.json' with { type: 'json' }
import {
  buildValuesBundle,
  createAdvancedConfiguration,
  type ExplorerCatalog,
  type FamilySelections,
  type VendorCatalog,
} from '../src/lib/artifacts.ts'

const catalog = catalogData as ExplorerCatalog
const chart = resolve(import.meta.dirname, '../charts/krab')
const precheckChart = resolve(import.meta.dirname, '../charts/precheck')
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'krab-helm-render-'))
after(() => rmSync(temporaryDirectory, { recursive: true, force: true }))

function helm(...args: string[]) {
  return execFileSync('helm', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
}

function packagedChart(source: string) {
  const directory = mkdtempSync(join(temporaryDirectory, 'package-'))
  helm('package', source, '--destination', directory)
  const archives = readdirSync(directory).filter((name) => name.endsWith('.tgz'))
  assert.equal(archives.length, 1, `${source} should produce one chart archive`)
  return join(directory, archives[0])
}

type Manifest = {
  apiVersion: string
  kind: string
  metadata: { name: string; namespace?: string; annotations?: Record<string, string> }
  spec?: { template?: { spec?: { nodeSelector?: Record<string, string> } } }
}

function verifyManifests(rendered: string, caseName: string) {
  const documents = parseAllDocuments(rendered, { uniqueKeys: true })
  const identities = new Set<string>()
  const resources: Manifest[] = []
  for (const [index, document] of documents.entries()) {
    assert.deepEqual(document.errors, [], `${caseName}: YAML document ${index + 1} is invalid`)
    const resource = document.toJS() as Manifest | null
    if (!resource) continue
    assert.ok(resource.apiVersion, `${caseName}: document ${index + 1} has no apiVersion`)
    assert.ok(resource.kind, `${caseName}: document ${index + 1} has no kind`)
    assert.ok(resource.metadata?.name, `${caseName}: document ${index + 1} has no name`)
    const identity = [resource.apiVersion, resource.kind, resource.metadata.namespace ?? '', resource.metadata.name].join('/')
    assert.ok(!identities.has(identity), `${caseName}: duplicate resource ${identity}`)
    identities.add(identity)
    resources.push(resource)
  }
  assert.ok(resources.length > 0, `${caseName}: no Kubernetes resources rendered`)
  return resources
}

function renderCase(caseName: string, archive: string, values?: string) {
  const args = ['template', 'krab', archive, '--namespace', 'kata-system']
  if (values) {
    const path = join(temporaryDirectory, `${caseName.replace(/[^a-z0-9-]+/gi, '-')}.yaml`)
    writeFileSync(path, values)
    args.push('--values', path)
  }
  const rendered = helm(...args)
  const resources = verifyManifests(rendered, caseName)
  const hasSource = (name: string) => rendered.includes(`# Source: krab/charts/${name}/templates/`)
  assert.ok(hasSource('node-feature-discovery'), `${caseName}: NFD did not render`)
  const configuration = values ? parseAllDocuments(values)[0].toJS() : null
  const qgsEnabled = Boolean(configuration?.['intel-tdx-qgs']?.enabled)
  const tdxSelected = configuration?.global?.krab?.nvidiaCpuTees?.includes('tdx') || Object.entries(configuration?.['kata-deploy']?.shims ?? {})
    .some(([id, shim]) => id.includes('-tdx-') && (shim as { enabled?: boolean }).enabled)
  assert.equal(qgsEnabled, tdxSelected, `${caseName}: TDX enables QGS`)
  if (qgsEnabled) {
    const daemonSets = resources.filter((resource) => resource.kind === 'DaemonSet' &&
      /qgs|sgx/.test(resource.metadata.name))
    assert.equal(daemonSets.length, 2, `${caseName}: QGS and SGX plugin`)
    for (const resource of daemonSets) {
      assert.equal(resource.spec?.template?.spec?.nodeSelector?.['intel.feature.node.kubernetes.io/tdx'],
        'true', `${caseName}: ${resource.metadata.name} targets TDX nodes`)
    }
  }
  assert.equal(hasSource('intel-tdx-qgs'), qgsEnabled, `${caseName}: QGS gate`)
  assert.ok(hasSource('kata-deploy'), `${caseName}: kata-deploy did not render`)
  const gpuEnabled = values ? Boolean(parseAllDocuments(values)[0].toJS()?.nvidia?.enabled) : false
  assert.equal(hasSource('kata-device-plugin'), gpuEnabled, `${caseName}: device plugin gate`)
  assert.equal(hasSource('kata-device-provisioner'), gpuEnabled, `${caseName}: provisioner gate`)
  assert.ok(!rendered.includes('# Source: krab/charts/kata-deploy/charts/node-feature-discovery/'),
    `${caseName}: kata-deploy installed a duplicate NFD release`)
  assert.ok(!rendered.includes('# Source: krab/charts/kata-device-provisioner/charts/node-feature-discovery/'),
    `${caseName}: provisioner installed a duplicate NFD release`)
  return resources
}

function generatedValues(vendor: VendorCatalog, selections: FamilySelections = {}, shimIds: string[] = []) {
  return buildValuesBundle(
    catalog,
    vendor,
    selections,
    { distributionId: 'kubeadm', selinuxEnabled: false, architectures: shimIds.length ? [...new Set(vendor.runtime.shims.filter(shim => shimIds.includes(shim.id)).flatMap(shim => shim.supportedArches))] : ['amd64'] },
    { selectedShimIds: shimIds, runtimeHttpsProxy: '', runtimeNoProxy: '', nvidiaDcgmEnabled: false },
    createAdvancedConfiguration(),
  )
}

test('packaged KRAB defaults and precheck chart lint and render as unique YAML resources', () => {
  helm('lint', '--strict', chart)
  helm('lint', '--strict', precheckChart)
  const krabArchive = packagedChart(chart)
  const precheckArchive = packagedChart(precheckChart)
  const defaults = renderCase('KRAB defaults', krabArchive)
  assert.ok(!defaults.some(({ metadata }) => metadata.name === 'krab-fabric'))
  const precheck = helm('template', 'krab-precheck', precheckArchive, '--namespace', 'krab-precheck')
  const resources = verifyManifests(precheck, 'precheck defaults')
  assert.equal(resources.filter((resource) => resource.kind === 'Job').length, 2)
  assert.ok(resources.some((resource) => resource.kind === 'ConfigMap'))
})

test('managed fabric upgrades only suggest deleting a class owned by this release', () => {
  // Offline Helm renders cannot look up a live RuntimeClass.
  const fixture = mkdtempSync(join(temporaryDirectory, 'fabric-upgrade-'))
  mkdirSync(join(fixture, 'templates'))
  writeFileSync(join(fixture, 'Chart.yaml'), 'apiVersion: v2\nname: fixture\nversion: 0.1.0\n')
  copyFileSync(join(chart, 'templates/_fabric-service.tpl'), join(fixture, 'templates/_fabric-service.tpl'))
  writeFileSync(join(fixture, 'templates/check.yaml'),
    '{{ include "krab.checkFabricHandler" (dict "class" .Values.live "handler" "new-handler" "release" .Release) }}')

  function check(handler: string, namespace = 'kata-system') {
    const live = {
      handler,
      metadata: {
        name: 'rubin-fabric',
        annotations: {
          'meta.helm.sh/release-name': 'krab',
          'meta.helm.sh/release-namespace': namespace,
        },
      },
    }
    return helm('template', 'krab', fixture, '--namespace', 'kata-system', '--is-upgrade',
      '--set-json', 'live=' + JSON.stringify(live))
  }

  helm('template', 'krab', fixture, '--is-upgrade')
  check('new-handler')
  assert.throws(() => check('old-handler'), /old-handler.*new-handler.*kubectl delete runtimeclass rubin-fabric/)
  assert.throws(() => check('old-handler', 'other'), /Cannot verify release ownership/)
})

test('opt-in Fabric Manager Service VM claims one fabric and activates the default layout', () => {
  const output = helm('template', 'krab', chart, '--namespace', 'kata-system',
    '--set', 'fabricService.enabled=true',
    '--set', 'kata-device-plugin.enabled=true',
    '--set', 'fabricService.image=registry.example.com/fmclient:match-guest',
    '--set', 'fabricService.runtimeClassName=kata-fabric-owner')
  verifyManifests(output, 'fabric Service VM')
  const daemonSet = parseAllDocuments(output).map((doc) => doc.toJS())
    .find((manifest) => manifest?.kind === 'DaemonSet' && manifest.metadata.name === 'krab-fabric')
  assert.ok(daemonSet)
  assert.equal(daemonSet.metadata.namespace, 'kata-system')
  assert.equal(daemonSet.spec.updateStrategy.type, 'OnDelete')
  const pod = daemonSet.spec.template.spec
  assert.equal(pod.runtimeClassName, 'kata-fabric-owner')
  assert.equal(pod.automountServiceAccountToken, false)
  assert.deepEqual(pod.nodeSelector, { 'kata.feature.node.kubernetes.io/managed-fabric': 'true' })
  const plugin = parseAllDocuments(output).map((doc) => doc.toJS())
    .find((manifest) => manifest?.kind === 'DaemonSet' &&
      manifest.metadata.labels?.['app.kubernetes.io/name'] === 'kata-device-plugin')
  assert.ok(plugin)
  assert.deepEqual(pod.tolerations, plugin.spec.template.spec.tolerations)
  assert.deepEqual(pod.tolerations, [{ operator: 'Exists', effect: 'NoSchedule' }])
  const client = pod.containers[0]
  assert.equal(client.image, 'registry.example.com/fmclient:match-guest')
  assert.deepEqual(client.resources.requests, { cpu: '2', memory: '4Gi' })
  assert.deepEqual(client.resources.limits, {
    cpu: '2', memory: '4Gi', 'nvidia.com/nvswitch-fabric': 1,
  })
  assert.equal(client.command, undefined)
  assert.deepEqual(client.lifecycle.postStart.exec.command, [
    '/usr/local/bin/fmclient', '--publish', '--unit=partition', '--activate-layout', '8',
  ])

  const legacy = helm('template', 'krab', chart, '--namespace', 'kata-system',
    '--show-only', 'templates/fabric-service.yaml',
    '--set', 'fabricService.enabled=true',
    '--set', 'fabricService.runtimeClassName=kata-fabric-owner',
    '--set-string', 'fabricService.image=',
    '--set-string', 'fabricService.partitionLayout=')
  const legacyContainer = parseAllDocuments(legacy)[0].toJS().spec.template.spec.containers[0]
  assert.equal(legacyContainer.image, 'ghcr.io/kata-containers/krab-fmclient:0.1.0-rc.1')
  assert.deepEqual(legacyContainer.lifecycle.postStart.exec.command, client.lifecycle.postStart.exec.command)

  const withCommand = helm('template', 'krab', chart, '--namespace', 'kata-system',
    '--show-only', 'templates/fabric-service.yaml',
    '--set', 'fabricService.enabled=true',
    '--set', 'fabricService.image=registry.example.com/fmclient:match-guest',
    '--set', 'fabricService.runtimeClassName=kata-fabric-owner',
    '--set-string', 'fabricService.partitionLayout=4\\,2\\,2',
    '--set-json', 'fabricService.command=["sleep","infinity"]',
    '--set-json', 'kata-device-plugin.tolerations=[{"key":"dedicated","operator":"Exists"}]')
  const override = parseAllDocuments(withCommand)[0].toJS()
  const container = override.spec.template.spec.containers[0]
  assert.deepEqual(override.spec.template.spec.tolerations, [{ key: 'dedicated', operator: 'Exists' }])
  assert.deepEqual(container.command, ['sleep', 'infinity'])
  assert.deepEqual(container.lifecycle.postStart.exec.command, [
    '/usr/local/bin/fmclient', '--publish', '--unit=partition', '--activate-layout', '4,2,2',
  ])
})

test('direct Helm installs default to the Service VM for shared-fabric profiles', () => {
  const args = ['template', 'krab', chart, '--namespace', 'kata-system',
    '--set', 'kata-device-provisioner.enabled=true',
    '--set', 'kata-device-provisioner.profiles.gpu.enabled=true',
    '--set', 'kata-device-provisioner.profiles.gpu.bindFabric=true',
    '--set', 'kata-deploy.shims.qemu-nvidia-cpu-runtime-rs.enabled=true',
    '--set-json', 'kata-deploy.shims.qemu-nvidia-cpu-runtime-rs.supportedArches=["amd64"]',
    '--set-json', 'kata-deploy.snapshotter.setup=["erofs"]']
  const hasService = (mode: string, ...overrides: string[]) => {
    const output = helm(...args, '--set-string',
      `kata-device-provisioner.profiles.gpu.ccMode=${mode}`, ...overrides)
    return parseAllDocuments(output).some((doc) => {
      const item = doc.toJS()
      return item?.kind === 'DaemonSet' && item.metadata.name === 'krab-fabric'
    })
  }
  assert.equal(hasService('off'), true)
  assert.equal(hasService('off', '--set', 'fabricService.enabled=false'), false)
  assert.equal(hasService('ppcie'), false)
  for (const mode of ['off', 'on']) {
    const path = join(temporaryDirectory, `fabric-bare-${mode}.yaml`)
    writeFileSync(path, `kata-device-provisioner:\n  profiles:\n    gpu:\n      ccMode: ${mode}\n`)
    const output = helm(...args, '--values', path)
    const runtimeClass = parseAllDocuments(output).map((doc) => doc.toJS())
      .find((item) => item?.kind === 'RuntimeClass' && item.metadata.name === 'krab-fabric')
    assert.ok(runtimeClass)
    assert.equal(runtimeClass.scheduling.nodeSelector['kata-deploy.katacontainers.io/default'], 'true')
  }
})

test('Rubin CC deploys with the bundled fmclient image and restricted Service VM runtime', () => {
  const vendor = catalog.vendors.find(({ id }) => id === 'nvidia')!
  const scopedCatalog = { ...catalog, plannedArchitecture: { ...catalog.plannedArchitecture, namespace: 'gpu-system' } }
  const advanced = createAdvancedConfiguration()
  advanced.fabricService = {
    enabled: true, image: '', runtimeClassName: '', partitionLayout: '1,1,1,1,1,1,1,1',
  }
  const values = buildValuesBundle(
    scopedCatalog, vendor, { rubin: { enabled: true, modeId: 'on', cpuTeeIds: ['tdx'] } },
    { distributionId: 'kubeadm', selinuxEnabled: false, architectures: ['amd64'] },
    { selectedShimIds: [], runtimeHttpsProxy: '', runtimeNoProxy: '', nvidiaDcgmEnabled: false },
    advanced, 'rubin',
  )
  assert.deepEqual(parse(values).fabricService, {
    enabled: true,
    image: 'ghcr.io/kata-containers/krab-fmclient:0.1.0-rc.1',
    managedRuntimeClassName: 'rubin-fabric',
    partitionLayout: '1,1,1,1,1,1,1,1',
  })
  const path = join(temporaryDirectory, 'rubin-service.yaml')
  writeFileSync(path, values)
  const output = helm('template', 'krab', chart, '--namespace', 'gpu-system',
    '--values', path, '--set', 'kata-deploy.env.multiInstallSuffix=example')
  verifyManifests(output, 'Rubin with generated fabric runtime')
  assert.match(output, /--bind-fabric/)
  const manifests = parseAllDocuments(output).map((doc) => doc.toJS())
  const shim = manifests.find((item) => item?.metadata.name === 'kata-qemu-nvidia-cpu-runtime-rs-example')
  const runtime = manifests.find((item) => item?.kind === 'RuntimeClass' &&
    item.metadata.name === 'rubin-fabric')
  assert.ok(shim)
  assert.ok(runtime)
  assert.equal(runtime.handler, 'kata-qemu-nvidia-fabric-runtime-rs-example')
  assert.notEqual(runtime.handler, shim.handler)
  assert.deepEqual(runtime.overhead, shim.overhead)
  assert.equal(manifests.some(item => item?.metadata?.name === 'kata-qemu-nvidia-gpu-runtime-rs-example'), false)
  const configs = manifests.find(item => item?.kind === 'ConfigMap' && item.metadata.name === 'krab-runtime-configs')
  assert.match(configs.data['custom-runtimes.list'], /^kata-qemu-nvidia-fabric-runtime-rs-example:qemu-nvidia-cpu-runtime-rs:erofs::amd64/m)
  assert.equal(configs.data['krab-fabric-handler'], runtime.handler)
  assert.equal(configs.data['krab-custom-runtimes-enabled'], 'true')
  assert.ok(parse(values)['kata-deploy'].snapshotter.setup.includes('erofs'))
  assert.ok(parse(values)['kata-deploy'].snapshotter.setup.includes('nydus'))
  assert.equal(runtime.scheduling.nodeSelector['kata-deploy.katacontainers.io/example'], 'true')
  assert.equal(runtime.scheduling.nodeSelector['kata.feature.node.kubernetes.io/managed-fabric'], 'true')
  assert.equal(runtime.scheduling.nodeSelector['nvidia.com/cc.ready.state'], undefined)
  const daemonSet = manifests.find((item) => item?.kind === 'DaemonSet' && item.metadata.name === 'krab-fabric')
  assert.ok(daemonSet)
  assert.equal(daemonSet.spec.template.spec.runtimeClassName, runtime.metadata.name)
  const override = helm('template', 'krab', chart, '--namespace', 'gpu-system',
    '--values', path, '--set', 'fabricService.runtimeClassName=external-fabric')
  const overridden = parseAllDocuments(override).map((doc) => doc.toJS())
  assert.equal(overridden.some((item) => item?.kind === 'RuntimeClass' &&
    item.metadata.name === 'rubin-fabric'), false)
  assert.equal(overridden.find((item) => item?.kind === 'DaemonSet' &&
    item.metadata.name === 'krab-fabric').spec.template.spec.runtimeClassName, 'external-fabric')

  assert.deepEqual(daemonSet.spec.template.spec.containers[0].lifecycle.postStart.exec.command, [
    '/usr/local/bin/fmclient', '--publish', '--unit=partition',
    '--activate-layout', '1,1,1,1,1,1,1,1',
  ])
  assert.equal(daemonSet.spec.template.spec.containers[0].image,
    'ghcr.io/kata-containers/krab-fmclient:0.1.0-rc.1')
  const policy = manifests.find((item) => item?.kind === 'ValidatingAdmissionPolicy' &&
    item.metadata.name === 'rubin-fabric.gpu-system.krab')
  assert.ok(policy)
  assert.match(policy.spec.matchConditions[0].expression, /rubin-fabric/)
  assert.match(policy.spec.validations[0].expression, /request.namespace == "gpu-system"/)
  const binding = manifests.find((item) => item?.kind === 'ValidatingAdmissionPolicyBinding' &&
    item.metadata.name === policy.metadata.name)
  assert.deepEqual(binding?.spec.validationActions, ['Deny'])
  assert.equal(daemonSet.metadata.namespace, 'gpu-system')
  const devicePluginBinding = manifests.find((item) => item?.kind === 'ValidatingAdmissionPolicyBinding' &&
    item.metadata.name.endsWith('kata-device-plugin-fabric-owner'))
  assert.ok(devicePluginBinding)
  assert.deepEqual(devicePluginBinding.spec.matchResources.namespaceSelector.matchExpressions, [
    { key: 'kubernetes.io/metadata.name', operator: 'NotIn', values: ['gpu-system'] },
  ])
})

test('fabric CPU handler preserves user runtimes and reaches every node stage', () => {
  const args = ['template', 'krab', chart, '--namespace', 'kata-system',
    '--set', 'fabricService.enabled=true',
    '--set', 'kata-deploy.shims.qemu-nvidia-cpu-runtime-rs.enabled=true',
    '--set-json', 'kata-deploy.shims.qemu-nvidia-cpu-runtime-rs.supportedArches=["amd64"]',
    '--set-json', 'kata-deploy.snapshotter.setup=["erofs"]',
    '--set', 'kata-deploy.customRuntimes.enabled=true',
    '--set-json', 'kata-deploy.customRuntimes.runtimes=' + JSON.stringify({
      user: {
        baseConfig: 'qemu-runtime-rs',
        runtimeClass: 'apiVersion: node.k8s.io/v1\nkind: RuntimeClass\nmetadata:\n  name: user-runtime\nhandler: kata-user',
        dropIn: '[hypervisor.qemu]\ndefault_vcpus=3\n',
      },
    })]
  const manifests = parseAllDocuments(helm(...args)).map(doc => doc.toJS())
  const config = manifests.find(item => item?.kind === 'ConfigMap' && item.metadata.name === 'krab-runtime-configs')
  assert.match(config.data['custom-runtimes.list'], /^kata-user:qemu-runtime-rs:/m)
  assert.match(config.data['custom-runtimes.list'], /^kata-qemu-nvidia-fabric-runtime-rs:qemu-nvidia-cpu-runtime-rs:erofs::amd64$/m)
  assert.equal(config.data['dropin-kata-user.toml'], '[hypervisor.qemu]\ndefault_vcpus=3\n')
  assert.ok(config.data['krab-artifact-shims-x86-64'].split(/\s+/).includes('qemu-nvidia-gpu-runtime-rs'))
  const jobs = manifests.filter(item => item?.kind === 'ConfigMap')
    .flatMap(item => Object.values(item.data ?? {}))
    .filter((source): source is string => typeof source === 'string' && source.includes('krab-node-setup'))
    .map(source => parse(source)).filter(item => item?.kind === 'Job')
  assert.equal(jobs.length, 2)
  for (const job of jobs) {
    const pod = job.spec.template.spec
    assert.equal(pod.volumes.find((v: {name: string}) => v.name === 'custom-configs').configMap.name, config.metadata.name)
    for (const container of [...pod.initContainers, ...pod.containers]) {
      assert.equal(container.volumeMounts.filter((m: {name: string}) => m.name === 'custom-configs').length, 1)
      if (container.name === 'krab-node-setup') {
        assert.ok(container.args.includes('--fabric-handler-file'))
      } else {
        const shims = container.env.find((e: {name: string}) => e.name === 'SHIMS_X86_64')
        if (container.name === 'artifacts') {
          assert.deepEqual(shims.valueFrom.configMapKeyRef, {
            name: config.metadata.name, key: 'krab-artifact-shims-x86-64',
          })
        } else if (shims) {
          assert.equal(shims.value.includes('qemu-nvidia-gpu-runtime-rs'), false)
        }
        const flags = container.env.filter((e: {name: string}) => e.name === 'CUSTOM_RUNTIMES_ENABLED')
        assert.equal(flags.length, 1)
        assert.deepEqual(flags[0].valueFrom.configMapKeyRef, {
          name: config.metadata.name, key: 'krab-custom-runtimes-enabled',
        })
      }
    }
  }
  assert.throws(() => helm(...args, '--set-json', 'kata-deploy.snapshotter.setup=["nydus"]'), /requires the EROFS snapshotter/)
  assert.throws(() => helm(...args, '--set', 'kata-deploy.deploymentMode=daemonset'), /requires kata-deploy.deploymentMode=job/)
})

test('packaged KRAB chart renders each selectable runtime shim', async (t) => {
  const archive = packagedChart(chart)
  for (const vendor of catalog.vendors) {
    for (const shim of vendor.runtime.shims.filter((item) => item.userSelectable !== false)) {
      const caseName = `${vendor.id} runtime ${shim.id}`
      await t.test(caseName, () => {
        renderCase(caseName, archive, generatedValues(vendor, {}, [shim.id]))
      })
    }
  }
})

test('packaged KRAB chart renders each GPU family, mode, and CPU TEE', async (t) => {
  const archive = packagedChart(chart)
  for (const vendor of catalog.vendors.filter((item) => item.hardwareFamilies.length > 0)) {
    for (const family of vendor.hardwareFamilies.filter((item) => item.availability === 'available')) {
      for (const mode of family.modes) {
        for (const teeId of mode.supportedCpuTeeIds.length > 0 ? mode.supportedCpuTeeIds : [null]) {
          const caseName = `${vendor.id} ${family.id} ${mode.id} ${teeId ?? 'passthrough'}`
          const selections = { [family.id]: { enabled: true, modeId: mode.id, cpuTeeIds: teeId ? [teeId] : [] } }
          await t.test(caseName, () => {
            const resources = renderCase(caseName, archive, generatedValues(vendor, selections))
            assert.equal(resources.some((item) => item.kind === 'DaemonSet' &&
              item.metadata.name === 'krab-fabric'), mode.requiresFabricService)
          })
        }
      }
    }
  }
})

test('Custom CPU and GPU selections render together with advanced runtime settings', () => {
  const archive = packagedChart(chart)
  const vendor = catalog.vendors.find((item) => item.id === 'custom')!
  const advanced = createAdvancedConfiguration()
  advanced.nodeSelector = [{ key: 'kubernetes.io/arch', value: 'amd64' }]
  advanced.nodeAffinity = [{ key: 'kubernetes.io/arch', operator: 'In', values: ['amd64'] }]
  advanced.tolerations = [{ key: 'dedicated', operator: 'Equal', value: 'kata', effect: 'NoSchedule' }]
  advanced.scheduledReconcileEnabled = true
  advanced.images.kataDeploy.pullSecrets = ['registry-key']
  const values = buildValuesBundle(
    catalog,
    vendor,
    { hopper: { enabled: true, modeId: 'ppcie', cpuTeeIds: ['tdx'] } },
    { distributionId: 'rke2', selinuxEnabled: true, architectures: ['amd64'] },
    { selectedShimIds: ['qemu-tdx-runtime-rs'], runtimeHttpsProxy: '', runtimeNoProxy: '', nvidiaDcgmEnabled: false },
    advanced,
  )
  const resources = renderCase('Custom mixed advanced', archive, values)
  assert.ok(resources.some((resource) => resource.kind === 'RuntimeClass'))
  assert.ok(resources.some((resource) => resource.kind === 'CronJob'))
})

test('packaged chart enables each dependency independently of the legacy GPU default', () => {
  const archive = packagedChart(chart)
  const names = ['node-feature-discovery', 'kata-deploy', 'kata-device-plugin', 'kata-device-provisioner']
  for (let mask = 0; mask < 16; mask++) {
    for (const legacyGpu of [true, false]) {
      const args = ['template', 'krab', archive, '--namespace', 'kata-system',
        '--set', `nvidia.enabled=${legacyGpu}`,
        '--set', 'kata-device-provisioner.profiles.smoke.enabled=true',
        '--set-string', 'kata-device-provisioner.profiles.smoke.ccMode=off']
      names.forEach((name, index) => args.push('--set', `${name}.enabled=${Boolean(mask & (1 << index))}`))
      const rendered = helm(...args)
      names.forEach((name, index) => assert.equal(
        rendered.includes(`# Source: krab/charts/${name}/templates/`), Boolean(mask & (1 << index)),
        `${name}, combination ${mask}, nvidia.enabled=${legacyGpu}`))
    }
  }
})

test('device plugin renders a hardware selector with Kata deployment disabled', () => {
  const rendered = helm('template', 'krab', chart, '--namespace', 'kata-system',
    '--set', 'kata-device-plugin.enabled=true', '--set', 'kata-deploy.enabled=false')
  const plugin = parseAllDocuments(rendered).map((document) => document.toJS())
    .find((resource) => resource?.kind === 'DaemonSet' &&
      resource.metadata.labels?.['app.kubernetes.io/name'] === 'kata-device-plugin')
  assert.ok(plugin, 'device plugin DaemonSet must render')
  assert.deepEqual(plugin.spec.template.spec.nodeSelector, {
    'feature.node.kubernetes.io/pci-0302_10de.present': 'true',
  })
})

test('CPU feature rules precede GPU provisioning when Kata deployment is disabled', () => {
  const archive = packagedChart(chart)
  const render = (kata: boolean, nfd: boolean, existingNfd = false) => {
    const args = ['template', 'krab', archive, '--namespace', 'kata-system',
      '--set', `kata-deploy.enabled=${kata}`,
      '--set', `node-feature-discovery.enabled=${nfd}`,
      '--set', 'kata-device-provisioner.enabled=true',
      '--set', 'kata-device-provisioner.profiles.cc.enabled=true',
      '--set-string', 'kata-device-provisioner.profiles.cc.ccMode=on',
      '--set-string', 'kata-device-provisioner.profiles.cc.nodeSelector.amd\\.feature\\.node\\.kubernetes\\.io/snp=true']
    if (existingNfd) args.push('--api-versions', 'nfd.k8s-sigs.io/v1alpha1')
    return parseAllDocuments(helm(...args)).map((doc) => doc.toJS()).filter(Boolean)
  }
  const kataRules = render(true, true, true).find((resource) =>
    resource.kind === 'NodeFeatureRule' && resource.metadata.name === 'kata-tee-keys')
  assert.ok(kataRules, 'the pinned Kata chart must render its CPU rules')
  for (const [nfd, existingNfd] of [[true, false], [false, true]]) {
    const resources = render(false, nfd, existingNfd)
    const rules = resources.filter((resource) => resource.kind === 'NodeFeatureRule'
      && resource.spec.rules.some((rule: { name: string }) => rule.name === 'amd.sev-snp'))
    assert.equal(rules.length, 1, 'exactly one CPU feature rule set should render')
    assert.deepEqual(rules[0].spec, kataRules.spec, 'CPU detection must agree with the pinned Kata rules')
    assert.equal(rules[0].metadata.annotations?.['helm.sh/hook'], undefined,
      'feature rules must be ordinary resources applied before post-install dispatchers')
    assert.ok(resources.some((resource) => resource.kind === 'Job'
      && resource.metadata.annotations?.['helm.sh/hook']?.includes('post-install')))
    assert.ok(!resources.some((resource) => resource.kind === 'RuntimeClass'))
  }
  assert.ok(!render(true, true, true).some((resource) =>
    resource.metadata.name === 'krab-kata-system-tee-capabilities'),
  'Kata deployment should keep ownership of its rules when enabled')
  assert.ok(!render(false, false).some((resource) =>
    resource.metadata.name === 'krab-kata-system-tee-capabilities'),
  'do not install NFD custom resources without NFD or its API')
})

test('NVIDIA plus TDX renders configured Online QGS with an existing SGX plugin', () => {
  const vendor = catalog.vendors.find(({ id }) => id === 'nvidia')!
  const advanced = createAdvancedConfiguration()
  advanced.qgs = { mode: 'Online', pcsApiKeySecretName: 'existing-pcs-key', deploySgxPlugin: false }
  const values = buildValuesBundle(catalog, vendor,
    { hopper: { enabled: true, modeId: 'ppcie', cpuTeeIds: ['tdx'] } },
    { distributionId: 'kubeadm', selinuxEnabled: false, architectures: ['amd64'] },
    { selectedShimIds: [], runtimeHttpsProxy: '', runtimeNoProxy: '', nvidiaDcgmEnabled: false },
    advanced)
  const path = join(temporaryDirectory, 'nvidia-tdx-online.yaml')
  writeFileSync(path, values)
  const rendered = helm('template', 'krab', packagedChart(chart), '--namespace', 'kata-system', '--values', path)
  const resources = verifyManifests(rendered, 'NVIDIA TDX Online QGS')
  assert.ok(resources.some((resource) => resource.kind === 'Deployment' && resource.metadata.name.includes('registrar')))
  assert.ok(resources.some((resource) => resource.kind === 'DaemonSet' && resource.metadata.name.includes('qgs')))
  assert.ok(!resources.some((resource) => resource.kind === 'DaemonSet' && resource.metadata.name.includes('sgx')))
  assert.ok(rendered.includes('name: existing-pcs-key'))
  assert.ok(rendered.includes('# Source: krab/charts/kata-device-plugin/templates/'))
  assert.ok(rendered.includes('# Source: krab/charts/kata-device-provisioner/templates/'))
})
