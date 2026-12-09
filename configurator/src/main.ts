// The page (placeholder until Section 3): shows `api/initial` and checks the drawing worker answers.

const token = new URLSearchParams(location.search).get("t");
const headers: Record<string, string> = token === null ? {} : { "X-Pen-Icons-Token": token };

const show = (id: string, text: string): void => {
    const el = document.getElementById(id);
    if (el !== null) el.textContent = text;
};

async function start(): Promise<void> {
    const worker = new Worker("worker.js", { type: "module" });
    worker.addEventListener("message", (e: MessageEvent) =>
        show("worker", `worker: ${JSON.stringify(e.data)}`),
    );
    worker.postMessage({ hello: true });
    const r = await fetch("api/initial", { headers });
    const body = await r.text();
    show("initial", r.ok ? JSON.stringify(JSON.parse(body), null, 2) : `${r.status}: ${body}`);
}

start().catch((e: unknown) => show("initial", String(e)));
