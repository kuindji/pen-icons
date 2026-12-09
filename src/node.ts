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
    failureLine,
    type ConfiguredIcons,
    type Failure,
    generate,
    type GenerateOptions,
    type GenerateReport,
    type IconChecks,
    openConfiguredPacks,
} from "./generate/run.js";
export { type NoticeOptions, writeNotice } from "./generate/notice.js";
export {
    declarationTargets,
    type TypesOptions,
    type TypesReport,
    writeTypes,
} from "./generate/types-file.js";
export {
    applyOutputs,
    applyOwnedFile,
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
export {
    cacheFileName,
    type CacheExt,
    defaultCacheDir,
    writeCacheFile,
    writeCacheFileSync,
} from "./plugin/cache.js";
export {
    createIconServer,
    IconLoadError,
    type IconServer,
    type IconServerOptions,
    type Served,
    type WatchInputs,
} from "./plugin/server.js";
export { PACKAGE_VERSION } from "./version.js";
export { ApiError, type ApiResponse, handleApi, type TuneContext } from "./tune/api.js";
export { checkRequest, newToken, type RequestFacts } from "./tune/guard.js";
export { type ProjectHooks, projectContext } from "./tune/project.js";
export {
    MAX_BODY,
    startTuneServer,
    type TuneServer,
    type TuneServerOptions,
} from "./tune/server.js";
