import { useEffect, useId, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronDown,
  Clipboard,
  BookOpen,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  Moon,
  Plus,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react'
import { coreCatalog, coreRequest } from './lib/core'
import { productDefaults, productFeature, productTheme, websiteConfiguration } from './lib/product'
import packageData from '../package.json'
import { CliGuide } from './CliGuide'
import { Documentation } from './Documentation'
import { IommufdSetupNote } from './IommufdSetupNote'
import { erofsUtilsImage } from './lib/erofs-image'
import fabricDefaults from '../charts/krab/fabric-defaults.json'
import {
  buildCustomRuntimeClass,
  buildCliConfiguration,
  buildInstallScript,
  buildValuesFileName,
  buildValuesBundle,
  createAdvancedConfiguration,
  customRuntimeClassName,
  customRuntimeSnapshotter,
  importValuesBundle,
  normalizeDeploymentName,
  resolveRuntimeShimIds,
  resolveComponents,
  usesConfidentialComputing,
  uncoveredRuntimeArchitectures,
  validateCustomRuntimes,
  validateCliConfiguration,
  type AdvancedConfiguration,
  type ChartImageConfiguration,
  type ClusterConfiguration,
  type CustomRuntimeConfiguration,
  type ExplorerCatalog,
  type FamilySelections,
  type RuntimeConfiguration,
  type VendorCatalog,
} from './lib/artifacts'
import './App.css'

const catalog = coreCatalog as ExplorerCatalog
const productInitial = productDefaults(catalog)
const feature = (name: string) => productFeature(catalog, name)
const siteBase = import.meta.env.BASE_URL.split('/').filter(Boolean)[0]
const siteRootUrl = `/${siteBase ? `${siteBase}/` : ''}`
const releasesUrl = `${siteRootUrl}releases/`
const isDevelopmentBuild = import.meta.env.BASE_URL.endsWith('/dev/')
const chartVersions = catalog.plannedArchitecture.charts
const frontPageVersions = [
  {
    label: 'Core',
    components: [
      { name: 'KRAB', version: chartVersions.krab.version },
      { name: 'Kata deploy', version: chartVersions.kataDeploy.version },
      { name: 'Node Feature Discovery', version: chartVersions.nfd.version },
    ],
  },
  {
    label: 'NVIDIA GPU',
    components: [
      { name: 'Device plugin', version: chartVersions.devicePlugin.version },
      { name: 'Device provisioner', version: chartVersions.provisioner.version },
    ],
  },
  {
    label: 'Intel TDX',
    components: [{ name: 'Quote Generation Service', version: chartVersions.qgs.version }],
  },
  {
    label: 'Pre-flight',
    components: [{ name: 'KRAB precheck', version: packageData.version }],
  },
]
const brandLogos = import.meta.glob('./assets/brands/*.{svg,png}', {
  eager: true,
  import: 'default',
  query: '?url',
}) as Record<string, string>

const logoFor = (vendor: { logo: string }, theme: 'light' | 'dark') => {
  const darkLogo = vendor.logo.replace(/\.(svg|png)$/, '-dark.$1')
  return (theme === 'dark' && brandLogos[`./assets/brands/${darkLogo}`]) ||
    brandLogos[`./assets/brands/${vendor.logo}`]
}

type DistributionOption =
  ExplorerCatalog['plannedArchitecture']['cluster']['distributions'][number]

const DistributionSelect = ({
  options,
  value,
  onChange,
}: {
  options: DistributionOption[]
  value: string | null
  onChange: (value: string) => void
}) => {
  const [open, setOpen] = useState(false)
  const listboxId = useId()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([])
  const selectedIndex = options.findIndex(({ id }) => id === value)
  const selectedOption = options[selectedIndex]

  const focusOption = (index: number) => {
    const normalizedIndex = (index + options.length) % options.length
    optionRefs.current[normalizedIndex]?.focus()
  }

  const openAndFocus = (index: number) => {
    setOpen(true)
    requestAnimationFrame(() => focusOption(index))
  }

  return (
    <div
      className={`distribution-select ${open ? 'open' : ''}`}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className="distribution-select-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            openAndFocus(
              selectedIndex >= 0
                ? selectedIndex
                : event.key === 'ArrowDown'
                  ? 0
                  : options.length - 1,
            )
          }
        }}
      >
        <span className={selectedOption ? '' : 'placeholder'}>
          {selectedOption?.displayName ?? 'Select distribution…'}
        </span>
        <ChevronDown size={18} aria-hidden="true" />
      </button>
      {open && (
        <div className="distribution-select-options" id={listboxId} role="listbox">
          {options.map((option, index) => (
            <button
              ref={(element) => {
                optionRefs.current[index] = element
              }}
              type="button"
              role="option"
              aria-selected={option.id === value}
              className={option.id === value ? 'selected' : ''}
              key={option.id}
              onClick={() => {
                onChange(option.id)
                setOpen(false)
                triggerRef.current?.focus()
              }}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                  event.preventDefault()
                  focusOption(index + (event.key === 'ArrowDown' ? 1 : -1))
                } else if (event.key === 'Home' || event.key === 'End') {
                  event.preventDefault()
                  focusOption(event.key === 'Home' ? 0 : options.length - 1)
                } else if (event.key === 'Escape') {
                  event.preventDefault()
                  setOpen(false)
                  triggerRef.current?.focus()
                }
              }}
            >
              <span>{option.displayName}</span>
              {option.id === value && <Check size={16} aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

const isRuntimeOnlyVendor = (vendor: VendorCatalog) =>
  vendor.hardwareFamilies.length === 0

const initialSelections = (vendor: VendorCatalog): FamilySelections =>
  Object.fromEntries(
    vendor.hardwareFamilies.map((family) => [
      family.id,
      { enabled: false, modeId: null, cpuTeeIds: [] },
    ]),
  )

const humanize = (value: string) =>
  value
    .replaceAll('`', '')
    .replaceAll('-', ' ')
    .replace(/\b\w/g, (character) => character.toUpperCase())

const capabilityName = (id: string) =>
  id === 'gpu' ? 'GPU' : humanize(id)

const runtimeTokenNames: Record<string, string> = {
  qemu: 'QEMU',
  clh: 'Cloud Hypervisor',
  openvmm: 'OpenVMM',
  nvidia: 'NVIDIA',
  gpu: 'GPU',
  cpu: 'CPU',
  coco: 'CoCo',
  dev: 'Dev',
  snp: 'SNP',
  tdx: 'TDX',
  se: 'Secure Execution',
}

const runtimeName = (id: string) =>
  id
    .replace(/-runtime-rs$/, '')
    .split('-')
    .map(
      (token) =>
        runtimeTokenNames[token] ??
        token.replace(/^\w/, (character) => character.toUpperCase()),
    )
    .join(' · ')

const runtimeUse = (id: string) => {
  const traits = new Set(id.replace(/-runtime-rs$/, '').split('-'))

  if (traits.has('coco') && traits.has('dev')) {
    return 'Development-only CoCo testing without a hardware TEE.'
  }
  if (traits.has('nvidia') && traits.has('cpu') && (traits.has('tdx') || traits.has('snp'))) {
    return 'CPU-only confidential workloads using the NVIDIA guest stack. No GPU required.'
  }
  if (traits.has('snp')) return 'Confidential workloads protected by AMD SEV-SNP.'
  if (traits.has('tdx')) return 'Confidential workloads protected by Intel TDX.'
  if (traits.has('se')) return 'IBM Z Secure Execution workloads.'
  if (traits.has('openvmm')) return 'Azure environments built around OpenVMM.'
  if (traits.has('dragonball')) {
    return 'An all-in-one shim and VMM for a smaller stack and fast startup.'
  }
  if (traits.has('nvidia') && traits.has('cpu')) {
    return 'A minimal, hardened QEMU and runtime stack.'
  }
  if (traits.has('azure')) return 'The Azure-tuned Cloud Hypervisor runtime.'
  if (traits.has('clh')) return 'A lightweight, modern alternative to QEMU.'
  return 'The broadly compatible default for general Kata workloads.'
}

const isFamilyEnabled = (
  selection: FamilySelections[string] | undefined,
) => selection?.enabled ?? Boolean(selection?.modeId)

const profileSummary = (
  vendor: VendorCatalog,
  selection: FamilySelections[string] | undefined,
) => {
  if (!selection?.modeId) return isFamilyEnabled(selection) ? 'SELECT MODE' : ''
  if (selection.modeId === 'off') return 'PASSTHROUGH'
  const mode = selection.modeId === 'on' ? 'CC' : selection.modeId.toUpperCase()
  const tees = vendor.runtime.cpuTees
    .filter(({ id }) => selection.cpuTeeIds.includes(id))
    .map(({ displayName }) => displayName)
  return `${mode} · ${tees.length > 0 ? tees.join(' + ') : 'SELECT CPU'}`
}

const needsCpuSelection = (
  selection: FamilySelections[string] | undefined,
) =>
  Boolean(
    selection?.modeId &&
      selection.modeId !== 'off' &&
      selection.cpuTeeIds.length === 0,
  )

const imageChartOptions = [
  { id: 'kataDeploy', label: 'Kata deploy', pullSecrets: true },
  { id: 'nfd', label: 'Node Feature Discovery', pullSecrets: true },
  { id: 'devicePlugin', label: 'Kata device plugin', pullSecrets: false },
  { id: 'provisioner', label: 'Kata device provisioner', pullSecrets: true },
] as const

type Theme = 'light' | 'dark'
type ReleaseOption = { version: string; path: string }

const preferredSystemTheme = (): Theme =>
  window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'

function App() {
  const [showDocs, setShowDocs] = useState(() => window.location.hash.startsWith('#docs'))
  useEffect(() => {
    const navigate = () => {
      setShowDocs(window.location.hash.startsWith('#docs'))
      if (!window.location.hash.startsWith('#docs')) window.scrollTo({ top: 0, behavior: 'instant' })
    }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])
  const [releaseOptions, setReleaseOptions] = useState<ReleaseOption[]>([])
  const [latestStableVersion, setLatestStableVersion] = useState<string | null>(null)
  const releasePickerRef = useRef<HTMLDetailsElement>(null)
  const [themePreference, setThemePreference] = useState<Theme | 'system'>(() => {
    const savedTheme = window.localStorage.getItem('krab-theme-override')
    return savedTheme === 'light' || savedTheme === 'dark' ? savedTheme : 'system'
  })
  const [systemTheme, setSystemTheme] = useState<Theme>(() => {
    const preferredTheme = preferredSystemTheme()
    document.documentElement.dataset.theme =
      themePreference === 'system' ? preferredTheme : themePreference
    return preferredTheme
  })
  const theme = themePreference === 'system' ? systemTheme : themePreference
  const [step, setStep] = useState<1 | 2>(catalog.product && catalog.vendors.length === 1 ? 2 : 1)
  const familyArchitectureReason = (family: VendorCatalog['hardwareFamilies'][number]) =>
    selectedVendorId === 'custom' &&
    !(cluster.architectures ?? []).some((architecture) => family.supportedArches.includes(architecture))
      ? `Requires ${family.supportedArches.map((arch) => arch.toUpperCase()).join(' or ')}`
      : selectedVendorId === 'custom' &&
        !selectedVendor.runtime.shims.some(({ selectionGroup, supportedArches }) =>
          selectionGroup === 'gpu' && supportedArches.some((architecture) =>
            family.supportedArches.includes(architecture) &&
            (cluster.architectures ?? []).includes(architecture)))
      ? 'No compatible GPU RuntimeClass for the selected architecture'
      : null
  const [selectedVendorId, setSelectedVendorId] = useState(productInitial?.vendorId ?? catalog.vendors[0]?.id ?? '')
  const selectedVendor = catalog.vendors.find(({ id }) => id === selectedVendorId) ??
    catalog.vendors[0]
  const runtimeOnlyVendor = isRuntimeOnlyVendor(selectedVendor)
  const [copied, setCopied] = useState<'install' | 'values' | null>(null)
  const [importMessage, setImportMessage] = useState<{
    type: 'success' | 'warning' | 'error'
    text: string
  } | null>(null)
  const [selections, setSelections] = useState<FamilySelections>(() =>
    productInitial?.selections ?? initialSelections(selectedVendor),
  )
  const [cluster, setCluster] = useState<ClusterConfiguration>(productInitial?.cluster ?? {
    distributionId: null,
    selinuxEnabled: false,
    architectures: [],
  })
  const [deploymentName, setDeploymentName] = useState(productInitial?.deploymentName ?? '')
  const [runtime, setRuntime] = useState<RuntimeConfiguration>(productInitial?.runtime ?? {
    selectedShimIds: [],
    runtimeHttpsProxy: '',
    runtimeNoProxy: '',
    nvidiaDcgmEnabled: false,
  })
  const [advanced, setAdvanced] = useState<AdvancedConfiguration>(
    () => productInitial?.advanced ?? createAdvancedConfiguration(),
  )
  const installErofsUtils = advanced.installErofsUtils
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    const properties = productTheme(catalog, theme)
    for (const [name, value] of Object.entries(properties)) document.documentElement.style.setProperty(name, value)
    return () => {
      for (const name of Object.keys(properties)) document.documentElement.style.removeProperty(name)
    }
  }, [theme])
  useEffect(() => {
    let active = true
    fetch(`${releasesUrl}manifest.json`)
      .then((response) => response.ok ? response.json() : null)
      .then((manifest: { currentVersion?: string; releases?: ReleaseOption[] } | null) => {
        if (active && Array.isArray(manifest?.releases)) {
          setReleaseOptions(manifest.releases.filter(({ version, path }) =>
            typeof version === 'string' &&
            /^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?$/.test(version) &&
            path === `./${version}/index.html`))
          setLatestStableVersion(typeof manifest.currentVersion === 'string'
            ? manifest.currentVersion : null)
        }
      })
      .catch(() => {})
    return () => { active = false }
  }, [])
  useEffect(() => {
    const closeReleasePicker = (event: PointerEvent) => {
      const picker = releasePickerRef.current
      if (picker?.open && !picker.contains(event.target as Node)) picker.open = false
    }
    document.addEventListener('pointerdown', closeReleasePicker)
    return () => document.removeEventListener('pointerdown', closeReleasePicker)
  }, [])
  useEffect(() => {
    window.localStorage.removeItem('krab-theme')
    const colorScheme = window.matchMedia('(prefers-color-scheme: dark)')
    const followSystemTheme = (event: MediaQueryListEvent) =>
      setSystemTheme(event.matches ? 'dark' : 'light')
    colorScheme.addEventListener('change', followSystemTheme)
    return () => colorScheme.removeEventListener('change', followSystemTheme)
  }, [])
  const artifacts = useMemo(() => {
    const release = normalizeDeploymentName(deploymentName, catalog.plannedArchitecture.charts.krab.releaseName)
    const config = buildCliConfiguration(selectedVendor, selections, cluster, runtime, advanced, release, catalog.plannedArchitecture.namespace)
    const validationError = validateCliConfiguration(config, catalog)
    let values = ''
    try {
      values = buildValuesBundle(catalog, selectedVendor, selections, cluster, runtime, advanced, release)
    } catch { /* Incomplete drafts remain editable; validation explains the issue. */ }
    return { values, validationError, install: buildInstallScript(catalog, deploymentName) }
  }, [advanced, cluster, deploymentName, runtime, selectedVendor, selections])

  const valuesFileName = buildValuesFileName(catalog, deploymentName)
  const effectiveDeploymentName = normalizeDeploymentName(
    deploymentName,
    catalog.plannedArchitecture.charts.krab.releaseName,
  )
  const incompleteFamilies = selectedVendor.hardwareFamilies.filter((family) =>
    family.availability === 'available' &&
    isFamilyEnabled(selections[family.id]) &&
    (!selections[family.id]?.modeId ||
      needsCpuSelection(selections[family.id])),
  )
  const unsupportedSelection = selectedVendor.hardwareFamilies.some((family) =>
    selections[family.id]?.modeId && familyArchitectureReason(family))
  const selectedDistribution =
    catalog.plannedArchitecture.cluster.distributions.find(
      ({ id }) => id === cluster.distributionId,
    )
  const runtimeDistributionReason = (shim: VendorCatalog['runtime']['shims'][number]) =>
    selectedDistribution?.unsupportedSnapshotters?.[shim.snapshotter]
  const installedRuntimeClasses = useMemo(() => {
    const shimIds = resolveRuntimeShimIds(
      selectedVendor,
      selections,
      runtime,
    )
    const baseShim = selectedVendor.runtime.shims.find(({ id, selectionGroup }) =>
      selectionGroup === 'gpu' && !/(?:snp|tdx)/.test(id)) ?? selectedVendor.runtime.shims.find(
      ({ id }) => !id.includes('-snp-') && !id.includes('-tdx-'),
    )

    return shimIds.flatMap((shimId) => {
      const shim = selectedVendor.runtime.shims.find(({ id }) => id === shimId)
      if (!shim) return []
      const tee = selectedVendor.runtime.cpuTees.find(
        ({ shimId: teeShimId }) => teeShimId === shimId,
      )
      const contexts = selectedVendor.hardwareFamilies.flatMap((family) => {
        if (family.availability !== 'available') return []
        const selection = selections[family.id]
        const mode = family.modes.find(({ id }) => id === selection?.modeId)
        if (!mode) return []
        if (mode.id === 'off' && shim.id === baseShim?.id) {
          return [`${family.displayName} · ${mode.displayName}`]
        }
        if (tee && selection.cpuTeeIds.includes(tee.id)) {
          return [
            `${family.displayName} · ${mode.displayName} · ${tee.displayName}`,
          ]
        }
        return []
      })
      const purpose =
        shim.selectionGroup === 'gpu' || selectedVendor.id === 'nvidia'
          ? shim.userSelectable
            ? 'CPU-only Kata pod sandboxes using the NVIDIA-optimized runtime.'
            : tee
            ? `NVIDIA pod sandboxes using confidential GPUs on ${tee.displayName} hosts.`
            : 'NVIDIA pod sandboxes using direct GPU passthrough.'
          : runtimeUse(shim.id)

      return [{ ...shim, purpose, contexts }]
    })
  }, [runtime, selectedVendor, selections])
  const confidentialComputingEnabled = useMemo(
    () =>
      usesConfidentialComputing(
        selectedVendor,
        selections,
        runtime,
        advanced.customRuntimes,
      ),
    [advanced.customRuntimes, runtime, selectedVendor, selections],
  )
  const customRuntimeErrors = useMemo(
    () => validateCustomRuntimes(selectedVendor, advanced.customRuntimes),
    [advanced.customRuntimes, selectedVendor],
  )
  const hasRuntimeSelection =
    installedRuntimeClasses.length > 0 || advanced.customRuntimes.length > 0
  const hasHardwareSelection = selectedVendor.hardwareFamilies.some(
    (family) =>
      family.availability === 'available' &&
      Boolean(selections[family.id]?.modeId),
  )
  const hasFabricSelection = selectedVendor.hardwareFamilies.some((family) => {
    const selection = selections[family.id]
    return family.availability === 'available' && isFamilyEnabled(selection) &&
      family.modes.some((mode) =>
        mode.id === selection?.modeId && mode.requiresFabricService)
  })
  const fabricService = {
    image: '',
    runtimeClassName: '',
    ...advanced.fabricService,
    enabled: advanced.fabricService?.enabled ?? hasFabricSelection,
  }
  const canEditFabricService = feature('advanced') && feature('components') && feature('imageOverrides')
  const updateFabricService = (changes: Partial<NonNullable<AdvancedConfiguration['fabricService']>>) => {
    setAdvanced((current) => ({
      ...current,
      fabricService: {
        image: '',
        runtimeClassName: '',
        ...current.fabricService,
        ...changes,
      },
    }))
  }
  const hasStandaloneRuntimeSelection = selectedVendor.runtime.shims.some(
    ({ id, userSelectable }) =>
      userSelectable && runtime.selectedShimIds.includes(id),
  )
  const selectedNvidiaCpuRuntimeCount = selectedVendor.runtime.shims.filter(
    ({ id, selectionGroup }) =>
      selectionGroup === 'cpu' && runtime.selectedShimIds.includes(id),
  ).length
  const selectedRuntimeShimCount = selectedVendor.runtime.shims.filter(({ id }) =>
    runtime.selectedShimIds.includes(id),
  ).length
  const installedRuntimeClassCount =
    installedRuntimeClasses.length + advanced.customRuntimes.length
  const customArchitectures = cluster.architectures ?? []
  const uncoveredArchitectures = selectedVendor.id === 'custom'
    ? uncoveredRuntimeArchitectures(selectedVendor, customArchitectures,
      installedRuntimeClasses.map(({ id }) => id), advanced.customRuntimes)
    : []
  const requiresErofs =
    (fabricService.enabled && !fabricService.runtimeClassName.trim()) ||
    selectedVendor.hardwareFamilies.some(
      (family) =>
        family.availability === 'available' &&
        selections[family.id]?.modeId === 'off',
    ) ||
    selectedVendor.runtime.shims.some(
      ({ id, snapshotter }) =>
        runtime.selectedShimIds.includes(id) && snapshotter === 'erofs',
    ) ||
    advanced.customRuntimes.some(
      (customRuntime) =>
        customRuntimeSnapshotter(selectedVendor, customRuntime) === 'erofs',
    )
  const erofsDiskSizeMissing =
    requiresErofs &&
    advanced.erofsSnapshotterMode === 'disk' &&
    advanced.erofsDiskSize.trim().length === 0
  const components = resolveComponents(
    selectedVendor, selections, advanced.components, runtime, advanced.customRuntimes,
  )
  const valuesReady =
    !artifacts.validationError &&
    cluster.distributionId !== null &&
    (!(components.kataDeploy || components.provisioner) ||
      (incompleteFamilies.length === 0 && !unsupportedSelection)) &&
    (!components.kataDeploy || (
      (selectedVendor.id !== 'custom' ||
        (customArchitectures.length > 0 && uncoveredArchitectures.length === 0)) &&
      !erofsDiskSizeMissing &&
      customRuntimeErrors.length === 0 &&
      (runtimeOnlyVendor || selectedVendor.id === 'custom'
        ? hasRuntimeSelection
        : hasHardwareSelection || hasStandaloneRuntimeSelection || advanced.customRuntimes.length > 0)))

  const selectVendor = (vendor: VendorCatalog) => {
    setImportMessage(null)
    setSelectedVendorId(vendor.id)
    setSelections(productInitial?.vendorId === vendor.id ? structuredClone(productInitial.selections) : initialSelections(vendor))
    const productCluster = productInitial ? structuredClone(productInitial.cluster) : null
    if (productCluster) {
      const supportedArchitectures = [...new Set(vendor.runtime.shims.flatMap(shim => shim.supportedArches))]
      productCluster.architectures = productCluster.architectures.filter(architecture => supportedArchitectures.includes(architecture))
      if (productCluster.architectures.length === 0) productCluster.architectures = supportedArchitectures
    }
    setCluster(productCluster ?? { distributionId: null, selinuxEnabled: false, architectures: [] })
    setRuntime(productInitial?.vendorId === vendor.id ? structuredClone(productInitial.runtime) : {
      selectedShimIds:
        isRuntimeOnlyVendor(vendor) && vendor.id !== 'custom'
          ? vendor.runtime.shims.map(({ id }) => id)
          : [],
      runtimeHttpsProxy: '',
      runtimeNoProxy: '',
      nvidiaDcgmEnabled: false,
    })
    setAdvanced(productInitial ? structuredClone(productInitial.advanced) : createAdvancedConfiguration())
    setStep(2)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const loadValuesFile = async (file: File | undefined) => {
    if (!file) return
    try {
      let imported = importValuesBundle(catalog, await file.text(), file.name)
      if (catalog.product) {
        const vendor = catalog.vendors.find(({ id }) => id === imported.vendorId)
        if (!vendor) throw new Error('This deployment path is unavailable in this product.')
        const config = buildCliConfiguration(vendor, imported.selections, imported.cluster,
          imported.runtime, imported.advanced,
          normalizeDeploymentName(imported.deploymentName, catalog.plannedArchitecture.charts.krab.releaseName),
          catalog.plannedArchitecture.namespace)
        const normalized = coreRequest<ReturnType<typeof buildCliConfiguration>>('normalizeProduct', config, catalog)
        imported = { ...imported, ...websiteConfiguration(normalized) }
      }
      setSelectedVendorId(imported.vendorId)
      setSelections(imported.selections)
      setCluster(imported.cluster)
      setRuntime(imported.runtime)
      setAdvanced(imported.advanced)
      setDeploymentName(imported.deploymentName)
      setImportMessage({
        type: imported.warnings.length ? 'warning' : 'success',
        text: `${file.name} loaded. ${imported.warnings.join(' ') || 'Review the imported configuration before deploying.'}`,
      })
      setStep(2)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (error) {
      setImportMessage({
        type: 'error',
        text: error instanceof Error ? error.message : 'Unable to load values.yaml.',
      })
    }
  }

  const selectMode = (familyId: string, modeId: string | null) => {
    const family = selectedVendor.hardwareFamilies.find(({ id }) => id === familyId)
    if (!family || family.availability !== 'available') return
    if (familyArchitectureReason(family)) return
    const mode = family.modes.find(({ id }) => id === modeId)
    const supportedCpuTeeIds = mode?.supportedCpuTeeIds ?? []
    setSelections((current) => ({
      ...current,
      [familyId]: {
        enabled: true,
        modeId,
        cpuTeeIds:
          modeId && modeId !== 'off'
            ? supportedCpuTeeIds.length === 1
              ? supportedCpuTeeIds
              : (current[familyId]?.cpuTeeIds ?? []).filter((cpuTeeId) =>
                  supportedCpuTeeIds.includes(cpuTeeId),
                )
            : [],
      },
    }))
  }

  const toggleFamily = (familyId: string, enabled: boolean) => {
    const family = selectedVendor.hardwareFamilies.find(({ id }) => id === familyId)
    if (!family || family.availability !== 'available') return
    if (enabled && familyArchitectureReason(family)) return
    setSelections((current) => ({
      ...current,
      [familyId]: enabled
        ? {
            enabled: true,
            modeId: current[familyId]?.modeId ?? null,
            cpuTeeIds: current[familyId]?.cpuTeeIds ?? [],
          }
        : { enabled: false, modeId: null, cpuTeeIds: [] },
    }))
  }

  const toggleCpuTee = (familyId: string, cpuTeeId: string) => {
    setSelections((current) => ({
      ...current,
      [familyId]: {
        enabled: true,
        modeId: current[familyId]?.modeId ?? null,
        cpuTeeIds: current[familyId]?.cpuTeeIds.includes(cpuTeeId)
          ? current[familyId].cpuTeeIds.filter((id) => id !== cpuTeeId)
          : [...(current[familyId]?.cpuTeeIds ?? []), cpuTeeId],
      },
    }))
  }

  const toggleRuntimeShim = (shimId: string) => {
    const shim = selectedVendor.runtime.shims.find(({ id }) => id === shimId)
    if (shim && runtimeDistributionReason(shim) && !runtime.selectedShimIds.includes(shimId)) return
    if (selectedVendor.id === 'custom' && shim &&
      !shim.supportedArches.some((architecture) => customArchitectures.includes(architecture))) return
    setRuntime((current) => ({
      ...current,
      selectedShimIds: current.selectedShimIds.includes(shimId)
        ? current.selectedShimIds.filter((id) => id !== shimId)
        : [...current.selectedShimIds, shimId],
    }))
  }

  const toggleCustomArchitecture = (architecture: string) => {
    const nextArchitectures = customArchitectures.includes(architecture)
      ? customArchitectures.filter((item) => item !== architecture)
      : [...customArchitectures, architecture]
    const gpuArchitectures = new Set(
      selectedVendor.runtime.shims
        .filter(({ selectionGroup }) => selectionGroup === 'gpu')
        .flatMap(({ supportedArches }) => supportedArches),
    )

    setCluster((current) => ({ ...current, architectures: nextArchitectures }))
    setRuntime((current) => ({
      ...current,
      selectedShimIds: current.selectedShimIds.filter((id) =>
        selectedVendor.runtime.shims.some((shim) =>
          shim.id === id && shim.supportedArches.some((arch) =>
            nextArchitectures.includes(arch))),
      ),
    }))
    setSelections((current) => Object.fromEntries(
      selectedVendor.hardwareFamilies.map((family) => [family.id,
        family.supportedArches.some((arch) =>
          nextArchitectures.includes(arch) && gpuArchitectures.has(arch))
          ? current[family.id] ?? { enabled: false, modeId: null, cpuTeeIds: [] }
          : { enabled: false, modeId: null, cpuTeeIds: [] },
      ]),
    ))
  }

  const updateNodeSelector = (
    index: number,
    field: 'key' | 'value',
    value: string,
  ) => {
    setAdvanced((current) => ({
      ...current,
      nodeSelector: current.nodeSelector.map((entry, entryIndex) =>
        entryIndex === index ? { ...entry, [field]: value } : entry,
      ),
    }))
  }

  const updateToleration = (
    index: number,
    field: keyof AdvancedConfiguration['tolerations'][number],
    value: string,
  ) => {
    setAdvanced((current) => ({
      ...current,
      tolerations: current.tolerations.map((entry, entryIndex) =>
        entryIndex === index ? { ...entry, [field]: value } : entry,
      ),
    }))
  }

  const updateNodeAffinity = (
    index: number,
    changes: Partial<AdvancedConfiguration['nodeAffinity'][number]>,
  ) => {
    setAdvanced((current) => ({
      ...current,
      nodeAffinity: current.nodeAffinity.map((entry, entryIndex) =>
        entryIndex === index ? { ...entry, ...changes } : entry,
      ),
    }))
  }

  const updateImageConfiguration = (
    chart: keyof AdvancedConfiguration['images'],
    changes: Partial<ChartImageConfiguration> & {
      kubectlReference?: string
      kubectlTag?: string
    },
  ) => {
    setAdvanced((current) => ({
      ...current,
      images: {
        ...current.images,
        [chart]: { ...current.images[chart], ...changes },
      },
    }))
  }

  const addCustomRuntime = () => {
    const usedNames = new Set(
      advanced.customRuntimes.map(({ name }) => name.trim()),
    )
    let name = 'custom-runtime'
    let suffix = 2
    while (usedNames.has(name)) {
      name = `custom-runtime-${suffix}`
      suffix += 1
    }
    const baseRuntime = installedRuntimeClasses[0] ?? selectedVendor.runtime.shims[0]
    if (!baseRuntime) return
    setAdvanced((current) => ({
      ...current,
      customRuntimes: [
        ...current.customRuntimes,
        {
          name,
          baseConfig: baseRuntime.id,
          dropIn: '',
          runtimeClass: buildCustomRuntimeClass(name),
        },
      ],
    }))
  }

  const updateCustomRuntime = (
    index: number,
    changes: Partial<CustomRuntimeConfiguration>,
  ) => {
    setAdvanced((current) => ({
      ...current,
      customRuntimes: current.customRuntimes.map((entry, entryIndex) =>
        entryIndex === index ? { ...entry, ...changes } : entry,
      ),
    }))
  }

  const updateCustomRuntimeName = (index: number, name: string) => {
    setAdvanced((current) => ({
      ...current,
      customRuntimes: current.customRuntimes.map((entry, entryIndex) =>
        entryIndex === index
          ? {
              ...entry,
              name,
              runtimeClass:
                entry.runtimeClass === buildCustomRuntimeClass(entry.name)
                  ? buildCustomRuntimeClass(name)
                  : entry.runtimeClass,
            }
          : entry,
      ),
    }))
  }

  const updateCustomRuntimeBase = (index: number, baseConfig: string) => {
    updateCustomRuntime(index, { baseConfig })
  }

  const copyCode = async (target: 'install' | 'values') => {
    if (target === 'values' && !valuesReady) return
    await navigator.clipboard.writeText(artifacts[target])
    setCopied(target)
    window.setTimeout(() => setCopied(null), 1600)
  }

  const downloadValues = (native = false) => {
    if (!valuesReady) return
    const blob = new Blob([native
      ? JSON.stringify(buildCliConfiguration(selectedVendor, selections, cluster, runtime, advanced, effectiveDeploymentName, catalog.plannedArchitecture.namespace), null, 2) + '\n'
      : artifacts.values], {
      type: 'application/yaml',
    })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = native ? 'krab.json' : valuesFileName
    document.body.append(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 0)
  }

  const restart = () => {
    window.location.hash = 'builder'
    setImportMessage(null)
    setStep(1)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const selectableReleases = isDevelopmentBuild
    ? releaseOptions
    : releaseOptions.filter(({ version }) => version !== packageData.version)

  return (
    <>
    {isDevelopmentBuild && (
      <aside className="development-notice" role="note">
        <span>You are viewing Next, an unreleased build from main.</span>
        {latestStableVersion && <a href={siteRootUrl}>Open the latest stable release</a>}
      </aside>
    )}
    <div className="app-shell">
      <header className={`site-header${catalog.product ? ' product-header' : ''}`}>
        <button className="brand" onClick={restart} aria-label={`${catalog.product?.name ?? 'Kata Reference Architecture Builder'} home`}>
          {catalog.product?.logo && <img className="product-mark" src={catalog.product.logo} alt="" />}
          <span className="brand-copy">
            <strong>{catalog.product?.name ?? 'KRAB'}</strong>
            <span className="brand-separator">·</span>
            <small>{catalog.product?.description || 'Kata Reference Architecture Builder'}</small>
          </span>
        </button>

        <details hidden={!!catalog.product} className="release-picker" ref={releasePickerRef}>
          <summary>{isDevelopmentBuild ? 'Next' : packageData.version} <ChevronDown size={12} aria-hidden="true" /></summary>
          <div className="release-picker-menu">
            {selectableReleases.map(({ version, path }) => (
              <a key={version} href={version === latestStableVersion
                ? siteRootUrl : `${releasesUrl}${path.slice(2)}`}>
                {version}
              </a>
            ))}
            {selectableReleases.length === 0 && isDevelopmentBuild &&
              <span>No stable releases yet</span>}
            {!isDevelopmentBuild && <a href={`${siteRootUrl}dev/`}>Next</a>}
          </div>
        </details>
        <nav aria-label="Downloads and display settings">
          <a className="cli-nav-link" href="#docs">
            <BookOpen size={15} aria-hidden="true" /> Docs
          </a>
          <button
            type="button"
            className="theme-toggle"
            aria-label={`Use ${theme === 'light' ? 'dark' : 'light'} theme`}
            title={`Use ${theme === 'light' ? 'dark' : 'light'} theme`}
            aria-pressed={theme === 'dark'}
            onClick={() => {
              const nextTheme = theme === 'light' ? 'dark' : 'light'
              window.localStorage.setItem('krab-theme-override', nextTheme)
              setThemePreference(nextTheme)
            }}
          >
            {theme === 'light' ? (
              <Moon size={15} aria-hidden="true" />
            ) : (
              <Sun size={15} aria-hidden="true" />
            )}
          </button>
        </nav>
      </header>

      <main>
        {showDocs ? <Documentation version={packageData.version} development={isDevelopmentBuild} /> : <>
        {step === 1 && (
          <section className={`intro${catalog.product?.logo ? ' intro-with-logo' : ''}`}>
            <div className="intro-copy">
              <h1>
                Deploy the full Kata stack
                <br />
                {' '}
                <span>with one command.</span>
              </h1>
              <p>KRAB generates version-pinned Helm values and a deployment command.</p>
            </div>
            {catalog.product?.logo && <img
              className="intro-logo"
              src={catalog.product.logo}
              alt=""
              aria-hidden="true"
            />}
          </section>
        )}

        <section className="explorer" aria-live="polite">
          {step === 1 ? (
            <div className="panel vendor-panel">
              <div className="panel-heading">
                <div>
                  <h2>Choose your deployment path</h2>
                  <p>
                    Start a new configuration below, or load a values.yaml from
                    a previous KRAB deployment.
                  </p>
                  <label className="import-values-button deployment-import-values">
                    <Upload size={15} />
                    Load previous deployment
                    <input
                      type="file"
                      accept=".yaml,.yml,application/yaml,text/yaml,text/x-yaml"
                      onChange={(event) => {
                        void loadValuesFile(event.target.files?.[0])
                        event.target.value = ''
                      }}
                    />
                  </label>
                </div>
              </div>

              {importMessage?.type === 'error' && (
                <p className="import-values-message error" role="alert">
                  <AlertTriangle size={15} /> {importMessage.text}
                </p>
              )}

              <section className="component-versions" aria-label="Component versions">
                {frontPageVersions.map(({ label, components }) => (
                  <p key={label} className="component-version-line">
                    <strong>{label}</strong>
                    {components.map(({ name, version }) => (
                      <span key={name}>{name} <code>{version}</code></span>
                    ))}
                  </p>
                ))}
              </section>

              <CliGuide product={!!catalog.product} />

              <IommufdSetupNote reports={[]} />

              <div className="platform-directory">
                <section className="platform-group">
                  <header>
                    <span>Build your own</span>
                    <p>Combine runtimes and hardware paths across node types.</p>
                  </header>
                  <div className="platform-list">
                    {catalog.vendors.filter(({ id }) => id === 'custom').map((vendor) => (
                      <button
                        className="platform-row"
                        key={vendor.id}
                        onClick={() => selectVendor(vendor)}
                      >
                        <span className={`platform-row-brand vendor-${vendor.id}`}>
                          {vendor.logo && <img src={logoFor(vendor, theme)} alt="" />}
                          <strong>{vendor.displayName}</strong>
                        </span>
                        <span className="platform-row-description">{vendor.description}
                        </span>
                        <span className="platform-row-capabilities">
                          {vendor.capabilities.map(({ id }) => capabilityName(id)).join(' · ')}
                        </span>
                        <span className="platform-row-action">
                          Configure <ArrowRight size={17} />
                        </span>
                      </button>
                    ))}
                  </div>
                </section>

                <section className="platform-group">
                  <header>
                    <span>Vendor paths</span>
                    <p>Start with a focused CPU or GPU configuration.</p>
                  </header>
                  <div className="platform-list">
                    {catalog.vendors.filter(({ id }) => id !== 'custom').map((vendor) => (
                  <button
                    className="platform-row"
                    key={vendor.id}
                    onClick={() => selectVendor(vendor)}
                  >
                    <span className={`platform-row-brand vendor-${vendor.id}`}>
                      <img src={logoFor(vendor, theme)} alt={vendor.displayName} />
                    </span>
                    <span className="platform-row-description">{vendor.description}
                    </span>
                    <span className="platform-row-capabilities">
                      {vendor.capabilities.map(({ id }) => capabilityName(id)).join(' · ')}
                    </span>
                    <span className="platform-row-action">
                      Configure <ArrowRight size={17} />
                    </span>
                  </button>
                    ))}
                  </div>
                </section>
              </div>

              <section className="managed-platform-guidance">
                <header>
                  <h3>Managed platform guidance</h3>
                </header>
                <div className="managed-platform-list">
                  <article className="managed-platform-row">
                    <div className="managed-platform-brand azure-brand">
                      <img
                        src={brandLogos['./assets/brands/azure-aks.svg']}
                        alt=""
                      />
                      <span>
                        <small>Microsoft Azure</small>
                        <strong>AKS Pod Sandboxing</strong>
                      </span>
                    </div>
                    <p>
                      Although KRAB works on Azure, the preferred path is{' '}
                      <a
                        href="https://learn.microsoft.com/en-us/azure/aks/use-pod-sandboxing"
                        target="_blank"
                        rel="noreferrer"
                      >
                        AKS Pod Sandboxing
                        <ExternalLink size={12} />
                      </a>
                      .
                    </p>
                    <span className="managed-platform-meta">
                      AKS-managed · Kata Containers
                    </span>
                  </article>
                  <article className="managed-platform-row">
                    <div className="managed-platform-brand">
                      <img
                        src={brandLogos['./assets/brands/openshift.svg']}
                        alt=""
                      />
                      <span>
                        <small>Red Hat OpenShift</small>
                        <strong>OpenShift Sandboxed Containers</strong>
                      </span>
                    </div>
                    <p>
                      KRAB does not work with OpenShift. Use OpenShift Sandboxed
                      Containers instead.
                    </p>
                    <span className="managed-platform-meta">
                      Operator-managed · Kata Containers
                    </span>
                  </article>
                </div>
              </section>
            </div>
          ) : (
            <div className="install-builder">
              <div className="builder-toolbar">
                <button className="back-link" onClick={restart}>← Back to vendors</button>
                <span className="builder-vendor-context">
                  <span className={`builder-vendor-logo vendor-${selectedVendor.id}`}>
                    {selectedVendor.logo && <img src={logoFor(selectedVendor, theme)} alt="" />}
                    {selectedVendor.id === 'custom' && (
                      <strong>{selectedVendor.displayName}</strong>
                    )}
                  </span>
                </span>
              </div>

              {importMessage && (
                <p
                  className={`import-values-message ${importMessage.type}`}
                  role={importMessage.type === 'success' ? 'status' : 'alert'}
                >
                  {importMessage.type !== 'success' ? (
                    <AlertTriangle size={15} />
                  ) : (
                    <Check size={15} />
                  )}
                  {importMessage.text}
                </p>
              )}

              {selectedVendor.id === 'custom' && <section className="custom-architectures" aria-label="Target architectures">
                <header><h2>Target architectures</h2><p>Every selected architecture must have a runtime.</p></header>
                <div className="custom-architecture-options">
                  {['amd64', 'arm64', 'ppc64le', 's390x'].filter((architecture) => !catalog.product || selectedVendor.runtime.shims.some(shim => shim.supportedArches.includes(architecture))).map((architecture) => <label key={architecture}>
                    <input type="checkbox" checked={customArchitectures.includes(architecture)} onChange={() =>
                      toggleCustomArchitecture(architecture)
                    } />
                    {architecture.toUpperCase()}
                  </label>)}
                </div>
                {customArchitectures.length === 0 && <p className="custom-architecture-help">Select an architecture to choose runtimes.</p>}
                {uncoveredArchitectures.length > 0 && <p className="custom-architecture-help">Select a runtime for {uncoveredArchitectures.join(', ')}.</p>}
              </section>}

              <section
                className={`cluster-config cluster-config-wide ${
                  cluster.distributionId ? '' : 'incomplete'
                }`}
              >
                <header>
                  <div>
                    <span>Cluster configuration</span>
                    <strong>Kubernetes platform</strong>
                  </div>
                  <em>{cluster.distributionId ? 'Configured' : 'Required'}</em>
                </header>
                <div className="cluster-fields">
                  <div className="cluster-field">
                    <div className="field-label">
                      Distribution
                      <details className="info-popover">
                        <summary aria-label="Distribution support details">i</summary>
                        <div className="popover-panel">
                          <strong>Supported layouts</strong>
                          <p>
                            RKE2, K3s, MicroK8s, and k0s are supported with
                            their default deployment configuration only. kubeadm
                            maps to kata-deploy&apos;s standard k8s profile.
                          </p>
                        </div>
                      </details>
                    </div>
                    <DistributionSelect
                      options={catalog.plannedArchitecture.cluster.distributions}
                      value={cluster.distributionId}
                      onChange={(distributionId) =>
                        setCluster((current) => ({
                          ...current,
                          distributionId,
                        }))
                      }
                    />
                  </div>
                  <label className="cluster-field">
                    <span className="field-label">
                      Deployment name
                      <small>Optional · defaults to {catalog.plannedArchitecture.charts.krab.releaseName}</small>
                    </span>
                    <input
                      type="text"
                      value={deploymentName}
                      maxLength={53}
                      placeholder="krab"
                      onChange={(event) => setDeploymentName(event.target.value)}
                    />
                  </label>
                </div>
                {!cluster.distributionId && (
                  <p>Select a distribution to generate values.yaml.</p>
                )}
              </section>

              {requiresErofs && (
                <div
                  className={`runtime-prerequisite ${
                    installErofsUtils ? 'managed' : ''
                  }`}
                  role="note"
                >
                  {installErofsUtils ? (
                    <Check size={18} />
                  ) : (
                    <AlertTriangle size={18} />
                  )}
                  <div>
                    <strong>EROFS host prerequisite</strong>
                    {installErofsUtils ? (
                      <p>
                        The generated job-mode deployment stages mkfs.erofs 1.9.3
                        on every targeted node before validating the host.
                      </p>
                    ) : (
                      <p>
                        Install erofs-utils 1.8.2 or newer on every targeted node,
                        or enable utility installation under Advanced deployment
                        configuration.
                      </p>
                    )}
                  </div>
                </div>
              )}

              <details className="advanced-config" hidden={!feature('advanced')}>
                <summary>
                  <span>
                    <strong>Advanced deployment configuration</strong>
                    <small>
                      Most deployments can use the generated defaults. Change
                      these only for environment-specific requirements.
                    </small>
                  </span>
                  <ChevronDown size={17} />
                </summary>
                <div className="advanced-config-body">
                  {components.qgs && (
                    <section className="advanced-group">
                      <header>
                        <span>Intel TDX</span>
                        <strong>Quote Generation Service</strong>
                        <small>Configure certificate provisioning and SGX device access.</small>
                      </header>
                      <div className="advanced-field-grid two-columns">
                        <label>
                          <span>Certificate provisioning</span>
                          <select value={advanced.qgs.mode}
                            onChange={(event) => {
                              const mode = event.target.value as AdvancedConfiguration['qgs']['mode']
                              setAdvanced((current) => ({ ...current, qgs: { ...current.qgs, mode } }))
                            }}>
                            <option value="">Chart default (Offline)</option>
                            <option value="Online">Online — retrieve from Intel PCS</option>
                            <option value="Offline">Offline — manually provision certificates</option>
                            <option value="External">External — use externally managed certificates</option>
                          </select>
                        </label>
                        <label>
                          <span>SGX device plugin</span>
                          <select value={advanced.qgs.deploySgxPlugin === null ? '' : String(advanced.qgs.deploySgxPlugin)}
                            onChange={(event) => {
                              const deploySgxPlugin = event.target.value === '' ? null : event.target.value === 'true'
                              setAdvanced((current) => ({ ...current, qgs: { ...current.qgs, deploySgxPlugin } }))
                            }}>
                            <option value="">Chart default (Deploy)</option>
                            <option value="true">Deploy with QGS</option>
                            <option value="false">Use an existing plugin</option>
                          </select>
                        </label>
                        {advanced.qgs.mode === 'Online' && (
                          <label>
                            <span>Intel PCS API key secret</span>
                            <input type="text" value={advanced.qgs.pcsApiKeySecretName}
                              placeholder="intel-pcs-api-key"
                              onChange={(event) => {
                                const pcsApiKeySecretName = event.target.value
                                setAdvanced((current) => ({ ...current, qgs: { ...current.qgs, pcsApiKeySecretName } }))
                              }} />
                            <small>Optional existing secret in the deployment namespace, with an api-key entry. Online mode supports anonymous requests.</small>
                          </label>
                        )}
                      </div>
                    </section>
                  )}
                  <section className="advanced-group">
                    <header>
                      <span>Kata runtime</span>
                      <strong>Guest network access</strong>
                      <small>
                        Proxy image pulls performed inside confidential Kata guests.
                      </small>
                    </header>
                    <div className="advanced-field-grid two-columns">
                      <label>
                        <span>HTTPS proxy</span>
                        <input
                          type="url"
                          value={runtime.runtimeHttpsProxy}
                          placeholder="https://proxy.example.com:8443"
                          onChange={(event) =>
                            setRuntime((current) => ({
                              ...current,
                              runtimeHttpsProxy: event.target.value,
                            }))
                          }
                        />
                      </label>
                      <label>
                        <span>NO_PROXY</span>
                        <input
                          type="text"
                          value={runtime.runtimeNoProxy}
                          placeholder="registry.internal,.svc,.cluster.local"
                          onChange={(event) =>
                            setRuntime((current) => ({
                              ...current,
                              runtimeNoProxy: event.target.value,
                            }))
                          }
                        />
                      </label>
                    </div>
                  </section>
                  {installedRuntimeClasses.length > 0 && (
                    <section className="advanced-group">
                      <header>
                        <span>Kata runtime · Selected RuntimeClasses</span>
                        <strong>Kata configuration drop-ins</strong>
                        <small>
                          Optional TOML appended to each selected runtime&apos;s
                          Kata configuration as config.d/50-user-overrides.toml.
                        </small>
                      </header>
                      <div className="shim-drop-in-list">
                        {installedRuntimeClasses.map((shim) => (
                          <label className="shim-drop-in" key={shim.id}>
                            <span>
                              <strong>{runtimeName(shim.id)}</strong>
                              <small>{shim.runtimeClass}</small>
                            </span>
                            <small className="drop-in-warning" role="note">
                              <AlertTriangle size={12} />
                              KRAB does not validate this drop-in.
                            </small>
                            <textarea
                              aria-label={`${shim.runtimeClass} Kata configuration drop-in`}
                              value={advanced.shimDropIns[shim.id] ?? ''}
                              placeholder={'[agent.kata]\ndial_timeout = 999'}
                              spellCheck={false}
                              onChange={(event) =>
                                setAdvanced((current) => ({
                                  ...current,
                                  shimDropIns: {
                                    ...current.shimDropIns,
                                    [shim.id]: event.target.value,
                                  },
                                }))
                              }
                            />
                          </label>
                        ))}
                      </div>
                    </section>
                  )}
                  <section className="advanced-group" hidden={!feature('customRuntimes')}>
                    <header>
                      <span>Kata runtime · Custom RuntimeClasses</span>
                      <strong>Custom runtimes</strong>
                      <small>
                        Create an additional runtime from a pinned base and an
                        editable Kubernetes RuntimeClass manifest.
                      </small>
                    </header>
                    <div className="advanced-list-heading">
                      <span>
                        {advanced.customRuntimes.length === 0
                          ? 'No custom runtimes configured'
                          : `${advanced.customRuntimes.length} custom runtime${
                              advanced.customRuntimes.length === 1 ? '' : 's'
                            }`}
                      </span>
                      <button type="button" onClick={addCustomRuntime}>
                        <Plus size={13} /> Add runtime
                      </button>
                    </div>
                    {advanced.customRuntimes.length > 0 && (
                      <div className="custom-runtime-list">
                        {advanced.customRuntimes.map((customRuntime, index) => {
                          const errors = customRuntimeErrors.filter(
                            (error) => error.index === index,
                          )
                          return (
                            <article className="custom-runtime-card" key={index}>
                              <header>
                                <div>
                                  <strong>
                                    {customRuntime.name.trim() || 'Unnamed runtime'}
                                  </strong>
                                  <small>
                                    {customRuntimeClassName(customRuntime)}
                                  </small>
                                </div>
                                <button
                                  type="button"
                                  aria-label={`Remove custom runtime ${index + 1}`}
                                  onClick={() =>
                                    setAdvanced((current) => ({
                                      ...current,
                                      customRuntimes:
                                        current.customRuntimes.filter(
                                          (_, entryIndex) => entryIndex !== index,
                                        ),
                                    }))
                                  }
                                >
                                  <Trash2 size={14} />
                                </button>
                              </header>
                              <div className="advanced-field-grid two-columns">
                                <label>
                                  <span>Runtime name</span>
                                  <input
                                    type="text"
                                    value={customRuntime.name}
                                    placeholder="my-runtime"
                                    onChange={(event) =>
                                      updateCustomRuntimeName(
                                        index,
                                        event.target.value,
                                      )
                                    }
                                  />
                                </label>
                                <label>
                                  <span>Base runtime</span>
                                  <select
                                    value={customRuntime.baseConfig}
                                    onChange={(event) =>
                                      updateCustomRuntimeBase(
                                        index,
                                        event.target.value,
                                      )
                                    }
                                  >
                                    {selectedVendor.runtime.shims.filter((shim) => !shim.derivedBase).map((shim) => (
                                      <option key={shim.id} value={shim.id} disabled={!!runtimeDistributionReason(shim)}>
                                        {runtimeName(shim.id)}{runtimeDistributionReason(shim) ? ` — ${runtimeDistributionReason(shim)}` : ''}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                              </div>
                              <div className="custom-runtime-editors">
                                <label>
                                  <span>Kata configuration drop-in</span>
                                  <small className="drop-in-warning" role="note">
                                    <AlertTriangle size={12} />
                                    KRAB does not validate this drop-in.
                                  </small>
                                  <textarea
                                    aria-label={
                                      `Custom runtime ${index + 1} ` +
                                      'Kata configuration drop-in'
                                    }
                                    value={customRuntime.dropIn}
                                    placeholder={'[hypervisor.qemu]\ndefault_memory = 1024'}
                                    spellCheck={false}
                                    onChange={(event) =>
                                      updateCustomRuntime(index, {
                                        dropIn: event.target.value,
                                      })
                                    }
                                  />
                                </label>
                                <label>
                                  <span>RuntimeClass manifest</span>
                                  <small className="drop-in-warning" role="note">
                                    <AlertTriangle size={12} />
                                    KRAB does not validate this manifest.
                                  </small>
                                  <textarea
                                    aria-label={`Custom runtime ${index + 1} RuntimeClass manifest`}
                                    value={customRuntime.runtimeClass}
                                    spellCheck={false}
                                    onChange={(event) =>
                                      updateCustomRuntime(index, {
                                        runtimeClass: event.target.value,
                                      })
                                    }
                                  />
                                </label>
                              </div>
                              {errors.length > 0 && (
                                <ul className="custom-runtime-errors">
                                  {errors.map((error, errorIndex) => (
                                    <li key={`${error.field}-${errorIndex}`}>
                                      {error.message}
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </article>
                          )
                        })}
                      </div>
                    )}
                  </section>
                  {selectedVendor.id === 'nvidia' && (
                    <section className="advanced-group component-toggle-group">
                    <div>
                      <span>Kata runtime · NVIDIA GPU RuntimeClasses</span>
                      <strong>DCGM metrics</strong>
                      <small>
                        Starts nv-hostengine and dcgm-exporter in NVIDIA GPU guests.
                      </small>
                    </div>
                    <label className="selinux-toggle">
                      <span className="toggle-copy">
                        <strong>
                          {runtime.nvidiaDcgmEnabled ? 'Enabled' : 'Disabled'}
                        </strong>
                        <small>Applied to selected NVIDIA GPU RuntimeClasses. CPU-only runtimes do not support DCGM.</small>
                      </span>
                      <input
                        type="checkbox"
                        checked={runtime.nvidiaDcgmEnabled}
                        onChange={(event) =>
                          setRuntime((current) => ({
                            ...current,
                            nvidiaDcgmEnabled: event.target.checked,
                          }))
                        }
                      />
                      <span className="toggle-track" aria-hidden="true">
                        <span />
                      </span>
                    </label>
                    </section>
                  )}
                  <section className="advanced-group component-toggle-group">
                    <div>
                      <span>Kata runtime installer</span>
                      <strong>SELinux policy</strong>
                      <small>
                        Loads Kata&apos;s installer policy on SELinux-enforcing nodes.
                      </small>
                    </div>
                    <label className="selinux-toggle">
                      <span className="toggle-copy">
                        <strong>
                          {cluster.selinuxEnabled ? 'Enabled' : 'Disabled'}
                        </strong>
                        <small>Recommended on SELinux-enforcing worker nodes.</small>
                      </span>
                      <input
                        type="checkbox"
                        checked={cluster.selinuxEnabled}
                        onChange={(event) =>
                          setCluster((current) => ({
                            ...current,
                            selinuxEnabled: event.target.checked,
                          }))
                        }
                      />
                      <span className="toggle-track" aria-hidden="true">
                        <span />
                      </span>
                    </label>
                  </section>
                  {requiresErofs && (
                    <section className="advanced-group erofs-installer">
                      <header>
                        <span>Kata runtime · EROFS snapshotter</span>
                        <strong>EROFS configuration</strong>
                        <small>
                          Configure writable-layer storage and integrity checks
                          for every selected RuntimeClass that uses EROFS.
                        </small>
                      </header>
                      <div
                        className={`advanced-field-grid erofs-mode-field ${
                          advanced.erofsSnapshotterMode === 'disk'
                            ? 'with-size'
                            : ''
                        }`}
                      >
                        <label>
                          <span>Writable-layer backing</span>
                          <select
                            value={advanced.erofsSnapshotterMode}
                            onChange={(event) =>
                              setAdvanced((current) => ({
                                ...current,
                                erofsSnapshotterMode: event.target.value as
                                  AdvancedConfiguration['erofsSnapshotterMode'],
                              }))
                            }
                          >
                            <option value="memory">Memory</option>
                            <option value="disk">Disk</option>
                          </select>
                          <small>
                            {advanced.erofsSnapshotterMode === 'memory'
                              ? 'Keeps writable layers in memory.'
                              : 'Uses disk-backed writable layers.'}
                          </small>
                        </label>
                        {advanced.erofsSnapshotterMode === 'disk' && (
                          <label>
                            <span>Writable-layer size</span>
                            <input
                              type="text"
                              required
                              value={advanced.erofsDiskSize}
                              placeholder="256M"
                              onChange={(event) =>
                                setAdvanced((current) => ({
                                  ...current,
                                  erofsDiskSize: event.target.value,
                                }))
                              }
                            />
                          </label>
                        )}
                      </div>
                      <div className="erofs-integrity-options">
                        <label className="selinux-toggle">
                          <span className="toggle-copy">
                            <strong>dm-verity</strong>
                            <small>Verify EROFS lower-layer block integrity.</small>
                          </span>
                          <input
                            type="checkbox"
                            checked={advanced.erofsDmverity}
                            onChange={(event) =>
                              setAdvanced((current) => ({
                                ...current,
                                erofsDmverity: event.target.checked,
                              }))
                            }
                          />
                          <span className="toggle-track" aria-hidden="true">
                            <span />
                          </span>
                        </label>
                        <label className="selinux-toggle">
                          <span className="toggle-copy">
                            <strong>fs-verity</strong>
                            <small>Enable host snapshotter filesystem verification.</small>
                          </span>
                          <input
                            type="checkbox"
                            checked={advanced.erofsEnableFsverity}
                            onChange={(event) =>
                              setAdvanced((current) => ({
                                ...current,
                                erofsEnableFsverity: event.target.checked,
                              }))
                            }
                          />
                          <span className="toggle-track" aria-hidden="true">
                            <span />
                          </span>
                        </label>
                      </div>
                      <div className="erofs-utilities">
                        <header>
                          <strong>Provide EROFS utilities</strong>
                          <small>
                            Enable when nodes do not provide erofs-utils 1.8.2
                            or newer. Kata-deploy installs mkfs.erofs before its
                            host checks run.
                          </small>
                        </header>
                        <label className="selinux-toggle">
                          <span className="toggle-copy">
                            <strong>
                              {installErofsUtils
                                ? 'Managed'
                                : 'Host provided'}
                            </strong>
                            <small>Uses the enforced job installation mode.</small>
                          </span>
                          <input
                            type="checkbox"
                            checked={installErofsUtils}
                            onChange={(event) =>
                              setAdvanced((current) => ({
                                ...current,
                                installErofsUtils: event.target.checked,
                              }))
                            }
                          />
                          <span className="toggle-track" aria-hidden="true">
                            <span />
                          </span>
                        </label>
                        {installErofsUtils && (
                          <label className="erofs-image-field" hidden={!feature('imageOverrides')}>
                            <span>Utility image override</span>
                            <input
                              type="text"
                              value={advanced.erofsUtilsImage}
                              placeholder={erofsUtilsImage}
                              onChange={(event) =>
                                setAdvanced((current) => ({
                                  ...current,
                                  erofsUtilsImage: event.target.value,
                                }))
                              }
                            />
                            <small>Leave empty to use the pinned image.</small>
                          </label>
                        )}
                      </div>
                    </section>
                  )}
                  {cluster.distributionId === 'kubeadm' && (
                    <section className="advanced-group">
                      <header>
                        <span>Kata runtime</span>
                        <strong>Custom containerd configuration</strong>
                        <small>Optional overrides for non-standard kubeadm nodes.</small>
                      </header>
                      <div className="advanced-field-grid three-columns">
                        <label>
                          <span>Configuration directory</span>
                          <input
                            type="text"
                            value={advanced.containerdConfigDir}
                            placeholder="/etc/containerd"
                            onChange={(event) =>
                              setAdvanced((current) => ({
                                ...current,
                                containerdConfigDir: event.target.value,
                              }))
                            }
                          />
                        </label>
                        <label>
                          <span>Runtime socket</span>
                          <input
                            type="text"
                            value={advanced.containerdRuntimeSocket}
                            placeholder="unix:///run/containerd/containerd.sock"
                            onChange={(event) =>
                              setAdvanced((current) => ({
                                ...current,
                                containerdRuntimeSocket: event.target.value,
                              }))
                            }
                          />
                        </label>
                        <label>
                          <span>Configuration filename</span>
                          <input
                            type="text"
                            value={advanced.containerdConfigFileName}
                            placeholder="config.toml"
                            onChange={(event) =>
                              setAdvanced((current) => ({
                                ...current,
                                containerdConfigFileName: event.target.value,
                              }))
                            }
                          />
                        </label>
                      </div>
                      <label className="containerd-drop-in">
                        <span>Containerd configuration drop-in</span>
                        <small className="drop-in-warning" role="note">
                          <AlertTriangle size={12} />
                          KRAB does not validate this drop-in.
                        </small>
                        <textarea
                          aria-label="Containerd configuration drop-in"
                          value={advanced.containerdUserDropIn}
                          placeholder={'[plugins."io.containerd.grpc.v1.cri"]\n  disable_tcp_service = true'}
                          spellCheck={false}
                          onChange={(event) =>
                            setAdvanced((current) => ({
                              ...current,
                              containerdUserDropIn: event.target.value,
                            }))
                          }
                        />
                      </label>
                    </section>
                  )}

                  <section className="advanced-group">
                    <header>
                      <span>Kata runtime installer</span>
                      <strong>Node targeting</strong>
                      <small>
                        Restrict installation to matching nodes and admit tainted nodes.
                      </small>
                    </header>
                    <div className="advanced-list-heading">
                      <span>Node selectors</span>
                      <button
                        type="button"
                        onClick={() =>
                          setAdvanced((current) => ({
                            ...current,
                            nodeSelector: [
                              ...current.nodeSelector,
                              { key: '', value: '' },
                            ],
                          }))
                        }
                      >
                        <Plus size={13} /> Add selector
                      </button>
                    </div>
                    {advanced.nodeSelector.length === 0 ? (
                      <p className="advanced-empty">All otherwise eligible nodes.</p>
                    ) : (
                      <div className="advanced-rows selector-rows">
                        {advanced.nodeSelector.map((entry, index) => (
                          <div className="advanced-row" key={`selector-${index}`}>
                            <input
                              aria-label={`Node selector ${index + 1} key`}
                              value={entry.key}
                              placeholder="node-role.kubernetes.io/worker"
                              onChange={(event) =>
                                updateNodeSelector(index, 'key', event.target.value)
                              }
                            />
                            <input
                              aria-label={`Node selector ${index + 1} value`}
                              value={entry.value}
                              placeholder="true"
                              onChange={(event) =>
                                updateNodeSelector(index, 'value', event.target.value)
                              }
                            />
                            <button
                              type="button"
                              aria-label={`Remove node selector ${index + 1}`}
                              onClick={() =>
                                setAdvanced((current) => ({
                                  ...current,
                                  nodeSelector: current.nodeSelector.filter(
                                    (_, entryIndex) => entryIndex !== index,
                                  ),
                                }))
                              }
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="advanced-list-heading toleration-heading">
                      <span>Required node affinity</span>
                      <button
                        type="button"
                        onClick={() =>
                          setAdvanced((current) => ({
                            ...current,
                            nodeAffinity: [
                              ...current.nodeAffinity,
                              { key: '', operator: 'In', values: [] },
                            ],
                          }))
                        }
                      >
                        <Plus size={13} /> Add expression
                      </button>
                    </div>
                    {advanced.nodeAffinity.length === 0 ? (
                      <p className="advanced-empty">No additional affinity rules.</p>
                    ) : (
                      <div className="advanced-rows affinity-rows">
                        {advanced.nodeAffinity.map((entry, index) => (
                          <div className="advanced-row" key={`affinity-${index}`}>
                            <input
                              aria-label={`Node affinity ${index + 1} key`}
                              value={entry.key}
                              placeholder="feature.node.kubernetes.io/example"
                              onChange={(event) =>
                                updateNodeAffinity(index, { key: event.target.value })
                              }
                            />
                            <select
                              aria-label={`Node affinity ${index + 1} operator`}
                              value={entry.operator}
                              onChange={(event) =>
                                updateNodeAffinity(index, {
                                  operator: event.target.value as AdvancedConfiguration['nodeAffinity'][number]['operator'],
                                })
                              }
                            >
                              <option value="In">In</option>
                              <option value="NotIn">NotIn</option>
                              <option value="Exists">Exists</option>
                              <option value="DoesNotExist">DoesNotExist</option>
                            </select>
                            <input
                              aria-label={`Node affinity ${index + 1} values`}
                              value={entry.values.join(', ')}
                              placeholder="value-a, value-b"
                              disabled={
                                entry.operator === 'Exists' ||
                                entry.operator === 'DoesNotExist'
                              }
                              onChange={(event) =>
                                updateNodeAffinity(index, {
                                  values: event.target.value.split(','),
                                })
                              }
                            />
                            <button
                              type="button"
                              aria-label={`Remove node affinity ${index + 1}`}
                              onClick={() =>
                                setAdvanced((current) => ({
                                  ...current,
                                  nodeAffinity: current.nodeAffinity.filter(
                                    (_, entryIndex) => entryIndex !== index,
                                  ),
                                }))
                              }
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="advanced-list-heading toleration-heading">
                      <span>Tolerations</span>
                      <button
                        type="button"
                        onClick={() =>
                          setAdvanced((current) => ({
                            ...current,
                            tolerations: [
                              ...current.tolerations,
                              { key: '', operator: 'Exists', value: '', effect: '' },
                            ],
                          }))
                        }
                      >
                        <Plus size={13} /> Add toleration
                      </button>
                    </div>
                    {advanced.tolerations.length === 0 ? (
                      <p className="advanced-empty">No additional tolerations.</p>
                    ) : (
                      <div className="advanced-rows toleration-rows">
                        {advanced.tolerations.map((entry, index) => (
                          <div className="advanced-row" key={`toleration-${index}`}>
                            <input
                              aria-label={`Toleration ${index + 1} key`}
                              value={entry.key}
                              placeholder="Taint key"
                              onChange={(event) =>
                                updateToleration(index, 'key', event.target.value)
                              }
                            />
                            <select
                              aria-label={`Toleration ${index + 1} operator`}
                              value={entry.operator}
                              onChange={(event) =>
                                updateToleration(index, 'operator', event.target.value)
                              }
                            >
                              <option value="Exists">Exists</option>
                              <option value="Equal">Equal</option>
                            </select>
                            <input
                              aria-label={`Toleration ${index + 1} value`}
                              value={entry.value}
                              placeholder="Value"
                              disabled={entry.operator === 'Exists'}
                              onChange={(event) =>
                                updateToleration(index, 'value', event.target.value)
                              }
                            />
                            <select
                              aria-label={`Toleration ${index + 1} effect`}
                              value={entry.effect}
                              onChange={(event) =>
                                updateToleration(index, 'effect', event.target.value)
                              }
                            >
                              <option value="">Any effect</option>
                              <option value="NoSchedule">NoSchedule</option>
                              <option value="PreferNoSchedule">PreferNoSchedule</option>
                              <option value="NoExecute">NoExecute</option>
                            </select>
                            <button
                              type="button"
                              aria-label={`Remove toleration ${index + 1}`}
                              onClick={() =>
                                setAdvanced((current) => ({
                                  ...current,
                                  tolerations: current.tolerations.filter(
                                    (_, entryIndex) => entryIndex !== index,
                                  ),
                                }))
                              }
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  <section className="advanced-group continuous-conformance" hidden={!feature('continuousConformance')}>
                    <header>
                      <span>Deployment health</span>
                      <strong>Continuous conformance</strong>
                      <small>Automatically install and supervise the host checker, publish NFD results,
                        and gate new workloads on nodes that satisfy a selected runtime.</small>
                    </header>
                    <label className="selinux-toggle">
                      <span className="toggle-copy"><strong>Enable continuous conformance</strong>
                        <small>Host service setup, result publication, and cleanup are managed by this deployment.</small></span>
                      <input type="checkbox" checked={advanced.continuousConformance}
                        onChange={event => setAdvanced(current => ({ ...current,
                          continuousConformance: event.target.checked,
                          components: event.target.checked ? { ...current.components, nfd: true, kataDeploy: true } : current.components,
                        }))} />
                      <span className="toggle-track" aria-hidden="true"><span /></span>
                    </label>
                  </section>
                  <section className="advanced-group scheduled-reconcile" hidden={!feature('newNodes')}>
                    <header>
                      <span>Kata runtime installer · New nodes</span>
                      <strong>Scheduled reconcile CronJob</strong>
                      <small>
                        Installs Kata on matching nodes that join after the Helm
                        release is applied.
                      </small>
                    </header>
                    <div className="scheduled-reconcile-controls">
                      <label className="selinux-toggle scheduled-reconcile-toggle">
                        <span className="toggle-copy">
                          <strong>Reconcile nodes periodically</strong>
                          <small>
                            {advanced.scheduledReconcileEnabled
                              ? 'Enabled'
                              : 'Disabled by default'}
                          </small>
                        </span>
                        <input
                          type="checkbox"
                          checked={advanced.scheduledReconcileEnabled}
                          onChange={(event) =>
                            setAdvanced((current) => ({
                              ...current,
                              scheduledReconcileEnabled: event.target.checked,
                            }))
                          }
                        />
                        <span className="toggle-track" aria-hidden="true">
                          <span />
                        </span>
                      </label>
                      {advanced.scheduledReconcileEnabled && (
                        <label className="scheduled-reconcile-schedule">
                          <span>Cron schedule</span>
                          <input
                            type="text"
                            value={advanced.scheduledReconcileSchedule}
                            placeholder="*/15 * * * *"
                            onChange={(event) =>
                              setAdvanced((current) => ({
                                ...current,
                                scheduledReconcileSchedule: event.target.value,
                              }))
                            }
                          />
                        </label>
                      )}
                    </div>
                    <p className="scheduled-reconcile-note" role="note">
                      <AlertTriangle size={14} />
                      <span>
                        <strong>This is a workaround.</strong>
                        <span>
                          Prefer Flux, Argo CD, or another cluster lifecycle layer
                          to re-apply the KRAB release when nodes change.
                        </span>
                        <span>
                          KRAB&apos;s installation steps are idempotent, so rerunning
                          them is expected and safe.
                        </span>
                        <span>
                          This CronJob only adds matching nodes that joined later.
                        </span>
                      </span>
                    </p>
                  </section>

                  <section className="advanced-group" hidden={!feature('imageOverrides')}>
                    <header>
                      <span>All deployed components</span>
                      <strong>Image pulls</strong>
                      <small>
                        Configure each dependency&apos;s registry credentials, policy,
                        and optional mirror.
                      </small>
                    </header>
                    <div className="chart-image-list">
                      {imageChartOptions
                        .filter(
                          ({ id }) =>
                            selectedVendor.id === 'nvidia' ||
                            id === 'kataDeploy' ||
                            id === 'nfd',
                        )
                        .map((chart) => {
                        const configuration = advanced.images[chart.id]
                        return (
                          <div className="chart-image-card" key={chart.id}>
                            <strong>{chart.label}</strong>
                            <div className="advanced-field-grid two-columns">
                              <label>
                                <span>Pull policy</span>
                                <select
                                  value={configuration.pullPolicy}
                                  onChange={(event) =>
                                    updateImageConfiguration(chart.id, {
                                      pullPolicy: event.target.value as ChartImageConfiguration['pullPolicy'],
                                    })
                                  }
                                >
                                  <option value="">Chart default</option>
                                  <option value="Always">Always</option>
                                  <option value="IfNotPresent">IfNotPresent</option>
                                  <option value="Never">Never</option>
                                </select>
                              </label>
                              <label>
                                <span>
                                  Image pull secrets
                                  {!chart.pullSecrets && <em>Not implemented yet</em>}
                                </span>
                                <input
                                  type="text"
                                  value={configuration.pullSecrets.join(', ')}
                                  placeholder="registry-secret, mirror-secret"
                                  onChange={(event) =>
                                    updateImageConfiguration(chart.id, {
                                      pullSecrets: event.target.value.split(','),
                                    })
                                  }
                                />
                              </label>
                            </div>
                            <div className="image-override-row primary-image-row">
                              <strong>Primary image</strong>
                              <input
                                aria-label={`${chart.label} image reference`}
                                value={configuration.reference}
                                placeholder="Registry/repository"
                                onChange={(event) =>
                                  updateImageConfiguration(chart.id, {
                                    reference: event.target.value,
                                  })
                                }
                              />
                              <input
                                aria-label={`${chart.label} image tag`}
                                value={configuration.tag}
                                placeholder="Tag"
                                onChange={(event) =>
                                  updateImageConfiguration(chart.id, {
                                    tag: event.target.value,
                                  })
                                }
                              />
                            </div>
                            {chart.id === 'kataDeploy' && (
                              <div className="image-override-row">
                                <strong>Kubectl image</strong>
                                <input
                                  aria-label="Kubectl image reference"
                                  value={advanced.images.kataDeploy.kubectlReference}
                                  placeholder="Registry/repository"
                                  onChange={(event) =>
                                    updateImageConfiguration('kataDeploy', {
                                      kubectlReference: event.target.value,
                                    })
                                  }
                                />
                                <input
                                  aria-label="Kubectl image tag"
                                  value={advanced.images.kataDeploy.kubectlTag}
                                  placeholder="Tag"
                                  onChange={(event) =>
                                    updateImageConfiguration('kataDeploy', {
                                      kubectlTag: event.target.value,
                                    })
                                  }
                                />
                              </div>
                            )}
                            {(chart.id === 'kataDeploy' ||
                              chart.id === 'provisioner') && (
                              <div className="image-override-row">
                                <strong>Job dispatcher</strong>
                                <input
                                  aria-label={`${chart.label} dispatcher image reference`}
                                  value={configuration.dispatcherReference}
                                  placeholder="Registry/repository"
                                  onChange={(event) =>
                                    updateImageConfiguration(chart.id, {
                                      dispatcherReference: event.target.value,
                                    })
                                  }
                                />
                                <input
                                  aria-label={`${chart.label} dispatcher image tag`}
                                  value={configuration.dispatcherTag}
                                  placeholder="Tag"
                                  onChange={(event) =>
                                    updateImageConfiguration(chart.id, {
                                      dispatcherTag: event.target.value,
                                    })
                                  }
                                />
                              </div>
                            )}
                          </div>
                        )
                        })}
                    </div>
                  </section>

                  <section className="advanced-group debug-group">
                    <div>
                      <span>Kata runtime</span>
                      <strong>Runtime debugging</strong>
                      <small>
                        Adds debug RuntimeClasses and enables host-side diagnostics.
                      </small>
                    </div>
                    <label className="selinux-toggle">
                      <span className="toggle-copy">
                        <strong>{advanced.debug ? 'Enabled' : 'Disabled'}</strong>
                        <small>Leave disabled for production workloads.</small>
                      </span>
                      <input
                        type="checkbox"
                        checked={advanced.debug}
                        onChange={(event) =>
                          setAdvanced((current) => ({
                            ...current,
                            debug: event.target.checked,
                          }))
                        }
                      />
                      <span className="toggle-track" aria-hidden="true">
                        <span />
                      </span>
                    </label>
                  </section>
                </div>
              </details>

              <div className="builder-grid">
                <div
                  className={`profile-list ${
                    selectedVendor.id === 'nvidia' ? 'nvidia-profiles' : ''
                  }`}
                >
                  {selectedVendor.id === 'nvidia' && (
                    <header className="nvidia-workload-heading">
                      <span>NVIDIA deployment · GPU workloads</span>
                      <h2>Select NVIDIA GPU platforms</h2>
                      <p>
                        Enable each GPU family KRAB should configure. Disabled
                        platforms are omitted from the generated deployment.
                      </p>
                    </header>
                  )}
                  {selectedVendor.id === 'nvidia' && selectedVendor.runtime.shims.some(
                    ({ userSelectable, selectionGroup }) => userSelectable && selectionGroup === 'cpu',
                  ) && (
                    <section className="local-runtime-selection nvidia-runtime-selection">
                      <header>
                        <div>
                          <span>NVIDIA deployment · CPU workloads</span>
                          <h2>Select NVIDIA CPU RuntimeClasses</h2>
                          <p>
                            Choose the CPU runtimes this cluster should install.
                          </p>
                        </div>
                        {selectedNvidiaCpuRuntimeCount > 0 && (
                          <em>{selectedNvidiaCpuRuntimeCount} selected</em>
                        )}
                      </header>
                      <div className="local-runtime-grid">
                        {selectedVendor.runtime.shims
                          .filter(({ userSelectable, selectionGroup }) =>
                            userSelectable && selectionGroup === 'cpu')
                          .map((shim) => (
                            <label
                              key={shim.id}
                              onClick={(event) => {
                                if ((event.target as HTMLElement).tagName !== 'INPUT') {
                                  event.preventDefault()
                                  toggleRuntimeShim(shim.id)
                                }
                              }}
                            >
                              <input
                                type="checkbox"
                                checked={runtime.selectedShimIds.includes(shim.id)}
                                onChange={() => toggleRuntimeShim(shim.id)}
                              />
                              <span>
                                <strong>{runtimeName(shim.id)}</strong>
                                <small>{runtimeDistributionReason(shim) ?? runtimeUse(shim.id)}</small>
                                <em>
                                  Architectures: {shim.supportedArches.join(' · ')}
                                </em>
                              </span>
                            </label>
                          ))}
                      </div>
                    </section>
                  )}
                  {(runtimeOnlyVendor || selectedVendor.id === 'custom') && (
                    <section
                      className={`local-runtime-selection ${
                        !hasRuntimeSelection ? 'incomplete' : ''
                      }`}
                    >
                      <header>
                        <div>
                          <span>{selectedVendor.displayName} deployment</span>
                          <h2>Select RuntimeClasses</h2>
                          <p>
                            {selectedVendor.runtime.shims.length === 1
                              ? `This path installs the Kata runtime for ${selectedVendor.tagline}.`
                              : 'Choose every Kata runtime that should be installed ' +
                                'on this cluster. QEMU runtime-rs is the broadly ' +
                                'supported default.'}
                          </p>
                        </div>
                        {selectedRuntimeShimCount > 0 && (
                          <em>{selectedRuntimeShimCount} selected</em>
                        )}
                      </header>
                      <div className="local-runtime-grid">
                        {selectedVendor.runtime.shims.filter(({ selectionGroup }) =>
                          selectedVendor.id !== 'custom' || selectionGroup !== 'gpu').map((shim) => (
                          <label
                            key={shim.id}
                            className={runtimeDistributionReason(shim) ? 'runtime-unavailable' : undefined}
                            title={runtimeDistributionReason(shim)}
                            onClick={(event) => {
                              if ((event.target as HTMLElement).tagName !== 'INPUT') {
                                event.preventDefault()
                                toggleRuntimeShim(shim.id)
                              }
                            }}
                          >
                            <input
                              type="checkbox"
                              disabled={(!!runtimeDistributionReason(shim) && !runtime.selectedShimIds.includes(shim.id)) || (selectedVendor.id === 'custom' && !shim.supportedArches.some((architecture) =>
                                  customArchitectures.includes(architecture)))}
                              checked={runtime.selectedShimIds.includes(shim.id)}
                              onChange={() => toggleRuntimeShim(shim.id)}
                            />
                            <span>
                              <strong>{runtimeName(shim.id)}</strong>
                              <small>{runtimeDistributionReason(shim) ?? runtimeUse(shim.id)}</small>
                              <em>
                                {shim.supportedArches.length === 1
                                  ? `Architecture: ${shim.supportedArches[0]}`
                                  : `Architectures: ${shim.supportedArches.join(' · ')}`}
                              </em>
                            </span>
                          </label>
                        ))}
                      </div>
                    </section>
                  )}
                  {selectedVendor.hardwareFamilies.map((family) => (
                    <details
                      className={`profile-card ${
                        family.availability === 'pending' || familyArchitectureReason(family) ? 'pending' : ''
                      }`}
                      key={family.id}
                    >
                      <summary
                        onClick={(event) => {
                          if (family.availability === 'available' && !familyArchitectureReason(family)) {
                            event.preventDefault()
                            const enabled = isFamilyEnabled(
                              selections[family.id],
                            )
                            toggleFamily(family.id, !enabled)
                            const details = event.currentTarget.parentElement as
                              | HTMLDetailsElement
                              | null
                            if (details) details.open = !enabled
                          }
                        }}
                      >
                        <div className="profile-family-heading">
                          <label
                            className="profile-family-checkbox"
                            onClick={(event) => event.stopPropagation()}
                          >
                            <input
                              type="checkbox"
                              aria-label={`Enable ${family.displayName}`}
                              disabled={family.availability !== 'available' || Boolean(familyArchitectureReason(family) && !isFamilyEnabled(selections[family.id]))}
                              checked={isFamilyEnabled(
                                selections[family.id],
                              )}
                              onChange={(event) => {
                                const enabled = event.target.checked
                                toggleFamily(family.id, enabled)
                                const details = event.currentTarget.closest(
                                  'details',
                                ) as HTMLDetailsElement | null
                                if (details) details.open = enabled
                              }}
                            />
                          </label>
                          <div>
                            <h2>{family.displayName}</h2>
                            <strong>
                              {family.models.length > 0
                                ? family.models.join(' / ')
                                : family.upstreamName}
                            </strong>
                          </div>
                        </div>
                        <div className="profile-summary-status">
                          {(family.availabilityReason || familyArchitectureReason(family) ||
                            isFamilyEnabled(selections[family.id])) && (
                            <span
                              className={
                                family.availability === 'pending' || familyArchitectureReason(family)
                                  ? 'pending'
                                  : !selections[family.id]?.modeId ||
                                      needsCpuSelection(selections[family.id])
                                  ? 'incomplete'
                                  : ''
                              }
                            >
                              {family.availabilityReason ?? familyArchitectureReason(family) ??
                                profileSummary(
                                  selectedVendor,
                                  selections[family.id],
                                )}
                            </span>
                          )}
                          {family.availability === 'pending' && (
                            <ChevronDown size={16} />
                          )}
                        </div>
                      </summary>
                      {(family.availability === 'pending' || familyArchitectureReason(family) ||
                        isFamilyEnabled(selections[family.id])) && (
                        <div className="profile-options">
                        {family.availability === 'pending' || familyArchitectureReason(family) ? (
                          <div className="profile-unavailable">
                            <AlertTriangle size={17} />
                            <div>
                              <strong>{family.availabilityReason ?? familyArchitectureReason(family)}</strong>
                              <span>
                                Architecture: {family.supportedArches.join(' · ')}
                              </span>
                              <p>
                                {family.availability === 'pending'
                                  ? 'KRAB does not generate deployment artifacts for this hardware family yet.'
                                  : selectedVendor.id === 'custom'
                                    ? 'This GPU family needs a compatible selected architecture and RuntimeClass.'
                                    : 'This hardware family requires a compatible target architecture.'}
                              </p>
                            </div>
                          </div>
                        ) : (
                          <>
                            {family.modes.map((mode) => (
                              <label className="mode-option" key={mode.id}>
                                <input
                                  type="radio"
                                  name={`${family.id}-mode`}
                                  checked={selections[family.id]?.modeId === mode.id}
                                  onChange={() => selectMode(family.id, mode.id)}
                                />
                                <span>
                                  <strong>
                                    {mode.displayName}
                                    {mode.badge && <em>{mode.badge}</em>}
                                  </strong>
                                </span>
                              </label>
                            ))}

                            {selections[family.id]?.modeId &&
                              selections[family.id].modeId !== 'off' && (
                                <fieldset
                                  className={`cpu-tee-selection ${
                                    needsCpuSelection(selections[family.id])
                                      ? 'needs-selection'
                                      : ''
                                  }`}
                                >
                                  <legend>Base CPUs / confidential-computing TEEs</legend>
                                  <p>
                                    Select every host CPU type used with this GPU family.
                                  </p>
                                  {needsCpuSelection(selections[family.id]) && (
                                    <strong className="selection-required">
                                      Select at least one CPU / TEE to generate values.yaml.
                                    </strong>
                                  )}
                                  <div>
                                    {selectedVendor.runtime.cpuTees
                                      .filter((tee) =>
                                        family.modes
                                          .find(
                                            ({ id }) =>
                                              id === selections[family.id]?.modeId,
                                          )
                                          ?.supportedCpuTeeIds.includes(tee.id),
                                      )
                                      .map((tee) => (
                                      <label
                                        key={tee.id}
                                        onClick={(event) => {
                                          if (
                                            (event.target as HTMLElement).tagName !==
                                            'INPUT'
                                          ) {
                                            event.preventDefault()
                                            toggleCpuTee(family.id, tee.id)
                                          }
                                        }}
                                      >
                                        <input
                                          type="checkbox"
                                          checked={
                                            selections[family.id]?.cpuTeeIds.includes(
                                              tee.id,
                                            ) ?? false
                                          }
                                          onChange={() =>
                                            toggleCpuTee(family.id, tee.id)
                                          }
                                        />
                                        <span>
                                          <strong>{tee.displayName}</strong>
                                        </span>
                                      </label>
                                      ))}
                                  </div>
                                </fieldset>
                              )}
                          </>
                        )}
                        </div>
                      )}
                    </details>
                  ))}
                </div>

                <section className="summary-section">
                  <h2 className="builder-section-title">Summary</h2>
                  <div className="summary-workspace">
                <section className="runtime-install-summary">
                  <header>
                    <div>
                      <span>Installation summary</span>
                      <h2>RuntimeClasses installed on the cluster</h2>
                      <p>
                        These are the Kubernetes RuntimeClass names workloads
                        will reference through <code>runtimeClassName</code>.
                      </p>
                    </div>
                    <strong>
                      {installedRuntimeClassCount}{' '}
                      {installedRuntimeClassCount === 1
                        ? 'RuntimeClass'
                        : 'RuntimeClasses'}
                    </strong>
                  </header>
                  {installedRuntimeClassCount > 0 ? (
                    <div className="runtime-summary-grid">
                      {installedRuntimeClasses.map((shim) => (
                        <article key={shim.id}>
                          <div className="runtime-summary-title">
                            <span>{runtimeName(shim.id)}</span>
                            <code>{shim.runtimeClass}</code>
                          </div>
                          <p>{shim.purpose}</p>
                          {shim.contexts.length > 0 && (
                            <ul>
                              {shim.contexts.map((context) => (
                                <li key={context}>{context}</li>
                              ))}
                            </ul>
                          )}
                          <small>
                            {shim.supportedArches.length === 1
                              ? `Architecture: ${shim.supportedArches[0]}`
                              : `Architectures: ${shim.supportedArches.join(' · ')}`}
                          </small>
                        </article>
                      ))}
                      {advanced.customRuntimes.map((customRuntime, index) => (
                        <article key={`custom-runtime-${index}`}>
                          <div className="runtime-summary-title">
                            <span>Custom · {runtimeName(customRuntime.baseConfig)}</span>
                            <code>{customRuntimeClassName(customRuntime)}</code>
                          </div>
                          <p>
                            Custom runtime based on{' '}
                            <code>{customRuntime.baseConfig}</code>.
                          </p>
                          <small>
                            Snapshotter:{' '}
                            {customRuntimeSnapshotter(
                              selectedVendor,
                              customRuntime,
                            ) || 'default'}
                          </small>
                        </article>
                      ))}
                    </div>
                  ) : (
                    <p className="runtime-summary-empty">
                      Select a runtime or NVIDIA hardware profile to see what
                      workloads will be able to request.
                    </p>
                  )}
                </section>

                {(hasFabricSelection || fabricService.enabled) && (
                  <section className="runtime-install-summary">
                    <header>
                      <div>
                        <h2>NVLink fabric</h2>
                        <p>
                          {fabricService.enabled ? (
                            <>
                              Request one unit of an advertised partition under
                              {' '}<code>resources.limits</code>. For one GPU, request
                              {' '}<code>{selectedVendor.workload.resourceName}: 1</code>.
                            </>
                          ) : (
                            <>
                              GPUs are requested individually through
                              {' '}<code>{selectedVendor.workload.resourceName}</code>.
                            </>
                          )}
                        </p>
                      </div>
                    </header>
                    {hasFabricSelection && fabricService.enabled && (
                      <div className="runtime-summary-grid">
                        {selectedVendor.workload.nvLinkPartitionResources.map(({ gpuCount, resourceName }) => (
                          <article key={resourceName}>
                            <div className="runtime-summary-title">
                              <span>{gpuCount} GPUs</span>
                              <code>{resourceName}: 1</code>
                            </div>
                          </article>
                        ))}
                      </div>
                    )}
                    {canEditFabricService && (
                      <div className="advanced-group fabric-service-settings">
                        <label className="selinux-toggle">
                          <span className="toggle-copy">
                            <strong>Deploy a Fabric Manager Service VM</strong>
                            <small>Bind the NVSwitch fabric for shared NVLink partitions.</small>
                          </span>
                          <input
                            type="checkbox"
                            checked={fabricService.enabled}
                            onChange={(event) => updateFabricService({ enabled: event.target.checked })}
                          />
                          <span className="toggle-track" aria-hidden="true"><span /></span>
                        </label>
                        {fabricService.enabled && (
                          <div className="advanced-field-grid two-columns">
                            <label className="fabric-layout-field">
                              <span>NVLink layout per eight-GPU node</span>
                              <select
                                value={fabricService.partitionLayout || fabricDefaults.partitionLayout}
                                onChange={(event) =>
                                  updateFabricService({ partitionLayout: event.target.value })}
                              >
                                <option value="8">One 8-GPU partition</option>
                                <option value="4,4">Two 4-GPU partitions</option>
                                <option value="4,2,2">One 4-GPU and two 2-GPU partitions</option>
                                <option value="2,2,2,2">Four 2-GPU partitions</option>
                                <option value="1,1,1,1,1,1,1,1">
                                  Eight 1-GPU partitions
                                </option>
                              </select>
                            </label>
                            <label>
                              <span>fmclient image override</span>
                              <input
                                value={fabricService.image}
                                placeholder={fabricDefaults.image}
                                onChange={(event) => updateFabricService({ image: event.target.value })}
                              />
                            </label>
                            <label>
                              <span>Existing RuntimeClass override</span>
                              <input
                                value={fabricService.runtimeClassName}
                                placeholder={`${effectiveDeploymentName}-fabric`}
                                onChange={(event) =>
                                  updateFabricService({ runtimeClassName: event.target.value })}
                              />
                            </label>
                          </div>
                        )}
                      </div>
                    )}
                  </section>
                )}

                  <details className="architecture-details" hidden={!feature('components')} open>
                    <summary>
                      <span>
                        <strong>How KRAB assembles this architecture</strong>
                        <small>Choose which components KRAB will deploy</small>
                      </span>
                      <ChevronDown size={17} />
                    </summary>
                    <div className="architecture-chain">
                      <div className="architecture-node krab-chart">
                        <small>KRAB chart</small>
                        <strong>{effectiveDeploymentName}</strong>
                        <span>Reference architecture entry point</span>
                      </div>
                      <ArrowRight size={18} />
                      <div className="architecture-dependencies">
                        {([
                          ['nfd', 'Hardware discovery', 'Detects hardware and publishes node capability labels'],
                          ['kataDeploy', 'Kata runtime', 'Installs Kata runtimes and RuntimeClasses'],
                          ['devicePlugin', 'NVIDIA device plugin', 'Advertises VFIO devices to kubelet'],
                          ['provisioner', 'NVIDIA device provisioner', 'Provisions the selected hardware profiles'],
                          ['qgs', 'Intel TDX quote generation', 'Generates attestation quotes for Intel TDX workloads'],
                        ] as const).map(([id, label, description]) => {
                          const chart = catalog.plannedArchitecture.charts[id]
                          return (
                            <label key={id} className={`architecture-node architecture-component ${components[id] ? 'is-enabled' : 'is-disabled'}`}>
                              <div className="architecture-component-copy">
                                <small>{label}</small>
                                <strong>{chart.chartName} {chart.version}</strong>
                                <span>{description}</span>
                              </div>
                              <div className="architecture-component-control">
                                <span>{components[id] ? 'Deploy' : 'Skip'}</span>
                                <input type="checkbox" role="switch"
                                  aria-label={`Deploy ${chart.chartName}`}
                                  disabled={advanced.continuousConformance && (id === 'nfd' || id === 'kataDeploy')}
                                  checked={components[id]}
                                  onChange={(event) => {
                                    const enabled = event.target.checked
                                    setAdvanced((current) => ({ ...current,
                                      components: { ...current.components, [id]: enabled },
                                    }))
                                  }} />
                                <span className="toggle-track" aria-hidden="true"><span /></span>
                              </div>
                            </label>
                          )
                        })}
                        <div className="architecture-component-defaults">
                          <span>Defaults follow your architecture selection.</span>
                          <button type="button"
                            disabled={Object.values(advanced.components).every((value) => value === null)}
                            onClick={() => setAdvanced((current) => ({ ...current,
                              components: createAdvancedConfiguration().components,
                            }))}>
                            Reset to defaults
                          </button>
                        </div>
                      </div>
                    </div>
                  </details>

                  </div>
                </section>

                {confidentialComputingEnabled && (
                  <aside className="attestation-guidance" role="note">
                    <img
                      src={brandLogos['./assets/brands/confidential-containers.svg']}
                      alt="Confidential Containers"
                    />
                    <div className="attestation-guidance-copy">
                      <span>Confidential Computing · attestation required</span>
                      <h2>Secure confidential workloads with attestation</h2>
                      <p>
                        Attestation is required to establish trust before deploying
                        sensitive workloads or releasing secrets, and the preferred
                        open source solution for attestation and secret delivery is Trustee.
                      </p>
                      <div className="attestation-references">
                        <a
                          href={catalog.plannedArchitecture.attestation.trustee.documentationUrl}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <strong>Trustee documentation</strong>
                          <span>Architecture, components, and deployment guidance</span>
                          <ExternalLink size={13} />
                        </a>
                        <a
                          href={catalog.plannedArchitecture.attestation.trustee.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <strong>
                            Pinned by Kata Containers{' '}
                            {catalog.plannedArchitecture.charts.kataDeploy.version}
                          </strong>
                          <code>{catalog.plannedArchitecture.attestation.trustee.ref}</code>
                          <ExternalLink size={13} />
                        </a>
                      </div>
                    </div>
                  </aside>
                )}

                <section className="deploy-section">
                  <h2 className="builder-section-title">Deploy</h2>
                  <section className="install-command-callout">
                    <div className="artifact-heading">
                      <div>
                        <span className="section-kicker">Install with KRAB</span>
                        <h2>One command for every architecture</h2>
                        <p>
                          The command stays constant. Only the generated values.yaml
                          changes.
                        </p>
                      </div>
                      <button
                        className="copy-artifact-button"
                        onClick={() => copyCode('install')}
                      >
                        {copied === 'install' ? <Check size={15} /> : <Copy size={15} />}
                        {copied === 'install' ? 'Copied' : 'Copy command'}
                      </button>
                    </div>
                    <div className="install-command">
                      <code>{artifacts.install}</code>
                    </div>

                  <aside className="code-column">
                  <div className="code-heading">
                    <div>
                      <span><FileCode2 size={15} /> Generated {valuesFileName}</span>
                      <small>
                        {valuesReady
                          ? `${selectedDistribution?.displayName} · Installer SELinux ${
                              cluster.selinuxEnabled ? 'enabled' : 'disabled'
                            }`
                          : 'Complete the required configuration first'}
                      </small>
                    </div>
                    <div className="artifact-actions">
                      {valuesReady && (
                        <button
                          className="download-artifact-button"
                          onClick={() => downloadValues()}
                        >
                          <Download size={15} />
                          Download as a file
                        </button>
                      )}
                      {valuesReady && (
                        <button className="download-artifact-button" onClick={() => downloadValues(true)}>
                          <Download size={15} /> Continue in TUI / CLI
                        </button>
                      )}
                      <button
                        className="copy-artifact-button"
                        disabled={!valuesReady}
                        onClick={() => copyCode('values')}
                      >
                        {copied === 'values' ? <Check size={15} /> : <Clipboard size={15} />}
                        {copied === 'values' ? 'Copied' : 'Copy values'}
                      </button>
                    </div>
                  </div>
                  {valuesReady ? (
                    <div className="code-preview">
                      <pre><code>{artifacts.values}</code></pre>
                    </div>
                  ) : (
                    <div className="values-blocked">
                      <span>Configuration incomplete</span>
                      <strong>Complete the required selections:</strong>
                      <ul>
                        {!cluster.distributionId && (
                          <li>Kubernetes distribution</li>
                        )}
                        {selectedVendor.id === 'custom' && customArchitectures.length === 0 && (
                          <li>At least one target architecture</li>
                        )}
                        {uncoveredArchitectures.map((architecture) => (
                          <li key={architecture}>A RuntimeClass for {architecture.toUpperCase()}</li>
                        ))}
                        {(runtimeOnlyVendor || selectedVendor.id === 'custom') &&
                          !hasRuntimeSelection && (
                            <li>At least one Kata RuntimeClass</li>
                          )}
                        {!runtimeOnlyVendor && selectedVendor.id !== 'custom' &&
                          !hasHardwareSelection &&
                          !hasStandaloneRuntimeSelection && (
                          <li>At least one CPU runtime or GPU platform</li>
                        )}
                        {customRuntimeErrors.map((error, index) => (
                          <li key={`custom-runtime-error-${index}`}>
                            Custom runtime {error.index + 1}: {error.message}
                          </li>
                        ))}
                        {erofsDiskSizeMissing && (
                          <li>EROFS disk-backed writable-layer size</li>
                        )}
                        {incompleteFamilies.map((family) => (
                          <li key={family.id}>
                            {selections[family.id]?.modeId
                              ? `CPU / TEE for ${family.displayName}`
                              : `Deployment mode for ${family.displayName}`}
                          </li>
                        ))}
                      </ul>
                      <p>
                        {artifacts.validationError ?? 'Complete the cluster platform, workload path, and confidential GPU profile selections to generate values.yaml.'}
                      </p>
                    </div>
                  )}
                  </aside>
                  </section>
                </section>
              </div>
            </div>
          )}
        </section>
        </>}
      </main>
      <footer className="product-attribution"><a href="https://github.com/kata-containers/krab" target="_blank" rel="noreferrer">Powered by KRAB</a><span>{packageData.version}</span></footer>
    </div>
    </>
  )
}

export default App
