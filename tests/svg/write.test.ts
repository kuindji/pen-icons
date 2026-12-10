import { expect, test } from "bun:test";
import { writeSvgNode } from "../../src/svg/write.js";
import { parseSvg } from "../../src/svg/xml.js";

test("written attributes read back to the same values", () => {
    const value = ' A\rB\t<&>"\n ';
    const svg = parseSvg(writeSvgNode({ name: "svg", attrs: { "data-x": value }, children: [] }));
    expect(svg.attrs["data-x"]).toBe(value);
});
