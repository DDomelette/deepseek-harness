# Agent Note: Retire the runtime-invariant system

Status: implemented

English | [中文](2026-12-16-retire-runtime-invariants.zh.md)

## Problem

Upstream 0.3.0 removed the runtime-invariant plugin system. The fork merge still carried the `@deepseek-ai/dsh-invariants` registry package, eight fork-owned `src/invariant.ts` companions, root invariant scripts, the `sdk-minimal` registry row, package dependency and TypeScript edges, a subsystem page, and package README omission statements. Only `packages/workflow/tool-workflow` still published `./invariant`; the other seven companions had no exported subpath, so no Loader composition could mount them. No shipped profile mounted the registry. Keeping the remainder would preserve a diagnostic extension point the product no longer composes.

## Decision

Retire the runtime-invariant system from this tree. The registry package, the eight companions and their invariant-only tests, the root invariant scripts, the `sdk-minimal` row, the dependency and TypeScript references, the subsystem documentation, and every package README statement that described an omitted or present companion are removed. No package publishes a `./invariant` subpath, declares `@deepseek-ai/dsh-invariants`, or mounts `ctx.invariants`; the behavior tests named in the coverage table remain.

The target design trusts typed same-process boundaries and package behavior tests for internal event relationships; the removed checks asserted relationships on an optional diagnostic bus that no longer exists. None of those relationships is user-visible, and no user-facing behavior changes.

## Coverage

| Companion | Relationship checked | Target-side behavior coverage | Residual gap |
|---|---|---|---|
| `client/hmr` | A disposed HMR fiber leaves no bundle stat watcher behind | `packages/client/hmr/tests/node-half.host.spec.ts` watches graph bundles and unwatches on dispose; there is no separate invariant test file | Direct count only: no test asserts the process-wide StatWatcher count after every disposal path |
| `client/modules` | Every boot graph row resolves a `clientPath` under its id | `packages/client/modules/tests/node-half.client.spec.ts` builds real graph rows and checks `clientPath`, removals, shared sources, and reloads | Negative invariant against an inconsistent graph built without a path |
| `fs/fs` | `fs/write-intent`, `fs/edit-intent`, and `fs/observed` carry non-empty target/display identities and versions | `packages/fs/fs/tests/service.spec.ts` asserts produced event payloads, versions, and observed state | Direct invalid-event injection on the internal bus, which is not a supported producer boundary |
| `session/session-log-deepseek` | A `delivery-accepted` watermark has a valid format generation, names its containing session, and points earlier | `tests/upload.spec.ts` and `feedback-composition.spec.ts` cover accepted watermarks, malformed format versions, wrong sessions, through-seq bounds, and inherited seeds | Restored history containing an invalid watermark, if no writer produced it |
| `session/session-title` | A title cites distinct earlier human `user/message` seqs, and user renames cite none | `tests/service-contracts.spec.ts` validates provider title/citation outputs; `provider.spec.ts`, `rename.spec.ts`, `projection.spec.ts`, and `persistence.spec.ts` cover automatic and user title flows | Direct append of a malformed `session/title` event from an arbitrary writer |
| `workflow/workflow` | `workflow/*` events match a run's identity; agent pairs keep label/phase/child; `workflow/end` closes calls | `tests/workflow.spec.ts` and `workflow-ptc/tests/*` cover start, phase, log, agent start/end, end, invalid API inputs, and ordering | Direct invalid `ctx.emit('workflow/...')` calls outside the workflow engine |
| `workflow/tool-workflow` | `tool-workflow/*` durable records fold into open runs with matched member starts/ends and closed members | `tests/tool-workflow.spec.ts` covers top-level runs, member events, zero-member and concurrent runs, nested suppression, cleanup ordering, and restored log projection through the mirror | Malformed restored tool-workflow records: the target has no independent durable-history validator after removing the invariant |
| `client/ui-renderer` | `slots/changed` fires after its slot registry version was bumped | `tests/registry.client.spec.ts` verifies entry writes and child declarations re-emit `slots/changed` | Direct malformed emission of `slots/changed` |

## Alternatives considered

- **Restore the machinery.** Rejected: it would reintroduce the registry package, companion publication, root gates, and a supported composition mount after upstream removed the mechanism wholesale, with no user-visible benefit.
- **Keep only the eight remaining companions.** Rejected: seven had no exported subpath and no Loader composition could mount them; one remaining export, an unwired registry, and README omission reasons preserve machinery without a supported composition.
- **Keep the checks as producer-side behavior tests.** Rejected: the checks compared observations on the live internal bus. Re-expressing them through producer APIs repeats the producer's own implementation, while injecting malformed events fabricates state at an unsupported internal boundary; the target behavior suites already cover the supported producer paths and the residual gaps above are those invalid internal inputs.

## Consequences

- The eight internal diagnostic checks are gone. Their relationships are covered on supported producer paths by the target behavior suites listed above; the residual gaps are invalid internal event injections or restored malformed records that no supported writer produces.
- No shipped profile or user-visible behavior changes. No package publishes `./invariant` or mounts `ctx.invariants`, and no root gate, README omission reason, or `sdk-minimal` row remains.
- Reintroducing these diagnostics requires restoring the removed upstream mechanism, then republishing the registry, companions, composition row, root gates, and package README convention.
- The invariant-only test files are removed; the target-facing behavior tests named in the coverage table are retained.
- The earlier [companion-omission decision](../../archived/simplification/2026-08-28-omit-unneeded-invariant-companions.md) records the audit that preceded this retirement; this decision retires the remaining machinery.
