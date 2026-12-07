# Taskflow icon inventory (section 7)

Every name in Taskflow's `PEN_ICON_MANIFEST` (`scripts/pen-icons/manifest.ts`),
compared with `lucide-static` 1.88.0 on a scratch sheet (today's drawing,
Lucide's, and the two overlaid). Folder is where BearingKind keeps the
drawing: `taskflow/` drawings were made for Taskflow after the Lucide icon in
BearingKind's `taskflow-art.ts`; top-level and `journal/` drawings are
BearingKind's own, reused for a Lucide site.

| Taskflow | Folder | Lucide | Reason |
|---|---|---|---|
| agent-antigravity | taskflow | custom | agent logo |
| agent-claude | taskflow | custom | agent logo |
| agent-codex | taskflow | custom | agent logo |
| agent-kimi | taskflow | custom | agent logo |
| agent-opencode | taskflow | custom | agent logo |
| agent-pi | taskflow | custom | agent logo |
| archive | taskflow | archive | drawn after `lucide:Archive`; same geometry |
| arrow | top | arrow-right | own drawing; same geometry as Lucide's |
| arrow-down-to-line | taskflow | arrow-down-to-line | drawn after Lucide; same geometry |
| arrow-up-from-line | taskflow | arrow-up-from-line | drawn after Lucide; same geometry |
| bell | taskflow | bell | drawn after Lucide; same geometry |
| case-sensitive | taskflow | case-sensitive | drawn after Lucide; same letters, own proportions |
| check | top | check | own drawing; same geometry as Lucide's |
| chevron | top | chevron-right | own drawing; same geometry (turned for down/up) |
| close | top | x | own drawing; same geometry as Lucide's |
| columns | taskflow | columns-2 | drawn after `lucide:Columns2`; same geometry |
| copy | taskflow | copy | drawn after Lucide; same geometry |
| date-time | top | calendar-clock | own drawing; same layout, smaller clock |
| delete | journal | trash | journal drawing; matches `trash` (not `trash-2`: no inner lines) |
| diff | taskflow | diff | drawn after Lucide; same geometry |
| dot | taskflow | custom | solid disc (the radio dot); Lucide's `circle` is an outline |
| download | taskflow | download | drawn after Lucide; same geometry |
| edit | top | pencil | own drawing; same geometry as Lucide's |
| event | top | zap | own bolt (owner picked it over a redraw); same outline as Lucide's |
| external-link | taskflow | external-link | drawn after Lucide; same geometry |
| eye | taskflow | eye | drawn after Lucide; same geometry |
| file-code | taskflow | file-code | drawn after Lucide; same geometry |
| file-plus | taskflow | file-plus | drawn after Lucide; same geometry |
| file-text | taskflow | file-text | drawn after Lucide; same geometry |
| filter | taskflow | funnel | drawn after `lucide:Filter` (now `funnel`); same geometry |
| folder-open | taskflow | folder-open | drawn after Lucide; same geometry |
| folder-plus | taskflow | folder-plus | drawn after Lucide; same geometry |
| folder-tree | taskflow | folder-tree | drawn after Lucide; same geometry |
| git-branch | taskflow | git-branch | drawn after Lucide; same geometry |
| git-commit | taskflow | git-commit-horizontal | drawn after Lucide; same geometry |
| git-fork | taskflow | git-fork | drawn after Lucide; same geometry |
| globe | taskflow | globe | drawn after Lucide; same geometry |
| help | top | circle-question-mark | own drawing; same geometry as Lucide's |
| history | taskflow | history | drawn after Lucide; same geometry |
| info | top | info | own drawing; same geometry as Lucide's |
| journal | journal | custom | book with a bookmark; Lucide `book-text` has text lines |
| maximize | taskflow | maximize-2 | drawn after `lucide:Maximize2`; same geometry |
| minus | top | minus | own drawing; same geometry as Lucide's |
| monitor | taskflow | monitor | drawn after Lucide; same geometry |
| more | top | ellipsis | own drawing; same geometry as Lucide's |
| notes | top | notebook-text | own drawing; same geometry as Lucide's |
| palette | taskflow | palette | drawn after Lucide; same geometry |
| panel-right | taskflow | panel-right | drawn after Lucide; same geometry |
| pause | journal | custom | solid bars; Lucide's are outlines (would come out hatched) |
| pin-off | taskflow | pin (unhatched) | plain outline of `pin-on`; one Lucide name has one drawing, so a copy of Lucide's `pin.svg` in the custom folder with `hatch: "none"` (owner) |
| pin-on | taskflow | pin | drawn after `lucide:Pin`; the hatched body is Pen Icons' default |
| play | journal | custom | solid triangle; Lucide's is an outline (would come out hatched) |
| plus | top | plus | own drawing; same geometry as Lucide's |
| pull-request | taskflow | git-pull-request-create-arrow | the Lucide icon Taskflow used; BearingKind's drawing looks like `git-pull-request-arrow` instead (owner: use Lucide's) |
| regex | taskflow | regex | drawn after Lucide; same geometry |
| repeat | taskflow | repeat | drawn after Lucide; same geometry |
| replace | taskflow | replace | drawn after Lucide; same geometry |
| replace-all | taskflow | replace-all | drawn after Lucide; same geometry |
| reset | taskflow | rotate-ccw | drawn after `lucide:RotateCcw`; same geometry |
| restart | top | custom | own arrow ring; Lucide `rotate-cw`'s head sits elsewhere |
| search | taskflow | search | drawn after Lucide; same geometry |
| server | taskflow | server | drawn after Lucide; same geometry |
| server-off | taskflow | server-off | drawn after Lucide; same geometry |
| settings | top | settings | own gear; matches `settings` (Taskflow had `Settings2`, the sliders) |
| skip | taskflow | skip-forward | drawn after `lucide:SkipForward`; same geometry |
| spinner | taskflow | loader-circle | drawn after `lucide:Loader2` (now `loader-circle`); same geometry |
| stop | taskflow | square | drawn after `lucide:Square`; same geometry |
| terminal | taskflow | square-terminal | drawn after `lucide:SquareTerminal`; same geometry |
| unarchive | taskflow | archive-restore | drawn after `lucide:ArchiveRestore`; same geometry |
| undo | top | undo | own arc arrow, matching no Lucide icon; owner prefers Lucide's `undo` |
| warning | top | triangle-alert | own drawing; same geometry as Lucide's |
| whole-word | taskflow | whole-word | drawn after Lucide; same geometry |
| wifi-off | taskflow | wifi-off | drawn after Lucide; same geometry |
| workflow | taskflow | workflow | drawn after Lucide; same geometry |

Proposed: 61 icons from Lucide, 13 custom (six logos, `dot`, `journal`,
`pause`, `pin-off`, `play`, `restart`, `undo`).

## Owner's decision

2026-12-07, confirmed with three changes (recorded in the table above):
`undo` comes from Lucide `undo` (`restart` keeps BearingKind's ring
arrow); `pin-off` is Lucide's `pin` without
hatching, so both pin states come from Lucide; `pull-request` is Lucide's
`git-pull-request-create-arrow`, since the git icons need no invented
drawing. So 63 icons move to the plugin (62 Lucide names plus `pin-off`)
and 11 stay with the sync script: six logos, `dot`, `journal`, `pause`,
`play`, `restart`.

## Visual review (owner, 2026-12-07)

On `pen-icons-compare.html` (seed `taskflow`, default settings, no `sizes`,
hatching off for `columns-2`, `file-code`, `file-plus`, `file-text`,
`square-terminal` and `custom/pin-off`) the owner preferred today's drawing
in about 99% of cases but judged every plugin drawing acceptable: all 63
switch to the plugin; none is rejected. Asked to tune toward today's look:
ink at 20 px already matches (today 84,162, defaults 85,004, summed alpha over
the 63 icons; `lineWidth` 1.9 gives 89,194), and wobble 0.26 to 0.32 changes
little. What differs is geometry no setting reaches: BearingKind fitted each
drawing by hand, and Lucide draws many outlines as open paths (archive's box,
calendar, open folders), which the importer strokes but never hatches. Also
seen: Lucide's filled-and-stroked dots (`palette`) come out at their fill
radius (0.5) without the stroke, so they read smaller than Lucide's; plan 1
importer behaviour, left unchanged here.
