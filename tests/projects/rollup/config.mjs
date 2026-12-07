// The project's Rollup options: `options({ target, ... })` for a production web build into dist/ (the default) or a
// Node build into dist-node/, with pen-icons/rollup, node-resolve (.tsx included), commonjs for React, and sucrase
// for TSX/JSX with the automatic runtime.
import { builtinModules } from "node:module";
import commonjs from "@rollup/plugin-commonjs";
import { nodeResolve } from "@rollup/plugin-node-resolve";
import replace from "@rollup/plugin-replace";
import sucrase from "@rollup/plugin-sucrase";
import penIcons from "pen-icons/rollup";

export function options({
    target = "web",
    input = "src/main.mjs",
    plugin = {},
    output = {},
    ...rest
} = {}) {
    const node = target === "node";
    return {
        input,
        external: node ? [...builtinModules, /^node:/] : [],
        plugins: [
            penIcons(plugin),
            nodeResolve({
                browser: !node,
                preferBuiltins: node,
                extensions: [".tsx", ".ts", ".jsx", ".mjs", ".js", ".json"],
            }),
            commonjs(),
            sucrase({
                include: [/\.[jt]sx$/],
                transforms: ["typescript", "jsx"],
                jsxRuntime: "automatic",
            }),
            replace({
                preventAssignment: true,
                values: {
                    "process.env.NODE_ENV": JSON.stringify(node ? "development" : "production"),
                },
            }),
        ],
        output: { dir: node ? "dist-node" : "dist", format: "es", ...output },
        onwarn(warning, warn) {
            if (warning.code === "CIRCULAR_DEPENDENCY" || warning.code === "THIS_IS_UNDEFINED")
                return;
            warn(warning);
        },
        ...rest,
    };
}
