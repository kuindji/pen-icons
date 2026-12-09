import { describe, expect, test } from "bun:test";
import { jobIcons } from "../../configurator/src/job-icons.js";
import type { IconRef } from "../../configurator/src/sets.js";

/** A promise and the functions that settle it. */
function deferred<T>() {
    let resolve!: (v: T) => void;
    let reject!: (e: unknown) => void;
    const promise = new Promise<T>((ok, fail) => {
        resolve = ok;
        reject = fail;
    });
    return { promise, resolve, reject };
}

const bell: IconRef = { pack: "lucide", name: "bell" };
const calendar: IconRef = { pack: "lucide", name: "calendar" };

describe("jobIcons", () => {
    test("fetched icons go into the job; a failed fetch is an error reply under the job's id", async () => {
        const got = await jobIcons(
            4,
            [bell, calendar],
            (i) =>
                i.name === "bell"
                    ? Promise.reject(new Error("no such icon"))
                    : Promise.resolve("<svg/>"),
            () => true,
        );
        expect(got?.icons).toEqual([{ ...calendar, svg: "<svg/>" }]);
        expect(got?.failed).toEqual([
            {
                id: 4,
                channel: "main",
                key: "lucide/bell",
                icon: null,
                error: "cannot load the icon: no such icon",
                markup: [],
                work: [],
            },
        ]);
    });

    test("a job superseded while its fetches were pending gives nothing, not even its failures", async () => {
        let latest = 1;
        const slow = deferred<string>();
        const pending = jobIcons(
            1,
            [bell, calendar],
            (i) => (i.name === "bell" ? Promise.reject(new Error("offline")) : slow.promise),
            (id) => id === latest,
        );
        // job 2 begins (and draws bell) while job 1 still waits on calendar
        latest = 2;
        slow.resolve("<svg/>");
        expect(await pending).toBeNull();
    });
});
