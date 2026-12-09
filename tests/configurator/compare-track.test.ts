import { describe, expect, test } from "bun:test";
import { createCompareTrack } from "../../configurator/src/compare-track.js";

describe("createCompareTrack", () => {
    test("a complete job that was sent stands: the same signature needs no new job", () => {
        const t = createCompareTrack();
        expect(t.needs("a")).toBe(true);
        t.begun(3);
        expect(t.isLatest(3)).toBe(true);
        t.sent(3, "a", true);
        expect(t.needs("a")).toBe(false);
        expect(t.needs("b")).toBe(true);
    });

    test("a job sent with icons that could not be fetched is drawn again next time", () => {
        const t = createCompareTrack();
        t.begun(3);
        t.sent(3, "a", false);
        expect(t.needs("a")).toBe(true);
    });

    test("a newer id makes the older one stale, even for the same signature", () => {
        const t = createCompareTrack();
        t.begun(3);
        t.sent(3, "a", true);
        t.begun(5);
        expect(t.isLatest(3)).toBe(false);
        expect(t.needs("a")).toBe(true);
        expect(t.latest()).toBe(5);
    });

    test("off: no id is the latest any more, and the next compare starts over", () => {
        const t = createCompareTrack();
        t.begun(3);
        t.off();
        // a fetch for job 3 finishing now must not write anything
        expect(t.isLatest(3)).toBe(false);
        expect(t.needs("a")).toBe(true);
        t.begun(4);
        t.sent(4, "a", true);
        expect(t.needs("a")).toBe(false);
    });
});
