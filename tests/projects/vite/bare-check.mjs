// Vite without the plugin: an icon import builds (the stub links) and throws the stub's message when run; an svg
// `?raw` import gives the stub's source, which starts with a comment carrying the message (the documented limit).
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { build } from "vite";

const MESSAGE = (target) =>
    `pen-icons: "pen-icons/${target}/…" imports are drawn at build time by the Pen Icons bundler plugin`;
const fail = (message) => {
    console.error(`bare-check: ${message}`);
    process.exit(1);
};

mkdirSync("bare", { recursive: true });
writeFileSync(
    "bare/icon.mjs",
    'import Cal from "pen-icons/react/lucide/calendar";\nconsole.log(typeof Cal);\n',
);
writeFileSync(
    "bare/raw.mjs",
    'import s from "pen-icons/svg/lucide/calendar?raw";\nconsole.log(s);\n',
);
try {
    for (const entry of ["icon", "raw"])
        await build({
            configFile: false,
            logLevel: "silent",
            build: { ssr: `bare/${entry}.mjs`, outDir: `bare-dist/${entry}`, emptyOutDir: true },
        });
    const icon = spawnSync(process.execPath, ["bare-dist/icon/icon.js"], { encoding: "utf8" });
    if (icon.status === 0) fail("the icon import ran without the plugin");
    if (!icon.stderr.includes(MESSAGE("react")))
        fail(`the icon import failed otherwise:\n${icon.stderr}`);
    const raw = spawnSync(process.execPath, ["bare-dist/raw/raw.js"], { encoding: "utf8" });
    if (raw.status !== 0) fail(`the ?raw import failed:\n${raw.stderr}`);
    if (!raw.stdout.startsWith(`/* ${MESSAGE("svg")}`))
        fail(
            `the ?raw string does not start with the stub's message:\n${raw.stdout.slice(0, 300)}`,
        );
} finally {
    rmSync("bare", { recursive: true, force: true });
    rmSync("bare-dist", { recursive: true, force: true });
}
