# Section 4: Taskflow

**Repo:** `/Users/kuindji/Projects/taskflow`
**Depends on:** Section 1 (`pen-icons@0.1.0` published on npm).

## Goal

Switch Taskflow from Plan 2's local tarball (`file:../../../@kuindji/pen-icons/dist-pack/pen-icons.tgz`) to the published `pen-icons@^0.1.0` package on npm, verify `pen-icons tune` works on `packages/ui/pen-icons.config.ts`, and verify all builds and tests pass without needing a sibling `pen-icons` checkout.

## Current state (from Plan 2 Section 7)

- Taskflow already runs `pen-icons/vite` + `registerForBunTest` for 63 icons (62 Lucide + `custom/pin-off`) configured in `packages/ui/pen-icons.config.ts` (`seed: "taskflow"`).
- 11 bespoke icons (agent logos `agent-*` and a few custom marks) stay synced from BearingKind via `scripts/sync-pen-icons.ts`.
- Plan 2's Taskflow commits (`a1cbf3c6`, `7644c390`, `17cf1ac7`, `d20c3217`) were left for the owner to push.

## Tasks

1. Replace the local `file:` tarball dependency in Taskflow's `package.json` (and `packages/ui/package.json` if referenced there) with `"pen-icons": "^0.1.0"`.
2. Run `bun install` and verify `bun.lock` resolves `pen-icons@0.1.0` from npm with no reference to `dist-pack/pen-icons.tgz`.
3. Verify `pen-icons tune --no-open` in `packages/ui` loads `pen-icons.config.ts` cleanly without error.
4. Run Taskflow's full typecheck, unit tests (`bun test` with `registerForBunTest`), and production Vite build, confirming `pen-icons-NOTICE.md` is emitted and all 63 icons match.
5. Note for owner: confirm whether any of the remaining 11 synced icons should stay on BearingKind's `export.ts` (now powered by `penBody` after Section 2) or move into `packages/ui/pen-icons-custom/`, and push Taskflow when ready.
6. Run Codex review (`gpt-6.2-sol`) on the diff if anything beyond the dependency bump changes.
