// pen-icons: the browser-safe core. Node-only APIs are in `pen-icons/node`.

export {
    ANIMATE_DEFAULTS,
    ANIMATE_RANGES,
    type AnimateSettings,
    type AnimationKind,
    normalizeAnimate,
    validateAnimate,
} from "./animate/settings.js";
export { animationCss, animationKey, BASE_CYCLE_MS } from "./animate/css.js";
export { BOIL_MAX_PX } from "./animate/draw.js";
export { animationWarnings } from "./animate/warnings.js";
export { ConfigError } from "./config/errors.js";
export { configHashInput, sha256Hex } from "./config/hash.js";
export {
    canonicalJson,
    DEFAULT_ID_PREFIX,
    DEFAULT_SEED,
    DEFAULT_STYLE,
    DEFAULT_TYPES,
    type DeepPartial,
    defineConfig,
    type GenerateConfig,
    type IconLists,
    type IconOverride,
    type ConfigCommon,
    type PenIconsConfig,
    type ResolvedConfig,
    requireForGenerate,
    requireIcons,
    resolveConfig,
    resolveIcons,
    resolveSeed,
    resolveSizes,
    resolveStyle,
    type StyleChoice,
    TARGETS,
    type Target,
} from "./config/schema.js";
export { type ConfigFormat, configFormatOf, configSource, withTuned } from "./config/source.js";
export {
    decodeTuneFragment,
    encodeTuneUrl,
    TUNE_URL,
    TUNE_VERSION,
    type TunePayload,
    tunePayload,
    validateTunePayload,
} from "./config/url.js";
export {
    type DrawnIcon,
    type Drawing,
    type DrawRequest,
    drawIcon,
    importOptionsFor,
    MARKUP_BUDGET,
    pickDrawing,
    reprefixIds,
    drawingDocument,
    svgDocument,
    validateSizes,
    WORK_BUDGET,
} from "./draw.js";
export { type ClashOptions, MAX_NAME_BYTES, outputClashes } from "./generate/clashes.js";
export { DECLARATION_HEADER, declarationFile } from "./generate/declaration.js";
export { drawRequestFor } from "./generate/request.js";
export { componentName, findCollisions } from "./generate/names.js";
export {
    buildOutputs,
    MANIFEST_FILE,
    NOTICE_ASSET,
    NOTICE_FILE,
    noticeText,
    type OutputContext,
} from "./generate/outputs.js";
export {
    HEADER_TEXT,
    reactFile,
    reactNativeFile,
    supportFiles,
    svgFiles,
} from "./generate/targets.js";
export type { Art, Dot, Line, P, Shape } from "./geom/types.js";
export { mathBits } from "./math.js";
export {
    failedPreviewItem,
    PREVIEW_SIZES,
    PREVIEW_TAIL,
    previewHead,
    type PreviewItem,
    previewHtml,
    previewItem,
    previewRow,
} from "./preview/sheet.js";
export { ICON_NAME, PACK_IDS, type PackId } from "./packs/ids.js";
export { SvgError, type SvgErrorCode } from "./svg/errors.js";
export {
    DEFAULT_THRESHOLDS,
    type HatchOverride,
    type ImportOptions,
    type ImportResult,
    type ImportThresholds,
    importSvg,
    type SubpathInfo,
} from "./svg/import.js";
export {
    type BoundStyle,
    bindStyle,
    type DrawContext,
    STYLE_NAMES,
    STYLE_SETTINGS,
    type Style,
    type StyleName,
    type StyleSettingsInfo,
    type StyleSettingsMap,
} from "./styles/index.js";
export { type RangeTree, settingsValidator } from "./styles/validate.js";
export { ICON_PEN, type Pen, penBody } from "./styles/pen/render.js";
export { PEN_DEFAULTS, PEN_RANGES, type PenSettings } from "./styles/pen/style.js";
export { BRUSH_DEFAULTS, BRUSH_RANGES, type BrushSettings } from "./styles/brush/style.js";
export {
    DRY_BRUSH_DEFAULTS,
    DRY_BRUSH_RANGES,
    type DryBrushSettings,
} from "./styles/dry-brush/style.js";
export { PENCIL_DEFAULTS, PENCIL_RANGES, type PencilSettings } from "./styles/pencil/style.js";
export { ROUGH_DEFAULTS, ROUGH_RANGES, type RoughSettings } from "./styles/rough/style.js";
export { SPATTER_DEFAULTS, SPATTER_RANGES, type SpatterSettings } from "./styles/spatter/style.js";
export { NEON_DEFAULTS, NEON_RANGES, type NeonSettings } from "./styles/neon/style.js";
export {
    CONSTELLATION_DEFAULTS,
    CONSTELLATION_RANGES,
    type ConstellationSettings,
} from "./styles/constellation/style.js";
export {
    CUT_PAPER_DEFAULTS,
    CUT_PAPER_RANGES,
    type CutPaperSettings,
} from "./styles/cut-paper/style.js";
export { STAMP_DEFAULTS, STAMP_RANGES, type StampSettings } from "./styles/stamp/style.js";
export {
    PIXELATE_DEFAULTS,
    PIXELATE_RANGES,
    type PixelateSettings,
} from "./styles/pixelate/style.js";
export { WIND_DEFAULTS, WIND_RANGES, type WindSettings } from "./styles/wind/style.js";
export { ZipLimitError, zipFiles } from "./zip.js";
export {
    type ConfigText,
    type ConfigTextRequest,
    type IconSet,
    type PackInfo,
    type SaveRequest,
    type SaveResult,
    type TuneInitial,
    validateConfigTextRequest,
    validateSaveRequest,
} from "./tune-protocol.js";
