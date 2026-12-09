// The settings panel: style, one slider and number per setting (grouped by the path's first segment), seed with
// reroll, sizes, reset. It reports each change as a new payload; `show` puts a payload's values into the controls.

import {
    resolveStyle,
    STYLE_NAMES,
    STYLE_SETTINGS,
    type StyleName,
    type TunePayload,
} from "../../src/index.js";
import {
    type Control,
    clampValue,
    controlsFor,
    newSeed,
    parseSizes,
    snapValue,
    valueAt,
    withValue,
} from "./controls.js";

export interface PanelHooks {
    /** A new payload from the panel; `styleChanged` when the style itself changed. */
    change(payload: TunePayload, o: { styleChanged: boolean }): void;
}

export interface Panel {
    /** Puts `payload`'s values into the controls (a field being typed in is left alone). */
    show(payload: TunePayload): void;
}

interface Row {
    control: Control;
    slider: HTMLInputElement;
    number: HTMLInputElement;
}

const make = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    props: Partial<HTMLElementTagNameMap[K]> = {},
): HTMLElementTagNameMap[K] => Object.assign(document.createElement(tag), props);

/** The payload with `sizes` set, or without the key when unsized. */
function withSizes(p: TunePayload, sizes: number[] | undefined): TunePayload {
    const { sizes: _, ...rest } = p;
    return sizes === undefined ? rest : { ...rest, sizes };
}

const sizesText = (sizes: number[] | undefined): string => (sizes ?? []).join(", ");

export function createPanel(root: HTMLElement, hooks: PanelHooks): Panel {
    let payload: TunePayload | null = null;
    let rows: Row[] = [];
    let builtFor: StyleName | null = null;
    /** The number input being typed in (until its change event), which `show` leaves alone. */
    let typing: HTMLInputElement | null = null;

    const styleSelect = make("select", { id: "style" });
    for (const name of STYLE_NAMES)
        styleSelect.append(make("option", { value: name, textContent: name }));
    const settingsBox = make("div", { className: "settings" });
    const seed = make("input", { id: "seed", type: "text", spellcheck: false });
    const reroll = make("button", { type: "button", textContent: "new seed" });
    const sizes = make("input", {
        id: "sizes",
        type: "text",
        placeholder: "unsized",
        spellcheck: false,
    });
    const sizesError = make("span", { className: "field-error", hidden: true });
    const reset = make("button", { type: "button", textContent: "reset to defaults" });

    const field = (label: string, ...children: HTMLElement[]): HTMLElement => {
        const box = make("div", { className: "field" });
        const id = children[0]?.id ?? "";
        box.append(make("label", { textContent: label, htmlFor: id }), ...children);
        return box;
    };
    root.replaceChildren(
        field("Style", styleSelect),
        settingsBox,
        field("Seed", seed, reroll),
        field("Sizes", sizes, sizesError),
        reset,
    );

    const emit = (next: TunePayload, styleChanged = false): void => {
        payload = next;
        hooks.change(next, { styleChanged });
    };

    const setValue = (path: string, value: number): void => {
        if (payload === null || Number.isNaN(value)) return;
        if (valueAt(payload.settings, path) === value) return;
        emit({ ...payload, settings: withValue(payload.settings, path, value) });
    };

    function build(style: StyleName): void {
        builtFor = style;
        rows = [];
        settingsBox.replaceChildren();
        let group: string | null = null;
        for (const control of controlsFor(STYLE_SETTINGS[style])) {
            const at = control.path.indexOf(".");
            const head = at < 0 ? null : control.path.slice(0, at);
            if (head !== group && head !== null)
                settingsBox.append(make("h3", { className: "group", textContent: head }));
            group = head;
            const common = {
                min: String(control.min),
                max: String(control.max),
                step: String(control.step),
            };
            const id = `setting-${control.path.replace(/\./g, "-")}`;
            const slider = make("input", { type: "range", id, ...common });
            const number = make("input", { type: "number", className: "number", ...common });
            number.setAttribute("aria-label", control.label);
            slider.addEventListener("input", () =>
                setValue(control.path, snapValue(control, slider.valueAsNumber)),
            );
            // while typing, only values in range count; on commit the value is clamped and shown
            number.addEventListener("input", () => {
                typing = number;
                const v = number.valueAsNumber;
                if (v >= control.min && v <= control.max)
                    setValue(control.path, clampValue(control, v));
            });
            number.addEventListener("change", () => {
                typing = null;
                const v = clampValue(control, number.valueAsNumber);
                if (!Number.isNaN(v)) setValue(control.path, v);
                if (payload !== null)
                    number.value = String(valueAt(payload.settings, control.path));
            });
            const row = make("div", { className: "row" });
            row.append(make("label", { textContent: control.label, htmlFor: id }), slider, number);
            settingsBox.append(row);
            rows.push({ control, slider, number });
        }
    }

    styleSelect.addEventListener("change", () => {
        if (payload === null) return;
        const style = STYLE_NAMES.find((n) => n === styleSelect.value);
        if (style === undefined || style === payload.style) return;
        emit({ ...payload, style, settings: resolveStyle(style, undefined).settings }, true);
    });
    seed.addEventListener("input", () => {
        if (payload !== null && seed.value !== payload.seed) emit({ ...payload, seed: seed.value });
    });
    reroll.addEventListener("click", () => {
        if (payload !== null) emit({ ...payload, seed: newSeed() });
    });
    sizes.addEventListener("input", () => {
        const parsed = parseSizes(sizes.value);
        sizesError.hidden = parsed.error === null;
        sizesError.textContent = parsed.error ?? "";
        sizes.setAttribute("aria-invalid", String(parsed.error !== null));
        // an error keeps the last valid sizes
        if (payload === null || parsed.error !== null) return;
        if (sizesText(parsed.sizes) !== sizesText(payload.sizes))
            emit(withSizes(payload, parsed.sizes));
    });
    reset.addEventListener("click", () => {
        if (payload !== null)
            emit({ ...payload, settings: resolveStyle(payload.style, undefined).settings });
    });

    return {
        show(p) {
            payload = p;
            if (builtFor !== p.style) build(p.style);
            styleSelect.value = p.style;
            for (const { control, slider, number } of rows) {
                const v = String(valueAt(p.settings, control.path));
                if (slider.value !== v) slider.value = v;
                if (typing !== number && number.value !== v) number.value = v;
            }
            if (document.activeElement !== seed) seed.value = p.seed;
            if (document.activeElement !== sizes) {
                sizes.value = sizesText(p.sizes);
                sizesError.hidden = true;
                sizes.removeAttribute("aria-invalid");
            }
        },
    };
}
