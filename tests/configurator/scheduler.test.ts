import { describe, expect, test } from "bun:test";
import type { Channel, DrawJob, DrawReply } from "../../configurator/src/draw-job.js";
import { createScheduler } from "../../configurator/src/scheduler.js";

type Msg = DrawJob | { cancel: Channel };

/** A scheduler over a fake worker and a frame clock that runs when told. */
function setUp() {
    const posted: Msg[] = [];
    let frames: (() => void)[] = [];
    const s = createScheduler(
        (m) => posted.push(m),
        (fn) => frames.push(fn),
    );
    const frame = (): void => {
        const run = frames;
        frames = [];
        for (const fn of run) fn();
    };
    return { s, posted, frame };
}

const body = (channel: Channel, seed: string): Omit<DrawJob, "id"> => ({
    channel,
    style: "pen",
    settings: {},
    seed,
    idPrefix: "pi",
    overrides: {},
    icons: [],
});

const drawing = (id: number, channel: Channel = "main"): DrawReply => ({
    id,
    channel,
    key: "lucide/bell",
    icon: null,
    error: "x",
    markup: [],
    work: [],
});
const done = (id: number, channel: Channel = "main"): DrawReply => ({ id, channel, done: true });

describe("createScheduler", () => {
    test("three sends in one frame post once: the last", () => {
        const { s, posted, frame } = setUp();
        for (const seed of ["a", "b", "c"])
            expect(s.send(s.begin("main"), body("main", seed))).toBe(true);
        expect(posted).toEqual([]);
        frame();
        expect(posted.length).toBe(1);
        const job = posted[0] as DrawJob;
        expect(job.seed).toBe("c");
        frame();
        expect(posted.length).toBe(1);
    });

    test("ids increase; a send for an id that is no longer the latest posts nothing", () => {
        const { s, posted, frame } = setUp();
        const a = s.begin("main");
        const b = s.begin("main");
        expect(b).toBeGreaterThan(a);
        expect(s.send(b, body("main", "b"))).toBe(true);
        expect(s.send(a, body("main", "a"))).toBe(false);
        frame();
        expect(posted.map((m) => ("seed" in m ? m.seed : "cancel"))).toEqual(["b"]);
        expect((posted[0] as DrawJob).id).toBe(b);
    });

    test("a reply from an older id is null; the latest one's goes through", () => {
        const { s, frame } = setUp();
        const a = s.begin("main");
        s.send(a, body("main", "a"));
        frame();
        const b = s.begin("main");
        s.send(b, body("main", "b"));
        frame();
        expect(s.receive(drawing(a))).toBeNull();
        expect(s.receive(done(a))).toBeNull();
        expect(s.receive(drawing(b))).toEqual(drawing(b));
    });

    test("a reply older than a begun but unsent id is null", () => {
        const { s, frame } = setUp();
        const a = s.begin("main");
        s.send(a, body("main", "a"));
        frame();
        s.begin("main");
        expect(s.receive(drawing(a))).toBeNull();
    });

    test("cancel posts { cancel }, drops an unposted job, and later replies of that job are null", () => {
        const { s, posted, frame } = setUp();
        const a = s.begin("main");
        s.send(a, body("main", "a"));
        frame();
        s.cancel("main");
        expect(posted.at(-1)).toEqual({ cancel: "main" });
        expect(s.receive(drawing(a))).toBeNull();
        expect(s.receive(done(a))).toBeNull();
        expect(s.busy("main")).toBe(false);
        // an unposted job is dropped
        const b = s.begin("main");
        s.send(b, body("main", "b"));
        s.cancel("main");
        const before = posted.length;
        frame();
        expect(posted.length).toBe(before);
        expect(s.send(b, body("main", "b"))).toBe(false);
    });

    test("main and compare are independent", () => {
        const { s, posted, frame } = setUp();
        const m = s.begin("main");
        const c = s.begin("compare");
        s.send(m, body("main", "m"));
        s.send(c, body("compare", "c"));
        frame();
        expect(posted.map((x) => ("seed" in x ? x.seed : "?")).sort()).toEqual(["c", "m"]);
        expect(s.receive(drawing(m))).not.toBeNull();
        expect(s.receive(drawing(c, "compare"))).not.toBeNull();
        s.begin("compare");
        expect(s.receive(drawing(m))).not.toBeNull();
        s.cancel("main");
        expect(s.busy("compare")).toBe(true);
    });

    test("busy until the latest job's done", () => {
        const { s, frame } = setUp();
        expect(s.busy("main")).toBe(false);
        const a = s.begin("main");
        expect(s.busy("main")).toBe(true);
        s.send(a, body("main", "a"));
        frame();
        const b = s.begin("main");
        s.send(b, body("main", "b"));
        frame();
        s.receive(done(a));
        expect(s.busy("main")).toBe(true);
        s.receive(drawing(b));
        expect(s.busy("main")).toBe(true);
        expect(s.receive(done(b))).toEqual(done(b));
        expect(s.busy("main")).toBe(false);
    });
});
