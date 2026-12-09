// Accessible custom dropdown popover: replaces native <select> with a borderless tonal trigger and floating
// listbox that flips within the viewport, supports keyboard navigation, and shows optional right-aligned meta.

import { make } from "./dom.js";
import { glyph } from "./icons.js";

export interface DropdownOption {
    value: string;
    label: string;
    /** Optional right-aligned note (icon count, error). */
    meta?: string;
    /** Optional section label shown when it changes from the previous option. */
    group?: string;
    disabled?: boolean;
}

export interface Dropdown {
    readonly trigger: HTMLButtonElement;
    setOptions(options: DropdownOption[]): void;
    setValue(value: string): void;
    getValue(): string;
    hasEnabled(value: string): boolean;
    /** Updates one option's label/meta in place (e.g. live Selected count). */
    patchOption(value: string, patch: { label?: string; meta?: string }): void;
}

let openClose: (() => void) | null = null;
let seq = 0;

export function createDropdown(
    host: HTMLElement,
    opts: {
        id?: string;
        ariaLabel?: string;
        onChange(value: string): void;
    },
): Dropdown {
    const listId = `dd-list-${++seq}`;
    let options: DropdownOption[] = [];
    let value = "";
    let isOpen = false;
    let activeIdx = -1;

    const trigger = make("button", {
        type: "button",
        className: "dd-trigger",
    });
    if (opts.id) trigger.id = opts.id;
    if (opts.ariaLabel) trigger.setAttribute("aria-label", opts.ariaLabel);
    trigger.setAttribute("aria-haspopup", "listbox");
    trigger.setAttribute("aria-expanded", "false");
    trigger.setAttribute("aria-controls", listId);

    const labelSpan = make("span", { className: "dd-label" });
    const metaSpan = make("span", { className: "dd-trigger-meta", hidden: true });
    const chev = glyph("chev-down", 13);
    chev.classList.add("dd-chev");
    trigger.append(labelSpan, metaSpan, chev);

    host.classList.add("dropdown");
    host.replaceChildren(trigger);

    const menu = make("div", { id: listId, className: "dd-menu", hidden: true });
    menu.setAttribute("role", "listbox");
    if (opts.ariaLabel) menu.setAttribute("aria-label", opts.ariaLabel);

    let itemEls: HTMLButtonElement[] = [];

    const syncTrigger = (): void => {
        const cur = options.find((o) => o.value === value);
        labelSpan.textContent = cur?.label ?? "";
        const m = cur?.meta ?? "";
        metaSpan.hidden = m === "";
        metaSpan.textContent = m;
    };

    const rebuildMenu = (): void => {
        menu.replaceChildren();
        itemEls = [];
        let lastGroup: string | undefined;
        options.forEach((o, i) => {
            if (o.group !== undefined && o.group !== lastGroup) {
                const heading = make("div", { className: "dd-group", textContent: o.group });
                heading.setAttribute("role", "presentation");
                menu.append(heading);
            }
            lastGroup = o.group;

            const btn = make("button", {
                type: "button",
                className: "dd-item",
                disabled: o.disabled === true,
            });
            btn.setAttribute("role", "option");
            const selected = o.value === value;
            btn.setAttribute("aria-selected", String(selected));
            btn.classList.toggle("selected", selected);
            btn.dataset.index = String(i);

            const checkWrap = make("span", { className: "dd-check" });
            if (selected) checkWrap.append(glyph("check", 13));
            const text = make("span", { className: "dd-item-label", textContent: o.label });
            btn.append(checkWrap, text);
            if (o.meta) btn.append(make("span", { className: "dd-item-meta", textContent: o.meta }));

            btn.addEventListener("mouseenter", () => {
                if (!o.disabled) setActive(i, false);
            });
            btn.addEventListener("click", (e) => {
                e.stopPropagation();
                if (o.disabled) return;
                choose(o.value);
            });
            itemEls.push(btn);
            menu.append(btn);
        });
    };

    const setActive = (idx: number, scroll: boolean): void => {
        if (activeIdx >= 0) itemEls[activeIdx]?.classList.remove("active");
        activeIdx = idx;
        const el = itemEls[activeIdx];
        if (el !== undefined) {
            el.classList.add("active");
            if (scroll) el.scrollIntoView({ block: "nearest" });
        }
    };

    const move = (dir: 1 | -1): void => {
        if (options.length === 0) return;
        let idx = activeIdx;
        for (let step = 0; step < options.length; step++) {
            idx = (idx + dir + options.length) % options.length;
            if (!options[idx]?.disabled) {
                setActive(idx, true);
                return;
            }
        }
    };

    const moveEdge = (end: boolean): void => {
        const indices = options.map((_, i) => i);
        if (end) indices.reverse();
        const found = indices.find((i) => !options[i]?.disabled);
        if (found !== undefined) setActive(found, true);
    };

    const position = (): void => {
        const rect = trigger.getBoundingClientRect();
        const gap = 6;
        const margin = 10;
        const minW = Math.max(rect.width, 196);
        const maxW = Math.min(300, window.innerWidth - margin * 2);
        menu.style.minWidth = `${Math.min(minW, maxW)}px`;
        menu.style.maxWidth = `${maxW}px`;

        const spaceBelow = window.innerHeight - rect.bottom - margin;
        const spaceAbove = rect.top - margin;
        const cap = 420;
        const desiredH = Math.min(menu.scrollHeight, cap);
        const above = spaceBelow < desiredH && spaceAbove > spaceBelow;
        const availH = Math.max(120, (above ? spaceAbove : spaceBelow) - gap);
        menu.style.maxHeight = `${Math.min(cap, availH)}px`;

        const menuW = Math.max(menu.offsetWidth, Math.min(minW, maxW));
        let left = rect.left;
        if (left + menuW > window.innerWidth - margin) left = window.innerWidth - margin - menuW;
        if (left < margin) left = margin;
        menu.style.left = `${left}px`;

        if (above) {
            menu.style.top = "";
            menu.style.bottom = `${window.innerHeight - rect.top + gap}px`;
            menu.classList.add("above");
        } else {
            menu.style.bottom = "";
            menu.style.top = `${rect.bottom + gap}px`;
            menu.classList.remove("above");
        }
    };

    const onDocDown = (e: PointerEvent): void => {
        const target = e.target;
        if (target instanceof Node && (trigger.contains(target) || menu.contains(target))) return;
        close(false);
    };
    const onDocKey = (e: KeyboardEvent): void => {
        if (!isOpen) return;
        if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            close(true);
        } else if (e.key === "ArrowDown") {
            e.preventDefault();
            move(1);
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            move(-1);
        } else if (e.key === "Home") {
            e.preventDefault();
            moveEdge(false);
        } else if (e.key === "End") {
            e.preventDefault();
            moveEdge(true);
        } else if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            const chosen = options[activeIdx];
            if (chosen !== undefined && !chosen.disabled) choose(chosen.value);
        } else if (e.key === "Tab") {
            close(false);
        }
    };
    const onViewport = (e: Event): void => {
        if (e.type === "scroll" && e.target instanceof Node && menu.contains(e.target)) return;
        close(false);
    };

    const close = (refocus: boolean): void => {
        if (!isOpen) return;
        isOpen = false;
        menu.hidden = true;
        menu.remove();
        trigger.setAttribute("aria-expanded", "false");
        trigger.classList.remove("open");
        document.removeEventListener("pointerdown", onDocDown, true);
        document.removeEventListener("keydown", onDocKey, true);
        window.removeEventListener("resize", onViewport);
        window.removeEventListener("scroll", onViewport, true);
        if (openClose === closeFromOther) openClose = null;
        if (refocus) trigger.focus();
    };
    const closeFromOther = (): void => close(false);

    const open = (): void => {
        if (isOpen) return;
        if (openClose !== null) openClose();
        openClose = closeFromOther;
        isOpen = true;
        rebuildMenu();
        menu.hidden = false;
        document.body.append(menu);
        position();
        trigger.setAttribute("aria-expanded", "true");
        trigger.classList.add("open");
        const curIdx = options.findIndex((o) => o.value === value && !o.disabled);
        setActive(
            curIdx >= 0 ? curIdx : options.findIndex((o) => !o.disabled),
            true,
        );
        document.addEventListener("pointerdown", onDocDown, true);
        document.addEventListener("keydown", onDocKey, true);
        window.addEventListener("resize", onViewport);
        window.addEventListener("scroll", onViewport, true);
    };

    const choose = (next: string): void => {
        const changed = next !== value;
        value = next;
        syncTrigger();
        close(true);
        if (changed) opts.onChange(next);
    };

    trigger.addEventListener("click", () => {
        if (isOpen) close(false);
        else open();
    });
    trigger.addEventListener("keydown", (e) => {
        if (isOpen) return;
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            open();
        }
    });

    return {
        trigger,
        setOptions(next) {
            options = next.map((o) => ({ ...o }));
            syncTrigger();
            if (isOpen) {
                rebuildMenu();
                position();
            }
        },
        setValue(next) {
            value = next;
            syncTrigger();
            if (isOpen) rebuildMenu();
        },
        getValue: () => value,
        hasEnabled(v) {
            return options.some((o) => o.value === v && !o.disabled);
        },
        patchOption(v, patch) {
            const target = options.find((o) => o.value === v);
            if (target === undefined) return;
            if (patch.label !== undefined) target.label = patch.label;
            if (patch.meta !== undefined) target.meta = patch.meta;
            if (value === v) syncTrigger();
            if (isOpen) rebuildMenu();
        },
    };
}
