// The package's own version, read from its package.json (Node).

import { createRequire } from "node:module";

const manifest: unknown = createRequire(import.meta.url)("../package.json");

export const PACKAGE_VERSION: string =
    typeof manifest === "object" &&
    manifest !== null &&
    "version" in manifest &&
    typeof manifest.version === "string"
        ? manifest.version
        : "0.0.0";
