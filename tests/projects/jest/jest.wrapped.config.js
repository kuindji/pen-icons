// A project with its own resolver, wrapped by Pen Icons' (pen-icons-resolver.cjs).
module.exports = {
    resolver: "<rootDir>/pen-icons-resolver.cjs",
    testMatch: ["<rootDir>/src/wrapped.test.cjs"],
    testEnvironment: "node",
};
