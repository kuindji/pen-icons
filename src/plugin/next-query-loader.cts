// The Turbopack loader `pen-icons/next` puts on its cache modules for requests with a query (Node, CommonJS: Turbopack
// runs webpack loaders by path). Turbopack keeps a query on an aliased import and would serve the plain module, so any
// queried import that reaches one fails here, naming the import.

import { basename } from "node:path";

interface LoaderContext {
    resourcePath: string;
    resourceQuery: string;
    getOptions(): { files?: Record<string, string> };
}

function rejectQuery(this: LoaderContext): never {
    const specifier = this.getOptions().files?.[basename(this.resourcePath)] ?? this.resourcePath;
    throw new Error(
        `${specifier}${this.resourceQuery}: under Next with Turbopack, Pen Icons serves the icons listed in the config's icons without queries (no ?url, ?raw or ?size); import it without the query, or build with --webpack`,
    );
}

export = rejectQuery;
