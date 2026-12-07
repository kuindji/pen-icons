// `pen-icons/jest`: a Jest `resolver` (`resolver: "pen-icons/jest"`). The module is the resolver itself, with `sync`
// (the same function) and `createResolver` for a project's own resolver file. Its implementation is an ES module,
// reached through require(esm).

import impl = require("./plugin/jest-resolver.js");

const resolver = Object.assign(impl.createResolver(), { createResolver: impl.createResolver });

export = resolver;
