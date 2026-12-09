// What the page says about a caught value.

/** The error's message, or the value as text. */
export const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** The HTTP status an API failure carries (api.ts's ApiFailure), if any. */
export function statusOf(e: unknown): number | undefined {
    const s: unknown =
        typeof e === "object" && e !== null ? (e as { status?: unknown }).status : undefined;
    return typeof s === "number" ? s : undefined;
}
