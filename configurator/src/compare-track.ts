// The compare column's bookkeeping on the page: which compare job is the latest, and whether the last one sent
// still stands (same icons, style, seed and sizes, every SVG fetched), so an unchanged compare is not drawn again.

export interface CompareTrack {
    /** Whether a compare job with signature `sig` must be begun (nothing complete for it stands). */
    needs(sig: string): boolean;
    /** `id` (from the scheduler's begin) is now the compare channel's latest job. */
    begun(id: number): void;
    isLatest(id: number): boolean;
    /** The latest id, for dimming older drawings; 0 before any. */
    latest(): number;
    /** Job `id` was posted for `sig`; `complete` when every icon's SVG was in it. */
    sent(id: number, sig: string, complete: boolean): void;
    /** Compare turned off (the scheduler cancelled the channel): no job is the latest, nothing stands. */
    off(): void;
}

export function createCompareTrack(): CompareTrack {
    let latest = 0;
    let off = false;
    let stands: { id: number; sig: string } | null = null;
    return {
        needs(sig) {
            return off || stands === null || stands.sig !== sig || stands.id !== latest;
        },
        begun(id) {
            latest = id;
            off = false;
        },
        isLatest(id) {
            return !off && id === latest;
        },
        latest() {
            return latest;
        },
        sent(id, sig, complete) {
            stands = complete && id === latest && !off ? { id, sig } : null;
        },
        off() {
            off = true;
            stands = null;
        },
    };
}
