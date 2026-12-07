const path = require("node:path");
const { getDefaultConfig, mergeConfig } = require("@react-native/metro-config");
const { FileStore } = require("metro-cache");
const withPenIcons = require("pen-icons/metro");

module.exports = withPenIcons(
    mergeConfig(getDefaultConfig(__dirname), {
        // the project's own cache, so the checks' restarts reuse it and nothing else does
        cacheStores: [new FileStore({ root: path.join(__dirname, ".metro-cache") })],
    }),
);
