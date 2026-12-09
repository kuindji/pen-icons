// The page's colour scheme: the system's, or light or dark as the toggle chose (kept in localStorage).

export const SCHEMES = ["system", "light", "dark"] as const;
export type Scheme = (typeof SCHEMES)[number];

const KEY = "pen-icons-scheme";

export const nextScheme = (s: Scheme): Scheme =>
    SCHEMES[(SCHEMES.indexOf(s) + 1) % SCHEMES.length] ?? "system";

export const readScheme = (stored: string | null): Scheme =>
    SCHEMES.find((s) => s === stored) ?? "system";

export const schemeLabel = (s: Scheme): string => `Theme: ${s}`;

/** Sets `data-scheme` on the root (none for the system's) and keeps the choice. */
export function applyScheme(s: Scheme, remember: boolean): void {
    if (s === "system") delete document.documentElement.dataset.scheme;
    else document.documentElement.dataset.scheme = s;
    if (!remember) return;
    try {
        localStorage.setItem(KEY, s);
    } catch {
        // private mode: the choice lasts as long as the page
    }
}

export function storedScheme(): Scheme {
    try {
        return readScheme(localStorage.getItem(KEY));
    } catch {
        return "system";
    }
}
