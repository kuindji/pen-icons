// `require("pen-icons/bun")`: the plugin function itself (with `registerForBunTest` on it), for CommonJS files.

import bun = require("./bun.js");

export = Object.assign(bun.default, { registerForBunTest: bun.registerForBunTest });
