// Pack ids and the rule every icon name meets (core: no file system).

export type PackId = "lucide" | "tabler" | "tabler-filled" | "custom";

export const PACK_IDS: readonly PackId[] = ["lucide", "tabler", "tabler-filled", "custom"];

/** An icon name: from a config list or a pack's file names. Never a path. */
export const ICON_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
