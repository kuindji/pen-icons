// The project's webpack config, in CommonJS as many projects keep theirs: the production web build. Its `make`
// builds the other configs the scripts use (a Node build, other entries, plugin options, watch mode).
const webpack = require("webpack");
const penIcons = require("pen-icons/webpack");

const make = require("./config.cjs")({
    penIcons,
    cache: (name) => ({ type: "filesystem", name }),
    tsxRule: {
        test: /\.tsx?$/,
        loader: "esbuild-loader",
        options: { loader: "tsx", jsx: "automatic" },
    },
});

module.exports = make();
Object.defineProperty(module.exports, "make", { value: make });
Object.defineProperty(module.exports, "bundler", { value: { name: "webpack", api: webpack } });
