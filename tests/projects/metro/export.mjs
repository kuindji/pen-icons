// `expo export` for iOS (production, minified JavaScript, with source maps): `node export.mjs [out] [--clear]`, with
// EXPO_OFFLINE=1. Writes the bundle's modules (its source map's sources) to modules.json.
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const out = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? "dist";
const r = spawnSync(
    "npx",
    [
        "expo",
        "export",
        "--platform",
        "ios",
        "--no-bytecode",
        "--source-maps",
        "--output-dir",
        out,
        ...(process.argv.includes("--clear") ? ["--clear"] : []),
    ],
    { encoding: "utf8", env: { ...process.env, EXPO_OFFLINE: "1", CI: "1" } },
);
if (r.status !== 0) {
    console.error(`EXPORT FAILED:\n${r.stdout}\n${r.stderr}`);
    process.exit(1);
}
const dir = join(out, "_expo/static/js/ios");
const map = readdirSync(dir).find((f) => f.endsWith(".js.map"));
// an indexed map: one section per module
const parsed = JSON.parse(readFileSync(join(dir, map), "utf8"));
const sources = (parsed.sections ?? [{ map: parsed }]).flatMap((s) => s.map.sources ?? []);
writeFileSync("modules.json", JSON.stringify(sources));
