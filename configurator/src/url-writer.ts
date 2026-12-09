// Writes the fragment into the address bar, coalesced: browsers limit history calls (Safari throws past its quota),
// so a slider drag or typing writes once after a pause, an unchanged hash is never written, and a refused write
// never stops the page.

export const URL_WRITE_DELAY = 250;

export interface UrlWriter {
    /** The hash the page's state stands for now; written after the delay unless it is already there. */
    set(hash: string): void;
    /** Writes a waiting hash now (before the page goes away). */
    flush(): void;
    /** Marks `hash` as already in the address bar (the page read it from there). */
    known(hash: string): void;
}

export function createUrlWriter(
    write: (hash: string) => void,
    later: (fn: () => void, ms: number) => void,
): UrlWriter {
    let written: string | null = null;
    let wanted: string | null = null;
    let timer = false;
    const flush = (): void => {
        timer = false;
        const hash = wanted;
        wanted = null;
        if (hash === null || hash === written) return;
        try {
            write(hash);
            written = hash;
        } catch {
            // refused (history quota): the next change tries again
        }
    };
    return {
        set(hash) {
            wanted = hash;
            if (hash === written || timer) return;
            timer = true;
            later(flush, URL_WRITE_DELAY);
        },
        flush,
        known(hash) {
            written = hash;
        },
    };
}
