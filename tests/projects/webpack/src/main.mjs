// The web entry and, built for Node, the render script: prints the results after checking the `?url` asset and the
// licence notice of the Node build. Imports a JSON file, which Pen Icons' loader must leave to the bundler.
import data from "./data.json";
import { results } from "./cases.mjs";

if (data.ok !== true) throw new Error("data.json did not load as JSON");
const r = results();
if (typeof document === "undefined") {
    const fs = process.getBuiltinModule("node:fs");
    const path = process.getBuiltinModule("node:path");
    const fail = (message) => {
        console.error(message);
        process.exit(1);
    };
    const url = r.url;
    if (typeof url !== "string") fail(`url is not a string: ${String(url)}`);
    const file = path.resolve("dist-node", url);
    if (!file.startsWith(path.resolve("dist-node") + path.sep))
        fail(`url ${url} names no file under dist-node/`);
    if (!fs.existsSync(file)) fail(`url ${url}: ${file} does not exist`);
    if (fs.readFileSync(file, "utf8") !== fs.readFileSync("expected-url.svg", "utf8"))
        fail(`url ${url}: ${file} is not the expected asset`);
    if (!fs.existsSync("dist-node/pen-icons-NOTICE.md"))
        fail("dist-node/pen-icons-NOTICE.md is missing");
    console.log(JSON.stringify(r));
} else {
    document.body.textContent = JSON.stringify(r);
}
