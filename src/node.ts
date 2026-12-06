// pen-icons/node: the Node-only APIs (packs, config loading, generate, preview).

export {
    openPack,
    type OpenPackOptions,
    type Pack,
    PackError,
    type PackErrorCode,
    type PackLicense,
} from "./packs/index.js";
export {
    CONFIG_FILES,
    CONFIG_TIMEOUT_MS,
    type ConfigDiscovery,
    configHash,
    DEFAULT_TYPES_INSIDE_OUT_NOTE,
    declarationPath,
    findConfigFile,
    inConfigFile,
    type LoadedConfig,
    type LoadOptions,
    loadConfig,
    loadPluginConfig,
    type PluginConfig,
} from "./config/load.js";
export {
    type CheckOptions,
    checkConfiguredIcons,
    type ConfiguredIcons,
    type Failure,
    generate,
    type GenerateOptions,
    type GenerateReport,
    type IconChecks,
    openConfiguredPacks,
} from "./generate/run.js";
export {
    applyOutputs,
    type ApplyResult,
    OutputError,
    type OutputErrorReason,
} from "./generate/write.js";
export {
    preview,
    PREVIEW_FILE,
    previewItems,
    previewItemsOf,
    type PreviewOptions,
    type PreviewReport,
} from "./preview/run.js";
export { PACKAGE_VERSION } from "./version.js";
