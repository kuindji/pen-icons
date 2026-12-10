// The first-visit dialog: what the page is and the licence terms. OK accepts them and sets a cookie, so the dialog
// does not come back; until then it cannot be dismissed any other way.

/** Bump the value when the terms change, so everyone is asked again. */
const COOKIE = "pen-icons-terms";
const ACCEPTED = "1";
/** About a year: browsers cap cookies at 400 days. */
const MAX_AGE = 400 * 24 * 60 * 60;

function accepted(): boolean {
    return document.cookie.split(";").some((c) => c.trim() === `${COOKIE}=${ACCEPTED}`);
}

function accept(): void {
    const secure = location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${COOKIE}=${ACCEPTED}; Max-Age=${MAX_AGE}; Path=/; SameSite=Lax${secure}`;
}

/** Opens `dialog` (modal) unless the terms were accepted before. */
export function showIntro(dialog: HTMLDialogElement): void {
    if (accepted()) return;
    let done = false;
    // Escape asks to cancel: refused. Some browsers close anyway after repeated presses: it opens again.
    dialog.addEventListener("cancel", (e) => e.preventDefault());
    dialog.addEventListener("close", () => {
        if (!done) dialog.showModal();
    });
    dialog.querySelector("form")?.addEventListener("submit", () => {
        done = true;
        accept();
    });
    dialog.showModal();
}
