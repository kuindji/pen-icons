// tsc --noEmit with skipLibCheck: false on a file importing pen-icons/vite and an icon, with Vite the only bundler
// installed: no entry's declaration may reach unplugin's types (they import every bundler's).
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";

const dir = "types-check";
mkdirSync(dir, { recursive: true });
writeFileSync(
    `${dir}/index.ts`,
    'import penIcons from "pen-icons/vite";\n' +
        'import type { Plugin } from "vite";\n' +
        'import Calendar from "pen-icons/react/lucide/calendar";\n' +
        "export const plugin: Plugin = penIcons({ generate: false });\n" +
        "export const icon = Calendar({ size: 16 });\n",
);
writeFileSync(
    `${dir}/tsconfig.json`,
    JSON.stringify({
        compilerOptions: {
            noEmit: true,
            strict: true,
            skipLibCheck: false,
            target: "es2022",
            lib: ["es2022", "dom"],
            module: "esnext",
            moduleResolution: "bundler",
            types: ["node"],
        },
        files: ["index.ts"],
    }),
);
const r = spawnSync(process.execPath, ["node_modules/typescript/bin/tsc", "-p", dir], {
    encoding: "utf8",
});
rmSync(dir, { recursive: true, force: true });
if (r.status !== 0) {
    console.error(`types-check: tsc failed\n${r.stdout}${r.stderr}`);
    process.exit(1);
}
