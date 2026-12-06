// pen-icons/node: the Node-only APIs (packs, config loading, generate).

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
    configHash,
    type LoadedConfig,
    type LoadOptions,
    loadConfig,
} from "./config/load.js";
export {
    type Failure,
    generate,
    type GenerateOptions,
    type GenerateReport,
} from "./generate/run.js";
export {
    applyOutputs,
    type ApplyResult,
    OutputError,
    type OutputErrorReason,
} from "./generate/write.js";
export { PACKAGE_VERSION } from "./version.js";
