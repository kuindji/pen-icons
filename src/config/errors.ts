// A mistake in the user's configuration, located by its key path (`settings.hatch.angle`).

export class ConfigError extends Error {
    /** The key path; "" for the config as a whole (a file that cannot be found or loaded). */
    readonly path: string;
    /** The message without the path. */
    readonly reason: string;
    /**
     * The local files the config file had imported before this error (absolute), so a watcher can tell when a fix
     * may have happened; empty when the error is not about a loaded config file.
     */
    readonly dependencies: readonly string[];

    constructor(path: string, reason: string, dependencies: readonly string[] = []) {
        super(path === "" ? reason : `${path}: ${reason}`);
        this.name = "ConfigError";
        this.path = path;
        this.reason = reason;
        this.dependencies = dependencies;
    }
}
