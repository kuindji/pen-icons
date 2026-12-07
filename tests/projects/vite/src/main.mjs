// The client entry, and (built with --ssr) the render script: prints the results, after checking the SSR build's
// `?url` asset and licence notice.
import { results } from "./cases.mjs";

const r = results();
if (import.meta.env.SSR) {
    const fs = process.getBuiltinModule("node:fs");
    const path = process.getBuiltinModule("node:path");
    const { fileURLToPath } = process.getBuiltinModule("node:url");
    const fail = (message) => {
        console.error(message);
        process.exit(1);
    };
    const url = String(r.url);
    const file = url.startsWith("file:")
        ? fileURLToPath(url)
        : path.resolve("dist-ssr", url.replace(/^\//, ""));
    if (!file.startsWith(path.resolve("dist-ssr") + path.sep))
        fail(`url ${url} names no file under dist-ssr/`);
    if (!fs.existsSync(file)) fail(`url ${url}: ${file} does not exist`);
    if (fs.readFileSync(file, "utf8") !== fs.readFileSync("expected-url.svg", "utf8"))
        fail(`url ${url}: ${file} is not the expected asset`);
    if (!fs.existsSync("dist-ssr/pen-icons-NOTICE.md"))
        fail("dist-ssr/pen-icons-NOTICE.md is missing");
    console.log(JSON.stringify(r));
} else {
    document.getElementById("out").textContent = JSON.stringify(r);
}
