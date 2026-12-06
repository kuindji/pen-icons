// A mistake in the user's configuration, located by its key path (`settings.hatch.angle`).

export class ConfigError extends Error {
    /** The key path; "" for the config as a whole (a file that cannot be found or loaded). */
    readonly path: string;
    /** The message without the path. */
    readonly reason: string;

    constructor(path: string, reason: string) {
        super(path === "" ? reason : `${path}: ${reason}`);
        this.name = "ConfigError";
        this.path = path;
        this.reason = reason;
    }
}
