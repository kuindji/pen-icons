// The project's own resolver: `@app/<name>` is `src/<name>.js`.
const path = require("node:path");

module.exports = (request, options) =>
    request.startsWith("@app/")
        ? path.join(__dirname, "src", `${request.slice("@app/".length)}.js`)
        : options.defaultResolver(request, options);
