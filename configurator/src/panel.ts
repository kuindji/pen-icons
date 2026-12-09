// The settings rail: style matrix, dynamic sliders from STYLE_SETTINGS (grouped by path head), seed with reroll,
// sizes, compare and pin. Reports each change as a new payload; `show` syncs controls from a payload.

import {
    resolveStyle,
    STYLE_NAMES,
    STYLE_SETTINGS,
    type StyleName,
    type TunePayload,
} from "../../src/index.js";
import type { Compare } from "./state.js";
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
import { make } from "./dom.js";
import { createDropdown, type DropdownOption } from "./dropdown.js";
import { glyph, titleize } from "./icons.js";

export interface PanelHooks {
    /** A new payload from the panel. */
    change(payload: TunePayload): void;
    /** A new compare column. */
    compare(c: Compare): void;
}

export interface Panel {
    /**
     * Puts `payload`'s values and the compare into the controls. A field being typed in is left alone, unless
     * `replaced` (the state came from a link or the file): then every field shows it.
     */
    show(payload: TunePayload, compare: Compare, replaced?: boolean): void;
}

interface Row {
    control: Control;
    defaultValue: number;
    row: HTMLElement;
    label: HTMLLabelElement;
    slider: HTMLInputElement;
    number: HTMLInputElement;
}

/** The payload with `sizes` set, or without the key when unsized. */
function withSizes(p: TunePayload, sizes: number[] | undefined): TunePayload {
    const { sizes: _, ...rest } = p;
    return sizes === undefined ? rest : { ...rest, sizes };
}

const sizesText = (sizes: number[] | undefined): string => (sizes ?? []).join(", ");

function setSliderFill(slider: HTMLInputElement, control: Control, value: number): void {
    const span = control.max - control.min;
    const pct = span <= 0 ? 0 : Math.min(100, Math.max(0, ((value - control.min) / span) * 100));
    slider.style.setProperty("--pct", `${pct}%`);
}

export function createPanel(root: HTMLElement, hooks: PanelHooks): Panel {
    let payload: TunePayload | null = null;
    let rows: Row[] = [];
    let builtFor: StyleName | null = null;
    /** The number input being typed in (until its change event), which `show` leaves alone. */
    let typing: HTMLInputElement | null = null;

    // ---- style picker (12 styles, 1 click each)
    const styleHead = make("div", { className: "section-head" });
    const styleTitle = make("h3", { className: "section-title", textContent: "Style" });
    const reset = make("button", { type: "button", className: "text-btn", textContent: "Reset" });
    reset.prepend(glyph("reset", 13));
    reset.title = "Reset style parameters to defaults";
    styleHead.append(styleTitle, reset);

    const styleGrid = make("div", { className: "style-grid" });
    styleGrid.setAttribute("role", "group");
    styleGrid.setAttribute("aria-label", "Style");
    const styleButtons = new Map<StyleName, HTMLButtonElement>();
    for (const name of STYLE_NAMES) {
        const btn = make("button", {
            type: "button",
            className: "style-chip",
            textContent: titleize(name),
        });
        btn.dataset.style = name;
        btn.setAttribute("aria-pressed", "false");
        btn.addEventListener("click", () => {
            if (payload === null || name === payload.style) return;
            emit({ ...payload, style: name, settings: resolveStyle(name, undefined).settings });
        });
        styleButtons.set(name, btn);
        styleGrid.append(btn);
    }

    const settingsBox = make("div", { className: "settings" });

    // ---- document / comparison controls
    const metaBox = make("div", { className: "meta-fields" });
    const seed = make("input", { id: "seed", type: "text", spellcheck: false });
    const reroll = make("button", { type: "button", className: "icon-btn" });
    reroll.append(glyph("reroll", 14));
    reroll.setAttribute("aria-label", "New seed");
    reroll.title = "New random seed";

    const sizes = make("input", {
        id: "sizes",
        type: "text",
        placeholder: "Unsized",
        spellcheck: false,
    });
    const sizesError = make("span", { className: "field-error", hidden: true });

    const compareHost = make("div", { className: "compare-host" });
    let pinned: Compare | null = null;
    const compareDropdown = createDropdown(compareHost, {
        id: "compare",
        ariaLabel: "Compare with",
        onChange(v) {
            if (v === "none" || v === "defaults") hooks.compare({ kind: v });
            else if (v === "pinned" && pinned !== null) hooks.compare(pinned);
            else {
                const style = STYLE_NAMES.find((n) => `style:${n}` === v);
                if (style !== undefined) hooks.compare({ kind: "style", style });
            }
        },
    });
    const pin = make("button", { type: "button", className: "small-btn ghost-btn", textContent: "Pin" });
    pin.prepend(glyph("pin", 13));
    pin.title = "Pin current settings to compare while tuning";

    const field = (label: string, forId: string, ...children: HTMLElement[]): HTMLElement => {
        const box = make("div", { className: "field" });
        const inputWrap = make("div", { className: "field-control" });
        inputWrap.append(...children);
        box.append(make("label", { textContent: label, htmlFor: forId }), inputWrap);
        return box;
    };

    const sizesField = field("Sizes", "sizes", sizes);
    sizesField.append(sizesError);
    metaBox.append(
        field("Seed", "seed", seed, reroll),
        sizesField,
        field("Compare", "compare", compareHost, pin),
    );

    root.replaceChildren(styleHead, styleGrid, settingsBox, metaBox);

    const emit = (next: TunePayload): void => {
        payload = next;
        hooks.change(next);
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
        const defaults = STYLE_SETTINGS[style].defaults;
        let group: string | null = null;
        for (const control of controlsFor(STYLE_SETTINGS[style])) {
            const at = control.path.indexOf(".");
            const head = at < 0 ? null : control.path.slice(0, at);
            if (head !== group && head !== null)
                settingsBox.append(make("h4", { className: "group-label", textContent: titleize(head) }));
            group = head;
            const defaultValue = valueAt(defaults, control.path);
            const common = {
                min: String(control.min),
                max: String(control.max),
                step: String(control.step),
            };
            const id = `setting-${control.path.replace(/\./g, "-")}`;
            const label = make("label", {
                className: "param-label",
                textContent: titleize(control.label),
                htmlFor: id,
            });
            const slider = make("input", { type: "range", id, ...common });
            const number = make("input", { type: "number", className: "number", ...common });
            number.setAttribute("aria-label", titleize(control.label));

            // double-click label resets this one parameter to default
            label.addEventListener("dblclick", (e) => {
                e.preventDefault();
                setValue(control.path, defaultValue);
            });
            slider.addEventListener("input", () => {
                const v = snapValue(control, slider.valueAsNumber);
                setSliderFill(slider, control, v);
                setValue(control.path, v);
            });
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
            row.append(label, slider, number);
            settingsBox.append(row);
            rows.push({ control, defaultValue, row, label, slider, number });
        }
    }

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
    pin.addEventListener("click", () => {
        if (payload !== null) hooks.compare({ kind: "pinned", settings: payload.settings });
    });

    /** The compare options for `style`: off, its defaults, the pin when there is one, each other style. */
    const compareOptions = (style: StyleName, compare: Compare): void => {
        pinned = compare.kind === "pinned" ? compare : null;
        const options: DropdownOption[] = [
            { value: "none", label: "Off" },
            { value: "defaults", label: `${titleize(style)} defaults` },
        ];
        if (pinned !== null) options.push({ value: "pinned", label: "Pinned" });
        for (const name of STYLE_NAMES)
            if (name !== style)
                options.push({
                    value: `style:${name}`,
                    label: `${titleize(name)} defaults`,
                    group: "Other styles",
                });
        compareDropdown.setOptions(options);
        compareDropdown.setValue(compare.kind === "style" ? `style:${compare.style}` : compare.kind);
        pin.classList.toggle("active", compare.kind === "pinned");
    };

    reset.addEventListener("click", () => {
        if (payload !== null)
            emit({ ...payload, settings: resolveStyle(payload.style, undefined).settings });
    });

    return {
        show(p, compare, replaced = false) {
            payload = p;
            if (replaced) typing = null;
            compareOptions(p.style, compare);
            if (builtFor !== p.style) build(p.style);
            for (const [name, btn] of styleButtons) {
                const active = name === p.style;
                btn.classList.toggle("active", active);
                btn.setAttribute("aria-pressed", String(active));
            }
            let anyModified = false;
            for (const { control, defaultValue, row, label, slider, number } of rows) {
                const num = valueAt(p.settings, control.path);
                const v = String(num);
                const modified = num !== defaultValue;
                if (modified) anyModified = true;
                row.classList.toggle("modified", modified);
                label.title = modified ? `Double-click to reset (${defaultValue})` : "";
                if (slider.value !== v) slider.value = v;
                setSliderFill(slider, control, num);
                if (typing !== number && number.value !== v) number.value = v;
            }
            reset.disabled = !anyModified;
            if (replaced || document.activeElement !== seed) seed.value = p.seed;
            if (replaced || document.activeElement !== sizes) {
                sizes.value = sizesText(p.sizes);
                sizesError.hidden = true;
                sizes.removeAttribute("aria-invalid");
            }
        },
    };
}
