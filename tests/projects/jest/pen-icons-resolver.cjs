module.exports = require("pen-icons/jest").createResolver({
    next: require.resolve("./my-resolver.js"),
    cacheDir: ".pen-icons-cache",
});
