---
description: "Configuration and behavior of session-deletion."
kind: "package-reference"
---

# @deepseek-ai/dsh-session-deletion

English | [中文](README.zh.md)

## Summary

Recursive session-deletion orchestration for the DeepSeek Harness.



An optional detach callback receives the complete reserved plan before durable cleanup. API callers use it to release idle handles they own. New Sessions whose own id or parent belongs to an active plan are refused. Explicit deletion removes all JSONL generations; ordinary migration retains historical generations.

## Table of Contents

- [Service](#service)
- [Behavior](#behavior)
- [Errors](#errors)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

<a id="service"></a>
## Service

`ctx.sessionDeletion.delete({ sessionId, recursive })` permanently deletes one session and, when `recursive` is true, its descendant subagent sessions.

The service requires `storageDomain` and stores one `session_deletion` plan per root id.

The Web bundle mounts this row so the [Session Controller](../../api/session-controller/README.md) can answer `session.delete`, which the [Archived settings page](../../client/ui-settings-archived/README.md) calls after its confirmation. A profile that mounts neither simply has no deletion surface: the Remote method reports `session/deletion-unavailable`.

<a id="behavior"></a>
## Behavior

- The full deletion plan is durable before the first destructive write.
- Retries load the plan instead of deriving lineage from the remaining logs.
- The target is reserved before lineage enumeration begins, and the plan is re-derived until it stops growing, so a subagent created while the plan is being built joins the plan instead of surviving its deleted parent.
- Attached cascade members refuse the whole deletion with `session-running`.
- Non-recursive deletion refuses when descendants exist with `session-has-descendants`.
- Deletion order is leaves-first so no dangling parent exists after a crash.
- Cleanup order is re-derived from the current lineage on every attempt, so a member discovered on a retry is deleted before its own ancestor; a member no longer persisted is cleaned last, and the plan's member order stays the reported deletion set.
- Already-gone members are marked `missing` and still receive workspace cleanup.
- Each member transition persists before the next operation.
- The synchronous `session/created` listener rolls back creation of an active plan member or a new child of one; unrelated Sessions remain available.

<a id="errors"></a>
## Errors

| Error | Meaning |
| --- | --- |
| `session-not-found` | The target is neither live nor persisted and has no plan. |
| `session-running` | The target or a descendant is attached, or attached during deletion; details carry `runningSessionIds`. |
| `session-has-descendants` | Recursive deletion was not allowed. |
| `session-deletion-unsupported` | The mounted persistence backend cannot permanently delete Sessions; no deletion plan is started. |

<a id="model-experience"></a>
## Model Experience

### Request context and condition

#### What the model sees

No model-facing surface from this package. The `ctx.sessionDeletion` service registers no tools, injects no prompts, and writes no session events.

#### Token effect

Zero direct tokens.

#### KV Cache effect

Independent of live requests.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- The service never cancels running sessions; callers cancel first.
- Workspace cleanup is skipped only when no `workspaceRegistry` is mounted.
- The mounted persistence backend must support permanent deletion. The SQLite backend rejects the operation with `session-deletion-unsupported`; JSONL is the deletion-capable backend.

<a id="dev-note"></a>
### Dev Note

None.

No runtime invariant companion is published. The package validates inputs at registration or writes and exposes no second authoritative state to compare against an independent event stream.
