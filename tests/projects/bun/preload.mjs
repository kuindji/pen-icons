// bun test runs no bundler plugin: every icon the config lists is registered before the tests import them.
import { registerForBunTest } from "pen-icons/bun";

await registerForBunTest({ config: new URL("./pen-icons.config.ts", import.meta.url).pathname });
