// How far a drawing is toward its small form: in full at 16 px and below, none from 20 px or without a size.

const SMALL_SIZE = 16;
const FULL_SIZE = 20;

/** 1 at 16 px and below, 0 at 20 px and above and for a drawing without a size, linear between. */
export function smallness(size: number | undefined): number {
    if (size === undefined || size >= FULL_SIZE) return 0;
    if (size <= SMALL_SIZE) return 1;
    return (FULL_SIZE - size) / (FULL_SIZE - SMALL_SIZE);
}

/** On/off changes apply at 16 px and below. */
export function isSmall(size: number | undefined): boolean {
    return size !== undefined && size <= SMALL_SIZE;
}

/** The full value moved toward the small one by `t` (a `smallness`). */
export function lerp(full: number, small: number, t: number): number {
    return full + (small - full) * t;
}
