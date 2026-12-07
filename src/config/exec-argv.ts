// The Node options a worker thread started from a file gets.

/**
 * The process's Node options for a worker started from a file, without `--input-type` (`node --input-type=module -e
 * …`), which such a worker rejects before its first line runs.
 */
export function workerExecArgv(execArgv: readonly string[] = process.execArgv): string[] {
    const out: string[] = [];
    for (let i = 0; i < execArgv.length; i++) {
        const arg = execArgv[i] ?? "";
        if (arg === "--input-type") i++;
        else if (!arg.startsWith("--input-type=")) out.push(arg);
    }
    return out;
}
