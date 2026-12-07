// One run at a time of the work that writes (mode B, the declaration file), so quick edits never interleave (Node).

export interface SerialRunner {
    /**
     * Runs the task, or, during a run, schedules one more run after it (shared by every call made meanwhile). The
     * promise settles with the first run that started after the call.
     */
    run(): Promise<void>;
}

export function serialRunner(task: () => Promise<void>): SerialRunner {
    let running = false;
    let pending: { promise: Promise<void>; resolve(): void; reject(e: unknown): void } | undefined;

    function start(): Promise<void> {
        running = true;
        const p = (async () => task())();
        // runs before any callback a caller attaches to `p`: the next run (or idleness) is decided first
        const done = (): void => {
            const next = pending;
            if (next === undefined) {
                running = false;
                return;
            }
            pending = undefined;
            start().then(next.resolve, next.reject);
        };
        p.then(done, done);
        return p;
    }

    return {
        run() {
            if (!running) return start();
            if (pending === undefined) {
                let resolve!: () => void;
                let reject!: (e: unknown) => void;
                const promise = new Promise<void>((res, rej) => {
                    resolve = res;
                    reject = rej;
                });
                pending = { promise, resolve, reject };
            }
            return pending.promise;
        },
    };
}
