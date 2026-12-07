const { getDefaultConfig } = require("expo/metro-config");
const withPenIcons = require("pen-icons/metro");

module.exports = withPenIcons(getDefaultConfig(__dirname));
