import { describe, expect, test } from "bun:test";
import { outputClashes } from "../../src/index.js";

const long = "a".repeat(300);
const wanted = [
    { pack: "lucide", name: "foo-bar" },
    { pack: "lucide", name: "foo_bar" },
    { pack: "custom", name: "fooBar" },
    { pack: "custom", name: "foobar" },
    { pack: "tabler", name: long },
];
const COMPONENT: [string, string][] = [
    ["lucide/foo-bar", "its component name collides with lucide/foo_bar"],
    ["lucide/foo_bar", "its component name collides with lucide/foo-bar"],
];
const CASE: [string, string][] = [
    ["custom/fooBar", "its file names collide (differing only in case) with custom/foobar"],
    ["custom/foobar", "its file names collide (differing only in case) with custom/fooBar"],
];
const tooLong = (suffix: string): [string, string] => [
    `tabler/${long}`,
    `its file name ${long}${suffix} is longer than 255 bytes`,
];

describe("outputClashes", () => {
    test("svg only: file names that differ in case, and names too long", () => {
        const o = { targets: ["svg"] as const, sizes: undefined, components: false };
        expect([...outputClashes(wanted, o)]).toEqual([...CASE, tooLong(".svg")]);
    });

    test("component names clash for component targets, or when asked", () => {
        expect([
            ...outputClashes(wanted, { targets: ["react"], sizes: undefined, components: false }),
        ]).toEqual([...COMPONENT, ...CASE, tooLong(".tsx")]);
        expect([
            ...outputClashes(wanted, { targets: ["svg"], sizes: undefined, components: true }),
        ]).toEqual([...COMPONENT, ...CASE, tooLong(".svg")]);
        expect([
            ...outputClashes(wanted, { targets: undefined, sizes: undefined, components: true }),
        ]).toEqual(COMPONENT);
        expect(
            outputClashes(wanted, { targets: undefined, sizes: undefined, components: false }).size,
        ).toBe(0);
    });

    test("several clashes join with a semicolon", () => {
        const three = [
            { pack: "lucide", name: "Foo-bar" },
            { pack: "lucide", name: "foo-bar" },
            { pack: "lucide", name: "foo_bar" },
        ];
        expect([
            ...outputClashes(three, { targets: ["react"], sizes: undefined, components: false }),
        ]).toEqual([
            [
                "lucide/Foo-bar",
                "its file names collide (differing only in case) with lucide/foo-bar; its component name collides with lucide/foo-bar, lucide/foo_bar",
            ],
            [
                "lucide/foo-bar",
                "its file names collide (differing only in case) with lucide/Foo-bar; its component name collides with lucide/Foo-bar, lucide/foo_bar",
            ],
            ["lucide/foo_bar", "its component name collides with lucide/Foo-bar, lucide/foo-bar"],
        ]);
    });

    test("a smaller size's file name counts", () => {
        const name = "a".repeat(250);
        expect([
            ...outputClashes([{ pack: "lucide", name }], {
                targets: ["svg"],
                sizes: [16, 24],
                components: false,
            }),
        ]).toEqual([[`lucide/${name}`, `its file name ${name}.16.svg is longer than 255 bytes`]]);
    });
});
