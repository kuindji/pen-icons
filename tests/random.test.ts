import { expect, test } from "bun:test";
import { seedOf } from "../src/random.js";

test("seeds differing only in a character outside the BMP hash differently", () => {
    expect(seedOf("😀/lucide/calendar")).not.toBe(seedOf("😁/lucide/calendar"));
});

test("ASCII seeds hash as BearingKind's FNV-1a does", () => {
    expect(seedOf("")).toBe(2166136261);
    expect(seedOf("a")).toBe(0xe40c292c);
});
