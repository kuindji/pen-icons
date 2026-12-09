// The background tile's marks: abstract pen marks written here as 24-unit SVGs (hatching patches, scribbles, short
// wobbly strokes, ink dots). No icon shapes: scripts/configurator-tiles.ts draws each with Pen and lays out the tile.

const mark = (body: string): string =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const TILE_MARKS: { name: string; svg: string }[] = [
    // a hatched blot
    {
        name: "patch",
        svg: mark(
            '<path d="M5 9c2-4 9-5 13-2s2 8-1 10-10 2-12-1-2-4 0-7z" fill="currentColor" stroke="none"/>',
        ),
    },
    // a hatched slab
    {
        name: "slab",
        svg: mark(
            '<rect x="6" y="8" width="12" height="8" rx="2" fill="currentColor" stroke="none"/>',
        ),
    },
    // a zigzag scribble
    { name: "zigzag", svg: mark('<path d="M3 15l3-6 3 6 3-6 3 6 3-6 3 6"/>') },
    // a looping scribble
    { name: "loops", svg: mark('<path d="M3 15c1-5 5-6 5-2s-3 4-1 1 5-6 6-2-2 5 0 2 5-6 7-2"/>') },
    // short strokes, as when trying a pen
    { name: "strokes", svg: mark('<path d="M5 8h8M8 12.5h10M4 17h7"/>') },
    // a row of slanted ticks
    { name: "ticks", svg: mark('<path d="M7 7l-2 9M11 7l-2 9M15 7l-2 9M19 7l-2 9"/>') },
    // ink dots
    {
        name: "dots",
        svg: mark(
            '<g fill="currentColor" stroke="none"><circle cx="7" cy="8" r="1.6"/><circle cx="13" cy="6" r="1.1"/><circle cx="16" cy="12" r="1.8"/><circle cx="9" cy="15" r="1.2"/><circle cx="14" cy="18" r="1"/></g>',
        ),
    },
    // a loose spiral
    {
        name: "spiral",
        svg: mark('<path d="M12 12c1-1 3 0 2 2s-5 1-5-2 4-5 7-3 3 7-1 8-9-1-9-5"/>'),
    },
    // a single arc
    { name: "arc", svg: mark('<path d="M4 17c3-9 13-9 16 0"/>') },
];
