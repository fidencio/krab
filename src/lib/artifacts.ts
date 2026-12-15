import { coreRequest, coreDefaults } from './core'
import { parse, stringify } from 'yaml'
import fabricDefaults from '../../charts/krab/fabric-defaults.json' with { type: 'json' }

export type ModeCatalog = {
  id: string
  supportedCpuTeeIds: string[]
  displayName: string
  badge: string | null
  label: string
  description: string
  values: Record<string, unknown>
  requiresFabricService: boolean
  profileName: string
  sourcePath: string
  sourceUrl: string
}

export type HardwareFamilyCatalog = {
  id: string
  displayName: string
  upstreamName: string
  models: string[]
  modelAliases?: Record<string, string[]>
  supportedArches: string[]
  availability: 'available' | 'pending'
  availabilityReason: string | null
  evidenceUrls?: string[]
  defaultModeId: string
  modes: ModeCatalog[]
  sourceUrl: string
  experimental: boolean
}

export type VendorCatalog = {
  id: string
  displayName: string
  tagline: string
  description: string
  logo: string
  capabilities: Array<{
    id: string
    resourceName?: string
    modes?: string[]
  }>
  sourceUrl: string
  hardwareFamilies: HardwareFamilyCatalog[]
  runtime: {
    chart: {
      name: string
      version: string
      appVersion: string
      ociReference: string
      namespace: string
      valuesFileName: string
      values: Record<string, unknown>
      sourceUrl: string
    }
    shims: Array<{
      id: string
      runtimeClass: string
      userSelectable?: boolean
      selectionGroup?: 'cpu' | 'gpu'
      derivedBase?: string
      cpuTee?: string
      snapshotter: string
      snapshotterConfiguration?: {
        erofsSnapshotterMode: 'memory' | 'disk'
        erofsDmverity: boolean
        containerdUserDropIn: string
      }
      supportedArches: string[]
      nodeSelector: Record<string, string>
      sourceUrl: string
    }>
    cpuTees: Array<{
      id: string
      displayName: string
      shimId: string
      runtimeClass: string
      documentedRuntimeClass: string
      nodeSelector: Record<string, string>
      sourceUrl: string
    }>
  }
  provisioner: {
    chart: {
      name: string
      version: string
      appVersion: string
      namespace: string
      repository: string
      ref: string
      pullRequest?: number
      chartPath: string
      sourceUrl: string
      experimental: boolean
    }
    values: {
      image: { reference: string; tag: string }
      job: {
        dispatcherImage: { reference: string; tag: string }
      }
    }
  }
  devicePlugin: {
    chart: {
      chartName: string
      version: string
      appVersion: string
      required: true
      sourceUrl: string
    }
    values: Record<string, unknown>
    sourceUrl: string
  }
  workload: {
    resourceName: string
    nvSwitchResourceName: string
    nvLinkPartitionResources: Array<{ gpuCount: number; resourceName: string }>
    resourceNaming: string
    sourceUrl: string
  }
}

export type ExplorerCatalog = {
  schemaVersion: number
  plannedArchitecture: {
    schemaVersion: number
    status: 'prerelease' | 'stable'
    notice: string
    namespace: string
    cluster: {
      distributions: Array<{
        id: string
        displayName: string
        kataDeployValue: string
        unsupportedSnapshotters?: Record<string, string>
        defaultConfigurationOnly: boolean
        sourceUrl: string
      }>
      selinuxValuesPath: string
      selinuxSourceUrl: string
    }
    attestation: {
      trustee: {
        displayName: string
        repository: string
        ref: string
        sourceUrl: string
        documentationUrl: string
        kataSourceUrl: string
      }
    }
    charts: {
      krab: {
        repository: string
        chartName: string
        version: string
        appVersion: string
        releaseName: string
        ociReference: string
        valuesFileName: string
        dependencies: {
          nvidiaValuesKey: string
          runtimeValuesKey: string
          runtimeRequired: true
          devicePluginValuesKey: string
          devicePluginRequired: boolean
          devicePluginRequiredBy: string[]
          provisionerValuesKey: string
          provisionerRequired: boolean
          provisionerRequiredBy: string[]
          nfdValuesKey: string
          nfdRequired: true
        }
      }
      provisioner: {
        chartName: string
        version: string
        appVersion: string
        required: boolean
        sourceUrl: string
      }
      nfd: {
        chartName: string
        version: string
        appVersion: string
        repository: string
        valuesKey: string
        required: true
        image: {
          repository: string
          tag: string
          pullPolicy?: string
        }
        sourceUrl: string
      }
      qgs: {
        chartName: string
        version: string
        sourceUrl: string
      }
      kataDeploy: {
        chartName: string
        version: string
        required: true
        sourceUrl: string
      }
      devicePlugin: {
        chartName: string
        version: string
        appVersion: string
        required: true
        sourceUrl: string
      }
    }
  }
  product?: {
    id: string
    name: string
    description: string
    logo: string
    theme?: Partial<Record<'light' | 'dark', Partial<Record<
      'pageBackground' | 'panelBackground' | 'text' | 'mutedText' | 'accent' | 'border', string>>>>
    features: Record<string, boolean>
    defaults: ReturnType<typeof buildCliConfiguration>
    applyDefaults: boolean
    restricted: boolean
    attribution: string
    attributionUrl: string
  }
  vendors: VendorCatalog[]
}

export type FamilySelections = Record<
  string,
  { enabled?: boolean; modeId: string | null; cpuTeeIds: string[] }
>

export type ClusterConfiguration = {
  distributionId: string | null
  selinuxEnabled: boolean
  architectures?: string[]
}

export type RuntimeConfiguration = {
  selectedShimIds: string[]
  runtimeHttpsProxy: string
  runtimeNoProxy: string
  nvidiaDcgmEnabled: boolean
}

export type RuntimeToleration = {
  key: string
  operator: 'Exists' | 'Equal'
  value: string
  effect: '' | 'NoSchedule' | 'PreferNoSchedule' | 'NoExecute'
}

export type RuntimeNodeAffinity = {
  key: string
  operator: 'In' | 'NotIn' | 'Exists' | 'DoesNotExist'
  values: string[]
}

export type ChartImageConfiguration = {
  pullPolicy: '' | 'Always' | 'IfNotPresent' | 'Never'
  pullSecrets: string[]
  reference: string
  tag: string
  dispatcherReference: string
  dispatcherTag: string
}

export type CustomRuntimeConfiguration = {
  name: string
  baseConfig: string
  dropIn: string
  runtimeClass: string
  crioPullType?: string
  inheritBaseOverhead?: boolean
}

export type CustomRuntimeValidationError = {
  index: number
  field: 'name' | 'baseConfig'
  message: string
}

export type ComponentConfiguration = Record<'nfd' | 'kataDeploy' | 'devicePlugin' | 'provisioner' | 'qgs', boolean | null>

export function resolveComponents(
  vendor: VendorCatalog,
  selections: FamilySelections,
  components: ComponentConfiguration,
  runtime: RuntimeConfiguration,
  customRuntimes: CustomRuntimeConfiguration[] = [],
): Record<keyof ComponentConfiguration, boolean> {
  const gpuSelected = vendor.hardwareFamilies.some((family) =>
    family.availability === 'available' &&
    family.modes.some(({ id }) => id === selections[family.id]?.modeId))
  return {
    nfd: components.nfd ?? true,
    kataDeploy: components.kataDeploy ?? true,
    devicePlugin: components.devicePlugin ?? gpuSelected,
    provisioner: components.provisioner ?? gpuSelected,
    qgs: components.qgs ?? [
      ...resolveRuntimeShimIds(vendor, selections, runtime),
      ...customRuntimes.map(({ baseConfig }) => baseConfig),
    ].some((shimId) => shimId.includes('-tdx-')),
  }
}

export type AdvancedConfiguration = {
  components: ComponentConfiguration
  fabricService: {
    enabled?: boolean
    image: string
    runtimeClassName: string
    partitionLayout?: string
    command?: string[]
  } | null
  qgs: {
    mode: '' | 'Online' | 'Offline' | 'External'
    pcsApiKeySecretName: string
    deploySgxPlugin: boolean | null
  }
  containerdConfigDir: string
  containerdRuntimeSocket: string
  containerdConfigFileName: string
  containerdUserDropIn: string
  shimDropIns: Record<string, string>
  customRuntimes: CustomRuntimeConfiguration[]
  erofsSnapshotterMode: 'memory' | 'disk'
  erofsDiskSize: string
  erofsDmverity: boolean
  erofsEnableFsverity: boolean
  installErofsUtils: boolean
  erofsUtilsImage: string
  nodeSelector: Array<{ key: string; value: string }>
  nodeAffinity: RuntimeNodeAffinity[]
  tolerations: RuntimeToleration[]
  scheduledReconcileEnabled: boolean
  continuousConformance: boolean
  scheduledReconcileSchedule: string
  images: Record<
    'kataDeploy' | 'nfd' | 'devicePlugin' | 'provisioner',
    ChartImageConfiguration
  > & {
    kataDeploy: ChartImageConfiguration & {
      kubectlReference: string
      kubectlTag: string
    }
  }
  debug: boolean
}

export type ImportedValuesConfiguration = {
  vendorId: string
  selections: FamilySelections
  cluster: ClusterConfiguration
  runtime: RuntimeConfiguration
  advanced: AdvancedConfiguration
  deploymentName: string
  warnings: string[]
}

const valuesFormatVersion = 2
const validateValues = Object.assign((value: unknown): boolean => {
  try {
    coreRequest('schema', undefined, undefined, value)
    validateValues.errors = null
    return true
  } catch (error) {
    validateValues.errors = [{ instancePath: '', message: error instanceof Error ? error.message : 'Invalid chart values' }]
    return false
  }
}, { errors: null as Array<{ instancePath: string; message: string }> | null })

export const createAdvancedConfiguration = (): AdvancedConfiguration =>
  structuredClone(coreDefaults) as AdvancedConfiguration

const asRecord = (value: unknown): Record<string, any> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, any>
    : {}

const imageConfiguration = (
  image: unknown,
  pullPolicy: unknown,
  pullSecrets: unknown,
  dispatcherImage?: unknown,
): ChartImageConfiguration => {
  const configuredImage = asRecord(image)
  const configuredDispatcher = asRecord(dispatcherImage)
  return {
    reference: String(
      configuredImage.reference ?? configuredImage.repository ?? '',
    ),
    tag: String(configuredImage.tag ?? ''),
    pullPolicy: ['Always', 'IfNotPresent', 'Never'].includes(String(pullPolicy))
      ? pullPolicy as ChartImageConfiguration['pullPolicy']
      : ['Always', 'IfNotPresent', 'Never'].includes(
            String(configuredImage.pullPolicy),
          )
        ? configuredImage.pullPolicy
        : '',
    pullSecrets: Array.isArray(pullSecrets)
      ? pullSecrets.flatMap((entry) => {
          const name = asRecord(entry).name
          return typeof name === 'string' ? [name] : []
        })
      : [],
    dispatcherReference: String(configuredDispatcher.reference ?? ''),
    dispatcherTag: String(configuredDispatcher.tag ?? ''),
  }
}

const deploymentNameFromFile = (
  catalog: ExplorerCatalog,
  fileName: string,
  sourceVersion = catalog.plannedArchitecture.charts.krab.version,
) => {
  const suffix = `-${sourceVersion}-${catalog.plannedArchitecture.charts.krab.valuesFileName}`
  return fileName.endsWith(suffix) ? fileName.slice(0, -suffix.length) : ''
}

const compareImportedFields = (
  original: unknown,
  generated: unknown,
  path = '',
): { missing: string[]; changed: string[] } => {
  if (Array.isArray(original)) {
    if (!Array.isArray(generated)) return { missing: [path], changed: [] }
    return original.reduce<{ missing: string[]; changed: string[] }>(
      (result, item, index) => {
        const difference = compareImportedFields(item, generated[index], `${path}[${index}]`)
        result.missing.push(...difference.missing)
        result.changed.push(...difference.changed)
        return result
      },
      { missing: [], changed: [] },
    )
  }
  if (original !== null && typeof original === 'object') {
    if (generated === null || typeof generated !== 'object' || Array.isArray(generated)) {
      return { missing: [path], changed: [] }
    }
    return Object.entries(original).reduce<{ missing: string[]; changed: string[] }>(
      (result, [key, value]) => {
        const childPath = path ? `${path}.${key}` : key
        const difference = compareImportedFields(value, (generated as Record<string, unknown>)[key], childPath)
        result.missing.push(...difference.missing)
        result.changed.push(...difference.changed)
        return result
      },
      { missing: [], changed: [] },
    )
  }
  return generated === undefined
    ? { missing: [path], changed: [] }
    : Object.is(original, generated)
      ? { missing: [], changed: [] }
      : { missing: [], changed: [path] }
}

export function importValuesBundle(
  catalog: ExplorerCatalog,
  source: string,
  fileName = '',
): ImportedValuesConfiguration {
  const format = source.match(/^# KRAB values format: (.+)$/m)?.[1]
  const sourceVersion = source.match(/^# KRAB chart version: (.+)$/m)?.[1]
  if (format !== String(valuesFormatVersion) || !sourceVersion) {
    throw new Error('Unsupported KRAB values format. Regenerate values with this builder.')
  }
  const warnings: string[] = []
  if (sourceVersion !== catalog.plannedArchitecture.charts.krab.version) {
    warnings.push(`This file was made for KRAB ${sourceVersion}; this builder uses ${catalog.plannedArchitecture.charts.krab.version}. Review the generated values before deploying.`)
  }
  const parsed = parse(source)
  const root = asRecord(parsed)
  if (Object.keys(root).length === 0) {
    throw new Error('The selected file does not contain Helm values.')
  }
  if (!validateValues(root)) {
    const error = validateValues.errors?.[0]
    throw new Error(`This file does not match the current KRAB chart: ${error?.instancePath || 'root'} ${error?.message ?? 'is invalid'}.`)
  }

  const dependencies = catalog.plannedArchitecture.charts.krab.dependencies
  const runtimeValues = asRecord(root[dependencies.runtimeValuesKey])
  const configuredShims = { ...asRecord(runtimeValues.shims) }
  const nodeSetup = asRecord(asRecord(root.global).krab)
  const isFabricBase = (id: string) => nodeSetup.fabricCpuBaseOnly === true &&
    id === 'qemu-nvidia-cpu-runtime-rs'
  const cpuPresets = new Set(Array.isArray(nodeSetup.nvidiaCpuTees)
    ? nodeSetup.nvidiaCpuTees.filter((tee) => tee === 'tdx' || tee === 'snp')
      .map((tee) => `qemu-nvidia-cpu-${tee}-runtime-rs`)
    : [])
  for (const id of cpuPresets) configuredShims[id] = { enabled: true, supportedArches: ['amd64'] }
  for (const [id, configuration] of Object.entries(configuredShims)) {
    const shim = asRecord(configuration)
    const nvrc = asRecord(shim.nvrc)
    if (id.includes('nvidia-cpu') && 'enableDCGM' in nvrc) {
      delete nvrc.enableDCGM
      if (Object.keys(nvrc).length === 0) delete shim.nvrc
      warnings.push(`Removed ${dependencies.runtimeValuesKey}.shims.${id}.nvrc.enableDCGM: DCGM requires an NVIDIA GPU guest.`)
    }
  }
  const enabledShimIds = Object.entries(configuredShims).flatMap(
    ([id, configuration]) =>
      id !== 'disableAll' && asRecord(configuration).enabled === true ? [id] : [],
  )
  const supportedShimIds = new Set(catalog.vendors.flatMap((candidate) =>
    candidate.runtime.shims.map(({ id }) => id)))
  for (const id of Object.keys(configuredShims)) {
    if (id !== 'disableAll' && !supportedShimIds.has(id)) {
      throw new Error(`The imported RuntimeClass ${id} is not available in this KRAB release.`)
    }
  }
  const provisionerValues = asRecord(root[dependencies.provisionerValuesKey])
  const configuredProfiles = asRecord(provisionerValues.profiles)
  const supportedProfiles = new Map(catalog.vendors.flatMap((candidate) =>
    candidate.hardwareFamilies.flatMap((family) => family.modes.flatMap((mode) =>
      (mode.supportedCpuTeeIds.length ? mode.supportedCpuTeeIds : ['']).map((tee) => [
        tee ? `${mode.profileName}-${tee.toUpperCase()}` : mode.profileName,
        mode.id,
      ] as const)))))
  for (const [name, configuration] of Object.entries(configuredProfiles)) {
    const expectedMode = supportedProfiles.get(name)
    if (!expectedMode) {
      throw new Error(`The imported provisioner profile ${name} is not available in this KRAB release.`)
    }
    if (asRecord(configuration).ccMode !== expectedMode) {
      throw new Error(`The imported provisioner profile ${name} has a different mode in this KRAB release.`)
    }
  }
  const nvidiaEnabled = asRecord(root[dependencies.nvidiaValuesKey]).enabled === true
  if (!nvidiaEnabled && provisionerValues.enabled === undefined && Object.values(configuredProfiles).some((profile) =>
    asRecord(profile).enabled === true)) {
    throw new Error('The file enables a provisioner profile while NVIDIA dependencies are disabled.')
  }
  const embeddedSelection = source.match(/^# KRAB selection: (.+)$/m)?.[1]
  const selectedVendor = catalog.vendors.find(({ id }) => id === embeddedSelection)
  if (embeddedSelection && !selectedVendor) {
    throw new Error(`The imported vendor ${embeddedSelection} is not available in this KRAB release.`)
  }
  const detectedVendor = catalog.vendors
        .filter(({ id }) => id !== 'nvidia')
        .map((candidate) => ({
          candidate,
          score: candidate.runtime.shims.filter(({ id }) =>
            enabledShimIds.includes(id),
          ).length,
        }))
        .sort((left, right) => right.score - left.score)[0]
  const customVendor = catalog.vendors.find(({ id }) => id === 'custom')
  const hasCustomOnlyShim = customVendor?.runtime.shims.some(({ id }) =>
    enabledShimIds.includes(id) &&
    !catalog.vendors.find(({ id: vendorId }) => vendorId === 'nvidia')?.runtime.shims.some((shim) => shim.id === id),
  )
  const vendor = selectedVendor ?? (nvidiaEnabled && hasCustomOnlyShim
    ? customVendor
    : nvidiaEnabled
    ? catalog.vendors.find(({ id }) => id === 'nvidia')
    : detectedVendor?.score
      ? detectedVendor.candidate
      : undefined)

  const importedCustomRuntimes = asRecord(runtimeValues.customRuntimes)
  const customBases = importedCustomRuntimes.enabled === true
    ? Object.values(asRecord(importedCustomRuntimes.runtimes))
      .map(configuration => asRecord(configuration).baseConfig)
    : []
  if (!vendor || (enabledShimIds.length === 0 && customBases.length === 0 &&
    runtimeValues.enabled !== false)) {
    throw new Error('KRAB could not identify a supported vendor or RuntimeClass.')
  }
  for (const base of customBases) {
    if (!vendor.runtime.shims.some(({ id }) => id === base)) {
      throw new Error(`The imported custom runtime base ${base} is not available for this vendor.`)
    }
  }

  const selections = initialFamilySelections(vendor)
  if (vendor.hardwareFamilies.length > 0) {
    for (const family of vendor.hardwareFamilies) {
      for (const mode of family.modes) {
        if (mode.id === 'off' && asRecord(configuredProfiles[mode.profileName]).enabled) {
          selections[family.id] = {
            enabled: true,
            modeId: mode.id,
            cpuTeeIds: [],
          }
          break
        }
        const cpuTeeIds = mode.supportedCpuTeeIds.filter((cpuTeeId) =>
          asRecord(
            configuredProfiles[`${mode.profileName}-${cpuTeeId.toUpperCase()}`],
          ).enabled === true,
        )
        if (cpuTeeIds.length > 0) {
          selections[family.id] = { enabled: true, modeId: mode.id, cpuTeeIds }
          break
        }
      }
    }
  }

  const distribution = catalog.plannedArchitecture.cluster.distributions.find(
    ({ kataDeployValue }) => kataDeployValue === runtimeValues.k8sDistribution,
  )
  if (runtimeValues.k8sDistribution && !distribution) {
    throw new Error(`The imported Kubernetes distribution ${runtimeValues.k8sDistribution} is not available in this KRAB release.`)
  }
  const selectedShimConfigs = enabledShimIds.map((id) =>
    asRecord(configuredShims[id]),
  )
  const firstAgent = selectedShimConfigs
    .map(({ agent }) => asRecord(agent))
    .find((agent) => Object.keys(agent).length > 0) ?? {}
  const runtime: RuntimeConfiguration = {
    selectedShimIds:
      vendor.hardwareFamilies.length === 0 || vendor.id === 'custom'
        ? enabledShimIds.filter((id) =>
            !isFabricBase(id) && vendor.runtime.shims.some((shim) => shim.id === id && !id.includes('nvidia-gpu')),
          )
        : enabledShimIds.filter((id) =>
            vendor.runtime.shims.some(
              (shim) => shim.id === id && shim.userSelectable && !isFabricBase(id),
            ),
          ),
    runtimeHttpsProxy: String(firstAgent.httpsProxy ?? ''),
    runtimeNoProxy: String(firstAgent.noProxy ?? ''),
    nvidiaDcgmEnabled: enabledShimIds.some(
      (id) => id.includes('nvidia-gpu') &&
        asRecord(asRecord(configuredShims[id]).nvrc).enableDCGM === true,
    ),
  }

  const advanced = createAdvancedConfiguration()
  advanced.continuousConformance = nodeSetup.continuousConformance === true
  for (const [component, valuesKey] of Object.entries({
    nfd: dependencies.nfdValuesKey,
    kataDeploy: dependencies.runtimeValuesKey,
    devicePlugin: dependencies.devicePluginValuesKey,
    provisioner: dependencies.provisionerValuesKey,
    qgs: 'intel-tdx-qgs',
  })) {
    const enabled = asRecord(root[valuesKey]).enabled
    if (typeof enabled === 'boolean') {
      advanced.components[component as keyof ComponentConfiguration] = enabled
    }
  }
  const fabricService = asRecord(root.fabricService)
  if (root.fabricService) {
    advanced.fabricService = {
      ...(typeof fabricService.enabled === 'boolean' ? { enabled: fabricService.enabled } : {}),
      image: fabricService.enabled === true && fabricService.image === fabricDefaults.image
        ? ''
        : String(fabricService.image ?? ''),
      runtimeClassName: String(fabricService.runtimeClassName ?? ''),
      ...(typeof fabricService.partitionLayout === 'string' &&
        (fabricService.enabled !== true || fabricService.partitionLayout !== fabricDefaults.partitionLayout)
        ? { partitionLayout: fabricService.partitionLayout }
        : {}),
      ...(Array.isArray(fabricService.command) ? { command: fabricService.command } : {}),
    }
  }
  const qgsValues = asRecord(root['intel-tdx-qgs'])
  const qgsMode = asRecord(qgsValues.tdxQuoteGenerationService).mode
  if (qgsMode === 'Online' || qgsMode === 'Offline' || qgsMode === 'External') {
    advanced.qgs.mode = qgsMode
  }
  const pcsSecret = asRecord(qgsValues.pcsApiKey).secretName
  if (typeof pcsSecret === 'string') advanced.qgs.pcsApiKeySecretName = pcsSecret
  const sgxEnabled = asRecord(qgsValues['intel-sgx-plugin']).enabled
  if (typeof sgxEnabled === 'boolean') advanced.qgs.deploySgxPlugin = sgxEnabled
  advanced.debug = runtimeValues.debug === true
  advanced.shimDropIns = Object.fromEntries(
    enabledShimIds.flatMap((id) => {
      const dropIn = asRecord(configuredShims[id]).dropIn
      return typeof dropIn === 'string' ? [[id, dropIn]] : []
    }),
  )
  const customRuntimes = asRecord(runtimeValues.customRuntimes)
  for (const id of cpuPresets) {
    const dropIn = asRecord(asRecord(customRuntimes.runtimes)[id]).dropIn
    if (typeof dropIn === 'string' && !dropIn.startsWith("# NVIDIA CPU profile prepared by KRAB's node stage.")) {
      advanced.shimDropIns[id] = dropIn
    }
  }
  advanced.customRuntimes = Object.entries(
    asRecord(customRuntimes.runtimes),
  ).filter(([name]) => !cpuPresets.has(name)).map(([name, configuration]) => {
    const runtimeConfiguration = asRecord(configuration)
    return {
      name,
      baseConfig: String(runtimeConfiguration.baseConfig ?? ''),
      dropIn: String(runtimeConfiguration.dropIn ?? ''),
      runtimeClass:
        typeof runtimeConfiguration.runtimeClass === 'string'
          ? runtimeConfiguration.runtimeClass
          : stringify(runtimeConfiguration.runtimeClass ?? {}).trim(),
      ...(typeof asRecord(runtimeConfiguration.crio).pullType === 'string'
        ? { crioPullType: asRecord(runtimeConfiguration.crio).pullType }
        : {}),
      ...(typeof runtimeConfiguration.inheritBaseOverhead === 'boolean'
        ? { inheritBaseOverhead: runtimeConfiguration.inheritBaseOverhead }
        : {}),
    }
  })

  const snapshotter = asRecord(runtimeValues.snapshotter)
  advanced.erofsSnapshotterMode =
    snapshotter.erofsSnapshotterMode === 'disk' ? 'disk' : 'memory'
  advanced.erofsDmverity = snapshotter.erofsDmverity !== false
  const containerd = asRecord(runtimeValues.containerd)
  advanced.containerdConfigDir = String(containerd.configDir ?? '')
  advanced.containerdRuntimeSocket = String(containerd.runtimeSocket ?? '')
  advanced.containerdConfigFileName = String(containerd.configFileName ?? '')
  const containerdDropIn = String(containerd.userDropIn ?? '')
  const erofsBlock = containerdDropIn.match(
    /^\[plugins\.'io\.containerd\.snapshotter\.v1\.erofs'\]\n(?:  (?:enable_fsverity|default_size) = .+\n?){1,2}/,
  )?.[0] ?? ''
  advanced.erofsEnableFsverity = /enable_fsverity = true/.test(erofsBlock)
  advanced.erofsDiskSize =
    erofsBlock.match(/default_size = "([^"]+)"/)?.[1] ?? '256M'
  advanced.containerdUserDropIn = erofsBlock
    ? containerdDropIn.slice(erofsBlock.length).trimStart()
    : containerdDropIn
  const erofsUtils = asRecord(asRecord(runtimeValues.nodeBinaries)['erofs-utils'])
  advanced.installErofsUtils = Object.keys(erofsUtils).length > 0
  advanced.erofsUtilsImage = String(erofsUtils.image ?? '')
  advanced.nodeSelector = Object.entries(asRecord(runtimeValues.nodeSelector)).map(
    ([key, value]) => ({ key, value: String(value) }),
  )
  const affinityTerms = asRecord(
    asRecord(asRecord(runtimeValues.affinity).nodeAffinity)
      .requiredDuringSchedulingIgnoredDuringExecution,
  ).nodeSelectorTerms
  const expressions = Array.isArray(affinityTerms)
    ? asRecord(affinityTerms[0]).matchExpressions
    : []
  advanced.nodeAffinity = Array.isArray(expressions)
    ? expressions.flatMap((expression) => {
        const value = asRecord(expression)
        const operator = String(value.operator)
        if (!['In', 'NotIn', 'Exists', 'DoesNotExist'].includes(operator)) return []
        return [{
          key: String(value.key ?? ''),
          operator: operator as RuntimeNodeAffinity['operator'],
          values: Array.isArray(value.values) ? value.values.map(String) : [],
        }]
      })
    : []
  advanced.tolerations = Array.isArray(runtimeValues.tolerations)
    ? runtimeValues.tolerations.flatMap((entry: unknown) => {
        const value = asRecord(entry)
        const operator = value.operator === 'Equal' ? 'Equal' : 'Exists'
        const effect = ['', 'NoSchedule', 'PreferNoSchedule', 'NoExecute'].includes(
          String(value.effect ?? ''),
        ) ? String(value.effect ?? '') : ''
        return [{
          key: String(value.key ?? ''),
          operator,
          value: String(value.value ?? ''),
          effect: effect as RuntimeToleration['effect'],
        }]
      })
    : []
  const reconcile = asRecord(asRecord(runtimeValues.job).reconcile)
  advanced.scheduledReconcileEnabled = reconcile.enabled === true
  advanced.scheduledReconcileSchedule = String(
    reconcile.schedule ?? advanced.scheduledReconcileSchedule,
  )

  const kataDeployImages = imageConfiguration(
    runtimeValues.image,
    runtimeValues.imagePullPolicy,
    runtimeValues.imagePullSecrets,
    asRecord(runtimeValues.job).dispatcherImage,
  ) as AdvancedConfiguration['images']['kataDeploy']
  const kubectlImage = asRecord(runtimeValues.kubectlImage)
  kataDeployImages.kubectlReference = String(kubectlImage.reference ?? '')
  kataDeployImages.kubectlTag = String(kubectlImage.tag ?? '')
  advanced.images.kataDeploy = kataDeployImages
  const nfdValues = asRecord(root[dependencies.nfdValuesKey])
  advanced.images.nfd = imageConfiguration(
    nfdValues.image,
    asRecord(nfdValues.image).pullPolicy,
    nfdValues.imagePullSecrets,
  )
  const devicePluginValues = asRecord(root[dependencies.devicePluginValuesKey])
  advanced.images.devicePlugin = imageConfiguration(
    devicePluginValues.image,
    asRecord(devicePluginValues.image).pullPolicy,
    devicePluginValues.imagePullSecrets,
  )
  advanced.images.provisioner = imageConfiguration(
    provisionerValues.image,
    provisionerValues.imagePullPolicy,
    provisionerValues.imagePullSecrets,
    asRecord(provisionerValues.job).dispatcherImage,
  )

  const imported: ImportedValuesConfiguration = {
    vendorId: vendor.id,
    selections,
    cluster: {
      distributionId: distribution?.id ?? null,
      selinuxEnabled: asRecord(runtimeValues.selinux).enabled === true,
      ...(vendor.id === 'custom'
        ? { architectures: Object.keys(asRecord(runtimeValues.defaultShim)).length > 0
          ? Object.keys(asRecord(runtimeValues.defaultShim))
          : [...new Set(vendor.runtime.shims
            .filter(({ id }) => (!isFabricBase(id) && enabledShimIds.includes(id)) ||
              advanced.customRuntimes.some(({ baseConfig }) => baseConfig === id))
            .flatMap(({ supportedArches }) => supportedArches))] }
        : {}),
    },
    runtime,
    advanced,
    deploymentName: deploymentNameFromFile(catalog, fileName, sourceVersion) ||
      (typeof fabricService.managedRuntimeClassName === 'string'
        ? fabricService.managedRuntimeClassName.slice(0, -'-fabric'.length)
        : ''),
    warnings,
  }
  const regenerated = parse(buildValuesBundle(
    catalog, vendor, selections, imported.cluster, runtime, advanced,
    normalizeDeploymentName(imported.deploymentName, catalog.plannedArchitecture.charts.krab.releaseName),
  ))
  // Older exports used empty strings to select Helm's defaults.
  for (const field of ['image', 'runtimeClassName', 'partitionLayout']) {
    if (fabricService[field] === '') delete fabricService[field]
  }
  if (fabricService.runtimeClassName) delete fabricService.managedRuntimeClassName
  const difference = compareImportedFields(root, regenerated)
  if (difference.missing.length > 0) {
    throw new Error(`KRAB cannot preserve these imported fields: ${difference.missing.slice(0, 5).join(', ')}${difference.missing.length > 5 ? '…' : ''}.`)
  }
  if (difference.changed.length > 0) {
    warnings.push(`These values change when KRAB rebuilds the file: ${difference.changed.slice(0, 5).join(', ')}${difference.changed.length > 5 ? '…' : ''}. Review the generated values before deploying.`)
  }
  return imported
}

const initialFamilySelections = (vendor: VendorCatalog): FamilySelections =>
  Object.fromEntries(
    vendor.hardwareFamilies.map((family) => [
      family.id,
      { enabled: false, modeId: null, cpuTeeIds: [] },
    ]),
  )

// Helm reads values with YAML 1.1 rules, where bare "on" and "off" are booleans.
const yaml = (value: unknown) =>
  stringify(value, { lineWidth: 0, version: '1.1' }).trim()

const runtimeNamePattern = /^[a-z0-9](?:[-a-z0-9]*[a-z0-9])?$/

export const buildCustomRuntimeClass = (name: string) => {
  const runtimeName = name.trim() || 'custom-runtime'
  const handler = `kata-${runtimeName}`
  return `${yaml({
    apiVersion: 'node.k8s.io/v1',
    kind: 'RuntimeClass',
    metadata: {
      name: handler,
      labels: { 'app.kubernetes.io/managed-by': 'kata-deploy' },
    },
    handler,
  })}\n`
}

export function customRuntimeClassName(runtime: CustomRuntimeConfiguration) {
  try {
    const manifest = parse(runtime.runtimeClass) as {
      metadata?: { name?: unknown }
    } | null
    return typeof manifest?.metadata?.name === 'string'
      ? manifest.metadata.name
      : `kata-${runtime.name.trim() || 'custom-runtime'}`
  } catch {
    return `kata-${runtime.name.trim() || 'custom-runtime'}`
  }
}

export function customRuntimeSnapshotter(
  vendor: VendorCatalog,
  runtime: CustomRuntimeConfiguration,
) {
  const snapshotter = vendor.runtime.shims.find(
    ({ id }) => id === runtime.baseConfig,
  )?.snapshotter
  return !snapshotter || snapshotter === 'default' ? '' : snapshotter
}

export function validateCustomRuntimes(
  vendor: VendorCatalog,
  runtimes: CustomRuntimeConfiguration[],
) {
  const errors: CustomRuntimeValidationError[] = []
  const names = new Map<string, number[]>()

  runtimes.forEach((runtime, index) => {
    const name = runtime.name.trim()
    names.set(name, [...(names.get(name) ?? []), index])
    if (!name || name.length > 63 || !runtimeNamePattern.test(name)) {
      errors.push({
        index,
        field: 'name',
        message:
          'Use 1–63 lowercase letters, numbers, or hyphens; start and end with a letter or number.',
      })
    }
    if (!vendor.runtime.shims.some(({ id }) => id === runtime.baseConfig)) {
      errors.push({
        index,
        field: 'baseConfig',
        message: 'Select a base runtime from this vendor.',
      })
    }

  })

  for (const [name, indexes] of names) {
    if (name && indexes.length > 1) {
      for (const index of indexes) {
        errors.push({
          index,
          field: 'name',
          message: `Runtime name ${name} must be unique.`,
        })
      }
    }
  }
  return errors
}

export function resolveRuntimeShimIds(
  vendor: VendorCatalog,
  selections: FamilySelections,
  runtime: RuntimeConfiguration,
) {
  const enabledShims = new Set(
    runtime.selectedShimIds.filter((shimId) =>
      vendor.runtime.shims.some(({ id }) => id === shimId),
    ),
  )
  const baseRuntimeShim = vendor.runtime.shims.find(({ id }) =>
    id === 'qemu-nvidia-gpu-runtime-rs') ?? vendor.runtime.shims.find(
    ({ id }) => !id.includes('-snp-') && !id.includes('-tdx-'),
  )

  for (const family of vendor.hardwareFamilies) {
    if (family.availability !== 'available') continue
    const selection = selections[family.id]
    const mode = family.modes.find(
      (candidate) => candidate.id === selection?.modeId,
    )
    if (!mode) continue

    if (mode.id === 'off' && baseRuntimeShim) {
      enabledShims.add(baseRuntimeShim.id)
      continue
    }
    for (const cpuTeeId of selection.cpuTeeIds) {
      if (!mode.supportedCpuTeeIds.includes(cpuTeeId)) continue
      const tee = vendor.runtime.cpuTees.find(({ id }) => id === cpuTeeId)
      if (tee) enabledShims.add(tee.shimId)
    }
  }

  return [...enabledShims]
}

export function usesConfidentialComputing(
  vendor: VendorCatalog,
  selections: FamilySelections,
  runtime: RuntimeConfiguration,
  customRuntimes: CustomRuntimeConfiguration[] = [],
) {
  const selectedShimIds = new Set([
    ...resolveRuntimeShimIds(vendor, selections, runtime),
    ...customRuntimes.map(({ baseConfig }) => baseConfig),
  ])
  if (selectedShimIds.size === 0) return false

  const vendorIsConfidentialOnly =
    vendor.hardwareFamilies.length === 0 &&
    vendor.capabilities.some(({ id }) => id === 'confidential-computing')
  if (vendorIsConfidentialOnly) return true

  const teeShimIds = new Set(vendor.runtime.cpuTees.map(({ shimId }) => shimId))
  return [...selectedShimIds].some(
    (shimId) =>
      teeShimIds.has(shimId) ||
      /(?:^|-)(?:coco|snp|tdx|se)(?:-|$)/.test(shimId),
  )
}

export function buildValuesBundle(
  catalog: ExplorerCatalog,
  vendor: VendorCatalog,
  selections: FamilySelections,
  cluster: ClusterConfiguration,
  runtime: RuntimeConfiguration,
  advanced: AdvancedConfiguration,
  release = catalog.plannedArchitecture.charts.krab.releaseName,
) {
  const config = buildCliConfiguration(vendor, selections, cluster, runtime, advanced, release, catalog.plannedArchitecture.namespace)
  const source = catalog.vendors.includes(vendor) ? catalog : { ...catalog, vendors: [...catalog.vendors.filter(({ id }) => id !== vendor.id), vendor] }
  return coreRequest<string>('renderPreview', config, source)
}

/** Selection validation belongs to the shared Rust engine, with one pinned chart schema. */
export function validateCliConfiguration(config: unknown, catalog: ExplorerCatalog): string | null {
  try {
    const values = coreRequest('validate', config, catalog)
    if (!validateValues(values)) {
      const error = validateValues.errors?.[0]
      return `Generated values do not match the chart schema: ${error?.instancePath || 'root'} ${error?.message ?? 'is invalid'}`
    }
    return null
  } catch (error) {
    return error instanceof Error ? error.message : 'Invalid configuration'
  }
}

export function normalizeDeploymentName(
  name: string,
  fallback = 'krab',
) {
  const normalized = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 53)
    .replace(/-+$/g, '')
  return normalized || fallback
}

export function buildValuesFileName(
  catalog: ExplorerCatalog,
  deploymentName = '',
) {
  const { krab } = catalog.plannedArchitecture.charts
  const releaseName = normalizeDeploymentName(deploymentName, krab.releaseName)
  const valuesStem = krab.valuesFileName.replace(/\.ya?ml$/i, '')
  return `${releaseName}-${krab.version}-${valuesStem}.yaml`
}

export function buildInstallScript(
  catalog: ExplorerCatalog,
  deploymentName = '',
) {
  const { krab } = catalog.plannedArchitecture.charts
  const { namespace } = catalog.plannedArchitecture
  const releaseName = normalizeDeploymentName(deploymentName, krab.releaseName)
  const valuesFileName = buildValuesFileName(catalog, deploymentName)
  return `helm upgrade --install ${releaseName} ${krab.ociReference} --version ${krab.version} --namespace ${namespace} --create-namespace --values ${valuesFileName}`
}

/** Native configuration uses the same selections and advanced settings as the web builder. */
export function buildCliConfiguration(
  vendor: VendorCatalog,
  selections: FamilySelections,
  cluster: ClusterConfiguration,
  runtime: RuntimeConfiguration,
  advanced: AdvancedConfiguration,
  release = 'krab',
  namespace = 'kata-system',
) {
  const { components, erofsSnapshotterMode, erofsDiskSize, erofsDmverity,
    erofsEnableFsverity, installErofsUtils, ...settings } = advanced
  return {
    apiVersion: 'krab/v1alpha1', vendor: vendor.id,
    distribution: cluster.distributionId ?? '', release, namespace,
    architectures: cluster.architectures ?? [], selinux: cluster.selinuxEnabled,
    runtimes: runtime.selectedShimIds,
    hardware: Object.fromEntries(Object.entries(selections)
      .filter(([, selection]) => selection.modeId)
      .map(([id, selection]) => [id, { mode: selection.modeId, cpuTees: selection.cpuTeeIds }])),
    components,
    runtime: { httpsProxy: runtime.runtimeHttpsProxy, noProxy: runtime.runtimeNoProxy,
      nvidiaDcgm: runtime.nvidiaDcgmEnabled, erofsMode: erofsSnapshotterMode,
      erofsDiskSize, erofsDmverity, erofsFsverity: erofsEnableFsverity, installErofsUtils },
    advanced: settings,
  }
}

/** Custom handlers cover their base runtime's architectures, even if that handler is disabled. */
export function uncoveredRuntimeArchitectures(
  vendor: VendorCatalog,
  architectures: string[],
  shimIds: string[],
  customRuntimes: CustomRuntimeConfiguration[],
) {
  const bases = new Set([...shimIds, ...customRuntimes.map(({ baseConfig }) => baseConfig)])
  return architectures.filter((architecture) => !vendor.runtime.shims.some(
    ({ id, supportedArches }) => bases.has(id) && supportedArches.includes(architecture),
  ))
}
