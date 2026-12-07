// The persistent cache across processes, in copies of this project under checks/: a pack installed at another path
// with a new version (its link re-pointed, the old copy left, as pnpm does) is drawn anew on a warm cache, and
// switching the plugin's `config` option between two config files never restores the other's drawing, and a new
// assetModuleFilename renames a cached `?url` asset. Exits non-zero naming the failed check.
import {
    cpSync,
    mkdirSync,
    readFileSync,
    readdirSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from "node:fs";
import { join } from "node:path";
import {
    buildInNewProcess,
    copy,
    exists,
    expected,
    expected2,
    ok,
    PRINT_CASES,
    project,
    read,
    runChecks,
    runOutput,
    same,
    shared,
    writeConfig,
} from "./check-lib.mjs";

/** A Node build in a new process on the persistent cache `cacheName`; fails the check when it fails. */
function warmBuild(root, cacheName, plugin = {}) {
    rmSync(join(root, "dist-node"), { recursive: true, force: true });
    const r = buildInNewProcess({
        target: "node",
        root,
        entry: "./src/print.js",
        cacheName,
        plugin,
    });
    ok(r.status === 0, `the build failed:\n${r.out}`);
    return runOutput(root);
}

/** The scripts of the Node build and their extracted licence comments (not its SVGs or notice). */
const outputText = (root) =>
    readdirSync(join(root, "dist-node"))
        .filter((f) => f.endsWith(".js") || f.endsWith(".LICENSE.txt"))
        .map((f) => readFileSync(join(root, "dist-node", f), "utf8"))
        .join("\n");

await runChecks([
    [
        "a warm cache with another assetModuleFilename names the ?url asset anew",
        async () => {
            const dir = copy(shared, {
                "src/print.js":
                    'import url from "pen-icons/svg/lucide/calendar?url";\nconsole.log(JSON.stringify({ url }));\n',
            });
            const cacheName = `asset-names-${process.pid}`;
            for (const folder of ["old", "new"]) {
                rmSync(join(dir, "dist-node"), { recursive: true, force: true });
                const r = buildInNewProcess({
                    target: "node",
                    root: dir,
                    entry: "./src/print.js",
                    cacheName,
                    assetModuleFilename: `${folder}/[name][ext]`,
                });
                ok(r.status === 0, `the ${folder} build failed:\n${r.out}`);
                const { url } = runOutput(dir);
                ok(url === `${folder}/lucide-calendar.svg`, `the ${folder} build's url is ${url}`);
                ok(exists(dir, `dist-node/${url}`), `${url} was not emitted`);
            }
        },
    ],
    [
        "a re-linked pack with a new version and another calendar is drawn anew on a warm cache",
        async () => {
            // checks/<n>/app is the project; checks/<n>/node_modules holds the lucide-static link
            const base = copy(undefined);
            const app = join(base, "app");
            mkdirSync(app);
            for (const name of ["src", "custom"]) {
                cpSync(join(base, name), join(app, name), { recursive: true });
                rmSync(join(base, name), { recursive: true });
            }
            writeConfig(app, shared);
            writeFileSync(join(app, "src/print.js"), PRINT_CASES);
            const store = join(base, ".store");
            const v1 = join(store, "lucide-static@1");
            cpSync(join(project, "node_modules/lucide-static"), v1, { recursive: true });
            mkdirSync(join(base, "node_modules"));
            const link = join(base, "node_modules/lucide-static");
            symlinkSync(v1, link);
            const cache = `relink-${process.pid}`;
            const before = warmBuild(app, cache);
            ok(same(before.calendar, expected.calendar), "the first build's calendar differs");
            ok(
                outputText(app).includes("lucide-static@1.86.0"),
                "no lucide-static@1.86.0 in the build",
            );
            // a second copy: bumped version, calendar.svg replaced by another drawing
            const v2 = join(store, "lucide-static@2");
            cpSync(v1, v2, { recursive: true });
            const pkg = JSON.parse(readFileSync(join(v2, "package.json"), "utf8"));
            pkg.version = "1.86.1";
            writeFileSync(join(v2, "package.json"), JSON.stringify(pkg, null, 2));
            cpSync(join(v2, "icons/bell.svg"), join(v2, "icons/calendar.svg"));
            rmSync(link);
            symlinkSync(v2, link);
            const after = warmBuild(app, cache);
            ok(!same(after.calendar, before.calendar), "the warm build kept the old calendar");
            const text = outputText(app);
            ok(text.includes("lucide-static@1.86.1"), "the licence comment does not name 1.86.1");
            ok(!text.includes("lucide-static@1.86.0"), "the build still names 1.86.0");
            ok(
                read(app, "dist-node/pen-icons-NOTICE.md").includes("1.86.1"),
                "the notice does not name 1.86.1",
            );
            // the same drawing as a build without a cache
            const fresh = warmBuild(app, `relink-fresh-${process.pid}`);
            ok(
                same(after.calendar, fresh.calendar),
                "the warm build's calendar is not the new one",
            );
        },
    ],
    [
        "switching the config option between two config files on a warm cache",
        async () => {
            const dir = copy(shared, { "src/print.js": PRINT_CASES });
            writeConfig(dir, { ...shared, seed: "projects-2" }, "other.config.ts");
            const cache = `switch-${process.pid}`;
            const a = warmBuild(dir, cache, { config: "pen-icons.config.ts" });
            ok(same(a.calendar, expected.calendar), "pen-icons.config.ts: the calendar differs");
            const b = warmBuild(dir, cache, { config: "other.config.ts" });
            ok(
                same(b.calendar, expected2.calendar),
                "other.config.ts: the calendar is not seed 2's",
            );
            const c = warmBuild(dir, cache, { config: "pen-icons.config.ts" });
            ok(
                same(c.calendar, expected.calendar),
                "back to pen-icons.config.ts: the calendar differs",
            );
        },
    ],
]);
