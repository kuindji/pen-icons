// A mistake in the user's configuration, located by its key path (`settings.hatch.angle`).

export class ConfigError extends Error {
    readonly path: string;

    constructor(path: string, message: string) {
        super(`${path}: ${message}`);
        this.name = "ConfigError";
        this.path = path;
    }
}
