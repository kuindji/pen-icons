import { describe, expect, test } from "bun:test";
import { createUrlWriter, URL_WRITE_DELAY } from "../../configurator/src/url-writer.js";

function setUp(failing = () => false) {
    const written: string[] = [];
    let timers: { fn: () => void; ms: number }[] = [];
    const w = createUrlWriter(
        (hash) => {
            if (failing()) throw new Error("SecurityError: too many calls");
            written.push(hash);
        },
        (fn, ms) => timers.push({ fn, ms }),
    );
    const tick = (): void => {
        const run = timers;
        timers = [];
        for (const t of run) t.fn();
    };
    return { w, written, tick, timers: () => timers };
}

describe("createUrlWriter", () => {
    test("rapid changes are written once, the last, after the delay", () => {
        const { w, written, tick, timers } = setUp();
        w.set("a");
        w.set("b");
        w.set("c");
        expect(written).toEqual([]);
        expect(timers().map((t) => t.ms)).toEqual([URL_WRITE_DELAY]);
        tick();
        expect(written).toEqual(["c"]);
    });

    test("a hash equal to the one written is not written again", () => {
        const { w, written, tick, timers } = setUp();
        w.set("a");
        tick();
        w.set("a");
        expect(timers()).toEqual([]);
        w.set("b");
        w.set("a");
        tick();
        expect(written).toEqual(["a"]);
    });

    test("a write that throws is not fatal; the next change tries again", () => {
        let fail = true;
        const { w, written, tick } = setUp(() => fail);
        w.set("a");
        expect(() => tick()).not.toThrow();
        expect(written).toEqual([]);
        fail = false;
        w.set("a");
        tick();
        expect(written).toEqual(["a"]);
    });

    test("flush writes a waiting hash now", () => {
        const { w, written, tick } = setUp();
        w.set("a");
        w.flush();
        expect(written).toEqual(["a"]);
        tick();
        expect(written).toEqual(["a"]);
    });

    test("known marks a hash as already in the address bar (read from it)", () => {
        const { w, written, tick, timers } = setUp();
        w.known("x");
        w.set("x");
        expect(timers()).toEqual([]);
        tick();
        expect(written).toEqual([]);
    });
});
