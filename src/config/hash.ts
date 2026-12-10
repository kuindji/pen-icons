// What a config hash covers, and SHA-256 through Web Crypto (core: the page hashes as the CLI does).

import { canonicalJson, type ResolvedConfig } from "./schema.js";

/**
 * The canonical JSON of every field that changes output; unset `sizes`, `customDir`, `icons` and `out.targets` are
 * null; `animate` is there only when set (so hashes from before it existed stay the same). `out.dir` and `types`
 * are not in it. `configHash` is its SHA-256.
 */
export function configHashInput(c: ResolvedConfig): string {
    return canonicalJson({
        ...(c.animate === undefined ? {} : { animate: c.animate }),
        style: c.style.name,
        settings: c.style.settings,
        seed: c.seed,
        sizes: c.sizes ?? null,
        icons: c.icons ?? null,
        overrides: c.overrides,
        idPrefix: c.out.idPrefix,
        targets: c.out.targets ?? null,
        customDir: c.customDir ?? null,
    });
}

const hex = (b: number): string => b.toString(16).padStart(2, "0");

/** SHA-256 of `text` as UTF-8, in lowercase hex. */
export async function sha256Hex(text: string): Promise<string> {
    const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return Array.from(new Uint8Array(digest), hex).join("");
}
