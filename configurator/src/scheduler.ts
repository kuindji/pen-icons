// Keeps the drawing worker's queue at one job per channel: ids reserved in order, at most one post per channel per
// frame, and every reply older than the channel's latest id dropped, so a slow old batch never lands over a new one.

import { CHANNELS, type Channel, type DrawJob, type DrawReply } from "./draw-job.js";

export interface Scheduler {
    /** Reserves the channel's next id, before any await (SVG fetches). */
    begin(channel: Channel): number;
    /** Queues the job for the next frame when `id` is still the channel's latest; false (and nothing queued) otherwise. */
    send(id: number, job: Omit<DrawJob, "id">): boolean;
    /** Forgets the channel's job; the worker is told to drop it. */
    cancel(channel: Channel): void;
    /** The reply when it belongs to the channel's latest job; null otherwise. */
    receive(r: DrawReply): DrawReply | null;
    /** Whether the channel's latest job has not finished. */
    busy(channel: Channel): boolean;
}

interface Lane {
    /** The latest id handed out (or burnt by a cancel). */
    latest: number;
    /** The latest id whose job finished (or was cancelled). */
    finished: number;
    pending: DrawJob | null;
}

export function createScheduler(
    post: (msg: DrawJob | { cancel: Channel }) => void,
    nextFrame: (fn: () => void) => void,
): Scheduler {
    let counter = 0;
    const lanes = new Map<Channel, Lane>(
        CHANNELS.map((c) => [c, { latest: 0, finished: 0, pending: null }]),
    );
    const lane = (c: Channel): Lane => {
        const l = lanes.get(c);
        if (l === undefined) throw new RangeError(`unknown channel ${String(c)}`);
        return l;
    };
    let framed = false;
    const flush = (): void => {
        framed = false;
        for (const l of lanes.values()) {
            const job = l.pending;
            l.pending = null;
            if (job !== null) post(job);
        }
    };
    return {
        begin(channel) {
            counter += 1;
            lane(channel).latest = counter;
            return counter;
        },
        send(id, job) {
            const l = lane(job.channel);
            if (id !== l.latest || id <= l.finished) return false;
            l.pending = { ...job, id };
            if (!framed) {
                framed = true;
                nextFrame(flush);
            }
            return true;
        },
        cancel(channel) {
            const l = lane(channel);
            counter += 1;
            l.latest = counter;
            l.finished = counter;
            l.pending = null;
            post({ cancel: channel });
        },
        receive(r) {
            const l = lane(r.channel);
            if (r.id !== l.latest || r.id <= l.finished) return null;
            if ("done" in r) l.finished = r.id;
            return r;
        },
        busy(channel) {
            const l = lane(channel);
            return l.latest > l.finished;
        },
    };
}
