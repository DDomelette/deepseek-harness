# Agent Note: Upstream 0.3.0-rc.2 sync decisions

Status: implemented

English | [中文](2026-12-16-upstream-030-rc2-sync.zh.md)

## Problem

The fork's 0.2.2-rc.1 baseline and upstream 0.3.0-rc.2 diverged in package inventory, runtime mechanisms, and shipped profile composition. Upstream removed or replaced capabilities the fork had retained, while the fork had features upstream never shipped. Each retained, retired, or migrated capability needed an explicit decision so the active Agent Notes and the source tree describe one current state.

## Decision

Use the upstream 0.3.0-rc.2 release as the base for current package locations, APIs, application assemblies, and tooling; port fork-owned capabilities onto those interfaces. The phone and handset decisions have their own records: [phones are non-owner mobile devices](2026-12-16-mobile-device-principal-and-owner-administration.md) and [handset C-hybrid UI](2026-12-16-handset-c-hybrid-ui.md).

Retain or retire the fork capabilities as follows:

- **E2B:** the three E2B packages (`dsh-e2b`, `dsh-fs-e2b`, `dsh-subprocess-e2b`) stay in the tree as default-off, opt-in remote execution providers; no shipped profile or official catalog selects them. The earlier removal decision is preserved at [Remove the E2B execution providers](../../archived/simplification/2026-09-11-remove-e2b-providers.md), and this note supersedes it.
- **Runtime invariants:** retired under the conditional coverage and alternative plan in [Retire the runtime-invariant system](../simplification/2026-12-16-retire-runtime-invariants.md).
- **Agent Teams Web:** the separate `agent-team-web-profile` bundle is retired. The target Web profile mounts `ui-agent-team` directly, and `RETIRED_BUNDLES` removes manually installed copies; the fork's experimental-publication note is no longer active, with its history in the archived [Publish Agent Teams under experimental package names](../../archived/architecture/2026-08-18-experimental-agent-teams-packages.md).
- **Plugin groups:** browser-local groups live in `ui-plugin-manager`'s built-in Plugin list tab; `dsh.plugin.groups.v1` data is preserved and `ui-settings-plugin-inventory` is retired ([Browser-local plugin groups in the inventory tab](../feature/2026-08-26-plugin-groups.md)).
- **PWA:** the PWA service worker and its registration remain ([Web install metadata and the static-asset service worker](../feature/2026-09-12-web-install-metadata-and-service-worker.md)).
- **Notes:** the Web profile mounts the retained `@deepseek-ai/dsh-notes` row and dependency alongside the archived, skills, and MCP settings sections; the notes client, Remote namespace, and types remain active ([Web notes plugin](../feature/2026-09-11-web-notes-plugin.md)).
- **MCP manager composition:** `dsh-web-app` owns the single `mcp-manager` row for Web and Desktop, and `dsh-sdk-app` mounts the same row for SDK, both with `credentials`; `dsh-base` no longer mounts it in every base profile. The retained fork MCP Settings section still edits that `mcp-manager` entry for add, edit, enable, and disable. Headless and ACP profiles can insert the manager row on demand, and ACP clients can attach per-session `mcpServers` through `dsh-mcp-client` without a manager ([MCP manager migration](../../../../docs/upgrade-guide/v0.3.0-rc.2/mcp-manager-app-profiles/guide.md)).
- **Fork CI runners and browser inventory:** Fork workflows keep the 0.3.0 pull-request job graph and the same aggregate dependencies, run every job on public GitHub-hosted Linux and Windows runners, and use the retained smaller gate, coverage, browser, and snapshot budgets. They restore the Kernel.org apt and bubblewrap mirrors and the browser-install fallback, while benchmark budget misses stay non-blocking. Fork web snapshot jobs run the keyless browser snapshot adapters, fork-owned browser suites, and the shared suites guarding D1-D4 and retained settings, listed in `scripts/web-snapshot-scope.ts`; the rest of the upstream browser corpus stays upstream-only.
- **Dynamic Cordis tools:** upstream 0.3.0 retired the model-facing dynamic Cordis tools (`cordis_define`, `cordis_run`, the temporary-plugin `cordis_mount`/`cordis_unmount` pair, and the inspect/runner tool family). `dsh-tool-cordis` now registers only the read-only `cordis_inspect`; target tests assert that retirement, and the active duplicate self-referential toolset note is removed while the archived [Cordis runtime inspection and runner isolation](../../archived/feature/2026-07-08-self-referential-cordis-toolset.md) preserves the history.
- **Session pins and deletion:** ordered Session pins, archive instants, recursive JSONL deletion, and the single deletion authority remain the fork decisions ([pinned sidebar sessions](../feature/2026-08-16-pinned-sessions.md), [Archived Session instants and recursive delete](2026-10-17-archived-instant-and-recursive-delete.md)). SQLite rejects permanent deletion with `session/deletion-unsupported`; JSONL remains the deletion-capable backend.
- **Phone auth follow-up:** the 2026-12-17 decisions are recorded in the [D1 phone note](2026-12-16-mobile-device-principal-and-owner-administration.md) and [browser launch-token authentication](2026-08-24-browser-token-authentication.md): a fresh unauthenticated document receives the target Host's plain 401 with the phone overlay limited to live credential failure; launch-token exchange is transport-admitted by Connection; the future cloud relay is not implemented in this upgrade and is recorded as future direction in the D1 note.
- **Index-alias admission:** the realpath-based index-entry fix was absent from both the fork and upstream imported baselines; it is restored in the current sync worktree and keeps the active [index-entry note](../bug-fix/2026-10-06-index-entry-resolved-identity.md) accurate. This restores alias admission only and does not restore a `__DSH_AUTH_REQUIRED__` boot fact: fresh unauthenticated documents still receive the target's plain 401 without a shell.
- **Restored webserver and connection fixes:** identity-only release for route, upgrade, and fallback registrations with the captured fallback holder; the resource fallback's `405` with `Allow: GET, HEAD`; the `.woff2`/`.woff`/`.ttf` font MIME entries (`.png` was already typed); and the optional `WebResource` `remoteAddress` argument passed from the listener socket. The target has no `FrontendService`; a missing index is an empty 404 under centralized authorization. The sync also keeps [multi-valued/staged `Set-Cookie` forwarding](../bug-fix/2026-10-07-wire-cookie-and-loopback-forms.md), [`maxRequestBodyBytes` on dedicated channels](../bug-fix/2026-10-07-rpc-channel-body-cap.md), and the removal of orphan Connection device-registry copies, leaving the paired-device registry in `dsh-mob`. These are integration restorations, separate from the earlier 401 and launch-token decisions.

## Alternatives considered

- **Restore every fork capability beside its upstream replacement.** Rejected: duplicate plugin inventories, settings owners, and retired upstream registration paths would compete for the same profile rows.
- **Follow upstream and delete every fork-owned capability.** Rejected: validated phone pairing, pins, deletion, settings sections, E2B opt-in, and the PWA would disappear.
- **Keep the 0.2.1 shelving list as current.** Rejected: 0.3.0 imports the Office line, mounts `ui-plugin-manager`, and retires the fork plugin-inventory page; the older integration note remains history.
- **Keep stale active duplicates beside archived notes.** Rejected: the active copies would otherwise remain plausible current authority.

## Consequences

- The current package and profile composition is upstream 0.3.0-rc.2 plus the retained fork capabilities; the D1 and D4 notes own phone administration and handset UI, and the [browser launch-token note](2026-08-24-browser-token-authentication.md) owns exchange transport.
- E2B stays opt-in, Agent Teams Web is removed from the profile, plugin groups live in `ui-plugin-manager`, runtime invariants are gone, and the PWA service worker remains.
- D3 ordered pins, archive instants, recursive deletion, and JSONL-only permanent deletion remain current.
- The [0.2.1 merge integration](2026-10-12-upstream-merge-integration.md) and [0.2.2 fork integration](2026-11-08-upstream-022-fork-integration.md) remain historical records; this note and the D1/D4 notes are the current integration authority.
