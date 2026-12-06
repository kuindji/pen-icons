// Opening a URL in the user's browser without waiting for it (Node).

import { spawn } from "node:child_process";

/** The platform's opener; the URL is always one untouched argument (no shell). */
export function openerCommand(
    platform: NodeJS.Platform,
    url: string,
): { command: string; args: string[] } {
    if (platform === "darwin") return { command: "open", args: [url] };
    if (platform === "win32")
        return { command: "rundll32", args: ["url.dll,FileProtocolHandler", url] };
    return { command: "xdg-open", args: [url] };
}

/** Starts the opener; true once it has started, false when it cannot be started. */
export function openUrl(url: string, spawnImpl: typeof spawn = spawn): Promise<boolean> {
    const { command, args } = openerCommand(process.platform, url);
    return new Promise((done) => {
        let child;
        try {
            child = spawnImpl(command, args, { shell: false, detached: true, stdio: "ignore" });
        } catch {
            done(false);
            return;
        }
        child.once("spawn", () => {
            child.unref();
            done(true);
        });
        child.once("error", () => done(false));
    });
}
