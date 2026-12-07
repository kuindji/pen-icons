import penIcons from "pen-icons/vite";
import { defineConfig } from "vitest/config";

export default defineConfig({
    plugins: [penIcons()],
    test: { include: ["src/**/*.test.mjs"] },
});
