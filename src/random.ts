// The Pen renderer's PRNG and seed hash, as in BearingKind's render.ts. Math.imul is exact on every engine.

/** mulberry32: a small, fast 32-bit PRNG returning numbers in [0, 1). */
export function mulberry32(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * FNV-1a over the string's UTF-16 code units. render.ts hashes only the first unit of each code point, so seeds that
 * differ in one emoji collide there; on strings without surrogate pairs (BearingKind's ids) the two agree.
 */
export function seedOf(s: string): number {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}
