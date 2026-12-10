// The config every test project builds with (copied to each project's root).

export default {
    seed: "projects",
    sizes: [16, 24],
    icons: { lucide: ["calendar"], "tabler-filled": ["heart"], custom: ["ring"] },
    custom: { dir: "./custom" },
    // every project builds animated components; `calendarAnimated` renders one playing
    animate: {},
};
