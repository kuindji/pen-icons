// One run at a time of the work that writes (mode B, the declaration file), so quick edits never interleave (Node).

export interface SerialRunner {
    /**
     * Runs the task, or, during a run, schedules one more run after it (shared by every call made meanwhile). The
     * promise settles with the first run that started after the call.
     */
    run(): Promise<void>;
}

export function serialRunner(task: () => Promise<void>): SerialRunner {
    let running: Promise<void> | undefined;
    let next: Promise<void> | undefined;

    function start(): Promise<void> {
        const p = (async () => task())();
        running = p;
        const settle = (): void => {
            if (running === p) running = undefined;
        };
        p.then(settle, settle);
        return p;
    }

    return {
        run() {
            const current = running;
            if (current === undefined) return start();
            if (next === undefined) {
                const after = (): Promise<void> => {
                    next = undefined;
                    return start();
                };
                next = current.then(after, after);
            }
            return next;
        },
    };
}
