// Minimal hand-drawn-style UI glyphs (simple geometric strokes, never from any icon pack).

const SVG_NS = "http://www.w3.org/2000/svg";

type GlyphName =
    | "nib"
    | "search"
    | "reroll"
    | "reset"
    | "pin"
    | "copy"
    | "check"
    | "download"
    | "close"
    | "sliders"
    | "sun"
    | "moon"
    | "auto"
    | "chev-left"
    | "chev-right"
    | "chev-down";

const GLYPHS: Record<GlyphName, string> = {
    // subtle fountain pen nib mark for the brand
    nib: '<path d="M12.5 2.5L13.5 3.5L9.5 11.5L3 13L4.5 6.5Z"/><path d="M3 13L7.5 8.5"/><circle cx="8.2" cy="7.8" r="0.9" fill="currentColor" stroke="none"/>',
    search: '<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14"/>',
    reroll: '<path d="M3.5 8A4.5 4.5 0 0 1 11.8 5.6"/><path d="M12.2 3.2V5.8H9.6"/><path d="M12.5 8A4.5 4.5 0 0 1 4.2 10.4"/><path d="M3.8 12.8V10.2H6.4"/>',
    reset: '<path d="M4.2 5.4A5 5 0 1 1 3.5 9.8"/><path d="M3.6 3V5.8H6.4"/>',
    pin: '<path d="M6 3H10L9.4 7L11.5 9.2H4.5L6.6 7Z"/><path d="M8 9.2V13.5"/>',
    copy: '<rect x="5.5" y="5.5" width="7.5" height="7.5" rx="1.4"/><path d="M10.5 5.5V4A1.2 1.2 0 0 0 9.3 2.8H4A1.2 1.2 0 0 0 2.8 4V9.3A1.2 1.2 0 0 0 4 10.5H5.5"/>',
    check: '<path d="M3.5 8.4L6.6 11.4L12.8 4.8"/>',
    download: '<path d="M8 2.8V10.4"/><path d="M5 7.8L8 10.8L11 7.8"/><path d="M3.2 13H12.8"/>',
    close: '<path d="M4 4L12 12"/><path d="M12 4L4 12"/>',
    sliders: '<path d="M2.5 5H13.5"/><circle cx="6" cy="5" r="1.5" fill="var(--sheet, #fff)"/><path d="M2.5 11H13.5"/><circle cx="10.5" cy="11" r="1.5" fill="var(--sheet, #fff)"/>',
    sun: '<circle cx="8" cy="8" r="2.8"/><path d="M8 2V3.3M8 12.7V14M2 8H3.3M12.7 8H14M3.8 3.8L4.7 4.7M11.3 11.3L12.2 12.2M12.2 3.8L11.3 4.7M4.7 11.3L3.8 12.2"/>',
    moon: '<path d="M12.6 9.8A4.8 4.8 0 0 1 6.2 3.4A5.2 5.2 0 1 0 12.6 9.8Z"/>',
    auto: '<circle cx="8" cy="8" r="5"/><path d="M8 3A5 5 0 0 1 8 13Z" fill="currentColor" stroke="none"/>',
    "chev-left": '<path d="M10 3.5L5.5 8L10 12.5"/>',
    "chev-right": '<path d="M6 3.5L10.5 8L6 12.5"/>',
    "chev-down": '<path d="M4.2 6.2L8 10L11.8 6.2"/>',
};

export function glyph(name: GlyphName, size = 15): SVGSVGElement {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", `glyph glyph-${name}`);
    svg.setAttribute("width", String(size));
    svg.setAttribute("height", String(size));
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.6");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    svg.innerHTML = GLYPHS[name];
    return svg;
}

/** Sentence-case display label for a style or setting key (`dry-brush` -> `Dry brush`). */
export function titleize(raw: string): string {
    const spaced = raw.replace(/[-_]+/g, " ");
    return spaced.length === 0 ? "" : `${spaced[0]!.toUpperCase()}${spaced.slice(1)}`;
}
