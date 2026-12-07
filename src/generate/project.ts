// What a project has installed, and what its config depends on (Node).

import { findConfigFile } from "../config/load.js";
import { packageLookup } from "../packs/index.js";
import type { ComponentTarget } from "../plugin/specifier.js";
import { mergeWatch, type WatchInputs } from "../plugin/watch.js";

const resolves = (baseDir: string, pkg: string): boolean =>
    packageLookup(pkg, baseDir).found !== undefined;

/** The barrels a project can type: `react` with React's types installed, `react-native` with react-native-svg. */
export function declarationTargets(baseDir: string): ComponentTarget[] {
    const targets: ComponentTarget[] = [];
    if (resolves(baseDir, "@types/react")) targets.push("react");
    if (resolves(baseDir, "react-native-svg")) targets.push("react-native");
    return targets;
}

/** The config's own inputs: the file used, the candidates above it, and its dependencies. */
export async function configInputs(
    cwd: string,
    configPath: string | undefined,
    dependencies: readonly string[],
): Promise<WatchInputs> {
    const { selected, missing } = await findConfigFile(cwd, configPath);
    return mergeWatch({
        files: [...(selected === undefined ? [] : [selected]), ...dependencies],
        missing,
    });
}
