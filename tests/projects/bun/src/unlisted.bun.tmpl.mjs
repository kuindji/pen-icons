// Under bun test: an icon the config does not list is not registered, so Bun cannot resolve it.
import { expect, test } from "bun:test";

test("an unlisted icon fails with Bun's resolution error", async () => {
    let error;
    try {
        await import("pen-icons/react/lucide/bell");
    } catch (e) {
        error = e;
    }
    // the bun export condition maps the import to a file that does not exist
    expect(String(error)).toContain("Cannot find package 'pen-icons'");
});
