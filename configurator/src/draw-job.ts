// What the page asks the drawing worker for, what it answers, and the one pure step between them.

import {
    type AnimateSettings,
    type DrawnIcon,
    drawIcon,
    drawRequestFor,
    type IconOverride,
    type PackId,
    type ResolvedConfig,
    resolveConfig,
    type StyleName,
} from "../../src/index.js";

/** The page's two drawing channels; downloads use their own worker. */
export type Channel = "main" | "compare";

export const CHANNELS: readonly Channel[] = ["main", "compare"];

export interface DrawJob {
    id: number;
    channel: Channel;
    style: StyleName;
    settings: unknown;
    seed: string;
    sizes?: number[];
    /** The config's `out.idPrefix`; each icon and size extends it as `generate` does. */
    idPrefix: string;
    overrides: Record<string, IconOverride>;
    /** The config's `animate`: both channels draw with the page's. */
    animate?: AnimateSettings;
    icons: { pack: PackId; name: string; svg: string }[];
}

export type DrawReply =
    | {
          id: number;
          channel: Channel;
          /** `<pack>/<name>`. */
          key: string;
          icon: DrawnIcon | null;
          error: string | null;
          /** Each drawing's markup checked against the budget: the animated body when there is one, else the body. */
          markup: number[];
          /** Each drawing's work, as the style estimates it. */
          work: number[];
      }
    | { id: number; channel: Channel; done: true }
    /** The worker took the job off its queue; the scheduler may post the channel's next one. */
    | { id: number; channel: Channel; ack: true };

/** A reply that carries one icon's drawing (or its error). */
export type Drawn = Extract<DrawReply, { key: string }>;

/** The raw config a job stands for: only the defined fields, so no `sizes` key when unsized. */
export function jobConfigInput(job: Omit<DrawJob, "id">): Record<string, unknown> {
    const raw: Record<string, unknown> = {
        style: job.style,
        settings: job.settings,
        seed: job.seed,
        overrides: job.overrides,
        out: { idPrefix: job.idPrefix },
    };
    if (job.sizes !== undefined) raw.sizes = job.sizes;
    if (job.animate !== undefined) raw.animate = job.animate;
    return raw;
}

const resolved = new WeakMap<object, ResolvedConfig>();

/** The job's config, resolved once per job object. */
export function jobConfig(job: Omit<DrawJob, "id">): ResolvedConfig {
    let c = resolved.get(job);
    if (c === undefined) {
        c = resolveConfig(jobConfigInput(job));
        resolved.set(job, c);
    }
    return c;
}

/** What the worker sends for `job.icons[index]`: the drawing as `generate` makes it, or the error's message. */
export function drawOne(job: DrawJob, index: number): Drawn {
    const icon = job.icons[index];
    if (icon === undefined) throw new RangeError(`job ${job.id} has no icon ${index}`);
    const key = `${icon.pack}/${icon.name}`;
    const work: number[] = [];
    try {
        const req = drawRequestFor(jobConfig(job), icon.pack, icon.name, icon.svg);
        req.onWork = (_size, w) => work.push(w);
        const drawn = drawIcon(req);
        return {
            id: job.id,
            channel: job.channel,
            key,
            icon: drawn,
            error: null,
            markup: drawn.drawings.map((d) => (d.animated ?? d.body).length),
            work,
        };
    } catch (e) {
        return {
            id: job.id,
            channel: job.channel,
            key,
            icon: null,
            error: e instanceof Error ? e.message : String(e),
            markup: [],
            work,
        };
    }
}
