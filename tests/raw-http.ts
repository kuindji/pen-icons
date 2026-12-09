// One raw HTTP request for server tests: no path normalisation (unlike fetch), any Host header, an optional body.

import { request } from "node:http";

/** `method path` to 127.0.0.1:`port`, with Host `127.0.0.1:<port>` unless `headers` sets another. */
export function raw(
    port: number,
    path: string,
    headers: Record<string, string> = {},
    method = "GET",
    body?: string,
): Promise<{ status: number; body: string }> {
    return new Promise((done, reject) => {
        const req = request(
            {
                host: "127.0.0.1",
                port,
                path,
                method,
                headers: { host: `127.0.0.1:${port}`, ...headers },
            },
            (res) => {
                let text = "";
                res.setEncoding("utf8");
                res.on("data", (c: string) => (text += c));
                res.on("end", () => done({ status: res.statusCode ?? 0, body: text }));
            },
        );
        req.on("error", reject);
        req.end(body);
    });
}
