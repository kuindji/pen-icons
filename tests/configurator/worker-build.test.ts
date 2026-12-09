import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildWorkers } from "../../configurator/build-worker.js";
import { type BundleRequest, runBundle } from "../../configurator/src/bundle.js";
import { type DrawJob, type DrawReply, drawOne } from "../../configurator/src/draw-job.js";
import { fixtureSvg } from "../../scripts/fixture.js";
import { readZip } from "./read-zip.js";

const temps: string[] = [];
afterAll(() => {
    for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

/**
 * The replies of `code` run as a module worker from an empty folder (nothing beside it to import), up to and
 * including the first one `last` accepts.
 */
async function repliesOf(
    code: string,
    message: unknown | { many: unknown[] },
    last: (reply: unknown) => boolean = () => true,
): Promise<unknown[]> {
    const dir = mkdtempSync(join(tmpdir(), "pen-icons-worker-"));
    temps.push(dir);
    const file = join(dir, "worker.js");
    writeFileSync(file, code);
    const worker = new Worker(file, { type: "module" });
    const replies: unknown[] = [];
    try {
        return await new Promise((done, reject) => {
            worker.addEventListener("message", (e) => {
                replies.push(e.data);
                if (last(e.data)) done(replies);
            });
            worker.addEventListener("error", (e) => reject(new Error(e.message)));
            const many =
                typeof message === "object" && message !== null && "many" in message
                    ? (message as { many: unknown[] }).many
                    : [message];
            for (const m of many) worker.postMessage(m);
        });
    } finally {
        worker.terminate();
    }
}

const isDone = (r: unknown): boolean => typeof r === "object" && r !== null && "done" in r;
const isAck = (r: unknown): boolean => typeof r === "object" && r !== null && "ack" in r;
/** The replies without the acks, and the acks' ids in order. */
const split = (replies: unknown[]): { drawn: DrawReply[]; acks: number[] } => ({
    drawn: replies.filter((r) => !isAck(r)) as DrawReply[],
    acks: replies.filter(isAck).map((r) => (r as { id: number }).id),
});

describe("buildWorkers", () => {
    test("both workers run on their own; no pack icons or samples among the inputs", async () => {
        const { files, inputs } = await buildWorkers({ minify: false });
        expect([...files.keys()].sort()).toEqual(["bundle-worker.js", "worker.js"]);
        // the download worker: progress per icon, then a zip of generate's files
        const request: BundleRequest = {
            id: 3,
            config: { seed: "fixture", sizes: [16, 24], out: { targets: ["svg"] } },
            packs: [],
            generator: "pen-icons@9.9.9",
            icons: [{ pack: "lucide", name: "bell", svg: fixtureSvg("lucide", "bell") }],
        };
        const bundled = await repliesOf(
            files.get("bundle-worker.js") ?? "",
            request,
            (r) => typeof r === "object" && r !== null && ("zip" in r || "error" in r),
        );
        expect(bundled[0]).toEqual({ id: 3, progress: 1, total: 1 });
        const zipped = bundled[1] as { id: number; zip: Uint8Array; failed: unknown[] };
        const direct = await runBundle(request, () => {});
        if (!("zip" in direct)) throw new Error("no zip");
        expect(zipped.failed).toEqual([]);
        expect([...readZip(zipped.zip)]).toEqual([...readZip(direct.zip)]);
        // the drawing worker draws each icon as drawOne does, then says done
        const job: DrawJob = {
            id: 7,
            channel: "main",
            style: "pen",
            settings: {},
            seed: "fixture",
            sizes: [16, 24],
            idPrefix: "pi",
            overrides: {},
            icons: ["bell", "calendar"].map((name) => ({
                pack: "lucide",
                name,
                svg: fixtureSvg("lucide", name),
            })),
        };
        const replies = await repliesOf(files.get("worker.js") ?? "", job, isDone);
        const expected: DrawReply[] = [drawOne(job, 0), drawOne(job, 1)];
        // the job is acknowledged as it is taken, before any drawing
        expect(replies[0]).toEqual({ id: 7, channel: "main", ack: true });
        expect(replies.slice(1)).toEqual([...expected, { id: 7, channel: "main", done: true }]);
        // a newer job of the channel drops the older one: nothing of job 7 after job 8 starts, and only 8 is done
        const newer = { ...job, id: 8, seed: "other" };
        const bothRaw = await repliesOf(
            files.get("worker.js") ?? "",
            { many: [{ ...job, icons: [...job.icons, ...job.icons] }, newer] },
            (r) => isDone(r) && (r as { id: number }).id === 8,
        );
        expect(split(bothRaw).acks).toEqual([7, 8]);
        const both = split(bothRaw).drawn;
        const firstNew = both.findIndex((r) => r.id === 8);
        expect(both.slice(firstNew).every((r) => r.id === 8)).toBe(true);
        expect(both.filter((r) => "done" in r).map((r) => r.id)).toEqual([8]);
        expect(both.slice(firstNew)).toEqual([
            drawOne(newer, 0),
            drawOne(newer, 1),
            { id: 8, channel: "main", done: true },
        ]);
        // a cancel drops the job: the compare channel's job then still finishes
        const compare = { ...job, id: 9, channel: "compare" as const };
        const cancelRaw = await repliesOf(
            files.get("worker.js") ?? "",
            { many: [job, { cancel: "main" }, compare] },
            isDone,
        );
        const afterCancel = split(cancelRaw).drawn;
        expect(afterCancel.filter((r) => r.channel === "main")).toEqual([]);
        expect(afterCancel.at(-1)).toEqual({ id: 9, channel: "compare", done: true });
        expect(inputs.some((p) => p.endsWith("configurator/src/worker.ts"))).toBe(true);
        expect(inputs.some((p) => p.endsWith("configurator/src/bundle-worker.ts"))).toBe(true);
        for (const banned of [
            "node_modules/lucide-static",
            "node_modules/@tabler/icons",
            "samples/",
        ])
            expect(inputs.filter((p) => p.includes(banned))).toEqual([]);
    });
});
