#!/usr/bin/env node
// The `pen-icons` executable.

import { main } from "./main.js";

process.exitCode = await main(process.argv.slice(2), {
    out: (line) => console.log(line),
    err: (line) => console.error(line),
});
