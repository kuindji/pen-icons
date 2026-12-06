// pen-icons/node: the Node-only APIs (packs, config loading).

export {
    openPack,
    type OpenPackOptions,
    type Pack,
    PackError,
    type PackErrorCode,
    type PackLicense,
} from "./packs/index.js";
export { CONFIG_FILES, configHash, type LoadedConfig, loadConfig } from "./config/load.js";
