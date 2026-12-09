// The drawing worker: acknowledges each job as it takes it, answers it icon by icon (yielding between icons), then
// `done`; drops a job as soon as a newer job, or a cancel, of the same channel arrives.

import { CHANNELS, type Channel, type DrawJob, drawOne } from "./draw-job.js";

const scope = globalThis as unknown as {
    addEventListener(type: "message", f: (e: MessageEvent) => void): void;
    postMessage(message: unknown): void;
};

/** Each channel's newest job id; a cancel burns it. */
const latest = new Map<Channel, number>();

const channelOf = (v: unknown): Channel | undefined => CHANNELS.find((c) => c === v);

const isJob = (m: Record<string, unknown>): boolean =>
    typeof m.id === "number" && channelOf(m.channel) !== undefined && Array.isArray(m.icons);

const yieldTurn = (): Promise<void> => new Promise((done) => setTimeout(done, 0));

async function run(job: DrawJob): Promise<void> {
    const current = (): boolean => latest.get(job.channel) === job.id;
    for (let i = 0; i < job.icons.length; i++) {
        // the first icon too: a newer job may have come in the same task
        await yieldTurn();
        if (!current()) return;
        scope.postMessage(drawOne(job, i));
    }
    await yieldTurn();
    if (current()) scope.postMessage({ id: job.id, channel: job.channel, done: true });
}

scope.addEventListener("message", (e: MessageEvent) => {
    const m: unknown = e.data;
    if (typeof m !== "object" || m === null) return;
    const msg = m as Record<string, unknown>;
    const cancel = channelOf(msg.cancel);
    if (cancel !== undefined) {
        latest.set(cancel, -1);
        return;
    }
    if (!isJob(msg)) return;
    const job = m as DrawJob;
    // taken: the page may post this channel's next job
    scope.postMessage({ id: job.id, channel: job.channel, ack: true });
    latest.set(job.channel, job.id);
    void run(job);
});
